// Integration test orchestration scaffolding
// Spawns a separate `claude --print` process per test category

import { join } from "path";
import {
  remindersGetLists,
  remindersGet,
  remindersCreate,
  remindersCreateList,
  remindersDeleteList,
} from "../src/tools/apple-reminders";
import {
  calendarGetCalendars,
  calendarGetEvents,
  calendarDeleteEvent,
} from "../src/tools/apple-calendar";
import {
  buildPrompt,
  CATEGORIES,
  STYLES,
  type SharedState,
  type Style,
  type CategoryDef,
} from "./prompts";

// ─── Types ───

interface TestResult {
  num: number;
  tool: string;
  style: string;
  prompt: string;
  delegation: string;
  expected: string;
  actual: string;
  result: "PASS" | "FAIL";
}

interface CategoryOutput {
  category: string;
  results: TestResult[];
  produced_state: Record<string, unknown>;
}

interface CategoryRun {
  category: CategoryDef;
  results: TestResult[];
  durationMs: number;
  error?: string;
}

// ─── Constants ───

const PROJECT_DIR = join(import.meta.dir, "..");
const RESULTS_DIR = join(import.meta.dir, "results");
const TMP_DIR = "/tmp";
const CATEGORY_TIMEOUT_MS = 5 * 60 * 1000; // 5 minutes per category

// ─── Style distribution ───

function assignStyles(categories: CategoryDef[]): Map<string, Style[]> {
  const map = new Map<string, Style[]>();
  let styleIdx = 0;

  for (const cat of categories) {
    const assigned: Style[] = [];
    for (let i = 0; i < cat.testCount; i++) {
      assigned.push(STYLES[styleIdx % STYLES.length]!);
      styleIdx++;
    }
    map.set(cat.id, assigned);
  }

  return map;
}

// ─── Preflight checks ───

async function checkApp(): Promise<boolean> {
  try {
    const ws = new WebSocket("ws://localhost:3000/ws");
    return new Promise((resolve) => {
      const timer = setTimeout(() => { ws.close(); resolve(false); }, 3000);
      ws.onopen = () => { clearTimeout(timer); ws.close(); resolve(true); };
      ws.onerror = () => { clearTimeout(timer); resolve(false); };
    });
  } catch {
    return false;
  }
}

async function checkLmStudio(): Promise<boolean> {
  try {
    const baseUrl = process.env.TINY_AGENT_BASE_URL || "http://localhost:1234/v1";
    const resp = await fetch(`${baseUrl}/models`, { signal: AbortSignal.timeout(3000) });
    return resp.ok;
  } catch {
    return false;
  }
}

// ─── Setup ───

async function setup(ts: string): Promise<void> {
  console.log("Setting up test lists...");
  await remindersCreateList({ name: `IntTest_Main_${ts}` });
  await remindersCreateList({ name: `IntTest_Move_${ts}` });
  console.log(`  Created IntTest_Main_${ts} and IntTest_Move_${ts}`);
}

// ─── Pre-setup for specific categories ───

async function preCategorySetup(categoryId: string, state: SharedState): Promise<void> {
  if (categoryId === "reminders_delete") {
    console.log("  Pre-creating throwaway reminders for delete tests...");
    await remindersCreate({ title: "IntTest_trash_one", list_name: state.mainList });
    await remindersCreate({ title: "IntTest_trash_two", list_name: state.mainList });
  }
}

// ─── Spawn claude --print for a category ───

