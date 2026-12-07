// Step 1: load the list (CSV file or a paste from Google Sheets), see problems per row.

import { el, field, toast, download } from "./dom.js";
import { parseRecipientList } from "../lib/csv-parse.js";
import { checkRows } from "../lib/recipient-checks.js";
import { statusChip } from "./status-chip.js";
import { t } from "../lib/i18n.js";

const SAMPLE = [
  "email,honorific,call_name,company_name,cc,attachments",
  "nguyenvana@example.com,Anh,Văn A,Công ty ABC,,bao-gia-abc.pdf",
  "tranthib@example.com,Chị,Bích,Công ty XYZ,sales@example.com,",
].join("\r\n");

// Re-importing keeps what already happened to an address (sent, replied, skipped).
export function carryStates(oldRows, oldStates, newRows) {
  const byEmail = new Map(oldRows.map((r, i) => [String(r.email || "").toLowerCase(), oldStates[i]]));
  return newRows.map((r) => {
    const prev = byEmail.get(String(r.email || "").toLowerCase());
    return prev && prev.status !== "failed" ? prev : { status: "pending" };
  });
}

export function renderRecipients(view, app) {
  const c = app.current;
  const paste = el("textarea", { rows: 5, placeholder: t("Paste a table from Google Sheets (with a header row) or CSV text") });

  async function load(text) {
    const parsed = parseRecipientList(text);
    if (!parsed.rows.length) return toast(parsed.problems[0] || t("No rows could be read."), "bad");
    c.states = carryStates(c.rows, c.states, parsed.rows);
    c.headers = parsed.headers;
    c.rows = parsed.rows;
    c.listProblems = parsed.problems;
    await app.save();
    toast(t("Loaded {n} recipient{s}.", { n: parsed.rows.length }), "ok");
    app.render();
  }

  const file = el("input", { type: "file", accept: ".csv,.tsv,.txt,text/csv", onchange: async (e) => {
    const f = e.target.files[0];
    if (f) await load(await f.text());
  } });

  view.append(el("div", { class: "toolbar" },
    field(t("CSV file"), file),
    el("div", { class: "paste" }, paste, el("button", { class: "ghost", onclick: () => paste.value.trim() && load(paste.value) }, t("Load from paste"))),
    el("button", { class: "ghost", onclick: () => download(t("sample-list.csv"), SAMPLE) }, t("Download sample CSV"))));

  view.append(el("p", { class: "hint" },
    t("Required column: email. Special columns: cc, bcc, attachments (join several values with +). "),
    t("Every other column can be used in the email as {{column_name}}. Reloading the list keeps the sent status of each address.")));

  for (const p of c.listProblems || []) view.append(el("p", { class: "error" }, p));
  if (!c.rows.length) return view.append(el("p", { class: "empty" }, t("No recipients yet.")));

  const checks = checkRows(c.rows, c.headers);
  const bad = checks.filter((x) => x.issues.length).length;
  const cols = c.headers.filter((h) => h !== "email").slice(0, 5);
  view.append(el("p", { class: "summary" },
    el("strong", {}, t("{n} recipient{s}", { n: c.rows.length })), bad ? el("span", { class: "bad" }, t(" · {n} row{s} to fix", { n: bad })) : t(" · no problems")));

  const toggleSkip = async (i) => {
    const s = c.states[i];
    if (s.status === "pending" || s.status === "failed") s.status = "skipped";
    else if (s.status === "skipped") s.status = "pending";
    await app.save();
    app.render();
  };

  view.append(el("div", { class: "table-wrap" }, el("table", {},
    el("thead", {}, el("tr", {}, el("th", {}, "#"), el("th", {}, t("Status")), el("th", {}, "email"), cols.map((h) => el("th", {}, h)), el("th", {}, t("Problems")), el("th", {}))),
    el("tbody", {}, c.rows.map((r, i) => el("tr", { class: checks[i].issues.length ? "has-issue" : "" },
      el("td", { class: "num" }, i + 1),
      el("td", {}, statusChip(c.states[i])),
      el("td", {}, r.email),
      cols.map((h) => el("td", {}, r[h])),
      el("td", { class: "issues" }, checks[i].issues.join(" ")),
      el("td", {}, ["pending", "skipped", "failed"].includes(c.states[i].status) &&
        el("button", { class: "link", onclick: () => toggleSkip(i) }, c.states[i].status === "skipped" ? t("Include") : t("Skip")))))))));
}
