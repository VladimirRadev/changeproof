import { describe, expect, it } from 'vitest';
import { firstLine, hasLabel, hasWord, inNames, joinOr, sameName } from '../../src/core/text';

describe('name matching', () => {
  it('compares names case-insensitively and ignores outer whitespace', () => {
    expect(sameName(' Ready for Release ', 'ready for release')).toBe(true);
    expect(sameName('Approved', 'Approve')).toBe(false);
    expect(sameName(null, 'Approved')).toBe(false);
  });

  it('finds a name in a list', () => {
    expect(inNames('APPROVED', ['Approved', 'Ready to deploy'])).toBe(true);
    expect(inNames('Done', ['Approved'])).toBe(false);
    expect(inNames(undefined, ['Approved'])).toBe(false);
  });

  it('matches labels exactly but case-insensitively', () => {
    expect(hasLabel(['Emergency-Change', 'pci'], 'emergency-change')).toBe(true);
    expect(hasLabel(['emergency-change-review'], 'emergency-change')).toBe(false);
  });
});

describe('hasWord', () => {
  it.each([
    ['test-report.pdf', true],
    ['Unit_Tests.xml', true],
    ['is tested by', true],
    ['TESTING evidence', true],
    ['latest-build.zip', false],
    ['contest.png', false],
    ['', false]
  ])('finds "test" at a word start in %j: %s', (text, expected) => {
    expect(hasWord(text, 'test')).toBe(expected);
  });

  it('treats regex characters in the keyword literally', () => {
    expect(hasWord('see c++ notes', 'c++')).toBe(true);
    expect(hasWord('see cxx notes', 'c++')).toBe(false);
  });

  it('never matches an empty keyword', () => {
    expect(hasWord('anything', '  ')).toBe(false);
  });
});

describe('firstLine', () => {
  it('returns the first non-empty line, trimmed', () => {
    expect(firstLine('\n  Approved for 2.4  \nrisk accepted')).toBe('Approved for 2.4');
    expect(firstLine('   ')).toBe('');
  });
});

describe('joinOr', () => {
  it('lists names for evidence text', () => {
    expect(joinOr([])).toBe('');
    expect(joinOr(['Approved'])).toBe('"Approved"');
    expect(joinOr(['Approved', 'Ready to deploy'])).toBe('"Approved" or "Ready to deploy"');
    expect(joinOr(['A', 'B', 'C'])).toBe('"A", "B" or "C"');
  });
});
