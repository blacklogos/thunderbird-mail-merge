// Step 3: page through every row exactly as it will be sent, with blockers.

import { el } from "./dom.js";
import { compileTemplate, buildRowMessage, checksFor } from "../lib/build-message.js";
import { formatBytes, WARN_BYTES } from "../lib/attachment-match.js";
import { emailFrame } from "./email-frame.js";
import { statusChip } from "./status-chip.js";
import { t } from "../lib/i18n.js";

let cursor = 0;

export function renderPreview(view, app) {
  const c = app.current;
  if (!c.rows.length) return view.append(el("p", { class: "empty" }, t("No recipients yet.")));
  const compiled = compileTemplate(c, app.identity());
  const checks = checksFor(c);
  const all = c.rows.map((_, i) => buildRowMessage({ campaign: c, compiled, rowIndex: i, files: app.files, checks }));
  const blocked = all.filter((m) => m.blockers.length && c.states[m.rowIndex].status === "pending");
  cursor = Math.min(cursor, c.rows.length - 1);
  const m = all[cursor];
  const go = (i) => { cursor = (i + c.rows.length) % c.rows.length; app.render(); };

  view.append(el("div", { class: "preview-head" },
    el("button", { class: "ghost", onclick: () => go(cursor - 1) }, t("← Previous")),
    el("select", { onchange: (e) => go(Number(e.target.value)) }, c.rows.map((r, i) =>
      el("option", { value: i, selected: i === cursor }, `${i + 1}. ${r.email}${all[i].blockers.length ? "  ⚠" : ""}`))),
    el("button", { class: "ghost", onclick: () => go(cursor + 1) }, t("Next →")),
    statusChip(c.states[cursor]),
    blocked.length
      ? el("button", { class: "link bad", onclick: () => go(blocked[0].rowIndex) }, t("{n} row{s} cannot be sent, show the first", { n: blocked.length }))
      : el("span", { class: "ok" }, t("Every pending row is valid"))));

  view.append(el("dl", { class: "envelope" },
    el("dt", {}, t("From")), el("dd", { class: app.identity() ? "" : "bad" }, app.identity() ? `${app.identity().name || ""} <${app.identity().email}>` : t("No sender chosen")),
    el("dt", {}, t("To")), el("dd", {}, m.to.join(", ")),
    m.cc.length > 0 && [el("dt", {}, "CC"), el("dd", {}, m.cc.join(", "))],
    m.bcc.length > 0 && [el("dt", {}, "BCC"), el("dd", {}, m.bcc.join(", "))],
    el("dt", {}, t("Subject")), el("dd", { class: "subject-line" }, m.subject),
    m.attachments.files.length > 0 && [el("dt", {}, t("Attachments")),
      el("dd", { class: m.attachments.bytes > WARN_BYTES ? "bad" : "" }, `${m.attachments.files.join(", ")} (${formatBytes(m.attachments.bytes)})`)]));

  for (const b of m.blockers) view.append(el("p", { class: "error" }, b));
  view.append(emailFrame(m.html));
}