async function runCategory(
  category: CategoryDef,
  state: SharedState,
  styles: Style[],
  ts: string,
): Promise<CategoryOutput> {
  const tmpFile = join(TMP_DIR, `inttest_${ts}_${category.id}.json`);
  const prompt = buildPrompt(category, state, styles, tmpFile);

  const proc = Bun.spawn(
    ["claude", "--print", "--dangerously-skip-permissions", "-p", prompt],
    {
      cwd: PROJECT_DIR,
      stdout: "pipe",
      stderr: "pipe",
    },
  );

  // Race stdout/stderr reads against timeout
  const readOutput = async () => {
    const stdout = await new Response(proc.stdout).text();
    const stderr = await new Response(proc.stderr).text();
    const exitCode = await proc.exited;
    return { stdout, stderr, exitCode };
  };

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => {
      try { proc.kill(); } catch {}
      reject(new Error(`Timed out after ${CATEGORY_TIMEOUT_MS / 1000}s`));
    }, CATEGORY_TIMEOUT_MS);
  });

  let stdout: string, stderr: string, exitCode: number;
  try {
    ({ stdout, stderr, exitCode } = await Promise.race([readOutput(), timeoutPromise]));
  } catch (e) {
    stdout = "";
    stderr = String(e);
    exitCode = -1;
  }

  if (exitCode !== 0) {
    console.error(`  claude --print exited with code ${exitCode}`);
    if (stderr.trim()) console.error(`  stderr: ${stderr.trim().slice(0, 200)}`);
  }

  // Read results from temp file
  try {
    const file = Bun.file(tmpFile);
    if (await file.exists()) {
      const text = await file.text();
      return JSON.parse(text) as CategoryOutput;
    }
  } catch (e) {
    console.error(`  Failed to parse results from ${tmpFile}: ${e}`);
  }

  // Fallback: try to parse JSON from stdout
  try {
    const jsonMatch = stdout.match(/\{[\s\S]*"category"[\s\S]*"results"[\s\S]*\}/);
    if (jsonMatch) {
      return JSON.parse(jsonMatch[0]) as CategoryOutput;
    }
  } catch {}

  // Total failure — return empty results
  return {
    category: category.id,
    results: Array.from({ length: category.testCount }, (_, i) => ({
      num: i + 1,
      tool: category.id,
      style: styles[i] ?? "Unknown",
      prompt: "N/A (claude instance failed)",
      delegation: "N/A",
      expected: "Test should run",
      actual: `Claude instance failed (exit ${exitCode})`,
      result: "FAIL" as const,
    })),
    produced_state: {},
  };
}

// ─── State fallback: query Apple APIs directly ───

async function fallbackState(categoryId: string, state: SharedState): Promise<Record<string, unknown>> {
  try {
    switch (categoryId) {
      case "reminders_create": {
        const r = await remindersGet({ list_name: state.mainList });
        return { createdReminderTitles: r.reminders.map((x) => x.title) };
      }
      case "reminders_update": {
        const r = await remindersGet({ list_name: state.mainList });
        return { updatedReminderTitles: r.reminders.map((x) => x.title) };
      }
      case "reminders_move": {
        const main = await remindersGet({ list_name: state.mainList });
        const move = await remindersGet({ list_name: state.moveList });
        return {
          movedReminderTitles: move.reminders.map((x) => x.title),
          remainingReminderTitle: main.reminders[0]?.title ?? "",
        };
      }
      case "calendar_get_calendars": {
        const c = await calendarGetCalendars();
        const filtered = c.calendars.filter(
          (n) => !["Siri Suggestions", "Found in Mail", "Birthdays"].includes(n),
        );
        return { calendarName: filtered[0] ?? c.calendars[0] ?? "" };
      }
      case "calendar_create_event": {
        const now = new Date(state.todayISO);
        const start = new Date(now); start.setDate(start.getDate() - 1);
        const end = new Date(now); end.setDate(end.getDate() + 14);
        const events = await calendarGetEvents({
          start_date: start.toISOString(),
          end_date: end.toISOString(),
        });
        return {
          createdEventTitles: events.events
            .filter((e) => e.title.startsWith("IntTest_"))
            .map((e) => e.title),
        };
      }
      case "calendar_update_event": {
        const now = new Date(state.todayISO);
        const start = new Date(now); start.setDate(start.getDate() - 1);
        const end = new Date(now); end.setDate(end.getDate() + 14);
        const events = await calendarGetEvents({
          start_date: start.toISOString(),
          end_date: end.toISOString(),
        });
        return {
          updatedEventTitles: events.events
            .filter((e) => e.title.startsWith("IntTest_"))
            .map((e) => e.title),
        };
      }
      default:
        return {};
    }
  } catch (e) {
    console.error(`  Fallback state query failed for ${categoryId}: ${e}`);
    return {};
  }
}

