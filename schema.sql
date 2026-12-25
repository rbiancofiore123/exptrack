-- Splitpot schema. Run once in Supabase: SQL Editor > New query > Run.
-- The group id is the tenant id: every row belongs to one group.
create table groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  base text not null check (base ~ '^[A-Z]{3}$'),
  members jsonb not null default '[]',
  owner text not null check (owner = lower(owner))
);
create table access (
  group_id uuid not null references groups(id) on delete cascade,
  email text not null check (email = lower(email)),
  primary key (group_id, email)
);
create table expenses (
  group_id uuid not null references groups(id) on delete cascade,
  id text not null,
  data jsonb not null,
  primary key (group_id, id)
);

-- security definer: reads access without triggering its own policy
create function is_member(gid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from access where group_id = gid and email = lower(auth.jwt() ->> 'email')) $$;

create function is_owner(gid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from groups where id = gid and owner = lower(auth.jwt() ->> 'email')) $$;

-- creates a group, makes its creator the owner and gives them access, in one step
create function create_group(p_name text, p_base text, p_members jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid; me text := lower(auth.jwt() ->> 'email');
begin
  if me is null then raise exception 'Sign in first'; end if;
  insert into groups (name, base, members, owner) values (p_name, p_base, p_members, me) returning id into gid;
  insert into access values (gid, me);
  return gid;
end $$;

-- the owner hands the group to someone who already has access; the old owner stays on as a member
create function transfer_ownership(p_group uuid, p_new_owner text) returns void
language plpgsql security definer set search_path = public as $$
declare me text := lower(auth.jwt() ->> 'email'); nxt text := lower(trim(p_new_owner));
begin
  if me is null then raise exception 'Sign in first'; end if;
  if not exists (select 1 from groups where id = p_group and owner = me) then
    raise exception 'Only the owner can hand over the group';
  end if;
  if not exists (select 1 from access where group_id = p_group and email = nxt) then
    raise exception 'That person does not have access to this group';
  end if;
  update groups set owner = nxt where id = p_group;
end $$;

-- people are edited by these functions, one person at a time, so two edits at once cannot overwrite each other
-- a member adds a person; the new person's id comes from the app
create function add_person(p_group uuid, p_id text, p_name text) returns void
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

create function rename_person(p_group uuid, p_id text, p_name text) returns void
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
create function archive_person(p_group uuid, p_id text, p_archived boolean) returns void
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
create function remove_person(p_group uuid, p_id text) returns void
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

-- an expense or payment must make sense: positive whole amount, real people, a valid split
create function expense_ok(gid uuid, d jsonb) returns boolean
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

alter table expenses add constraint expenses_data_ok check (expense_ok(group_id, data));

alter table groups enable row level security;
alter table access enable row level security;
alter table expenses enable row level security;

create policy groups_read   on groups for select to authenticated using (is_member(id));
create policy groups_delete on groups for delete to authenticated using (is_owner(id));
create policy access_read   on access for select to authenticated using (is_member(group_id));
create policy access_add    on access for insert to authenticated with check (is_owner(group_id));
-- the owner can remove anyone but themselves; a member can remove only their own access (leave).
-- the owner cannot leave: they hand the group over first
create policy access_remove on access for delete to authenticated using (
  (is_owner(group_id) and email <> lower(auth.jwt() ->> 'email'))
  or (email = lower(auth.jwt() ->> 'email') and not is_owner(group_id))
);
create policy expenses_all  on expenses for all to authenticated using (is_member(group_id)) with check (is_member(group_id));

-- Supabase hands every new table to these roles by default; start from nothing and grant only what is needed
revoke all on groups, access, expenses from anon, authenticated;
-- groups are read, and deleted by the owner; people are changed only through the functions above
grant select, delete on groups to authenticated;
grant select, insert, delete on access to authenticated;
grant select, insert, update, delete on expenses to authenticated;
revoke execute on function create_group(text,text,jsonb), is_member(uuid), is_owner(uuid), transfer_ownership(uuid,text),
  add_person(uuid,text,text), rename_person(uuid,text,text), archive_person(uuid,text,boolean), remove_person(uuid,text), expense_ok(uuid,jsonb) from public, anon;
grant execute on function create_group(text,text,jsonb), is_member(uuid), is_owner(uuid), transfer_ownership(uuid,text),
  add_person(uuid,text,text), rename_person(uuid,text,text), archive_person(uuid,text,boolean), remove_person(uuid,text), expense_ok(uuid,jsonb) to authenticated;

-- live updates
alter publication supabase_realtime add table groups, access, expenses;
