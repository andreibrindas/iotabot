// Prompt builder for integration test categories
// Each claude --print instance receives a self-contained prompt built by buildPrompt()

export interface SharedState {
  ts: string;
  mainList: string;
  moveList: string;
  todayISO: string;
  createdReminderTitles: string[];
  updatedReminderTitles: string[];
  movedReminderTitles: string[];
  remainingReminderTitle: string;
  calendarName: string;
  createdEventTitles: string[];
  updatedEventTitles: string[];
}

export const STYLES = [
  "Formal",
  "Casual",
  "Implicit",
  "Verbose",
  "Terse",
  "Synonym-heavy",
  "Typos",
  "Question",
  "Compound",
] as const;

export type Style = (typeof STYLES)[number];

export const STYLE_DESCRIPTIONS: Record<Style, string> = {
  Formal: 'Polite, explicit, complete sentences. E.g., "Please create a reminder titled X in list Y."',
  Casual: 'Relaxed, conversational, lowercase ok. E.g., "hey can you add X to my Y list"',
  Implicit: 'Describes intent without naming the action. E.g., "I need to remember to X"',
  Verbose: 'Overly detailed, spells out every parameter. E.g., "I\'d like you to create a new reminder with the title X in my list called Y, and set the priority to high"',
  Terse: 'Minimal words. E.g., "add X to Y"',
  "Synonym-heavy": 'Uses uncommon verbs/nouns. E.g., "jot down", "toss in", "nuke", "scrap", "pull up"',
  Typos: 'Includes 1-2 realistic typos. E.g., "crate a rminder for X in Y"',
  Question: 'Phrased as a question. E.g., "Could you add X to my Y list?"',
  Compound: 'Bundles context or urgency. E.g., "I need to X and it\'s urgent, put it on Y"',
};

export interface CategoryDef {
  id: string;
  domain: string;
  testCount: number;
  description: string;
}

export const CATEGORIES: CategoryDef[] = [
  // Reminders domain (28 tests)
  { id: "reminders_get_lists", domain: "reminders", testCount: 3, description: "List reminder lists" },
  { id: "reminders_create_list", domain: "reminders", testCount: 3, description: "Create Alpha/Beta/Gamma lists" },
  { id: "reminders_create", domain: "reminders", testCount: 4, description: "Create reminders in Main list" },
  { id: "reminders_get", domain: "reminders", testCount: 3, description: "Query reminders from Main list" },
  { id: "reminders_update", domain: "reminders", testCount: 3, description: "Rename, add notes, change priority" },
  { id: "reminders_move", domain: "reminders", testCount: 3, description: "Move 3 of 4 to Move list" },
  { id: "reminders_complete", domain: "reminders", testCount: 3, description: "Complete moved reminders" },
  { id: "reminders_delete", domain: "reminders", testCount: 3, description: "Delete remaining + 2 throwaway" },
  { id: "reminders_delete_list", domain: "reminders", testCount: 3, description: "Delete Alpha/Beta/Gamma" },
  // Calendar domain (18 tests)
  { id: "calendar_get_calendars", domain: "calendar", testCount: 2, description: "List available calendars" },
  { id: "calendar_create_event", domain: "calendar", testCount: 4, description: "Create events with IntTest_ prefix" },
  { id: "calendar_get_events", domain: "calendar", testCount: 3, description: "Query events in date range" },
  { id: "calendar_update_event", domain: "calendar", testCount: 3, description: "Modify title/time/location" },
  { id: "calendar_delete_event", domain: "calendar", testCount: 3, description: "Delete test events" },
  { id: "calendar_search_events", domain: "calendar", testCount: 3, description: "Search events by keyword" },
  // Other (3 tests)
  { id: "direct_response", domain: "none", testCount: 3, description: "Greetings, out-of-scope, capabilities" },
];

