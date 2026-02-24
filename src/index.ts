import { handleMessage } from "./orchestrator";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { join } from "path";

const UI_DIR = join(import.meta.dir, "..", "ui");

interface WsData {
  sessionId: string;
}

// Per-connection conversation history
const sessions = new Map<string, ChatCompletionMessageParam[]>();

// Track sessions currently processing a request
const processing = new Set<string>();

const server = Bun.serve<WsData>({
  port: 3000,

  async fetch(req, server) {
    const url = new URL(req.url);

    // Upgrade WebSocket connections
    if (url.pathname === "/ws") {
      const sessionId = crypto.randomUUID();
      const upgraded = server.upgrade(req, { data: { sessionId } });
      if (!upgraded) {
        return new Response("WebSocket upgrade failed", { status: 400 });
      }
      return undefined;
    }

    // Serve static UI files
    const filePath =
      url.pathname === "/"
        ? join(UI_DIR, "index.html")
        : join(UI_DIR, url.pathname);

    const file = Bun.file(filePath);
    if (await file.exists()) {
      return new Response(file);
    }

    return new Response("Not Found", { status: 404 });
  },

  websocket: {
    open(ws) {
      const { sessionId } = ws.data;
      sessions.set(sessionId, []);
      console.log(`[${sessionId.slice(0, 8)}] Connected`);
    },

    async message(ws, message) {
      const { sessionId } = ws.data;
      const userInput = String(message);

      if (processing.has(sessionId)) {
        ws.send(
          JSON.stringify({
            type: "error",
            text: "Still processing your previous message — please wait.",
          }),
        );
        return;
      }

      const history = sessions.get(sessionId) ?? [];
      console.log(`[${sessionId.slice(0, 8)}] User: ${userInput}`);

      processing.add(sessionId);
      try {
        const result = await handleMessage(userInput, history);
        ws.send(JSON.stringify({ type: "response", text: result.text, stats: result.stats }));
      } catch (err) {
        console.error("Error:", err);
        ws.send(
          JSON.stringify({
            type: "error",
            text: `Something went wrong: ${String(err)}`,
          }),
        );
      } finally {
        processing.delete(sessionId);
      }
    },

    close(ws) {
      const { sessionId } = ws.data;
      sessions.delete(sessionId);
      processing.delete(sessionId);
      console.log(`[${sessionId.slice(0, 8)}] Disconnected`);
    },
  },
});

console.log(`Admin Agent running at http://localhost:${server.port}`);
