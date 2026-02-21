# Local Admin Agent — Project Scaffolding

## The Idea

A personal AI admin assistant that runs locally on your MacBook. You talk to a "big brain" model via OpenRouter (any model: Claude, GPT, Gemma, etc.), and when an action needs to happen — creating a reminder, completing a task, listing what's due — it hands off to a tiny fine-tuned model (Qwen 3 1.7B) that executes the exact calls. Fast, cheap, private.

**v1 scope: Apple Reminders only.** No calendar, no email, no ClickUp. Just reminders — proving the full pipeline works end-to-end before adding complexity.

**Stack: TypeScript + Bun + minimal chat UI in the browser.**

---

## Architecture Overview

```
 Browser (localhost:3000)
  │  Chat UI — you type, agent responds
  │
  ▼
┌──────────────────────────────────────┐
│  BUN SERVER  (TypeScript)            │
│                                      │
│  ┌─────────────┐  ┌──────────────┐  │
│  │ ORCHESTRATOR │  │  CHAT API    │  │
│  │              │  │  (WebSocket  │  │
│  │ Routes input │  │   or REST)   │  │
│  │ to Big Brain │  └──────────────┘  │
│  │ executes     │                    │
│  │ tool calls   │  ┌──────────────┐  │
│  │ returns      │  │  STATIC UI   │  │
│  │ results      │  │  (HTML/CSS/  │  │
│  └──────┬───────┘  │   JS)        │  │
│         │          └──────────────┘  │
└─────────┼────────────────────────────┘
          │
  ┌───────┴────────┐
  │                │
  ▼                ▼
┌──────────┐ ┌──────────────┐
│ BIG BRAIN│ │ TINY AGENT   │
│OpenRouter│ │ Qwen 3 1.7B  │
│(any model│ │ via Ollama   │
│          │ │ (Phase 3)    │
└──────────┘ └──────┬───────┘
                    │
            ┌───────┴───────┐
            │APPLE REMINDERS│
            │(osascript /   │
            │ AppleScript)  │
            └───────────────┘
```

**Why this stack?**

- **Bun** — Fast AF runtime, native TypeScript, built-in server, no webpack/vite needed
- **OpenRouter** — Single API to test any model (Claude, GPT-4o, Gemma, etc.). OpenAI-compatible SDK, swap models via `MODEL_NAME` env var.
- **AppleScript via child_process** — `Bun.spawn(["osascript", "-e", ...])` works perfectly
- **Browser chat UI** — Zero framework. Plain HTML + vanilla JS + a WebSocket. Looks like ChatGPT, runs locally.
- **No Electron** — Your browser IS the UI. Save Electron packaging hell for v3.

---

## Phase 0 — Define Your Tools

Before anything else, define the exact tools the agent can use. This becomes the contract between the Big Brain and the Tiny Agent, AND the foundation for your synthetic training data later.

### Tool Schema Format

Use OpenAI-compatible function calling format (works with Claude API, Qwen 3, Ollama, everything):

### v1 Tool Set (Apple Reminders Only)

| Tool          | Name                  | Description                                                         |
| ------------- | --------------------- | ------------------------------------------------------------------- |
| **Create**    | `reminders_create`    | Create a new reminder with optional list, due date, notes, priority |
| **List**      | `reminders_get`       | Get reminders, optionally filtered by list and/or completion status |
| **Complete**  | `reminders_complete`  | Mark a reminder as completed by title                               |
| **Update**    | `reminders_update`    | Update an existing reminder (title, due date, notes, priority)      |
| **Get Lists** | `reminders_get_lists` | Get all available reminder lists                                    |

**5 tools. That's it.**

### Full Schemas

