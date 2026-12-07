// Catch-up for replies that arrived while Thunderbird was closed: for each sent
// row, look at mail from that address since the send and check its headers.

import { queryAll, headersOf } from "./tb-mail.js";
import { referencedIds } from "./reply-match.js";
import { mapLimit } from "./map-limit.js";

const norm = (id) => String(id || "").replace(/^<|>$/g, "").toLowerCase();

// Returns [{ rowIndex, repliedAt }] for rows that have a reply.
export async function scanReplies(campaign) {
  const targets = campaign.states
    .map((s, rowIndex) => ({ s, rowIndex }))
    .filter(({ s }) => s.status === "sent" && s.headerMessageId);
  const found = await mapLimit(targets, 2, async ({ s, rowIndex }) => {
    const email = campaign.rows[rowIndex].email;
    const mails = await queryAll({ author: email, fromDate: new Date(s.sentAt - 60000) }, 50).catch(() => []);
    for (const m of mails) {
      const ids = referencedIds(await headersOf(m.id).catch(() => ({})));
      if (ids.includes(norm(s.headerMessageId))) return { rowIndex, repliedAt: new Date(m.date).getTime() || Date.now() };
    }
    return null;
  });
  return found.filter(Boolean);
}
