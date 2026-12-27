-- Leads that Muse finds online (CLEMENCE, 27 Dec): people in Nigeria asking in public for Starlink, solar, CCTV,
-- networking or hotel and business work. They never asked Cesspro, so they are kept apart from service_leads.
-- Design: docs/found-leads.md. Nobody replies before a team member allowed to OK leads marks one "ok".
-- Only what the person posted in public is kept. Closed ones are deleted after 90 days (daily cron).
create table if not exists found_leads (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  added_by      uuid references admins(id) on delete set null,       -- the agent account (or person) that added it
  service       text not null check (service in ('starlink', 'solar_install', 'solar_purchase', 'cctv', 'networking', 'hotel_business')),
  who           text not null check (length(who) between 1 and 120), -- name or handle as shown on the post
  town          text check (town is null or length(town) <= 80),
  state         text check (state is null or length(state) <= 40),
  need          text not null check (length(need) between 1 and 1000), -- their words, short quote from the post
  posted_on     date not null,
  source_url    text not null check (source_url ~ '^https://' and length(source_url) <= 500),
  url_key       text not null unique,                                 -- normalised link, so a post is added only once
  source_group  text check (source_group is null or length(source_group) <= 160), -- group, page or site name
  draft_reply   text not null check (length(draft_reply) between 1 and 1500),
  status        text not null default 'to_check'
                check (status in ('to_check', 'ok', 'replied', 'talking', 'not_fit', 'no_answer')),
  ok_by         uuid references admins(id) on delete set null,
  ok_at         timestamptz,
  replied_by    uuid references admins(id) on delete set null,
  replied_at    timestamptz,
  closed_at     timestamptz,                                          -- set for not_fit / no_answer; deleted 90 days later
  notes         text check (notes is null or length(notes) <= 2000),
  lead_id       uuid references service_leads(id) on delete set null, -- the normal lead made once they answered
  -- Room for the student board later (part 2). Not used yet.
  job_size      text check (job_size is null or job_size in ('small', 'big')), -- big jobs stay with Paschal
  claimed_by    uuid references ambassadors(id) on delete set null,
  claimed_at    timestamptz,
  -- A lead can only be replied to after someone marked it OK.
  constraint found_leads_ok_first check (status in ('to_check', 'not_fit') or (ok_by is not null and ok_at is not null)),
  constraint found_leads_claim_ok check (claimed_by is null or (job_size = 'small' and ok_at is not null))
);
create index if not exists found_leads_status on found_leads (status, created_at desc);
create index if not exists found_leads_closed on found_leads (closed_at) where closed_at is not null;
alter table found_leads enable row level security;

-- Who may mark a found lead "OK to reply". Off for everyone; a Lord admin switches it on per person on Team.
alter table admins add column if not exists approves_found_leads boolean not null default false;

-- Agent keys: 'full' = everything agents may do (as before); 'leads' = only adding found leads.
alter table agent_tokens add column if not exists scope text not null default 'full';
alter table agent_tokens drop constraint if exists agent_tokens_scope;
alter table agent_tokens add constraint agent_tokens_scope check (scope in ('full', 'leads'));

-- Activity page: approvals and replies are logged under 'lead' (already allowed). Alerts: summary only, no new kind.

-- A normal lead made from a found lead, once the person answered, is marked as such on the Leads page.
alter table service_leads drop constraint if exists service_leads_source_check;
alter table service_leads add constraint service_leads_source_check check (source in ('website', 'manual', 'found'));
