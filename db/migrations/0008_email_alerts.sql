-- Email for notices and plan reminders, with one-click unsubscribe.
alter table customers add column if not exists email_alerts boolean not null default true;  -- plan reminders and service notices
alter table customers add column if not exists email_promos boolean not null default true;  -- offers and buy-again reminders
alter table notices add column if not exists email_sent_at timestamptz;
alter table notices add column if not exists email_sent integer not null default 0;
alter table notices add column if not exists email_failed integer not null default 0;
alter table notices add column if not exists send_email boolean not null default false;
alter table plan_reminders add column if not exists emailed integer not null default 0;
alter table notices add column if not exists send_push boolean not null default true;