function header(state: SharedState): string {
  return `You are running ONE category of an integration test suite for a personal assistant app.

The app uses a two-tier architecture: BigBrain (cloud LLM) handles reasoning and calls \`delegate_task\` for actionable requests, which routes to TinyAgent (local LLM) for tool selection. For greetings and out-of-scope requests, BigBrain responds directly.

## How to send messages

Send a message to the app:
\`\`\`bash
bun benchmark/ws-send.ts "YOUR PROMPT HERE"
\`\`\`

The response is JSON: \`{"type":"response","text":"..."}\` or \`{"type":"error","text":"..."}\`.

Wait for each response before sending the next message.

## How to read the delegation log

After each test, read the last log entry:
\`\`\`bash
tail -1 logs/interactions.jsonl
\`\`\`

The log entry is JSON with: \`{ timestamp, user_input, tool_calls: [{ name, args, result, delegation, domain }], final_response }\`.
The \`delegation\` field shows BigBrain's exact instruction to TinyAgent. Record this for every test.

## Shared state

- Timestamp suffix: \`${state.ts}\`
- Main reminder list: \`${state.mainList}\`
- Move reminder list: \`${state.moveList}\`
- Today's date (ISO): \`${state.todayISO}\`
- Created reminder titles: ${JSON.stringify(state.createdReminderTitles)}
- Updated reminder titles: ${JSON.stringify(state.updatedReminderTitles)}
- Moved reminder titles: ${JSON.stringify(state.movedReminderTitles)}
- Remaining reminder title: \`${state.remainingReminderTitle}\`
- Calendar name: \`${state.calendarName}\`
- Created event titles: ${JSON.stringify(state.createdEventTitles)}
- Updated event titles: ${JSON.stringify(state.updatedEventTitles)}
`;
}

function styleInstructions(styles: Style[]): string {
  const lines = styles.map((s, i) => `  ${i + 1}. **${s}** — ${STYLE_DESCRIPTIONS[s]}`);
  return `## Variation styles for this category

Each test MUST use a different style. Assigned styles (in order):
${lines.join("\n")}

Generate fresh, varied natural language prompts. Do NOT reuse example phrasings. Each should feel like a real user typing naturally.`;
}

function outputInstructions(categoryId: string, testCount: number, tmpFile: string): string {
  return `## Output

After running all ${testCount} tests, write a JSON file to \`${tmpFile}\` with this structure:

\`\`\`json
{
  "category": "${categoryId}",
  "results": [
    {
      "num": 1,
      "tool": "${categoryId}",
      "style": "Formal",
      "prompt": "the exact prompt you sent",
      "delegation": "BigBrain's delegation instruction (or N/A for direct responses)",
      "expected": "what should have happened",
      "actual": "what actually happened",
      "result": "PASS" or "FAIL"
    }
  ],
  "produced_state": {
    // category-specific state produced (see below)
  }
}
\`\`\`

Write the file using:
\`\`\`bash
cat > ${tmpFile} << 'ENDJSON'
{ ... your JSON here ... }
ENDJSON
\`\`\`

IMPORTANT: The JSON must be valid. Use proper escaping for quotes in strings.`;
}

