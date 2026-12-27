-- One code for 2 or 3 free days (CLEMENCE, 27 Dec 2026). Each lodge gets two free plans that are never sold
-- (active = false): "2 free days" and "3 free days", unlimited, like the lodge's Day plan. Their codes are made
-- ahead of time with Make codes on the router page, on the router profiles NEW-FREE-2D and NEW-FREE-3D.
-- A voucher of 2 or 3 days uses one of these codes when the lodge has one, else one Day code per day.
alter table plans add column if not exists voucher_days smallint check (voucher_days between 2 and 10);
create unique index if not exists plans_voucher_days_idx on plans (lodge_id, voucher_days) where voucher_days is not null;

insert into plans (lodge_id, name, price_kobo, duration_label, duration_minutes, data_label, speed_label, devices,
                   router_profile_name, low_stock_threshold, sort_order, active, voucher_days)
select d.lodge_id, n || ' free days', d.price_kobo * n, n || ' days', 1440 * n, d.data_label, d.speed_label, 1,
       'NEW-FREE-' || n || 'D', 5, 900 + n, false, n
  from plans d cross join (values (2), (3)) v(n)
 where d.points_cost is not null
   and not exists (select 1 from plans x where x.lodge_id = d.lodge_id and (x.voucher_days = n or x.name = n || ' free days'))
on conflict do nothing;
