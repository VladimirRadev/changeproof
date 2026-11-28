import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { canonicalJson } from '../../src/core/canonical-json';
import { sha256 } from '../../src/core/hash';

describe('canonicalJson', () => {
  it('sorts object keys recursively and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [3, 1, 2], c: null } })).toBe('{"a":{"c":null,"d":[3,1,2]},"b":1}');
  });

  it('produces the same text regardless of key insertion order', () => {
    const one = { version: '2.4', changes: [{ key: 'PAY-1', verdict: 'AUDIT_READY' }] };
    const two = { changes: [{ verdict: 'AUDIT_READY', key: 'PAY-1' }], version: '2.4' };
    expect(canonicalJson(one)).toBe(canonicalJson(two));
  });

  it('sorts keys by UTF-16 code units', () => {
    expect(canonicalJson({ b: 1, B: 2, á: 3, a: 4 })).toBe('{"B":2,"a":4,"b":1,"á":3}');
  });

  it('omits undefined object members', () => {
    expect(canonicalJson({ a: undefined, b: 2 })).toBe('{"b":2}');
  });

  it('escapes strings like JSON.stringify', () => {
    expect(canonicalJson({ s: 'line\n"quoted"   é' })).toBe(JSON.stringify({ s: 'line\n"quoted"   é' }));
  });

  it('writes numbers in their shortest form and -0 as 0', () => {
    expect(canonicalJson([1.5, 100, 1e21, -0, 0.1])).toBe('[1.5,100,1e+21,0,0.1]');
  });

  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['a bigint', 10n],
    ['a function', () => 1],
    ['a symbol', Symbol('x')],
    ['a Date', new Date(0)],
    ['a Map', new Map()],
    ['undefined in an array', [undefined]],
    ['undefined at the top level', undefined]
  ])('rejects %s', (_label, value) => {
    expect(() => canonicalJson(value)).toThrow(TypeError);
  });

  it('rejects cycles', () => {
    const value: Record<string, unknown> = {};
    value.self = value;
    expect(() => canonicalJson(value)).toThrow(/cycle/i);
  });

  it('allows the same object twice when it is not a cycle', () => {
    const shared = { x: 1 };
    expect(canonicalJson({ a: shared, b: shared })).toBe('{"a":{"x":1},"b":{"x":1}}');
  });
});

describe('sha256', () => {
  it('matches known test vectors', () => {
    expect(sha256('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('matches the classic pangram vector', () => {
    expect(sha256('The quick brown fox jumps over the lazy dog')).toBe(
      'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592'
    );
  });

  it('hashes text as UTF-8 bytes', () => {
    const utf8 = createHash('sha256').update(Buffer.from([0xc3, 0xa9])).digest('hex');
    expect(sha256('é')).toBe(utf8);
  });
});
