-- Team logins. The top role is still stored as 'owner'; the site calls it "Lord admin".
-- An admin login can be linked to a customer account, so that person signs in to /admin
-- with the same email (or phone) and password they use on the site. Only a Lord admin can
-- give, change or take away admin access.
alter table admins add column if not exists customer_id uuid unique references customers(id);
alter table admins alter column password_hash drop not null;
alter table admins add column if not exists granted_by uuid references admins(id);
alter table admins add column if not exists granted_at timestamptz;
alter table admins add column if not exists changed_at timestamptz;
do $$ begin
  alter table admins add constraint admins_has_login check (password_hash is not null or customer_id is not null);
exception when duplicate_object then null; end $$;

-- Failed admin logins, to slow down password guessing. Only "who" (as typed, lower case) and the time.
create table if not exists admin_login_attempts (
  id  bigserial primary key,
  who text not null,
  ok  boolean not null,
  at  timestamptz not null default now()
);
create index if not exists admin_login_attempts_who on admin_login_attempts (who, at desc);
alter table admin_login_attempts enable row level security;
