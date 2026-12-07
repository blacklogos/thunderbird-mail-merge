// Handlers for the Claude Desktop tools (tool list: mcp/mail-merge-mcp-tools.ts).
// They run in the Mail Merge page so the page stays the only campaign writer, and
// reuse the same build/run code as the buttons, so Claude sees what the user sees.
// No real send and no delete here, on purpose.

import { newCampaign, saveCampaign } from "../lib/campaign-store.js";
import { parseRecipientList } from "../lib/csv-parse.js";
import { listFiles } from "../lib/attachment-store.js";
import { compileTemplate, buildRowMessage, checksFor } from "../lib/build-message.js";
import { canSend } from "../lib/tb-mail.js";
import { sendableRows, startRun, remainingForIdentity } from "./run-controller.js";
import { carryStates } from "./view-recipients.js";

const iso = (ms) => (ms ? new Date(ms).toISOString() : null);
const clamp = (n, lo, hi, dflt) => Math.max(lo, Math.min(hi, Math.trunc(Number(n ?? dflt)) || dflt));

// A campaign seen through the same helpers the UI uses, without switching the open one.
async function scoped(app, c) {
  return { current: c, settings: app.settings, files: await listFiles(c.id), identity: () => app.identity(c.identityId) };
}

function find(app, id) {
  const c = app.campaigns.find((x) => x.id === id);
  if (!c) throw new Error(`No campaign with id ${id}. Call list_campaigns.`);
  return c;
}

function notBusy(app) {
  if (app.run?.active) throw new Error("A send run is in progress in Thunderbird. Wait until it finishes.");
}

async function summary(app, c) {
  const s = await scoped(app, c);
  const { ready, blocked } = sendableRows(s);
  const counts = {};
  for (const st of c.states) counts[st.status] = (counts[st.status] || 0) + 1;
  const who = s.identity();
  return {
    campaign_id: c.id, name: c.name,
    sender: who ? `${who.name || ""} <${who.email}>`.trim() : null,
    sender_is_send_only: app.isSendOnly(c.identityId),
    recipients: c.rows.length, status_counts: counts,
    ready_to_send: ready.length, blocked: blocked.length,
    test_sent_at: iso(c.testSentAt), test_is_current: !!(c.testSentAt && c.testSentAt > c.templateEditedAt),
    updated_at: iso(c.updatedAt),
  };
}

// Validates everything first, so a bad argument leaves the campaign untouched.
function applyFields(app, c, a) {
  let identity, parsed;
  if (a.sender_email != null) {
    identity = app.identities.find((i) => i.email.toLowerCase() === String(a.sender_email).trim().toLowerCase());
    if (!identity) throw new Error(`No Thunderbird identity ${a.sender_email}. Available: ${app.identities.map((i) => i.email).join(", ")}`);
  }
  if (a.list_csv != null) {
    parsed = parseRecipientList(String(a.list_csv));
    if (!parsed.rows.length) throw new Error(parsed.problems[0] || "The list has no rows.");
  }
  if (a.name != null && String(a.name).trim()) c.name = String(a.name).trim();
  const content = { subject: "subject", markdown: "markdown", cc: "defaultCc", bcc: "defaultBcc" };
  let edited = false;
  for (const [arg, key] of Object.entries(content)) if (a[arg] != null) { c[key] = String(a[arg]); edited = true; }
  if (a.append_signature != null) { c.appendSignature = !!a.append_signature; edited = true; }
  if (identity) { c.identityId = identity.id; edited = true; }
  if (parsed) {
    c.states = carryStates(c.rows, c.states, parsed.rows);
    c.headers = parsed.headers;
    c.rows = parsed.rows;
    c.listProblems = parsed.problems;
  }
  if (edited) c.templateEditedAt = Date.now(); // same rule as the Content step: test again
}

// Saves, then shows the campaign to the user unless a run holds the page.
async function commit(app, c, view) {
  await saveCampaign(c);
  if (app.run?.active) return app.render();
  await app.open(c, view);
}

