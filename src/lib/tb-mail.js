// Thin wrappers over the Thunderbird APIs this add-on uses.
// Sending is messages.sendMessage (TB 153+): no compose window, the identity's
// own SMTP server and stored Google sign-in.

import { withTimeout } from "./map-limit.js";
import { t } from "./i18n.js";

export async function listIdentities() {
  const accounts = await browser.accounts.list(false);
  return accounts.flatMap((a) => (a.identities || []).map((i) => ({
    id: i.id, email: i.email, name: i.name, label: i.label, account: a.name,
    signature: i.signature || "", signatureIsPlainText: !!i.signatureIsPlainText,
  }))).filter((i) => i.email);
}

// Thunderbird grants background sending only at runtime: the user approves a
// prompt in the main window (it may sit behind other windows until focused).
const SEND = { permissions: ["messages.send"] };
export const canSend = () => browser.permissions.contains(SEND);
export const requestSendPermission = () => browser.permissions.request(SEND);

// Sends one message now. Fails loudly when offline (no quiet Outbox queueing).
export async function sendNow(details) {
  if (!browser.messages.sendMessage) throw new Error(t("Sending is not allowed yet (click \"Allow sending\" in the Send step)."));
  const res = await withTimeout(browser.messages.sendMessage(details, { mode: "sendNow" }), 120000);
  return { headerMessageId: res?.headerMessageId || null };
}

// Campaign mail is filed in "Local Folders/Mail Merge Sent": works for send-only
// identities (no mailbox of their own), keeps campaigns out of personal Sent
// folders, and is where the no-resend check looks after a crash.
export const LOCAL_SENT = "Mail Merge Sent";
export async function ensureLocalSentFolder() {
  const local = (await browser.accounts.list(false)).find((a) => a.type === "local" || a.type === "none");
  if (!local) return null;
  const subs = await browser.folders.getSubFolders(local.rootFolder.id, false);
  return subs.find((f) => f.name === LOCAL_SENT) || browser.folders.create(local.rootFolder.id, LOCAL_SENT);
}

// Send-only identities made by this add-on (Experiment API, see experiments/send-only).
export const listSendOnly = () => browser.sendOnly.list();
export const createSendOnly = (email, name) => browser.sendOnly.create(email, name);
export const removeSendOnly = (identityId) => browser.sendOnly.remove(identityId);

// Dry run: the same message saved to the identity's Drafts folder.
export const saveDraft = (details) => withTimeout(browser.messages.saveMessage(details, { mode: "draft" }), 60000);

// Every page of a messages.query result.
export async function queryAll(queryInfo, max = 500) {
  let page = await browser.messages.query(queryInfo);
  const out = [...page.messages];
  while (page.id && out.length < max) {
    page = await browser.messages.continueList(page.id);
    out.push(...page.messages);
  }
  return out;
}

// Crash recovery: a message we sent to `email` with this subject since `since`.
export async function findSentCopy({ email, subject, since }) {
  const found = await queryAll({ fromMe: true, recipients: email, fromDate: new Date(since - 60000) }, 50);
  const hit = found.find((m) => (m.subject || "").trim() === subject.trim());
  return hit?.headerMessageId || null;
}

// Raw headers of a message (lowercased names -> [values]).
export async function headersOf(messageId) {
  const full = await withTimeout(browser.messages.getFull(messageId, { decodeContent: false }), 30000);
  return full?.headers || {};
}
