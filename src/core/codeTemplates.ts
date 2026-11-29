import type { CodeTemplate, UnifiedPost } from '../types';

export type TokenKind =
  | 'keyword'
  | 'type'
  | 'identifier'
  | 'string'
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

const DEFAULT_WRAP_WIDTH = 72;

function isWideChar(char: string): boolean {
  const code = char.charCodeAt(0);
  return code > 0x2e80;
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

    let current = '';
    let currentWidth = 0;
    let lastSpaceIdx = -1;

    for (const ch of trimmed) {
      const chWidth = isWideChar(ch) ? 2 : 1;

      if (currentWidth + chWidth > width && current.length > 0) {
        if (lastSpaceIdx > Math.floor(current.length * 0.4)) {
          const head = current.slice(0, lastSpaceIdx).trimEnd();
          const tail = current.slice(lastSpaceIdx + 1);
          output.push(head);
          current = tail + ch;
          currentWidth = Array.from(current).reduce(
            (sum, c) => sum + (isWideChar(c) ? 2 : 1),
            0,
          );
          lastSpaceIdx = current.lastIndexOf(' ');
          continue;
        }
        output.push(current.trimEnd());
        current = ch === ' ' ? '' : ch;
        currentWidth = current ? chWidth : 0;
        lastSpaceIdx = -1;
        continue;
      }

      current += ch;
      currentWidth += chWidth;
      if (ch === ' ') {
        lastSpaceIdx = current.length - 1;
      }
    }

    if (current.trim().length > 0) {
      output.push(current.trimEnd());
    }
  }

  return output.length > 0 ? output : ['(empty)'];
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

function buildAuthorLabel(post: UnifiedPost): string {
  const name = post.author?.name?.trim() || 'anonymous';
  const handle = post.author?.handle?.trim();
  return handle ? `${name} (${handle})` : name;
}

function buildMediaNote(post: UnifiedPost): string | null {
  if (!post.media || post.media.length === 0) {
    return null;
  }
  const images = post.media.filter((m) => m.type === 'image').length;
  const videos = post.media.filter((m) => m.type === 'video').length;
  const parts: string[] = [];
  if (images > 0) parts.push(`${images} image${images > 1 ? 's' : ''}`);
  if (videos > 0) parts.push(`${videos} video${videos > 1 ? 's' : ''}`);
  return `[media: ${parts.join(', ')} - hold Shift to peek]`;
}

