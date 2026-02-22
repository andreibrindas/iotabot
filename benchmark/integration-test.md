# Integration Test Suite — Apple Reminders Personal Assistant

You are running an integration test suite for a personal assistant app that manages Apple Reminders via natural language over WebSocket.

**Your job:** Send natural language prompts to the running app, verify each action actually happened, record results, and write a summary.

## Important Rules

- The app is running on `ws://localhost:3000/ws`
- All test lists MUST use the prefix `IntTest_` to avoid touching real user data
- You MUST clean up ALL test data at the end — no `IntTest_*` lists should remain
- You MUST verify actions by calling the tool functions directly (not by trusting the app's text response)
- Record every test: the prompt you sent, what you expected, what actually happened, pass or fail

## Step 1: Setup

Generate a unique timestamp suffix for this run (e.g., the current unix timestamp). Create two test lists by calling the tool functions directly via bun:

```bash
bun -e "
import { remindersCreateList } from './src/tools/apple-reminders.ts';
const ts = Date.now();
await remindersCreateList({ name: 'IntTest_Main_' + ts });
await remindersCreateList({ name: 'IntTest_Move_' + ts });
console.log(JSON.stringify({ ts }));
"
```

Save the timestamp — you'll use it for all list names in this run. **In all subsequent steps, replace `{ts}` with the actual timestamp value you obtained here.** The two lists are:
- `IntTest_Main_{ts}` — primary test list
- `IntTest_Move_{ts}` — target for move operations

## Step 2: WebSocket Helper

To send a message to the app and get a response, use this pattern:

```bash
bun -e "
const ws = new WebSocket('ws://localhost:3000/ws');
const msg = process.argv[2];
ws.onopen = () => ws.send(msg);
ws.onmessage = (e) => { console.log(e.data); ws.close(); };
ws.onerror = (e) => { console.error('WS error:', e); process.exit(1); };
setTimeout(() => { console.error('Timeout'); process.exit(1); }, 120000);
" -- "YOUR PROMPT HERE"
```

The response is JSON: `{"type":"response","text":"..."}` or `{"type":"error","text":"..."}`.

Wait for each response before proceeding to the next test. Parse the JSON and extract the `text` field.

## Step 3: Run Tests

For each tool below, send 3-4 **varied** natural language prompts through the WebSocket. Vary phrasing, use synonyms, different sentence structures, and casual vs formal tone. After each prompt, verify the result by calling the corresponding tool function directly.

Use `IntTest_Main_{ts}` and `IntTest_Move_{ts}` as your list names in prompts. Be explicit about the list name in your prompts so the AI routes correctly.

### Test Group 1: `reminders_get_lists` (3 tests)

Send prompts asking to see/show/list all reminder lists. Verify the response text mentions some list names. Use phrases like:
- "Show me all my reminder lists"
- "What lists do I have?"
- "Can you list my reminders lists?"

**Verification:** The response text should contain list names (check that it mentions at least one list, e.g., your `IntTest_Main_{ts}` list).

### Test Group 2: `reminders_create_list` (3 tests)

Create 3 additional test lists with names like `IntTest_Alpha_{ts}`, `IntTest_Beta_{ts}`, `IntTest_Gamma_{ts}`. Use varied phrasing:
- "Create a new list called IntTest_Alpha_{ts}"
- "Make me a reminder list named IntTest_Beta_{ts}"
- "I need a new list: IntTest_Gamma_{ts}"

**Verification:** After each, call `remindersGetLists()` and confirm the new list appears.

### Test Group 3: `reminders_create` (4 tests)

Create 4 reminders in `IntTest_Main_{ts}`. Use different phrasings and include optional fields (due dates, notes, priority) in some:
- "Add a reminder to buy groceries in my IntTest_Main_{ts} list"
- "Remind me to call the dentist in IntTest_Main_{ts}, it's high priority"
- "Create a reminder in IntTest_Main_{ts}: finish the report, due tomorrow, notes: include Q4 figures"
- "Put 'water the plants' on my IntTest_Main_{ts} list"

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Main_{ts}' })` and check the reminder exists (fuzzy match on title).

### Test Group 4: `reminders_get` (3 tests)

Query for reminders. Use different phrasings:
- "Show me the reminders in IntTest_Main_{ts}"
- "What's on my IntTest_Main_{ts} list?"
- "List all reminders in IntTest_Main_{ts}"

**Verification:** The response text should mention at least some of the reminders you created in Group 3.

### Test Group 5: `reminders_update` (3 tests)

Update reminders you created in Group 3. Change titles, notes, or priority:
- "Rename the 'buy groceries' reminder in IntTest_Main_{ts} to 'buy organic groceries'"
- "Add a note to the 'call the dentist' reminder in IntTest_Main_{ts}: ask about cleaning"
- "Change the priority of 'water the plants' in IntTest_Main_{ts} to urgent"

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Main_{ts}' })` and check the updated field is reflected.

### Test Group 6: `reminders_move` (3 tests)

Move reminders from `IntTest_Main_{ts}` to `IntTest_Move_{ts}`. Use varied phrasing:
- "Move the 'buy organic groceries' reminder to IntTest_Move_{ts}"
- "Transfer 'finish the report' to the IntTest_Move_{ts} list"
- "Put the 'call the dentist' reminder in IntTest_Move_{ts} instead"

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Move_{ts}' })` and confirm the reminder appears there. Also check it's gone from `IntTest_Main_{ts}`.

### Test Group 7: `reminders_complete` (3 tests)

Complete some reminders. Use different phrasing:
- "Mark 'buy organic groceries' as done"
- "I finished 'finish the report'"
- "Complete the 'call the dentist' reminder"

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Move_{ts}' })` (where they were moved) and confirm the completed reminder no longer appears in the incomplete list. You can also check with `remindersGet({ list_name: 'IntTest_Move_{ts}', completed: true })` to see it marked as complete.

### Test Group 8: `reminders_delete` (3 tests)

"water the plants" is still in `IntTest_Main_{ts}` (it was never moved). The other reminders were completed in Group 7, so they can't be deleted (the delete tool only targets incomplete reminders). Create 2 fresh reminders for the remaining delete tests.

Before running these tests, create 2 throwaway reminders directly via bun:
```bash
bun -e "
import { remindersCreate } from './src/tools/apple-reminders.ts';
await remindersCreate({ title: 'IntTest_trash_one', list_name: 'IntTest_Main_{ts}' });
await remindersCreate({ title: 'IntTest_trash_two', list_name: 'IntTest_Main_{ts}' });
"
```

Then test deletion with varied phrasing:
- "Delete the 'water the plants' reminder from IntTest_Main_{ts}"
- "Remove 'IntTest_trash_one' from my IntTest_Main_{ts} list"
- "Get rid of the 'IntTest_trash_two' reminder in IntTest_Main_{ts}"

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Main_{ts}' })` and confirm the reminder is gone.

### Test Group 9: `reminders_delete_list` (3 tests)

Delete the extra test lists you created in Group 2. Use varied phrasing:
- "Delete the IntTest_Alpha_{ts} list"
- "Remove my IntTest_Beta_{ts} list"
- "Get rid of the list called IntTest_Gamma_{ts}"

**Verification:** After each, call `remindersGetLists()` and confirm the list is gone.

## Step 4: Cleanup

Delete ALL remaining test lists. Call the tool functions directly:

```bash
bun -e "
import { remindersDeleteList, remindersGetLists } from './src/tools/apple-reminders.ts';
const lists = await remindersGetLists();
for (const name of lists.lists) {
  if (name.startsWith('IntTest_')) {
    await remindersDeleteList({ name });
    console.log('Deleted list:', name);
  }
}
console.log('Cleanup complete');
"
```

## Step 5: Write Results

Write a markdown file to `benchmark/results/{ISO_TIMESTAMP}.md` (replace colons with dashes for filesystem safety, e.g., `2026-02-22T14-30-00.md`).

The file MUST contain:

```markdown
# Integration Test Results — {HUMAN_READABLE_TIMESTAMP}

**Model:** (check the MODEL_NAME env var or default: anthropic/claude-sonnet-4-20250514)
**Score: {PASS_COUNT}/{TOTAL_COUNT} ({PERCENTAGE}%)**

## Results

| # | Tool | Prompt | Expected | Actual | Result |
|---|------|--------|----------|--------|--------|
| 1 | reminders_get_lists | "Show me all my lists" | Response mentions list names | Response mentions list names | PASS |
| ... | ... | ... | ... | ... | ... |

## Failures

(For each failed test, explain:)

### Test {N}: {tool_name}
- **Prompt:** "{exact prompt sent}"
- **Expected:** {what should have happened}
- **Actual:** {what actually happened}
- **Analysis:** {your analysis of why it failed — was it a phrasing issue? tool routing? execution error?}

(If no failures, write "None — all tests passed!")

## Summary

{Write 2-3 sentences summarizing the results. Note any patterns in failures, which tools work best, and any recommendations.}
```

## Scoring

- A test **passes** if the verification step confirms the expected state change occurred
- A test **fails** if the verification shows the action didn't happen, happened incorrectly, or the app returned an error
- The response text being slightly different from expected is fine — only the actual state change matters