```typescript
// src/tools/schemas.ts

import type { ChatCompletionTool } from "openai/resources/chat/completions";

export const toolSchemas: ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "reminders_create",
      description: "Create a new reminder in Apple Reminders",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "The reminder title" },
          list_name: {
            type: "string",
            description:
              "Reminders list name (e.g. 'Work', 'Personal'). Uses default list if omitted.",
          },
          due_date: {
            type: "string",
            description: "Due date in ISO 8601 format. Optional.",
          },
          notes: {
            type: "string",
            description: "Additional notes. Optional.",
          },
          priority: {
            type: "number",
            description: "1=high, 5=medium, 9=low, 0=none. Optional.",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_get",
      description:
        "Get reminders from Apple Reminders, optionally filtered by list and completion status",
      parameters: {
        type: "object",
        properties: {
          list_name: {
            type: "string",
            description: "Filter by list name. Returns all lists if omitted.",
          },
          completed: {
            type: "boolean",
            description:
              "If true, return completed. If false, return incomplete. Defaults to false.",
          },
        },
        required: [],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_complete",
      description: "Mark a reminder as completed",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description: "Title of the reminder to complete (fuzzy match)",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_update",
      description: "Update an existing reminder's properties",
      parameters: {
        type: "object",
        properties: {
          title: {
            type: "string",
            description:
              "Current title of the reminder to update (fuzzy match)",
          },
          new_title: { type: "string", description: "New title. Optional." },
          due_date: {
            type: "string",
            description: "New due date in ISO 8601. Optional.",
          },
          notes: { type: "string", description: "New notes. Optional." },
          priority: {
            type: "number",
            description: "New priority (1/5/9/0). Optional.",
          },
        },
        required: ["title"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "reminders_get_lists",
      description: "Get all available reminder lists",
      parameters: {
        type: "object",
        properties: {},
        required: [],
      },
    },
  },
];
```

---

## Phase 1 — Project Structure

```
admin-agent/
├── src/
│   ├── index.ts                 # Bun server entry point
│   ├── orchestrator.ts          # Main agent loop
│   ├── tools/
│   │   ├── schemas.ts           # Tool definitions (above)
│   │   ├── apple-reminders.ts   # AppleScript wrapper
│   │   └── executor.ts          # Maps tool calls → wrapper methods
│   ├── llm/
│   │   ├── big-brain.ts         # OpenRouter interface (OpenAI SDK)
│   │   └── tiny-agent.ts        # Ollama interface (Phase 3)
│   ├── logger.ts                # JSONL interaction logger
│   └── types.ts                 # Shared types
├── ui/
│   ├── index.html               # Chat interface
│   ├── style.css                # Minimal styles
│   └── chat.js                  # WebSocket client (vanilla JS)
├── logs/
│   └── interactions.jsonl       # Logged interactions
├── .env                         # API keys (git-ignored)
├── .env.example                 # Template for .env
├── .gitignore
├── package.json
├── tsconfig.json
└── bunfig.toml
```

### Setup

```bash
mkdir admin-agent && cd admin-agent
bun init -y
bun add openai
bun add -d @types/bun
```

### Environment Variables

Create a `.env` file (Bun loads it automatically):

```bash
# .env
OPENROUTER_API_KEY=sk-or-v1-...
MODEL_NAME=anthropic/claude-sonnet-4-20250514
```

Create `.env.example` (committed to git, no secrets):

```bash
# .env.example
OPENROUTER_API_KEY=
MODEL_NAME=anthropic/claude-sonnet-4-20250514
```

### .gitignore

```
node_modules/
dist/
logs/
.env
```

### tsconfig.json

```jsonc
// tsconfig.json
{
  "compilerOptions": {
    "target": "ESNext",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "strict": true,
    "esModuleInterop": true,
    "outDir": "./dist",
    "rootDir": "./src",
    "types": ["bun-types"],
  },
  "include": ["src/**/*"],
}
```

---

## Phase 2 — Wire Up Everything

### 2a. Apple Reminders Wrapper

