/** Finding 12: the agent must make sense on a fresh site, where no project PAY exists. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');

function conversationStarters(): string[] {
  const block = /conversationStarters:\n((?:\s+- .*\n)+)/.exec(manifest)?.[1] ?? '';
  return block
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2));
}

describe('Rovo conversation starters', () => {
  it('has six starters that name no demo project, version or work item', () => {
    const starters = conversationStarters();
    expect(starters).toHaveLength(6);
    for (const starter of starters) {
      expect(starter).not.toMatch(/\bPAY\b|PAY-\d|\b\d+\.\d+\b/);
    }
  });
});
