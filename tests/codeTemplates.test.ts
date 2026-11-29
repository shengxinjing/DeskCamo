import { describe, expect, it } from 'vitest';
import {
  escapeCommentText,
  formatPostAsCode,
  sanitizeIdentifier,
  wrapTextLines,
} from '../src/core/codeTemplates';
import type { UnifiedPost } from '../src/types';

const SAMPLE_POST: UnifiedPost = {
  id: 'post-42',
  platform: 'zhihu',
  tabKey: 'hot',
  title: 'How local-first DOM adapters avoid virtual list overlap',
  body:
    'Long comment with */ closing sequence and """ triple quotes.\n' +
    'This second paragraph should wrap cleanly across lines when the line width limit is small enough to require wrapping in both English and 中文混合排版测试段落。',
  author: {
    name: 'Alice',
    handle: '@alice_dev',
  },
  publishedAt: '2026-11-29T10:00:00Z',
  metrics: {
    likes: 128,
    replies: 19,
  },
  media: [
    { type: 'image', url: 'https://example.com/a.png' },
    { type: 'video', url: 'https://example.com/b.mp4' },
  ],
  url: 'https://www.zhihu.com/question/42',
};

describe('codeTemplates', () => {
  it('wraps long multi-paragraph text into bounded lines', () => {
    const lines = wrapTextLines(SAMPLE_POST.body, 40);
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(45);
    }
  });

  it('escapes comment delimiters safely per template', () => {
    expect(escapeCommentText('foo */ bar', 'ts')).toBe('foo * / bar');
    expect(escapeCommentText('foo """ bar', 'python')).toBe('foo \\"\\"\\" bar');
  });

  it('sanitizes identifiers safely', () => {
    expect(sanitizeIdentifier('123-abc!@#')).toBe('N_123_abc');
    expect(sanitizeIdentifier('***', 'Fallback')).toBe('Fallback');
  });

  it('formats TypeScript template with escaped JSDoc and interface fields', () => {
    const lines = formatPostAsCode(SAMPLE_POST, 'ts', { wrapWidth: 50, startLine: 10 });
    expect(lines[0]?.lineNumber).toBe(10);
    const joined = lines.map((l) => l.raw).join('\n');
    expect(joined).toContain('export interface Thread_post_42');
    expect(joined).toContain('likes: 128;');
    expect(joined).toContain('replies: 19;');
    expect(joined).toContain('[media: 1 image, 1 video - hold Shift to peek]');
    // Closing */ inside body must be escaped so only the outer block closes JSDoc
    expect(joined.match(/\*\//g)?.length).toBe(1);
  });

  it('formats Python template with dataclass and escaped docstring', () => {
    const lines = formatPostAsCode(SAMPLE_POST, 'python', { wrapWidth: 50 });
    const joined = lines.map((l) => l.raw).join('\n');
    expect(joined).toContain('@dataclass(frozen=True)');
    expect(joined).toContain('class Thread_post_42:');
    expect(joined).toContain('post_id: str = "post-42"');
    expect(joined).toContain('\\"\\"\\"');
  });

  it('formats Go template with struct and comments', () => {
    const lines = formatPostAsCode(SAMPLE_POST, 'go', { wrapWidth: 50 });
    const joined = lines.map((l) => l.raw).join('\n');
    expect(joined).toContain('type Thread_post_42 struct {');
    expect(joined).toContain('Likes   int');
    expect(joined).toContain('Replies int');
  });

  it('formats JSON template as strictly valid JSON', () => {
    const lines = formatPostAsCode(SAMPLE_POST, 'json', { wrapWidth: 50 });
    const rawJson = lines.map((l) => l.raw).join('\n');
    const parsed = JSON.parse(rawJson) as {
      id: string;
      source: string;
      author: string;
      notes: string[];
      metrics: { likes: number; replies: number };
    };
    expect(parsed.id).toBe('post-42');
    expect(parsed.source).toBe('zhihu/hot');
    expect(parsed.author).toBe('Alice (@alice_dev)');
    expect(parsed.metrics.likes).toBe(128);
    expect(parsed.metrics.replies).toBe(19);
    expect(parsed.notes.length).toBeGreaterThan(1);
  });
});
