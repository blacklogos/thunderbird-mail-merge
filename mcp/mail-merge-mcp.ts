#!/usr/bin/env bun
// MCP server for Claude Desktop (or Claude Code): lets Claude work the Mail Merge
// add-on in Thunderbird. Zero dependencies.
//
//   Claude Desktop --stdio JSON-RPC--> this process <--WebSocket 127.0.0.1:47811-- Mail Merge tab
//
// The add-on dials in (an extension cannot listen on a port); see "link to the add-on" for several copies. Tool calls are
// forwarded to the Mail Merge page, which is the only writer of campaigns.
// There is deliberately no real-send and no delete tool: the real send stays the
// typed "GUI N" confirmation inside Thunderbird.
//
// Register in claude_desktop_config.json:
//   "mail-merge": { "command": "<path to bun>", "args": ["<repo>/mcp/mail-merge-mcp.ts"] }

import type { ServerWebSocket } from "bun";
import { TOOLS } from "./mail-merge-mcp-tools.ts";

const PORT = Number(process.env.MAIL_MERGE_MCP_PORT || 47811);
const CALL_TIMEOUT_MS = 170_000;
const log = (...a: unknown[]) => console.error("[mail-merge-mcp]", ...a); // stdout is the protocol

// ---------- link to the add-on ----------
// Claude Desktop may start several copies of this server (one per surface). The
// first to bind the port is the hub: the add-on dials it at "/". The others are
// relays: they dial the hub at "/relay" and pass their tool calls through it. When
// the hub exits, a relay takes the port over.
type Pending = { ok: (v: any) => void; fail: (e: Error) => void; timer: Timer };
let hub = false;
let addon: ServerWebSocket<any> | null = null;
let relay: WebSocket | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

const NOT_CONNECTED = "Thunderbird is not connected. Ask the user to open Thunderbird and the Mail Merge tab (it connects within a few seconds), then retry.";

// Sends {id, tool, args} on a socket and waits for {id, ok, result|error}.
function request(sock: { send(s: string): unknown }, tool: string, args: unknown): Promise<unknown> {
  const id = ++seq;
  return new Promise((ok, fail) => {
    const timer = setTimeout(() => { pending.delete(id); fail(new Error("Mail Merge did not answer in time. Check the Mail Merge tab in Thunderbird.")); }, CALL_TIMEOUT_MS);
    pending.set(id, { ok, fail, timer });
    sock.send(JSON.stringify({ id, tool, args }));
  });
}

function settle(data: unknown) {
  let m: any;
  try { m = JSON.parse(String(data)); } catch { return; }
  const p = pending.get(m?.id);
  if (!p) return;
  pending.delete(m.id);
  clearTimeout(p.timer);
  m.ok ? p.ok(m.result) : p.fail(new Error(m.error || "Mail Merge error"));
}

function toAddon(tool: string, args: unknown) {
  return addon ? request(addon, tool, args) : Promise.reject(new Error(NOT_CONNECTED));
}

function becomeHub(): boolean {
  try {
    Bun.serve({
      hostname: "127.0.0.1",
      port: PORT,
      fetch(req, server) {
        const origin = req.headers.get("origin") || "";
        const path = new URL(req.url).pathname;
        // The add-on comes from moz-extension://. Relays are local processes and send
        // no Origin; a web page always sends one, so it can be neither.
        const role = path === "/relay" ? (origin ? null : "relay") : origin.startsWith("moz-extension://") ? "addon" : null;
        if (!role) return new Response("forbidden", { status: 403 });
        return server.upgrade(req, { data: { role } }) ? undefined : new Response("websocket only", { status: 426 });
      },
      websocket: {
        open(ws) { if (ws.data.role === "addon") { addon = ws; log("Thunderbird connected"); } },
        close(ws) { if (addon === ws) { addon = null; log("Thunderbird disconnected"); } },
        message(ws, data) {
          if (ws.data.role === "addon") return settle(data);
          let m: any;
          try { m = JSON.parse(String(data)); } catch { return; }
          toAddon(m.tool, m.args).then(
            (result) => ws.send(JSON.stringify({ id: m.id, ok: true, result })),
            (e) => ws.send(JSON.stringify({ id: m.id, ok: false, error: String(e?.message || e) })));
        },
      },
    });
    hub = true;
    log(`hub on 127.0.0.1:${PORT}`);
    return true;
  } catch {
    return false;
  }
}

function connectRelay() {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/relay`);
  ws.onopen = () => { relay = ws; log("relaying through the hub"); };
  ws.onmessage = (e) => settle(e.data);
  ws.onclose = () => {
    if (relay === ws) relay = null;
    setTimeout(() => becomeHub() || connectRelay(), 500 + Math.random() * 500);
  };
}

becomeHub() || connectRelay();

function callAddon(tool: string, args: unknown): Promise<unknown> {
  if (hub) return toAddon(tool, args);
  if (relay?.readyState === WebSocket.OPEN) return request(relay, tool, args);
  return Promise.reject(new Error(NOT_CONNECTED));
}

// ---------- MCP over stdio (newline-delimited JSON-RPC) ----------
const send = (msg: object) => process.stdout.write(JSON.stringify(msg) + "\n");
const reply = (id: unknown, result: object) => send({ jsonrpc: "2.0", id, result });
const replyError = (id: unknown, code: number, message: string) => send({ jsonrpc: "2.0", id, error: { code, message } });

const INSTRUCTIONS = "Mail Merge runs inside the user's Thunderbird (Vietnamese UI). Build and check campaigns here; " +
  "the real send is always done by the user in Thunderbird (step 4 · Gửi, typed confirmation), never by you. " +
  "Before saying a campaign is ready: preview a few rows, save drafts or send a test, and report blockers.";

async function handle(msg: any) {
  const { id, method, params } = msg;
  if (id === undefined) return; // notifications (initialized, cancelled): nothing to answer
  switch (method) {
    case "initialize":
      return reply(id, {
        protocolVersion: params?.protocolVersion || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "mail-merge", version: "0.4.1" },
        instructions: INSTRUCTIONS,
      });
    case "ping":
      return reply(id, {});
    case "tools/list":
      return reply(id, { tools: TOOLS });
    case "tools/call": {
      const name = params?.name;
      if (!TOOLS.some((t) => t.name === name)) return replyError(id, -32602, `Unknown tool: ${name}`);
      try {
        const result = await callAddon(name, params?.arguments || {});
        return reply(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
      } catch (e: any) {
        return reply(id, { content: [{ type: "text", text: String(e?.message || e) }], isError: true });
      }
    }
    default:
      return replyError(id, -32601, `Method not found: ${method}`);
  }
}

let buf = "";
const decoder = new TextDecoder();
for await (const chunk of Bun.stdin.stream()) {
  buf += decoder.decode(chunk, { stream: true });
  let nl: number;
  while ((nl = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, nl).trim();
    buf = buf.slice(nl + 1);
    if (!line) continue;
    try { handle(JSON.parse(line)); } catch { replyError(null, -32700, "Parse error"); }
  }
}
process.exit(0); // Claude closed stdin
