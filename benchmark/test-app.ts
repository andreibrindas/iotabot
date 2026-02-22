// Tests the running app via WebSocket on port 3000

function send(ws: WebSocket, msg: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Timeout after 30s")), 30_000);

    ws.addEventListener("message", function handler(event) {
      clearTimeout(timeout);
      ws.removeEventListener("message", handler);
      const data = JSON.parse(String(event.data));
      if (data.type === "error") {
        resolve(`[ERROR] ${data.text}`);
      } else {
        resolve(data.text);
      }
    });

    ws.send(msg);
  });
}

async function run() {
  const ws = new WebSocket("ws://localhost:3000/ws");

  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve());
    ws.addEventListener("error", (e) => reject(e));
  });

  console.log("Connected to app\n");

  const tests = [
    "What lists do I have?",
    "Create a list called ClaudeTest",
    "Add a reminder called 'Test cleanup' to ClaudeTest",
    "What reminders do I have in ClaudeTest?",
    "Move 'Test cleanup' to Reminders",
    "What reminders do I have in ClaudeTest?",
    "Delete the 'Test cleanup' reminder",
    "Delete the ClaudeTest list",
    "What lists do I have?",
  ];

  for (const msg of tests) {
    console.log(`\x1b[36m> ${msg}\x1b[0m`);
    try {
      const response = await send(ws, msg);
      console.log(response);
    } catch (err) {
      console.log(`\x1b[31m${err}\x1b[0m`);
    }
    console.log();
  }

  ws.close();
  process.exit(0);
}

run();