```typescript
// src/tools/apple-reminders.ts

interface ReminderResult {
  status: string;
  title?: string;
  message?: string;
}

interface RemindersListResult {
  reminders: Array<{
    list: string;
    title: string;
    due_date: string;
    priority: string;
  }>;
  count: number;
}

interface ListsResult {
  lists: string[];
}

async function runAppleScript(script: string): Promise<string> {
  const proc = Bun.spawn(["osascript", "-e", script], {
    stdout: "pipe",
    stderr: "pipe",
  });

  const stdout = await new Response(proc.stdout).text();
  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    throw new Error(`AppleScript error: ${stderr.trim()}`);
  }

  return stdout.trim();
}

function formatDateForAppleScript(isoDate: string): string {
  const dt = new Date(isoDate);
  // AppleScript expects: "February 25, 2025 3:00:00 PM"
  return dt.toLocaleString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
}

// Escape double quotes in strings for AppleScript
function esc(str: string): string {
  return str.replace(/"/g, '\\"');
}

export async function remindersCreate(args: {
  title: string;
  list_name?: string;
  due_date?: string;
  notes?: string;
  priority?: number;
}): Promise<ReminderResult> {
  const props: string[] = [`name:"${esc(args.title)}"`];
  if (args.notes) props.push(`body:"${esc(args.notes)}"`);
  if (args.priority) props.push(`priority:${args.priority}`);

  const target = args.list_name
    ? `list "${esc(args.list_name)}"`
    : "default list";

  let script = `
    tell application "Reminders"
      set newReminder to make new reminder in ${target} ¬
        with properties {${props.join(", ")}}
  `;

  if (args.due_date) {
    const dateStr = formatDateForAppleScript(args.due_date);
    script += `
      set due date of newReminder to date "${dateStr}"
    `;
  }

  script += `
      return name of newReminder
    end tell
  `;

  const result = await runAppleScript(script);
  return { status: "created", title: result };
}

export async function remindersGet(args: {
  list_name?: string;
  completed?: boolean;
}): Promise<RemindersListResult> {
  const completedFilter = args.completed ? "true" : "false";

  // If list_name is provided, query that list only.
  // If omitted, iterate ALL lists and include the list name per reminder.
  const script = args.list_name
    ? `
    tell application "Reminders"
      set output to ""
      set theReminders to (reminders in list "${esc(args.list_name)}" ¬
        whose completed is ${completedFilter})
      repeat with r in theReminders
        set dueStr to ""
        try
          set dueStr to due date of r as string
        end try
        set output to output & "${esc(args.list_name)}" & "|" ¬
          & name of r & "|" ¬
          & dueStr & "|" ¬
          & priority of r & linefeed
      end repeat
      return output
    end tell
  `
    : `
    tell application "Reminders"
      set output to ""
      repeat with l in lists
        set listName to name of l
        set theReminders to (reminders in l ¬
          whose completed is ${completedFilter})
        repeat with r in theReminders
          set dueStr to ""
          try
            set dueStr to due date of r as string
          end try
          set output to output & listName & "|" ¬
            & name of r & "|" ¬
            & dueStr & "|" ¬
            & priority of r & linefeed
        end repeat
      end repeat
      return output
    end tell
  `;

  const result = await runAppleScript(script);
  const reminders = result
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [list = "", title = "", due_date = "", priority = ""] =
        line.split("|");
      return {
        list: list.trim(),
        title: title.trim(),
        due_date: due_date.trim(),
        priority: priority.trim(),
      };
    });

  return { reminders, count: reminders.length };
}

export async function remindersComplete(args: {
  title: string;
}): Promise<ReminderResult> {
  // Step 1: Fetch all incomplete reminder names via AppleScript
  const fetchScript = `
    tell application "Reminders"
      set output to ""
      repeat with l in lists
        set theReminders to (reminders in l whose completed is false)
        repeat with r in theReminders
          set output to output & name of r & linefeed
        end repeat
      end repeat
      return output
    end tell
  `;

  const allNames = (await runAppleScript(fetchScript))
    .split("\n")
    .filter((n) => n.trim());

  // Step 2: Case-insensitive fuzzy match in TypeScript
  const query = args.title.toLowerCase();
  const matches = allNames.filter((n) =>
    n.toLowerCase().includes(query),
  );

  if (matches.length === 0) {
    return {
      status: "error",
      message: `No incomplete reminder matching '${args.title}'`,
    };
  }
  if (matches.length > 1) {
    return {
      status: "error",
      message: `Multiple reminders match '${args.title}': ${matches.join(", ")}. Be more specific.`,
    };
  }

  // Step 3: Complete the exact match
  const exactName = matches[0];
  const completeScript = `
    tell application "Reminders"
      set theReminders to (reminders whose name is "${esc(exactName)}" ¬
        and completed is false)
      if (count of theReminders) > 0 then
        set completed of item 1 of theReminders to true
        return name of item 1 of theReminders
      else
        return "NOT_FOUND"
      end if
    end tell
  `;

  const result = await runAppleScript(completeScript);
  if (result === "NOT_FOUND") {
    return {
      status: "error",
      message: `No incomplete reminder matching '${args.title}'`,
    };
  }
  return { status: "completed", title: result };
}

export async function remindersUpdate(args: {
  title: string;
  new_title?: string;
  due_date?: string;
  notes?: string;
  priority?: number;
}): Promise<ReminderResult> {
  // Step 1: Fetch all incomplete reminder names via AppleScript
  const fetchScript = `
    tell application "Reminders"
      set output to ""
      repeat with l in lists
        set theReminders to (reminders in l whose completed is false)
        repeat with r in theReminders
          set output to output & name of r & linefeed
        end repeat
      end repeat
      return output
    end tell
  `;

  const allNames = (await runAppleScript(fetchScript))
    .split("\n")
    .filter((n) => n.trim());

  // Step 2: Case-insensitive fuzzy match in TypeScript
  const query = args.title.toLowerCase();
  const matches = allNames.filter((n) =>
    n.toLowerCase().includes(query),
  );

  if (matches.length === 0) {
    return { status: "error", message: `No reminder matching '${args.title}'` };
  }
  if (matches.length > 1) {
    return {
      status: "error",
      message: `Multiple reminders match '${args.title}': ${matches.join(", ")}. Be more specific.`,
    };
  }

  // Step 3: Apply updates to the exact match
  const exactName = matches[0];
  const updates: string[] = [];
  if (args.new_title)
    updates.push(`set name of target to "${esc(args.new_title)}"`);
  if (args.notes) updates.push(`set body of target to "${esc(args.notes)}"`);
  if (args.priority !== undefined)
    updates.push(`set priority of target to ${args.priority}`);
  if (args.due_date) {
    const dateStr = formatDateForAppleScript(args.due_date);
    updates.push(`set due date of target to date "${dateStr}"`);
  }

  const updateScript = `
    tell application "Reminders"
      set theReminders to (reminders whose name is "${esc(exactName)}" ¬
        and completed is false)
      if (count of theReminders) > 0 then
        set target to item 1 of theReminders
        ${updates.join("\n        ")}
        return name of target
      else
        return "NOT_FOUND"
      end if
    end tell
  `;

  const result = await runAppleScript(updateScript);
  if (result === "NOT_FOUND") {
    return { status: "error", message: `No reminder matching '${args.title}'` };
  }
  return { status: "updated", title: result };
}

export async function remindersGetLists(): Promise<ListsResult> {
  const script = `
    tell application "Reminders"
      set output to ""
      repeat with l in lists
        set output to output & name of l & linefeed
      end repeat
      return output
    end tell
  `;

  const result = await runAppleScript(script);
  const lists = result.split("\n").filter((l) => l.trim());
  return { lists };
}
```