function categorySection(categoryId: string, state: SharedState): string {
  switch (categoryId) {
    case "reminders_get_lists":
      return `## Category: reminders_get_lists (3 tests)

Generate 3 varied prompts asking to see/show/list all reminder lists.

**Verification:** The response text should mention \`${state.mainList}\`.

\`\`\`bash
# Verify by checking response text contains "${state.mainList}"
\`\`\`

**produced_state:** \`{}\` (no new state)`;

    case "reminders_create_list":
      return `## Category: reminders_create_list (3 tests)

Generate 3 varied prompts to create new lists:
1. \`IntTest_Alpha_${state.ts}\`
2. \`IntTest_Beta_${state.ts}\`
3. \`IntTest_Gamma_${state.ts}\`

**Verification:** After each, verify the list exists:
\`\`\`bash
bun -e "import { remindersGetLists } from './src/tools/apple-reminders.ts'; const r = await remindersGetLists(); console.log(JSON.stringify(r.lists));"
\`\`\`

**produced_state:** \`{}\` (no new state)`;

    case "reminders_create":
      return `## Category: reminders_create (4 tests)

Generate 4 varied prompts to create reminders in \`${state.mainList}\`. Each reminder MUST have a unique, creative title with the prefix \`IntTest_\` for cleanup safety.

**Requirements:**
- At least one must include a due_date (use tomorrow: ${nextDay(state.todayISO)})
- At least one must include priority (high=1)
- At least one must include notes
- Titles MUST start with "IntTest_" (e.g., "IntTest_Fix_Rocket_Engine", "IntTest_Feed_Dragon")

**Verification:** After each, verify the reminder exists:
\`\`\`bash
bun -e "import { remindersGet } from './src/tools/apple-reminders.ts'; const r = await remindersGet({ list_name: '${state.mainList}' }); console.log(JSON.stringify(r.reminders.map(x => x.title)));"
\`\`\`

**produced_state:** \`{ "createdReminderTitles": ["IntTest_Title1", "IntTest_Title2", "IntTest_Title3", "IntTest_Title4"] }\`
List ALL 4 exact titles as they appear in Apple Reminders after creation.`;

    case "reminders_get":
      return `## Category: reminders_get (3 tests)

Generate 3 varied prompts to query/view reminders in \`${state.mainList}\`.

The list currently has these reminders: ${JSON.stringify(state.createdReminderTitles)}

**Verification:** The response should mention at least some of the created reminder titles.
Check by examining the response text for keywords from the titles above.

**produced_state:** \`{}\` (no new state)`;

    case "reminders_update":
      return `## Category: reminders_update (3 tests)

Generate 3 varied prompts to update reminders in \`${state.mainList}\`.

Current reminders: ${JSON.stringify(state.createdReminderTitles)}

The 3 updates must each change a different field:
1. **Rename** the first reminder (${state.createdReminderTitles[0] ?? "first"}) — change its title (keep IntTest_ prefix)
2. **Add notes** to the second reminder (${state.createdReminderTitles[1] ?? "second"})
3. **Change priority** of the third reminder (${state.createdReminderTitles[2] ?? "third"}) to medium (priority 5)

**Verification:** After each, verify the change:
\`\`\`bash
bun -e "import { remindersGet } from './src/tools/apple-reminders.ts'; const r = await remindersGet({ list_name: '${state.mainList}' }); console.log(JSON.stringify(r.reminders));"
\`\`\`

**produced_state:** \`{ "updatedReminderTitles": ["NewTitle_for_1st", "unchanged_2nd", "unchanged_3rd", "unchanged_4th"] }\`
List ALL 4 current titles in order (the renamed one should reflect its new name).`;

    case "reminders_move":
      return `## Category: reminders_move (3 tests)

Generate 3 varied prompts to move reminders from \`${state.mainList}\` to \`${state.moveList}\`.

Current reminders in ${state.mainList}: ${JSON.stringify(state.updatedReminderTitles)}

Move the FIRST 3 reminders. Leave the 4th (\`${state.updatedReminderTitles[3] ?? "4th"}\`) behind.

**Verification:** After each, verify:
\`\`\`bash
bun -e "
import { remindersGet } from './src/tools/apple-reminders.ts';
const move = await remindersGet({ list_name: '${state.moveList}' });
const main = await remindersGet({ list_name: '${state.mainList}' });
console.log('Move list:', JSON.stringify(move.reminders.map(x => x.title)));
console.log('Main list:', JSON.stringify(main.reminders.map(x => x.title)));
"
\`\`\`

**produced_state:**
\`\`\`json
{
  "movedReminderTitles": ["title1", "title2", "title3"],
  "remainingReminderTitle": "title4_left_in_main"
}
\`\`\``;

    case "reminders_complete":
      return `## Category: reminders_complete (3 tests)

Generate 3 varied prompts to mark moved reminders as done.

Reminders to complete (in \`${state.moveList}\`): ${JSON.stringify(state.movedReminderTitles)}

**Verification:** After each, verify it's gone from incomplete:
\`\`\`bash
bun -e "import { remindersGet } from './src/tools/apple-reminders.ts'; const r = await remindersGet({ list_name: '${state.moveList}', completed: false }); console.log(JSON.stringify(r.reminders.map(x => x.title)));"
\`\`\`

**produced_state:** \`{}\` (no new state)`;

    case "reminders_delete":
      return `## Category: reminders_delete (3 tests)

The remaining reminder in \`${state.mainList}\` is: \`${state.remainingReminderTitle}\`
Two throwaway reminders have been pre-created: \`IntTest_trash_one\` and \`IntTest_trash_two\` (also in \`${state.mainList}\`)

Generate 3 varied prompts to delete these 3 reminders:
1. Delete \`${state.remainingReminderTitle}\`
2. Delete \`IntTest_trash_one\`
3. Delete \`IntTest_trash_two\`

**Verification:** After each, verify it's gone:
\`\`\`bash
bun -e "import { remindersGet } from './src/tools/apple-reminders.ts'; const r = await remindersGet({ list_name: '${state.mainList}' }); console.log(JSON.stringify(r.reminders.map(x => x.title)));"
\`\`\`

**produced_state:** \`{}\` (no new state)`;

    case "reminders_delete_list":
      return `## Category: reminders_delete_list (3 tests)

Generate 3 varied prompts to delete these test lists:
1. \`IntTest_Alpha_${state.ts}\`
2. \`IntTest_Beta_${state.ts}\`
3. \`IntTest_Gamma_${state.ts}\`

**Verification:** After each, verify it's gone:
\`\`\`bash
bun -e "import { remindersGetLists } from './src/tools/apple-reminders.ts'; const r = await remindersGetLists(); console.log(JSON.stringify(r.lists));"
\`\`\`

**produced_state:** \`{}\` (no new state)`;

    case "calendar_get_calendars":
      return `## Category: calendar_get_calendars (2 tests)

Generate 2 varied prompts asking to see/list available calendars.

**Verification:** The response should mention calendar names. Check the response text.

Also determine which calendar to use for subsequent tests. Run:
\`\`\`bash
bun -e "import { calendarGetCalendars } from './src/tools/apple-calendar.ts'; const r = await calendarGetCalendars(); console.log(JSON.stringify(r.calendars));"
\`\`\`

Pick the first non-system calendar (not "Siri Suggestions", not "Found in Mail", not "Birthdays") for use in later tests. If unsure, use the first one.

**produced_state:** \`{ "calendarName": "TheChosenCalendar" }\``;

    case "calendar_create_event":
      return `## Category: calendar_create_event (4 tests)

Generate 4 varied prompts to create calendar events. ALL event titles MUST start with \`IntTest_\` for cleanup safety.

Use calendar: \`${state.calendarName}\` (mention it in prompts)
Use dates around today (${state.todayISO}).

**Requirements:**
- At least one with a specific time (e.g., "tomorrow at 3pm")
- At least one with a location
- At least one with notes
- At least one as an all-day event

Example titles: "IntTest_Team_Standup", "IntTest_Dentist_Visit", "IntTest_Workshop", "IntTest_Birthday_Party"

**Verification:** After each, verify the event exists:
\`\`\`bash
bun -e "
import { calendarGetEvents } from './src/tools/apple-calendar.ts';
const start = new Date('${state.todayISO}'); start.setDate(start.getDate() - 1);
const end = new Date('${state.todayISO}'); end.setDate(end.getDate() + 14);
const r = await calendarGetEvents({ start_date: start.toISOString(), end_date: end.toISOString() });
console.log(JSON.stringify(r.events.filter(e => e.title.startsWith('IntTest_')).map(e => ({ title: e.title, start: e.start_date }))));
"
\`\`\`

**produced_state:** \`{ "createdEventTitles": ["IntTest_Title1", "IntTest_Title2", "IntTest_Title3", "IntTest_Title4"] }\`
List ALL 4 exact event titles as they appear in Apple Calendar after creation.`;

    case "calendar_get_events":
      return `## Category: calendar_get_events (3 tests)

Generate 3 varied prompts to query/view calendar events within a date range that includes the events created earlier.

Created events: ${JSON.stringify(state.createdEventTitles)}
Calendar: \`${state.calendarName}\`
Use a range around today: this week or next 2 weeks.

**Verification:** The response should mention at least some of the created event titles.

**produced_state:** \`{}\` (no new state)`;

    case "calendar_update_event":
      return `## Category: calendar_update_event (3 tests)

Generate 3 varied prompts to update calendar events.

Current events: ${JSON.stringify(state.createdEventTitles)}

The 3 updates must each change a different field:
1. **Rename** the first event (${state.createdEventTitles[0] ?? "first"}) — keep IntTest_ prefix
2. **Change time** of the second event (${state.createdEventTitles[1] ?? "second"}) — move it 2 hours later
3. **Add/change location** of the third event (${state.createdEventTitles[2] ?? "third"})

**Verification:** After each, verify:
\`\`\`bash
bun -e "
import { calendarGetEvents } from './src/tools/apple-calendar.ts';
const start = new Date('${state.todayISO}'); start.setDate(start.getDate() - 1);
const end = new Date('${state.todayISO}'); end.setDate(end.getDate() + 14);
const r = await calendarGetEvents({ start_date: start.toISOString(), end_date: end.toISOString() });
console.log(JSON.stringify(r.events.filter(e => e.title.startsWith('IntTest_')).map(e => ({ title: e.title, start: e.start_date, location: e.location }))));
"
\`\`\`

**produced_state:** \`{ "updatedEventTitles": ["NewTitle_1st", "unchanged_2nd", "unchanged_3rd", "unchanged_4th"] }\`
List ALL 4 current titles (reflect renames).`;

    case "calendar_delete_event":
      return `## Category: calendar_delete_event (3 tests)

Generate 3 varied prompts to delete calendar events.

Current event titles: ${JSON.stringify(state.updatedEventTitles)}

Delete the FIRST 3 events. The 4th will be cleaned up by the scaffolding.

**Verification:** After each, verify:
\`\`\`bash
bun -e "
import { calendarGetEvents } from './src/tools/apple-calendar.ts';
const start = new Date('${state.todayISO}'); start.setDate(start.getDate() - 1);
const end = new Date('${state.todayISO}'); end.setDate(end.getDate() + 14);
const r = await calendarGetEvents({ start_date: start.toISOString(), end_date: end.toISOString() });
console.log(JSON.stringify(r.events.filter(e => e.title.startsWith('IntTest_')).map(e => e.title)));
"
\`\`\`

**produced_state:** \`{}\` (no new state)`;

    case "calendar_search_events":
      return `## Category: calendar_search_events (3 tests)

Generate 3 varied prompts to search for calendar events by keyword.

The remaining IntTest_ event is: \`${state.updatedEventTitles[3] ?? "the 4th event"}\`

Prompts should search for:
1. A keyword from the remaining event title
2. "IntTest" (should find the remaining event)
3. A keyword that should return no results (verify empty response)

**Verification:** Check the response mentions (or doesn't mention) the expected events.

Also run direct verification:
\`\`\`bash
bun -e "
import { calendarSearchEvents } from './src/tools/apple-calendar.ts';
const r = await calendarSearchEvents({ query: 'IntTest' });
console.log(JSON.stringify(r.events.map(e => e.title)));
"
\`\`\`

**produced_state:** \`{}\` (no new state)`;

    case "direct_response":
      return `## Category: direct_response (3 tests)

Generate 3 varied prompts that should NOT trigger tool delegation:
1. A greeting (hi, hello, good morning, etc.)
2. An out-of-scope question (weather, math, joke, etc.)
3. A meta question about capabilities (what can you do?)

**Verification:**
- Response should be a direct text reply (not an error)
- Response should NOT mention creating/deleting/moving/completing
- The delegation log should show empty tool_calls or no delegation

\`\`\`bash
# Check that no tools were called
tail -1 logs/interactions.jsonl | bun -e "const d=await Bun.stdin.text();const j=JSON.parse(d.trim());console.log('tool_calls:', j.tool_calls?.length ?? 0);"
\`\`\`

**produced_state:** \`{}\` (no new state)`;

    default:
      return `## Unknown category: ${categoryId}`;
  }
}

function nextDay(isoDate: string): string {
  const d = new Date(isoDate);
  d.setDate(d.getDate() + 1);
  return d.toISOString().split("T")[0]!;
}

export function buildPrompt(
  category: CategoryDef,
  state: SharedState,
  assignedStyles: Style[],
  tmpFile: string,
): string {
  return [
    header(state),
    styleInstructions(assignedStyles),
    categorySection(category.id, state),
    outputInstructions(category.id, category.testCount, tmpFile),
  ].join("\n\n");
}
