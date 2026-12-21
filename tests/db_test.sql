-- Database safety tests. Run against a fresh database with the migration applied:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/db_test.sql
-- Everything runs in one transaction and is rolled back at the end.
begin;

insert into lodges (id, name, slug) values
  ('00000000-0000-0000-0000-0000000000a1', 'OKC Lodge', 'okc-lodge'),
  ('00000000-0000-0000-0000-0000000000a2', 'Lospino A', 'lospino-a');
insert into plans (id, lodge_id, name, price_kobo, duration_label, router_profile_name) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', '2days 6gb', 100000, '2 days', '2days 6gb'),
  ('00000000-0000-0000-0000-0000000000b2', '00000000-0000-0000-0000-0000000000a2', 'Day plan', 50000, '1 day', 'Day plan');
insert into customers (id, full_name, phone, password_hash, consent_at) values
  ('00000000-0000-0000-0000-0000000000c1', 'Test One', '2348000000001', 'x', now()),
  ('00000000-0000-0000-0000-0000000000c2', 'Test Two', '2348000000002', 'x', now());

-- 1. import: good rows accepted, bad rows rejected with reasons
do $$
declare r jsonb;
begin
  r := import_codes('[
    {"code":"A7KP","lodge":"OKC Lodge","plan":"2days 6gb","batch":"PL-1","generated_on":"2026-12-21"},
    {"code":"a7kp","lodge":"okc lodge","plan":"2DAYS 6GB","batch":"PL-1"},
    {"code":"A7KP","lodge":"OKC Lodge","plan":"2days 6gb","batch":"PL-1"},
    {"code":"ZZ 1","lodge":"OKC Lodge","plan":"2days 6gb","batch":"PL-1"},
    {"code":"Q1Q1","lodge":"Nowhere","plan":"2days 6gb","batch":"PL-1"},
    {"code":"Q2Q2","lodge":"OKC Lodge","plan":"Day plan","batch":"PL-1"},
    {"code":"Q3Q3","lodge":"OKC Lodge","plan":"2days 6gb","batch":"PL-1","generated_on":"21/12/2026x"},
    {"code":"A7KP","lodge":"Lospino A","plan":"Day plan","batch":"LA-1"}
  ]'::jsonb, null, 'test', false);
  assert (r->>'accepted')::int = 3, 'expected 3 accepted, got ' || r::text;
  assert (r->>'rejected')::int = 5, 'expected 5 rejected, got ' || r::text;
  -- re-upload of the same file: everything rejected
  r := import_codes('[{"code":"A7KP","lodge":"OKC Lodge","plan":"2days 6gb","batch":"PL-2"}]'::jsonb, null, 'test', false);
  assert (r->>'accepted')::int = 0, 're-upload must be rejected';
  raise notice 'PASS 1 import validation';
end $$;

-- 2. normal purchase: hold, then fulfil, then a repeated webhook changes nothing
do $$
declare o uuid; c uuid; r record; r2 record;
begin
  insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo)
  values ('REF1', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 100000)
  returning id into o;
  c := hold_code(o);
  assert c is not null, 'hold failed';
  select * into r from fulfil_order('REF1', 100000);
  assert r.status = 'fulfilled' and r.code_id = c and not r.already_done, 'fulfil failed';
  select * into r2 from fulfil_order('REF1', 100000);
  assert r2.already_done and r2.code_id = c, 'second webhook must return same code';
  assert (select count(*) from codes where state = 'sold') = 1, 'exactly one code sold';
  raise notice 'PASS 2 purchase and duplicate webhook';
end $$;

-- 3. underpayment gives no code and frees the hold
do $$
declare o uuid; r record;
begin
  insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo)
  values ('REF2', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 100000)
  returning id into o;
  perform hold_code(o);
  select * into r from fulfil_order('REF2', 5000);
  assert r.status = 'failed' and r.code_id is null, 'underpayment must fail';
  assert (select count(*) from codes where lodge_id = '00000000-0000-0000-0000-0000000000a1' and state = 'unused') = 1, 'hold must be freed';
  raise notice 'PASS 3 underpayment';
end $$;

