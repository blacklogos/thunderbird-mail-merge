// Settings, shown as the first-run setup until saved once.

import { el, field, toast } from "./dom.js";
import { saveSettings, newCampaign } from "../lib/campaign-store.js";
import { defaultDailyCap, clampGap, GAP_MIN_S, GAP_MAX_S } from "../lib/send-limits.js";
import { isEmail, splitList } from "../lib/recipient-checks.js";
import { renderSendOnlyPanel } from "./send-only-panel.js";
import { listIdentities, listSendOnly } from "../lib/tb-mail.js";
import { t, LANGS, getLang } from "../lib/i18n.js";

export function renderSettings(main, app) {
  const s = { ...app.settings };
  const first = !s.setupDone;
  const ids = app.identities;
  if (!s.identityId && ids[0]) s.identityId = ids[0].id;
  if (!s.testAddress && ids[0]) s.testAddress = ids.find((i) => i.id === s.identityId)?.email || "";
  if (first) s.dailyCap = defaultDailyCap(ids.find((i) => i.id === s.identityId)?.email);

  const cap = el("input", { type: "number", min: 1, max: 2000, value: s.dailyCap });
  // Picking another identity on first run also resets the cap and test address to fit it.
  const identity = el("select", { onchange: (e) => {
    s.identityId = e.target.value;
    if (!first) return;
    const email = ids.find((i) => i.id === s.identityId)?.email;
    cap.value = defaultDailyCap(email);
    test.value = email || test.value;
  } }, ids.map((i) => el("option", { value: i.id, selected: i.id === s.identityId }, app.identityLabel(i))));
  const gap = el("input", { type: "number", min: GAP_MIN_S, max: GAP_MAX_S, value: s.gapSeconds });
  const test = el("input", { type: "email", value: s.testAddress, placeholder: "you@example.com" });
  const cc = el("input", { value: s.defaultCc, placeholder: "a@example.com + b@example.com" });
  const bcc = el("input", { value: s.defaultBcc, placeholder: "marketing@example.com" });
  const sig = el("input", { type: "checkbox", checked: s.appendSignature });
  // Applies at once (no Save needed), so the rest of this screen redraws in the new language.
  const lang = el("select", { onchange: (e) => app.setLang(e.target.value) },
    LANGS.map(([code, label]) => el("option", { value: code, selected: code === getLang() }, label)));

  async function submit() {
    const bad = [...splitList(cc.value), ...splitList(bcc.value)].filter((a) => !isEmail(a));
    if (!isEmail(test.value)) return toast(t("The test address is not valid."), "bad");
    if (bad.length) return toast(t("Invalid addresses: {list}", { list: bad.join(", ") }), "bad");
    Object.assign(s, {
      dailyCap: Math.min(2000, Math.max(1, Number(cap.value) || 1500)), gapSeconds: clampGap(gap.value),
      testAddress: test.value.trim(), defaultCc: cc.value.trim(), defaultBcc: bcc.value.trim(),
      appendSignature: sig.checked, setupDone: true, lang: getLang(),
    });
    await saveSettings(s);
    app.settings = s;
    toast(t("Settings saved."), "ok");
    if (!app.current) {
      const c = newCampaign(s);
      app.campaigns.unshift(c);
      await app.open(c);
      await app.save();
    } else app.go("recipients");
  }

  main.append(el("div", { class: "settings" },
    el("h2", {}, first ? t("First-time setup") : t("Settings")),
    first && el("p", { class: "lead muted" },
      t("Mail Merge sends from the Gmail/Workspace account you already added to Thunderbird. "),
      t("Thunderbird asks for permission to send mail for you without a compose window: it sends one email at a time, spaced out, and you can review each in the Activity Manager (Tools → Activity Manager).")),
    ids.length ? null : el("p", { class: "error" }, t("Thunderbird has no mail account yet. Add a Gmail account first.")),
    field(t("Language"), lang),
    renderSendOnlyPanel(app, async (newId) => {
      app.identities = await listIdentities();
      app.sendOnly = new Set((await listSendOnly()).map((x) => x.identityId));
      if (newId) {
        app.settings.identityId = newId;
        if (!app.settings.testAddress) app.settings.testAddress = app.identities.find((i) => i.id === newId)?.email || "";
        await saveSettings(app.settings);
      }
      app.go("settings");
    }),
    field(t("Send from (default)"), identity),
    field(t("Daily limit"), cap, t("Workspace allows about 2000 emails a day, personal Gmail about 500. Leave room for normal mail.")),
    field(t("Gap between emails (seconds)"), gap, t("From {min} to {max}. 5 seconds is safe for Gmail.", { min: GAP_MIN_S, max: GAP_MAX_S })),
    field(t("Send tests to"), test),
    field(t("Default CC"), cc, t("Added to every email. Join several addresses with +.")),
    field(t("Default BCC"), bcc),
    el("label", { class: "check" }, sig, t(" Append the sender's signature at the end")),
    el("div", { class: "actions" }, el("button", { class: "primary", onclick: submit }, first ? t("Save and start") : t("Save")))));
}
