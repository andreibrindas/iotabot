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
  conversationHistory.push({ role: "user", content: userInput });

  const allToolResults: Array<{ name: string; args: any; result: any }> = [];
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
      const args = JSON.parse(toolCall.function.arguments);
      const result = await executeTool(toolCall.function.name, args);

      allToolResults.push({
        name: toolCall.function.name,
        args,
        result,
      });

      conversationHistory.push({
        role: "tool",
        tool_call_id: toolCall.id,
        content: JSON.stringify(result),
      });
    }
  }

  return "I'm having trouble completing this request — too many steps. Please try a simpler request.";
}