// ─── Update shared state from produced_state ───

function updateState(state: SharedState, produced: Record<string, unknown>): void {
  if (produced.createdReminderTitles !== undefined) {
    state.createdReminderTitles = produced.createdReminderTitles as string[];
  }
  if (produced.updatedReminderTitles !== undefined) {
    state.updatedReminderTitles = produced.updatedReminderTitles as string[];
  }
  if (produced.movedReminderTitles !== undefined) {
    state.movedReminderTitles = produced.movedReminderTitles as string[];
  }
  if (produced.remainingReminderTitle !== undefined) {
    state.remainingReminderTitle = produced.remainingReminderTitle as string;
  }
  if (produced.calendarName !== undefined) {
    state.calendarName = produced.calendarName as string;
  }
  if (produced.createdEventTitles !== undefined) {
    state.createdEventTitles = produced.createdEventTitles as string[];
  }
  if (produced.updatedEventTitles !== undefined) {
    state.updatedEventTitles = produced.updatedEventTitles as string[];
  }
}

// ─── Cleanup ───

async function cleanup(ts: string, todayISO: string): Promise<void> {
  console.log("\nCleaning up all IntTest_* data...");

  // Clean up reminder lists
  try {
    const { lists } = await remindersGetLists();
    for (const name of lists) {
      if (name.startsWith("IntTest_")) {
        try {
          await remindersDeleteList({ name });
          console.log(`  Deleted list: ${name}`);
        } catch (e) {
          console.error(`  Failed to delete list ${name}: ${e}`);
        }
      }
    }
  } catch (e) {
    console.error(`  Failed to list reminders for cleanup: ${e}`);
  }

  // Clean up calendar events
  try {
    const now = new Date(todayISO);
    const start = new Date(now); start.setDate(start.getDate() - 7);
    const end = new Date(now); end.setDate(end.getDate() + 30);
    const events = await calendarGetEvents({
      start_date: start.toISOString(),
      end_date: end.toISOString(),
    });
    for (const evt of events.events) {
      if (evt.title.startsWith("IntTest_")) {
        try {
          const delResult = await calendarDeleteEvent({ title: evt.title, search_date: evt.start_date });
          if (delResult.status === "error") {
            console.error(`  Failed to delete event ${evt.title}: ${delResult.message}`);
          } else {
            console.log(`  Deleted event: ${evt.title}`);
          }
        } catch (e) {
          console.error(`  Failed to delete event ${evt.title}: ${e}`);
        }
      }
    }
  } catch (e) {
    console.error(`  Failed to clean up calendar events: ${e}`);
  }

  console.log("Cleanup complete.");
}

// ─── Report generation ───

