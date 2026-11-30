import { describe, expect, it } from 'vitest';
import {
  escapeCommentText,
  formatFileFooter,
  formatFileHeader,
  formatPostAsCode,
  getCachedPostCodeLines,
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

const X_TWEET_WITH_QUOTE: UnifiedPost = {
  id: '1987654321098765432',
  platform: 'x',
  tabKey: 'for-you',
  title: 'Building zero-API browser themes.',
  body:
    'Building zero-API browser themes.\n' +
    'Second paragraph of the main tweet.\n' +
    '> Quote: Keep host DOM clean.',
  author: {
    name: 'Alice',
    handle: '@alice_dev',
  },
  publishedAt: '2026-11-29T08:30:00.000Z',
  metrics: {
    likes: 340,
    replies: 24,
  },
  url: 'https://x.com/alice_dev/status/1987654321098765432',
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

  it('formats TypeScript template as clean array-of-objects record without Thread_ or raw IDs', () => {
    const lines = formatPostAsCode(SAMPLE_POST, 'ts', { startLine: 10 });
    expect(lines[0]?.lineNumber).toBe(10);
    const joined = lines.map((l) => l.raw).join('\n');
    expect(joined).toContain("  {");
    expect(joined).toContain("    author: 'Alice (@alice_dev)',");
    expect(joined).toContain(
      "    title: 'How local-first DOM adapters avoid virtual list overlap',",
    );
    expect(joined).toContain('    content: [');
    expect(joined).toContain('    metrics: { likes: 128, replies: 19 },');
    expect(joined).toContain('  },');
    expect(joined).not.toContain('Thread_');
    expect(joined).not.toContain('post-42');
    expect(joined).not.toContain('2026-11-29T10:00:00Z');
    expect(joined).not.toContain('[media:');

    const titleLine = lines.find((l) => l.raw.includes("title: '"));
    expect(titleLine?.tokens.some((t) => t.kind === 'heading')).toBe(true);

    const contentTokens = lines
      .filter((l) => l.raw.startsWith("      '"))
      .flatMap((l) => l.tokens);
    expect(contentTokens.some((t) => t.kind === 'string')).toBe(true);
    expect(contentTokens.some((t) => t.kind === 'comment')).toBe(false);
  });

  it('formats Python template as dict item without Thread_ or docstring walls', () => {
    const lines = formatPostAsCode(SAMPLE_POST, 'python');
    const joined = lines.map((l) => l.raw).join('\n');
    expect(joined).toContain('    {');
    expect(joined).toContain('        "author": "Alice (@alice_dev)",');
    expect(joined).toContain(
      '        "title": "How local-first DOM adapters avoid virtual list overlap",',
    );
    expect(joined).toContain('        "content": [');
    expect(joined).toContain('        "metrics": {"likes": 128, "replies": 19},');
    expect(joined).toContain('    },');
    expect(joined).not.toContain('Thread_');
    expect(joined).not.toContain('post-42');
    expect(joined).not.toContain('"""');
  });

  it('formats Go template as FeedItem struct literal', () => {
    const lines = formatPostAsCode(SAMPLE_POST, 'go');
    const joined = lines.map((l) => l.raw).join('\n');
    expect(joined).toContain('\t{');
    expect(joined).toContain('\t\tAuthor: "Alice (@alice_dev)",');
    expect(joined).toContain(
      '\t\tTitle:  "How local-first DOM adapters avoid virtual list overlap",',
    );
    expect(joined).toContain('\t\tContent: []string{');
    expect(joined).toContain('\t\tMetrics: Metrics{Likes: 128, Replies: 19},');
    expect(joined).toContain('\t},');
    expect(joined).not.toContain('Thread_');
    expect(joined).not.toContain('post-42');
  });

  it('formats JSON template as strictly valid JSON without id or source noise', () => {
    const lines = formatPostAsCode(SAMPLE_POST, 'json');
    const rawJson = lines.map((l) => l.raw).join('\n');
    const parsed = JSON.parse(rawJson) as {
      author: string;
      title?: string;
      content: string[];
      quote?: string[];
      metrics: { likes: number; replies: number; heat?: string };
    };
    expect(parsed.author).toBe('Alice (@alice_dev)');
    expect(parsed.title).toBe(
      'How local-first DOM adapters avoid virtual list overlap',
    );
    expect(parsed.content).toHaveLength(3);
    expect(parsed.content.join(' ')).toContain('中文混合排版测试段落。');
    expect(parsed.quote).toBeUndefined();
    expect(parsed.metrics).toEqual({ likes: 128, replies: 19 });
    expect(rawJson).not.toContain('"id"');
    expect(rawJson).not.toContain('"heat"');
  });

  it('omits duplicated X prefix titles and splits quoted tweets into quote array with quote tokens', () => {
    for (const template of ['ts', 'python', 'go', 'json'] as const) {
      const lines = formatPostAsCode(X_TWEET_WITH_QUOTE, template);
      const joined = lines.map((l) => l.raw).join('\n');
      expect(joined).not.toContain('1987654321098765432');
      expect(joined).not.toContain('Thread_');
      expect(joined).not.toMatch(/\btitle\b/i);

      const quoteLine = lines.find((l) =>
        l.raw.includes('Keep host DOM clean.'),
      );
      expect(quoteLine).toBeDefined();
      expect(quoteLine?.tokens.some((t) => t.kind === 'quote')).toBe(true);
      expect(joined).not.toContain('> Quote:');
    }

    const jsonParsed = JSON.parse(
      formatPostAsCode(X_TWEET_WITH_QUOTE, 'json')
        .map((l) => l.raw)
        .join('\n'),
    ) as {
      title?: string;
      content: string[];
      quote?: string[];
    };
    expect(jsonParsed.title).toBeUndefined();
    expect(jsonParsed.content).toEqual([
      'Building zero-API browser themes.',
      'Second paragraph of the main tweet.',
    ]);
    expect(jsonParsed.quote).toEqual(['Keep host DOM clean.']);
  });

  it('formats file headers and footers per template', () => {
    const tsHeader = formatFileHeader('zhihu', 'hot', 'ts');
    expect(tsHeader.map((l) => l.raw)).toEqual([
      '// @file src/zhihu/hot.ts',
      "import type { FeedItem } from './types';",
      'export const feed: FeedItem[] = [',
    ]);
    expect(formatFileFooter('ts', 20).map((l) => l.raw)).toEqual(['];']);

    const pyHeader = formatFileHeader('x', 'for-you', 'python');
    expect(pyHeader.map((l) => l.raw)).toEqual([
      '# @file src/x/for-you.py',
      'feed: list[dict] = [',
    ]);
    expect(formatFileFooter('python', 20).map((l) => l.raw)).toEqual([']']);

    const goHeader = formatFileHeader('zhihu', 'recommend', 'go');
    expect(goHeader.map((l) => l.raw)).toEqual([
      '// Package zhihu mirrors src/zhihu/recommend.go',
      'package zhihu',
      'var feed = []FeedItem{',
    ]);
    expect(formatFileFooter('go', 20).map((l) => l.raw)).toEqual(['}']);

    expect(formatFileHeader('zhihu', 'hot', 'json')).toEqual([]);
    expect(formatFileFooter('json', 20)).toEqual([]);
  });

  it('handles metrics.heat alone without fake likes: 0 across all 4 templates and keeps JSON valid', () => {
    const hotItemPost: UnifiedPost = {
      id: 'hot-1',
      platform: 'zhihu',
      tabKey: 'hot',
      title: 'Why zero-API themes work cleanly',
      body: 'Why zero-API themes work cleanly',
      author: { name: 'Zhihu Hot' },
      publishedAt: '',
      metrics: {
        heat: '1280 万热度',
      },
      url: 'https://www.zhihu.com/question/1',
    };

    const tsJoined = formatPostAsCode(hotItemPost, 'ts')
      .map((l) => l.raw)
      .join('\n');
    expect(tsJoined).toContain("    metrics: { heat: '1280 万热度' },");
    expect(tsJoined).not.toContain('likes: 0');

    const pyJoined = formatPostAsCode(hotItemPost, 'python')
      .map((l) => l.raw)
      .join('\n');
    expect(pyJoined).toContain('        "metrics": {"heat": "1280 万热度"},');
    expect(pyJoined).not.toContain('"likes": 0');

    const goJoined = formatPostAsCode(hotItemPost, 'go')
      .map((l) => l.raw)
      .join('\n');
    expect(goJoined).toContain('\t\tMetrics: Metrics{Heat: "1280 万热度"},');
    expect(goJoined).not.toContain('Likes: 0');

    const jsonRaw = formatPostAsCode(hotItemPost, 'json')
      .map((l) => l.raw)
      .join('\n');
    const parsed = JSON.parse(jsonRaw) as {
      title?: string;
      metrics: { likes?: number; replies?: number; heat?: string };
    };
    expect(parsed.title).toBeUndefined();
    expect(parsed.metrics).toEqual({ heat: '1280 万热度' });
  });

  it('includes metrics.heat alongside likes/replies when both exist', () => {
    const hotPost: UnifiedPost = {
      ...SAMPLE_POST,
      metrics: {
        ...SAMPLE_POST.metrics,
        heat: '1280 万热度',
      },
    };

    const tsJoined = formatPostAsCode(hotPost, 'ts')
      .map((l) => l.raw)
      .join('\n');
    expect(tsJoined).toContain(
      "    metrics: { likes: 128, replies: 19, heat: '1280 万热度' },",
    );

    const pyJoined = formatPostAsCode(hotPost, 'python')
      .map((l) => l.raw)
      .join('\n');
    expect(pyJoined).toContain(
      '        "metrics": {"likes": 128, "replies": 19, "heat": "1280 万热度"},',
    );

    const goJoined = formatPostAsCode(hotPost, 'go')
      .map((l) => l.raw)
      .join('\n');
    expect(goJoined).toContain(
      '\t\tMetrics: Metrics{Likes: 128, Replies: 19, Heat: "1280 万热度"},',
    );

    const jsonRaw = formatPostAsCode(hotPost, 'json')
      .map((l) => l.raw)
      .join('\n');
    const parsed = JSON.parse(jsonRaw) as {
      metrics: { likes: number; replies: number; heat?: string };
    };
    expect(parsed.metrics).toEqual({
      likes: 128,
      replies: 19,
      heat: '1280 万热度',
    });
  });

  it('wraps long Chinese/English quote and content paragraphs at natural punctuation while keeping comfortable lines intact', () => {
    const longQuotePost: UnifiedPost = {
      id: 'long-1',
      platform: 'x',
      tabKey: 'for-you',
      title: '很好用！',
      body: [
        '很好用！',
        '平时保持原生图标，鼠标划过去才亮起水波和分模型明细。支持 30+ 主流模型与 API 余额，11 种样式可选，macOS 26+。',
        '> Quote: 美国常春藤名校哥伦比亚大学爆出一桩颇具戏剧性的婚外情丑闻。52岁的著名经济学教授Wouter Dessein与华人妻子Zhihong Zhang结婚18年，育有一名22岁的儿子，夫妻二人均在哥大工作。2024年初，教授通过知名Sugar Daddy交友网站结识了36岁的白俄罗斯裔女子Annie',
      ].join('\n'),
      author: {
        name: 'Ding',
        handle: '@dingyi',
      },
      publishedAt: '',
      metrics: { likes: 1, replies: 1 },
      url: 'https://x.com/dingyi/status/1',
    };

    const jsonLines = formatPostAsCode(longQuotePost, 'json', {
      wrapWidth: 110,
    });
    const parsed = JSON.parse(jsonLines.map((l) => l.raw).join('\n')) as {
      content: string[];
      quote: string[];
    };

    // The 108-col content line stays intact as a single readable line.
    expect(parsed.content).toEqual([
      '很好用！',
      '平时保持原生图标，鼠标划过去才亮起水波和分模型明细。支持 30+ 主流模型与 API 余额，11 种样式可选，macOS 26+。',
    ]);

    // The 240-col quote splits cleanly at sentence periods into 3 lines.
    expect(parsed.quote).toEqual([
      '美国常春藤名校哥伦比亚大学爆出一桩颇具戏剧性的婚外情丑闻。',
      '52岁的著名经济学教授Wouter Dessein与华人妻子Zhihong Zhang结婚18年，育有一名22岁的儿子，夫妻二人均在哥大工作。',
      '2024年初，教授通过知名Sugar Daddy交友网站结识了36岁的白俄罗斯裔女子Annie',
    ]);

    // Go template also emits the wrapped quote array elements cleanly.
    const goLines = formatPostAsCode(longQuotePost, 'go', { wrapWidth: 110 });
    const quoteLines = goLines.filter((l) =>
      l.tokens.some((t) => t.kind === 'quote'),
    );
    expect(quoteLines).toHaveLength(3);
  });

  it('breaks comma-separated text cleanly and keeps long URLs unbroken', () => {
    const commaText =
      '今天体验了一套纯本地运行的无干扰代码阅读主题，默认支持暗色代码风格与云表格两种界面，还能按需授权特定站点并自动记忆暂停状态，全程零接口调用不上传任何数据。';
    const commaLines = wrapTextLines(commaText, 80);
    expect(commaLines.length).toBeGreaterThanOrEqual(2);
    for (const line of commaLines) {
      expect(line).not.toMatch(/^[，。！？；：、]/);
    }

    const urlText =
      '完整源码与发行包可以直接在这里下载查看 https://github.com/HazelKahlil/AgentGauge/releases/tag/v1.2.3-preview-build-2026';
    const urlLines = wrapTextLines(urlText, 60);
    expect(urlLines).toEqual([
      '完整源码与发行包可以直接在这里下载查看',
      'https://github.com/HazelKahlil/AgentGauge/releases/tag/v1.2.3-preview-build-2026',
    ]);
  });

  it('wraps very long 12,000+ char paragraphs quickly in linear time with bounded lines', () => {
    const chunk = '本地优先浏览器主题在长文段落换行时应保持线性时间复杂度与自然标点断句。';
    const hugeParagraph = chunk.repeat(360); // > 12,000 chars
    const startedAt = performance.now();
    const lines = wrapTextLines(hugeParagraph, 80);
    const elapsedMs = performance.now() - startedAt;

    expect(lines.length).toBeGreaterThan(200);
    expect(elapsedMs).toBeLessThan(1000);
    for (const line of lines) {
      expect(line.length).toBeGreaterThan(0);
      expect(line).not.toMatch(/^[，。！？；：、]/);
    }
  });

  it('caches 0-based relative code lines per post, template, and wrapWidth', () => {
    const cachedTs1 = getCachedPostCodeLines(SAMPLE_POST, 'ts', 110);
    const cachedTs2 = getCachedPostCodeLines(SAMPLE_POST, 'ts', 110);
    const cachedNarrow = getCachedPostCodeLines(SAMPLE_POST, 'ts', 50);
    const cachedPy = getCachedPostCodeLines(SAMPLE_POST, 'python', 110);

    expect(cachedTs1).toBe(cachedTs2);
    expect(cachedTs1).not.toBe(cachedNarrow);
    expect(cachedTs1).not.toBe(cachedPy);
    expect(cachedTs1.map((l) => l.lineNumber)).toEqual(
      cachedTs1.map((_, idx) => idx),
    );

    const formatted = formatPostAsCode(SAMPLE_POST, 'ts', {
      wrapWidth: 110,
      startLine: 25,
    });
    expect(formatted.map((l) => l.lineNumber)).toEqual(
      cachedTs1.map((l) => l.lineNumber + 25),
    );
    expect(formatted.map((l) => l.raw)).toEqual(cachedTs1.map((l) => l.raw));
  });
});
