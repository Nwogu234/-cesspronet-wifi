-- Customers can log in with phone or email, so an email may belong to one account only.
update customers set email = lower(btrim(email)) where email is not null;
update customers set email = null where email = '';
create unique index if not exists customers_email_unique on customers (lower(email)) where email is not null;
