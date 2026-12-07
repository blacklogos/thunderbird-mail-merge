// Matches the "attachments" column (file names joined with "+") against the
// files in the folder the user picked. Matching is by file name only,
// case-insensitive, so "Bao-gia.PDF" in the sheet finds "bao-gia.pdf" on disk.

import { splitList } from "./recipient-checks.js";

export const GMAIL_LIMIT_BYTES = 25 * 1024 * 1024;
export const WARN_BYTES = 20 * 1024 * 1024; // base64 adds about a third on the wire

// available: [{ name, size }] of the files in the picked folder.
// Returns { files: [name], missing: [name], bytes } for one row.
export function resolveRowAttachments(row, campaignFiles, available) {
  const byName = new Map(available.map((f) => [f.name.toLowerCase(), f]));
  const wanted = [...campaignFiles, ...splitList(row.attachments)];
  const files = [], missing = [];
  let bytes = 0;
  for (const name of wanted) {
    const f = byName.get(name.toLowerCase());
    if (!f) { missing.push(name); continue; }
    if (files.includes(f.name)) continue;
    files.push(f.name);
    bytes += f.size;
  }
  return { files, missing, bytes };
}

export const formatBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
