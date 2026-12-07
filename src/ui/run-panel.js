// Live progress of the current run: bar, pause/resume, cancel, recent events.
import { el } from "./dom.js";
import { t, dateLocale } from "../lib/i18n.js";

const MODE = () => ({ draft: t("Save drafts"), test: t("Test send"), real: t("Real send") });
const EVENT = () => ({ sent: t("sent"), recovered: t("already in Sent, not resent"), failed: t("failed"), retry: t("retrying"), fatal: t("stopped") });

export function renderRunPanel(run, refresh) {
  const pct = run.total ? Math.round(((run.done + run.failed) / run.total) * 100) : 0;
  const state = run.active ? (run.control.paused ? t("Paused") : t("Running")) : t("Finished");
  return el("section", { class: "card run" },
    el("h3", {}, `${MODE()[run.mode]} · ${state}`),
    el("div", { class: "progress", role: "progressbar", "aria-valuenow": pct, "aria-valuemin": 0, "aria-valuemax": 100 }, el("span", { style: `width:${pct}%` })),
    el("p", { class: "measured" }, t("{done}/{total} done · {failed} failed", { done: run.done, total: run.total, failed: run.failed })),
    run.active && el("div", { class: "actions" },
      el("button", { class: "ghost", onclick: () => { run.control.paused = !run.control.paused; refresh(); } }, run.control.paused ? t("Resume") : t("Pause")),
      el("button", { class: "ghost bad", onclick: () => { run.control.cancelled = true; refresh(); } }, t("Cancel"))),
    el("ol", { class: "log" }, run.log.slice(0, 12).map((e) =>
      el("li", { class: e.type }, el("span", { class: "measured" }, new Date(e.at).toLocaleTimeString(dateLocale())), ` ${e.email}: ${run.mode === "draft" && e.type === "sent" ? t("saved as draft") : EVENT()[e.type] || e.type}${e.error ? ` (${e.error})` : ""}`))));
}
