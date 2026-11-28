/**
 * Atlassian Document Format (ADF) to plain text, plus every URL in the document:
 * link marks, smart-link cards (inlineCard / blockCard / embedCard) and bare URLs.
 * Confluence links pasted into Jira usually become inlineCard nodes.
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
  'blockquote',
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
