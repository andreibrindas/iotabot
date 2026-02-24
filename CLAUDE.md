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
