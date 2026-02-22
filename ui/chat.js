const messages = document.getElementById("messages");
const form = document.getElementById("input-form");
const input = document.getElementById("input");

let ws;
let reconnectDelay = 1000;
const MAX_RECONNECT_DELAY = 30000;

function addMessage(text, type = "agent") {
  const div = document.createElement("div");
  div.className = `msg ${type}`;
  div.textContent = text;
  messages.appendChild(div);
  messages.scrollTop = messages.scrollHeight;
  return div;
}

function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);

  ws.onopen = () => {
    reconnectDelay = 1000;
    addMessage("Connected. What can I help you with?", "agent");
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
