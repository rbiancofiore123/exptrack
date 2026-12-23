-- Group owner: only the owner can delete a group, invite people or remove access.
-- Run once in the Supabase SQL Editor on an existing project (after 2026-12-23-any-currency.sql).
-- New projects get all of this from schema.sql. Safe to run twice.

alter table groups add column if not exists owner text;

-- Existing groups: the owner is the earliest row in access, which is the creator because create_group
-- inserts it first. access has no timestamp, so "earliest" means physical insert order: best effort.
-- CHECK THE RESULT with:  select name, owner from groups;   and fix any wrong one with:
--   update groups set owner = 'right@email.com' where name = 'Group name';
update groups g set owner = (select a.email from access a where a.group_id = g.id order by a.ctid limit 1)
 where owner is null;

alter table groups drop constraint if exists groups_owner_check;
alter table groups add constraint groups_owner_check check (owner = lower(owner));
do $$ begin
  if not exists (select 1 from groups where owner is null) then alter table groups alter column owner set not null; end if;
end $$;

create or replace function is_owner(gid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from groups where id = gid and owner = lower(auth.jwt() ->> 'email')) $$;

create or replace function create_group(p_name text, p_base text, p_members jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare gid uuid; me text := lower(auth.jwt() ->> 'email');
begin
  if me is null then raise exception 'Sign in first'; end if;
  insert into groups (name, base, members, owner) values (p_name, p_base, p_members, me) returning id into gid;
  insert into access values (gid, me);
  return gid;
end $$;

drop policy if exists groups_delete on groups;
create policy groups_delete on groups for delete to authenticated using (is_owner(id));
drop policy if exists access_add on access;
create policy access_add on access for insert to authenticated with check (is_owner(group_id));
drop policy if exists access_remove on access;
-- the owner can remove anyone except themselves
create policy access_remove on access for delete to authenticated
  using (is_owner(group_id) and email <> lower(auth.jwt() ->> 'email'));

-- members may still add people, but can no longer change the owner (or the currency)
revoke update on groups from authenticated;
grant update (name, members) on groups to authenticated;
grant delete on access to authenticated;
revoke execute on function is_owner(uuid) from public, anon;
grant execute on function is_owner(uuid) to authenticated;
