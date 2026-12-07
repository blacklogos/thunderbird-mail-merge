// {{field}} substitution for subject, HTML body and plain text.
//
// Syntax:
//   {{company_name}}            value of the column
//   {{company_name|anh chị}}    fallback when the cell is empty
//   {{honorific:lower}}         modifier: lower | upper | cap (first letter capital)
//   {{honorific:cap|Anh}}       modifier and fallback together
// A field with no value and no fallback is "unresolved": the row cannot be sent.

const FIELD = /\{\{\s*([\p{L}\p{N}_]+)(?::([a-z]+))?(?:\|([^}]*))?\s*\}\}/gu;

export const escapeHtml = (s) => String(s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const MODIFIERS = {
  lower: (s) => s.toLocaleLowerCase("vi"),
  upper: (s) => s.toLocaleUpperCase("vi"),
  cap: (s) => s ? s[0].toLocaleUpperCase("vi") + s.slice(1) : s,
};

// Field names used by a template (for the "insert field" buttons and checks).
export function fieldsIn(text) {
  return [...new Set([...String(text).matchAll(FIELD)].map((m) => m[1].toLowerCase()))];
}

// Fills one string. `escape` is applied to column values only, never to the template.
// In rendered HTML the fallback text is already escaped by the Markdown step,
// so `fallbackIsEscaped` keeps it from being escaped twice ("&amp;amp;").
// Returns { text, unresolved: [field] }.
export function fill(template, row, escape = (s) => s, fallbackIsEscaped = false) {
  const unresolved = [];
  const text = String(template).replace(FIELD, (whole, name, mod, fallback) => {
    const key = name.toLowerCase();
    let value = row[key];
    let fromFallback = false;
    if (value == null || String(value).trim() === "") {
      if (fallback === undefined) { unresolved.push(key); return whole; }
      value = fallback;
      fromFallback = true;
    }
    value = String(value);
    if (mod) {
      if (!MODIFIERS[mod]) { unresolved.push(`${key}:${mod}`); return whole; }
      value = MODIFIERS[mod](value);
    }
    return fromFallback && fallbackIsEscaped ? value : escape(value);
  });
  return { text, unresolved };
}

// Merges one row into a campaign template.
// `htmlTemplate` is the Markdown already rendered to HTML (fields still in place),
// so a value like "*Acme*" is never turned into formatting.
export function mergeRow({ subject, htmlTemplate }, row) {
  const s = fill(subject, row);
  const h = fill(htmlTemplate, row, escapeHtml, true);
  return {
    subject: s.text.replace(/\s+/g, " ").trim(),
    html: h.text,
    unresolved: [...new Set([...s.unresolved, ...h.unresolved])],
  };
}
