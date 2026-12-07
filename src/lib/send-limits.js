// Send pacing and daily caps. Numbers follow macmerge's Gmail defaults:
// Workspace allows about 2000 messages a day per user, consumer Gmail about 500,
// and a steady 1 message per 5 s keeps bulk runs away from spam throttling.

export const GAP_DEFAULT_S = 5;
export const GAP_MIN_S = 2;
export const GAP_MAX_S = 30;
export const RETRIES = 3;

export const clampGap = (s) => Math.min(GAP_MAX_S, Math.max(GAP_MIN_S, Number(s) || GAP_DEFAULT_S));

// Consumer Gmail gets a lower default than a company (Workspace) domain.
export const defaultDailyCap = (email) => (/@(gmail|googlemail)\.com$/i.test(email || "") ? 400 : 1500);

// Local calendar day, so the counter resets at the user's midnight.
export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// How many of `wanted` messages can still go out today.
export function remainingToday(counter, cap, today = dayKey()) {
  const used = counter?.day === today ? counter.count : 0;
  return Math.max(0, cap - used);
}

export function bumpCounter(counter, today = dayKey()) {
  return counter?.day === today ? { day: today, count: counter.count + 1 } : { day: today, count: 1 };
}

// Errors where retrying the same row is pointless and the whole run should stop:
// sign-in problems, quota, or Thunderbird being offline.
export function isFatalSendError(message) {
  return /auth|login|password|oauth|credential|quota|limit exceeded|too many|offline|421|454|535|550 5\.4\.5/i.test(String(message || ""));
}

// Backoff before retry n (1-based): 2 s, 4 s, 8 s.
export const backoffMs = (n) => 1000 * 2 ** n;
