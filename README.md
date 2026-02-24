# IotaBot

_Iota (ι) — the smallest letter in the Greek alphabet. "Not one iota" means not even the tiniest amount. IotaBot is built around that idea: the smallest model that can still get the job done._

A safer spin on [OpenClaw](https://github.com/openclaw/openclaw). Instead of giving a large model unrestricted access to your system, IotaBot explores a different question: **how much can you get out of a 1.7B parameter model if you give it exactly the right tools at exactly the right time?**

This is an experiment in small-model orchestration, not production software.

## The idea

OpenClaw is powerful but comes with real concerns — prompt injection, broad system access, and the general anxiety of letting an autonomous agent loose on your machine. IotaBot takes the opposite approach: **constrain everything**.

- A reasoning model picks the domain. It never sees individual tools.
- A tiny local model (Qwen 3 1.7B) picks the tool. It only sees 5–9 tools for that domain.
- Tools are hardcoded AppleScript/Swift calls. No shell access, no arbitrary code execution.

The result is a personal assistant that can manage your reminders and calendar, running entirely on your machine, with a small enough attack surface that you can actually read every tool it has access to.

## Architecture

```
User message
  │
  ▼
┌─────────────────────────────────────────┐
│  BigBrain (12B–27B, local)              │
│  Understands intent, resolves dates,    │
│  picks the right domain                 │
│  Target: Gemma 3 12B / 27B              │
└────────────────┬────────────────────────┘
                 │ delegate_task({ domain, instruction })
                 ▼
┌─────────────────────────────────────────┐
│  TinyAgent (1.7B, local)                │
│  Sees only the tools for that domain,   │
│  picks the right one, fills arguments   │
│  Current: Qwen 3 1.7B                   │
└────────────────┬────────────────────────┘
                 │ tool call
                 ▼
┌─────────────────────────────────────────┐
│  Tool Execution                         │
│  AppleScript / Swift EventKit           │
│  Hardcoded, no arbitrary execution      │
└─────────────────────────────────────────┘
```

**BigBrain** handles reasoning — date resolution ("next Tuesday"), disambiguation, multi-step planning. It only knows that domains like "reminders" and "calendar" exist. It never sees individual tool schemas.

**TinyAgent** handles execution. When BigBrain delegates to the "calendar" domain, TinyAgent receives only the 6 calendar tools with their schemas. This progressive disclosure keeps tool selection accurate even at 1.7B parameters.

## Domains

| Domain    | Tools | What it does                                                      |
| --------- | ----- | ----------------------------------------------------------------- |
| Reminders | 9     | Create, complete, update, delete, move reminders and manage lists |
| Calendar  | 6     | Create, update, delete, search events across Apple Calendar       |

More domains can be added by registering tool schemas in `src/tools/domains.ts`.

## Setup

### Prerequisites

- macOS (uses AppleScript and EventKit)
- [Bun](https://bun.sh) runtime
- [LM Studio](https://lmstudio.ai) with both models loaded

### Models

Both models run locally via LM Studio. No cloud APIs required in the end state.

| Role      | Model              | Size   | Purpose                                    |
| --------- | ------------------ | ------ | ------------------------------------------ |
| BigBrain  | Gemma 3 12B or 27B | 12–27B | Reasoning, date resolution, domain routing |
| TinyAgent | Qwen 3 1.7B        | 1.7B   | Tool selection and argument filling        |

> **Note:** During development, BigBrain uses Claude via [OpenRouter](https://openrouter.ai) as a stand-in while testing on machines that can't run both models simultaneously. The architecture is designed so that swapping to a local model only requires changing the base URL and model name in `.env`.

### Hardware requirements

IotaBot needs to run two models simultaneously. On Apple Silicon Macs, unified memory means your full RAM is available for both models — no separate GPU VRAM needed.

All sizes below assume Q4 quantization (the sweet spot for local inference).

| Unified Memory | BigBrain model | TinyAgent model | Experience | Example Mac |
|----------|----------------|-----------------|------------|-------------|
| **16 GB** | Gemma 3 4B | Qwen 3 1.7B | Functional but limited reasoning. Good for testing the architecture. | MacBook Air M1/M2/M3 |
| **24 GB** | Gemma 3 12B | Qwen 3 1.7B | Solid reasoning with comfortable headroom. The practical sweet spot. | MacBook Pro M3/M4 Pro |
| **32 GB** | Gemma 3 27B | Qwen 3 1.7B | Full capability. 27B handles complex reasoning and date resolution well. | MacBook Pro M3/M4 Pro (36 GB) |
| **48 GB+** | Gemma 3 27B (Q6/Q8) | Qwen 3 1.7B | Higher quantization = better quality. Larger context windows. | MacBook Pro M3/M4 Max |

**Why these numbers:** Model weights at Q4 are roughly Gemma 3 4B 2.5 GB, 12B 7 GB, 27B 14 GB, and Qwen 3 1.7B 1.2 GB. The rest goes to KV cache (grows with conversation length), macOS overhead (about 5 GB), and other apps. Always leave 2–3 GB of headroom.

**TinyAgent is tiny.** At 1.2 GB quantized, it barely dents your memory budget. The BigBrain model is what determines your hardware tier.

### Install

```bash
bun install
```

### Configure

Copy `.env.example` to `.env`:

```
# BigBrain — local (end state)
MODEL_NAME=gemma-3-27b
BIG_BRAIN_BASE_URL=http://localhost:1234/v1

# BigBrain — cloud fallback (for development)
# OPENROUTER_API_KEY=your-key-here
# BIG_BRAIN_BASE_URL=https://openrouter.ai/api/v1
# MODEL_NAME=openai/gpt-oss-20b

# TinyAgent — always local
TINY_AGENT_MODEL=qwen/qwen3-1.7b
TINY_AGENT_BASE_URL=http://localhost:1234/v1
```

### Run

Start LM Studio with both models loaded, then:

```bash
bun dev
```

Open `http://localhost:3000` in your browser.

## Why "safer"

OpenClaw gives a powerful model broad access to your system — messaging platforms, shell commands, file systems, web automation. That's useful, but it means a single prompt injection could have real consequences.

IotaBot constrains the agent at every layer:

1. **No shell access.** Tools are hardcoded AppleScript and Swift calls for specific operations. The agent cannot run arbitrary commands.
2. **Progressive disclosure.** The small model never sees tools outside its assigned domain. It can't accidentally (or maliciously) call a reminders tool when handling a calendar request.
3. **Tiny model, small attack surface.** A 1.7B model is less susceptible to sophisticated prompt injection than larger models — it's too small to follow complex adversarial instructions while also doing its job.
4. **Local execution.** Both models run on your machine via LM Studio. Your data never leaves your network.
5. **Auditable tools.** There are 15 tools total. You can read every one of them in `src/tools/`.

## The experiment

The core question: **can a 1.7B model reliably pick the right tool from a small set, given a well-formed instruction?**

Early results suggest yes — if you:

- Keep the tool set to 5–9 per domain
- Give the small model a precise instruction (not raw user input)
- Use domain-specific system prompts
- Let a larger model handle all the reasoning, date resolution, and disambiguation upstream

This is a proof of concept for a pattern: use model size where it matters (reasoning) and use constraints where they work (execution).

## Project structure

```
src/
├── index.ts                     # Bun server + WebSocket
├── orchestrator.ts              # Message routing & conversation loop
├── logger.ts                    # Interaction logging (JSONL)
├── llm/
│   ├── big-brain.ts             # Reasoning model (OpenRouter)
│   └── tiny-agent.ts            # Tool-calling model (LM Studio)
└── tools/
    ├── domains.ts               # Domain registry
    ├── schemas.ts               # Reminders tool schemas
    ├── apple-calendar-schemas.ts # Calendar tool schemas
    ├── apple-reminders.ts       # Reminders implementation (AppleScript)
    ├── apple-calendar.ts        # Calendar implementation (AppleScript + Swift)
    ├── executor.ts              # Tool dispatcher
    ├── applescript-utils.ts     # AppleScript helpers
    └── calendar-bridge.swift    # Swift EventKit bridge
ui/
├── index.html                   # Chat interface
├── chat.js                      # WebSocket client + markdown rendering
└── style.css                    # Dark theme
```

## End-state vision

Both models running locally — Gemma 3 27B (or 12B on smaller machines) for reasoning, Qwen 3 1.7B for tool execution. No cloud dependency, no API keys, no data leaving your machine. A personal assistant that actually stays personal.

The cloud fallback via OpenRouter exists only for development on hardware that can't run both models yet. The architecture is provider-agnostic — any OpenAI-compatible local inference server (LM Studio, Ollama, llama.cpp) works.

## License

MIT
