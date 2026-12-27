-- Activity record and the router code check (CLEMENCE, 27 Dec 2026).
--
-- activity_log: one row for each thing staff do in admin (sign-ins, uploads, refunds, plan and lodge changes,
-- points, team changes, notices). Sales come from orders and router actions from router_commands, which
-- already keep who and when, so they are not copied here. Rows are never edited or deleted by the app.
create table activity_log (
  id       bigserial primary key,
  at       timestamptz not null default now(),
  admin_id uuid references admins(id) on delete set null,
  kind     text not null check (kind ~ '^[a-z_]{2,30}$'),
  lodge_id uuid references lodges(id) on delete set null,
  summary  text not null check (length(summary) <= 300),   -- plain words; never a full code, phone or email
  detail   jsonb
);
create index activity_log_at on activity_log (at desc);
create index activity_log_admin on activity_log (admin_id, at desc);
alter table activity_log enable row level security;

-- When the site first saw each code on each router. router_users is replaced on every report, so without this
-- the site cannot tell an old code from one that appeared since the last report.
create table router_code_seen (
  router_id     uuid not null references routers(id) on delete cascade,
  name          text not null,
  first_seen_at timestamptz not null default now(),
  older         boolean not null default false,   -- already on the router at the first check: not flagged
  primary key (router_id, name)
);
alter table router_code_seen enable row level security;

-- Set at a router's first full report after this change; codes on it then are marked "older".
alter table routers add column if not exists codes_baselined_at timestamptz;

-- A code on a router that was not sold through the site.
--   not_in_site:  appeared on the router after the first check, and the site never made or loaded it
--   used_unsold:  a code the site knows, used on the router, with no order
create table code_flags (
  id          uuid primary key default gen_random_uuid(),
  router_id   uuid not null references routers(id) on delete cascade,
  lodge_id    uuid not null references lodges(id) on delete cascade,
  name        text not null,
  kind        text not null check (kind in ('not_in_site', 'used_unsold')),
  profile     text,
  site_plan   boolean not null default false,   -- the router profile is one of the lodge's site plans
  in_use      boolean not null default false,
  found_at    timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references admins(id) on delete set null,
  reason      text check (reason is null or length(reason) <= 300),
  unique (router_id, name, kind),
  check ((resolved_at is null) = (resolved_by is null))
);
create index code_flags_open on code_flags (found_at desc) where resolved_at is null;
alter table code_flags enable row level security;
