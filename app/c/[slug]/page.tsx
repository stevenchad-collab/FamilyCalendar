import { redirect, notFound } from "next/navigation";
import { createServerSupabase } from "@/lib/supabase/server";
import { rowToCalendar, rowToType, rowToEvent } from "@/lib/types";
import CalendarApp from "./CalendarApp";

export default async function Page({ params }: { params: { slug: string } }) {
  const supabase = createServerSupabase();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // turn any pending email invites for this user into memberships
  await supabase.rpc("claim_invites");

  const { data: calRow } = await supabase.from("calendars").select("*").eq("slug", params.slug).single();
  if (!calRow) notFound();
  if (calRow.kind === "plan") redirect(`/plan/${calRow.slug}`);

  const { data: member } = await supabase.from("calendar_members").select("role").eq("calendar_id", calRow.id).eq("user_id", user.id).maybeSingle();
  // the calendar's owner counts as owner even without a membership row (matches cal_read)
  const role = calRow.owner_id === user.id ? "owner" : (member?.role as "owner" | "editor" | "viewer" | undefined) || "viewer";

  const [{ data: typeRows }, { data: eventRows }, { data: calList }] = await Promise.all([
    supabase.from("event_types").select("*").eq("calendar_id", calRow.id).order("sort_order"),
    supabase.from("events").select("*").eq("calendar_id", calRow.id),
    supabase.from("calendars").select("id,name,slug,kind").order("created_at"),
  ]);

  return (
    <CalendarApp
      calendar={rowToCalendar(calRow)}
      initialTypes={(typeRows || []).map(rowToType)}
      initialEvents={(eventRows || []).map(rowToEvent)}
      allCalendars={(calList || []).map((c: any) => ({ id: c.id, name: c.name, slug: c.slug, kind: c.kind || "events" }))}
      userEmail={user.email || ""}
      role={role}
    />
  );
}
