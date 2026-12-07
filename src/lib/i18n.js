// UI language. English is the default and doubles as the lookup key:
// t("Saved {n} files.", { n: 3 }). Vietnamese lives in i18n-vi.js, keyed by the
// same English text; a missing entry falls back to English.
// Keep the first argument of t() a plain "double-quoted" literal: a test scans
// the source for them and checks that every one has a Vietnamese entry.

import { VI } from "./i18n-vi.js";

export const LANGS = [["en", "English"], ["vi", "Tiếng Việt"]];
let lang = "en";

export const setLang = (l) => { lang = l === "vi" ? "vi" : "en"; };
export const getLang = () => lang;
export const dateLocale = () => (lang === "vi" ? "vi-VN" : "en-GB");

// {name} placeholders only; {{merge}} fields pass through untouched.
// English plurals: {s} becomes "s" unless n is 1 ("1 row", "2 rows").
export function t(en, params) {
  const s = (lang === "vi" && VI[en]) || en;
  if (!params) return s;
  const p = "n" in params && !("s" in params) ? { ...params, s: Number(params.n) === 1 ? "" : "s" } : params;
  return s.replace(/(?<!\{)\{(\w+)\}(?!\})/g, (m, k) => (k in p ? String(p[k]) : m));
}
