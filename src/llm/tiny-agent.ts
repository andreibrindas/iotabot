import OpenAI from "openai";
import type { ChatCompletionTool } from "openai/resources/chat/completions";

export class TinyAgent {
  private client: OpenAI;
  private model: string;

  constructor(
    model = "qwen/qwen3-1.7b",
    baseURL = "http://localhost:1234/v1",
  ) {
    this.model = model;
    this.client = new OpenAI({ baseURL, apiKey: "lm-studio" });
  }

  async resolve(
    userMessage: string,
    tools: ChatCompletionTool[],
  ): Promise<{
    toolName: string | null;
    args: Record<string, unknown>;
  }> {
    const res = await this.client.chat.completions.create({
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
    });

    const toolCalls = res.choices[0]?.message?.tool_calls;
    if (toolCalls?.length) {
      const call = toolCalls[0]!;
      if (call.type === "function") {
        return {
          toolName: call.function.name,
          args: JSON.parse(call.function.arguments),
        };
      }
    }

    return { toolName: null, args: {} };
  }
}
