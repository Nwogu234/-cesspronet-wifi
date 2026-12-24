-- Router panel ("our own MKController"): what each lodge router reports, and the commands staff send to it.
-- A router (or the tunnel worker acting for it) talks to the site with its own agent token: it reports its
-- state, collects queued commands and reports how each one went. The site never reaches into a router itself.

create type router_command_kind as enum ('create_users', 'top_up', 'disable_user', 'enable_user', 'kick');
create type router_command_status as enum ('queued', 'sent', 'done', 'failed', 'cancelled');

create table routers (
  id                 uuid primary key default gen_random_uuid(),
  lodge_id           uuid not null unique references lodges(id) on delete restrict,
  agent_token_hash   text unique,              -- sha256 of the agent token; the token itself is shown once
  token_created_at   timestamptz,
  last_seen_at       timestamptz,
  identity           text,                     -- /system identity as the router reports it
  routeros_version   text,
  board              text,
  uptime_seconds     bigint,
  cpu_load           smallint,
  router_clock       timestamptz,              -- the router's own clock at the last report
  clock_skew_seconds integer,                  -- router clock minus server clock at the last report
  active_sessions    integer,
  created_at         timestamptz not null default now()
);

-- One row per hotspot user on the router (name = the code). Replaced wholesale on each full report.
create table router_users (
  router_id         uuid not null references routers(id) on delete cascade,
  name              text not null,
  profile           text,
  comment           text,
  disabled          boolean not null default false,
  bytes_in          bigint not null default 0,
  bytes_out         bigint not null default 0,
  limit_bytes_total bigint,
  uptime_seconds    bigint,
  activated_at      timestamptz,               -- parsed from the ACT: stamp in the comment
  expires_at        timestamptz,               -- parsed from the EXP: stamp in the comment
  updated_at        timestamptz not null default now(),
  primary key (router_id, name)
);

create table router_sessions (
  router_id      uuid not null references routers(id) on delete cascade,
  user_name      text not null,
  mac            text,
  address        text,
  uptime_seconds bigint,
  bytes_in       bigint,
  bytes_out      bigint,
  seen_at        timestamptz not null default now()
);
create index router_sessions_router_idx on router_sessions (router_id);

-- Interface byte counters per report, for traffic over time.
create table router_traffic (
  router_id uuid not null references routers(id) on delete cascade,
  at        timestamptz not null default now(),
  rx_bytes  bigint not null,
  tx_bytes  bigint not null,
  primary key (router_id, at)
);

-- Every control action, who asked for it, and what the router said. Nothing is ever deleted from here.
create table router_commands (
  id           uuid primary key default gen_random_uuid(),
  router_id    uuid not null references routers(id) on delete restrict,
  kind         router_command_kind not null,
  payload      jsonb not null,
  status       router_command_status not null default 'queued',
  requested_by uuid not null references admins(id),
  requested_at timestamptz not null default now(),
  sent_at      timestamptz,
  done_at      timestamptz,
  result       jsonb
);
create index router_commands_queue_idx on router_commands (router_id, status, requested_at);
