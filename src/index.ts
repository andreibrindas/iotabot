import { handleMessage } from "./orchestrator";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { join } from "path";
import {
  addPendingAction,
  claimPendingAction,
  removePendingAction,
  removeSessionActions,
} from "./pending-actions";
import { getConfirmableConfig } from "./tools/confirmable";

// Conditional RAG init (non-blocking)
if (process.env.OBSIDIAN_VAULT_PATH) {
  import("./rag/index").then(({ initRAG }) => {
    initRAG(process.env.OBSIDIAN_VAULT_PATH!).catch(console.error);
  });
}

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
      const raw = String(message);

      // Try parsing as JSON for action messages; fall back to plain text
      let parsed: { type?: string; actionId?: string } | null = null;
      try {
        const obj = JSON.parse(raw);
        if (obj && typeof obj.type === "string") parsed = obj;
      } catch {
        // plain text message — handled below
      }

      // --- Handle confirm / cancel actions ---
      if (parsed?.type === "confirm_action" || parsed?.type === "cancel_action") {
        const { actionId } = parsed;
        if (!actionId) {
          ws.send(JSON.stringify({ type: "action_result", status: "error", message: "Missing actionId" }));
          return;
        }

        // Atomically claim the action (prevents double-confirm race)
        const action = claimPendingAction(actionId);
        if (!action) {
          ws.send(JSON.stringify({ type: "action_result", actionId, status: "expired" }));
          return;
        }

        if (action.sessionId !== sessionId) {
          ws.send(JSON.stringify({ type: "action_result", actionId, status: "error", message: "Session mismatch" }));
          return;
        }

        if (parsed.type === "cancel_action") {
          ws.send(JSON.stringify({ type: "action_result", actionId, status: "cancelled" }));
          return;
        }

        // confirm_action — execute the pre-resolved action
        const config = getConfirmableConfig(action.toolName);
        if (!config) {
          ws.send(JSON.stringify({ type: "action_result", actionId, status: "error", message: "Unknown tool" }));
          return;
        }

        try {
          const result = await config.execute(action.resolvedMeta);
          ws.send(JSON.stringify({ type: "action_result", actionId, status: "executed", result }));
        } catch (err) {
          ws.send(JSON.stringify({ type: "action_result", actionId, status: "error", message: String(err) }));
        }
        return;
      }

      // --- Normal chat message ---
      const userInput = parsed ? JSON.stringify(parsed) : raw;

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

        // Register pending action if confirmation was generated
        if (result.confirmation && result._pendingActionData) {
          addPendingAction({
            actionId: result.confirmation.actionId,
            sessionId,
            toolName: result._pendingActionData.toolName,
            resolvedMeta: result._pendingActionData.resolvedMeta,
            confirmMessage: result.confirmation.message,
            createdAt: Date.now(),
          });
        }

        // Build response — strip internal _pendingActionData
        const response: Record<string, unknown> = {
          type: "response",
          text: result.text,
          stats: result.stats,
        };
        if (result.confirmation) {
          response.confirmation = result.confirmation;
        }

        ws.send(JSON.stringify(response));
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
      removeSessionActions(sessionId);
      console.log(`[${sessionId.slice(0, 8)}] Disconnected`);
    },
  },
});

console.log(`Admin Agent running at http://localhost:${server.port}`);
