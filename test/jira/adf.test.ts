import { describe, expect, it } from 'vitest';
import { adfToText } from '../../src/jira/adf';

const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content });
const p = (...content: unknown[]) => ({ type: 'paragraph', content });
const t = (text: string, marks?: unknown[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) });

describe('adfToText', () => {
  it('writes one line per paragraph', () => {
    expect(adfToText(doc(p(t('Approved for release 1.0')), p(t('Risk accepted.'))))).toEqual({
      text: 'Approved for release 1.0\nRisk accepted.',
      links: []
    });
  });

  it('keeps hard breaks, mentions, emoji and status lozenges as text', () => {
    const result = adfToText(
      doc(
        p(
          t('Approved'),
          { type: 'hardBreak' },
          { type: 'mention', attrs: { id: 'x', text: '@Bob' } },
          t(' '),
          { type: 'emoji', attrs: { shortName: ':white_check_mark:', text: '✅' } },
          t(' '),
          { type: 'status', attrs: { text: 'DONE' } }
        )
      )
    );
    expect(result.text).toBe('Approved\n@Bob ✅ DONE');
  });

  it('collects link marks and smart-link cards in order, without duplicates', () => {
    const wiki = 'https://acme.atlassian.net/wiki/spaces/PAY/pages/1/Risk';
    const result = adfToText(
      doc(
        p(t('See '), t('the risk page', [{ type: 'link', attrs: { href: wiki } }])),
        p({ type: 'inlineCard', attrs: { url: 'https://github.com/acme/pay/pull/42' } }),
        { type: 'blockCard', attrs: { url: wiki } },
        { type: 'embedCard', attrs: { url: 'https://example.com/embed' } }
      )
    );
    expect(result.links).toEqual([wiki, 'https://github.com/acme/pay/pull/42', 'https://example.com/embed']);
    expect(result.text).toContain('See the risk page');
    expect(result.text).toContain('https://github.com/acme/pay/pull/42');
  });

  it('reads nested lists, tables, panels and code blocks', () => {
    const result = adfToText(
      doc(
        { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('one'))] }, { type: 'listItem', content: [p(t('two'))] }] },
        { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p(t('cell'))] }] }] },
        { type: 'panel', content: [p(t('note'))] },
        { type: 'codeBlock', content: [t('rate_limit = 100')] },
        { type: 'rule' }
      )
    );
    expect(result.text).toBe('one\ntwo\ncell\nnote\nrate_limit = 100');
  });

  it('marks quoted text (blockquote) with "> " so a quoted approval is not an approval', () => {
    const result = adfToText(doc({ type: 'blockquote', content: [p(t('Approved')), p(t('second'))] }, p(t('My reply'))));
    expect(result.text).toBe('> Approved\n> second\nMy reply');
  });

  it('finds bare URLs in plain text', () => {
    expect(adfToText(doc(p(t('Risk: https://acme.atlassian.net/wiki/x/AbC, ok')))).links).toEqual([
      'https://acme.atlassian.net/wiki/x/AbC'
    ]);
  });

  it('accepts a plain string (API v2 style) and empty values', () => {
    expect(adfToText('Approved\nsee https://a.example/x')).toEqual({ text: 'Approved\nsee https://a.example/x', links: ['https://a.example/x'] });
    expect(adfToText(null)).toEqual({ text: '', links: [] });
    expect(adfToText(undefined)).toEqual({ text: '', links: [] });
    expect(adfToText({ type: 'doc', version: 1 })).toEqual({ text: '', links: [] });
  });

  it('ignores unknown node types but keeps their text children', () => {
    expect(adfToText(doc({ type: 'futureNode', content: [t('inner')] }, { type: 'mediaSingle', content: [{ type: 'media' }] })).text).toBe(
      'inner'
    );
  });
});
