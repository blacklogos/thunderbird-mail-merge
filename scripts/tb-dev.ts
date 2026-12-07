#!/usr/bin/env bun
// Dev bridge into the real Thunderbird over the Firefox Remote Debugging Protocol
// (localhost only). Lets an agent or a human load the add-on straight from src/,
// reload it after edits, run JS inside the Mail Merge page and screenshot the window.
//
//   bun scripts/tb-dev.ts start            quit TB, enable the debugger prefs, relaunch with the server on :6000
//   bun scripts/tb-dev.ts load             install src/ as a temporary add-on (replaces the installed one until restart)
//   bun scripts/tb-dev.ts reload           reload the temporary add-on after editing files
//   bun scripts/tb-dev.ts open             open (focus) the Mail Merge space
//   bun scripts/tb-dev.ts eval '<js>'      run JS in the desk page; `doc` is its document, `win` its window
//   bun scripts/tb-dev.ts errors           errors the desk page caught (console.error, onerror, #error box)
//   bun scripts/tb-dev.ts shot out.png     screenshot the Thunderbird window
//   bun scripts/tb-dev.ts install          permanently install package/mail-merge.xpi (no dialogs)
//
// Turn off: set devtools.debugger.remote-enabled to false (or just restart TB normally).

import { connect, type Socket } from "node:net";
import { execSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync, copyFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

const PORT = 6000;
const ADDON_ID = "mail-merge@mtri.me";
const SRC = resolve(import.meta.dir, "../src");

// ---------- RDP client: packets are "<byteLength>:<json>" ----------
class Rdp {
  private buf = Buffer.alloc(0);
  private waiters: { match: (p: any) => boolean; resolve: (p: any) => void }[] = [];
  private constructor(private sock: Socket) {
    sock.on("data", (d) => { this.buf = Buffer.concat([this.buf, d]); this.drain(); });
  }
  static open(): Promise<Rdp> {
    return new Promise((ok, fail) => {
      const sock = connect(PORT, "127.0.0.1");
      const rdp = new Rdp(sock);
      sock.once("error", (e) => fail(new Error(`no debugger on 127.0.0.1:${PORT} (run: bun scripts/tb-dev.ts start). ${e.message}`)));
      rdp.next((p) => p.from === "root").then(() => ok(rdp)); // greeting
    });
  }
  private drain() {
    for (;;) {
      const colon = this.buf.indexOf(":");
      if (colon < 0) return;
      const len = Number(this.buf.subarray(0, colon).toString());
      if (this.buf.length < colon + 1 + len) return;
      const packet = JSON.parse(this.buf.subarray(colon + 1, colon + 1 + len).toString());
      this.buf = this.buf.subarray(colon + 1 + len);
      const i = this.waiters.findIndex((w) => w.match(packet));
      if (i >= 0) this.waiters.splice(i, 1)[0].resolve(packet);
    }
  }
  next(match: (p: any) => boolean, ms = 20000): Promise<any> {
    return new Promise((ok, fail) => {
      const t = setTimeout(() => fail(new Error("debugger timeout")), ms);
      this.waiters.push({ match, resolve: (p) => { clearTimeout(t); ok(p); } });
    });
  }
  // Replies carry no "type" (events do), so match the first typeless packet from that actor.
  async request(to: string, type: string, extra: object = {}, ms = 20000): Promise<any> {
    const reply = this.next((p) => p.from === to && (!p.type || p.error), ms);
    const body = Buffer.from(JSON.stringify({ to, type, ...extra }));
    this.sock.write(`${body.length}:`);
    this.sock.write(body);
    const p = await reply;
    if (p.error) throw new Error(`${type}: ${p.error} ${p.message || ""}`);
    return p;
  }
  close() { this.sock.end(); }
}

async function addonDescriptor(rdp: Rdp) {
  const { addons } = await rdp.request("root", "listAddons", { iconDataURL: false });
  const a = addons.find((x: any) => x.id === ADDON_ID);
  if (!a) throw new Error(`${ADDON_ID} is not installed (run: bun scripts/tb-dev.ts load)`);
  return a;
}

// Modern RDP: descriptor -> watcher -> "frame" targets, one per extension page
// (background page, desk tab). Each target form carries its own consoleActor.
async function extensionTargets(rdp: Rdp): Promise<{ url: string; consoleActor: string }[]> {
  const desc = await addonDescriptor(rdp);
  const watcher = await rdp.request(desc.actor, "getWatcher", { isServerTargetSwitchingEnabled: true });
  const forms: any[] = [];
  const collect = async () => {
    for (;;) forms.push((await rdp.next((p) => p.from === watcher.actor && p.type === "target-available-form", 3000)).target);
  };
  const done = collect().catch(() => {}); // ends on the first 3 s gap
  await rdp.request(watcher.actor, "watchTargets", { targetType: "frame" });
  await done;
  return forms.map((t) => ({ url: t.url, consoleActor: t.consoleActor }));
}

async function evaluate(rdp: Rdp, consoleActor: string, text: string): Promise<string> {
  const result = rdp.next((p) => p.from === consoleActor && p.type === "evaluationResult", 120000); // long UI scripts; never re-run them on timeout, they may have side effects
  // The ack can lag while the page is busy with IMAP work.
  await rdp.request(consoleActor, "evaluateJSAsync", { text, mapped: { await: true } }, 120000);
  const res = await result;
  if (res.exceptionMessage) throw new Error(res.exceptionMessage);
  const v = res.result;
  if (v && typeof v === "object" && v.type === "longString") {
    return (await rdp.request(v.actor, "substring", { start: 0, end: v.length })).substring;
  }
  return typeof v === "string" ? v : JSON.stringify(v);
}

// The desk page or the setup wizard (the desk redirects there on first run).
const isDesk = (u: string) => /\/ui\/merge\.html/.test(u || "");

// Run `js` inside the desk page: `doc` is its document, `win` its window.
async function evalInDesk(first: Rdp, js: string): Promise<string> {
  // The desk tab is sometimes announced late, and a watcher announces targets only once
  // per connection: retry on a fresh connection.
  let rdp = first;
  let desk = (await extensionTargets(rdp)).find((t) => isDesk(t.url));
  for (let i = 0; i < 3 && !desk; i++) {
    rdp = await Rdp.open();
    desk = (await extensionTargets(rdp)).find((t) => isDesk(t.url));
  }
  if (!desk) return JSON.stringify({ error: "Mail Merge tab is not open (run: bun scripts/tb-dev.ts open)" });
  return evaluate(rdp, desk.consoleActor, `(async () => {
    const win = window, doc = document;
    try { const r = await (async () => { ${js} })(); return JSON.stringify(r ?? null); }
    catch (e) { return JSON.stringify({ error: String(e && e.stack || e) }); }
  })()`);
}

// ---------- profile + window helpers ----------
function profileDir(): string {
  const ini = readFileSync(join(homedir(), "Library/Thunderbird/profiles.ini"), "utf8");
  const def = ini.match(/\[Install[^\]]*\][^[]*?Default=([^\n]+)/)?.[1] ?? ini.match(/Path=([^\n]*default-release[^\n]*)/)?.[1];
  if (!def) throw new Error("no Thunderbird profile found");
  return join(homedir(), "Library/Thunderbird", def.trim());
}
const tbRunning = () => spawnSync("pgrep", ["-f", "Thunderbird.app/Contents/MacOS"]).status === 0;

async function quitThunderbird() {
  if (!tbRunning()) return;
  execSync(`osascript -e 'tell application "Thunderbird" to quit'`);
  for (let i = 0; i < 60 && tbRunning(); i++) await Bun.sleep(1000);
  if (tbRunning()) throw new Error("Thunderbird did not quit; close it by hand and retry");
}

const DEV_PREFS: Record<string, string> = {
  "devtools.debugger.remote-enabled": "true",
  "devtools.chrome.enabled": "true",
  "devtools.debugger.prompt-connection": "false",
};

function writeDevPrefs(dir: string) {
  const file = join(dir, "prefs.js");
  const backup = `${file}.bak-tb-dev`;
  if (!existsSync(backup)) copyFileSync(file, backup);
  let s = readFileSync(file, "utf8");
  for (const [k, v] of Object.entries(DEV_PREFS)) {
    s = s.replace(new RegExp(`^user_pref\\("${k.replace(/\./g, "\\.")}".*\\n`, "m"), "");
    s += `user_pref("${k}", ${v});\n`;
  }
  writeFileSync(file, s);
}

function windowId(): string {
  const swift = `import CoreGraphics; let l = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as! [[String: Any]]; for w in l { if (w["kCGWindowOwnerName"] as? String) == "Thunderbird", (w["kCGWindowLayer"] as? Int) == 0 { print(w["kCGWindowNumber"]!); break } }`;
  const id = spawnSync("swift", ["-e", swift], { encoding: "utf8" }).stdout.trim();
  if (!id) throw new Error("no Thunderbird window on screen (is it on another Space or minimized?)");
  return id;
}

// ---------- commands ----------
const [cmd, arg] = process.argv.slice(2);
const out = (s: string) => console.log(s);

switch (cmd) {
  case "start": {
    const dir = profileDir();
    await quitThunderbird();
    writeDevPrefs(dir);
    spawnSync("open", ["-a", "Thunderbird", "--args", "--start-debugger-server", String(PORT)]);
    for (let i = 0; i < 40; i++) {
      try { (await Rdp.open()).close(); out(`debugger ready on 127.0.0.1:${PORT} (profile ${dir})`); process.exit(0); } catch { await Bun.sleep(1000); }
    }
    throw new Error("Thunderbird started but the debugger did not answer");
  }
  case "load": {
    const rdp = await Rdp.open();
    const { addonsActor } = await rdp.request("root", "getRoot");
    const r = await rdp.request(addonsActor, "installTemporaryAddon", { addonPath: SRC, openDevTools: false });
    out(`temporary add-on loaded: ${r.addon?.id} from ${SRC}`);
    rdp.close();
    break;
  }
  case "reload": {
    const rdp = await Rdp.open();
    const a = await addonDescriptor(rdp);
    await rdp.request(a.actor, "reload");
    out(`reloaded ${a.id}${a.temporarilyInstalled ? " (temporary, from src/)" : " (installed .xpi: run load to use src/)"}`);
    rdp.close();
    break;
  }
  case "open": {
    // Same late-announce issue as evalInDesk: retry on a fresh connection.
    const isBg = (t: { url: string }) => t.url.includes("_generated_background_page");
    let rdp = await Rdp.open();
    let bg = (await extensionTargets(rdp)).find(isBg);
    for (let i = 0; i < 3 && !bg; i++) { rdp.close(); rdp = await Rdp.open(); bg = (await extensionTargets(rdp)).find(isBg); }
    if (!bg) throw new Error("background page target not found");
    out(await evaluate(rdp, bg.consoleActor,
      `browser.spaces.query({ name: "mail_merge" }).then(([s]) => s && browser.spaces.open(s.id)).then(() => "opened")`));
    rdp.close();
    break;
  }
  // Permanent install of package/mail-merge.xpi through the parent process
  // (AddonManager), the same as "Install Add-on From File" without the dialogs.
  case "install": {
    const xpi = resolve(import.meta.dir, "../package/mail-merge.xpi");
    if (!existsSync(xpi)) throw new Error("no package/mail-merge.xpi (run scripts/package-xpi.sh)");
    const rdp = await Rdp.open();
    const { processDescriptor } = await rdp.request("root", "getProcess", { id: 0 });
    const { process: parent } = await rdp.request(processDescriptor.actor, "getTarget");
    out(await evaluate(rdp, parent.consoleActor, `(async () => {
      const { AddonManager } = ChromeUtils.importESModule("resource://gre/modules/AddonManager.sys.mjs");
      const file = Cc["@mozilla.org/file/local;1"].createInstance(Ci.nsIFile);
      file.initWithPath(${JSON.stringify(xpi)});
      const install = await AddonManager.getInstallForFile(file);
      const addon = await install.install();
      return "installed " + addon.id + " " + addon.version + " (" + (addon.temporarilyInstalled ? "temporary" : "permanent") + ")";
    })()`));
    rdp.close();
    break;
  }
  // Run privileged JS in Thunderbird's parent process (MailServices etc.).
  // Dev only: used to inspect internals while writing the Experiment API.
  case "parent": {
    if (!arg) throw new Error("usage: parent '<js expression or async iife>'");
    const rdp = await Rdp.open();
    const { processDescriptor } = await rdp.request("root", "getProcess", { id: 0 });
    const { process: parent } = await rdp.request(processDescriptor.actor, "getTarget");
    out(await evaluate(rdp, parent.consoleActor, `(async () => { const { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs"); const r = await (async () => { ${arg} })(); return JSON.stringify(r ?? null); })()`));
    rdp.close();
    break;
  }
  case "targets": {
    const rdp = await Rdp.open();
    for (const t of await extensionTargets(rdp)) out(`${t.url}  ${t.consoleActor}`);
    rdp.close();
    break;
  }
  case "eval": {
    if (!arg) throw new Error("usage: eval '<js>'  (doc and win are the desk page)");
    const rdp = await Rdp.open();
    out(await evalInDesk(rdp, arg));
    rdp.close();
    break;
  }
  case "errors": {
    const rdp = await Rdp.open();
    out(await evalInDesk(rdp, `
      return { errorBox: doc.querySelector("#error")?.hidden === false ? doc.querySelector("#error").textContent : null,
               captured: win.__deskErrors || "not hooked yet: hook installed now, reproduce and run errors again" };
    `).then((r) => r));
    // Install the hook for next time (idempotent).
    await evalInDesk(rdp, `
      if (!win.__deskErrors) {
        win.__deskErrors = [];
        const orig = win.console.error.bind(win.console);
        win.console.error = (...a) => { win.__deskErrors.push(a.map(String).join(" ")); orig(...a); };
        win.addEventListener("error", (e) => win.__deskErrors.push(String(e.message)));
        win.addEventListener("unhandledrejection", (e) => win.__deskErrors.push(String(e.reason)));
      }
      return true;`);
    rdp.close();
    break;
  }
  case "shot": {
    const file = resolve(arg || "tb-shot.png");
    execSync(`screencapture -x -o -l ${windowId()} "${file}"`);
    out(file);
    break;
  }
  default:
    out("commands: start | load | reload | open | install | targets | eval '<js>' | errors | shot <file.png>");
}
