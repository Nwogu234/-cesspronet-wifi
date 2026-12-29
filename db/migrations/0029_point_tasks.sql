-- "Earn more CessPoints" tasks (CLEMENCE, 29 Dec 2026): small one-off actions, such as turning on alerts or installing
-- the app, each worth points once per customer, and only after their first real purchase.
alter table point_lots drop constraint if exists point_lots_source_check;
alter table point_lots add constraint point_lots_source_check check (source in ('order', 'adjust', 'task'));

create table if not exists point_task_claims (
  customer_id uuid not null references customers(id) on delete cascade,
  task        text not null check (task ~ '^[a-z_]{2,30}$'),
  lot_id      uuid references point_lots(id) on delete set null,
  claimed_at  timestamptz not null default now(),
  primary key (customer_id, task)
);
alter table point_task_claims enable row level security;
