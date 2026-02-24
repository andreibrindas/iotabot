import { BigBrain } from "./llm/big-brain";
import { TinyAgent } from "./llm/tiny-agent";
import { executeTool } from "./tools/executor";
import { getDomainSchemas } from "./tools/domains";
import type { DomainName } from "./tools/domains";
import { logInteraction } from "./logger";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";

// Side-effect imports: register domains
import "./tools/schemas";
import "./tools/apple-calendar-schemas";

const MAX_ITERATIONS = 10;
const brain = new BigBrain();
const tinyAgent = new TinyAgent();

export async function handleMessage(
  userInput: string,
  conversationHistory: ChatCompletionMessageParam[],
): Promise<string> {
  conversationHistory.push({ role: "user", content: userInput });

  const allToolResults: Array<{ name: string; args: any; result: any; delegation?: string; domain?: string }> = [];
  let iterations = 0;

  while (iterations < MAX_ITERATIONS) {
    iterations++;

    const response = await brain.chat(conversationHistory);
    const message = response.choices[0]!.message;

    conversationHistory.push(message);

    const toolCalls = BigBrain.getToolCalls(message);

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

    for (const toolCall of toolCalls) {
      let args: Record<string, unknown>;
      try {
        args = JSON.parse(toolCall.function.arguments);
      } catch {
        conversationHistory.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: JSON.stringify({ error: "Malformed tool arguments" }),
        });
        continue;
      }

      let toolResult: unknown;

      if (toolCall.function.name === "delegate_task") {
        const domain = (args.domain as DomainName) ?? "reminders";
        const instruction = args.instruction as string;
        console.log(`[Orchestrator] delegate_task (${domain}):`, instruction);

        try {
          const domainSchemas = getDomainSchemas(domain);
          const resolved = await tinyAgent.resolve(instruction, domainSchemas, domain);
          console.log("[Orchestrator] TinyAgent resolved:", resolved.toolName, resolved.args);

          if (resolved.toolName === null) {
            toolResult = { error: "Could not determine action from instruction" };
            allToolResults.push({
              name: "delegate_task_failed",
              args: { instruction },
              result: toolResult,
              delegation: instruction,
              domain,
            });
          } else {
            toolResult = await executeTool(resolved.toolName, resolved.args);

            allToolResults.push({
              name: resolved.toolName,
              args: resolved.args,
              result: toolResult,
              delegation: instruction,
              domain,
            });
          }
        } catch (err) {
          console.error("[Orchestrator] TinyAgent error:", err);
          toolResult = { error: "Task execution agent is unavailable" };
          allToolResults.push({
            name: "delegate_task_error",
            args: { instruction },
            result: toolResult,
            delegation: instruction,
            domain,
          });
        }
      } else {
        toolResult = { error: `Unknown tool: ${toolCall.function.name}` };
      }

      conversationHistory.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(toolResult),
      });
    }
  }

  return "I'm having trouble completing this request — too many steps. Please try a simpler request.";
}
