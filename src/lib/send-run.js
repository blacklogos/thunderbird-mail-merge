// The send loop, with every Thunderbird call injected so it runs the same in
// tests and in the add-on. Each row is saved as "sending" before the send and
// "sent"/"failed" after, so a crash or restart leaves a trail:
// a row still marked "sending" is checked against the Sent folder before any retry.

import { RETRIES, backoffMs, isFatalSendError } from "./send-limits.js";

// Sleeps in short steps so pause and cancel take effect within half a second.
async function wait(ms, ctx) {
  // Counts slept steps instead of reading the clock, so tests can fake sleep.
  for (let left = ms; left > 0; left -= 500) {
    if (ctx.control.cancelled) return;
    await ctx.sleep(Math.min(500, left));
  }
}

async function waitWhilePaused(ctx) {
  while (ctx.control.paused && !ctx.control.cancelled) await ctx.sleep(300);
}

/**
 * ctx = {
 *   indexes: [rowIndex]            rows to consider, in order
 *   states: [{status, ...}]        current row states (read only here)
 *   prepare(i) -> details          builds the message; throws to fail the row without retry
 *   send(details) -> {headerMessageId}
 *   findAlreadySent(i) -> id|null  looks for a copy in Sent (crash recovery)
 *   persist(i, patch)              saves a row state change
 *   budget() -> number             messages still allowed today
 *   onSent()                       bumps the daily counter
 *   gapMs, sleep(ms), now()
 *   control: {paused, cancelled}   flipped by the UI
 *   onEvent({type, index, ...})    progress for the UI
 * }
 * Returns { reason: "done" | "cancelled" | "cap" | "fatal", error? }.
 */
export async function runSend(ctx) {
  const emit = (e) => ctx.onEvent?.(e);
  let sentBefore = false;
  for (const i of ctx.indexes) {
    if (ctx.control.cancelled) return { reason: "cancelled" };
    let status = ctx.states[i]?.status || "pending";

    if (status === "sending") {
      const id = await ctx.findAlreadySent(i).catch(() => null);
      if (id) {
        await ctx.persist(i, { status: "sent", headerMessageId: id, sentAt: ctx.now(), error: null });
        emit({ type: "recovered", index: i });
        continue;
      }
      status = "pending";
    }
    if (status !== "pending") continue;

    if (ctx.budget() <= 0) return { reason: "cap" };
    if (sentBefore) await wait(ctx.gapMs, ctx);
    await waitWhilePaused(ctx);
    if (ctx.control.cancelled) return { reason: "cancelled" };

    let details;
    try {
      details = await ctx.prepare(i);
    } catch (e) {
      await ctx.persist(i, { status: "failed", error: String(e?.message || e) });
      emit({ type: "failed", index: i, error: String(e?.message || e) });
      continue;
    }

    await ctx.persist(i, { status: "sending", startedAt: ctx.now(), error: null });
    emit({ type: "sending", index: i });
    let lastError = null;
    for (let attempt = 1; attempt <= RETRIES; attempt++) {
      try {
        const res = await ctx.send(details);
        await ctx.persist(i, { status: "sent", headerMessageId: res?.headerMessageId || null, sentAt: ctx.now(), error: null, attempts: attempt });
        await ctx.onSent();
        emit({ type: "sent", index: i });
        lastError = null;
        break;
      } catch (e) {
        lastError = String(e?.message || e);
        if (isFatalSendError(lastError)) {
          // Nothing went out: put the row back so the next run picks it up.
          await ctx.persist(i, { status: "pending", error: lastError });
          emit({ type: "fatal", index: i, error: lastError });
          return { reason: "fatal", error: lastError };
        }
        if (attempt < RETRIES) {
          emit({ type: "retry", index: i, attempt, error: lastError });
          await wait(backoffMs(attempt), ctx);
        }
      }
    }
    if (lastError) {
      await ctx.persist(i, { status: "failed", error: lastError });
      emit({ type: "failed", index: i, error: lastError });
    }
    sentBefore = true;
  }
  return { reason: "done" };
}
