// Step 4: dry run to Drafts, test send to self, then the gated real send.

import { el, field, toast, download } from "./dom.js";
import { startRun, sendableRows, remainingForIdentity } from "./run-controller.js";
import { scanReplies } from "../lib/reply-scan.js";
import { clampGap } from "../lib/send-limits.js";
import { canSend, requestSendPermission } from "../lib/tb-mail.js";
import { renderRunPanel } from "./run-panel.js";
import { t, dateLocale } from "../lib/i18n.js";

const count = (c, st) => c.states.filter((s) => s.status === st).length;

export async function renderSend(view, app) {
  const c = app.current;
  if (!c.rows.length) return view.append(el("p", { class: "empty" }, t("No recipients yet.")));
  const { ready, blocked } = sendableRows(app);
  const left = await remainingForIdentity(app);
  const n = Math.min(ready.length, left);
  const minutes = Math.ceil((n * clampGap(app.settings.gapSeconds)) / 60);
  const testFresh = c.testSentAt && c.testSentAt > c.templateEditedAt;
  const run = app.run?.campaignId === c.id ? app.run : null;
  const allowed = await canSend();
  // Send-only identities have no inbox in Thunderbird, so replies cannot be seen here.
  const sendOnly = app.isSendOnly();
  const busy = !!app.run?.active;
  const blockedSend = busy || !allowed;
  const refresh = () => app.view === "send" && app.render();

  const go = (mode, limit) => startRun(app, mode, { limit, onUpdate: refresh })
    .then((r) => {
      if (r.reason === "done") toast(mode === "draft" ? t("Saved drafts to Drafts.") : t("Done."), "ok");
      if (r.reason === "cap") toast(t("Daily limit reached. The rest goes out tomorrow."), "bad");
      if (r.reason === "fatal") toast(t("Stopped: {error}", { error: r.error }), "bad");
    })
    .catch((e) => toast(String(e?.message || e), "bad"));

  view.append(el("div", { class: "stats" },
    stat(t("Ready"), ready.length), stat(t("Need fixing"), blocked.length, blocked.length ? "bad" : ""),
    stat(t("Sent"), count(c, "sent") + count(c, "replied")), !sendOnly && stat(t("Replied"), count(c, "replied"), "ok"),
    stat(t("Failed"), count(c, "failed"), count(c, "failed") ? "bad" : ""), stat(t("Left to send today"), left)));

  if (!allowed) view.append(el("section", { class: "card warn" },
    el("h3", {}, t("Allow sending")),
    el("p", {}, t("Thunderbird needs your permission for the add-on to send in the background (no compose window). Click the button below, then accept the dialog in Thunderbird's main window. If you do not see it, click the main window.")),
    el("div", { class: "actions" }, el("button", { class: "primary", onclick: async () => {
      const ok = await requestSendPermission().catch(() => false);
      toast(ok ? t("Sending allowed.") : t("Permission not granted."), ok ? "ok" : "bad");
      app.render();
    } }, t("Allow sending")))));

  if (run) view.append(renderRunPanel(run, refresh));

  const sampleN = el("input", { type: "number", min: 1, max: 20, value: Math.min(3, ready.length || 1), class: "narrow" });
  view.append(el("section", { class: "card" },
    el("h3", {}, t("Check first")),
    el("p", { class: "hint" }, t("Save drafts: builds the real emails (recipients, CC, files) in the Drafts folder to open and check, nothing is sent. Test send: sends to "), el("strong", {}, app.settings.testAddress), t(", subject tagged [TEST → recipient], CC/BCC dropped.")),
    el("div", { class: "actions" }, field(t("Emails"), sampleN),
      el("button", { class: "ghost", disabled: busy || !ready.length, onclick: () => go("draft", Number(sampleN.value)) }, t("Save to Drafts")),
      el("button", { class: "ghost", disabled: blockedSend || !ready.length, onclick: () => go("test", Number(sampleN.value)) }, t("Send me a test"))),
    el("p", { class: testFresh ? "ok" : "muted" }, testFresh
      ? t("Test sent at {time}.", { time: new Date(c.testSentAt).toLocaleString(dateLocale()) })
      : c.testSentAt ? t("The content changed after the last test, send a test again.") : t("No test sent yet."))));

  const phrase = t("SEND {n}", { n });
  const confirm = el("input", { placeholder: phrase, autocomplete: "off", class: "confirm" });
  const startBtn = el("button", { class: "primary", disabled: true, onclick: () => {
    if (confirm.value.trim().toUpperCase() !== phrase) return;
    go("real");
  } }, t("Send {n} email{s}", { n }));
  confirm.oninput = () => { startBtn.disabled = blockedSend || !testFresh || !n || confirm.value.trim().toUpperCase() !== phrase; };

  view.append(el("section", { class: "card" },
    el("h3", {}, t("Real send")),
    el("p", {}, t("{n} email{s} from {from}, {gap} seconds apart, about {minutes} min. Keep the Mail Merge tab open while sending (switching to other tabs is fine).", { n, from: app.identity()?.email || t("(no sender chosen)"), gap: clampGap(app.settings.gapSeconds), minutes })),
    ready.length > left && el("p", { class: "bad" }, t("Only {left} emails left today. The other {rest} go out tomorrow.", { left, rest: ready.length - left })),
    blocked.length > 0 && el("p", { class: "bad" }, t("{n} row{s} with problems will not be sent (see the Preview step).", { n: blocked.length })),
    !testFresh && el("p", { class: "muted" }, t("Send a test with the current content before the real send.")),
    el("div", { class: "actions" }, field(t("Type \"{phrase}\" to confirm", { phrase }), confirm), startBtn)));

  view.append(el("section", { class: "card" },
    el("h3", {}, t("After sending")),
    el("div", { class: "actions" },
      el("button", { class: "ghost", disabled: busy || !count(c, "failed"), onclick: async () => {
        c.states.forEach((s) => { if (s.status === "failed") { s.status = "pending"; s.error = null; } });
        await app.save(); app.render();
      } }, t("Move failed rows back to pending")),
      !sendOnly && el("button", { class: "ghost", disabled: busy, onclick: async () => {
        const hits = await scanReplies(c);
        hits.forEach(({ rowIndex, repliedAt }) => Object.assign(c.states[rowIndex], { status: "replied", repliedAt }));
        await app.save(); toast(t("Found {n} new replies.", { n: hits.length }), "ok"); app.render();
      } }, t("Scan for replies")),
      el("button", { class: "ghost", onclick: () => download(t("{name}-results.csv", { name: c.name }), resultsCsv(c)) }, t("Download results (CSV)"))),
    sendOnly && el("p", { class: "hint" }, t("{email} is a send-only address: Thunderbird does not open its mailbox, so replies cannot be tracked here. Read replies on Gmail web.", { email: app.identity()?.email }))));
}

const stat = (label, value, tone) => el("div", { class: `stat ${tone || ""}` }, el("span", { class: "measured big" }, value), el("span", { class: "muted" }, label));

function resultsCsv(c) {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const lines = [["email", "status", "sent_at", "replied_at", "error"].join(",")];
  c.rows.forEach((r, i) => {
    const s = c.states[i];
    const t = (ms) => (ms ? new Date(ms).toISOString() : "");
    lines.push([r.email, s.status, t(s.sentAt), t(s.repliedAt), s.error].map(q).join(","));
  });
  return lines.join("\r\n");
}
