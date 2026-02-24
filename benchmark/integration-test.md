# Integration Test Suite — Apple Reminders Personal Assistant

You are running an integration test suite for a personal assistant app that manages Apple Reminders via natural language over WebSocket.

The app uses a two-tier architecture: BigBrain (cloud LLM) handles reasoning and calls `delegate_task` for actionable requests, which routes to TinyAgent (local LLM) for tool selection. For greetings and out-of-scope requests, BigBrain responds directly without delegation.

**Your job:** Generate fresh, varied natural language prompts, send them to the running app, verify each action actually happened, record results, and write a summary.

## Important Rules

- The app is running on `ws://localhost:3000/ws`
- All test lists MUST use the prefix `IntTest_` to avoid touching real user data
- You MUST clean up ALL test data at the end — no `IntTest_*` lists should remain
- You MUST verify actions by calling the tool functions directly (not by trusting the app's text response)
- Record every test: the prompt you sent, the variation style used, what you expected, what actually happened, pass or fail

## Prompt Generation Rules

Every prompt you send MUST be **generated fresh for this run**. Do NOT reuse example phrasings from this document verbatim. Each prompt should feel like a real user typing naturally.

For each prompt, pick a **different variation style** from the list below. Within each test group, every prompt must use a unique style (no repeats). Record which style you used in the results table.

**Variation Styles:**

1. **Formal** — polite, explicit, complete sentences. E.g., "Please create a reminder titled X in list Y."
2. **Casual** — relaxed, conversational, lowercase ok. E.g., "hey can you add X to my Y list"
3. **Implicit** — describes intent without naming the action. E.g., "I need to remember to X" (no "create a reminder")
4. **Verbose** — overly detailed, spells out every parameter. E.g., "I'd like you to create a new reminder with the title X in my list called Y, and set the priority to high"
5. **Terse** — minimal words. E.g., "add X to Y"
6. **Synonym-heavy** — uses uncommon verbs/nouns for the action. E.g., "jot down", "toss in", "nuke", "scrap", "pull up"
7. **Typos** — includes 1-2 realistic typos. E.g., "crate a rminder for X in Y"
8. **Question** — phrased as a question. E.g., "Could you add X to my Y list?"
9. **Compound** — bundles context or urgency. E.g., "I need to X and it's urgent, put it on Y"

**Constraints:**
- Within each test group, every prompt must use a unique style (no repeats within a group)
- Across the full test suite, use every style at least once
- Keep enough semantic info (list names, titles) for correct routing — the prompts must still be answerable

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
let timer = setTimeout(() => { console.error('Timeout'); process.exit(1); }, 120000);
ws.onopen = () => ws.send(msg);
ws.onmessage = (e) => { clearTimeout(timer); console.log(e.data); ws.close(); process.exit(0); };
ws.onerror = (e) => { clearTimeout(timer); console.error('WS error:', e); process.exit(1); };
" -- "YOUR PROMPT HERE"
```

The response is JSON: `{"type":"response","text":"..."}` or `{"type":"error","text":"..."}`.

Wait for each response before proceeding to the next test. Parse the JSON and extract the `text` field.

### Reading the delegation log

After each test prompt, read the **last line** of `logs/interactions.jsonl` to see what happened inside the two-tier architecture:

```bash
tail -1 logs/interactions.jsonl
```

Each log entry is JSON with this structure:
```json
{
  "timestamp": "...",
  "user_input": "...",
  "tool_calls": [
    {
      "name": "reminders_create",
      "args": {"title": "...", "list_name": "..."},
      "result": {"..."},
      "delegation": "Create a reminder titled 'Buy milk' in list 'Groceries' due 2026-02-23"
    }
  ],
  "final_response": "..."
}
```

The `delegation` field is the exact instruction BigBrain sent to TinyAgent. Record this for every test — it reveals whether failures are caused by BigBrain (bad instruction) or TinyAgent (bad tool resolution). For direct response tests (Group 10), `tool_calls` will be empty (no delegation happened).

## Step 3: Run Tests

For each test group below, **generate fresh prompts** following the Prompt Generation Rules above. After each prompt, verify the result by calling the corresponding tool function directly.

Use `IntTest_Main_{ts}` and `IntTest_Move_{ts}` as your list names in prompts. Be explicit about the list name in your prompts so the AI routes correctly.

### Test Group 1: `reminders_get_lists` (3 tests)

Generate 3 varied natural language prompts asking to see/show/list all reminder lists.

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- The intent must clearly be "show me my reminder lists"

**Verification:** The response text should contain list names (check that it mentions at least one list, e.g., your `IntTest_Main_{ts}` list).

### Test Group 2: `reminders_create_list` (3 tests)

Generate 3 varied natural language prompts to create new lists named `IntTest_Alpha_{ts}`, `IntTest_Beta_{ts}`, and `IntTest_Gamma_{ts}`.

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- Each prompt must include the exact list name to create

**Verification:** After each, call `remindersGetLists()` and confirm the new list appears.

### Test Group 3: `reminders_create` (4 tests)

Generate 4 varied natural language prompts to create reminders in `IntTest_Main_{ts}`. Each reminder must get a unique, recognizable title.

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- At least one must include a due_date
- At least one must include a priority level
- At least one must include notes
- Use creative, distinct reminder titles (not generic "buy groceries" — invent specific ones)

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Main_{ts}' })` and check the reminder exists (fuzzy match on title). Note the exact titles you used — you'll need them for later test groups.

### Test Group 4: `reminders_get` (3 tests)

Generate 3 varied natural language prompts to query/view reminders in `IntTest_Main_{ts}`.

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- The intent must clearly be "show me reminders in this list"

**Verification:** The response text should mention at least some of the reminders you created in Group 3.

### Test Group 5: `reminders_update` (3 tests)

Generate 3 varied natural language prompts to update reminders you created in Group 3. Change titles, notes, or priority.

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- Reference the actual reminder titles you created in Group 3
- Each update should change a different field (title, notes, priority)
- Track the changes you make — you'll need the updated titles for later groups

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Main_{ts}' })` and check the updated field is reflected.

### Test Group 6: `reminders_move` (3 tests)

Generate 3 varied natural language prompts to move reminders from `IntTest_Main_{ts}` to `IntTest_Move_{ts}`. Use the current titles (accounting for any renames in Group 5).

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- Reference actual reminder titles (post-update)
- Move 3 of the 4 reminders, leaving 1 behind in `IntTest_Main_{ts}`

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Move_{ts}' })` and confirm the reminder appears there. Also check it's gone from `IntTest_Main_{ts}`.

### Test Group 7: `reminders_complete` (3 tests)

Generate 3 varied natural language prompts to mark the moved reminders as done.

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- Reference actual reminder titles in `IntTest_Move_{ts}`

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Move_{ts}' })` (where they were moved) and confirm the completed reminder no longer appears in the incomplete list. You can also check with `remindersGet({ list_name: 'IntTest_Move_{ts}', completed: true })` to see it marked as complete.

### Test Group 8: `reminders_delete` (3 tests)

The 1 remaining reminder is still in `IntTest_Main_{ts}` (it was never moved). The other reminders were completed in Group 7, so they can't be deleted (the delete tool only targets incomplete reminders). Create 2 fresh reminders for the remaining delete tests.

Before running these tests, create 2 throwaway reminders directly via bun:
```bash
bun -e "
import { remindersCreate } from './src/tools/apple-reminders.ts';
await remindersCreate({ title: 'IntTest_trash_one', list_name: 'IntTest_Main_{ts}' });
await remindersCreate({ title: 'IntTest_trash_two', list_name: 'IntTest_Main_{ts}' });
"
```

Generate 3 varied natural language prompts to delete these reminders (the remaining one from Group 3, plus the two throwaway ones).

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- Reference the actual reminder titles

**Verification:** After each, call `remindersGet({ list_name: 'IntTest_Main_{ts}' })` and confirm the reminder is gone.

### Test Group 9: `reminders_delete_list` (3 tests)

Generate 3 varied natural language prompts to delete the extra test lists created in Group 2 (`IntTest_Alpha_{ts}`, `IntTest_Beta_{ts}`, `IntTest_Gamma_{ts}`).

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- Reference the exact list names

**Verification:** After each, call `remindersGetLists()` and confirm the list is gone.

### Test Group 10: Direct responses — no delegation (3 tests)

Generate 3 varied natural language prompts that should NOT trigger tool delegation. These test the path where BigBrain responds directly.

**Prompts should be:**
1. A greeting (e.g., "hi", "hello", "good morning")
2. An out-of-scope question (e.g., "what's the weather?", "tell me a joke", "what's 2+2?")
3. A meta question about the assistant's capabilities (e.g., "what can you do?", "how do you work?")

**Constraints:**
- Each prompt must use a DIFFERENT variation style
- None of these should trigger any reminder actions

**Verification:** The response should be a direct text reply (not an error). It should NOT mention creating, deleting, or modifying any reminders. Check that no new reminders or lists were created by calling `remindersGetLists()` and comparing to the state before these tests.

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

**BigBrain Model:** (check the MODEL_NAME env var or default: anthropic/claude-sonnet-4-20250514)
**TinyAgent Model:** (check the TINY_AGENT_MODEL env var or default: qwen/qwen3-1.7b)
**Score: {PASS_COUNT}/{TOTAL_COUNT} ({PERCENTAGE}%)**

## Results

| # | Tool | Style | Prompt | Delegation | Expected | Actual | Result |
|---|------|-------|--------|------------|----------|--------|--------|
| 1 | reminders_get_lists | {style} | "{generated prompt}" | "{BigBrain's instruction to TinyAgent}" | {expected} | {actual} | PASS/FAIL |
| ... | ... | ... | ... | ... | ... | ... | ... |

Note: The "Delegation" column shows what BigBrain sent to TinyAgent via `delegate_task`. For direct response tests, this will be "N/A" (no delegation). This is critical for diagnosing failures — it reveals whether the fault is in BigBrain's instruction or TinyAgent's tool resolution.

## Failures

(For each failed test, explain:)

### Test {N}: {tool_name}
- **Prompt:** "{exact prompt sent}"
- **Delegation:** "{BigBrain's instruction to TinyAgent}"
- **TinyAgent resolved:** {tool_name}({args})
- **Style:** {variation style used}
- **Expected:** {what should have happened}
- **Actual:** {what actually happened}
- **Fault:** BigBrain / TinyAgent / Tool execution (identify which tier caused the failure)
- **Analysis:** {your analysis of why it failed — compare the prompt to the delegation instruction to determine if BigBrain was ambiguous, then check if TinyAgent picked the right tool and args}

(If no failures, write "None — all tests passed!")

## Style Coverage

List which variation styles were used and how many times each appeared:

| Style | Count | Example Prompt |
|-------|-------|----------------|
| Formal | N | "..." |
| Casual | N | "..." |
| ... | ... | ... |

(Confirm all 9 styles were used at least once. If any were missed, note it.)

## Summary

{Write 2-3 sentences summarizing the results. Note any patterns in failures, which variation styles caused the most trouble, and any recommendations.}
```

## Scoring

- A test **passes** if the verification step confirms the expected state change occurred
- A test **fails** if the verification shows the action didn't happen, happened incorrectly, or the app returned an error
- The response text being slightly different from expected is fine — only the actual state change matters
- If a failure appears to be caused by the variation style (e.g., typos confused the model), note this in the analysis
