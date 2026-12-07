// Step 2: sender, subject, Markdown body, CC/BCC defaults, attachments.

import { el, field, toast } from "./dom.js";
import { storeFiles, listFiles } from "../lib/attachment-store.js";
import { splitList, RESERVED } from "../lib/recipient-checks.js";
import { compileTemplate, buildRowMessage, checksFor } from "../lib/build-message.js";
import { formatBytes } from "../lib/attachment-match.js";
import { emailFrame } from "./email-frame.js";
import { t } from "../lib/i18n.js";

let saveTimer = null;

export function renderContent(view, app) {
  const c = app.current;
  let lastFocus = null;
  const previewBox = el("div", { class: "live-preview" });

  const refreshPreview = () => {
    previewBox.replaceChildren();
    if (!c.rows.length) return previewBox.append(el("p", { class: "empty" }, t("Load recipients to see a preview.")));
    const msg = buildRowMessage({ campaign: c, compiled: compileTemplate(c, app.identity()), rowIndex: 0, files: app.files, checks: checksFor(c) });
    previewBox.append(el("p", { class: "hint" }, t("Row 1 · {email}", { email: msg.to[0] })), el("p", { class: "subject-line" }, msg.subject || t("(no subject yet)")), emailFrame(msg.html));
  };

  // Any edit to the message invalidates the last test send.
  const changed = () => {
    c.templateEditedAt = Date.now();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => { app.save(); refreshPreview(); }, 400);
  };

  const identity = el("select", { onchange: (e) => { c.identityId = e.target.value; changed(); app.render(); } },
    !app.identity() && el("option", { value: "", selected: true }, t("Choose a sender…")),
    app.identities.map((i) => el("option", { value: i.id, selected: i.id === app.identity()?.id }, app.identityLabel(i))));
  const subject = el("input", { value: c.subject, placeholder: t("Hello {{call_name}}, ..."), oninput: (e) => { c.subject = e.target.value; changed(); }, onfocus: (e) => { lastFocus = e.target; } });
  const body = el("textarea", { rows: 16, value: c.markdown, placeholder: t("Hello {{call_name}},\n\nYour message. **bold**, *italic*, [link](https://example.com), lines starting with - make a list."), oninput: (e) => { c.markdown = e.target.value; changed(); }, onfocus: (e) => { lastFocus = e.target; } });
  lastFocus = body;

  const insert = (name) => {
    const t = lastFocus, token = `{{${name}}}`;
    const at = t.selectionStart ?? t.value.length;
    t.value = t.value.slice(0, at) + token + t.value.slice(t.selectionEnd ?? at);
    t.dispatchEvent(new Event("input"));
    t.focus();
    t.selectionStart = t.selectionEnd = at + token.length;
  };
  const fields = c.headers.filter((h) => !RESERVED.includes(h) || h === "email");

  const cc = el("input", { value: c.defaultCc, oninput: (e) => { c.defaultCc = e.target.value; changed(); } });
  const bcc = el("input", { value: c.defaultBcc, oninput: (e) => { c.defaultBcc = e.target.value; changed(); } });
  const common = el("input", { value: (c.campaignFiles || []).join(" + "), placeholder: "brochure.pdf", oninput: (e) => { c.campaignFiles = splitList(e.target.value); changed(); } });
  const sig = el("input", { type: "checkbox", checked: c.appendSignature, onchange: (e) => { c.appendSignature = e.target.checked; changed(); } });

  const pick = async (e) => {
    const files = [...e.target.files].filter((f) => !f.name.startsWith("."));
    await storeFiles(c.id, files);
    app.files = await listFiles(c.id);
    toast(t("Saved {n} attachment file{s} for this campaign.", { n: app.files.length }), "ok");
    app.render();
  };
  const total = app.files.reduce((n, f) => n + f.size, 0);

  view.append(el("div", { class: "split" },
    el("div", { class: "editor" },
      field(t("Send from"), identity),
      field(t("Subject"), subject),
      el("div", { class: "chips", "aria-label": t("Insert field") }, fields.map((f) => el("button", { class: "chip-btn", onclick: () => insert(f) }, `{{${f}}}`))),
      field(t("Body (Markdown)"), body, t("Add :lower, :upper, :cap to change case, and |value for text to use when the cell is empty: {{honorific:lower|anh chị}}.")),
      el("div", { class: "row2" }, field(t("CC on every email"), cc), field(t("BCC on every email"), bcc)),
      el("label", { class: "check" }, sig, t(" Append the sender's signature")),
      el("fieldset", { class: "attach" }, el("legend", {}, t("Attachments")),
        el("div", { class: "row2" },
          field(t("Pick the folder with the files"), el("input", { type: "file", webkitdirectory: true, onchange: pick })),
          field(t("…or pick single files"), el("input", { type: "file", multiple: true, onchange: pick }))),
        el("p", { class: "hint" }, app.files.length ? t("{n} file{s} saved ({size}). Each row's attachments column is matched by file name.", { n: app.files.length, size: formatBytes(total) }) : t("No files yet. Each row's attachments column is matched by file name in this folder.")),
        field(t("Attach to every email"), common))),
    previewBox));
  refreshPreview();
}
