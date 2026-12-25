-- People management. Run once in the Supabase SQL Editor, after the earlier migrations. Safe to run twice.
-- New projects get this from schema.sql.
--
-- 1. People are changed by small functions that edit ONE person inside the database, so two people adding
--    names at the same moment can no longer overwrite each other (the app used to send the whole list back).
-- 2. A person who has expenses can be hidden ("archived") but not deleted, so old balances stay correct.

-- a member adds a person; the new person's id comes from the app
create or replace function add_person(p_group uuid, p_id text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare nm text := trim(p_name);
begin
  if not is_member(p_group) then raise exception 'No access to this group'; end if;
  if nm = '' or length(nm) > 60 then raise exception 'A name needs 1 to 60 characters'; end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9-]{1,40}$' then raise exception 'Invalid person id'; end if;
  -- lock the group row so two additions queue up instead of overwriting each other
  perform 1 from groups where id = p_group for update;
  if exists (select 1 from groups g, jsonb_array_elements(g.members) m
              where g.id = p_group and (m->>'id' = p_id or lower(m->>'name') = lower(nm))) then
    raise exception 'That name is already in the group';
  end if;
  update groups set members = members || jsonb_build_array(jsonb_build_object('id', p_id, 'name', nm))
   where id = p_group;
end $$;

create or replace function rename_person(p_group uuid, p_id text, p_name text) returns void
language plpgsql security definer set search_path = public as $$
declare nm text := trim(p_name);
begin
  if not is_member(p_group) then raise exception 'No access to this group'; end if;
  if nm = '' or length(nm) > 60 then raise exception 'A name needs 1 to 60 characters'; end if;
  perform 1 from groups where id = p_group for update;
  if not exists (select 1 from groups g, jsonb_array_elements(g.members) m where g.id = p_group and m->>'id' = p_id) then
    raise exception 'No such person in this group';
  end if;
  if exists (select 1 from groups g, jsonb_array_elements(g.members) m
              where g.id = p_group and m->>'id' <> p_id and lower(m->>'name') = lower(nm)) then
    raise exception 'That name is already in the group';
  end if;
  update groups set members = (
    select jsonb_agg(case when m->>'id' = p_id then m || jsonb_build_object('name', nm) else m end order by ord)
      from jsonb_array_elements(members) with ordinality t(m, ord))
   where id = p_group;
end $$;

-- hide (true) or show (false) a person. Archived people stay in balances and history but are left out of new expenses.
create or replace function archive_person(p_group uuid, p_id text, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_group) then raise exception 'No access to this group'; end if;
  perform 1 from groups where id = p_group for update;
  if not exists (select 1 from groups g, jsonb_array_elements(g.members) m where g.id = p_group and m->>'id' = p_id) then
    raise exception 'No such person in this group';
  end if;
  update groups set members = (
    select jsonb_agg(case when m->>'id' = p_id
                          then (case when p_archived then m || '{"archived": true}'::jsonb else m - 'archived' end)
                          else m end order by ord)
      from jsonb_array_elements(members) with ordinality t(m, ord))
   where id = p_group;
end $$;

-- delete a person for good: only if no expense or payment mentions them (as payer, receiver or in a split)
create or replace function remove_person(p_group uuid, p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_member(p_group) then raise exception 'No access to this group'; end if;
  perform 1 from groups where id = p_group for update;
  if not exists (select 1 from groups g, jsonb_array_elements(g.members) m where g.id = p_group and m->>'id' = p_id) then
    raise exception 'No such person in this group';
  end if;
  if exists (select 1 from expenses e where e.group_id = p_group and (
        e.data->>'payer' = p_id or e.data->>'to' = p_id or (e.data ? 'w' and (e.data->'w') ? p_id))) then
    raise exception 'This person has expenses, hide them instead of deleting';
  end if;
  if (select jsonb_array_length(members) from groups where id = p_group) <= 2 then
    raise exception 'A group needs at least two people';
  end if;
  update groups set members = (select coalesce(jsonb_agg(m order by ord), '[]'::jsonb)
                                 from jsonb_array_elements(members) with ordinality t(m, ord) where m->>'id' <> p_id)
   where id = p_group;
end $$;

-- the app no longer rewrites the members list, so members lose the right to update the groups table at all
revoke update on groups from authenticated;
drop policy if exists groups_update on groups;

revoke execute on function add_person(uuid,text,text), rename_person(uuid,text,text), archive_person(uuid,text,boolean), remove_person(uuid,text) from public, anon;
grant execute on function add_person(uuid,text,text), rename_person(uuid,text,text), archive_person(uuid,text,boolean), remove_person(uuid,text) to authenticated;
