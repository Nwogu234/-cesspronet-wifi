-- Staff alerts (CLEMENCE, 27 Dec): the site checks things itself and emails the team members who switch alerts on.
-- Each alert is kept here so nothing is lost if an email fails, and so Muse can read the list (read-only).
-- Alert text never holds WiFi codes, passwords, phone numbers or customer emails.
create table if not exists alerts (
  id          uuid primary key default gen_random_uuid(),
  kind        text not null check (kind in ('lead', 'router_offline', 'router_back', 'refund_needed', 'wrong_amount',
                                            'payments_stuck', 'low_stock', 'unpaid_code')),
  lodge_id    uuid references lodges(id) on delete set null,
  title       text not null,
  body        text not null,
  link        text,                           -- a path on this site, e.g. /admin/leads
  urgent      boolean not null default false, -- urgent ones are emailed at night too
  -- team = everyone with alerts on; security = only people with security alerts on (hidden from agents)
  audience    text not null default 'team' check (audience in ('team', 'security')),
  dedupe_key  text,                           -- the same key is not raised twice within 24 hours
  -- sent = emailed; waiting = night, goes in the 7am summary; capped = over the daily email limit;
  -- none = nobody has alerts switched on; failed = the email service refused it; summary = went in a 7am summary
  email_status text not null default 'waiting' check (email_status in ('sent', 'waiting', 'capped', 'none', 'failed', 'summary')),
  emailed_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index if not exists alerts_created on alerts (created_at desc);
create index if not exists alerts_dedupe on alerts (dedupe_key, created_at desc) where dedupe_key is not null;
create index if not exists alerts_waiting on alerts (created_at) where email_status in ('waiting', 'capped');

-- Who gets alert emails: switched on per person on the Team page. Off for everyone at first.
alter table admins add column if not exists gets_alerts boolean not null default false;
alter table admins add column if not exists gets_security_alerts boolean not null default false;

-- Set when the "not reporting" alert went out; cleared when the router reports again (one email each way).
alter table routers add column if not exists offline_alerted_at timestamptz;
