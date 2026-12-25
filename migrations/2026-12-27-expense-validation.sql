-- The database refuses expenses that make no sense, whatever client sends them. Run once, after the others.
-- Safe to run twice. New projects get this from schema.sql.
--
-- NOT VALID checks every NEW or CHANGED row without failing on rows saved earlier, and never stops anyone reading them.
-- Run `alter table expenses validate constraint expenses_data_ok;` later if you want old rows checked too.

create or replace function expense_ok(gid uuid, d jsonb) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare mem jsonb; ids text[]; k text; v numeric; typ text := d->>'type';
begin
  if jsonb_typeof(d) is distinct from 'object' or typ is null or typ not in ('exp', 'pay') then return false; end if;
  if jsonb_typeof(d->'amount') is distinct from 'number' then return false; end if;
  if (d->>'amount')::numeric <= 0 or (d->>'amount')::numeric <> trunc((d->>'amount')::numeric)
     or (d->>'amount')::numeric > 100000000000 then return false; end if;
  if coalesce(d->>'cur', '') !~ '^[A-Z]{3}$' then return false; end if;
  if coalesce(d->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$' then return false; end if;
  select members into mem from groups where id = gid;
  if mem is null then return false; end if;
  select array_agg(m->>'id') into ids from jsonb_array_elements(mem) m;
  if not (coalesce(d->>'payer', '') = any(ids)) then return false; end if;
  if typ = 'pay' then
    return coalesce(d->>'to', '') = any(ids) and (d->>'to') <> (d->>'payer');
  end if;
  if length(coalesce(d->>'desc', '')) not between 1 and 200 then return false; end if;
  if jsonb_typeof(d->'w') is distinct from 'object' or d->'w' = '{}'::jsonb then return false; end if;
  for k, v in select key, case when jsonb_typeof(value) = 'number' then (value #>> '{}')::numeric else -1 end
                from jsonb_each(d->'w') loop
    if not (k = any(ids)) or v <= 0 then return false; end if;
  end loop;
  return true;
end $$;

alter table expenses drop constraint if exists expenses_data_ok;
alter table expenses add constraint expenses_data_ok check (expense_ok(group_id, data)) not valid;
revoke execute on function expense_ok(uuid, jsonb) from public, anon;
grant execute on function expense_ok(uuid, jsonb) to authenticated;
