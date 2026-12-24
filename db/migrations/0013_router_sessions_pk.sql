-- Every table has a primary key (tests/policy_test.sql). 0012 already ran on the preview database, so it is added here.
alter table router_sessions add column if not exists id uuid not null default gen_random_uuid();
alter table router_sessions add primary key (id);
