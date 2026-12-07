import { test, expect } from "bun:test";
import { exportCampaign, importCampaign, blobToBase64, base64ToFile, exportFileName } from "../src/lib/campaign-transfer.js";

const campaign = {
  id: "cold", name: "Rovo & Automation UBP 03/12", identityId: "id7", subject: "S", markdown: "M",
  headers: ["email"], rows: [{ email: "a@x.vn" }, { email: "b@x.vn" }, { email: "c@x.vn" }, { email: "d@x.vn" }],
  states: [{ status: "sent", headerMessageId: "<m1>" }, { status: "sending" }, { status: "pending" }, { status: "failed", error: "e" }],
  testSentAt: 111, templateEditedAt: 100, createdAt: 50,
};

test("export drops the profile-specific identity id and records the sender email", () => {
  const out = exportCampaign(campaign, "marketing@example.com", [], 999);
  expect(out.campaign.identityId).toBeUndefined();
  expect(out.senderEmail).toBe("marketing@example.com");
  expect(out.format).toBe("mail-merge-campaign");
});

test("import maps sender by email, resets the test, keeps sent rows, flags rows caught mid-send", () => {
  const data = JSON.parse(JSON.stringify(exportCampaign(campaign, "Marketing@Example.com", [], 999)));
  const { campaign: c, warnings } = importCampaign(data, [{ id: "id3", email: "marketing@example.com" }], 2000);
  expect(c.identityId).toBe("id3");
  expect(c.id).not.toBe("cold");
  expect(c.testSentAt).toBeNull();
  expect(c.states.map((s) => s.status)).toEqual(["sent", "failed", "pending", "failed"]);
  expect(c.states[0].headerMessageId).toBe("<m1>");
  expect(c.states[1].error).toContain("old machine");
  expect(warnings.join(" ")).toContain("1 row already sent");
});

test("import without a matching sender leaves the sender empty (sending stays blocked)", () => {
  const data = exportCampaign(campaign, "marketing@example.com", [], 999);
  const { campaign: c, warnings } = importCampaign(data, [{ id: "id1", email: "someone@gmail.com" }], 2000);
  expect(c.identityId).toBeNull();
  expect(warnings[0]).toContain("has no sender marketing@example.com");
});

test("import rejects files that are not exports", () => {
  expect(() => importCampaign({ name: "x" }, [])).toThrow("not a Mail Merge campaign");
  expect(() => importCampaign({ format: "mail-merge-campaign", version: 99, campaign: {} }, [])).toThrow("newer Mail Merge");
});

test("attachments survive the base64 round trip byte for byte", async () => {
  const bytes = new Uint8Array(100000).map((_, i) => (i * 7) % 256);
  const b64 = await blobToBase64(new Blob([bytes]));
  const f = base64ToFile(b64, "Báo giá.pdf", "application/pdf");
  expect(f.name).toBe("Báo giá.pdf");
  expect(new Uint8Array(await f.arrayBuffer())).toEqual(bytes);
});

test("export file name is safe for any OS", () => {
  expect(exportFileName({ name: "Rovo & Automation UBP 03/12" })).toBe("Rovo & Automation UBP 03-12.mailmerge.json");
});
