// Helper to send a message via WebSocket and print the response
const ws = new WebSocket('ws://localhost:3000/ws');
const msg = process.argv[2];
if (!msg) { console.error('Usage: bun benchmark/ws-send.ts "message"'); process.exit(1); }
const timer = setTimeout(() => { console.error('Timeout'); process.exit(1); }, 120000);
ws.onopen = () => ws.send(msg);
ws.onmessage = (e) => { clearTimeout(timer); console.log(e.data); ws.close(); process.exit(0); };
ws.onerror = (e) => { clearTimeout(timer); console.error('WS error:', e); process.exit(1); };
