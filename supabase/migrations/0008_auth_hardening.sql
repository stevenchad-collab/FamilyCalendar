-- Auth hardening, applied in production 2026-12-11.

-- Invites: members can read; only owners/editors can create or change.
-- Replaces inv_member, which let viewers create or edit invites and so
-- grant themselves (or a second account) editor access.
drop policy if exists inv_member on calendar_invites;
drop policy if exists inv_read on calendar_invites;
create policy inv_read on calendar_invites for select using (is_member(calendar_id));
drop policy if exists inv_write on calendar_invites;
create policy inv_write on calendar_invites for all
  using (can_edit(calendar_id)) with check (can_edit(calendar_id));

-- Pin search_path on every SECURITY DEFINER function in public, so a caller
-- can't shadow tables or functions they reference by changing search_path.
-- Covers only functions that exist when this runs: give any new SECURITY
-- DEFINER function its own "set search_path = public, extensions".
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
  loop
    execute format('alter function %s set search_path = public, extensions', f.sig);
  end loop;
end $$;
