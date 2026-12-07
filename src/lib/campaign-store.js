// Campaigns, settings and the daily counter in storage.local.
// Only the Mail Merge page writes campaigns (one writer, no races). The
// background script records replies under separate "reply:<id>" keys, which
// the page folds into the row states.
import { t } from "./i18n.js";

const S = () => browser.storage.local;
const INDEX = "campaigns";

export const DEFAULT_SETTINGS = {
  identityId: null, dailyCap: 1500, gapSeconds: 5, testAddress: "",
  defaultCc: "", defaultBcc: "", appendSignature: true, setupDone: false, lang: "en",
};

export async function loadSettings() {
  const { settings } = await S().get("settings");
  return { ...DEFAULT_SETTINGS, ...(settings || {}) };
}
export const saveSettings = (settings) => S().set({ settings });

export function newCampaign(settings) {
  const now = Date.now();
  return {
    id: `c${now.toString(36)}`, name: t("New campaign"), createdAt: now, updatedAt: now,
    identityId: settings.identityId, subject: "", markdown: "",
    headers: [], rows: [], states: [], listProblems: [],
    defaultCc: settings.defaultCc, defaultBcc: settings.defaultBcc,
    campaignFiles: [], appendSignature: settings.appendSignature,
    templateEditedAt: now, testSentAt: null,
  };
}

export async function listCampaigns() {
  const { [INDEX]: ids = [] } = await S().get(INDEX);
  const got = await S().get(ids.map((id) => `campaign:${id}`));
  return ids.map((id) => got[`campaign:${id}`]).filter(Boolean).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveCampaign(c) {
  c.updatedAt = Date.now();
  const { [INDEX]: ids = [] } = await S().get(INDEX);
  const patch = { [`campaign:${c.id}`]: c };
  if (!ids.includes(c.id)) patch[INDEX] = [...ids, c.id];
  await S().set(patch);
}

export async function deleteCampaign(id) {
  const { [INDEX]: ids = [] } = await S().get(INDEX);
  await S().set({ [INDEX]: ids.filter((x) => x !== id) });
  await S().remove(`campaign:${id}`);
}

// Daily counter per identity: { day, count }.
export async function loadCounter(identityId) {
  const key = `counter:${identityId}`;
  return (await S().get(key))[key] || null;
}
export const saveCounter = (identityId, counter) => S().set({ [`counter:${identityId}`]: counter });

// Replies recorded by the background script: { normalisedMessageId: repliedAt }.
export async function loadReplies() {
  const all = await S().get(null);
  const out = {};
  for (const [k, v] of Object.entries(all)) if (k.startsWith("reply:")) out[k.slice(6)] = v;
  return out;
}
export const recordReply = (messageId, at) => S().set({ [`reply:${messageId.replace(/^<|>$/g, "").toLowerCase()}`]: at });
