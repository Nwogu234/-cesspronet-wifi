-- The last-resort TOTP reset (env TOTP_RESET_EMAIL) works once per deployment: the deployment id is recorded
-- here, so a variable left set by mistake does not reset two-step login again on later logins.
alter table admins add column if not exists totp_env_reset_deploy text;