### 2b. Tool Executor

```typescript
// src/tools/executor.ts

import {
  remindersCreate,
  remindersGet,
  remindersComplete,
  remindersUpdate,
  remindersGetLists,
} from "./apple-reminders";

type ToolFn = (args: any) => Promise<any>;

const toolMap: Record<string, ToolFn> = {
  reminders_create: remindersCreate,
  reminders_get: remindersGet,
  reminders_complete: remindersComplete,
  reminders_update: remindersUpdate,
  reminders_get_lists: remindersGetLists,
};

export async function executeTool(
  name: string,
  args: Record<string, unknown>,
): Promise<unknown> {
  const fn = toolMap[name];
  if (!fn) {
    return { error: `Unknown tool: ${name}` };
  }
  try {
    return await fn(args);
  } catch (err) {
    return { error: String(err) };
  }
}
```

### 2c. Big Brain (OpenRouter via OpenAI SDK)

```typescript
// src/llm/big-brain.ts

import OpenAI from "openai";
import { toolSchemas } from "../tools/schemas";
import type {
  ChatCompletionMessageParam,
  ChatCompletionMessage,
  ChatCompletionMessageToolCall,
} from "openai/resources/chat/completions";

const SYSTEM_PROMPT = `You are a personal admin assistant that manages Apple Reminders.
When the user asks you to do something actionable, use the provided tools.
Be concise. If the user mentions a time or date, convert it to ISO 8601.
The user's timezone is Europe/Bucharest (EET/EEST).
You can only manage reminders — if asked about anything else, say so politely.`;

export class BigBrain {
  private client: OpenAI;
  private model: string;

  constructor(
    model = process.env.MODEL_NAME ?? "anthropic/claude-sonnet-4-20250514",
  ) {
    this.client = new OpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
    });
    this.model = model;
  }

  async chat(messages: ChatCompletionMessageParam[]) {
    // Prepend system prompt as first message
    const fullMessages: ChatCompletionMessageParam[] = [
      { role: "system", content: SYSTEM_PROMPT },
      ...messages,
    ];

    return this.client.chat.completions.create({
      model: this.model,
      max_tokens: 1024,
      messages: fullMessages,
      tools: toolSchemas,
    });
  }

  /** Extract tool calls from a response message */
  static getToolCalls(
    message: ChatCompletionMessage,
  ): ChatCompletionMessageToolCall[] {
    return message.tool_calls ?? [];
  }

  /** Extract text content from a response message */
  static getText(message: ChatCompletionMessage): string {
    return message.content ?? "";
  }
}
```

### 2d. Orchestrator (with tool-chaining loop)

The orchestrator uses a `while` loop so the model can make multiple tool calls
in sequence. For example, "add to my Work list" might cause the model to first
call `reminders_get_lists` to verify the list exists, then call `reminders_create`.

