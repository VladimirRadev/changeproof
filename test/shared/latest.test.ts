/**
 * Finding 17: switching versions quickly on the release page let a slow answer for the
 * previous version overwrite the newer one. The page now keeps only the latest answer.
 */
import { describe, expect, it } from 'vitest';
import { createLatestGuard } from '../../src/shared/latest';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

describe('createLatestGuard', () => {
  it('applies only the answer to the newest request, whatever order the answers arrive in', async () => {
    const guard = createLatestGuard();
    const shown: string[] = [];
    const answers = { '2.3': deferred<string>(), '2.4': deferred<string>() };
    const load = (version: '2.3' | '2.4') => {
      const isCurrent = guard.begin();
      return answers[version].promise.then((view) => {
        if (isCurrent()) shown.push(view);
      });
    };
    const first = load('2.3');
    const second = load('2.4');
    answers['2.4'].resolve('view of 2.4');
    await second;
    answers['2.3'].resolve('view of 2.3');
    await first;
    expect(shown).toEqual(['view of 2.4']);
  });

  it('keeps an answer current while no newer request started', () => {
    const guard = createLatestGuard();
    const isCurrent = guard.begin();
    expect(isCurrent()).toBe(true);
    guard.begin();
    expect(isCurrent()).toBe(false);
  });
});
