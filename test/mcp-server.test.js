import { test, expect } from "bun:test";
import { resolve } from "node:path";

// Starts the real server on a spare port, plays Claude on stdio and the add-on on the socket.
const PORT = 47899;
const SERVER = resolve(import.meta.dir, "../mcp/mail-merge-mcp.ts");

function startServer() {
  const proc = Bun.spawn(["bun", SERVER], { stdin: "pipe", stdout: "pipe", stderr: "pipe", env: { ...process.env, MAIL_MERGE_MCP_PORT: String(PORT) } });
  const reader = proc.stdout.getReader();
  let buf = "";
  const waiting = new Map();
  (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      buf += new TextDecoder().decode(value);
      let nl;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const msg = JSON.parse(buf.slice(0, nl));
        buf = buf.slice(nl + 1);
        waiting.get(msg.id)?.(msg);
      }
    }
  })();
  let id = 0;
  const rpc = (method, params) => new Promise((ok) => {
    const n = ++id;
    waiting.set(n, ok);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: n, method, params }) + "\n");
  });
  return { proc, rpc };
}

const until = async (fn) => { for (let i = 0; i < 80; i++) { if (await fn()) return; await Bun.sleep(50); } throw new Error("timeout"); };

test("MCP handshake, tool list, call forwarded to the add-on, origin check", async () => {
  const { proc, rpc } = startServer();
  try {
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    expect(init.result.serverInfo.name).toBe("mail-merge");
    const names = (await rpc("tools/list")).result.tools.map((t) => t.name);
    expect(names).toContain("send_test");
    expect(names.some((n) => /send_all|send_real|delete/.test(n))).toBe(false);

    // No add-on yet: a clear error, not a hang.
    const early = await rpc("tools/call", { name: "list_campaigns", arguments: {} });
    expect(early.result.isError).toBe(true);
    expect(early.result.content[0].text).toContain("Mail Merge tab");

    // A web page origin is refused.
    await until(async () => (await fetch(`http://127.0.0.1:${PORT}/`, { headers: { origin: "https://evil.example" } }).catch(() => null))?.status === 403);

    // The add-on connects and answers.
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { headers: { origin: "moz-extension://abc" } });
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      ws.send(JSON.stringify(m.tool === "list_campaigns" ? { id: m.id, ok: true, result: [{ campaign_id: "c1", args: m.args }] } : { id: m.id, ok: false, error: "nope" }));
    };
    await new Promise((ok) => (ws.onopen = ok));
    const call = await rpc("tools/call", { name: "list_campaigns", arguments: {} });
    expect(JSON.parse(call.result.content[0].text)[0].campaign_id).toBe("c1");
    const bad = await rpc("tools/call", { name: "get_campaign", arguments: { campaign_id: "x" } });
    expect(bad.result.isError).toBe(true);
    expect((await rpc("tools/call", { name: "send_all" })).error.code).toBe(-32602);
    ws.close();
  } finally {
    proc.kill();
  }
});

test("a second copy relays through the first, and takes over when it exits", async () => {
  const a = startServer();
  await a.rpc("initialize", {});
  const b = startServer();
  await b.rpc("initialize", {});
  const addon = () => {
    const ws = new WebSocket(`ws://127.0.0.1:${PORT}`, { headers: { origin: "moz-extension://abc" } });
    ws.onmessage = (e) => { const m = JSON.parse(e.data); ws.send(JSON.stringify({ id: m.id, ok: true, result: { tool: m.tool } })); };
    return new Promise((ok) => { ws.onopen = () => ok(ws); ws.onerror = () => ok(null); });
  };
  const viaB = async () => (await b.rpc("tools/call", { name: "list_campaigns", arguments: {} })).result;
  try {
    // A web page cannot use the relay path either.
    expect((await fetch(`http://127.0.0.1:${PORT}/relay`, { headers: { origin: "https://evil.example" } })).status).toBe(403);
    let ws = await addon();
    await until(async () => !(await viaB()).isError);
    expect(JSON.parse((await viaB()).content[0].text).tool).toBe("list_campaigns");

    a.proc.kill(); // hub gone: b binds the port, the add-on redials
    ws?.close();
    await until(async () => (ws = await addon()) !== null);
    await until(async () => !(await viaB()).isError);
    expect(JSON.parse((await viaB()).content[0].text).tool).toBe("list_campaigns");
    ws.close();
  } finally {
    a.proc.kill();
    b.proc.kill();
  }
});
