// Wrong-code limiter for short OTPs (4 digits = only 10,000 guesses). In memory, per process:
// shortcut: each pm2 worker counts on its own, so the real cap is max x workers; move to Redis if that gets too loose.
const tries = new Map();

export function assertNotLocked(key, { max = 6, windowMs = 15 * 60 * 1000 } = {}) {
  const hit = tries.get(key);
  if (hit && hit.until > Date.now() && hit.count >= max) {
    const error = new Error('Too many wrong codes. Please wait a few minutes and try again.');
    error.statusCode = 429;
    throw error;
  }
  if (hit && hit.until <= Date.now()) tries.delete(key);
  return windowMs;
}

export function recordFailure(key, windowMs = 15 * 60 * 1000) {
  const hit = tries.get(key);
  if (hit && hit.until > Date.now()) hit.count += 1;
  else tries.set(key, { count: 1, until: Date.now() + windowMs });
  if (tries.size > 5000) for (const [k, v] of tries) if (v.until <= Date.now()) tries.delete(k);
}

export const clearFailures = (key) => tries.delete(key);

/** Run `fn`; count a wrong-code error (message matches `isWrong`) against `key`, refuse once locked. */
export async function withAttemptLimit(key, fn, isWrong = /invalid|incorrect/i) {
  assertNotLocked(key);
  try {
    const result = await fn();
    clearFailures(key);
    return result;
  } catch (err) {
    if (isWrong.test(err?.message || '')) recordFailure(key);
    throw err;
  }
}
