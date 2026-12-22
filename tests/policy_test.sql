-- Database policy tests. Run on a fresh database built from db/migrations:
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f tests/policy_test.sql
-- Reads the database's own catalogue, not the migration text. Changes nothing.
-- Adding, removing or changing a function means changing the pinned list below, on purpose, in review.
do $$
declare
  got text;
  want text := array_to_string(array[
    'fulfil_order(text,integer,jsonb)',
    'hold_code(uuid,integer)',
    'import_codes(jsonb,uuid,text)',
    'import_codes(jsonb,uuid,text,boolean)',
    'release_hold(uuid)',
    'revoke_code(uuid,text,uuid)'
  ], ', ');
  bad text;
begin
  -- 1. The app's own functions (extension functions left out) are exactly the pinned list.
  select coalesce(string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text), '') into got
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public'
     and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
  assert got = want, format('function list changed. got: %s | pinned: %s', got, want);
  raise notice 'PASS 1 function list is the pinned list';

  -- 2. No function runs with raised rights unless it fixes its search path.
  select string_agg(p.oid::regprocedure::text, ', ') into bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%');
  assert bad is null, 'SECURITY DEFINER without search_path: ' || bad;
  raise notice 'PASS 2 no raised-rights function without a fixed search path';

  -- 3. Every table has a primary key.
  select string_agg(c.relname, ', ') into bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r'
     and not exists (select 1 from pg_constraint k where k.conrelid = c.oid and k.contype = 'p');
  assert bad is null, 'tables without a primary key: ' || bad;
  raise notice 'PASS 3 every table has a primary key';

  -- 4. Nothing in public is granted to PUBLIC (every login role).
  select string_agg(c.relname, ', ') into bad
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
     and exists (select 1 from aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where a.grantee = 0);
  assert bad is null, 'tables or views granted to PUBLIC: ' || bad;
  raise notice 'PASS 4 no table or view granted to PUBLIC';

  -- 5. One sale per code: the unique guard that stops a double sale exists.
  assert exists (select 1 from pg_indexes where schemaname = 'public' and tablename = 'orders' and indexdef ilike '%unique%code_id%'),
    'orders has no unique index on code_id';
  raise notice 'PASS 5 a code can be sold only once';
end $$;
