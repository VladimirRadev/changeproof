/**
 * Retries a Jira request that was answered HTTP 429 (rate limited) or 503 (busy): at most
 * three tries in total, waiting as long as `Retry-After` says, or 0.5 s and then 1 s. A
 * wait longer than 5 s is not attempted, because a Forge function has 25 s in total; the
 * last answer is returned and the caller reports it in plain words.
 */
export interface RetryableResponse {
  status: number;
  headers: { get(name: string): string | null };
}

export interface RetryOptions {
  /** Total tries, default 3. */
  attempts?: number;
  /** Longest single wait in milliseconds, default 5000. */
  maxWaitMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  /** Statuses to retry, default 429 and 503. */
  retryOn?: ReadonlySet<number>;
}

const RETRY_STATUSES = new Set([429, 503]);
const BASE_DELAY_MS = 500;

/** Milliseconds to wait before try `attempt + 1`: `Retry-After` (seconds or HTTP date), else 0.5 s, 1 s, 2 s, … */
export function retryDelayMs(retryAfter: string | null, attempt: number, nowMs: number): number {
  const value = retryAfter?.trim() ?? '';
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  if (!Number.isNaN(date)) return Math.max(0, date - nowMs);
  return BASE_DELAY_MS * 2 ** attempt;
}

const realSleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

export async function withRetry<R extends RetryableResponse>(send: () => Promise<R>, options: RetryOptions = {}): Promise<R> {
  const attempts = options.attempts ?? 3;
  const maxWaitMs = options.maxWaitMs ?? 5000;
  const sleep = options.sleep ?? realSleep;
  const now = options.now ?? Date.now;
  const retryOn = options.retryOn ?? RETRY_STATUSES;
  for (let attempt = 0; ; attempt++) {
    const response = await send();
    if (!retryOn.has(response.status) || attempt + 1 >= attempts) return response;
    const wait = retryDelayMs(response.headers.get('Retry-After'), attempt, now());
    if (wait > maxWaitMs) return response;
    await sleep(wait);
  }
}
