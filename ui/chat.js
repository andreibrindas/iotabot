const messages = document.getElementById("messages");
const form = document.getElementById("input-form");
const input = document.getElementById("input");

let ws;
let reconnectDelay = 1000;
const MAX_RECONNECT_DELAY = 30000;

function renderMarkdown(text) {
  // Escape HTML first
  let html = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

  // Tables: detect lines starting with |
  html = html.replace(
    /((?:^\|.+\|$\n?)+)/gm,
    (tableBlock) => {
      const rows = tableBlock.trim().split("\n").filter((r) => r.trim());
      // Skip separator rows (|---|---|)
      const dataRows = rows.filter((r) => !/^\|[\s\-:|]+\|$/.test(r));
      if (dataRows.length === 0) return tableBlock;
      const trs = dataRows.map((row, i) => {
        const cells = row.split("|").slice(1, -1);
        const tag = i === 0 ? "th" : "td";
        return "<tr>" + cells.map((c) => `<${tag}>${c.trim()}</${tag}>`).join("") + "</tr>";
      });
      return '<table>' + trs.join("") + "</table>";
    },
  );

  // Code blocks (```...```)
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code>$2</code></pre>');

  // Inline code
  html = html.replace(/`([^`]+)`/g, "<code>$1</code>");

  // Bold
  html = html.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");

  // Italic
  html = html.replace(/\*(.+?)\*/g, "<em>$1</em>");

  // Unordered lists (lines starting with - )
  html = html.replace(
    /((?:^- .+$\n?)+)/gm,
    (block) => {
      const items = block.trim().split("\n").map((l) => `<li>${l.replace(/^- /, "")}</li>`);
      return "<ul>" + items.join("") + "</ul>";
    },
  );

  // Line breaks (preserve newlines outside of block elements)
  html = html.replace(/\n/g, "<br>");
  // Clean up extra <br> around block elements
  html = html.replace(/<br>(<\/?(?:table|ul|pre|tr|th|td|li)>)/g, "$1");
  html = html.replace(/(<\/?(?:table|ul|pre|tr|th|td|li)>)<br>/g, "$1");

  return html;
}

function addMessage(text, type = "agent") {
  const div = document.createElement("div");
  div.className = `msg ${type}`;
  if (type === "agent") {
    div.innerHTML = renderMarkdown(text);
  } else {
    div.textContent = text;
  }
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
  return div;
}

function formatModelName(model) {
  // Show last segment for readability: "anthropic/claude-sonnet-4" → "claude-sonnet-4"
  const parts = model.split("/");
  return parts[parts.length - 1];
}

function addStatsBar(msgDiv, stats) {
  const bar = document.createElement("div");
  bar.className = "stats-bar";

  const models = [];

  // Aggregate BigBrain calls
  if (stats.bigBrain && stats.bigBrain.length > 0) {
    const agg = stats.bigBrain.reduce(
      (acc, s) => ({
        model: s.model,
        tokens: acc.tokens + s.totalTokens,
        completionTokens: acc.completionTokens + s.completionTokens,
        durationMs: acc.durationMs + s.durationMs,
      }),
      { model: "", tokens: 0, completionTokens: 0, durationMs: 0 },
    );
    agg.model = stats.bigBrain[0].model;
    models.push({ label: "BigBrain", ...agg });
  }

  // Aggregate TinyAgent calls
  if (stats.tinyAgent && stats.tinyAgent.length > 0) {
    const agg = stats.tinyAgent.reduce(
      (acc, s) => ({
        model: s.model,
        tokens: acc.tokens + s.totalTokens,
        completionTokens: acc.completionTokens + s.completionTokens,
        durationMs: acc.durationMs + s.durationMs,
      }),
      { model: "", tokens: 0, completionTokens: 0, durationMs: 0 },
    );
    agg.model = stats.tinyAgent[0].model;
    models.push({ label: "TinyAgent", ...agg });
  }

  if (models.length === 0) return;

  const rows = models.map((m) => {
    const tokSec =
      m.durationMs > 0
        ? (m.completionTokens / (m.durationMs / 1000)).toFixed(1)
        : "—";
    const dur = (m.durationMs / 1000).toFixed(2);
    return `<span class="stats-group" title="${m.label}: ${formatModelName(m.model)}">` +
      `<span class="stats-label">${m.label}</span>` +
      `<span class="stats-item"><span class="stats-icon">⚡</span>${tokSec} tok/s</span>` +
      `<span class="stats-item"><span class="stats-icon">≡</span>${m.tokens} tokens</span>` +
      `<span class="stats-item"><span class="stats-icon">⏱</span>${dur}s</span>` +
      `</span>`;
  });

  // Total duration
  const totalDur = (stats.totalDurationMs / 1000).toFixed(2);
  bar.innerHTML = rows.join('<span class="stats-sep">·</span>') +
    `<span class="stats-total">⏱ ${totalDur}s total</span>`;

  msgDiv.after(bar);
}

function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);

  ws.onopen = () => {
    reconnectDelay = 1000;
  };

  ws.onmessage = (event) => {
    const data = JSON.parse(event.data);

    // Handle action results (confirm/cancel responses)
    if (data.type === "action_result") {
      handleActionResult(data);
      return;
    }

    const thinking = messages.querySelector(".thinking");
    if (thinking) thinking.remove();

    const msgDiv = addMessage(data.text, data.type === "error" ? "error" : "agent");
    if (data.stats && data.type !== "error") {
      addStatsBar(msgDiv, data.stats);
    }

    // Render confirmation card if present
    if (data.confirmation) {
      const card = renderConfirmationCard(data.confirmation);
      // Insert after the stats bar if it exists, otherwise after the message
      const statsBar = msgDiv.nextElementSibling;
      if (statsBar && statsBar.classList.contains("stats-bar")) {
        statsBar.after(card);
      } else {
        msgDiv.after(card);
      }
      messages.scrollTop = messages.scrollHeight;
    }

    input.disabled = false;
    input.focus();
  };

  ws.onerror = () => addMessage("Connection error.", "error");

  ws.onclose = () => {
    addMessage(
      `Disconnected. Reconnecting in ${reconnectDelay / 1000}s...`,
      "error",
    );
    setTimeout(() => {
      reconnectDelay = Math.min(reconnectDelay * 2, MAX_RECONNECT_DELAY);
      connect();
    }, reconnectDelay);
  };
}

connect();

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;

  addMessage(text, "user");
  ws.send(text);
  input.value = "";
  input.disabled = true;

  addMessage("Thinking...", "thinking");
});

// --- Confirmation UI ---

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function renderConfirmationCard(confirmation) {
  const card = document.createElement("div");
  card.className = "confirmation-card";
  card.dataset.actionId = confirmation.actionId;

  card.innerHTML =
    `<span class="confirmation-icon">&#9888;</span>` +
    `<div class="confirmation-body">` +
      `<span class="confirmation-message">${escapeHtml(confirmation.message)}</span>` +
      `<div class="confirmation-actions">` +
        `<button class="btn-confirm-delete">Delete</button>` +
        `<button class="btn-confirm-cancel">Cancel</button>` +
      `</div>` +
    `</div>`;

  card.querySelector(".btn-confirm-delete").addEventListener("click", () => {
    setCardPending(card, "Deleting...");
    sendAction("confirm_action", confirmation.actionId);
  });

  card.querySelector(".btn-confirm-cancel").addEventListener("click", () => {
    setCardPending(card, "Cancelling...");
    sendAction("cancel_action", confirmation.actionId);
  });

  return card;
}

function sendAction(type, actionId) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, actionId }));
  }
}

function setCardPending(card, text) {
  const actions = card.querySelector(".confirmation-actions");
  if (actions) {
    actions.innerHTML = `<span class="confirmation-pending">${escapeHtml(text)}</span>`;
  }
}

function handleActionResult(data) {
  const cards = document.querySelectorAll(".confirmation-card");
  let card = null;
  for (const c of cards) {
    if (c.dataset.actionId === data.actionId) { card = c; break; }
  }
  if (!card) return;

  const actions = card.querySelector(".confirmation-actions");
  if (!actions) return;

  if (data.status === "executed") {
    card.classList.add("confirmed");
    actions.innerHTML = `<span class="confirmation-done">Deleted</span>`;
  } else if (data.status === "cancelled") {
    card.classList.add("cancelled");
    actions.innerHTML = `<span class="confirmation-cancelled">Cancelled</span>`;
  } else if (data.status === "expired") {
    card.classList.add("expired");
    actions.innerHTML = `<span class="confirmation-expired">Expired</span>`;
  } else if (data.status === "error") {
    card.classList.add("expired");
    actions.innerHTML = `<span class="confirmation-expired">Error: ${escapeHtml(data.message || "Unknown error")}</span>`;
  }
}
