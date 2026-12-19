/**
 * Atlassian Document Format (ADF) to plain text, plus every URL in the document:
 * link marks, smart-link cards (inlineCard / blockCard / embedCard) and bare URLs.
 * Confluence links pasted into Jira usually become inlineCard nodes. Quoted text
 * (blockquote) is written with a leading "> " on each line, so the approval rules can
 * tell a quoted "Approved" from the commenter's own words.
 */

interface AdfNode {
  type?: string;
  text?: string;
  attrs?: Record<string, unknown>;
  marks?: { type?: string; attrs?: Record<string, unknown> }[];
  content?: AdfNode[];
}

export interface AdfText {
  text: string;
  links: string[];
}

const BLOCK_TYPES = new Set([
  'paragraph',
  'heading',
  'listItem',
  'codeBlock',
  'tableCell',
  'tableHeader',
  'panel',
  'blockCard',
  'embedCard',
  'decisionItem',
  'taskItem',
  'expand',
  'nestedExpand'
]);
const CARD_TYPES = new Set(['inlineCard', 'blockCard', 'embedCard']);
const BARE_URL = /https?:\/\/[^\s<>"')\]]+/g;

const stringAttr = (attrs: Record<string, unknown> | undefined, name: string): string | undefined => {
  const value = attrs?.[name];
  return typeof value === 'string' ? value : undefined;
};

export function adfToText(document: unknown): AdfText {
  const links: string[] = [];
  const addLink = (url: string | undefined): void => {
    const clean = url?.trim().replace(/[.,;:]+$/, '');
    if (clean && !links.includes(clean)) links.push(clean);
  };

  if (typeof document === 'string') {
    for (const match of document.matchAll(BARE_URL)) addLink(match[0]);
    return { text: document.trim(), links };
  }

  let out = '';
  const visit = (node: AdfNode): void => {
    const type = node.type ?? '';
    if (type === 'text') {
      const text = node.text ?? '';
      out += text;
      for (const mark of node.marks ?? []) {
        if (mark.type === 'link') addLink(stringAttr(mark.attrs, 'href'));
      }
      for (const match of text.matchAll(BARE_URL)) addLink(match[0]);
    } else if (type === 'hardBreak') {
      out += '\n';
    } else if (type === 'mention' || type === 'status') {
      out += stringAttr(node.attrs, 'text') ?? '';
    } else if (type === 'emoji') {
      out += stringAttr(node.attrs, 'text') ?? stringAttr(node.attrs, 'shortName') ?? '';
    } else if (CARD_TYPES.has(type)) {
      const url = stringAttr(node.attrs, 'url');
      addLink(url);
      out += url ?? '';
    } else if (type === 'blockquote') {
      const before = out;
      out = '';
      for (const child of node.content ?? []) visit(child);
      const quoted = out
        .split('\n')
        .filter((line) => line.trim() !== '')
        .map((line) => `> ${line}`);
      out = `${before}${quoted.join('\n')}\n`;
      return;
    }
    for (const child of node.content ?? []) visit(child);
    if (BLOCK_TYPES.has(type)) out += '\n';
  };

  if (document && typeof document === 'object') visit(document as AdfNode);
  // One line per block; empty lines carry no meaning for the controls.
  const text = out
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '')
    .join('\n')
    .trim();
  return { text, links };
}

/** Plain text as an ADF document, one paragraph per line (adfToText reads it back line by line). */
export function textToAdf(text: string): unknown {
  return {
    type: 'doc',
    version: 1,
    content: text.split('\n').map((line) => ({ type: 'paragraph', content: [{ type: 'text', text: line }] }))
  };
}
