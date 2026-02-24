import OpenAI from "openai";
import type { ChatCompletionTool } from "openai/resources/chat/completions";
import type { DomainName } from "../tools/domains";

const domainSystemPrompts: Record<DomainName, string> = {
  reminders:
    "You are a tool-calling agent for Apple Reminders. You receive a single instruction and must call exactly one tool to fulfill it. Do not respond with text — always call a tool.",
  calendar:
    "You are a tool-calling agent for Apple Calendar. You receive a single instruction and must call exactly one tool to fulfill it. Do not respond with text — always call a tool.",
  notes:
    "You are a tool-calling agent for Obsidian Notes. You receive a single instruction and must call exactly one tool to fulfill it. Do not respond with text — always call a tool. When creating or appending, include the full content from the instruction. Preserve [[wiki-links]] and #tags exactly as given.",
};

export interface ModelStats {
  model: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationMs: number;
  tokensPerSec: number;
}

export class TinyAgent {
  private client: OpenAI;
  private model: string;
  private baseURL: string;

  constructor(
    model = process.env.TINY_AGENT_MODEL ?? "qwen/qwen3-1.7b",
    baseURL = process.env.TINY_AGENT_BASE_URL ?? "http://localhost:1234/v1",
  ) {
    this.model = model;
    this.baseURL = baseURL;
    this.client = new OpenAI({ baseURL, apiKey: "lm-studio", timeout: 30_000 });
  }

  async resolve(
    userMessage: string,
    tools: ChatCompletionTool[],
    domain: DomainName = "reminders",
  ): Promise<{
    toolName: string | null;
    args: Record<string, unknown>;
    stats: ModelStats | null;
  }> {
    const systemPrompt = domainSystemPrompts[domain];

    const start = performance.now();
    const res = await this.client.chat.completions.create({
      model: this.model,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userMessage },
      ],
      tools,
    });
    const durationMs = performance.now() - start;

    const usage = res.usage;
    const stats: ModelStats | null = usage
      ? {
          model: this.model,
          promptTokens: usage.prompt_tokens,
          completionTokens: usage.completion_tokens,
          totalTokens: usage.total_tokens,
          durationMs: Math.round(durationMs),
          tokensPerSec: durationMs > 0
            ? Math.round((usage.completion_tokens / (durationMs / 1000)) * 100) / 100
            : 0,
        }
      : null;

    const toolCalls = res.choices[0]?.message?.tool_calls;
    if (toolCalls?.length) {
      const call = toolCalls[0]!;
      if (call.type === "function") {
        try {
          return {
            toolName: call.function.name,
            args: JSON.parse(call.function.arguments),
            stats,
          };
        } catch {
          console.error("[TinyAgent] Failed to parse tool arguments:", call.function.arguments);
          return { toolName: null, args: {}, stats };
        }
      }
    }

    return { toolName: null, args: {}, stats };
  }

  async isAvailable(): Promise<boolean> {
    try {
      const response = await fetch(`${this.baseURL}/models`, {
        signal: AbortSignal.timeout(2000),
      });
      return response.ok;
    } catch {
      return false;
    }
  }
}
