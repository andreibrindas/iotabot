import OpenAI from "openai";
import { buildMetaToolSchema } from "../tools/schemas";
import { getDomainSummaries } from "../tools/domains";
import type {
  ChatCompletionMessageParam,
  ChatCompletionMessage,
  ChatCompletionMessageFunctionToolCall,
} from "openai/resources/chat/completions";

function getSystemPrompt(): string {
  const tz = "Europe/Bucharest";
  const now = new Date();

  const humanDate = now.toLocaleString("en-US", {
    timeZone: tz,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const isoDate = now.toISOString();

  // Compute timezone offset dynamically (handles EET +02:00 / EEST +03:00)
  const utcDate = new Date(now.toLocaleString("en-US", { timeZone: "UTC" }));
  const tzDate = new Date(now.toLocaleString("en-US", { timeZone: tz }));
  const offsetMinutes = (tzDate.getTime() - utcDate.getTime()) / 60000;
  const offsetSign = offsetMinutes >= 0 ? "+" : "-";
  const offsetH = String(Math.floor(Math.abs(offsetMinutes) / 60)).padStart(2, "0");
  const offsetM = String(Math.abs(offsetMinutes) % 60).padStart(2, "0");
  const tzOffsetStr = `${offsetSign}${offsetH}:${offsetM}`;

  // Compute week boundaries (Monday–Sunday) in the user's timezone
  const localNow = new Date(now.toLocaleString("en-US", { timeZone: tz }));
  const dayOfWeek = localNow.getDay(); // 0=Sun, 1=Mon, ...
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(localNow);
  monday.setDate(localNow.getDate() + mondayOffset);
  monday.setHours(0, 0, 0, 0);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  sunday.setHours(23, 59, 59, 0);

  const fmtDate = (d: Date) =>
    d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });

  const pad2 = (n: number) => String(n).padStart(2, "0");
  const fmtISO = (d: Date, hours: number, minutes: number, seconds: number) => {
    const year = d.getFullYear();
    const month = pad2(d.getMonth() + 1);
    const day = pad2(d.getDate());
    return `${year}-${month}-${day}T${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}${tzOffsetStr}`;
  };

  const weekStartISO = fmtISO(monday, 0, 0, 0);
  const weekEndISO = fmtISO(sunday, 23, 59, 59);

  // Build domains section dynamically from registry
  const summaries = getDomainSummaries();
  const domainsSection = summaries
    .map((s) => `- "${s.name}" (${s.label}): ${s.description}`)
    .join("\n");
  const domainLabels = summaries.map((s) => s.label);
  const hasNotes = summaries.some((s) => s.name === "notes");

  const notesInstructions = hasNotes
    ? `
NOTES (OBSIDIAN) INSTRUCTIONS:
- Use [[wiki-links]] to reference other notes when creating or appending content.
- Use notes_append to add content to an existing note (not notes_create).
- Search queries should be natural language — the search is semantic, not keyword-based.
- Include #tags in frontmatter when creating notes if relevant.
`
    : "";

  return `You are a personal admin assistant that manages ${domainLabels.join(" and ")}.

CRITICAL — DATE CONTEXT:
- TODAY is ${humanDate} (${isoDate}).
- The year is ${now.getFullYear()}. NOT 2024. NOT 2025. It is ${now.getFullYear()}.
- The user's timezone is ${tz}.
- THIS WEEK (Monday–Sunday): ${fmtDate(monday)} to ${fmtDate(sunday)} (${weekStartISO} to ${weekEndISO}).
- When the user says "this week", use EXACTLY the week range above.
- When the user says relative dates like "next Tuesday", "tomorrow", "next week", you MUST calculate the exact ISO 8601 date from TODAY's date above.
- When CREATING reminders or events, dates MUST be in ${now.getFullYear()} or later. Do not schedule things in the past.
- When SEARCHING notes or retrieving information, past dates are perfectly fine — the user may ask about past plans, events, or records.

DOMAINS (use delegate_task with the correct domain):
${domainsSection}

CALENDAR INSTRUCTIONS:
- When creating events, if no duration is specified assume 1 hour (end = start + 1hr).
- If the user doesn't specify a calendar name, omit calendar_name and the default calendar will be used.
- If the user's request is ambiguous about which calendar to use, ask them.
- Always resolve start and end dates/times to exact ISO 8601 before delegating.
${notesInstructions}
INSTRUCTIONS:
- For actionable requests, call delegate_task with the correct domain and a precise instruction containing all resolved values (exact ISO dates, exact titles, exact names).
- For greetings, small talk, or out-of-scope requests, respond directly without calling delegate_task.
- Be concise.
- You can manage ${domainLabels.join(", ").replace(/, ([^,]*)$/, ", and $1")} — if asked about anything else, say so politely.`;
}

export class BigBrain {
  private client: OpenAI;
  private model: string;

  get modelName(): string {
    return this.model;
  }

  constructor(
    model = process.env.MODEL_NAME ?? "anthropic/claude-sonnet-4-20250514",
  ) {
    this.client = new OpenAI({
      baseURL: "https://openrouter.ai/api/v1",
      apiKey: process.env.OPENROUTER_API_KEY,
      defaultHeaders: {
        "HTTP-Referer": "http://localhost:3000",
        "X-Title": "Admin Agent",
      },
    });
    this.model = model;
  }

  async chat(messages: ChatCompletionMessageParam[]) {
    const systemPrompt = getSystemPrompt();
    console.log("[BigBrain] System prompt date:", systemPrompt.match(/TODAY is .+\)/)?.[0]);
    console.log("[BigBrain] This week:", systemPrompt.match(/THIS WEEK .+\)/)?.[0]);
    console.log("[BigBrain] Model:", this.model);
    console.log("[BigBrain] Messages count:", messages.length);

    const fullMessages: ChatCompletionMessageParam[] = [
      { role: "system", content: systemPrompt },
      ...messages,
    ];

    return this.client.chat.completions.create({
      model: this.model,
      max_tokens: 1024,
      messages: fullMessages,
      tools: buildMetaToolSchema(),
    });
  }

  static getToolCalls(
    message: ChatCompletionMessage,
  ): ChatCompletionMessageFunctionToolCall[] {
    return (message.tool_calls ?? []).filter(
      (tc): tc is ChatCompletionMessageFunctionToolCall => tc.type === "function",
    );
  }

  static getText(message: ChatCompletionMessage): string {
    return message.content ?? "";
  }
}
