-- When an ambassador last added or changed their bank details. A change shortly before a payout is a
-- warning sign (someone else may have got into the account), so the payout screen shows it.
alter table ambassadors add column if not exists bank_changed_at timestamptz;