// Readable text for Claude: numbered lists keep their numbers, links keep their URL.
function htmlToText(html) {
  const body = new DOMParser().parseFromString(html, "text/html").body;
  body.querySelectorAll("br").forEach((n) => n.replaceWith("\n"));
  body.querySelectorAll("a[href]").forEach((a) => { if (a.textContent !== a.href) a.append(` (${a.getAttribute("href")})`); });
  body.querySelectorAll("li").forEach((li) => li.prepend(li.parentElement?.tagName === "OL" ? `${[...li.parentElement.children].indexOf(li) + 1}. ` : "- "));
  body.querySelectorAll("p, div, h1, h2, h3, h4, li, tr, blockquote").forEach((n) => n.append("\n"));
  return (body.textContent || "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function runMode(app, a, mode, max, dflt) {
  notBusy(app);
  const c = find(app, a.campaign_id);
  if (mode === "test") {
    if (!(await canSend())) throw new Error('Thunderbird has not allowed background sending yet. Ask the user to click "Allow sending" ("Cho phép gửi thư" in Vietnamese) in step 4.');
    if (!app.settings.testAddress) throw new Error("No tester address in Mail Merge settings.");
  }
  await app.open(c, "send");
  const limit = clamp(a.count, 1, max, dflt);
  const result = await startRun(app, mode, { limit, onUpdate: () => app.view === "send" && app.render() });
  const run = app.run;
  return {
    mode, outcome: result.reason, done: run.done, failed: run.failed,
    delivered_to: mode === "test" ? app.settings.testAddress : "the sender's Drafts folder (not sent)",
    log: run.log.slice(0, limit).map((l) => ({ row: l.index + 1, recipient: l.email, event: mode === "draft" && l.type === "sent" ? "saved_draft" : l.type, error: l.error })),
    campaign: await summary(app, c),
  };
}

export function mcpHandlers(app) {
  return {
    list_campaigns: async () => Promise.all(app.campaigns.map((c) => summary(app, c))),

    get_campaign: async (a) => {
      const c = find(app, a.campaign_id);
      const s = await scoped(app, c);
      const compiled = compileTemplate(c, s.identity());
      const checks = checksFor(c);
      const n = clamp(a.rows, 0, 500, 20);
      const blockedRows = [];
      c.rows.forEach((_, i) => {
        if (blockedRows.length >= 20 || !["pending", "sending"].includes(c.states[i].status)) return;
        const m = buildRowMessage({ campaign: c, compiled, rowIndex: i, files: s.files, checks });
        if (m.blockers.length) blockedRows.push({ row: i + 1, email: c.rows[i].email, blockers: m.blockers });
      });
      return {
        ...(await summary(app, c)),
        subject: c.subject, markdown: c.markdown, columns: c.headers,
        default_cc: c.defaultCc, default_bcc: c.defaultBcc, append_signature: c.appendSignature,
        list_problems: c.listProblems || [], attachments_stored: s.files.map((f) => f.name),
        remaining_today: await remainingForIdentity(s),
        send_permission_granted: await canSend(),
        rows: c.rows.slice(0, n).map((r, i) => ({ row: i + 1, ...r, status: c.states[i].status, error: c.states[i].error || undefined })),
        blocked_rows: blockedRows,
      };
    },

    create_campaign: async (a) => {
      const c = newCampaign(app.settings);
      applyFields(app, c, a);
      app.campaigns.unshift(c);
      await commit(app, c, c.rows.length ? "content" : "recipients");
      return summary(app, c);
    },

    update_campaign: async (a) => {
      const c = find(app, a.campaign_id);
      if (app.run?.active && app.run.campaignId === c.id) notBusy(app);
      applyFields(app, c, a);
      await commit(app, c, app.current?.id === c.id ? app.view : "content");
      return summary(app, c);
    },

    preview_message: async (a) => {
      const c = find(app, a.campaign_id);
      const i = Number(a.row) - 1;
      if (!(i >= 0 && i < c.rows.length)) throw new Error(`Row must be 1 to ${c.rows.length}.`);
      const s = await scoped(app, c);
      const who = s.identity();
      const m = buildRowMessage({ campaign: c, compiled: compileTemplate(c, who), rowIndex: i, files: s.files, checks: checksFor(c) });
      return {
        row: i + 1, status: c.states[i].status,
        from: who ? `${who.name || ""} <${who.email}>`.trim() : null,
        to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, attachments: m.attachments.files,
        blockers: m.blockers, body: a.format === "html" ? m.html : htmlToText(m.html),
      };
    },

    save_drafts: (a) => runMode(app, a, "draft", 20, 3),
    send_test: (a) => runMode(app, a, "test", 3, 1),
  };
}
