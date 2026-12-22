// Google Calendar through Google's Calendar MCP server: read a date range and
// add an event, in each account's primary calendar.

import { call, googleStatus, GoogleError } from "./google.ts";
import { listAccounts, resolveAccount } from "./store.ts";

/** Sign-ins made before the assistant used Calendar don't carry its permission. */
const CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.events", "https://www.googleapis.com/auth/calendar"];

function requireCalendarAccess(email: string) {
  const scopes = googleStatus().accounts.find((a) => a.email === email)?.scopes ?? [];
  if (!CALENDAR_SCOPES.some((s) => scopes.includes(s)))
    throw new GoogleError(
      `The sign-in of ${email} has no calendar permission yet. Sign in again with google_sign_in (restart: true), choose ${email} and tick every permission.`,
    );
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;

/** Calendar arithmetic on a local date or date-time (no time zone involved). */
function shift(local: string, { days = 0, hours = 0 }): string {
  const isDate = DATE.test(local);
  const d = new Date(`${isDate ? `${local}T00:00:00` : local}Z`);
  d.setUTCDate(d.getUTCDate() + days);
  d.setUTCHours(d.getUTCHours() + hours);
  return d.toISOString().slice(0, isDate ? 10 : 19);
}

/** Reject impossible dates such as 2026-02-30 instead of letting them roll over. */
function checkDate(value: string) {
  const day = value.slice(0, 10);
  const d = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) throw new Error(`Not a real date: ${value}`);
}

const when = (t: any): string | undefined => t?.dateTime ?? t?.date;

const MAX_PAGES = 4;

async function accountEvents(email: string, from: string, to: string, query?: string) {
  requireCalendarAccess(email);
  const events: any[] = [];
  let pageToken: string | undefined;
  let timeZone: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res: any = await call(
      "calendar",
      "list_events",
      { startTime: `${from}T00:00:00`, endTime: `${shift(to, { days: 1 })}T00:00:00`, orderBy: "startTime", pageSize: 250, ...(query ? { fullText: query } : {}), ...(pageToken ? { pageToken } : {}) },
      email,
    );
    timeZone ??= res.timeZone;
    for (const e of res.events ?? []) {
      events.push({
        start: when(e.start),
        end: when(e.end),
        allDay: e.start?.date ? true : undefined, // an all-day end date is the day after the last day
        summary: e.summary,
        location: e.location,
        description: e.description?.slice(0, 500),
        status: e.status,
        showsAs: e.availability,
        link: e.htmlLink,
        id: e.id,
      });
    }
    pageToken = res.nextPageToken;
    if (!pageToken) break;
  }
  return { account: email, timeZone, events, truncated: pageToken ? true : undefined };
}

/** Events from `from` to `to` (both days included) in the primary calendar of one or all accounts. */
export async function listEvents(opts: { from: string; to?: string; account?: string; query?: string }) {
  const to = opts.to ?? opts.from;
  for (const d of [opts.from, to]) {
    if (!DATE.test(d)) throw new Error(`Use dates as YYYY-MM-DD, not "${d}".`);
    checkDate(d);
  }
  if (to < opts.from) throw new Error("`to` is before `from`.");
  if (opts.account) return { calendars: [await accountEvents(resolveAccount(opts.account), opts.from, to, opts.query)] };
  const accounts = listAccounts();
  if (!accounts.length) resolveAccount(undefined); // throws the "not signed in" message
  // One account without calendar access must not hide the others.
  const calendars = await Promise.all(
    accounts.map((a) => accountEvents(a, opts.from, to, opts.query).catch((err) => ({ account: a, error: (err as Error).message }))),
  );
  return { calendars };
}

export type NewEvent = { summary: string; start: string; end?: string; location?: string; description?: string; account?: string };

/** Add an event to the account's primary calendar. No guests, so Google mails nobody. */
export async function createEvent(e: NewEvent) {
  const email = resolveAccount(e.account);
  requireCalendarAccess(email);
  const allDay = DATE.test(e.start);
  if (!allDay && !DATE_TIME.test(e.start)) throw new Error(`Use \`start\` as YYYY-MM-DDTHH:MM (local time) or YYYY-MM-DD (all day), not "${e.start}".`);
  const end = e.end ?? (allDay ? e.start : shift(e.start, { hours: 1 }));
  if (!(allDay ? DATE : DATE_TIME).test(end)) throw new Error("`end` must have the same form as `start`.");
  checkDate(e.start);
  checkDate(end);
  const full = (t: string) => (t.length === 16 ? `${t}:00` : t);
  if (allDay ? end < e.start : full(end) <= full(e.start)) throw new Error("`end` must be after `start`.");
  const res: any = await call(
    "calendar",
    "create_event",
    {
      summary: e.summary,
      // All day: Google's end is the day after the last day.
      startTime: allDay ? `${e.start}T00:00:00` : full(e.start),
      endTime: allDay ? `${shift(end, { days: 1 })}T00:00:00` : full(end),
      allDay,
      useDefaultReminders: true,
      notificationLevel: "NONE",
      ...(e.location ? { location: e.location } : {}),
      ...(e.description ? { description: e.description } : {}),
    },
    email,
  );
  return { account: email, id: res.id, link: res.htmlLink, summary: res.summary, start: when(res.start), end: when(res.end), location: res.location };
}
