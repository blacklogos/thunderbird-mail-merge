// Row status as a small labelled chip.
import { el } from "./dom.js";
import { t } from "../lib/i18n.js";

const LABELS = () => ({
  pending: t("Pending"), sending: t("Sending"), sent: t("Sent"), failed: t("Failed"),
  skipped: t("Skipped"), replied: t("Replied"),
});

export function statusChip(state) {
  const status = state?.status || "pending";
  return el("span", { class: `chip ${status}`, title: state?.error || "" }, LABELS()[status] || status);
}
