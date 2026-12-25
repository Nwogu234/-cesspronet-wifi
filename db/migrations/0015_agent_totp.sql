-- Agent accounts (Muse) and two-step login (TOTP) for people. Design: docs/agent-and-2fa-design.md.
-- Schema only: no code uses these yet. An agent account has no password and no /admin login; it works only
-- through /api/agent/* with a token. Every agent call and every router command it asks for is attributable.

-- 1. Role. 'agent' sits beside 'owner' (Lord admin) and 'admin'.
alter type admin_role add value if not exists 'agent';

-- An agent has no password and no linked customer login, so admins_has_login (from 0014) must allow it.
-- The role check is written as text, because a new enum value can't be used in the transaction that adds it.
alter table admins drop constraint if exists admins_has_login;
alter table admins add constraint admins_has_login
  check (password_hash is not null or customer_id is not null or role::text = 'agent');
-- ...and an agent can never have a password or a customer login, so it can never sign in to /admin.
alter table admins drop constraint if exists admins_agent_no_login;
alter table admins add constraint admins_agent_no_login
  check (role::text <> 'agent' or (password_hash is null and customer_id is null));

-- 2. Agent tokens: sha256 at rest, at most 30 days, one live token per agent account.
create table if not exists agent_tokens (
  id            uuid primary key default gen_random_uuid(),
  admin_id      uuid not null references admins(id) on delete restrict,
  token_hash    text not null unique,
  created_by    uuid not null references admins(id),
  created_at    timestamptz not null default now(),
  expires_at    timestamptz not null,
  revoked_at    timestamptz,
  revoked_by    uuid references admins(id),
  last_used_at  timestamptz,
  last_used_ip  text,
  constraint agent_tokens_max_30_days check (expires_at <= created_at + interval '30 days'),
  constraint agent_tokens_hash_shape check (token_hash ~ '^[0-9a-f]{64}$')
);
create unique index if not exists agent_tokens_one_live on agent_tokens (admin_id) where revoked_at is null;
alter table agent_tokens enable row level security;

-- 3. Every agent request, refused ones too. Kept 1 year (it holds IPs); the daily cron deletes older rows.
create table if not exists agent_calls (
  id        bigserial primary key,
  token_id  uuid references agent_tokens(id) on delete set null,
  admin_id  uuid references admins(id) on delete set null,
  at        timestamptz not null default now(),
  ip        text,
  method    text not null,
  path      text not null,
  status    smallint not null
);
create index if not exists agent_calls_at on agent_calls (at);
create index if not exists agent_calls_admin on agent_calls (admin_id, at desc);
alter table agent_calls enable row level security;

-- 4. Router commands: new kinds, a confirm step, and which token (if any) asked.
alter type router_command_kind add value if not exists 'service_set';
alter type router_command_kind add value if not exists 'backup_pull';
alter type router_command_status add value if not exists 'awaiting_confirm';
alter table router_commands add column if not exists via_token    uuid references agent_tokens(id);
alter table router_commands add column if not exists confirmed_by uuid references admins(id);
alter table router_commands add column if not exists confirmed_at timestamptz;

-- Router-side id (.id, e.g. *1A) per hotspot user, so agents can act without ever seeing the full code.
alter table router_users add column if not exists ros_id text;

-- Backups: metadata only. The file itself stays age-encrypted on the Oracle server, never here.
create table if not exists router_backups (
  id          uuid primary key default gen_random_uuid(),
  router_id   uuid not null references routers(id) on delete restrict,
  command_id  uuid references router_commands(id),
  file_name   text not null check (file_name ~ '^[A-Za-z0-9._-]{1,120}$'),
  bytes       bigint not null check (bytes >= 0),
  sha256      text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  taken_at    timestamptz not null default now()
);
create index if not exists router_backups_router on router_backups (router_id, taken_at desc);
alter table router_backups enable row level security;

-- 5. TOTP for people. The secret is AES-256-GCM sealed with env TOTP_KEY; recovery codes are sha256.
alter table admins add column if not exists totp_secret_enc  text;         -- base64(iv || ciphertext || tag)
alter table admins add column if not exists totp_enabled_at  timestamptz;  -- set only after a live code AND a recovery code both worked
alter table admins add column if not exists totp_last_step   bigint;       -- each 30 s step is accepted once
alter table admins add column if not exists totp_reset_at    timestamptz;  -- last reset (by a Lord admin, or the one-off env flag)
alter table admins add column if not exists totp_reset_by    uuid references admins(id);

create table if not exists admin_recovery_codes (
  id         uuid primary key default gen_random_uuid(),
  admin_id   uuid not null references admins(id) on delete cascade,
  code_hash  text not null unique check (code_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  used_at    timestamptz
);
create index if not exists admin_recovery_codes_admin on admin_recovery_codes (admin_id) where used_at is null;
alter table admin_recovery_codes enable row level security;
