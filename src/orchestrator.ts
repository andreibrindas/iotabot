import { BigBrain } from "./llm/big-brain";
import { TinyAgent } from "./llm/tiny-agent";
import type { ModelStats } from "./llm/tiny-agent";
import { executeTool } from "./tools/executor";
import { getDomainSchemas } from "./tools/domains";
import type { DomainName } from "./tools/domains";
import { isConfirmable, getConfirmableConfig } from "./tools/confirmable";
import { logInteraction } from "./logger";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";

// Side-effect imports: register domains
import "./tools/schemas";
import "./tools/apple-calendar-schemas";
import "./tools/obsidian-schemas";

const MAX_ITERATIONS = 10;
const brain = new BigBrain();
const tinyAgent = new TinyAgent();

export interface ConfirmationPayload {
  actionId: string;
  tool: string;
  title: string;
  noteId?: string;
  message: string;
}

export interface MessageResult {
  text: string;
  stats: {
    bigBrain: ModelStats[];
    tinyAgent: ModelStats[];
    totalDurationMs: number;
  };
  confirmation?: ConfirmationPayload;
  _pendingActionData?: {
    resolvedMeta: Record<string, unknown>;
    toolName: string;
  };
}

export async function handleMessage(
  userInput: string,
  conversationHistory: ChatCompletionMessageParam[],
): Promise<MessageResult> {
  conversationHistory.push({ role: "user", content: userInput });

  const allToolResults: Array<{ name: string; args: any; result: any; delegation?: string; domain?: string }> = [];
  const bigBrainStats: ModelStats[] = [];
  const tinyAgentStats: ModelStats[] = [];
  const totalStart = performance.now();
  let iterations = 0;
  let pendingConfirmation: { confirmation: ConfirmationPayload; _pendingActionData: MessageResult["_pendingActionData"] } | undefined;

  while (iterations < MAX_ITERATIONS) {
    iterations++;

    const bbStart = performance.now();
    const response = await brain.chat(conversationHistory);
    const bbDuration = performance.now() - bbStart;
    const message = response.choices[0]!.message;

    // Capture BigBrain stats
    const usage = response.usage;
    if (usage) {
      bigBrainStats.push({
        model: brain.modelName,
        promptTokens: usage.prompt_tokens,
        completionTokens: usage.completion_tokens,
        totalTokens: usage.total_tokens,
        durationMs: Math.round(bbDuration),
        tokensPerSec: bbDuration > 0
          ? Math.round((usage.completion_tokens / (bbDuration / 1000)) * 100) / 100
          : 0,
      });
    }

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

      return {
        text: finalText,
        stats: {
          bigBrain: bigBrainStats,
          tinyAgent: tinyAgentStats,
          totalDurationMs: Math.round(performance.now() - totalStart),
        },
        ...pendingConfirmation,
      };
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

          if (resolved.stats) {
            tinyAgentStats.push(resolved.stats);
          }

          if (resolved.toolName === null) {
            toolResult = { error: "Could not determine action from instruction" };
            allToolResults.push({
              name: "delegate_task_failed",
              args: { instruction },
              result: toolResult,
              delegation: instruction,
              domain,
            });
          } else if (isConfirmable(resolved.toolName)) {
            const config = getConfirmableConfig(resolved.toolName)!;
            const { confirmMessage, resolvedMeta } = await config.resolve(resolved.args);
            const actionId = crypto.randomUUID();

            toolResult = {
              status: "pending_confirmation",
              message: confirmMessage,
              actionId,
            };

            pendingConfirmation = {
              confirmation: {
                actionId,
                tool: resolved.toolName,
                title: (resolvedMeta.title as string) ?? "",
                noteId: (resolvedMeta.noteId as string) ?? undefined,
                message: confirmMessage,
              },
              _pendingActionData: {
                resolvedMeta,
                toolName: resolved.toolName,
              },
            };

            allToolResults.push({
              name: resolved.toolName,
              args: resolved.args,
              result: toolResult,
              delegation: instruction,
              domain,
            });
          } else {
            toolResult = await executeTool(resolved.toolName, resolved.args);
            console.log("[Orchestrator] Tool result:", JSON.stringify(toolResult).slice(0, 500));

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

  return {
    text: "I'm having trouble completing this request — too many steps. Please try a simpler request.",
    stats: {
      bigBrain: bigBrainStats,
      tinyAgent: tinyAgentStats,
      totalDurationMs: Math.round(performance.now() - totalStart),
    },
  };
}
