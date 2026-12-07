// Row checks run before preview and before every send.
// Reserved columns: email (required), cc, bcc, attachments. Several values in one
// cell are joined with "+" (a comma would break naive CSV tools further upstream).
import { t } from "./i18n.js";

export const RESERVED = ["email", "cc", "bcc", "attachments"];
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/i;
const HONORIFICS = ["anh", "chị"];

export const isEmail = (s) => EMAIL.test(String(s).trim());

// "a@x.com + b@y.com" -> ["a@x.com", "b@y.com"]; also accepts ";" for pasted lists.
export const splitList = (cell) => String(cell ?? "").split(/[+;]/).map((s) => s.trim()).filter(Boolean);

// Campaign defaults first, then the row's own cells, without duplicates
// and without the main recipient.
export function mergeAddressLists(defaults, cell, exclude = "") {
  const seen = new Set([exclude.toLowerCase()]);
  const out = [];
  for (const a of [...splitList(defaults), ...splitList(cell)]) {
    const k = a.toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(a); }
  }
  return out;
}

// Returns an array of { index, issues: [string] } for every row, in order.
export function checkRows(rows, headers) {
  const counts = new Map();
  for (const r of rows) {
    const k = String(r.email || "").trim().toLowerCase();
    if (k) counts.set(k, (counts.get(k) || 0) + 1);
  }
  const hasHonorific = headers.includes("honorific");
  return rows.map((r, index) => {
    const issues = [];
    const email = String(r.email || "").trim();
    if (!email) issues.push(t("Missing email."));
    else if (!isEmail(email)) issues.push(t("Invalid email: {email}", { email }));
    else if (counts.get(email.toLowerCase()) > 1) issues.push(t("Email repeats another row."));
    for (const col of ["cc", "bcc"]) {
      for (const a of splitList(r[col])) if (!isEmail(a)) issues.push(t("Invalid {col}: {addr}", { col: col.toUpperCase(), addr: a }));
    }
    if (hasHonorific && !HONORIFICS.includes(String(r.honorific || "").trim().toLocaleLowerCase("vi"))) {
      issues.push(t("Honorific must be Anh or Chị (now \"{value}\").", { value: r.honorific || "" }));
    }
    return { index, issues };
  });
}
