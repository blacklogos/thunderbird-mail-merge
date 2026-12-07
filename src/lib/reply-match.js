// Matches incoming mail to rows we sent, for reply tracking.
// A message is a reply when its In-Reply-To or References header names the
// Message-ID we sent. Thunderbird returns header ids without angle brackets,
// raw headers keep them, so both sides are normalised.

const strip = (id) => String(id || "").trim().replace(/^<|>$/g, "").toLowerCase();

// All message ids named in In-Reply-To and References (raw header values).
export function referencedIds(headers) {
  const raw = [...(headers?.["in-reply-to"] || []), ...(headers?.references || [])].join(" ");
  return (raw.match(/<[^>]+>/g) || []).map(strip);
}

// index: Map(normalised sent Message-ID -> { campaignId, rowIndex }) built from each campaign's row states.
export function buildSentIndex(campaigns) {
  const index = new Map();
  for (const c of campaigns) {
    (c.states || []).forEach((r, rowIndex) => {
      if (r.headerMessageId && r.status !== "replied") index.set(strip(r.headerMessageId), { campaignId: c.id, rowIndex });
    });
  }
  return index;
}

// Returns the first sent row this message replies to, or null.
export function findRepliedRow(index, headers) {
  for (const id of referencedIds(headers)) {
    const hit = index.get(id);
    if (hit) return hit;
  }
  return null;
}