function generateReport(
  runs: CategoryRun[],
  state: SharedState,
  totalDurationMs: number,
): string {
  const allResults: (TestResult & { categoryId: string })[] = [];
  let globalNum = 0;
  for (const run of runs) {
    for (const r of run.results) {
      globalNum++;
      allResults.push({ ...r, num: globalNum, categoryId: run.category.id });
    }
  }

  const passCount = allResults.filter((r) => r.result === "PASS").length;
  const total = allResults.length;
  const pct = total > 0 ? ((passCount / total) * 100).toFixed(1) : "0.0";

  const now = new Date();
  const humanTime = now.toLocaleString("en-US", {
    month: "long", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit",
  });

  const bigBrainModel = process.env.MODEL_NAME || "anthropic/claude-sonnet-4-20250514";
  const tinyAgentModel = process.env.TINY_AGENT_MODEL || "qwen/qwen3-1.7b";

  const durationSec = (totalDurationMs / 1000).toFixed(0);

  let md = `# Integration Test Results — ${humanTime}

**BigBrain Model:** ${bigBrainModel}
**TinyAgent Model:** ${tinyAgentModel}
**Score: ${passCount}/${total} (${pct}%)**
**Duration:** ${durationSec}s
**Test runner:** claude --print (per-category isolation)

## Results

| # | Tool | Style | Prompt | Delegation | Expected | Actual | Result |
|---|------|-------|--------|------------|----------|--------|--------|
`;

  for (const r of allResults) {
    const prompt = r.prompt.replace(/\|/g, "\\|").slice(0, 80);
    const delegation = r.delegation.replace(/\|/g, "\\|").slice(0, 80);
    const expected = r.expected.replace(/\|/g, "\\|").slice(0, 60);
    const actual = r.actual.replace(/\|/g, "\\|").slice(0, 60);
    md += `| ${r.num} | ${r.tool} | ${r.style} | "${prompt}" | "${delegation}" | ${expected} | ${actual} | ${r.result} |\n`;
  }

  // Failures section
  const failures = allResults.filter((r) => r.result === "FAIL");
  md += "\n## Failures\n\n";

  if (failures.length === 0) {
    md += "None — all tests passed!\n";
  } else {
    for (const f of failures) {
      md += `### Test ${f.num}: ${f.tool}
- **Category:** ${f.categoryId}
- **Prompt:** "${f.prompt}"
- **Delegation:** "${f.delegation}"
- **Style:** ${f.style}
- **Expected:** ${f.expected}
- **Actual:** ${f.actual}

`;
    }
  }

  // Style coverage
  const styleCounts = new Map<string, { count: number; example: string }>();
  for (const r of allResults) {
    const existing = styleCounts.get(r.style);
    if (existing) {
      existing.count++;
    } else {
      styleCounts.set(r.style, { count: 1, example: r.prompt.slice(0, 80) });
    }
  }

  md += "## Style Coverage\n\n";
  md += "| Style | Count | Example Prompt |\n";
  md += "|-------|-------|----------------|\n";
  for (const style of STYLES) {
    const entry = styleCounts.get(style);
    if (entry) {
      md += `| ${style} | ${entry.count} | "${entry.example}" |\n`;
    } else {
      md += `| ${style} | 0 | (not used) |\n`;
    }
  }

  // Category breakdown
  md += "\n## Category Breakdown\n\n";
  md += "| Category | Tests | Passed | Rate | Duration |\n";
  md += "|----------|-------|--------|------|----------|\n";
  for (const run of runs) {
    const passed = run.results.filter((r) => r.result === "PASS").length;
    const rate = run.results.length > 0 ? ((passed / run.results.length) * 100).toFixed(0) : "0";
    const dur = (run.durationMs / 1000).toFixed(0);
    md += `| ${run.category.id} | ${run.results.length} | ${passed} | ${rate}% | ${dur}s |\n`;
  }

  // Summary
  md += `\n## Summary\n\n`;
  md += `Ran ${total} tests across ${runs.length} categories in ${durationSec} seconds. `;
  md += `Score: ${passCount}/${total} (${pct}%). `;
  if (failures.length === 0) {
    md += "All tests passed.";
  } else {
    md += `${failures.length} failure(s) detected.`;
  }
  md += "\n";

  return md;
}

// ─── Main ───

