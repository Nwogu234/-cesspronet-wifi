-- Staff-only test mode. Test codes and test orders are labelled and kept apart from real ones:
-- a real order can only ever receive a real code, and a test order only a test code.
alter table codes  add column if not exists is_test boolean not null default false;
alter table orders add column if not exists is_test boolean not null default false;

-- Everything that existed before real codes were uploaded was test data: label it, keep it.
update codes  set is_test = true where not is_test and code like 'DEMO%';
update orders set is_test = true where not is_test and created_at < '2026-12-22T00:00:00Z';

create index if not exists codes_pick_mode_idx on codes (lodge_id, plan_id, is_test, state, uploaded_at);

-- plan_stock now counts real codes only; plan_stock_test counts test codes.
create or replace view plan_stock as
select p.id as plan_id, p.lodge_id, l.name as lodge_name, p.name as plan_name, p.active,
       p.low_stock_threshold,
       count(c.*) filter (where c.state = 'unused' or (c.state = 'held' and c.held_until < now())) as available,
       count(c.*) filter (where c.state = 'held' and c.held_until >= now())                       as held,
       count(c.*) filter (where c.state in ('sold', 'delivered'))                                 as sold,
       count(c.*) filter (where c.state in ('revoked', 'expired_stock'))                          as dead
from plans p
join lodges l on l.id = p.lodge_id
left join codes c on c.plan_id = p.id and not c.is_test
group by p.id, l.name;

create or replace view plan_stock_test as
select p.id as plan_id, p.lodge_id, l.name as lodge_name, p.name as plan_name, p.active,
       p.low_stock_threshold,
       count(c.*) filter (where c.state = 'unused' or (c.state = 'held' and c.held_until < now())) as available,
       count(c.*) filter (where c.state = 'held' and c.held_until >= now())                       as held,
       count(c.*) filter (where c.state in ('sold', 'delivered'))                                 as sold,
       count(c.*) filter (where c.state in ('revoked', 'expired_stock'))                          as dead
from plans p
join lodges l on l.id = p.lodge_id
left join codes c on c.plan_id = p.id and c.is_test
group by p.id, l.name;

create or replace function hold_code(p_order uuid, p_minutes integer default 20)
returns uuid
language plpgsql
as $$
declare
  v_order orders%rowtype;
  v_code  codes%rowtype;
begin
  select * into v_order from orders where id = p_order for update;
  if not found then raise exception 'order % not found', p_order; end if;
  if v_order.status <> 'pending' then raise exception 'order % is %', p_order, v_order.status; end if;

  select * into v_code
  from codes
  where lodge_id = v_order.lodge_id
    and plan_id  = v_order.plan_id
    and is_test  = v_order.is_test
    and (state = 'unused' or (state = 'held' and held_until < now()))
  order by uploaded_at, id
  limit 1
  for update skip locked;

  if not found then return null; end if;

  -- the previous holder (if any) took too long: that checkout is abandoned
  if v_code.state = 'held' and v_code.order_id is not null then
    update orders set status = 'abandoned', code_id = null,
           note = coalesce(note || ' | ', '') || 'hold expired'
     where id = v_code.order_id and status = 'pending';
  end if;

  update codes set state = 'held', order_id = p_order, held_until = now() + make_interval(mins => p_minutes)
   where id = v_code.id;
  update orders set code_id = v_code.id where id = p_order;
  return v_code.id;
end $$;

create or replace function fulfil_order(p_reference text, p_amount_kobo integer, p_payload jsonb default null)
returns table (order_id uuid, status order_status, code_id uuid, already_done boolean)
language plpgsql
as $$
declare
  v_order orders%rowtype;
  v_code  uuid;
