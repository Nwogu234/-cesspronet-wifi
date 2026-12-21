-- Cesspro Networks services: quote requests (leads) and installation jobs.

create table service_leads (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  source       text not null default 'website' check (source in ('website', 'manual')),
  name         text not null check (length(name) between 1 and 120),
  phone        text not null check (length(phone) between 7 and 20),
  email        text check (email is null or length(email) <= 200),
  organisation text check (organisation is null or length(organisation) <= 160),
  location     text check (location is null or length(location) <= 200),
  services     text[] not null default '{}',
  message      text check (message is null or length(message) <= 4000),
  status       text not null default 'new' check (status in ('new', 'contacted', 'quoted', 'won', 'lost')),
  notes        text check (notes is null or length(notes) <= 8000),
  updated_by   uuid references admins(id) on delete set null
);
create index service_leads_status on service_leads (status, created_at desc);
create index service_leads_phone_recent on service_leads (phone, created_at desc);

create table service_jobs (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  lead_id      uuid references service_leads(id) on delete set null,
  title        text not null check (length(title) between 1 and 200),
  service      text,
  client_name  text not null check (length(client_name) between 1 and 160),
  client_phone text check (client_phone is null or length(client_phone) <= 20),
  location     text check (location is null or length(location) <= 200),
  status       text not null default 'planned' check (status in ('planned', 'scheduled', 'in_progress', 'done', 'cancelled')),
  start_date   date,
  due_date     date,
  quote_kobo   bigint check (quote_kobo is null or quote_kobo >= 0),
  paid_kobo    bigint not null default 0 check (paid_kobo >= 0),
  assigned_to  text check (assigned_to is null or length(assigned_to) <= 160),
  notes        text check (notes is null or length(notes) <= 8000),
  updated_by   uuid references admins(id) on delete set null
);
create index service_jobs_status on service_jobs (status, start_date);
