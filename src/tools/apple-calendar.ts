import { runAppleScript, esc, buildAppleScriptDate } from "./applescript-utils";
import { join } from "path";

interface CalendarResult {
  status: string;
  title?: string;
  message?: string;
}

interface CalendarListResult {
  calendars: string[];
}

interface CalendarEvent {
  calendar: string;
  title: string;
  start_date: string;
  end_date: string;
  location: string;
  notes: string;
  all_day: boolean;
}

interface CalendarEventsResult {
  events: CalendarEvent[];
  count: number;
}

// Swift EventKit bridge — properly expands recurring events
const BRIDGE_SCRIPT = join(import.meta.dir, "calendar-bridge.swift");

async function runCalendarBridge(
  startDate: string,
  endDate: string,
  calendarName?: string,
): Promise<string> {
  const args = ["swift", BRIDGE_SCRIPT, startDate, endDate];
  if (calendarName) args.push(calendarName);

  const proc = Bun.spawn(args, {
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    throw new Error(`Calendar bridge error: ${stderr.trim()}`);
  }

  return stdout.trim();
}

// Fuzzy match an event by title within +/- 7 days of search_date
async function fuzzyMatchEvent(
  query: string,
  searchDate: string,
): Promise<{ match: { title: string; calendar: string; startDate: string } } | CalendarResult> {
  const center = new Date(searchDate);
  const startWindow = new Date(center);
  startWindow.setDate(startWindow.getDate() - 7);
  const endWindow = new Date(center);
  endWindow.setDate(endWindow.getDate() + 7);

  const result = await runCalendarBridge(
    startWindow.toISOString(),
    endWindow.toISOString(),
  );

  const allEvents = result
    ? result
        .split("\n")
        .filter((line) => line.trim())
        .map((line) => {
          const [calendar = "", title = "", startDate = ""] = line.split("|");
          return { calendar: calendar.trim(), title: title.trim(), startDate: startDate.trim() };
        })
    : [];

  const q = query.toLowerCase();
  const matches = allEvents.filter((e) => e.title.toLowerCase().includes(q));

  if (matches.length === 0) {
    return {
      status: "error",
      message: `No event matching '${query}' found within +/- 7 days of ${searchDate}`,
    };
  }

  if (matches.length > 1) {
    // Recurring events: many occurrences with the same title — pick closest to search_date
    const uniqueTitles = new Set(matches.map((m) => m.title.toLowerCase()));
    if (uniqueTitles.size === 1) {
      const centerTime = center.getTime();
      matches.sort((a, b) => {
        const aDiff = Math.abs(new Date(a.startDate).getTime() - centerTime);
        const bDiff = Math.abs(new Date(b.startDate).getTime() - centerTime);
        return aDiff - bDiff;
      });
      return { match: matches[0]! };
    }
    return {
      status: "error",
      message: `Multiple events match '${query}': ${[...uniqueTitles].join(", ")}. Be more specific.`,
    };
  }

  return { match: matches[0]! };
}

export async function calendarGetCalendars(): Promise<CalendarListResult> {
  const script = `
    tell application "Calendar"
      set output to ""
      repeat with cal in calendars
        set output to output & name of cal & linefeed
      end repeat
      return output
    end tell
  `;

  const result = await runAppleScript(script);
  const calendars = result.split("\n").filter((c) => c.trim());
  return { calendars };
}

export async function calendarCreateEvent(args: {
  title: string;
  start_date: string;
  end_date: string;
  calendar_name?: string;
  location?: string;
  notes?: string;
  all_day?: boolean;
}): Promise<CalendarResult> {
  const calTarget = args.calendar_name
    ? `calendar "${esc(args.calendar_name)}"`
    : "first calendar";

  // Build dates from components — avoids AM/PM locale parsing bugs
  const dateSetup = [
    buildAppleScriptDate("startD", args.start_date),
    buildAppleScriptDate("endD", args.end_date),
  ].join("\n");

  const props: string[] = [
    `summary:"${esc(args.title)}"`,
    `start date:startD`,
    `end date:endD`,
  ];

  if (args.all_day) {
    props.push("allday event:true");
  }

  let script = `
    ${dateSetup}
    tell application "Calendar"
      tell ${calTarget}
        set newEvent to make new event with properties {${props.join(", ")}}
  `;

  if (args.location) {
    script += `
        set location of newEvent to "${esc(args.location)}"
    `;
  }
  if (args.notes) {
    script += `
        set description of newEvent to "${esc(args.notes)}"
    `;
  }

  script += `
        set eventTitle to summary of newEvent
      end tell
      reload calendars
      return eventTitle
    end tell
  `;

  const result = await runAppleScript(script);
  return { status: "created", title: result };
}

export async function calendarGetEvents(args: {
  start_date: string;
  end_date: string;
  calendar_name?: string;
}): Promise<CalendarEventsResult> {
  const result = await runCalendarBridge(
    args.start_date,
    args.end_date,
    args.calendar_name,
  );

  if (!result) return { events: [], count: 0 };

  const events = result
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [
        calendar = "",
        title = "",
        start_date = "",
        end_date = "",
        location = "",
        notes = "",
        all_day_str = "",
      ] = line.split("|");
      return {
        calendar: calendar.trim(),
        title: title.trim(),
        start_date: start_date.trim(),
        end_date: end_date.trim(),
        location: location.trim(),
        notes: notes.trim(),
        all_day: all_day_str.trim().toLowerCase() === "true",
      };
    });

  return { events, count: events.length };
}

