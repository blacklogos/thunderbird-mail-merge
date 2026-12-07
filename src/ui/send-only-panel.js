// Settings panel: add or remove send-only addresses (e.g. marketing@).
// Each one gets its own smtp.gmail.com server with Google sign-in, and its
// inbox is never opened in Thunderbird, so no mail is downloaded.

import { el, field, toast } from "./dom.js";
import { createSendOnly, removeSendOnly } from "../lib/tb-mail.js";
import { isEmail } from "../lib/recipient-checks.js";
import { t } from "../lib/i18n.js";

export function renderSendOnlyPanel(app, onChange) {
  const email = el("input", { type: "email", placeholder: "marketing@example.com" });
  const name = el("input", { placeholder: "Acme Marketing" });
  const mine = app.identities.filter((i) => app.sendOnly.has(i.id));

  async function add() {
    if (!isEmail(email.value)) return toast(t("Invalid address."), "bad");
    try {
      const made = await createSendOnly(email.value.trim(), name.value.trim());
      toast(t("Added {email}. On the first send Thunderbird opens the Google sign-in: sign in as {email}.", { email: made.email }), "ok");
      await onChange(made.identityId);
    } catch (e) {
      toast(t(String(e?.message || e)), "bad");
    }
  }

  async function remove(id, btn) {
    if (!btn.dataset.armed) { btn.dataset.armed = "1"; btn.textContent = t("Click again to remove"); return; }
    await removeSendOnly(id).catch((e) => toast(t(String(e?.message || e)), "bad"));
    await onChange(null);
  }

  return el("fieldset", { class: "attach send-only" },
    el("legend", {}, t("Send-only addresses")),
    el("p", { class: "hint" },
      t("For shared mailboxes that get a lot of mail (marketing@, info@): Thunderbird only sends from this address and downloads nothing. "),
      t("The address must be a Google Workspace account with its own sign-in. Sent mail stays in that address's Sent on Gmail web; read customer replies on Gmail web.")),
    mine.length > 0 && el("ul", { class: "send-only-list" }, mine.map((i) => el("li", {},
      el("span", {}, `${i.name || ""} <${i.email}>`),
      el("button", { class: "link bad", onclick: (e) => remove(i.id, e.currentTarget) }, t("Remove"))))),
    el("div", { class: "row2" }, field(t("Address"), email), field(t("Display name"), name)),
    el("div", { class: "actions" }, el("button", { class: "ghost", onclick: add }, t("Add send-only address"))));
}
