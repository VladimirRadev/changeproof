/**
 * Canonical JSON: one exact text for one value, so that a SHA-256 over it is a stable
 * fingerprint. Object keys are sorted by UTF-16 code units (as in RFC 8785), there is
 * no whitespace, strings and numbers are written as JSON.stringify writes them, and
 * members whose value is `undefined` are left out. Anything that is not plain JSON
 * (NaN, Infinity, bigint, functions, symbols, Dates, Maps, class instances, cycles)
 * throws a TypeError instead of being silently converted.
 */
export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function write(value: unknown, ancestors: Set<object>): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'string':
      return JSON.stringify(value);
    case 'number':
      if (!Number.isFinite(value)) throw new TypeError(`Cannot canonicalize the number ${value}`);
      return JSON.stringify(value);
    case 'object':
      break;
    default:
      throw new TypeError(`Cannot canonicalize a value of type ${typeof value}`);
  }

  const object = value as object;
  if (ancestors.has(object)) throw new TypeError('Cannot canonicalize a cycle');
  ancestors.add(object);
  try {
    if (Array.isArray(object)) {
      return `[${object
        .map((item) => {
          if (item === undefined) throw new TypeError('Cannot canonicalize undefined inside an array');
          return write(item, ancestors);
        })
        .join(',')}]`;
    }
    if (!isPlainObject(object)) {
      throw new TypeError(`Cannot canonicalize an instance of ${object.constructor?.name ?? 'an unknown class'}`);
    }
    const record = object as Record<string, unknown>;
    const members = Object.keys(record)
      .filter((key) => record[key] !== undefined)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${write(record[key], ancestors)}`);
    return `{${members.join(',')}}`;
  } finally {
    ancestors.delete(object);
  }
}

export function canonicalJson(value: unknown): string {
  if (value === undefined) throw new TypeError('Cannot canonicalize undefined');
  return write(value, new Set());
}