```typescript
// src/orchestrator.ts

import { BigBrain } from "./llm/big-brain";
import { executeTool } from "./tools/executor";
import { logInteraction } from "./logger";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";

const MAX_ITERATIONS = 10;
const brain = new BigBrain();

export async function handleMessage(
  userInput: string,
  conversationHistory: ChatCompletionMessageParam[],
): Promise<string> {
  // Add user message
  conversationHistory.push({ role: "user", content: userInput });

  const allToolResults: Array<{ name: string; args: any; result: any }> = [];
  let iterations = 0;

  // Tool-chaining loop: keep calling the model until it responds with no tool calls
  while (iterations < MAX_ITERATIONS) {
    iterations++;

    const response = await brain.chat(conversationHistory);
    const message = response.choices[0].message;

    // Add assistant message to history (including any tool_calls)
    conversationHistory.push(message);

    const toolCalls = BigBrain.getToolCalls(message);

    // No tool calls → model is done, return the text response
    if (toolCalls.length === 0) {
      const finalText = BigBrain.getText(message);

      await logInteraction({
        timestamp: new Date().toISOString(),
        user_input: userInput,
        tool_calls: allToolResults,
        final_response: finalText,
      });

      return finalText;
    }

    // Execute each tool call and feed results back
    for (const toolCall of toolCalls) {
      const args = JSON.parse(toolCall.function.arguments);
      const result = await executeTool(toolCall.function.name, args);

      allToolResults.push({
        name: toolCall.function.name,
        args,
        result,
      });

      // OpenAI tool result format
      conversationHistory.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(result),
      });
    }
  }

  // Safety fallback if max iterations exceeded
  return "I'm having trouble completing this request — too many steps. Please try a simpler request.";
}
```

### 2e. Logger

```typescript
// src/logger.ts

import { appendFile, mkdir } from "fs/promises";
import { join } from "path";

const LOG_DIR = join(import.meta.dir, "..", "logs");
const LOG_FILE = join(LOG_DIR, "interactions.jsonl");

export async function logInteraction(entry: {
  timestamp: string;
  user_input: string;
  tool_calls: Array<{ name: string; args: any; result: any }>;
  final_response: string;
}) {
  await mkdir(LOG_DIR, { recursive: true });
  await appendFile(LOG_FILE, JSON.stringify(entry) + "\n");
}
```

### 2f. Bun Server + WebSocket

```typescript
// src/index.ts

import { handleMessage } from "./orchestrator";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { join } from "path";

const UI_DIR = join(import.meta.dir, "..", "ui");

// Per-connection conversation history
const sessions = new Map<string, ChatCompletionMessageParam[]>();

// Track sessions currently processing a request
const processing = new Set<string>();

const server = Bun.serve({
  port: 3000,

  async fetch(req) {
    const url = new URL(req.url);

    // Upgrade WebSocket connections
    if (url.pathname === "/ws") {
      const sessionId = crypto.randomUUID();
      const upgraded = server.upgrade(req, { data: { sessionId } });
      if (!upgraded) {
        return new Response("WebSocket upgrade failed", { status: 400 });
      }
      return undefined as any;
    }

    // Serve static UI files
    const filePath =
      url.pathname === "/"
        ? join(UI_DIR, "index.html")
        : join(UI_DIR, url.pathname);

    const file = Bun.file(filePath);
    if (await file.exists()) {
      return new Response(file);
    }

    return new Response("Not Found", { status: 404 });
  },

  websocket: {
    open(ws) {
      const { sessionId } = ws.data as { sessionId: string };
      sessions.set(sessionId, []);
      console.log(`[${sessionId.slice(0, 8)}] Connected`);
    },

    async message(ws, message) {
      const { sessionId } = ws.data as { sessionId: string };
      const userInput = String(message);

      // Reject if already processing a message for this session
      if (processing.has(sessionId)) {
        ws.send(
          JSON.stringify({
            type: "error",
            text: "Still processing your previous message — please wait.",
          }),
        );
        return;
      }

      const history = sessions.get(sessionId) ?? [];
      console.log(`[${sessionId.slice(0, 8)}] User: ${userInput}`);

      processing.add(sessionId);
      try {
        const response = await handleMessage(userInput, history);
        ws.send(JSON.stringify({ type: "response", text: response }));
      } catch (err) {
        console.error("Error:", err);
        ws.send(
          JSON.stringify({
            type: "error",
            text: `Something went wrong: ${String(err)}`,
          }),
        );
      } finally {
        processing.delete(sessionId);
      }
    },

    close(ws) {
      const { sessionId } = ws.data as { sessionId: string };
      sessions.delete(sessionId);
      processing.delete(sessionId);
      console.log(`[${sessionId.slice(0, 8)}] Disconnected`);
    },
  },
});

console.log(`Admin Agent running at http://localhost:${server.port}`);
```

### 2g. Chat UI

```html
<!-- ui/index.html -->
<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Admin Agent</title>
    <link rel="stylesheet" href="/style.css" />
  </head>
  <body>
    <div id="app">
      <header>
        <h1>🧠 Admin Agent</h1>
        <span class="badge">Apple Reminders</span>
      </header>

      <div id="messages"></div>

      <form id="input-form">
        <input
          type="text"
          id="input"
          placeholder="Remind me to..."
          autocomplete="off"
          autofocus
        />
        <button type="submit">Send</button>
      </form>
    </div>
    <script src="/chat.js"></script>
  </body>
