// Move a campaign to another laptop: one JSON file with the list, content, row
// states and attachment files (base64). Pure functions, so the rules below are
// unit-tested.
//
// Rules on import:
// - The sender is matched by email address, never by Thunderbird's identity id
//   (ids differ per profile). No match means no sender: sending stays blocked.
// - The test send does not carry over: the new machine must send its own test.
// - Rows already sent stay sent, so the new machine never resends them.
// - Rows caught mid-send ("sending") become failed with a note: only the old
//   machine's Sent folder can tell whether they went out.
import { t } from "./i18n.js";

export const FORMAT = "mail-merge-campaign";
export const VERSION = 1;
export const FILE_SUFFIX = ".mailmerge.json";


export function exportCampaign(campaign, senderEmail, files, now = Date.now()) {
  const { identityId, ...rest } = campaign;
  return { format: FORMAT, version: VERSION, exportedAt: now, senderEmail: senderEmail || null, campaign: rest, files };
}

/**
 * Returns { campaign, files, warnings }. Throws on a file that is not an export.
 * identities: [{id, email}] on this machine.
 */
export function importCampaign(data, identities, now = Date.now()) {
  if (data?.format !== FORMAT || !data.campaign) throw new Error(t("This file is not a Mail Merge campaign."));
  if (data.version > VERSION) throw new Error(t("This file comes from a newer Mail Merge. Update the add-on first."));
  const src = data.campaign;
  const warnings = [];

  const sender = String(data.senderEmail || "").toLowerCase();
  const match = identities.find((i) => i.email?.toLowerCase() === sender);
  if (!match) warnings.push(sender
    ? t("This machine has no sender {email}. Add it in Settings (Send-only addresses), then pick it in the Content step.", { email: data.senderEmail })
    : t("The file has no sender. Pick one in the Content step."));

  let unsure = 0;
  const states = (src.states || []).map((s) => {
    if (s?.status !== "sending") return { ...s };
    unsure++;
    return { ...s, status: "failed", error: t("Was mid-send when exported: check Sent on the old machine before sending this row again.") };
  });
  if (unsure) warnings.push(t("{n} row{s} mid-send at export, now Failed. Check Sent on the old machine.", { n: unsure }));

  const sent = states.filter((s) => s.status === "sent" || s.status === "replied").length;
  if (sent) warnings.push(t("{n} row{s} already sent on the old machine, not sent again.", { n: sent }));

  const campaign = {
    ...src,
    id: `c${now.toString(36)}`,
    identityId: match?.id || null,
    states,
    testSentAt: null,
    templateEditedAt: now,
    createdAt: src.createdAt || now,
    updatedAt: now,
  };
  return { campaign, files: data.files || [], warnings };
}

// Blob <-> base64, in chunks so large PDFs do not overflow the call stack.
export async function blobToBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function base64ToFile(b64, name, type) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new File([bytes], name, { type: type || "application/octet-stream" });
}

export const exportFileName = (campaign) =>
  `${String(campaign.name || "chien-dich").replace(/[\\/:*?"<>|]+/g, "-").trim()}${FILE_SUFFIX}`;
