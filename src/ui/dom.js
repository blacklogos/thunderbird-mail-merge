// Tiny DOM builder (no innerHTML anywhere, which also keeps ATN review simple).
// el("button", { class: "ghost", onclick: fn }, "Lưu") -> <button class="ghost">Lưu</button>

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (k === "value") node.value = v;
    else if (k === "checked") node.checked = !!v;
    else if (k === "dataset") Object.assign(node.dataset, v);
    else node.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat(Infinity)) {
    if (c == null || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

export const clear = (node) => { node.replaceChildren(); return node; };

// Labeled form row: label on top, control, optional hint underneath.
export const field = (label, control, hint) =>
  el("label", { class: "field" }, el("span", { class: "field-label" }, label), control, hint && el("span", { class: "hint" }, hint));

export function toast(message, kind = "info", ms = 4000) {
  const t = el("div", { class: `toast ${kind}`, role: "status" }, message);
  document.body.append(t);
  setTimeout(() => t.remove(), ms);
}

// Lets the browser save a generated file (CSV template, failed rows).
export function download(name, text, type = "text/csv") {
  const url = URL.createObjectURL(new Blob(["﻿" + text], { type: `${type};charset=utf-8` }));
  const a = el("a", { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
