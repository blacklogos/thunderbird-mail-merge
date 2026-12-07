// Renders merged email HTML in a sandboxed iframe (no scripts, no same-origin),
// so the preview looks like the mail client and cannot touch the page.
import { el } from "./dom.js";
import { t } from "../lib/i18n.js";

export function emailFrame(html) {
  return el("iframe", {
    class: "email-frame", sandbox: "", title: t("Email preview"),
    srcdoc: `<!doctype html><meta charset="utf-8"><body style="margin:16px;background:#fff">${html}</body>`,
  });
}
