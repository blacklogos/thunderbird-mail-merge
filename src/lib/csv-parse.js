// CSV/TSV parsing for recipient lists (RFC 4180: quoted fields, "" escapes,
// commas and line breaks inside quotes, CRLF, UTF-8 BOM).
// A paste from Google Sheets arrives tab-separated, so the delimiter is detected.

import { t } from "./i18n.js";

const DELIMITERS = [",", "\t", ";"];

// Picks the delimiter that appears most often in the header line (outside quotes).
export function detectDelimiter(text) {
  const firstLine = text.split(/\r?\n/, 1)[0] || "";
  let best = ",", bestCount = 0;
  for (const d of DELIMITERS) {
    let count = 0, quoted = false;
    for (const ch of firstLine) {
      if (ch === '"') quoted = !quoted;
      else if (ch === d && !quoted) count++;
    }
    if (count > bestCount) { best = d; bestCount = count; }
  }
  return best;
}

// Returns an array of records (arrays of strings). Blank lines are dropped.
export function parseRecords(text, delimiter = detectDelimiter(text)) {
  const src = text.replace(/^﻿/, "");
  const records = [];
  let record = [], field = "", quoted = false, i = 0;
  const endField = () => { record.push(field); field = ""; };
  const endRecord = () => {
    endField();
    if (record.some((f) => f.trim() !== "")) records.push(record);
    record = [];
  };
  while (i < src.length) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (ch === '"') { quoted = false; i++; continue; }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === "") { quoted = true; i++; continue; }
    if (ch === delimiter) { endField(); i++; continue; }
    if (ch === "\r" && src[i + 1] === "\n") { endRecord(); i += 2; continue; }
    if (ch === "\n" || ch === "\r") { endRecord(); i++; continue; }
    field += ch; i++;
  }
  if (field !== "" || record.length) endRecord();
  return records;
}

// Header names become field keys: trimmed, lowercased, spaces and dashes to "_".
// "E-mail" and "Email Address" both map to "email".
export function normalizeHeader(h) {
  const key = h.trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (/^e_?mail(_address)?$/.test(key)) return "email";
  return key;
}

// Parses a whole list: first record is the header row.
// Returns { headers, rows: [{field: value}], problems: [string] }.
export function parseRecipientList(text) {
  const records = parseRecords(text);
  if (!records.length) return { headers: [], rows: [], problems: [t("The list is empty.")] };
  const headers = records[0].map(normalizeHeader);
  const problems = [];
  const seen = new Set();
  headers.forEach((h, i) => {
    if (!h) problems.push(t("Column {n} has no name.", { n: i + 1 }));
    else if (seen.has(h)) problems.push(t("Column \"{name}\" appears twice.", { name: h }));
    seen.add(h);
  });
  if (!headers.includes("email")) problems.push(t("Missing column \"email\"."));
  const rows = records.slice(1).map((rec, n) => {
    if (rec.length > headers.length) problems.push(t("Line {line} has {cells} cells, more than the {cols} columns (a comma outside quotes?).", { line: n + 2, cells: rec.length, cols: headers.length }));
    const row = {};
    headers.forEach((h, i) => { row[h] = (rec[i] ?? "").trim(); });
    return row;
  });
  return { headers, rows, problems };
}
