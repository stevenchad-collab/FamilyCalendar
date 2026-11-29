import { type NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase/server";
import { buildIcs, tokenOk } from "@/lib/planFeed";
import type { Person, PDay } from "@/lib/plan";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const gone = () => new Response("Not found", { status: 404 });

// GET /plan/<slug>/feed.ics?token=...   (&merge=1 for one banner per stay instead of one event per day)
// Calendar apps fetch this without a session, so access is by the secret token and the read uses the service role.
export async function GET(request: NextRequest, { params }: { params: { slug: string } }) {
  const db = createServiceClient();
  const { data: cal } = await db.from("calendars").select("id,name,slug,kind").eq("slug", params.slug).maybeSingle();
  if (!cal || cal.kind !== "plan") return gone();
  if (!tokenOk(cal.id, request.nextUrl.searchParams.get("token"))) return gone();

  const { data: people, error } = await db.from("plan_people")
    .select("id,name,color,sort,is_self,default_place,default_loc").eq("calendar_id", cal.id).order("sort");
  if (error) return new Response("Feed unavailable", { status: 500 });

  // PostgREST caps a single request at 1000 rows
  const days: PDay[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error: e } = await db.from("plan_person_days").select("person_id,day,place,loc,note")
      .eq("calendar_id", cal.id).order("person_id").order("day").range(from, from + 999);
    if (e) return new Response("Feed unavailable", { status: 500 });
    days.push(...((data || []) as PDay[]));
    if (!data || data.length < 1000) break;
  }

  const body = buildIcs({
    calendarId: cal.id, name: cal.name, people: (people || []) as Person[], days,
    merge: request.nextUrl.searchParams.get("merge") === "1",
  });
  return new Response(body, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `inline; filename="${cal.slug}.ics"`,
      "Cache-Control": "no-store",
    },
  });
}
