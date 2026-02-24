import { appendFile, mkdir } from "fs/promises";
import { join } from "path";

const LOG_DIR = join(import.meta.dir, "..", "logs");
const LOG_FILE = join(LOG_DIR, "interactions.jsonl");

export async function logInteraction(entry: {
  timestamp: string;
  user_input: string;
  tool_calls: Array<{ name: string; args: any; result: any; delegation?: string }>;
  final_response: string;
}) {
  await mkdir(LOG_DIR, { recursive: true });
  await appendFile(LOG_FILE, JSON.stringify(entry) + "\n");
}
