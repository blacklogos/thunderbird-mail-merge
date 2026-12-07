// Link to the local MCP server (mcp/mail-merge-mcp.ts) that Claude Desktop runs.
// The page dials out because an extension cannot listen on a port. When no server
// is running the page retries quietly, every 5 s (a refused localhost connection costs nothing).

const URL = "ws://127.0.0.1:47811";

export function startMcpLink(handlers, onStatus) {
  let delay = 1000;
  const retry = () => { setTimeout(connect, delay); delay = Math.min(delay * 2, 5000); };

  function connect() {
    let ws;
    try { ws = new WebSocket(URL); } catch { return retry(); }
    ws.onopen = () => { delay = 1000; onStatus(true); };
    ws.onclose = () => { onStatus(false); retry(); };
    ws.onmessage = async (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      let out;
      try {
        const fn = handlers[m.tool];
        if (!fn) throw new Error(`Unknown tool ${m.tool}`);
        out = { id: m.id, ok: true, result: await fn(m.args || {}) };
      } catch (err) {
        out = { id: m.id, ok: false, error: String(err?.message || err) };
      }
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(out));
    };
  }
  connect();
}
