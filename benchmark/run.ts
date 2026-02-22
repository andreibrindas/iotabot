import { TinyAgent } from "../src/llm/tiny-agent";
import { toolSchemas } from "../src/tools/schemas";
import testCases from "./test-cases.json";

const agent = new TinyAgent();

let correct = 0;
const total = testCases.length;

for (const tc of testCases) {
  const result = await agent.resolve(tc.input, toolSchemas);

  const toolMatch = result.toolName === tc.expected_tool;

  if (toolMatch) correct++;

  console.log(
    `${toolMatch ? "\u2705" : "\u274C"} "${tc.input}" \u2192 ${result.toolName} (expected: ${tc.expected_tool})`,
  );
}

console.log(
  `\nAccuracy: ${correct}/${total} (${((correct / total) * 100).toFixed(1)}%)`,
);
