-- Service fee added on top of the plan price at checkout. amount_kobo stays the total the buyer pays.
alter table orders add column if not exists fee_kobo integer not null default 0 check (fee_kobo >= 0);
