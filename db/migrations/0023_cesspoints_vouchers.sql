-- CessPoints vouchers (CLEMENCE, 27 Dec 2026): while buying any plan, points can be swapped for a voucher of 1 to 3
-- free days. A voucher is one or more Day codes, each its own order paid with points, made when the plan's payment
-- succeeds. The first day's order is the voucher; the other days point to it; all point to the paid order (free_with).
-- A voucher must be started within 30 days (use_by), or its codes are switched off.
alter table orders add column if not exists voucher_of uuid references orders(id) on delete restrict;
alter table orders add column if not exists use_by timestamptz;
alter table orders add column if not exists free_with uuid references orders(id) on delete restrict;
create index if not exists orders_free_with_idx on orders (free_with) where free_with is not null;
alter table orders add column if not exists voucher_day smallint check (voucher_day between 1 and 10);
create index if not exists orders_voucher_of_idx on orders (voucher_of) where voucher_of is not null;
create index if not exists orders_use_by_idx on orders (use_by) where use_by is not null;
-- Unused vouchers past their date are switched off on the router by the site itself, not by a staff member.
alter table router_commands alter column requested_by drop not null;
