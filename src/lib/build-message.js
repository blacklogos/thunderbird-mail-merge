// One row -> one ready message. Shared by the preview and the send loop so what
// the user reviews is exactly what goes out.

import { mergeRow } from "./merge-template.js";
import { markdownToEmailHtml, appendSignature } from "./markdown-email.js";
import { checkRows, mergeAddressLists } from "./recipient-checks.js";
import { resolveRowAttachments, GMAIL_LIMIT_BYTES } from "./attachment-match.js";
import { t } from "./i18n.js";

// Rendered once per template edit, then filled per row.
export function compileTemplate(campaign, identity) {
  let html = markdownToEmailHtml(campaign.markdown);
  if (campaign.appendSignature && identity) html = appendSignature(html, identity.signature, identity.signatureIsPlainText);
  return { subject: campaign.subject, htmlTemplate: html, identityOk: !!identity };
}

/**
 * Everything about one row: recipients, merged content, attachments, and the
 * reasons it cannot be sent (`blockers`, empty when it is good to go).
 * opts.test = test address: To becomes the tester, CC/BCC dropped, subject tagged.
 */
export function buildRowMessage({ campaign, compiled, rowIndex, files, checks, test }) {
  const row = campaign.rows[rowIndex];
  const merged = mergeRow(compiled, row);
  const email = String(row.email || "").trim();
  const att = resolveRowAttachments(row, campaign.campaignFiles || [], files);
  const blockers = [...(checks?.[rowIndex]?.issues || [])];
  if (!compiled.identityOk) blockers.push(t("No sender chosen (or the sender was removed from Thunderbird)."));
  if (!merged.subject) blockers.push(t("Subject is empty."));
  if (merged.unresolved.length) blockers.push(t("Fields with no value: {fields}", { fields: merged.unresolved.join(", ") }));
  if (att.missing.length) blockers.push(t("Missing attachments: {files}", { files: att.missing.join(", ") }));
  if (att.bytes > GMAIL_LIMIT_BYTES) blockers.push(t("Attachments exceed 25 MB, Gmail will refuse them."));
  return {
    rowIndex,
    to: test ? [test] : [email],
    cc: test ? [] : mergeAddressLists(campaign.defaultCc, row.cc, email),
    bcc: test ? [] : mergeAddressLists(campaign.defaultBcc, row.bcc, email),
    subject: test ? `[TEST → ${email}] ${merged.subject}` : merged.subject,
    html: merged.html,
    attachments: att,
    blockers,
  };
}

export const checksFor = (campaign) => checkRows(campaign.rows, campaign.headers);

// Thunderbird NewMessageDetails. `getFile(name)` returns the stored File.
export async function toSendDetails(msg, identityId, getFile) {
  const attachments = [];
  for (const name of msg.attachments.files) {
    const file = await getFile(name);
    if (!file) throw new Error(t("Cannot read file {name}. Pick the attachment folder again.", { name }));
    attachments.push({ file, name });
  }
  return {
    identityId, to: msg.to, cc: msg.cc, bcc: msg.bcc, subject: msg.subject,
    body: msg.html, deliveryFormat: "both", attachments,
  };
}
