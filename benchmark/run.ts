import { TinyAgent } from "../src/llm/tiny-agent";
import { getDomainSchemas } from "../src/tools/domains";
import type { DomainName } from "../src/tools/domains";

// Side-effect imports: register domains
import "../src/tools/schemas";
import "../src/tools/apple-calendar-schemas";

import testCases from "./test-cases.json";

const agent = new TinyAgent();

let correct = 0;
const total = testCases.length;

for (const tc of testCases) {
  const domain = (tc as any).domain ?? "reminders";
  const schemas = getDomainSchemas(domain as DomainName);
  const result = await agent.resolve(tc.input, schemas, domain as DomainName);

  const toolMatch = result.toolName === tc.expected_tool;

  if (toolMatch) correct++;

  console.log(
    `${toolMatch ? "\u2705" : "\u274C"} [${domain}] "${tc.input}" \u2192 ${result.toolName} (expected: ${tc.expected_tool})`,
  );
}

console.log(
  `\nAccuracy: ${correct}/${total} (${((correct / total) * 100).toFixed(1)}%)`,
);
