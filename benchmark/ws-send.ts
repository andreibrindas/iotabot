// Helper to send a message via WebSocket and print the response
const ws = new WebSocket('ws://localhost:3000/ws');
const msg = process.argv[1];
if (!msg) { console.error('No message provided'); process.exit(1); }
ws.onopen = () => ws.send(msg);
ws.onmessage = (e) => { console.log(e.data); ws.close(); process.exit(0); };
ws.onerror = (e) => { console.error('WS error:', e); process.exit(1); };
setTimeout(() => { console.error('Timeout'); process.exit(1); }, 120000);
