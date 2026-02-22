import OpenAI from "openai";
import { toolSchemas } from "../tools/schemas";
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

  return `You are a personal admin assistant that manages Apple Reminders.
When the user asks you to do something actionable, use the provided tools.
Be concise.

CRITICAL — DATE CONTEXT:
- TODAY is ${humanDate} (${isoDate}).
- The year is ${now.getFullYear()}. NOT 2024. NOT 2025. It is ${now.getFullYear()}.
- The user's timezone is ${tz}.
- When the user says relative dates like "next Tuesday", "tomorrow", "next week", you MUST calculate from TODAY's date above.
- All due_date values MUST be in ${now.getFullYear()} or later. Never use past dates.

You can only manage reminders — if asked about anything else, say so politely.`;
}

export class BigBrain {
  private client: OpenAI;
  private model: string;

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
      tools: toolSchemas,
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