</html>
```

```css
/* ui/style.css */
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  background: #0a0a0a;
  color: #e0e0e0;
  height: 100vh;
  display: flex;
  justify-content: center;
}

#app {
  width: 100%;
  max-width: 640px;
  height: 100vh;
  display: flex;
  flex-direction: column;
}

header {
  padding: 16px 20px;
  border-bottom: 1px solid #222;
  display: flex;
  align-items: center;
  gap: 12px;
}

header h1 {
  font-size: 18px;
  font-weight: 600;
}

.badge {
  font-size: 11px;
  background: #1a3a2a;
  color: #4ade80;
  padding: 2px 8px;
  border-radius: 999px;
}

#messages {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.msg {
  max-width: 85%;
  padding: 10px 14px;
  border-radius: 12px;
  font-size: 14px;
  line-height: 1.5;
  white-space: pre-wrap;
}

.msg.user {
  align-self: flex-end;
  background: #2563eb;
  color: white;
  border-bottom-right-radius: 4px;
}

.msg.agent {
  align-self: flex-start;
  background: #1e1e1e;
  border: 1px solid #333;
  border-bottom-left-radius: 4px;
}

.msg.error {
  align-self: flex-start;
  background: #2a1515;
  border: 1px solid #5c2020;
  color: #f87171;
}

.msg.thinking {
  align-self: flex-start;
  background: #1e1e1e;
  border: 1px solid #333;
  color: #888;
  font-style: italic;
}

#input-form {
  padding: 16px 20px;
  border-top: 1px solid #222;
  display: flex;
  gap: 8px;
}

#input {
  flex: 1;
  padding: 10px 14px;
  background: #1e1e1e;
  border: 1px solid #333;
  border-radius: 8px;
  color: white;
  font-size: 14px;
  outline: none;
}

#input:focus {
  border-color: #2563eb;
}

button {
  padding: 10px 20px;
  background: #2563eb;
  color: white;
  border: none;
  border-radius: 8px;
  font-size: 14px;
  cursor: pointer;
}

button:hover {
  background: #1d4ed8;
}
button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
```

```javascript
// ui/chat.js

const messages = document.getElementById("messages");
const form = document.getElementById("input-form");
const input = document.getElementById("input");

let ws;
let reconnectDelay = 1000; // Start at 1s
const MAX_RECONNECT_DELAY = 30000; // Cap at 30s

function addMessage(text, type = "agent") {
  const div = document.createElement("div");
  div.className = `msg ${type}`;
  div.textContent = text;
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
  return div;
}

function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);

  ws.onopen = () => {
    reconnectDelay = 1000; // Reset backoff on success
    addMessage("Connected. What can I help you with?", "agent");
  };

  ws.onmessage = (event) => {
    // Remove thinking indicator
    const thinking = messages.querySelector(".thinking");
    if (thinking) thinking.remove();

    const data = JSON.parse(event.data);
    addMessage(data.text, data.type === "error" ? "error" : "agent");
    input.disabled = false;
    input.focus();
  };

  ws.onerror = () => addMessage("Connection error.", "error");

  ws.onclose = () => {
    addMessage(
      `Disconnected. Reconnecting in ${reconnectDelay / 1000}s...`,
      "error",
    );
    setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
      connect();
    }, reconnectDelay);
  };
}

connect();

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;

  addMessage(text, "user");
  ws.send(text);
  input.value = "";
  input.disabled = true;

  // Show thinking indicator
  addMessage("Thinking...", "thinking");
});
```

### 2h. Run It

```bash
# Create .env with your OpenRouter API key (Bun loads .env automatically)
cat > .env << 'EOF'
OPENROUTER_API_KEY=sk-or-v1-...
MODEL_NAME=anthropic/claude-sonnet-4-20250514
EOF

