import type { CodeTemplate, UnifiedPost } from '../types';

export type TokenKind =
  | 'keyword'
  | 'type'
  | 'identifier'
  | 'string'
  | 'heading'
  | 'quote'
  | 'number'
  | 'comment'
  | 'punctuation'
  | 'operator'
  | 'plain';

export interface CodeToken {
  kind: TokenKind;
  text: string;
}

export interface CodeLine {
  lineNumber: number;
  tokens: CodeToken[];
  raw: string;
}

export interface FormatCodeOptions {
  wrapWidth?: number;
  startLine?: number;
}

const DEFAULT_WRAP_WIDTH = 110;

const SENTENCE_END_CJK = new Set(['。', '！', '？', '；']);
const SENTENCE_END_ASCII = new Set(['.', '!', '?', ';']);
const CLAUSE_END_CJK = new Set(['，', '、', '：']);
const CLAUSE_END_ASCII = new Set([',', ':']);
const CLOSING_MARKS = new Set([
  '”',
  '’',
  '」',
  '』',
  '）',
  '】',
  '》',
  '〉',
  '"',
  "'",
  ')',
  ']',
  '}',
]);
const NO_LINE_START = new Set([
  ...SENTENCE_END_CJK,
  ...SENTENCE_END_ASCII,
  ...CLAUSE_END_CJK,
  ...CLAUSE_END_ASCII,
  ...CLOSING_MARKS,
]);
const ASCII_WORD_RE = /^[A-Za-z0-9_./:@#%&?=+-]$/;

function charDisplayWidth(char: string): number {
  const code = char.codePointAt(0) ?? 0;
  if (code === 0) {
    return 0;
  }
  if (
    code >= 0x1100 &&
    (code <= 0x115f ||
      code === 0x2329 ||
      code === 0x232a ||
      (code >= 0x2e80 && code <= 0xa4cf && code !== 0x303f) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe10 && code <= 0xfe19) ||
      (code >= 0xfe30 && code <= 0xfe6f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      code >= 0x1f000)
  ) {
    return 2;
  }
  return 1;
}

function isWideChar(char: string): boolean {
  return charDisplayWidth(char) === 2;
}

function isWhitespaceChar(char: string | undefined): boolean {
  return char === ' ' || char === '\t';
}

function startsWithUrlAt(chars: string[], index: number): boolean {
  if (chars[index] !== 'h' && chars[index] !== 'H') {
    return false;
  }
  const probe = chars.slice(index, index + 8).join('').toLowerCase();
  return probe.startsWith('https://') || probe.startsWith('http://');
}

function findBreakIndex(
  chars: string[],
  prefixWidths: number[],
  start: number,
  width: number,
): number {
  const baseWidth = prefixWidths[start]!;
  let fitEnd = start + 1;
  while (fitEnd < chars.length && prefixWidths[fitEnd + 1]! - baseWidth <= width) {
    fitEnd += 1;
  }

  // Keep a leading URL unbroken on its own line rather than slicing mid-URL.
  if (startsWithUrlAt(chars, start)) {
    let urlEnd = start;
    while (urlEnd < chars.length && !isWhitespaceChar(chars[urlEnd])) {
      urlEnd += 1;
    }
    if (urlEnd > fitEnd) {
      return urlEnd;
    }
  }

  const minSentenceWidth = Math.floor(width * 0.48);
  const minClauseWidth = Math.floor(width * 0.5);
  const minSpaceWidth = Math.floor(width * 0.5);
  const minWordBoundaryWidth = Math.floor(width * 0.4);

  const absorbClosingMarks = (endIdx: number): number => {
    let idx = endIdx;
    while (idx < chars.length && CLOSING_MARKS.has(chars[idx]!)) {
      idx += 1;
    }
    return prefixWidths[idx]! - baseWidth <= width ? idx : -1;
  };

  let bestSentence = -1;
  let bestClause = -1;
  let bestSpace = -1;

  for (let i = start; i < fitEnd; i += 1) {
    const ch = chars[i]!;
    const next = chars[i + 1];

    if (SENTENCE_END_CJK.has(ch)) {
      const cand = absorbClosingMarks(i + 1);
      if (cand > start && prefixWidths[cand]! - baseWidth >= minSentenceWidth) {
        bestSentence = cand;
      }
      continue;
    }

    if (SENTENCE_END_ASCII.has(ch)) {
      const isEllipsis =
        ch === '.' && ((i > start && chars[i - 1] === '.') || next === '.');
      const followedByBoundary =
        next === undefined ||
        isWhitespaceChar(next) ||
        CLOSING_MARKS.has(next) ||
        isWideChar(next);
      if (!isEllipsis && followedByBoundary) {
        const cand = absorbClosingMarks(i + 1);
        if (cand > start && prefixWidths[cand]! - baseWidth >= minSentenceWidth) {
          bestSentence = cand;
        }
      }
      continue;
    }

    if (CLAUSE_END_CJK.has(ch)) {
      const cand = absorbClosingMarks(i + 1);
      if (cand > start && prefixWidths[cand]! - baseWidth >= minClauseWidth) {
        bestClause = cand;
      }
      continue;
    }

    if (CLAUSE_END_ASCII.has(ch) && isWhitespaceChar(next)) {
      const cand = i + 1;
      if (prefixWidths[cand]! - baseWidth >= minClauseWidth) {
        bestClause = cand;
      }
      continue;
    }

    if (isWhitespaceChar(ch)) {
      if (prefixWidths[i]! - baseWidth >= minSpaceWidth) {
        bestSpace = i;
      }
      continue;
    }

    if (
      i > start &&
      startsWithUrlAt(chars, i) &&
      prefixWidths[i]! - baseWidth >= minSpaceWidth
    ) {
      bestSpace = i;
    }
  }

  if (bestSentence > start) {
    return bestSentence;
  }
  if (bestClause > start) {
    return bestClause;
  }
  if (bestSpace > start) {
    return bestSpace;
  }

  for (
    let k = fitEnd;
    k > start + 1 && prefixWidths[k]! - baseWidth >= minWordBoundaryWidth;
    k -= 1
  ) {
    const prev = chars[k - 1]!;
    const next = chars[k]!;
    if (NO_LINE_START.has(next)) {
      continue;
    }
    if (ASCII_WORD_RE.test(prev) && ASCII_WORD_RE.test(next)) {
      continue;
    }
    return k;
  }

  return fitEnd;
}

function wrapSingleParagraph(trimmed: string, width: number): string[] {
  const chars = Array.from(trimmed);
  if (chars.length === 0) {
    return [];
  }

  const prefixWidths: number[] = new Array(chars.length + 1);
  prefixWidths[0] = 0;
  for (let i = 0; i < chars.length; i += 1) {
    prefixWidths[i + 1] = prefixWidths[i]! + charDisplayWidth(chars[i]!);
  }

  const result: string[] = [];
  let start = 0;

  while (start < chars.length) {
    while (start < chars.length && chars[start]!.trim() === '') {
      start += 1;
    }
    if (start >= chars.length) {
      break;
    }

    const baseWidth = prefixWidths[start]!;
    if (prefixWidths[chars.length]! - baseWidth <= width) {
      let end = chars.length;
      while (end > start && chars[end - 1]!.trim() === '') {
        end -= 1;
      }
      if (end > start) {
        result.push(chars.slice(start, end).join(''));
      }
      break;
    }

    const cut = Math.max(
      start + 1,
      findBreakIndex(chars, prefixWidths, start, width),
    );

    let headEnd = cut;
    while (headEnd > start && chars[headEnd - 1]!.trim() === '') {
      headEnd -= 1;
    }
    if (headEnd > start) {
      result.push(chars.slice(start, headEnd).join(''));
    }

    let nextStart = cut;
    while (nextStart < chars.length && chars[nextStart]!.trim() === '') {
      nextStart += 1;
    }
    if (nextStart <= start) {
      result.push(chars[start]!);
      nextStart = start + 1;
    }
    start = nextStart;
  }

  return result;
}

export function wrapTextLines(text: string, maxWidth = DEFAULT_WRAP_WIDTH): string[] {
  const normalized = (text ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (!normalized) {
    return ['(empty)'];
  }

  const width = Math.max(20, maxWidth);
  const paragraphs = normalized.split('\n');
  const output: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      output.push('');
      continue;
    }
    output.push(...wrapSingleParagraph(trimmed, width));
  }

  return output.length > 0 ? output : ['(empty)'];
}

