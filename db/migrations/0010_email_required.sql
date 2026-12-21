-- Email is the main way to identify a customer; phone is optional (new accounts must give an email, checked in the app).
alter table customers alter column phone drop not null;
