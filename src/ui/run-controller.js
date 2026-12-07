// Wires the pure send loop (lib/send-run.js) to Thunderbird for three modes:
//   draft: real recipients, saved to Drafts instead of sent (dry run, not counted)
//   test:  first N rows sent to the tester's address, CC/BCC dropped
//   real:  every pending row, paced, counted against the daily cap
// The loop runs in this page; closing the Mail Merge tab pauses the run, and
// reopening resumes from the saved row states.

import { runSend } from "../lib/send-run.js";
import { remainingToday, bumpCounter, clampGap } from "../lib/send-limits.js";
import { compileTemplate, buildRowMessage, checksFor, toSendDetails } from "../lib/build-message.js";
import { loadCounter, saveCounter } from "../lib/campaign-store.js";
import { getFile } from "../lib/attachment-store.js";
import { sendNow, saveDraft, findSentCopy, ensureLocalSentFolder } from "../lib/tb-mail.js";
import { t } from "../lib/i18n.js";

// Rows that can go out right now (pending or interrupted, no blockers).
export function sendableRows(app) {
  const c = app.current;
  const compiled = compileTemplate(c, app.identity());
  const checks = checksFor(c);
  const msgs = c.rows.map((_, i) => buildRowMessage({ campaign: c, compiled, rowIndex: i, files: app.files, checks }));
  const open = (i) => ["pending", "sending"].includes(c.states[i].status);
  return {
    msgs,
    ready: msgs.filter((m) => open(m.rowIndex) && !m.blockers.length).map((m) => m.rowIndex),
    blocked: msgs.filter((m) => open(m.rowIndex) && m.blockers.length).map((m) => m.rowIndex),
  };
}

export async function startRun(app, mode, { limit = Infinity, onUpdate } = {}) {
  const c = app.current;
  const identity = app.identity();
  if (!identity) throw new Error(t("The campaign's sender is no longer in Thunderbird. Pick it again in the Content step."));
  const { ready } = sendableRows(app);
  const indexes = ready.slice(0, limit);
  if (!indexes.length) throw new Error(t("No rows are ready to send."));
  const testTo = mode === "test" ? app.settings.testAddress : null;
  const compiled = compileTemplate(c, identity);
  const checks = checksFor(c);
  // Test and draft runs never touch the campaign's real row states.
  const states = mode === "real" ? c.states : c.states.map(() => ({ status: "pending" }));
  let counter = await loadCounter(identity.id);
  const fcc = mode === "draft" ? null : await ensureLocalSentFolder();

  const run = app.run = {
    active: true, mode, total: indexes.length, done: 0, failed: 0, log: [],
    control: { paused: false, cancelled: false }, result: null, campaignId: c.id,
  };
  const note = (e) => {
    if (e.type === "sent" || e.type === "recovered") run.done++;
    if (e.type === "failed") run.failed++;
    if (e.type !== "sending") run.log.unshift({ ...e, email: c.rows[e.index]?.email, at: Date.now() });
    onUpdate?.();
  };

  const ctx = {
    indexes, states,
    prepare: async (i) => {
      const msg = buildRowMessage({ campaign: c, compiled, rowIndex: i, files: app.files, checks, test: testTo });
      if (msg.blockers.length) throw new Error(msg.blockers.join(" "));
      const details = await toSendDetails(msg, identity.id, (name) => getFile(c.id, name));
      if (fcc) details.overrideDefaultFccFolder = fcc;
      return details;
    },
    send: mode === "draft" ? async (d) => { await saveDraft(d); return {}; } : sendNow,
    findAlreadySent: async (i) => {
      const msg = buildRowMessage({ campaign: c, compiled, rowIndex: i, files: app.files, checks });
      return findSentCopy({ email: msg.to[0], subject: msg.subject, since: states[i].startedAt || Date.now() - 86400000 });
    },
    persist: async (i, patch) => {
      states[i] = { ...states[i], ...patch };
      if (mode === "real") await app.save();
    },
    budget: () => (mode === "draft" ? Infinity : remainingToday(counter, app.settings.dailyCap)),
    onSent: async () => {
      if (mode === "draft") return;
      counter = bumpCounter(counter);
      await saveCounter(identity.id, counter);
    },
    gapMs: mode === "draft" ? 0 : clampGap(app.settings.gapSeconds) * 1000,
    sleep: (ms) => new Promise((ok) => setTimeout(ok, ms)),
    now: () => Date.now(),
    control: run.control,
    onEvent: note,
  };

  try {
    run.result = await runSend(ctx);
  } catch (e) {
    run.result = { reason: "fatal", error: String(e?.message || e) };
  }
  run.active = false;
  if (mode === "test" && run.done > 0) {
    c.testSentAt = Date.now();
    await app.save();
  }
  onUpdate?.();
  return run.result;
}

export async function remainingForIdentity(app) {
  // No identity: nothing can be sent.
  const id = app.identity()?.id;
  return id ? remainingToday(await loadCounter(id), app.settings.dailyCap) : 0;
}
