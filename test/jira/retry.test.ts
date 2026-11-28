/** Finding 15: Jira answers 429 or 503 under load; ChangeProof retries a few times, then reports it. */
import { describe, expect, it, vi } from 'vitest';
import { retryDelayMs, withRetry } from '../../src/jira/retry';

const response = (status: number, retryAfter?: string) => ({
  status,
  headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? retryAfter ?? null : null) }
});

function sequence(...responses: ReturnType<typeof response>[]) {
  const send = vi.fn(async () => responses.shift()!);
  return send;
}

describe('withRetry', () => {
  it('retries HTTP 429 and 503 with growing waits, then returns the success', async () => {
    const sleep = vi.fn(async () => undefined);
    const send = sequence(response(429), response(503), response(200));
    expect((await withRetry(send, { sleep })).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[500], [1000]]);
  });

  it('waits as long as Retry-After says', async () => {
    const sleep = vi.fn(async () => undefined);
    await withRetry(sequence(response(429, '2'), response(200)), { sleep });
    expect(sleep).toHaveBeenCalledWith(2000);
  });

  it('gives up after three tries and returns the last answer', async () => {
    const sleep = vi.fn(async () => undefined);
    const send = sequence(response(503), response(503), response(503), response(200));
    expect((await withRetry(send, { sleep })).status).toBe(503);
    expect(send).toHaveBeenCalledTimes(3);
  });

  it('does not wait longer than the function time allows', async () => {
    const sleep = vi.fn(async () => undefined);
    const send = sequence(response(429, '60'), response(200));
    expect((await withRetry(send, { sleep })).status).toBe(429);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('never retries other answers', async () => {
    const sleep = vi.fn(async () => undefined);
    for (const status of [200, 400, 404, 500]) {
      const send = sequence(response(status), response(200));
      expect((await withRetry(send, { sleep })).status).toBe(status);
      expect(send).toHaveBeenCalledOnce();
    }
    expect(sleep).not.toHaveBeenCalled();
  });

  it('reads Retry-After as seconds or as an HTTP date', () => {
    const now = Date.UTC(2026, 10, 28, 12, 0, 0);
    expect(retryDelayMs('3', 0, now)).toBe(3000);
    expect(retryDelayMs('Sat, 28 Nov 2026 12:00:04 GMT', 0, now)).toBe(4000);
    expect(retryDelayMs('Sat, 28 Nov 2026 11:00:00 GMT', 1, now)).toBe(0);
    expect(retryDelayMs('soon', 1, now)).toBe(1000);
    expect(retryDelayMs(null, 0, now)).toBe(500);
  });

  it('sleeps for real by default', async () => {
    vi.useFakeTimers();
    try {
      const pending = withRetry(sequence(response(429), response(200)));
      await vi.advanceTimersByTimeAsync(500);
      expect((await pending).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });
});
