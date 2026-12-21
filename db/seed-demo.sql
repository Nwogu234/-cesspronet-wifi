-- DEMO DATA ONLY. Made-up plans, prices and codes so the site can be tried in test mode.
-- Never run this on the live database.
insert into lodges (name, slug, router_identity) values
  ('BGL', 'bgl', 'BGL ROUTER'),
  ('Lospino A', 'lospino-a', 'Lospino A'),
  ('Lospino B', 'lospino-b', 'Lospino B'),
  ('Pink Lodge', 'pink-lodge', 'PINK LODGE ROUTER')
on conflict do nothing;
insert into plans (lodge_id, name, price_kobo, duration_label, data_label, devices, router_profile_name, device_profile_name, low_stock_threshold)
select l.id, v.name, v.price, v.dur, v.data, 1, v.name, '1device', 2
from lodges l join (values
  ('pink-lodge', '2days 6gb', 100000, '2 days', '6 GB'),
  ('pink-lodge', 'weekly',    250000, '7 days', null),
  ('lospino-a',  'Day plan',   50000, '1 day',  null)
) as v(slug, name, price, dur, data) on v.slug = l.slug
on conflict do nothing;
select import_codes('[
  {"code":"DEMO1","lodge":"Pink Lodge","plan":"2days 6gb","batch":"DEMO"},
  {"code":"DEMO2","lodge":"Pink Lodge","plan":"2days 6gb","batch":"DEMO"},
  {"code":"DEMO3","lodge":"Pink Lodge","plan":"2days 6gb","batch":"DEMO"},
  {"code":"DEMOW1","lodge":"Pink Lodge","plan":"weekly","batch":"DEMO"},
  {"code":"DEMOD1","lodge":"Lospino A","plan":"Day plan","batch":"DEMO"}
]'::jsonb, null, 'demo seed');
