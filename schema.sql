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

alter table groups enable row level security;
alter table access enable row level security;
alter table expenses enable row level security;

create policy groups_read   on groups for select to authenticated using (is_member(id));
create policy groups_update on groups for update to authenticated using (is_member(id)) with check (is_member(id));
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
-- members may add people but cannot change the owner or the currency
grant select, delete on groups to authenticated;
grant update (name, members) on groups to authenticated;
grant select, insert, delete on access to authenticated;
grant select, insert, update, delete on expenses to authenticated;
revoke execute on function create_group(text,text,jsonb), is_member(uuid), is_owner(uuid), transfer_ownership(uuid,text) from public, anon;
grant execute on function create_group(text,text,jsonb), is_member(uuid), is_owner(uuid), transfer_ownership(uuid,text) to authenticated;

-- live updates
alter publication supabase_realtime add table groups, access, expenses;
