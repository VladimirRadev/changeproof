/** The sample-release writer over Forge: which answers it retries, and what it keeps of Jira's error body. */
import { describe, expect, it, vi } from 'vitest';

const requestJira = vi.hoisted(() => vi.fn());
vi.mock('@forge/api', () => ({
  default: { asApp: () => ({ requestJira }), asUser: () => ({ requestJira }) },
  route: (strings: TemplateStringsArray, ...values: unknown[]) => String.raw(strings, ...values)
}));

import { JiraApiError } from '../../src/jira/api';
import { createForgeSampleApi } from '../../src/jira/forge-client';

const answer = (status: number, body: string) => ({
  ok: status >= 200 && status < 300,
  status,
  headers: { get: (name: string) => (name.toLowerCase() === 'retry-after' ? '0' : null) },
  text: async () => body,
  json: async () => JSON.parse(body)
});

describe('createForgeSampleApi', () => {
  it('never repeats a POST after HTTP 503, because Jira may already have saved it', async () => {
    requestJira.mockReset().mockResolvedValueOnce(answer(503, '')).mockResolvedValueOnce(answer(201, '{"key":"CPS-2"}'));
    await expect(createForgeSampleApi('user').createIssue({ summary: 'x' })).rejects.toMatchObject({ status: 503 });
    expect(requestJira).toHaveBeenCalledOnce();
  });

  it('repeats a POST after HTTP 429 and a PUT after HTTP 503', async () => {
    requestJira.mockReset().mockResolvedValueOnce(answer(429, '')).mockResolvedValueOnce(answer(201, '{"key":"CPS-2"}'));
    expect(await createForgeSampleApi('user').createIssue({ summary: 'x' })).toBe('CPS-2');
    requestJira.mockReset().mockResolvedValueOnce(answer(503, '')).mockResolvedValueOnce(answer(204, ''));
    await createForgeSampleApi('app').assign('CPS-2', 'acc');
    expect(requestJira).toHaveBeenCalledTimes(2);
  });

  it("keeps Jira's error messages when the body is longer than 300 characters", async () => {
    const body = JSON.stringify({ errorMessages: [], errors: { customfield_10010: 'Team is required.' }, padding: 'x'.repeat(400) });
    requestJira.mockReset().mockResolvedValueOnce(answer(400, body));
    const error = (await createForgeSampleApi('user').createIssue({}).catch((e: unknown) => e)) as JiraApiError;
    expect(error).toBeInstanceOf(JiraApiError);
    expect(JSON.parse(error.detail)).toEqual({ errorMessages: [], errors: { customfield_10010: 'Team is required.' } });
  });

  it('cuts a body that is not JSON to 300 characters', async () => {
    requestJira.mockReset().mockResolvedValueOnce(answer(502, 'y'.repeat(500)));
    const error = (await createForgeSampleApi('user').getProject('CPS').catch((e: unknown) => e)) as JiraApiError;
    expect(error.detail).toBe('y'.repeat(300));
  });
});
