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

/** The block of one `- key:` list item at the given indent, up to the next item or the end of the list. */
function item(key: string, indent = '    '): string {
  const start = manifest.indexOf(`${indent}- key: ${key}\n`);
  if (start < 0) return '';
  const rest = manifest.slice(start + indent.length + 2);
  const end = rest.search(new RegExp(`\\n(?:${indent}- |\\s{0,${indent.length - 2}}\\S)`));
  return rest.slice(0, end < 0 ? undefined : end);
}

const listUnder = (block: string, name: string): string[] =>
  (new RegExp(`\\n\\s+${name}:\\n((?:\\s+- .*\\n?)+)`).exec(block)?.[1] ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('- '))
    .map((line) => line.slice(2));

/** A folded (`>`) description joined into one line, as Forge reads it. */
const folded = (block: string): string =>
  (/\n\s+description: >\n((?:\s{8,}.*\n?)+)/.exec(block)?.[1] ?? '').split('\n').map((l) => l.trim()).filter(Boolean).join(' ');

describe('Atlassian MCP server tools (rovo:mcp)', () => {
  const mcp = item('changeproof-mcp');
  const tools = listUnder(mcp, 'tools');

  it('exposes the read-only ChangeProof actions under a name of at most 30 characters', () => {
    expect(/\n\s+name: (.*)/.exec(mcp)?.[1]?.length).toBeLessThanOrEqual(30);
    expect(tools).toEqual(['get-change-evidence', 'explain-control', 'get-release-evidence', 'list-control-gaps', 'get-sealed-pack']);
  });

  it('points every tool at a GET action with a function and a description Forge accepts', () => {
    for (const tool of tools) {
      const action = item(tool);
      expect(action, tool).toMatch(/\n\s+actionVerb: GET\n/);
      const fn = /\n\s+function: (\S+)/.exec(action)?.[1] ?? '';
      expect(item(fn), `${tool} -> ${fn}`).toMatch(/\n\s+handler: index\.\w+Action/);
      expect(folded(action).length, tool).toBeGreaterThan(50);
      expect(folded(action).length, tool).toBeLessThanOrEqual(255);
    }
  });

  it('never exposes the sealing action to third-party agents', () => {
    expect(tools).not.toContain('seal-evidence-pack');
  });

  it('declares the app.rovo metadata required from 5 Jan 2027 within its limits', () => {
    const rovo = /\n {2}rovo:\n((?: {4}.*\n)+)/.exec(manifest)?.[1] ?? '';
    expect(/tag: (\S+)/.exec(rovo)?.[1]?.length).toBeLessThanOrEqual(8);
    const description = /description: (.*)/.exec(rovo)?.[1] ?? '';
    expect(description.length).toBeGreaterThan(0);
    expect(description.length).toBeLessThanOrEqual(100);
    const keywords = listUnder(`\n${rovo}`, 'keywords');
    expect(keywords.length).toBeGreaterThan(0);
    expect(keywords.join('').length).toBeLessThanOrEqual(50);
  });
});
