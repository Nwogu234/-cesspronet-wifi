-- CessPoints (loyalty points for WiFi buyers) and Cesspro Ambassadors (students who earn cash for
-- bringing in service customers). Rates approved by Clemence on 24 Dec 2026:
--   points: 1 point per N10 of plan price, a free day costs 1,000 points, points last 90 days;
--   commission: 10% of the labour fee, 3% of the whole job for solar.
-- Points never turn into cash, and commission is never paid in points: two separate ledgers.

-- ---------------------------------------------------------------- CessPoints
-- A plan can be taken with points instead of money when points_cost is set. Only the day plan, for now.
alter table plans add column if not exists points_cost integer check (points_cost is null or points_cost > 0);
update plans set points_cost = 1000 where router_profile_name = 'NEW-DAY-20M' and points_cost is null;

-- An order paid with points has amount 0 and points_spent > 0. It is still fulfilled by fulfil_order,
-- so a code is handed out exactly as for a paid order and can never be sold twice.
alter table orders add column if not exists points_spent integer not null default 0 check (points_spent >= 0);
alter table orders drop constraint if exists orders_amount_kobo_check;
alter table orders add constraint orders_amount_or_points check (amount_kobo > 0 or (amount_kobo = 0 and points_spent > 0));

-- Points are kept in lots: each paid order makes one lot that lasts 90 days. Spending takes from the lot that
-- runs out first. A lot past its date simply stops counting, so no clean-up job is needed.
create table point_lots (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  is_test     boolean not null default false,
  source      text not null check (source in ('order', 'adjust')),
  order_id    uuid unique references orders(id),          -- one lot per paid order, so settling twice adds nothing
  points      integer not null check (points > 0),
  remaining   integer not null check (remaining >= 0 and remaining <= points),
  expires_at  timestamptz not null,
  note        text check (note is null or length(note) <= 300),
  created_by  uuid references admins(id) on delete set null,
  created_at  timestamptz not null default now(),
  check ((source = 'order') = (order_id is not null))
);
create index point_lots_balance on point_lots (customer_id, is_test, expires_at) where remaining > 0;

-- Every spend, and every staff deduction, with what it bought.
create table point_spends (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  is_test     boolean not null default false,
  kind        text not null check (kind in ('reward', 'adjust', 'refund')),
  points      integer not null check (points > 0),
  order_id    uuid references orders(id),                 -- the free plan it bought
  note        text check (note is null or length(note) <= 300),
  created_by  uuid references admins(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index point_spends_customer on point_spends (customer_id, is_test, created_at desc);

-- Thank-you for early customers: real plans bought in the last 90 days earn their points now,
-- each lot lasting 90 days from the day it was bought.
insert into point_lots (customer_id, is_test, source, order_id, points, remaining, expires_at, created_at)
select o.customer_id, o.is_test, 'order', o.id, (o.amount_kobo - o.fee_kobo) / 1000, (o.amount_kobo - o.fee_kobo) / 1000,
       coalesce(o.paid_at, o.created_at) + interval '90 days', coalesce(o.paid_at, o.created_at)
  from orders o
 where o.status = 'fulfilled' and not o.is_test and o.points_spent = 0
   and (o.amount_kobo - o.fee_kobo) >= 1000
   and coalesce(o.paid_at, o.created_at) > now() - interval '90 days'
on conflict (order_id) do nothing;

-- ---------------------------------------------------------------- Ambassadors
create table ambassadors (
  id             uuid primary key default gen_random_uuid(),
  customer_id    uuid not null unique references customers(id) on delete cascade,
  code           text not null unique check (code ~ '^[A-Z0-9]{4,12}$'),
  status         text not null default 'active' check (status in ('active', 'paused')),
  bank_name      text check (bank_name is null or length(bank_name) <= 80),
  account_number text check (account_number is null or account_number ~ '^[0-9]{10}$'),
  account_name   text check (account_name is null or length(account_name) <= 120),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  paused_by      uuid references admins(id) on delete set null
);

-- Which ambassador sent a quote request. Set from their link or code; a Lord admin can remove it.
alter table service_leads add column if not exists ambassador_id uuid references ambassadors(id) on delete set null;
create index if not exists service_leads_ambassador on service_leads (ambassador_id, created_at desc) where ambassador_id is not null;

-- The labour part of a job's price: commission on most jobs is a share of this, so thin margins on
-- materials are not given away.
alter table service_jobs add column if not exists labour_kobo bigint check (labour_kobo is null or labour_kobo >= 0);

-- One commission per job. Worked out when the job is done and paid in full; a Lord admin approves it
-- once the 14-day wait has passed, then marks it paid after sending the bank transfer.
create table commissions (
  id             uuid primary key default gen_random_uuid(),
  ambassador_id  uuid not null references ambassadors(id) on delete restrict,
  job_id         uuid not null unique references service_jobs(id) on delete restrict,
  rule           text not null check (rule in ('labour', 'solar')),
  basis_kobo     bigint not null check (basis_kobo >= 0),
  rate_bp        integer not null check (rate_bp between 0 and 10000),   -- basis points: 1000 = 10%
  amount_kobo    bigint not null check (amount_kobo >= 0),
  status         text not null default 'waiting' check (status in ('waiting', 'approved', 'paid', 'cancelled')),
  payable_from   timestamptz not null,                                     -- 14 days after the job was paid in full
  note           text check (note is null or length(note) <= 500),
  approved_by    uuid references admins(id) on delete set null,
  approved_at    timestamptz,
  paid_by        uuid references admins(id) on delete set null,
  paid_at        timestamptz,
  transfer_ref   text check (transfer_ref is null or length(transfer_ref) <= 120),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((status in ('approved', 'paid')) = (approved_at is not null)),
  check ((status = 'paid') = (paid_at is not null))
);
create index commissions_status on commissions (status, payable_from);

alter table point_lots enable row level security;
alter table point_spends enable row level security;
alter table ambassadors enable row level security;
alter table commissions enable row level security;
