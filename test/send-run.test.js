import { test, expect } from "bun:test";
import { runSend } from "../src/lib/send-run.js";
import { remainingToday, bumpCounter, defaultDailyCap, isFatalSendError } from "../src/lib/send-limits.js";
import { buildSentIndex, findRepliedRow } from "../src/lib/reply-match.js";

function rig(states, sendImpl, extra = {}) {
  const sent = [];
  let count = 0;
  const ctx = {
    indexes: states.map((_, i) => i),
    states,
    prepare: async (i) => ({ to: [`r${i}@x.com`] }),
    send: async (d) => { const r = await sendImpl(d); sent.push(d.to[0]); return r; },
    findAlreadySent: async () => null,
    persist: async (i, patch) => { states[i] = { ...states[i], ...patch }; },
    budget: () => 100 - count,
    onSent: () => { count++; },
    gapMs: 0, sleep: async () => {}, now: () => 1,
    control: { paused: false, cancelled: false },
    ...extra,
  };
  return { ctx, sent, states };
}

test("sends pending rows, skips sent ones, records message ids", async () => {
  const h = rig([{ status: "pending" }, { status: "sent" }, { status: "pending" }], async (d) => ({ headerMessageId: d.to[0] }));
  expect((await runSend(h.ctx)).reason).toBe("done");
  expect(h.sent).toEqual(["r0@x.com", "r2@x.com"]);
  expect(h.states[2]).toMatchObject({ status: "sent", headerMessageId: "r2@x.com" });
});

test("a row left in 'sending' is not resent when Sent already has it", async () => {
  const h = rig([{ status: "sending" }, { status: "sending" }], async () => ({ headerMessageId: "new" }), {
    findAlreadySent: async (i) => (i === 0 ? "old-id" : null),
  });
  await runSend(h.ctx);
  expect(h.sent).toEqual(["r1@x.com"]);
  expect(h.states[0]).toMatchObject({ status: "sent", headerMessageId: "old-id" });
});

test("transient error retries, then fails the row and moves on", async () => {
  let calls = 0;
  const h = rig([{ status: "pending" }, { status: "pending" }], async (d) => {
    if (d.to[0] === "r0@x.com") { calls++; throw new Error("connection reset"); }
    return { headerMessageId: "ok" };
  });
  await runSend(h.ctx);
  expect(calls).toBe(3);
  expect(h.states[0]).toMatchObject({ status: "failed", error: "connection reset" });
  expect(h.states[1].status).toBe("sent");
});

test("auth error stops the run and keeps the row pending", async () => {
  const h = rig([{ status: "pending" }, { status: "pending" }], async () => { throw new Error("OAuth2 authentication failed"); });
  const r = await runSend(h.ctx);
  expect(r.reason).toBe("fatal");
  expect(h.states.map((s) => s.status)).toEqual(["pending", "pending"]);
});

test("daily cap stops before the limit", async () => {
  const h = rig([{ status: "pending" }, { status: "pending" }, { status: "pending" }], async () => ({}), {});
  let left = 2;
  h.ctx.budget = () => left;
  h.ctx.onSent = () => { left--; };
  expect((await runSend(h.ctx)).reason).toBe("cap");
  expect(h.sent.length).toBe(2);
});

test("cancel stops between rows", async () => {
  const h = rig([{ status: "pending" }, { status: "pending" }], async () => { h.ctx.control.cancelled = true; return {}; });
  expect((await runSend(h.ctx)).reason).toBe("cancelled");
  expect(h.sent.length).toBe(1);
});

test("counter and caps", () => {
  expect(remainingToday({ day: "2026-12-01", count: 1490 }, 1500, "2026-12-01")).toBe(10);
  expect(remainingToday({ day: "2026-11-30", count: 1490 }, 1500, "2026-12-01")).toBe(1500);
  expect(bumpCounter({ day: "2026-11-30", count: 9 }, "2026-12-01")).toEqual({ day: "2026-12-01", count: 1 });
  expect(defaultDailyCap("a@gmail.com")).toBe(400);
  expect(defaultDailyCap("me@company.example")).toBe(1500);
  expect(isFatalSendError("Connection reset")).toBe(false);
});

test("reply matching uses In-Reply-To and References", () => {
  const idx = buildSentIndex([{ id: "c1", states: [{ status: "sent", headerMessageId: "abc@mail.gmail.com" }, { status: "pending" }] }]);
  expect(findRepliedRow(idx, { "in-reply-to": ["<ABC@mail.gmail.com>"] })).toEqual({ campaignId: "c1", rowIndex: 0 });
  expect(findRepliedRow(idx, { references: ["<x@y> <abc@mail.gmail.com>"] })).toEqual({ campaignId: "c1", rowIndex: 0 });
  expect(findRepliedRow(idx, { references: ["<other@y>"] })).toBe(null);
});
