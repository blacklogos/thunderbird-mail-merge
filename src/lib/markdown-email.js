// A small Markdown subset to email-safe HTML with inline styles (mail clients
// ignore <style> blocks and class names). Supported: paragraphs, single line
// breaks, # / ## headings, **bold**, *italic*, [text](url), "- " and "1. " lists.
// {{fields}} pass through untouched so they can be filled per row afterwards.

import { escapeHtml } from "./merge-template.js";

const WRAP = 'font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2328';
const P = "margin:0 0 12px";
const LIST = "margin:0 0 12px;padding-left:22px";
const H = { 1: "font-size:20px;margin:0 0 12px;font-weight:600", 2: "font-size:16px;margin:0 0 10px;font-weight:600" };
const A = "color:#0b57d0";

// Links may point to the web, mail, or a field that holds a URL.
const SAFE_HREF = /^(https?:\/\/|mailto:|\{\{)/i;

// Fields are swapped for private-use markers first so "*" or "_" inside a
// field name ({{call_name}}) can never start emphasis.
function inline(text) {
  const fields = [];
  let s = text.replace(/\{\{[^}]*\}\}/g, (m) => { fields.push(m); return `${fields.length - 1}`; });
  s = escapeHtml(s);
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, href) => {
    const raw = href.replace(/(\d+)/g, (_, i) => fields[i]);
    return SAFE_HREF.test(raw) ? `<a href="${href}" style="${A}">${label}</a>` : m;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  return s.replace(/(\d+)/g, (_, i) => escapeFieldMarker(fields[i]));
}

// The fallback inside a field ({{x|Tom & Co}}) is template text: escape it once here.
const escapeFieldMarker = (f) => f.replace(/\|([^}]*)\}\}$/, (m, fb) => `|${escapeHtml(fb)}}}`);

// Splits the source into blocks separated by blank lines, then renders each.
export function markdownToEmailHtml(md) {
  const blocks = String(md).replace(/\r\n?/g, "\n").split(/\n\s*\n/).map((b) => b.replace(/^\n+|\n+$/g, "")).filter(Boolean);
  const html = blocks.map((block) => {
    const lines = block.split("\n");
    const heading = /^(#{1,2})\s+(.*)$/.exec(lines[0]);
    if (heading && lines.length === 1) {
      const level = heading[1].length;
      return `<h${level} style="${H[level]}">${inline(heading[2])}</h${level}>`;
    }
    if (lines.every((l) => /^\s*[-*]\s+/.test(l))) {
      return `<ul style="${LIST}">${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*]\s+/, ""))}</li>`).join("")}</ul>`;
    }
    if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      return `<ol style="${LIST}">${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ""))}</li>`).join("")}</ol>`;
    }
    return `<p style="${P}">${lines.map(inline).join("<br>")}</p>`;
  });
  return `<div style="${WRAP}">${html.join("\n")}</div>`;
}

// Appends the identity's signature (HTML or plain text) under a "-- " style gap.
export function appendSignature(html, signature, isPlainText) {
  if (!signature || !signature.trim()) return html;
  const sig = isPlainText ? escapeHtml(signature).replace(/\n/g, "<br>") : signature;
  return html.replace(/<\/div>$/, `<div style="margin-top:20px">${sig}</div></div>`);
}

// Readable text version for the preview's "plain text" tab and for checks.
export function htmlToText(html) {
  return String(html)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li>/gi, "• ")
    .replace(/<\/(p|h\d|li|ul|ol|div)>/gi, "\n")
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/gi, "$2 ($1)")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
