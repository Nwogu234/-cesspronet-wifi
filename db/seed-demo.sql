-- DEMO DATA ONLY. Made-up plans, prices and codes so the site can be tried in test mode.
-- Never run this on the live database.
insert into lodges (name, slug, router_identity) values
  ('OKC Lodge', 'okc-lodge', 'PINK LODGE ROUTER'),
  ('Lospino A', 'lospino-a', 'Lospino A'),
  ('Lospino D', 'lospino-d', 'Lospino B'),
  ('BGL Old', 'bgl-old', 'BGL ROUTER'),
  ('BGL New', 'bgl-new', null)
on conflict do nothing;
insert into plans (lodge_id, name, price_kobo, duration_label, data_label, devices, router_profile_name, device_profile_name, low_stock_threshold)
select l.id, v.name, v.price, v.dur, v.data, 1, v.name, '1device', 2
from lodges l join (values
  ('okc-lodge', '2days 6gb', 100000, '2 days', '6 GB'),
  ('okc-lodge', 'weekly',    250000, '7 days', null),
  ('lospino-a',  'Day plan',   50000, '1 day',  null)
) as v(slug, name, price, dur, data) on v.slug = l.slug
on conflict do nothing;
select import_codes('[
  {"code":"DEMO1","lodge":"OKC Lodge","plan":"2days 6gb","batch":"DEMO"},
  {"code":"DEMO2","lodge":"OKC Lodge","plan":"2days 6gb","batch":"DEMO"},
  {"code":"DEMO3","lodge":"OKC Lodge","plan":"2days 6gb","batch":"DEMO"},
  {"code":"DEMOW1","lodge":"OKC Lodge","plan":"weekly","batch":"DEMO"},
  {"code":"DEMOD1","lodge":"Lospino A","plan":"Day plan","batch":"DEMO"}
]'::jsonb, null, 'demo seed', true);