-- 4. last code: second buyer cannot hold it; lodges never share codes
do $$
declare o1 uuid; o2 uuid; c1 uuid; c2 uuid;
begin
  insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo)
  values ('REF3', '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 100000)
  returning id into o1;
  insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo)
  values ('REF4', '00000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 100000)
  returning id into o2;
  c1 := hold_code(o1);
  c2 := hold_code(o2);
  assert c1 is not null, 'first buyer gets the last code';
  assert c2 is null, 'second buyer must see out of stock (Lospino code must not be used)';
  raise notice 'PASS 4 last code and lodge separation';

  -- 5. hold expires, second buyer takes the code, first buyer then pays late
  update codes set held_until = now() - interval '1 minute' where id = c1;
  c2 := hold_code(o2);
  assert c2 = c1, 'expired hold must be reusable';
  assert (select status from orders where id = o1) = 'abandoned', 'old order marked abandoned';
  perform fulfil_order('REF4', 100000);
  -- o1 was abandoned but the money arrived anyway: must be flagged for refund, never a second sale
  update orders set status = 'pending' where id = o1;  -- Paystack can still confirm an abandoned checkout
  assert (select status from fulfil_order('REF3', 100000)) = 'refund_needed', 'late payer with no stock must be refund_needed';
  assert (select count(*) from orders where code_id = c1 and status = 'fulfilled') = 1, 'code sold exactly once';
  raise notice 'PASS 5 expired hold, late payment, refund flag';
end $$;

-- 6. the database itself refuses a double sale
do $$
declare c uuid; o uuid;
begin
  select code_id into c from orders where reference = 'REF4';
  select id into o from orders where reference = 'REF3';
  begin
    update orders set status = 'fulfilled', code_id = c where id = o;
    raise exception 'double sale was allowed';
  exception when unique_violation then
    raise notice 'PASS 6 unique index blocks double sale';
  end;
end $$;

-- 7. revoke adds to the disable list; stock view adds up
do $$
declare c uuid; s record;
begin
  select code_id into c from orders where reference = 'REF1';
  perform revoke_code(c, 'refund', null);
  assert (select count(*) from disable_tasks where code_id = c and done_at is null) = 1, 'disable task missing';
  select * into s from plan_stock where plan_id = '00000000-0000-0000-0000-0000000000b1';
  assert s.available = 0 and s.sold = 1 and s.dead = 1, format('stock wrong: %s', row_to_json(s));
  raise notice 'PASS 7 revoke and stock view';
end $$;

-- 8. test mode: a test order never takes a real code, a real order never takes a test code
do $$
declare cust uuid; o_test uuid; o_real uuid; c uuid; r jsonb; rec record;
        v_lodge uuid; v_plan uuid;
begin
  select lodge_id, plan_id, customer_id into v_lodge, v_plan, cust from orders where reference = 'REF1';
  update codes set state = 'expired_stock', held_until = null, order_id = null where plan_id = v_plan and state in ('unused', 'held');
  r := import_codes('[{"code":"REAL8","lodge":"OKC Lodge","plan":"2days 6gb","batch":"R8"}]'::jsonb, null, 'test', false);
  assert (r->>'accepted')::int = 1, 'real code not accepted';
  insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo, is_test) values ('REF8T', cust, v_lodge, v_plan, 100000, true) returning id into o_test;
  assert hold_code(o_test, 20) is null, 'test order was given a real code';
  select * into rec from fulfil_order('REF8T', 100000, null);
  assert rec.status = 'refund_needed', 'test order with no test stock must not be fulfilled from real stock';
  r := import_codes('[{"code":"TEST8","lodge":"OKC Lodge","plan":"2days 6gb","batch":"T8"}]'::jsonb, null, 'test', true);
  assert (select is_test from codes where code = 'TEST8'), 'test upload not labelled';
  insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo) values ('REF8R', cust, v_lodge, v_plan, 100000) returning id into o_real;
  c := hold_code(o_real, 20);
  assert (select code from codes where id = c) = 'REAL8', 'real order did not get the real code';
  insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo, is_test) values ('REF8T2', cust, v_lodge, v_plan, 100000, true);
  select * into rec from fulfil_order('REF8T2', 100000, null);
  assert rec.status = 'fulfilled' and (select code from codes where id = rec.code_id) = 'TEST8', 'test order did not get the test code';
  assert (select available from plan_stock_test where plan_id = v_plan) = 0 and (select sold from plan_stock_test where plan_id = v_plan) = 1, 'test stock view wrong';
  assert (select held from plan_stock where plan_id = v_plan) = 1, 'real stock view must not count test codes';
  raise notice 'PASS 8 test and real stock never mix';
end $$;

rollback;