# Start the server
bun run src/index.ts

# Open in browser
open http://localhost:3000
```

That's it. You should now be able to chat with your agent and have it create/list/complete reminders in Apple Reminders. To try a different model, just change `MODEL_NAME` in `.env` (e.g. `openai/gpt-4o`, `google/gemma-3-12b-it`).

---

## Phase 3 — Add the Tiny Agent

Now you have real usage data and you know the patterns. Time to add the local model.

### 3a. Set Up Ollama on MacBook

```bash
brew install ollama
ollama pull qwen3:1.7b
```

### 3b. Tiny Agent Interface

Our tool schemas are already in OpenAI function-calling format, which Ollama
supports natively — no conversion needed.

```typescript
// src/llm/tiny-agent.ts

import type { ChatCompletionTool } from "openai/resources/chat/completions";

interface OllamaChatResponse {
  message: {
    role: string;
    content: string;
    tool_calls?: Array<{
      function: {
        name: string;
        arguments: Record<string, unknown>;
      };
    }>;
  };
}

export class TinyAgent {
  private baseUrl: string;
  private model: string;

  constructor(model = "qwen3:1.7b", baseUrl = "http://localhost:11434") {
    this.model = model;
    this.baseUrl = baseUrl;
  }

  async resolve(
    userMessage: string,
    tools: ChatCompletionTool[],
  ): Promise<{
    toolName: string | null;
    args: Record<string, unknown>;
  }> {
    const res = await fetch(`${this.baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: this.model,
        messages: [
          {
            role: "system",
            content:
              "You are an admin assistant that manages Apple Reminders. Use the provided tools.",
          },
          { role: "user", content: userMessage },
        ],
        tools,
        stream: false,
      }),
    });

    const data = (await res.json()) as OllamaChatResponse;

    if (data.message.tool_calls?.length) {
      const call = data.message.tool_calls[0];
      return { toolName: call.function.name, args: call.function.arguments };
    }

    return { toolName: null, args: {} };
  }
}
```

### 3c. Benchmark the Base Model

The benchmark passes our OpenAI-format `toolSchemas` directly — they work
with both Ollama and OpenRouter without any conversion.

```typescript
// benchmark/run.ts
import { TinyAgent } from "../src/llm/tiny-agent";
import { toolSchemas } from "../src/tools/schemas";
import testCases from "./test-cases.json";

const agent = new TinyAgent();

let correct = 0;
let total = testCases.length;

for (const tc of testCases) {
  const result = await agent.resolve(tc.input, toolSchemas);

  const toolMatch = result.toolName === tc.expected_tool;
  // Optionally check params too

  if (toolMatch) correct++;

  console.log(
    `${toolMatch ? "✅" : "❌"} "${tc.input}" → ${result.toolName} (expected: ${tc.expected_tool})`,
  );
}

console.log(
  `\nAccuracy: ${correct}/${total} (${((correct / total) * 100).toFixed(1)}%)`,
);
```

```jsonc
// benchmark/test-cases.json
[
  {
    "input": "Remind me to review the proposal",
    "expected_tool": "reminders_create",
  },
  {
    "input": "What reminders do I have in my Work list?",
    "expected_tool": "reminders_get",
  },
  {
    "input": "Mark the grocery run as done",
    "expected_tool": "reminders_complete",
  },
  {
    "input": "Change the invoice reminder to high priority",
    "expected_tool": "reminders_update",
  },
  {
    "input": "What lists do I have?",
    "expected_tool": "reminders_get_lists",
  },
  {
    "input": "How's the weather today?",
    "expected_tool": null,
  },
]
```

```bash
bun run benchmark/run.ts
```

**Write 50-100 test cases**, then decide if fine-tuning is needed based on accuracy.

### 3d. Decide: Is Fine-Tuning Needed?

- **>90%** — Ship with good system prompts, skip fine-tuning.
- **70-85%** — Fine-tuning will help.
- **<70%** — Definitely fine-tune. Also try xLAM-2-1B-fc-r out of the box.

---

## Phase 4 — Generate Synthetic Training Data

Same strategy as before — use your real logs from Phase 2 + Claude to generate 2,000-5,000 training examples.

### Data Categories

| Category                   | %   | Examples                                                  |
| -------------------------- | --- | --------------------------------------------------------- |
| Simple create (just title) | 20% | "Remind me to call Dan"                                   |
| Create with params         | 20% | "Add to Work: review contract, due Friday, high priority" |
| Get / list reminders       | 15% | "What's on my list?", "Show Work reminders"               |
| Complete reminders         | 15% | "Done with the groceries", "Check off invoice"            |
| Update reminders           | 10% | "Move the call to Monday", "Change priority to low"       |
| Out-of-scope → decline     | 10% | "Send an email" → politely decline                        |
| Ambiguous → clarify        | 5%  | "Add it to the list" → ask what                           |
| Error recovery             | 5%  | "Actually make that due Monday not Friday"                |

### Prompt for Claude

```
I have an admin assistant agent with these tools:
[paste schemas]

Generate 50 training examples as JSON.
The user is a WordPress developer/consultant based in Romania
managing client projects (LGM, PBA Solutions, RBS Solutions).
Vary phrasing: casual, formal, terse, verbose, typos, abbreviations.
Focus on [CATEGORY] scenarios for this batch.
```

---

## Phase 5 — Fine-Tune

Same as before: Unsloth + QLoRA on your 1660 Super (or free Colab T4).

```bash
pip install unsloth trl
```

Train on synthetic data → export to GGUF → load in Ollama → swap into orchestrator by changing `TinyAgent` model name.

---

## Phase 6 — Evaluate and Iterate

| Metric                       | Base Qwen 3 1.7B | Fine-tuned | Target |
| ---------------------------- | ---------------- | ---------- | ------ |
| Correct tool selection       | ?%               | ?%         | >95%   |
| Correct parameters           | ?%               | ?%         | >90%   |
| Appropriate clarification    | ?%               | ?%         | >85%   |
| Correct out-of-scope decline | ?%               | ?%         | >95%   |
| Latency (M1, quantized)      | ~Xs              | ~Xs        | <2s    |

---

## The Logging Strategy

Every interaction is logged to `logs/interactions.jsonl`:

```json
{
  "timestamp": "2025-02-21T14:30:00Z",
  "user_input": "remind me to send the invoice to LGM by Friday",
  "tool_calls": [
    {
      "name": "reminders_create",
      "args": {
        "title": "Send invoice to LGM",
        "due_date": "2025-02-28T00:00:00"
      },
      "result": { "status": "created", "title": "Send invoice to LGM" }
    }
  ],
  "final_response": "Done! Created reminder 'Send invoice to LGM' due Friday."
}
```

This log is your flywheel:

- Week 1-2: Use with Claude directly, collect logs
- Week 3: Benchmark base model, generate synthetic data from logs
- Week 4: Fine-tune, deploy Tiny Agent
- Ongoing: Every interaction improves future training data

---

## Future Expansion (v2+)

Once the pipeline is proven, adding new tools is just:

1. New wrapper in `src/tools/` (e.g. `clickup.ts`, `google-calendar.ts`)
2. Add schemas to `schemas.ts`
3. Add to executor's `toolMap`
4. Generate synthetic data for new tools
5. Re-fine-tune, re-benchmark

Candidates:

- **Apple Notes** — also AppleScript, same pattern, easy add
- **ClickUp** — task management for client projects
- **Google Calendar** — scheduling meetings
- **Gmail** — email drafts and quick replies

---

## Quick Start Checklist

- [ ] `bun init`, install `openai` SDK
- [ ] Create `.env` with `OPENROUTER_API_KEY` and `MODEL_NAME`
- [ ] Create `.env.example` (committed, no secrets)
- [ ] Create `.gitignore` (`node_modules/`, `dist/`, `logs/`, `.env`)
- [ ] Create `src/tools/schemas.ts` (OpenAI function-calling format)
- [ ] Build `src/tools/apple-reminders.ts` (AppleScript wrapper)
- [ ] Test each tool manually: `bun run src/tools/apple-reminders.ts`
- [ ] Build orchestrator with tool-chaining loop
- [ ] Build WebSocket server with concurrency protection
- [ ] Build chat UI with reconnection (HTML + CSS + JS)
- [ ] Run `bun run src/index.ts`, open `http://localhost:3000`
- [ ] Test multi-step scenario: "add to Work list" (should chain `get_lists` then `create`)
- [ ] Use it daily for 1-2 weeks, log everything
- [ ] Install Ollama, pull Qwen 3 1.7B
- [ ] Write 50-100 test cases, run benchmark
- [ ] Generate synthetic training data
- [ ] Fine-tune with Unsloth on 1660 Super (or Colab)
- [ ] Export GGUF, deploy to Ollama
- [ ] Re-benchmark, iterate
- [ ] Swap Tiny Agent into orchestrator
- [ ] v1 complete — expand to more tools
