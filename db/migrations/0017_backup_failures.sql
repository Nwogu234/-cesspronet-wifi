-- Weekly router backups (pulled by the tunnel worker, kept encrypted on the Oracle server): failures in a row,
-- so Lord admins hear about it when a router misses two backups. The backups themselves are never stored here.
alter table routers add column if not exists backup_failures integer not null default 0;
alter table routers add column if not exists last_backup_error text;
alter table routers add column if not exists last_backup_at timestamptz;
