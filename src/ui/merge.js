// App shell: loads settings, identities and campaigns, owns the current
// campaign and switches between the four steps plus the settings screen.

import { el, clear } from "./dom.js";
import { loadSettings, saveSettings, listCampaigns, saveCampaign, newCampaign, loadReplies, deleteCampaign } from "../lib/campaign-store.js";
import { clearFiles } from "../lib/attachment-store.js";
import { listIdentities, listSendOnly } from "../lib/tb-mail.js";
import { listFiles } from "../lib/attachment-store.js";
import { renderRecipients } from "./view-recipients.js";
import { renderContent } from "./view-content.js";
import { renderPreview } from "./view-preview.js";
import { renderSend } from "./view-send.js";
import { renderSettings } from "./view-settings.js";
import { exportCurrent, importFromFile } from "./campaign-transfer-actions.js";
import { startMcpLink } from "./mcp-link.js";
import { mcpHandlers } from "./mcp-tools.js";
import { t, setLang, getLang } from "../lib/i18n.js";

const STEPS = () => [
  ["recipients", t("1 · Recipients"), renderRecipients],
  ["content", t("2 · Content"), renderContent],
  ["preview", t("3 · Preview"), renderPreview],
  ["send", t("4 · Send"), renderSend],
];

export const app = {
  settings: null, identities: [], campaigns: [], current: null, view: "recipients", files: [],
  run: null, // the active send run (see run-controller.js), survives view switches

  // Exact match only. Never fall back to another identity: a missing sender must
  // block sending, not silently send from a different address.
  sendOnly: new Set(), // identity ids created by the send-only Experiment
  isSendOnly(id = app.current?.identityId) { return app.sendOnly.has(id); },
  identityLabel(i) { return `${i.name || ""} <${i.email}>${app.sendOnly.has(i.id) ? t(" · send-only") : ""}`; },

  identity(id = app.current?.identityId) { return app.identities.find((i) => i.id === id) || null; },

  async save() {
    if (!app.current) return;
    await saveCampaign(app.current);
    renderRail();
  },

  async open(campaign, view = "recipients") {
    if (app.run?.active && app.current?.id !== campaign.id) return showError(t("Another campaign is sending. Pause or cancel it first."));
    app.current = campaign;
    app.files = await listFiles(campaign.id);
    await foldReplies();
    app.view = view;
    render();
  },

  go(view) { app.view = view; render(); },

  async setLang(lang) {
    app.settings.lang = lang;
    await saveSettings(app.settings);
    applyLang(lang);
    render();
  },
  render: () => render(),
};

export function showError(message) {
  const box = document.getElementById("error");
  box.textContent = message;
  box.hidden = !message;
  if (message) setTimeout(() => { if (box.textContent === message) box.hidden = true; }, 8000);
}

// Replies recorded by the background script become row states here (single writer).
async function foldReplies() {
  const c = app.current;
  if (!c) return;
  const replies = await loadReplies();
  let changed = false;
  c.states.forEach((s) => {
    const id = String(s.headerMessageId || "").replace(/^<|>$/g, "").toLowerCase();
    if (id && replies[id] && s.status === "sent") { s.status = "replied"; s.repliedAt = replies[id]; changed = true; }
  });
  if (changed) await app.save();
}

function renderRail() {
  const list = clear(document.getElementById("campaign-list"));
  for (const c of app.campaigns) {
    const sent = c.states.filter((s) => s.status === "sent" || s.status === "replied").length;
    list.append(el("li", {}, el("button", {
      class: c.id === app.current?.id ? "on" : "", onclick: () => app.open(c),
    }, el("span", { class: "name" }, c.name), el("span", { class: "measured" }, `${sent}/${c.rows.length}`))));
  }
}

// Two clicks to delete (no blocking confirm dialog): the first arms the button.
async function removeCurrent(e) {
  const btn = e.currentTarget;
  if (!btn.dataset.armed) { btn.dataset.armed = "1"; btn.textContent = t("Click again to delete"); return; }
  const c = app.current;
  await deleteCampaign(c.id);
  await clearFiles(c.id);
  app.campaigns = app.campaigns.filter((x) => x.id !== c.id);
  app.current = null;
  if (app.campaigns[0]) return app.open(app.campaigns[0]);
  app.view = "settings";
  render();
}

// Language switch: static page text lives in merge.html in English.
export function applyLang(lang) {
  setLang(lang);
  document.documentElement.lang = getLang();
  const set = (id, text) => { const n = document.getElementById(id); if (n) n.textContent = text; };
  set("new-campaign", t("+ New campaign"));
  set("import-campaign", t("Import campaign…"));
  set("open-settings", t("Settings"));
  set("mcp-status", t("● Claude connected"));
  document.getElementById("mcp-status").title = t("Claude Desktop can work with Mail Merge");
  document.getElementById("rail").setAttribute("aria-label", t("Campaigns"));
}

function render() {
  renderRail();
  const main = clear(document.getElementById("main"));
  if (app.view === "settings" || !app.current) return renderSettings(main, app);
  const c = app.current;
  main.append(el("header", { class: "bar" },
    el("input", { class: "title-input", value: c.name, "aria-label": t("Campaign name"), onchange: (e) => { c.name = e.target.value.trim() || c.name; app.save(); } }),
    el("nav", { class: "seg", "aria-label": t("Steps") }, STEPS().map(([key, label]) =>
      el("button", { class: app.view === key ? "on" : "", onclick: () => app.go(key) }, label))),
    el("div", { class: "bar-actions" },
      el("button", { class: "ghost", title: t("Save the campaign to a file to open on another machine"), onclick: () => exportCurrent(app).catch((e) => showError(String(e?.message || e))) }, t("Export")),
      el("button", { class: "ghost bad", disabled: !!app.run?.active, onclick: removeCurrent }, t("Delete")))));
  const body = el("section", { class: "view" });
  main.append(body);
  STEPS().find(([k]) => k === app.view)[2](body, app);
}

async function boot() {
  try {
    app.settings = await loadSettings();
    applyLang(app.settings.lang);
    app.identities = await listIdentities();
    app.sendOnly = new Set((await listSendOnly().catch(() => [])).map((x) => x.identityId));
    app.campaigns = await listCampaigns();
    document.getElementById("new-campaign").onclick = () => {
      const c = newCampaign(app.settings);
      app.campaigns.unshift(c);
      app.open(c).then(() => app.save());
    };
    document.getElementById("open-settings").onclick = () => app.go("settings");
    const picker = document.getElementById("import-file");
    document.getElementById("import-campaign").onclick = () => picker.click();
    picker.onchange = async () => {
      const file = picker.files[0];
      picker.value = "";
      if (!file) return;
      if (app.run?.active) return showError(t("Sending in progress. Pause or cancel before importing."));
      await importFromFile(app, file).catch((e) => showError(String(e?.message || e)));
    };
    browser.runtime.onMessage.addListener((m) => { if (m?.type === "reply") foldReplies().then(render); });
    // Claude Desktop link (mcp/mail-merge-mcp.ts). Hidden unless a server is running.
    const mcpStatus = document.getElementById("mcp-status");
    startMcpLink(mcpHandlers(app), (on) => { mcpStatus.hidden = !on; });
    if (!app.settings.setupDone) app.view = "settings";
    else if (app.campaigns[0]) return app.open(app.campaigns[0]);
    render();
  } catch (e) {
    showError(t("Could not start: {error}", { error: e?.message || e }));
    console.error(e);
  }
}

boot();
