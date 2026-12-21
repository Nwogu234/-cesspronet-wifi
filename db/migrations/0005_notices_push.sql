-- Maintenance notices, promotions and push notifications.
-- A notice can show as a banner on the WiFi pages, be sent as a push notification, or both.

create table if not exists notices (
  id           uuid primary key default gen_random_uuid(),
  kind         text not null check (kind in ('maintenance', 'outage', 'promo', 'info')),
  lodge_id     uuid references lodges(id) on delete cascade,   -- null = every lodge
  title        text not null check (length(title) between 1 and 80),
  body         text not null default '' check (length(body) <= 600),
  link_url     text check (link_url is null or link_url ~ '^/([^/\\].*)?$'),  -- a path on this site only
  show_on_site boolean not null default true,
  starts_at    timestamptz not null default now(),   -- banner shows from
  ends_at      timestamptz,                          -- banner hides after (null = until ended by hand)
  push_at      timestamptz,                          -- send a push at this time (null = no push)
  push_sent_at timestamptz,
  push_sent    integer not null default 0,
  push_failed  integer not null default 0,
  created_by   uuid references admins(id),
  created_at   timestamptz not null default now(),
  ended_at     timestamptz,
  check (ends_at is null or ends_at > starts_at)
);
create index if not exists notices_live on notices (starts_at) where ended_at is null;

-- One row per phone or browser that said yes to notifications.
create table if not exists push_subscriptions (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid references customers(id) on delete cascade,
  lodge_id     uuid references lodges(id) on delete set null,  -- lodge they were at when they subscribed
  endpoint     text not null unique check (endpoint ~ '^https://'),
  p256dh       text not null,
  auth         text not null,
  wants_promos boolean not null default true,
  user_agent   text,
  created_at   timestamptz not null default now(),
  last_sent_at timestamptz,
  fail_count   integer not null default 0
);
create index if not exists push_subscriptions_customer on push_subscriptions (customer_id);

-- Plan reminders sent, at most one per order per stage (ending, ended, again_2d, again_7d, again_14d).
create table if not exists plan_reminders (
  order_id    uuid not null references orders(id) on delete cascade,
  stage       text not null,
  due_at      timestamptz not null,
  sent_at     timestamptz not null default now(),
  sent        integer not null default 0,
  failed      integer not null default 0,
  primary key (order_id, stage)
);

-- On or off switches the admin can change without a deploy.
create table if not exists settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
insert into settings (key, value) values ('plan_reminders', 'on'), ('comeback_reminders', 'on') on conflict do nothing;
