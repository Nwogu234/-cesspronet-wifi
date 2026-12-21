-- Address of each lodge router's hotspot login page, e.g. http://10.5.50.1/login
-- Used for the "I already have a code" and "Connect now" buttons. Set by an admin, never taken from a link.
alter table lodges add column if not exists hotspot_login_url text
  check (hotspot_login_url is null or hotspot_login_url ~ '^https?://[^\s?#]+$');
