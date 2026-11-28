/** Text helpers shared by the controls. All matching is case-insensitive. */

const norm = (value: string): string => value.trim().toLowerCase();

export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  return typeof a === 'string' && typeof b === 'string' && norm(a) === norm(b);
}

export function inNames(name: string | null | undefined, names: readonly string[]): boolean {
  return names.some((candidate) => sameName(name, candidate));
}

export function hasLabel(labels: readonly string[], label: string): boolean {
  return inNames(label, labels);
}

const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * True when `keyword` starts a word in `text`: `test` matches `unit-tests.xml`,
 * `Tested` and `is tested by`, but not `latest` or `contest`.
 */
export function hasWord(text: string, keyword: string): boolean {
  const word = keyword.trim();
  if (word === '') return false;
  return new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(word)}`, 'iu').test(text);
}

/** `text` cut to at most `max` characters, ending in `…` when it was cut. */
export function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** First non-empty line, trimmed. */
export function firstLine(text: string): string {
  return (
    text
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}

/** `"A"`, `"A" or "B"`, `"A", "B" or "C"`. */
export function joinOr(names: readonly string[]): string {
  return listOr(names.map((n) => `"${n}"`));
}

function joinWords(names: readonly string[], conjunction: string): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} ${conjunction} ${names[names.length - 1]}`;
}

/** `A`, `A and B`, `A, B and C`. */
export function joinAnd(names: readonly string[]): string {
  return joinWords(names, 'and');
}

/** `A`, `A or B`, `A, B or C` (no quotes). */
export function listOr(names: readonly string[]): string {
  return joinWords(names, 'or');
}
