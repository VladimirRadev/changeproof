import { describe, expect, it } from 'vitest';
import { DAY_MS, endOfDayMs, formatUtc, isCalendarDate, toMillis } from '../../src/core/time';

describe('toMillis', () => {
  const utc = Date.UTC(2026, 10, 20, 12, 30, 15, 123);

  it.each([
    ['2026-11-20T12:30:15.123Z'],
    ['2026-11-20T14:30:15.123+0200'],
    ['2026-11-20T14:30:15.123+02:00'],
    ['2026-11-20T07:30:15.123-0500'],
    ['2026-11-20T12:30:15.123+0000']
  ])('reads %s as the same instant', (ts) => {
    expect(toMillis(ts)).toBe(utc);
  });

  it('accepts timestamps without milliseconds or seconds', () => {
    expect(toMillis('2026-11-20T12:30:15Z')).toBe(Date.UTC(2026, 10, 20, 12, 30, 15));
    expect(toMillis('2026-11-20T12:30+01:00')).toBe(Date.UTC(2026, 10, 20, 11, 30));
  });

  it('keeps only millisecond precision of longer fractions', () => {
    expect(toMillis('2026-11-20T12:30:15.123456Z')).toBe(utc);
    expect(toMillis('2026-11-20T12:30:15.1Z')).toBe(Date.UTC(2026, 10, 20, 12, 30, 15, 100));
  });

  it('orders an instant late on day D in UTC+2 before an instant early on D in UTC', () => {
    // 23:30 Sofia on 19 Nov is 21:30 UTC on 19 Nov; 00:15 UTC on 20 Nov is later.
    expect(toMillis('2026-11-19T23:30:00.000+0200')).toBeLessThan(toMillis('2026-11-20T00:15:00.000Z'));
  });

  it.each([['2026-11-20'], ['2026-11-20T12:30:15'], ['not a date'], ['2026-13-01T00:00:00Z'], ['']])(
    'rejects %j',
    (ts) => {
      expect(() => toMillis(ts)).toThrow(/timestamp/i);
    }
  );
});

describe('formatUtc', () => {
  it('formats an instant as a UTC minute', () => {
    expect(formatUtc(Date.UTC(2026, 0, 5, 7, 4, 59))).toBe('2026-01-05 07:04 UTC');
  });

  it('accepts an ISO string with an offset', () => {
    expect(formatUtc('2026-11-20T01:00:00.000+0200')).toBe('2026-11-19 23:00 UTC');
  });
});

describe('isCalendarDate', () => {
  it('accepts valid dates and rejects others', () => {
    expect(isCalendarDate('2026-02-28')).toBe(true);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('2026-2-3')).toBe(false);
    expect(isCalendarDate('2026-11-20T00:00:00Z')).toBe(false);
  });
});

describe('endOfDayMs', () => {
  it('ends the calendar day at 23:59:59.999 in UTC', () => {
    expect(endOfDayMs('2026-11-20', 'UTC')).toBe(Date.UTC(2026, 10, 20, 23, 59, 59, 999));
  });

  it('ends the calendar day in a zone east of UTC (Sofia, winter UTC+2)', () => {
    expect(endOfDayMs('2026-11-20', 'Europe/Sofia')).toBe(Date.UTC(2026, 10, 20, 21, 59, 59, 999));
  });

  it('ends the calendar day in a zone west of UTC (New York, winter UTC-5)', () => {
    expect(endOfDayMs('2026-11-20', 'America/New_York')).toBe(Date.UTC(2026, 10, 21, 4, 59, 59, 999));
  });

  it('uses the summer offset on a summer date (Sofia, UTC+3)', () => {
    expect(endOfDayMs('2026-07-01', 'Europe/Sofia')).toBe(Date.UTC(2026, 6, 1, 20, 59, 59, 999));
  });

  it('handles the day the clock moves back (Sofia, 25 Oct 2026 ends in UTC+2)', () => {
    expect(endOfDayMs('2026-10-25', 'Europe/Sofia')).toBe(Date.UTC(2026, 9, 25, 21, 59, 59, 999));
  });

  it('rejects a malformed date or unknown zone', () => {
    expect(() => endOfDayMs('20/11/2026', 'UTC')).toThrow(/date/i);
    expect(() => endOfDayMs('2026-11-20', 'Mars/Olympus')).toThrow();
  });

  it('exposes the length of a day', () => {
    expect(DAY_MS).toBe(24 * 60 * 60 * 1000);
  });
});