function wrapParagraphList(items: string[], maxWidth: number): string[] {
  const wrapped: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (!trimmed) {
      continue;
    }
    for (const line of wrapTextLines(trimmed, maxWidth)) {
      if (line.length > 0) {
        wrapped.push(line);
      }
    }
  }
  return wrapped;
}

export function escapeCommentText(text: string, template: CodeTemplate): string {
  const cleaned = (text ?? '').replace(/\r?\n/g, ' ');
  switch (template) {
    case 'ts':
      return cleaned.replace(/\*\//g, '* /');
    case 'python':
      return cleaned.replace(/"""/g, '\\"\\"\\"');
    case 'go':
      return cleaned;
    case 'json':
      return JSON.stringify(cleaned).slice(1, -1);
  }
}

function escapeSingleQuoted(text: string): string {
  return (text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\r?\n/g, ' ');
}

function escapeDoubleQuoted(text: string): string {
  return (text ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, ' ');
}

export function sanitizeIdentifier(input: string, fallback = 'Item'): string {
  const cleaned = (input ?? '')
    .replace(/[^a-zA-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 28);
  if (!cleaned) {
    return fallback;
  }
  if (/^[0-9]/.test(cleaned)) {
    return `N_${cleaned}`;
  }
  return cleaned;
}

function makeLine(lineNumber: number, tokens: CodeToken[]): CodeLine {
  return {
    lineNumber,
    tokens,
    raw: tokens.map((t) => t.text).join(''),
  };
}

export function formatFileHeader(
  platform: string,
  tabKey: string,
  template: CodeTemplate,
): CodeLine[] {
  if (template === 'json') {
    return [];
  }

  if (template === 'ts') {
    return [
      makeLine(1, [
        { kind: 'comment', text: `// @file src/${platform}/${tabKey}.ts` },
      ]),
      makeLine(2, [
        { kind: 'keyword', text: 'import' },
        { kind: 'plain', text: ' ' },
        { kind: 'keyword', text: 'type' },
        { kind: 'plain', text: ' ' },
        { kind: 'punctuation', text: '{ ' },
        { kind: 'type', text: 'FeedItem' },
        { kind: 'punctuation', text: ' }' },
        { kind: 'plain', text: ' ' },
        { kind: 'keyword', text: 'from' },
        { kind: 'plain', text: ' ' },
        { kind: 'string', text: "'./types'" },
        { kind: 'punctuation', text: ';' },
      ]),
      makeLine(3, [
        { kind: 'keyword', text: 'export' },
        { kind: 'plain', text: ' ' },
        { kind: 'keyword', text: 'const' },
        { kind: 'plain', text: ' ' },
        { kind: 'identifier', text: 'feed' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'type', text: 'FeedItem' },
        { kind: 'punctuation', text: '[] = [' },
      ]),
    ];
  }

  if (template === 'python') {
    return [
      makeLine(1, [
        { kind: 'comment', text: `# @file src/${platform}/${tabKey}.py` },
      ]),
      makeLine(2, [
        { kind: 'identifier', text: 'feed' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'type', text: 'list' },
        { kind: 'punctuation', text: '[' },
        { kind: 'type', text: 'dict' },
        { kind: 'punctuation', text: '] = [' },
      ]),
    ];
  }

  const pkg = sanitizeIdentifier(platform, 'feed').toLowerCase();
  return [
    makeLine(1, [
      {
        kind: 'comment',
        text: `// Package ${pkg} mirrors src/${platform}/${tabKey}.go`,
      },
    ]),
    makeLine(2, [
      { kind: 'keyword', text: 'package' },
      { kind: 'plain', text: ' ' },
      { kind: 'identifier', text: pkg },
    ]),
    makeLine(3, [
      { kind: 'keyword', text: 'var' },
      { kind: 'plain', text: ' ' },
      { kind: 'identifier', text: 'feed' },
      { kind: 'plain', text: ' ' },
      { kind: 'operator', text: '=' },
      { kind: 'plain', text: ' ' },
      { kind: 'punctuation', text: '[]' },
      { kind: 'type', text: 'FeedItem' },
      { kind: 'punctuation', text: '{' },
    ]),
  ];
}

export function formatFileFooter(
  template: CodeTemplate,
  startLine: number,
): CodeLine[] {
  switch (template) {
    case 'ts':
      return [makeLine(startLine, [{ kind: 'punctuation', text: '];' }])];
    case 'python':
      return [makeLine(startLine, [{ kind: 'punctuation', text: ']' }])];
    case 'go':
      return [makeLine(startLine, [{ kind: 'punctuation', text: '}' }])];
    case 'json':
      return [];
  }
}

function buildAuthorLabel(post: UnifiedPost): string {
  const name = post.author?.name?.trim() || 'anonymous';
  const handle = post.author?.handle?.trim();
  return handle ? `${name} (${handle})` : name;
}

function isDistinctTitle(
  title: string | undefined,
  body: string | undefined,
): boolean {
  const t = (title ?? '').replace(/\s+/g, ' ').trim();
  if (!t) {
    return false;
  }
  const b = (body ?? '').replace(/\s+/g, ' ').trim();
  if (!b) {
    return true;
  }
  return !b.startsWith(t);
}

function splitBodyAndQuotes(body: string): {
  paragraphs: string[];
  quotes: string[];
} {
  const normalized = (body ?? '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const rawLines = normalized.split('\n');
  const paragraphs: string[] = [];
  const quotes: string[] = [];

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      continue;
    }
    const quoteMatch = trimmed.match(/^>\s*Quote:\s*(.*)$/i);
    if (quoteMatch) {
      const q = quoteMatch[1]?.trim() ?? '';
      if (q) {
        quotes.push(q);
      }
      continue;
    }
    paragraphs.push(trimmed);
  }

  if (paragraphs.length === 0 && quotes.length === 0) {
    paragraphs.push('(empty)');
  }

  return { paragraphs, quotes };
}

function getShortTimeLabel(publishedAt: string | undefined): string {
  const pub = (publishedAt ?? '').trim();
  if (!pub || pub.length > 16 || /^\d{4}-\d{2}-\d{2}/.test(pub)) {
    return '';
  }
  return pub.replace(/\r?\n/g, ' ');
}

const postCodeCache = new WeakMap<UnifiedPost, Map<string, CodeLine[]>>();

/**
 * Returns cached 0-based relative code lines for a post so callers can assign
 * global line numbers with an O(N) prefix-sum pass without re-wrapping text.
 */
export function getCachedPostCodeLines(
  post: UnifiedPost,
  template: CodeTemplate,
  wrapWidth = DEFAULT_WRAP_WIDTH,
): readonly CodeLine[] {
  const cacheKey = `${template}:${wrapWidth}`;
  let byTemplate = postCodeCache.get(post);
  const cached = byTemplate?.get(cacheKey);
  if (cached) {
    return cached;
  }

  const computed = buildPostCodeLines(post, template, wrapWidth, 0);
  if (!byTemplate) {
    byTemplate = new Map<string, CodeLine[]>();
    postCodeCache.set(post, byTemplate);
  }
  byTemplate.set(cacheKey, computed);
  return computed;
}

export function formatPostAsCode(
  post: UnifiedPost,
  template: CodeTemplate,
  options: FormatCodeOptions = {},
): CodeLine[] {
  const startLine = options.startLine ?? 1;
  const wrapWidth = options.wrapWidth ?? DEFAULT_WRAP_WIDTH;
  const relativeLines = getCachedPostCodeLines(post, template, wrapWidth);
  return relativeLines.map((line) => ({
    lineNumber: startLine + line.lineNumber,
    tokens: line.tokens,
    raw: line.raw,
  }));
}

function buildPostCodeLines(
  post: UnifiedPost,
  template: CodeTemplate,
  wrapWidth: number,
  startLine: number,
): CodeLine[] {
  let lineNo = startLine;
  const lines: CodeLine[] = [];

  const push = (tokens: CodeToken[]) => {
    lines.push(makeLine(lineNo, tokens));
    lineNo += 1;
  };

  const authorLabel = buildAuthorLabel(post);
  const titleText = post.title?.trim() ?? '';
  const showTitle = isDistinctTitle(post.title, post.body);
  const rawSplit = splitBodyAndQuotes(post.body);
  const paragraphs = wrapParagraphList(rawSplit.paragraphs, wrapWidth);
  const quotes = wrapParagraphList(rawSplit.quotes, wrapWidth);
  const hasCounts =
    post.metrics?.likes !== undefined || post.metrics?.replies !== undefined;
  const likes = post.metrics?.likes ?? 0;
  const replies = post.metrics?.replies ?? 0;
  const heat = post.metrics?.heat?.trim();
  const shortTime = getShortTimeLabel(post.publishedAt);

  if (template === 'ts') {
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'punctuation', text: '{' },
    ]);
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'identifier', text: 'author' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'string', text: `'${escapeSingleQuoted(authorLabel)}'` },
      { kind: 'punctuation', text: ',' },
      ...(shortTime
        ? [{ kind: 'comment' as const, text: ` // ${escapeCommentText(shortTime, 'ts')}` }]
        : []),
    ]);
    if (showTitle) {
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'identifier', text: 'title' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'heading', text: `'${escapeSingleQuoted(titleText)}'` },
        { kind: 'punctuation', text: ',' },
      ]);
    }
    if (paragraphs.length > 0) {
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'identifier', text: 'content' },
        { kind: 'punctuation', text: ': [' },
      ]);
      for (const para of paragraphs) {
        push([
          { kind: 'plain', text: '      ' },
          { kind: 'string', text: `'${escapeSingleQuoted(para)}'` },
          { kind: 'punctuation', text: ',' },
        ]);
      }
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'punctuation', text: '],' },
      ]);
    }
    if (quotes.length > 0) {
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'identifier', text: 'quote' },
        { kind: 'punctuation', text: ': [' },
      ]);
      for (const q of quotes) {
        push([
          { kind: 'plain', text: '      ' },
          { kind: 'quote', text: `'${escapeSingleQuoted(q)}'` },
          { kind: 'punctuation', text: ',' },
        ]);
      }
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'punctuation', text: '],' },
      ]);
    }
    if (!hasCounts && heat) {
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'identifier', text: 'metrics' },
        { kind: 'punctuation', text: ': { ' },
        { kind: 'identifier', text: 'heat' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'string', text: `'${escapeSingleQuoted(heat)}'` },
        { kind: 'punctuation', text: ' },' },
      ]);
    } else {
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'identifier', text: 'metrics' },
        { kind: 'punctuation', text: ': { ' },
        { kind: 'identifier', text: 'likes' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'number', text: String(likes) },
        { kind: 'punctuation', text: ', ' },
        { kind: 'identifier', text: 'replies' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'number', text: String(replies) },
        ...(heat
          ? [
              { kind: 'punctuation' as const, text: ', ' },
              { kind: 'identifier' as const, text: 'heat' },
              { kind: 'punctuation' as const, text: ': ' },
              { kind: 'string' as const, text: `'${escapeSingleQuoted(heat)}'` },
            ]
          : []),
        { kind: 'punctuation', text: ' },' },
      ]);
    }
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'punctuation', text: '},' },
    ]);
    return lines;
  }

  if (template === 'python') {
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'punctuation', text: '{' },
    ]);
    push([
      { kind: 'plain', text: '        ' },
      { kind: 'identifier', text: '"author"' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'string', text: `"${escapeDoubleQuoted(authorLabel)}"` },
      { kind: 'punctuation', text: ',' },
    ]);
    if (showTitle) {
      push([
        { kind: 'plain', text: '        ' },
        { kind: 'identifier', text: '"title"' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'heading', text: `"${escapeDoubleQuoted(titleText)}"` },
        { kind: 'punctuation', text: ',' },
      ]);
    }
    if (paragraphs.length > 0) {
      push([
        { kind: 'plain', text: '        ' },
        { kind: 'identifier', text: '"content"' },
        { kind: 'punctuation', text: ': [' },
      ]);
      for (const para of paragraphs) {
        push([
          { kind: 'plain', text: '            ' },
          { kind: 'string', text: `"${escapeDoubleQuoted(para)}"` },
          { kind: 'punctuation', text: ',' },
        ]);
      }
      push([
        { kind: 'plain', text: '        ' },
        { kind: 'punctuation', text: '],' },
      ]);
    }
    if (quotes.length > 0) {
      push([
        { kind: 'plain', text: '        ' },
        { kind: 'identifier', text: '"quote"' },
        { kind: 'punctuation', text: ': [' },
      ]);
      for (const q of quotes) {
        push([
          { kind: 'plain', text: '            ' },
          { kind: 'quote', text: `"${escapeDoubleQuoted(q)}"` },
          { kind: 'punctuation', text: ',' },
        ]);
      }
      push([
        { kind: 'plain', text: '        ' },
        { kind: 'punctuation', text: '],' },
      ]);
    }
    if (!hasCounts && heat) {
      push([
        { kind: 'plain', text: '        ' },
        { kind: 'identifier', text: '"metrics"' },
        { kind: 'punctuation', text: ': {' },
        { kind: 'identifier', text: '"heat"' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'string', text: `"${escapeDoubleQuoted(heat)}"` },
        { kind: 'punctuation', text: '},' },
      ]);
    } else {
      push([
        { kind: 'plain', text: '        ' },
        { kind: 'identifier', text: '"metrics"' },
        { kind: 'punctuation', text: ': {' },
        { kind: 'identifier', text: '"likes"' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'number', text: String(likes) },
        { kind: 'punctuation', text: ', ' },
        { kind: 'identifier', text: '"replies"' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'number', text: String(replies) },
        ...(heat
          ? [
              { kind: 'punctuation' as const, text: ', ' },
              { kind: 'identifier' as const, text: '"heat"' },
              { kind: 'punctuation' as const, text: ': ' },
              { kind: 'string' as const, text: `"${escapeDoubleQuoted(heat)}"` },
            ]
          : []),
        { kind: 'punctuation', text: '},' },
      ]);
    }
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'punctuation', text: '},' },
    ]);
    return lines;
  }

  if (template === 'go') {
    push([
      { kind: 'plain', text: '\t' },
      { kind: 'punctuation', text: '{' },
    ]);
    push([
      { kind: 'plain', text: '\t\t' },
      { kind: 'identifier', text: 'Author' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'string', text: `"${escapeDoubleQuoted(authorLabel)}"` },
      { kind: 'punctuation', text: ',' },
    ]);
    if (showTitle) {
      push([
        { kind: 'plain', text: '\t\t' },
        { kind: 'identifier', text: 'Title' },
        { kind: 'punctuation', text: ':  ' },
        { kind: 'heading', text: `"${escapeDoubleQuoted(titleText)}"` },
        { kind: 'punctuation', text: ',' },
      ]);
    }
    if (paragraphs.length > 0) {
      push([
        { kind: 'plain', text: '\t\t' },
        { kind: 'identifier', text: 'Content' },
        { kind: 'punctuation', text: ': []' },
        { kind: 'type', text: 'string' },
        { kind: 'punctuation', text: '{' },
      ]);
      for (const para of paragraphs) {
        push([
          { kind: 'plain', text: '\t\t\t' },
          { kind: 'string', text: `"${escapeDoubleQuoted(para)}"` },
          { kind: 'punctuation', text: ',' },
        ]);
      }
      push([
        { kind: 'plain', text: '\t\t' },
        { kind: 'punctuation', text: '},' },
      ]);
    }
    if (quotes.length > 0) {
      push([
        { kind: 'plain', text: '\t\t' },
        { kind: 'identifier', text: 'Quote' },
        { kind: 'punctuation', text: ': []' },
        { kind: 'type', text: 'string' },
        { kind: 'punctuation', text: '{' },
      ]);
      for (const q of quotes) {
        push([
          { kind: 'plain', text: '\t\t\t' },
          { kind: 'quote', text: `"${escapeDoubleQuoted(q)}"` },
          { kind: 'punctuation', text: ',' },
        ]);
      }
      push([
        { kind: 'plain', text: '\t\t' },
        { kind: 'punctuation', text: '},' },
      ]);
    }
    if (!hasCounts && heat) {
      push([
        { kind: 'plain', text: '\t\t' },
        { kind: 'identifier', text: 'Metrics' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'type', text: 'Metrics' },
        { kind: 'punctuation', text: '{' },
        { kind: 'identifier', text: 'Heat' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'string', text: `"${escapeDoubleQuoted(heat)}"` },
        { kind: 'punctuation', text: '},' },
      ]);
    } else {
      push([
        { kind: 'plain', text: '\t\t' },
        { kind: 'identifier', text: 'Metrics' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'type', text: 'Metrics' },
        { kind: 'punctuation', text: '{' },
        { kind: 'identifier', text: 'Likes' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'number', text: String(likes) },
        { kind: 'punctuation', text: ', ' },
        { kind: 'identifier', text: 'Replies' },
        { kind: 'punctuation', text: ': ' },
        { kind: 'number', text: String(replies) },
        ...(heat
          ? [
              { kind: 'punctuation' as const, text: ', ' },
              { kind: 'identifier' as const, text: 'Heat' },
              { kind: 'punctuation' as const, text: ': ' },
              { kind: 'string' as const, text: `"${escapeDoubleQuoted(heat)}"` },
            ]
          : []),
        { kind: 'punctuation', text: '},' },
      ]);
    }
    push([
      { kind: 'plain', text: '\t' },
      { kind: 'punctuation', text: '},' },
    ]);
    return lines;
  }

  // JSON template (strictly valid JSON)
  push([{ kind: 'punctuation', text: '{' }]);
  push([
    { kind: 'plain', text: '  ' },
    { kind: 'identifier', text: '"author"' },
    { kind: 'punctuation', text: ': ' },
    { kind: 'string', text: JSON.stringify(authorLabel) },
    { kind: 'punctuation', text: ',' },
  ]);
  if (showTitle) {
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'identifier', text: '"title"' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'heading', text: JSON.stringify(titleText) },
      { kind: 'punctuation', text: ',' },
    ]);
  }
  if (paragraphs.length > 0) {
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'identifier', text: '"content"' },
      { kind: 'punctuation', text: ': [' },
    ]);
    paragraphs.forEach((para, idx) => {
      const suffix = idx < paragraphs.length - 1 ? ',' : '';
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'string', text: JSON.stringify(para) },
        ...(suffix ? [{ kind: 'punctuation' as const, text: suffix }] : []),
      ]);
    });
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'punctuation', text: '],' },
    ]);
  }
  if (quotes.length > 0) {
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'identifier', text: '"quote"' },
      { kind: 'punctuation', text: ': [' },
    ]);
    quotes.forEach((q, idx) => {
      const suffix = idx < quotes.length - 1 ? ',' : '';
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'quote', text: JSON.stringify(q) },
        ...(suffix ? [{ kind: 'punctuation' as const, text: suffix }] : []),
      ]);
    });
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'punctuation', text: '],' },
    ]);
  }
  if (!hasCounts && heat) {
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'identifier', text: '"metrics"' },
      { kind: 'punctuation', text: ': { ' },
      { kind: 'identifier', text: '"heat"' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'string', text: JSON.stringify(heat) },
      { kind: 'punctuation', text: ' }' },
    ]);
  } else {
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'identifier', text: '"metrics"' },
      { kind: 'punctuation', text: ': { ' },
      { kind: 'identifier', text: '"likes"' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'number', text: String(likes) },
      { kind: 'punctuation', text: ', ' },
      { kind: 'identifier', text: '"replies"' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'number', text: String(replies) },
      ...(heat
        ? [
            { kind: 'punctuation' as const, text: ', ' },
            { kind: 'identifier' as const, text: '"heat"' },
            { kind: 'punctuation' as const, text: ': ' },
            { kind: 'string' as const, text: JSON.stringify(heat) },
          ]
        : []),
      { kind: 'punctuation', text: ' }' },
    ]);
  }
  push([{ kind: 'punctuation', text: '}' }]);

  return lines;
}