async function main() {
  const startTime = Date.now();
  const ts = String(Date.now());
  const todayISO = new Date().toISOString().split("T")[0]!;

  console.log("=== Integration Test Runner ===\n");

  // Preflight
  console.log("Preflight checks...");
  const appOk = await checkApp();
  if (!appOk) {
    console.error("ERROR: App not running on port 3000. Start it with: bun src/index.ts");
    process.exit(1);
  }
  console.log("  App: OK");

  const lmOk = await checkLmStudio();
  if (!lmOk) {
    console.error("ERROR: LM Studio not reachable. Start it and load a model.");
    process.exit(1);
  }
  console.log("  LM Studio: OK");

  // Initialize shared state
  const state: SharedState = {
    ts,
    mainList: `IntTest_Main_${ts}`,
    moveList: `IntTest_Move_${ts}`,
    todayISO,
    createdReminderTitles: [],
    updatedReminderTitles: [],
    movedReminderTitles: [],
    remainingReminderTitle: "",
    calendarName: "",
    createdEventTitles: [],
    updatedEventTitles: [],
  };

  // Setup
  await setup(ts);

  // Assign styles to categories
  const styleMap = assignStyles(CATEGORIES);

  // Run categories sequentially
  const runs: CategoryRun[] = [];

  try {
    for (const category of CATEGORIES) {
      console.log(`\n--- ${category.id} (${category.testCount} tests) ---`);
      console.log(`  ${category.description}`);

      const catStart = Date.now();

      // Pre-setup if needed
      await preCategorySetup(category.id, state);

      const styles = styleMap.get(category.id) ?? [];

      try {
        const output = await runCategory(category, state, styles, ts);

        // Log results summary
        const passed = output.results.filter((r) => r.result === "PASS").length;
        console.log(`  Results: ${passed}/${output.results.length} passed`);

        // Update state from produced_state
        if (output.produced_state && Object.keys(output.produced_state).length > 0) {
          updateState(state, output.produced_state);
          console.log(`  State updated: ${Object.keys(output.produced_state).join(", ")}`);
        } else {
          // Fallback: query APIs directly for state-producing categories
          const stateProducers = [
            "reminders_create", "reminders_update", "reminders_move",
            "calendar_get_calendars", "calendar_create_event", "calendar_update_event",
          ];
          if (stateProducers.includes(category.id)) {
            console.log("  No produced_state, using fallback...");
            const fb = await fallbackState(category.id, state);
            if (Object.keys(fb).length > 0) {
              updateState(state, fb);
              console.log(`  Fallback state: ${Object.keys(fb).join(", ")}`);
            }
          }
        }

        runs.push({
          category,
          results: output.results,
          durationMs: Date.now() - catStart,
        });
      } catch (e) {
        console.error(`  CATEGORY FAILED: ${e}`);

        // Mark all tests as failed
        runs.push({
          category,
          results: Array.from({ length: category.testCount }, (_, i) => ({
            num: i + 1,
            tool: category.id,
            style: styles[i] ?? "Unknown",
            prompt: "N/A (category error)",
            delegation: "N/A",
            expected: "Test should run",
            actual: `Error: ${String(e).slice(0, 100)}`,
            result: "FAIL" as const,
          })),
          durationMs: Date.now() - catStart,
          error: String(e),
        });

        // Still try fallback state
        const fb = await fallbackState(category.id, state);
        if (Object.keys(fb).length > 0) updateState(state, fb);
      }
    }
  } finally {
    // Cleanup always runs
    await cleanup(ts, todayISO);

    // Clean up temp files
    for (const cat of CATEGORIES) {
      const tmpFile = join(TMP_DIR, `inttest_${ts}_${cat.id}.json`);
      try {
        const f = Bun.file(tmpFile);
        if (await f.exists()) await import("fs/promises").then((fs) => fs.unlink(tmpFile));
      } catch {}
    }
  }

  // Generate report
  const totalDuration = Date.now() - startTime;
  const report = generateReport(runs, state, totalDuration);

  // Write report
  const isoTs = new Date().toISOString().replace(/:/g, "-").split(".")[0]!;
  const reportPath = join(RESULTS_DIR, `${isoTs}.md`);
  await Bun.write(reportPath, report);
  console.log(`\nReport written to: ${reportPath}`);

  // Print summary
  const allResults = runs.flatMap((r) => r.results);
  const passCount = allResults.filter((r) => r.result === "PASS").length;
  const total = allResults.length;
  const finalPct = total > 0 ? ((passCount / total) * 100).toFixed(1) : "0.0";
  console.log(`\nFinal score: ${passCount}/${total} (${finalPct}%)`);
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
