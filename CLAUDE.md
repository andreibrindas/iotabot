---
description: Use Bun instead of Node.js, npm, pnpm, or vite.
globs: "*.ts, *.tsx, *.html, *.css, *.js, *.jsx, package.json"
alwaysApply: false
---

## Project: Local Admin Agent

A fully local AI personal assistant for macOS. Two-tier LLM architecture:

- **BigBrain** — Currently cloud (OpenRouter), end-state: local ~27B model. Handles reasoning, date resolution, natural language understanding, and domain routing.
- **TinyAgent** — Local Qwen 3 1.7B (via LM Studio). Handles deterministic tool selection and execution within a single domain.

### End-State Vision

Fully local, no cloud dependency. Both models run locally and do tool calling at different abstraction levels.

### Progressive Disclosure / Domain Routing

Tools are organized into a **taxonomy of domains**. BigBrain never sees individual tools — it only knows which domains exist and picks the right one. TinyAgent only receives the tool schemas for the selected domain (5-9 tools), keeping tool selection accurate for a 1.7B model.

**Flow:**
```
User input → BigBrain (picks domain + formulates precise instruction)
  → delegate_task({ domain: "productivity.calendar", instruction: "..." })
  → TinyAgent (receives only calendar tools, picks the right one)
  → Tool execution (AppleScript / shell) → Result → BigBrain → User
```

**Domain taxonomy (current + planned):**

| Domain | Status | Tools |
|---|---|---|
| `productivity.reminders` | Implemented | create, get, complete, update, delete, move, lists |
| `productivity.calendar` | Planned | create_event, get_events, delete_event, update_event |
| `productivity.notes` | Planned | create, search, append, delete |
| `system.apps` | Planned | open app/url/file |
| `system.files` | Planned | search (mdfind), info |
| `system.clipboard` | Planned | read, write |
| `system.status` | Planned | battery, disk, wifi, focus_mode |
| `system.notify` | Planned | send notification, set timer |
| `contacts` | Planned | search, get details |

### Key Constraints

- TinyAgent should handle **5-9 tools per domain** max (1.7B model limitation).
- BigBrain picks from **~8-10 domains** (feasible even for a 27B local model).
- Each tool should be simple: one action, flat parameters, no nested objects.
- Add one domain at a time: implement → generate training data → fine-tune → benchmark → next domain.
