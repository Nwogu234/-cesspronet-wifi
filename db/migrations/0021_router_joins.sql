-- Add a new lodge router with one join file (design: docs/router-join-design.md).
-- A Lord admin makes a join for a lodge; the router calls in once with the join code; the Oracle worker adds its
-- tunnel and checks it; a Lord admin confirms the serial and board against the sticker; only then is the router
-- key made (and handed to the worker once, never stored in plain). The join code itself is never stored: only its hash.

create type router_join_status as enum ('waiting', 'called', 'confirmed', 'joined', 'failed', 'expired', 'removed', 'gone');

create table router_joins (
  id              uuid primary key default gen_random_uuid(),
  lodge_id        uuid not null references lodges(id) on delete restrict,
  tunnel_address  text not null check (tunnel_address ~ '^10\.77\.0\.(1[5-9]|[2-9][0-9])$'),
  slug            text not null check (slug ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  code_hash       text not null unique,
  status          router_join_status not null default 'waiting',
  expires_at      timestamptz not null,            -- the code must be used by then; after the call-in, Confirm by then + 60 min
  made_by         uuid not null references admins(id),
  made_at         timestamptz not null default now(),
  called_at       timestamptz,
  wg_public_key   text,
  cert_sha256     text,
  serial          text,
  board           text,
  identity        text,
  routeros_version text,
  worker_step     text,                            -- what the worker last said: peer_added, ready, joined, gone
  worker_at       timestamptz,
  confirmed_by    uuid references admins(id),
  confirmed_at    timestamptz,
  key_issued_at   timestamptz,
  joined_at       timestamptz,
  error           text
);

-- Every join that is not 'gone' holds (or may soon hold) a tunnel peer on the server: one per lodge, address and slug.
-- 'gone' = the worker has taken its peer, door rule, hostname and state away (or it never had any).
create unique index router_joins_open_lodge on router_joins (lodge_id) where status <> 'gone';
create unique index router_joins_open_address on router_joins (tunnel_address) where status <> 'gone';
create unique index router_joins_open_slug on router_joins (slug) where status <> 'gone';

-- Tunnel address of a router that joined this way (the first four were set up by hand and have none here).
alter table routers add column if not exists tunnel_address text unique;
