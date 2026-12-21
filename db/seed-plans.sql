-- Plans and prices from the Cesspro Networks flyer (21 Dec 2026), the same at every active lodge.
-- Run after db/seed-lodges.sql. Safe to run again: existing plans keep their settings.
-- Prices are the plan price only; the service fee (SERVICE_FEE_NAIRA, default ₦50) is added at checkout.
-- router_profile_name is a placeholder equal to the plan name until Paschal confirms each router's
-- User Manager profile names. Edit them under Admin > Plans.
insert into plans (lodge_id, name, price_kobo, duration_label, duration_minutes, data_label, data_mb, speed_label,
                   devices, router_profile_name, device_profile_name, sort_order)
select l.id, v.name, v.naira * 100, v.dur, v.minutes, v.data, v.mb, v.speed, v.devices, v.name,
       v.devices || 'device', v.sort
from lodges l cross join (values
  ('3hrs 3Mbps',                     500, '3 hours',   180, 'Unlimited', null::int, '3 Mbps',  1,  10),
  ('3hrs 20Mbps',                    700, '3 hours',   180, 'Unlimited', null,      '20 Mbps', 1,  20),
  ('Day plan',                      1000, '24 hours', 1440, 'Unlimited', null,      '20 Mbps', 1,  30),
  ('2days 4gb',                      600, '2 days',   2880, '4 GB',       4096,     '20 Mbps', 1,  40),
  ('2days 10gb',                    1500, '2 days',   2880, '10 GB',     10240,     '20 Mbps', 1,  50),
  ('7days 15gb',                    3000, '7 days',  10080, '15 GB',     15360,     '20 Mbps', 1,  60),
  ('10days 40gb',                   6000, '10 days', 14400, '40 GB',     40960,     '20 Mbps', 1,  70),
  ('Weekly unlimited (1 device)',   4000, '7 days',  10080, 'Unlimited', null,      null,      1,  80),
  ('Weekly unlimited (2 devices)',  5000, '7 days',  10080, 'Unlimited', null,      null,      2,  90),
  ('Monthly unlimited (1 device)', 12000, '30 days', 43200, 'Unlimited', null,      null,      1, 100),
  ('Monthly unlimited (2 devices)',15000, '30 days', 43200, 'Unlimited', null,      null,      2, 110)
) as v(name, naira, dur, minutes, data, mb, speed, devices, sort)
where l.active
on conflict (lodge_id, name) do nothing;