begin
  select * into v_order from orders o where o.reference = p_reference for update;
  if not found then raise exception 'unknown reference %', p_reference; end if;

  if v_order.status in ('fulfilled', 'refund_needed', 'refunded') then
    return query select v_order.id, v_order.status, v_order.code_id, true;
    return;
  end if;

  if p_amount_kobo < v_order.amount_kobo then
    update orders o set status = 'failed', paystack_payload = p_payload,
           note = coalesce(o.note || ' | ', '') || format('paid %s kobo, expected %s', p_amount_kobo, v_order.amount_kobo)
     where o.id = v_order.id;
    update codes c set state = 'unused', order_id = null, held_until = null
     where c.order_id = v_order.id and c.state = 'held';
    return query select v_order.id, 'failed'::order_status, null::uuid, false;
    return;
  end if;

  -- 1. the code we held for this order, if nobody else has taken it since
  select c.id into v_code from codes c
   where c.order_id = v_order.id and c.state = 'held'
   for update;

  -- 2. otherwise any available code for the same lodge and plan
  if v_code is null then
    select c.id into v_code from codes c
     where c.lodge_id = v_order.lodge_id and c.plan_id = v_order.plan_id
       and c.is_test = v_order.is_test
       and (c.state = 'unused' or (c.state = 'held' and c.held_until < now()))
     order by c.uploaded_at, c.id
     limit 1
     for update skip locked;
    if v_code is not null then
      update orders o set status = 'abandoned', code_id = null
       where o.id = (select c.order_id from codes c where c.id = v_code)
         and o.status = 'pending' and o.id <> v_order.id;
    end if;
  end if;

  if v_code is null then
    update orders o set status = 'refund_needed', paid_at = now(), paystack_payload = p_payload, code_id = null,
           note = coalesce(o.note || ' | ', '') || 'paid but no stock'
     where o.id = v_order.id;
    return query select v_order.id, 'refund_needed'::order_status, null::uuid, false;
    return;
  end if;

  update codes c set state = 'sold', order_id = v_order.id, held_until = null where c.id = v_code;
  update orders o set status = 'fulfilled', code_id = v_code, paid_at = now(), fulfilled_at = now(),
         paystack_payload = p_payload
   where o.id = v_order.id;
  return query select v_order.id, 'fulfilled'::order_status, v_code, false;
end $$;

create or replace function import_codes(p_rows jsonb, p_admin uuid, p_source text, p_is_test boolean)
returns jsonb
language plpgsql
as $$
declare
  r          jsonb;
  i          integer := 0;
  v_lodge    uuid;
  v_plan     uuid;
  v_code     text;
  v_seen     text[] := '{}';
  v_key      text;
  v_accepted integer := 0;
  v_rejected jsonb := '[]'::jsonb;
  v_reason   text;
  v_report   jsonb;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    i := i + 1;
    v_reason := null;
    v_code := btrim(coalesce(r->>'code', ''));

    select id into v_lodge from lodges where lower(name) = lower(btrim(coalesce(r->>'lodge', '')));
    if v_code = '' then v_reason := 'code is empty';
    elsif v_code !~ '^[A-Za-z0-9]+$' then v_reason := 'code may only contain letters and numbers';
    elsif v_lodge is null then v_reason := format('unknown lodge "%s"', r->>'lodge');
    end if;

    if v_reason is null then
      select id into v_plan from plans
       where lodge_id = v_lodge and lower(name) = lower(btrim(coalesce(r->>'plan', '')));
      if v_plan is null then v_reason := format('plan "%s" does not exist at %s', r->>'plan', r->>'lodge'); end if;
    end if;

    if v_reason is null and btrim(coalesce(r->>'batch', '')) = '' then v_reason := 'batch is empty'; end if;

    if v_reason is null then
      v_key := v_lodge::text || '/' || v_code;
      if v_key = any(v_seen) then v_reason := 'duplicate inside this upload';
      elsif exists (select 1 from codes where lodge_id = v_lodge and code = v_code) then
        v_reason := 'code already exists for this lodge';
      end if;
    end if;

    if v_reason is null and nullif(btrim(coalesce(r->>'generated_on', '')), '') is not null then
      begin
        perform (r->>'generated_on')::date;
      exception when others then
        v_reason := format('bad date "%s" (use YYYY-MM-DD)', r->>'generated_on');
      end;
    end if;

    if v_reason is not null then
      v_rejected := v_rejected || jsonb_build_object('row', i, 'code', v_code, 'reason', v_reason);
      continue;
    end if;

    insert into codes (lodge_id, plan_id, code, password, batch, generated_on, uploaded_by, is_test)
    values (v_lodge, v_plan, v_code, nullif(btrim(coalesce(r->>'password', '')), ''),
            btrim(r->>'batch'), nullif(btrim(coalesce(r->>'generated_on', '')), '')::date, p_admin, p_is_test);
    v_seen := v_seen || v_key;
    v_accepted := v_accepted + 1;
  end loop;

  v_report := jsonb_build_object('total', i, 'accepted', v_accepted,
                                 'rejected', jsonb_array_length(v_rejected), 'rejections', v_rejected);
  insert into import_batches (uploaded_by, source, accepted, rejected, report)
  values (p_admin, case when p_is_test then '[TEST] ' else '' end || p_source, v_accepted, jsonb_array_length(v_rejected), v_report);
  return v_report;
end $$;

revoke all on function import_codes(jsonb, uuid, text, boolean) from public;

-- The older three-argument form stays, as a real (not test) upload, so a site release that has not
-- picked up test mode yet keeps working against this database.
create or replace function import_codes(p_rows jsonb, p_admin uuid, p_source text)
returns jsonb
language sql
as $$ select import_codes(p_rows, p_admin, p_source, false) $$;
revoke all on function import_codes(jsonb, uuid, text) from public;
