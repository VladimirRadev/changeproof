/** Time helpers. Every comparison happens on epoch milliseconds, never on text. */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

// Jira sends `2026-11-20T14:30:15.123+0200`; ISO 8601 also allows `+02:00` and `Z`.
const TIMESTAMP =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:?\d{2})$/;
const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validDate(year: number, month: number, day: number): boolean {
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month);
}

/** Parses an ISO 8601 timestamp with an explicit offset into epoch milliseconds. */
export function toMillis(timestamp: string): number {
  const m = TIMESTAMP.exec(timestamp);
  if (!m) {
    throw new RangeError(`Invalid timestamp (an offset such as Z or +0200 is required): ${JSON.stringify(timestamp)}`);
  }
  const [, y, mo, d, h, mi, s = '0', frac = '0', offset] = m as unknown as string[];
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  const hour = Number(h);
  const minute = Number(mi);
  const second = Number(s);
  if (!validDate(year, month, day) || hour > 23 || minute > 59 || second > 59) {
    throw new RangeError(`Invalid timestamp (out of range): ${JSON.stringify(timestamp)}`);
  }
  const millis = Number((frac as string).padEnd(3, '0').slice(0, 3));
  let offsetMinutes = 0;
  if (offset !== 'Z') {
    const sign = offset!.startsWith('-') ? -1 : 1;
    const digits = offset!.slice(1).replace(':', '');
    offsetMinutes = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
  }
  return Date.UTC(year, month - 1, day, hour, minute, second, millis) - offsetMinutes * MINUTE_MS;
}

const pad = (n: number): string => String(n).padStart(2, '0');

/** Formats an instant as `YYYY-MM-DD HH:mm UTC`. */
export function formatUtc(instant: number | string): string {
  const date = new Date(typeof instant === 'number' ? instant : toMillis(instant));
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ` +
    `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`
  );
}

/** True for a real calendar date written as `YYYY-MM-DD`. */
export function isCalendarDate(value: string): boolean {
  const m = CALENDAR_DATE.exec(value);
  return m !== null && validDate(Number(m[1]), Number(m[2]), Number(m[3]));
}

/** Offset of `timeZone` from UTC at `instant`, in milliseconds (positive east of UTC). */
function zoneOffsetMs(timeZone: string, instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  }).formatToParts(new Date(instant));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  const wallClock = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  return wallClock - Math.floor(instant / 1000) * 1000;
}

/** The last millisecond of calendar day `date` (`YYYY-MM-DD`) in the IANA zone `timeZone`. */
export function endOfDayMs(date: string, timeZone: string): number {
  if (!isCalendarDate(date)) {
    throw new RangeError(`Invalid calendar date: ${JSON.stringify(date)}`);
  }
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  // Wall-clock midnight that starts the next day, then shift it by the zone offset valid at that moment.
  const nextMidnightWall = Date.UTC(y, m - 1, d + 1);
  let instant = nextMidnightWall - zoneOffsetMs(timeZone, nextMidnightWall);
  instant = nextMidnightWall - zoneOffsetMs(timeZone, instant);
  return instant - 1;
}

/** Human duration such as `1 day 13 h`, `3 days`, `5 h` or `12 min`. */
export function formatDuration(ms: number): string {
  const total = Math.max(0, ms);
  const days = Math.floor(total / DAY_MS);
  const hours = Math.floor((total % DAY_MS) / HOUR_MS);
  const parts: string[] = [];
  if (days > 0) parts.push(`${days} ${days === 1 ? 'day' : 'days'}`);
  if (hours > 0) parts.push(`${hours} h`);
  if (parts.length === 0) parts.push(`${Math.floor(total / MINUTE_MS)} min`);
  return parts.join(' ');
}

/** `1 day` / `3 days`. */
export function pluralDays(days: number): string {
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}
