import { test, expect } from "bun:test";
import { fill, mergeRow, fieldsIn } from "../src/lib/merge-template.js";
import { markdownToEmailHtml, htmlToText } from "../src/lib/markdown-email.js";

const row = { honorific: "Anh", call_name: "Quang Anh", company_name: "Tom & Jerry <Co>", url: "https://x.com/a?b=1&c=2" };

test("fills fields, applies modifiers and fallbacks", () => {
  expect(fill("Chào {{honorific}} {{call_name}}, gửi {{honorific:lower}}", row).text).toBe("Chào Anh Quang Anh, gửi anh");
  expect(fill("{{missing|anh chị}}", row).text).toBe("anh chị");
  expect(fill("{{honorific:cap}}", { honorific: "chị" }).text).toBe("Chị");
});

test("unfilled and unknown modifiers are reported", () => {
  expect(fill("{{nope}} {{call_name:shout}}", row).unresolved).toEqual(["nope", "call_name:shout"]);
});

test("values are escaped in HTML, not in the subject", () => {
  const html = markdownToEmailHtml("Gửi **{{company_name}}**");
  const m = mergeRow({ subject: "Về {{company_name}}", htmlTemplate: html }, row);
  expect(m.subject).toBe("Về Tom & Jerry <Co>");
  expect(m.html).toContain("<strong>Tom &amp; Jerry &lt;Co&gt;</strong>");
  expect(m.unresolved).toEqual([]);
});

test("markdown in a value never becomes formatting", () => {
  const m = mergeRow({ subject: "", htmlTemplate: markdownToEmailHtml("{{x}}") }, { x: "*bold*" });
  expect(m.html).not.toContain("<em>");
});

test("underscores in field names never start emphasis", () => {
  const html = markdownToEmailHtml("Chào *{{call_name}}* và {{company_name}}");
  expect(fieldsIn(html)).toEqual(["call_name", "company_name"]);
  expect(html).toContain("<em>{{call_name}}</em>");
});

test("fallback with & is escaped exactly once", () => {
  const m = mergeRow({ subject: "", htmlTemplate: markdownToEmailHtml("{{x|Tom & Co}}") }, {});
  expect(m.html).toContain("Tom &amp; Co");
  expect(m.html).not.toContain("&amp;amp;");
});

test("links: field URL kept, javascript dropped, query string survives", () => {
  const html = markdownToEmailHtml("[Xem]({{url}}) [x](javascript:alert(1))");
  const m = mergeRow({ subject: "", htmlTemplate: html }, row);
  expect(m.html).toContain('href="https://x.com/a?b=1&amp;c=2"');
  expect(m.html).not.toContain('href="javascript');
});

test("lists, headings, line breaks and text version", () => {
  const html = markdownToEmailHtml("# Tiêu đề\n\nDòng 1\nDòng 2\n\n- a\n- b\n\n1. x\n2. y");
  expect(html).toContain("<h1");
  expect(html).toContain("Dòng 1<br>Dòng 2");
  expect(html).toContain("<ul");
  expect(html).toContain("<ol");
  expect(htmlToText(html)).toContain("• a");
});

import { buildRowMessage, compileTemplate } from "../src/lib/build-message.js";

test("a campaign whose sender identity is gone is blocked, never sent from another address", () => {
  const campaign = { subject: "Hi", markdown: "x", rows: [{ email: "a@x.com" }], headers: ["email"], campaignFiles: [], appendSignature: false };
  const msg = buildRowMessage({ campaign, compiled: compileTemplate(campaign, null), rowIndex: 0, files: [], checks: [] });
  expect(msg.blockers.some((b) => b.includes("No sender chosen"))).toBe(true);
  const ok = buildRowMessage({ campaign, compiled: compileTemplate(campaign, { signature: "" }), rowIndex: 0, files: [], checks: [] });
  expect(ok.blockers).toEqual([]);
});
