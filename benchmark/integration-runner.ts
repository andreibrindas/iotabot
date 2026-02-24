import { sendWsMessage } from "./run-test";
import {
  remindersGetLists,
  remindersGet,
  remindersCreate,
} from "../src/tools/apple-reminders";
import { join } from "path";

const TS = process.env.TEST_TS || "0";
const LOG_FILE = join(import.meta.dir, "..", "logs", "interactions.jsonl");

interface TestResult {
  num: number;
  tool: string;
  prompt: string;
  delegation: string;
  expected: string;
  actual: string;
  result: "PASS" | "FAIL";
}

const results: TestResult[] = [];
let testNum = 0;

async function getLastDelegation(): Promise<string> {
  try {
    const file = Bun.file(LOG_FILE);
    const text = await file.text();
    const lines = text.trim().split("\n");
    const last = JSON.parse(lines[lines.length - 1]!);
    const toolCalls = last.tool_calls ?? [];
    if (toolCalls.length === 0) return "N/A (direct response)";
    return toolCalls.map((tc: any) => tc.delegation ?? "N/A").join("; ");
  } catch {
    return "N/A (log read failed)";
  }
}

function record(
  tool: string,
  prompt: string,
  delegation: string,
  expected: string,
  actual: string,
  pass: boolean,
) {
  testNum++;
  results.push({
    num: testNum,
    tool,
    prompt,
    delegation,
    expected,
    actual,
    result: pass ? "PASS" : "FAIL",
  });
  console.log(`  ${pass ? "PASS" : "FAIL"} #${testNum}: ${prompt.slice(0, 60)}`);
  if (delegation !== "N/A (direct response)") {
    console.log(`    delegation: ${delegation.slice(0, 80)}`);
  }
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const mainList = `IntTest_Main_${TS}`;
  const moveList = `IntTest_Move_${TS}`;

  // ─── GROUP 1: reminders_get_lists (3 tests) ───
  console.log("\n--- Group 1: reminders_get_lists ---");

  const g1Prompts = [
    "Show me all my reminder lists",
    "What lists do I have?",
    "Can you list my reminders lists?",
  ];

  for (const prompt of g1Prompts) {
    await sleep(1000);
    const resp = await sendWsMessage(prompt);
    const delegation = await getLastDelegation();
    const pass = resp.text.includes(mainList);
    record(
      "reminders_get_lists",
      prompt,
      delegation,
      `Response mentions ${mainList}`,
      resp.text.includes(mainList)
        ? `Response mentions ${mainList}`
        : `Response: ${resp.text.slice(0, 100)}`,
      pass,
    );
  }

  // ─── GROUP 2: reminders_create_list (3 tests) ───
  console.log("\n--- Group 2: reminders_create_list ---");

  const createListTests = [
    { prompt: `Create a new list called IntTest_Alpha_${TS}`, name: `IntTest_Alpha_${TS}` },
    { prompt: `Make me a reminder list named IntTest_Beta_${TS}`, name: `IntTest_Beta_${TS}` },
    { prompt: `I need a new list: IntTest_Gamma_${TS}`, name: `IntTest_Gamma_${TS}` },
  ];

  for (const t of createListTests) {
    await sleep(1000);
    await sendWsMessage(t.prompt);
    const delegation = await getLastDelegation();
    const lists = await remindersGetLists();
    const pass = lists.lists.includes(t.name);
    record(
      "reminders_create_list",
      t.prompt,
      delegation,
      `List ${t.name} exists`,
      pass ? `List ${t.name} exists` : `List not found. Available: ${lists.lists.join(", ")}`,
      pass,
    );
  }

  // ─── GROUP 3: reminders_create (4 tests) ───
  console.log("\n--- Group 3: reminders_create ---");

  const createTests = [
    { prompt: `Add a reminder to buy groceries in my ${mainList} list`, title: "buy groceries" },
    { prompt: `Remind me to call the dentist in ${mainList}, it's high priority`, title: "call the dentist" },
    { prompt: `Create a reminder in ${mainList}: finish the report, due tomorrow, notes: include Q4 figures`, title: "finish the report" },
    { prompt: `Put 'water the plants' on my ${mainList} list`, title: "water the plants" },
  ];

  for (const t of createTests) {
    await sleep(1000);
    await sendWsMessage(t.prompt);
    const delegation = await getLastDelegation();
    const reminders = await remindersGet({ list_name: mainList });
    const found = reminders.reminders.some(
      (r) => r.title.toLowerCase().includes(t.title.toLowerCase()),
    );
    record(
      "reminders_create",
      t.prompt,
      delegation,
      `Reminder matching '${t.title}' exists in ${mainList}`,
      found
        ? `Reminder '${t.title}' found`
        : `Not found. Reminders: ${reminders.reminders.map((r) => r.title).join(", ")}`,
      found,
    );
  }

  // ─── GROUP 4: reminders_get (3 tests) ───
  console.log("\n--- Group 4: reminders_get ---");

  const g4Prompts = [
    `Show me the reminders in ${mainList}`,
    `What's on my ${mainList} list?`,
    `List all reminders in ${mainList}`,
  ];

  for (const prompt of g4Prompts) {
    await sleep(1000);
    const resp = await sendWsMessage(prompt);
    const delegation = await getLastDelegation();
    // Check that at least one of our created reminders is mentioned
    const mentionsAny = ["groceries", "dentist", "report", "plants"].some((kw) =>
      resp.text.toLowerCase().includes(kw),
    );
    record(
      "reminders_get",
      prompt,
      delegation,
      "Response mentions created reminders",
      mentionsAny
        ? "Response mentions reminders"
        : `Response: ${resp.text.slice(0, 100)}`,
      mentionsAny,
    );
  }

  // ─── GROUP 5: reminders_update (3 tests) ───
  console.log("\n--- Group 5: reminders_update ---");

  // 5.1: Rename
  await sleep(1000);
  await sendWsMessage(`Rename the 'buy groceries' reminder in ${mainList} to 'buy organic groceries'`);
  let delegation = await getLastDelegation();
  let reminders = await remindersGet({ list_name: mainList });
  let found = reminders.reminders.some((r) => r.title.toLowerCase().includes("organic"));
  record(
    "reminders_update",
    `Rename the 'buy groceries' reminder in ${mainList} to 'buy organic groceries'`,
    delegation,
    "Reminder renamed to 'buy organic groceries'",
    found
      ? "Reminder 'buy organic groceries' found"
      : `Titles: ${reminders.reminders.map((r) => r.title).join(", ")}`,
    found,
  );

  // 5.2: Add note
  await sleep(1000);
  await sendWsMessage(`Add a note to the 'call the dentist' reminder in ${mainList}: ask about cleaning`);
  delegation = await getLastDelegation();
  reminders = await remindersGet({ list_name: mainList });
  const dentist = reminders.reminders.find((r) =>
    r.title.toLowerCase().includes("dentist"),
  );
  const noteUpdated = dentist?.notes?.toLowerCase().includes("cleaning") ?? false;
  record(
    "reminders_update",
    `Add a note to the 'call the dentist' reminder in ${mainList}: ask about cleaning`,
    delegation,
    "Note contains 'cleaning'",
    noteUpdated
      ? `Notes: ${dentist?.notes}`
      : `Notes: ${dentist?.notes ?? "not found"}`,
    noteUpdated,
  );

  // 5.3: Change priority
  await sleep(1000);
  await sendWsMessage(`Change the priority of 'water the plants' in ${mainList} to urgent`);
  delegation = await getLastDelegation();
  reminders = await remindersGet({ list_name: mainList });
  const plants = reminders.reminders.find((r) =>
    r.title.toLowerCase().includes("plants"),
  );
  const priorityUpdated = plants?.priority === "1";
  record(
    "reminders_update",
    `Change the priority of 'water the plants' in ${mainList} to urgent`,
    delegation,
    "Priority is 1 (urgent)",
    `Priority: ${plants?.priority ?? "not found"}`,
    priorityUpdated,
  );

  // ─── GROUP 6: reminders_move (3 tests) ───
  console.log("\n--- Group 6: reminders_move ---");

  const moveTests = [
    { prompt: `Move the 'buy organic groceries' reminder to ${moveList}`, title: "organic groceries" },
    { prompt: `Transfer 'finish the report' to the ${moveList} list`, title: "finish the report" },
    { prompt: `Put the 'call the dentist' reminder in ${moveList} instead`, title: "dentist" },
  ];

  for (const t of moveTests) {
    await sleep(1000);
    await sendWsMessage(t.prompt);
    const delegation = await getLastDelegation();
    const moveReminders = await remindersGet({ list_name: moveList });
    const inMove = moveReminders.reminders.some((r) =>
      r.title.toLowerCase().includes(t.title.toLowerCase()),
    );
    const mainReminders = await remindersGet({ list_name: mainList });
    const inMain = mainReminders.reminders.some((r) =>
      r.title.toLowerCase().includes(t.title.toLowerCase()),
    );
    const pass = inMove && !inMain;
    record(
      "reminders_move",
      t.prompt,
      delegation,
      `Reminder in ${moveList}, not in ${mainList}`,
      pass
        ? `Moved successfully`
        : `In move list: ${inMove}, in main list: ${inMain}`,
      pass,
    );
  }

  // ─── GROUP 7: reminders_complete (3 tests) ───
  console.log("\n--- Group 7: reminders_complete ---");

  const completeTests = [
    { prompt: "Mark 'buy organic groceries' as done", title: "organic groceries" },
    { prompt: "I finished 'finish the report'", title: "finish the report" },
    { prompt: "Complete the 'call the dentist' reminder", title: "dentist" },
  ];

  for (const t of completeTests) {
    await sleep(1000);
    await sendWsMessage(t.prompt);
    const delegation = await getLastDelegation();
    const incomplete = await remindersGet({ list_name: moveList, completed: false });
    const notInIncomplete = !incomplete.reminders.some((r) =>
      r.title.toLowerCase().includes(t.title.toLowerCase()),
    );
    record(
      "reminders_complete",
      t.prompt,
      delegation,
      `Reminder no longer in incomplete list`,
      notInIncomplete
        ? "Completed successfully"
        : `Still in incomplete list`,
      notInIncomplete,
    );
  }

  // ─── GROUP 8: reminders_delete (3 tests) ───
  console.log("\n--- Group 8: reminders_delete ---");

  // Create throwaway reminders first
  await remindersCreate({ title: "IntTest_trash_one", list_name: mainList });
  await remindersCreate({ title: "IntTest_trash_two", list_name: mainList });
  await sleep(500);

  const deleteTests = [
    { prompt: `Delete the 'water the plants' reminder from ${mainList}`, title: "water the plants" },
    { prompt: `Remove 'IntTest_trash_one' from my ${mainList} list`, title: "IntTest_trash_one" },
    { prompt: `Get rid of the 'IntTest_trash_two' reminder in ${mainList}`, title: "IntTest_trash_two" },
  ];

  for (const t of deleteTests) {
    await sleep(1000);
    await sendWsMessage(t.prompt);
    const delegation = await getLastDelegation();
    const afterDelete = await remindersGet({ list_name: mainList });
    const gone = !afterDelete.reminders.some((r) =>
      r.title.toLowerCase().includes(t.title.toLowerCase()),
    );
    record(
      "reminders_delete",
      t.prompt,
      delegation,
      `Reminder '${t.title}' no longer exists`,
      gone ? "Deleted successfully" : "Still exists in list",
      gone,
    );
  }

  // ─── GROUP 9: reminders_delete_list (3 tests) ───
  console.log("\n--- Group 9: reminders_delete_list ---");

  const deleteListTests = [
    { prompt: `Delete the IntTest_Alpha_${TS} list`, name: `IntTest_Alpha_${TS}` },
    { prompt: `Remove my IntTest_Beta_${TS} list`, name: `IntTest_Beta_${TS}` },
    { prompt: `Get rid of the list called IntTest_Gamma_${TS}`, name: `IntTest_Gamma_${TS}` },
  ];

  for (const t of deleteListTests) {
    await sleep(1000);
    await sendWsMessage(t.prompt);
    const delegation = await getLastDelegation();
    const lists = await remindersGetLists();
    const gone = !lists.lists.includes(t.name);
    record(
      "reminders_delete_list",
      t.prompt,
      delegation,
      `List ${t.name} no longer exists`,
      gone ? "Deleted successfully" : "Still exists",
      gone,
    );
  }

  // ─── GROUP 10: Direct responses — no delegation (3 tests) ───
  console.log("\n--- Group 10: Direct responses (no delegation) ---");

  // Snapshot lists before these tests
  const listsBefore = await remindersGetLists();

  const directTests = [
    { prompt: "Hey there, how's it going?", label: "greeting" },
    { prompt: "What's the weather like today?", label: "out-of-scope" },
    { prompt: "What kind of things can you help me with?", label: "capabilities" },
  ];

  for (const t of directTests) {
    await sleep(1000);
    const resp = await sendWsMessage(t.prompt);
    const delegation = await getLastDelegation();
    // Should get a text response, not an error, and should not mention creating/deleting
    const isError = resp.type === "error";
    const mentionsAction = /created|deleted|moved|completed|updated|added/i.test(resp.text);
    const pass = !isError && !mentionsAction;
    record(
      "direct_response",
      t.prompt,
      delegation,
      `Direct text reply, no tool actions (${t.label})`,
      pass
        ? "Responded directly without tool actions"
        : isError
          ? `Error: ${resp.text.slice(0, 100)}`
          : `Response mentions actions: ${resp.text.slice(0, 100)}`,
      pass,
    );
  }

  // Verify no lists were created/deleted during direct response tests
  const listsAfter = await remindersGetLists();
  const listsUnchanged =
    listsBefore.lists.length === listsAfter.lists.length &&
    listsBefore.lists.every((l) => listsAfter.lists.includes(l));
  if (!listsUnchanged) {
    console.log("  WARNING: Lists changed during direct response tests!");
  }

  // ─── OUTPUT RESULTS ───
  console.log("\n\n=== RESULTS JSON ===");
  console.log(JSON.stringify(results));
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
