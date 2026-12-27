-- How many times each ambassador's WhatsApp link was opened, per day. A count only: no phone numbers,
-- addresses or devices are kept. It is a guide for the ambassador and staff, never a basis for payment.
create table ambassador_click_days (
  ambassador_id uuid not null references ambassadors(id) on delete cascade,
  day           date not null,
  clicks        integer not null default 0 check (clicks >= 0),
  primary key (ambassador_id, day)
);
alter table ambassador_click_days enable row level security;
