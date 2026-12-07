// Registers the Mail Merge space and records replies to messages we sent.
// The send loop itself runs in the Mail Merge page (an MV3 background is an
// event page that can be suspended between events, which would stall a run).

import { buildSentIndex, findRepliedRow } from "./lib/reply-match.js";
import { listCampaigns, recordReply } from "./lib/campaign-store.js";
import { headersOf } from "./lib/tb-mail.js";
import { mapLimit } from "./lib/map-limit.js";

// Space names must match ^[a-zA-Z0-9_]+$ (TB schema).
const SPACE = "mail_merge";

async function ensureSpace() {
  const [existing] = await browser.spaces.query({ name: SPACE });
  return existing || browser.spaces.create(SPACE, { url: "ui/merge.html" }, { title: "Mail Merge", defaultIcons: "icon.svg" });
}

browser.messages.onNewMailReceived.addListener(async (folder, list) => {
  try {
    const index = buildSentIndex(await listCampaigns());
    if (!index.size) return;
    await mapLimit(list.messages, 2, async (m) => {
      const hit = findRepliedRow(index, await headersOf(m.id).catch(() => ({})));
      if (!hit) return;
      const sent = [...index.entries()].find(([, v]) => v === hit)[0];
      await recordReply(sent, m.date ? new Date(m.date).getTime() : Date.now());
      // An open Mail Merge page refreshes at once; a closed one picks it up on load.
      browser.runtime.sendMessage({ type: "reply", messageId: sent }).catch(() => {});
    });
  } catch (e) {
    console.error("[mail-merge] reply tracking", e);
  }
});

let started = null;
function init() {
  started ??= ensureSpace().catch((e) => console.error("[mail-merge] space", e));
  return started;
}
browser.runtime.onStartup.addListener(init);
browser.runtime.onInstalled.addListener(init);
init();
