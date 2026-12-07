import { test, expect } from "bun:test";
import { parseRecords, parseRecipientList, detectDelimiter } from "../src/lib/csv-parse.js";

test("quoted comma, escaped quote, CRLF and BOM", () => {
  const r = parseRecords('﻿email,company\r\na@x.com,"Acme, Inc"\r\nb@x.com,"Say ""hi"""\r\n');
  expect(r).toEqual([["email", "company"], ["a@x.com", "Acme, Inc"], ["b@x.com", 'Say "hi"']]);
});

test("line break inside quotes stays in the field", () => {
  expect(parseRecords('a,b\n1,"x\ny"')[1]).toEqual(["1", "x\ny"]);
});

test("tab paste from Google Sheets is detected", () => {
  expect(detectDelimiter("email\tcall_name\na@x.com\tQuang Anh")).toBe("\t");
  const { rows } = parseRecipientList("Email\tCall Name\na@x.com\tQuang Anh");
  expect(rows[0]).toEqual({ email: "a@x.com", call_name: "Quang Anh" });
});

test("Vietnamese text, blank lines dropped, missing email column reported", () => {
  const { rows, problems } = parseRecipientList("ten,cong_ty\nNguyễn Thị Hà,Công ty Ánh Dương\n\n");
  expect(rows).toEqual([{ ten: "Nguyễn Thị Hà", cong_ty: "Công ty Ánh Dương" }]);
  expect(problems).toContain('Missing column "email".');
});

test("too many cells in a row is flagged", () => {
  const { problems } = parseRecipientList("email,company\na@x.com,Acme, Inc");
  expect(problems[0]).toMatch(/Line 2/);
});
