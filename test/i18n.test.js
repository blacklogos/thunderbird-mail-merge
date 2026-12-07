import { test, expect } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { t, setLang } from "../src/lib/i18n.js";
import { VI } from "../src/lib/i18n-vi.js";

const SRC = resolve(import.meta.dir, "../src");
const files = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? (n === "fonts" ? [] : files(p)) : p.endsWith(".js") ? [p] : [];
});

test("every t() string has a Vietnamese entry", () => {
  const missing = [];
  for (const f of files(SRC).filter((p) => !/i18n(-vi)?\.js$/.test(p))) {
    for (const m of readFileSync(f, "utf8").matchAll(/\bt\("((?:[^"\\]|\\.)*)"/g)) {
      const key = JSON.parse(`"${m[1]}"`);
      if (!(key in VI)) missing.push(`${f.slice(SRC.length + 1)}: ${key}`);
    }
  }
  expect(missing).toEqual([]);
});

test("English by default, Vietnamese on switch, placeholders filled, merge fields kept", () => {
  expect(t("Loaded {n} recipient{s}.", { n: 3 })).toBe("Loaded 3 recipients.");
  setLang("vi");
  try {
    expect(t("Loaded {n} recipient{s}.", { n: 3 })).toBe("Đã nạp 3 người nhận.");
    expect(t("SEND {n}", { n: 240 })).toBe("GUI 240");
    expect(t("Not in the dictionary")).toBe("Not in the dictionary");
  } finally {
    setLang("en"); // module state is shared with the other test files
  }
  expect(t("Hello {{call_name}}, ...", { call_name: "x" })).toBe("Hello {{call_name}}, ...");
});

test("English plural {s}", () => {
  expect(t("Loaded {n} recipient{s}.", { n: 1 })).toBe("Loaded 1 recipient.");
  expect(t("Loaded {n} recipient{s}.", { n: 2 })).toBe("Loaded 2 recipients.");
});
