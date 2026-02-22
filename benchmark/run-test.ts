// Helper to send a single WS message and return the response
export async function sendWsMessage(prompt: string): Promise<{ type: string; text: string }> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket("ws://localhost:3000/ws");
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error("Timeout after 120s"));
    }, 120000);

    ws.onopen = () => ws.send(prompt);
    ws.onmessage = (e) => {
      clearTimeout(timeout);
      try {
        const data = JSON.parse(String(e.data));
        resolve(data);
      } catch {
        resolve({ type: "response", text: String(e.data) });
      }
      ws.close();
    };
    ws.onerror = (e) => {
      clearTimeout(timeout);
      reject(new Error(`WS error: ${e}`));
    };
  });
}
