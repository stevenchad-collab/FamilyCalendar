-- Removed: allowed any signed-in user to add themselves to any calendar.
-- Owner self-insert on calendar creation is covered by mem_owner;
-- invites are claimed via the SECURITY DEFINER function claim_invites().
drop policy if exists mem_self_insert on calendar_members;
