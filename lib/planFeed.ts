// Read-only calendar feed (ICS) of the plan: one all-day event per day saying where
// Steve is and who he is with. Subscribed to from Google Calendar / Apple Calendar,
// which fetch it without signing in, so the URL carries a secret token.
// SERVER ONLY (uses node:crypto and the feed secret).
import { createHmac, timingSafeEqual } from "node:crypto";
import { compute, together, type Person, type PDay } from "./plan";

// The token is derived from the calendar id, so there is nothing to store.
// To invalidate every link already handed out, set (or change) PLAN_FEED_SECRET in Vercel.
export function feedToken(calendarId: string): string {
  const secret = process.env.PLAN_FEED_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!secret) throw new Error("no feed secret configured");
  return createHmac("sha256", secret).update("plan-feed:" + calendarId).digest("base64url").slice(0, 32);
}

export function tokenOk(calendarId: string, given: string | null): boolean {
  if (!given) return false;
  const a = Buffer.from(feedToken(calendarId)), b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// RFC 5545: lines are at most 75 octets; continuation lines start with a space
function fold(line: string): string {
  const out: string[] = [];
  let cur = "", bytes = 0;
  for (const ch of line) {
    const n = Buffer.byteLength(ch);
    if (bytes + n > (out.length ? 74 : 75)) { out.push(cur); cur = ""; bytes = 0; }
    cur += ch; bytes += n;
  }
  out.push(cur);
  return out.join("\r\n ");
}

const compact = (d: string) => d.replace(/-/g, "");
function nextDay(d: string): string {
  const t = new Date(d + "T12:00:00Z");
  t.setUTCDate(t.getUTCDate() + 1);
  return t.toISOString().slice(0, 10);
}
const list = (names: string[]) => (names.length <= 1 ? names.join("") : names.slice(0, -1).join(", ") + " & " + names[names.length - 1]);

export type FeedDay = { day: string; title: string };

// "Barcelona · Milsy & Mason", "Miami · alone", "Barcelona → Miami · alone".
// Uses the same rules as the plan page: compute() for where Steve physically is, together() for who he is with.
// Days with no location set are left out.
export function feedDays(people: Person[], days: PDay[]): FeedDay[] {
  const pd = new Map(days.map((r) => [r.person_id + "|" + r.day, r]));
  const self = people.find((p) => p.is_self);
  const others = people.filter((p) => !p.is_self);
  const S = compute(self, pd);
  const out: FeedDay[] = [];
  S.forEach((s, i) => {
    if (s.gap) return;
    let where = s.place;
    if (s.places.length > 1 && i > 0) where = `${S[i - 1].place} → ${s.place}`; // daytime travel day: in both places
    else if (s.fl === "E" && S[i + 1] && !S[i + 1].gap) where = `${s.place} → ${S[i + 1].place} (overnight)`; // overnight departure
    const withNames = others.filter((p) => together(p, s, pd)).map((p) => p.name);
    out.push({ day: s.d, title: `${where} · ${withNames.length ? list(withNames) : "alone"}` });
  });
  return out;
}

// merge=true joins consecutive days with the same title into one multi-day banner
export function buildIcs(opts: { calendarId: string; name: string; people: Person[]; days: PDay[]; merge?: boolean }): string {
  const fd = feedDays(opts.people, opts.days);
  const spans: { a: string; b: string; title: string }[] = [];
  for (const d of fd) {
    const last = spans[spans.length - 1];
    if (opts.merge && last && last.title === d.title && nextDay(last.b) === d.day) last.b = d.day;
    else spans.push({ a: d.day, b: d.day, title: d.title });
  }
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
  const L: string[] = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//FamilyCalendar//Plan feed//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:" + esc(opts.name + " – where"),
    "X-WR-CALDESC:" + esc("Where Steve is each day and who he is with. Updates from the plan automatically."),
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H",
  ];
  for (const s of spans) {
    L.push(
      "BEGIN:VEVENT",
      `UID:plan-${opts.calendarId}-${compact(s.a)}${opts.merge ? "-stay" : ""}@familycalendar`,
      "DTSTAMP:" + stamp,
      "DTSTART;VALUE=DATE:" + compact(s.a),
      "DTEND;VALUE=DATE:" + compact(nextDay(s.b)), // end is exclusive
      "SUMMARY:" + esc(s.title),
      "TRANSP:TRANSPARENT", // shows as free, not busy
      "X-MICROSOFT-CDO-BUSYSTATUS:FREE",
      "END:VEVENT", // no VALARM: no reminders
    );
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}
