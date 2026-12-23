-- Ownership hand-over and leaving a group.
-- Run once in the Supabase SQL Editor, after 2026-12-24-group-owner.sql. Safe to run twice.
-- New projects get all of this from schema.sql.

-- The owner hands the group to someone who already has access. The old owner stays on as a normal member.
create or replace function transfer_ownership(p_group uuid, p_new_owner text) returns void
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
revoke execute on function transfer_ownership(uuid, text) from public, anon;
grant execute on function transfer_ownership(uuid, text) to authenticated;

-- The owner can remove anyone but themselves; a member can remove only their own access (leave).
-- The owner cannot leave: they must hand the group over first.
drop policy if exists access_remove on access;
create policy access_remove on access for delete to authenticated using (
  (is_owner(group_id) and email <> lower(auth.jwt() ->> 'email'))
  or (email = lower(auth.jwt() ->> 'email') and not is_owner(group_id))
);
