#!/usr/bin/env bash
# Double-sale race test: 40 buyers pay at the same moment for 5 codes.
# Exactly 5 must get a code, each code once; the other 35 must be flagged for refund.
#   tests/race_test.sh "postgres://.../empty_test_db"   (migration already applied; NEVER the live database)
set -euo pipefail
DB="$1"
psql "$DB" -q -v ON_ERROR_STOP=1 <<'SQL'
truncate deliveries, disable_tasks, import_batches, orders, codes, plans, customers, lodges cascade;
insert into lodges (id, name, slug) values ('00000000-0000-0000-0000-0000000000a1', 'Race Lodge', 'race');
insert into plans (id, lodge_id, name, price_kobo, duration_label, router_profile_name)
values ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'p', 1000, '1 day', 'p');
insert into customers (id, full_name, phone, password_hash, consent_at) values ('00000000-0000-0000-0000-0000000000c1', 'R', '2348000000009', 'x', now());
insert into codes (lodge_id, plan_id, code, batch) select '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 'R' || g, 'race' from generate_series(1, 5) g;
insert into orders (reference, customer_id, lodge_id, plan_id, amount_kobo)
select 'RACE' || g, '00000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-0000000000b1', 1000 from generate_series(1, 40) g;
SQL
for i in $(seq 1 40); do
  psql "$DB" -q -c "select hold_code((select id from orders where reference = 'RACE$i'), 20); select * from fulfil_order('RACE$i', 1000);" >/dev/null &
done
wait
psql "$DB" -tA -v ON_ERROR_STOP=1 <<'SQL'
do $$
declare f int; r int; d int; s int;
begin
  select count(*) filter (where status = 'fulfilled'), count(*) filter (where status = 'refund_needed'),
         count(distinct code_id) filter (where status = 'fulfilled') into f, r, d from orders;
  select count(*) into s from codes where state = 'sold';
  raise notice 'fulfilled=% refund_needed=% distinct_codes=% codes_sold=%', f, r, d, s;
  assert f = 5 and d = 5 and s = 5 and r = 35, 'RACE TEST FAILED';
  raise notice 'PASS race test: no code sold twice';
end $$;
SQL
