import { test, expect } from "bun:test";
import { checkRows, splitList, mergeAddressLists } from "../src/lib/recipient-checks.js";
import { resolveRowAttachments } from "../src/lib/attachment-match.js";

test("bad email, duplicate, bad cc, honorific", () => {
  const rows = [
    { email: "a@x.com", cc: "b@x.com+bad", honorific: "Anh" },
    { email: "A@x.com", honorific: "chị" },
    { email: "nope", honorific: "Ông" },
  ];
  const r = checkRows(rows, ["email", "cc", "honorific"]);
  expect(r[0].issues).toEqual(["Email repeats another row.", "Invalid CC: bad"]);
  expect(r[1].issues).toEqual(["Email repeats another row."]);
  expect(r[2].issues.length).toBe(2);
});

test("address lists: defaults first, no duplicates, recipient excluded", () => {
  expect(splitList(" a@x.com + b@x.com ;c@x.com")).toEqual(["a@x.com", "b@x.com", "c@x.com"]);
  expect(mergeAddressLists("m@x.com", "M@x.com+r@x.com+me@x.com", "me@x.com")).toEqual(["m@x.com", "r@x.com"]);
});

test("attachments match by name, case-insensitive, report missing", () => {
  const avail = [{ name: "Bao-gia.pdf", size: 1000 }, { name: "brochure.pdf", size: 500 }];
  const r = resolveRowAttachments({ attachments: "bao-gia.PDF+khong-co.pdf" }, ["brochure.pdf"], avail);
  expect(r).toEqual({ files: ["brochure.pdf", "Bao-gia.pdf"], missing: ["khong-co.pdf"], bytes: 1500 });
});
