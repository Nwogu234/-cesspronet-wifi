-- The four lodges, with the router names shown in MKController.
-- Plans are NOT seeded: real prices and profile values must come from Paschal. Add them under Admin > Plans.
insert into lodges (name, slug, router_identity) values
  ('BGL', 'bgl', 'BGL ROUTER'),
  ('Lospino A', 'lospino-a', 'Lospino A'),
  ('Lospino B', 'lospino-b', 'Lospino B'),
  ('Pink Lodge', 'pink-lodge', 'PINK LODGE ROUTER')
on conflict do nothing;
