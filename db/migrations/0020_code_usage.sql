-- Plan usage per sold code, copied from the router's hotspot user on every full report, so a customer can see
-- time used, time left and data used for each plan, and still see the last known figures after the router
-- has finished or removed the user. first_used_at, time_left_seconds, data_left_bytes and last_synced_at
-- already exist (0001); these two complete the picture.
alter table codes add column if not exists data_used_bytes bigint;   -- bytes in + out over the whole plan, as the router counts it
alter table codes add column if not exists ends_at timestamptz;      -- when the plan ends (router EXP: stamp, corrected for the router's clock)
