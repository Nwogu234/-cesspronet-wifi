-- The five lodges, one router each. router_identity is the router's name in MikroTik (OKC Lodge's router is
-- still called PINK LODGE ROUTER, Lospino D's is still Lospino B). BGL New is a new router: set its name under
-- Admin > Lodges once Paschal has named it. Plans: run db/seed-plans.sql after this.
insert into lodges (name, slug, router_identity) values
  ('OKC Lodge', 'okc-lodge', 'PINK LODGE ROUTER'),
  ('Lospino A', 'lospino-a', 'Lospino A'),
  ('Lospino D', 'lospino-d', 'Lospino B'),
  ('BGL Old', 'bgl-old', 'BGL ROUTER'),
  ('BGL New', 'bgl-new', null)
on conflict do nothing;
