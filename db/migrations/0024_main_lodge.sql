-- Main lodge (CLEMENCE, 27 Dec): the first lodge a customer chooses. It can change until their first purchase;
-- after that only staff change it. CessPoints are used at the main lodge only.
alter table customers add column if not exists main_lodge_id uuid references lodges(id) on delete set null;

-- People who bought before this field existed: their first real paid plan's lodge.
update customers c set main_lodge_id = f.lodge_id
  from (select distinct on (customer_id) customer_id, lodge_id from orders
         where status = 'fulfilled' and not is_test order by customer_id, paid_at nulls last, created_at) f
 where f.customer_id = c.id and c.main_lodge_id is null;
