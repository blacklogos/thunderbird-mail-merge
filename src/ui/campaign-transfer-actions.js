// "Xuất" and "Nhập chiến dịch": the UI side of lib/campaign-transfer.js.

import { download, toast } from "./dom.js";
import { exportCampaign, importCampaign, blobToBase64, base64ToFile, exportFileName } from "../lib/campaign-transfer.js";
import { allFiles, storeFiles } from "../lib/attachment-store.js";
import { t } from "../lib/i18n.js";

export async function exportCurrent(app) {
  const c = app.current;
  const files = [];
  for (const f of await allFiles(c.id)) files.push({ name: f.name, type: f.type, data: await blobToBase64(f) });
  const data = exportCampaign(c, app.identity()?.email, files);
  download(exportFileName(c), JSON.stringify(data), "application/json");
  toast(files.length ? t("Exported {n} recipient{s} and {f} attachments.", { n: c.rows.length, f: files.length }) : t("Exported {n} recipient{s}.", { n: c.rows.length }), "ok");
}

export async function importFromFile(app, file) {
  let data;
  try {
    data = JSON.parse((await file.text()).replace(/^﻿/, ""));
  } catch {
    throw new Error(t("Cannot read the file. Pick a .mailmerge.json exported from Mail Merge."));
  }
  const { campaign, files, warnings } = importCampaign(data, app.identities);
  if (files.length) await storeFiles(campaign.id, files.map((f) => base64ToFile(f.data, f.name, f.type)));
  app.campaigns.unshift(campaign);
  await app.open(campaign, campaign.identityId ? "send" : "content");
  await app.save();
  toast([t("Campaign imported. Send a test on this machine before the real send."), ...warnings].join(" "), campaign.identityId ? "ok" : "bad", 15000);
}