export async function calendarUpdateEvent(args: {
  title: string;
  search_date: string;
  new_title?: string;
  new_start_date?: string;
  new_end_date?: string;
  location?: string;
  notes?: string;
}): Promise<CalendarResult> {
  const matchResult = await fuzzyMatchEvent(args.title, args.search_date);
  if (!("match" in matchResult)) return matchResult;

  const { title: exactTitle, calendar: calName } = matchResult.match;

  const dateSetupLines: string[] = [];
  const updates: string[] = [];
  if (args.new_title) updates.push(`set summary of target to "${esc(args.new_title)}"`);
  if (args.new_start_date) {
    dateSetupLines.push(buildAppleScriptDate("newStartD", args.new_start_date));
    updates.push(`set start date of target to newStartD`);
  }
  if (args.new_end_date) {
    dateSetupLines.push(buildAppleScriptDate("newEndD", args.new_end_date));
    updates.push(`set end date of target to newEndD`);
  }
  if (args.location) updates.push(`set location of target to "${esc(args.location)}"`);
  if (args.notes) updates.push(`set description of target to "${esc(args.notes)}"`);

  if (updates.length === 0) {
    return { status: "error", message: "No updates provided" };
  }

  const dateSetup = dateSetupLines.length > 0 ? dateSetupLines.join("\n") + "\n" : "";

  const script = `
    ${dateSetup}
    tell application "Calendar"
      tell calendar "${esc(calName)}"
        set theEvents to (every event whose summary is "${esc(exactTitle)}")
        if (count of theEvents) > 0 then
          set target to item 1 of theEvents
          ${updates.join("\n          ")}
          set eventTitle to summary of target
        else
          return "NOT_FOUND"
        end if
      end tell
      reload calendars
      return eventTitle
    end tell
  `;

  const name = await runAppleScript(script);
  if (name === "NOT_FOUND") {
    return { status: "error", message: `Event '${args.title}' not found` };
  }
  return { status: "updated", title: name };
}

export async function calendarDeleteEvent(args: {
  title: string;
  search_date: string;
}): Promise<CalendarResult> {
  const matchResult = await fuzzyMatchEvent(args.title, args.search_date);
  if (!("match" in matchResult)) return matchResult;

  const { title: exactTitle, calendar: calName } = matchResult.match;

  const script = `
    tell application "Calendar"
      tell calendar "${esc(calName)}"
        set theEvents to (every event whose summary is "${esc(exactTitle)}")
        if (count of theEvents) > 0 then
          set theName to summary of item 1 of theEvents
          delete item 1 of theEvents
        else
          return "NOT_FOUND"
        end if
      end tell
      reload calendars
      return theName
    end tell
  `;

  const name = await runAppleScript(script);
  if (name === "NOT_FOUND") {
    return { status: "error", message: `Event '${args.title}' not found` };
  }
  return { status: "deleted", title: name };
}

export async function calendarSearchEvents(args: {
  query: string;
  start_date?: string;
  end_date?: string;
}): Promise<CalendarEventsResult> {
  const now = new Date();
  const defaultEnd = new Date(now);
  defaultEnd.setDate(defaultEnd.getDate() + 30);

  const startDate = args.start_date ?? now.toISOString();
  const endDate = args.end_date ?? defaultEnd.toISOString();

  // Get all events in range, then filter client-side
  const allEvents = await calendarGetEvents({
    start_date: startDate,
    end_date: endDate,
  });

  const q = args.query.toLowerCase();
  const matched = allEvents.events.filter(
    (e) =>
      e.title.toLowerCase().includes(q) ||
      e.notes.toLowerCase().includes(q) ||
      e.location.toLowerCase().includes(q),
  );

  return { events: matched, count: matched.length };
}
