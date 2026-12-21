-- Email verification and password reset for customer accounts.
alter table customers add column if not exists email_verified_at timestamptz;
alter table customers add column if not exists password_changed_at timestamptz;  -- logins from before this are signed out

create table if not exists customer_tokens (
  id          uuid primary key default gen_random_uuid(),
  customer_id uuid not null references customers(id) on delete cascade,
  kind        text not null check (kind in ('verify_email', 'reset_password')),
  token_hash  text not null unique,          -- sha256 of the token in the link; the token itself is never stored
  email       text,                          -- the address being verified
  created_by  uuid references admins(id),    -- set when staff made a reset link for a phone-only account
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null,
  used_at     timestamptz
);
create index if not exists customer_tokens_customer on customer_tokens (customer_id, kind, created_at desc);