export function formatPostAsCode(
  post: UnifiedPost,
  template: CodeTemplate,
  options: FormatCodeOptions = {},
): CodeLine[] {
  const wrapWidth = options.wrapWidth ?? DEFAULT_WRAP_WIDTH;
  let lineNo = options.startLine ?? 1;
  const lines: CodeLine[] = [];

  const push = (tokens: CodeToken[]) => {
    lines.push(makeLine(lineNo, tokens));
    lineNo += 1;
  };

  const safeId = sanitizeIdentifier(post.id, 'Thread');
  const titleText = post.title?.trim() || `${post.platform}/${post.tabKey}`;
  const authorLabel = buildAuthorLabel(post);
  const bodyLines = wrapTextLines(post.body, wrapWidth);
  const mediaNote = buildMediaNote(post);
  const likes = post.metrics?.likes ?? 0;
  const replies = post.metrics?.replies ?? 0;

  if (template === 'ts') {
    push([{ kind: 'comment', text: '/**' }]);
    push([
      {
        kind: 'comment',
        text: ` * @title ${escapeCommentText(titleText, 'ts')}`,
      },
    ]);
    push([
      {
        kind: 'comment',
        text: ` * @author ${escapeCommentText(authorLabel, 'ts')} | @source ${escapeCommentText(`${post.platform}/${post.tabKey}`, 'ts')}`,
      },
    ]);
    for (const bodyLine of bodyLines) {
      push([
        {
          kind: 'comment',
          text: bodyLine
            ? ` * ${escapeCommentText(bodyLine, 'ts')}`
            : ' *',
        },
      ]);
    }
    if (mediaNote) {
      push([
        {
          kind: 'comment',
          text: ` * ${escapeCommentText(mediaNote, 'ts')}`,
        },
      ]);
    }
    push([{ kind: 'comment', text: ' */' }]);
    push([
      { kind: 'keyword', text: 'export' },
      { kind: 'plain', text: ' ' },
      { kind: 'keyword', text: 'interface' },
      { kind: 'plain', text: ' ' },
      { kind: 'type', text: `Thread_${safeId}` },
      { kind: 'plain', text: ' ' },
      { kind: 'punctuation', text: '{' },
    ]);
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'keyword', text: 'readonly' },
      { kind: 'plain', text: ' ' },
      { kind: 'identifier', text: 'id' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'string', text: `'${escapeSingleQuoted(post.id)}'` },
      { kind: 'punctuation', text: ';' },
    ]);
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'identifier', text: 'title' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'string', text: `'${escapeSingleQuoted(titleText)}'` },
      { kind: 'punctuation', text: ';' },
    ]);
    push([
      { kind: 'plain', text: '  ' },
      { kind: 'identifier', text: 'likes' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'number', text: String(likes) },
      { kind: 'punctuation', text: ';' },
      { kind: 'plain', text: ' ' },
      { kind: 'identifier', text: 'replies' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'number', text: String(replies) },
      { kind: 'punctuation', text: ';' },
    ]);
    push([{ kind: 'punctuation', text: '}' }]);
    return lines;
  }

  if (template === 'python') {
    push([
      { kind: 'punctuation', text: '@' },
      { kind: 'identifier', text: 'dataclass' },
      { kind: 'punctuation', text: '(' },
      { kind: 'identifier', text: 'frozen' },
      { kind: 'operator', text: '=' },
      { kind: 'keyword', text: 'True' },
      { kind: 'punctuation', text: ')' },
    ]);
    push([
      { kind: 'keyword', text: 'class' },
      { kind: 'plain', text: ' ' },
      { kind: 'type', text: `Thread_${safeId}` },
      { kind: 'punctuation', text: ':' },
    ]);
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'comment', text: '"""' },
    ]);
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'comment', text: escapeCommentText(titleText, 'python') },
    ]);
    for (const bodyLine of bodyLines) {
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'comment', text: escapeCommentText(bodyLine, 'python') },
      ]);
    }
    if (mediaNote) {
      push([
        { kind: 'plain', text: '    ' },
        { kind: 'comment', text: escapeCommentText(mediaNote, 'python') },
      ]);
    }
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'comment', text: '"""' },
    ]);
    push([
      { kind: 'plain', text: '    ' },
      {
        kind: 'comment',
        text: `# NOTE: author=${escapeCommentText(authorLabel, 'python')} source=${escapeCommentText(`${post.platform}/${post.tabKey}`, 'python')}`,
      },
    ]);
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'identifier', text: 'post_id' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'type', text: 'str' },
      { kind: 'operator', text: ' = ' },
      { kind: 'string', text: `"${escapeDoubleQuoted(post.id)}"` },
    ]);
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'identifier', text: 'likes' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'type', text: 'int' },
      { kind: 'operator', text: ' = ' },
      { kind: 'number', text: String(likes) },
    ]);
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'identifier', text: 'replies' },
      { kind: 'punctuation', text: ': ' },
      { kind: 'type', text: 'int' },
      { kind: 'operator', text: ' = ' },
      { kind: 'number', text: String(replies) },
    ]);
    return lines;
  }

  if (template === 'go') {
    push([
      {
        kind: 'comment',
        text: `// Thread_${safeId} - ${escapeCommentText(titleText, 'go')}`,
      },
    ]);
    push([
      {
        kind: 'comment',
        text: `// Author: ${escapeCommentText(authorLabel, 'go')} | Source: ${escapeCommentText(`${post.platform}/${post.tabKey}`, 'go')}`,
      },
    ]);
    for (const bodyLine of bodyLines) {
      push([
        {
          kind: 'comment',
          text: bodyLine ? `// ${escapeCommentText(bodyLine, 'go')}` : '//',
        },
      ]);
    }
    if (mediaNote) {
      push([
        {
          kind: 'comment',
          text: `// ${escapeCommentText(mediaNote, 'go')}`,
        },
      ]);
    }
    push([
      { kind: 'keyword', text: 'type' },
      { kind: 'plain', text: ' ' },
      { kind: 'type', text: `Thread_${safeId}` },
      { kind: 'plain', text: ' ' },
      { kind: 'keyword', text: 'struct' },
      { kind: 'plain', text: ' ' },
      { kind: 'punctuation', text: '{' },
    ]);
    push([
      { kind: 'plain', text: '\t' },
      { kind: 'identifier', text: 'ID' },
      { kind: 'plain', text: '      ' },
      { kind: 'type', text: 'string' },
      { kind: 'plain', text: ' ' },
      { kind: 'comment', text: `// "${escapeDoubleQuoted(post.id)}"` },
    ]);
    push([
      { kind: 'plain', text: '\t' },
      { kind: 'identifier', text: 'Likes' },
      { kind: 'plain', text: '   ' },
      { kind: 'type', text: 'int' },
      { kind: 'plain', text: '    ' },
      { kind: 'comment', text: `// ${likes}` },
    ]);
    push([
      { kind: 'plain', text: '\t' },
      { kind: 'identifier', text: 'Replies' },
      { kind: 'plain', text: ' ' },
      { kind: 'type', text: 'int' },
      { kind: 'plain', text: '    ' },
      { kind: 'comment', text: `// ${replies}` },
    ]);
    push([{ kind: 'punctuation', text: '}' }]);
    return lines;
  }

  // JSON template (strictly valid JSON)
  push([{ kind: 'punctuation', text: '{' }]);
  push([
    { kind: 'plain', text: '  ' },
    { kind: 'identifier', text: '"id"' },
    { kind: 'punctuation', text: ': ' },
    { kind: 'string', text: JSON.stringify(post.id) },
    { kind: 'punctuation', text: ',' },
  ]);
  push([
    { kind: 'plain', text: '  ' },
    { kind: 'identifier', text: '"source"' },
    { kind: 'punctuation', text: ': ' },
    { kind: 'string', text: JSON.stringify(`${post.platform}/${post.tabKey}`) },
    { kind: 'punctuation', text: ',' },
  ]);
  push([
    { kind: 'plain', text: '  ' },
    { kind: 'identifier', text: '"author"' },
    { kind: 'punctuation', text: ': ' },
    { kind: 'string', text: JSON.stringify(authorLabel) },
    { kind: 'punctuation', text: ',' },
  ]);
  push([
    { kind: 'plain', text: '  ' },
    { kind: 'identifier', text: '"title"' },
    { kind: 'punctuation', text: ': ' },
    { kind: 'string', text: JSON.stringify(titleText) },
    { kind: 'punctuation', text: ',' },
  ]);
  push([
    { kind: 'plain', text: '  ' },
    { kind: 'identifier', text: '"notes"' },
    { kind: 'punctuation', text: ': [' },
  ]);
  bodyLines.forEach((bodyLine, idx) => {
    const suffix = idx < bodyLines.length - 1 || mediaNote ? ',' : '';
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'string', text: JSON.stringify(bodyLine) },
      ...(suffix ? [{ kind: 'punctuation' as const, text: suffix }] : []),
    ]);
  });
  if (mediaNote) {
    push([
      { kind: 'plain', text: '    ' },
      { kind: 'string', text: JSON.stringify(mediaNote) },
    ]);
  }
  push([
    { kind: 'plain', text: '  ' },
    { kind: 'punctuation', text: '],' },
  ]);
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
    { kind: 'punctuation', text: ' }' },
  ]);
  push([{ kind: 'punctuation', text: '}' }]);

  return lines;
}
