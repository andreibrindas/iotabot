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

function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);

  ws.onopen = () => {
    reconnectDelay = 1000;
  };

  ws.onmessage = (event) => {
    const thinking = messages.querySelector(".thinking");
    if (thinking) thinking.remove();

    const data = JSON.parse(event.data);
    addMessage(data.text, data.type === "error" ? "error" : "agent");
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
