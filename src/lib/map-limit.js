// Runs fn over items with at most `limit` in flight, keeping the input order.
// Thunderbird's IMAP code fails reads ("Error reading message N") when a dozen
// fetches hit one connection at once; two at a time is reliable.

import { t } from "./i18n.js";

export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

// Rejects when p takes longer than ms (a stuck IMAP read never settles on its own).
export const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error(t("timed out after {s} s", { s: ms / 1000 }))), ms))]);
