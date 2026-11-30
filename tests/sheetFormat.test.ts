import { describe, expect, it } from 'vitest';
import {
  formatSheetRowText,
  hasDistinctTitle,
  isSafeExternalUrl,
} from '../src/ui/sheetFormat';

describe('sheetFormat helpers', () => {
  it('detects duplicate X single-line tweet title and avoids repeating it', () => {
    const post = {
      id: 'x-1',
      title: 'Building zero-API browser themes.',
      body: 'Building zero-API browser themes.',
    };

    expect(hasDistinctTitle(post.title, post.body)).toBe(false);
    expect(formatSheetRowText(post)).toEqual({
      distinctTitle: undefined,
      body: 'Building zero-API browser themes.',
      singleLine: 'Building zero-API browser themes.',
    });
  });

  it('detects X multi-line / quoted tweet where title matches the first line of body', () => {
    const post = {
      id: 'x-2',
      title: 'First line of tweet',
      body: 'First line of tweet\nSecond line details\n> Quote: Nested tweet text',
    };

    expect(hasDistinctTitle(post.title, post.body)).toBe(false);
    expect(formatSheetRowText(post)).toEqual({
      distinctTitle: undefined,
      body: 'First line of tweet\nSecond line details\n> Quote: Nested tweet text',
      singleLine:
        'First line of tweet Second line details > Quote: Nested tweet text',
    });
  });

  it('detects X derived 72-char truncated title without duplicating text', () => {
    const fullBody =
      'This is a long tweet body that exceeds seventy-two characters in length and should never repeat its opening prefix in Cloud Sheet mode.';
    const derivedTitle = fullBody.slice(0, 72);

    expect(hasDistinctTitle(derivedTitle, fullBody)).toBe(false);
    expect(
      formatSheetRowText({
        id: 'x-3',
        title: derivedTitle,
        body: fullBody,
      }),
    ).toEqual({
      distinctTitle: undefined,
      body: fullBody,
      singleLine: fullBody,
    });
  });

  it('keeps distinct Zhihu question title and answer body', () => {
    const post = {
      id: 'zh-1',
      title: 'How does Shadow DOM isolate extension UI styles?',
      body: 'Shadow DOM creates an encapsulated subtree.\nHost CSS rules do not leak in.',
    };

    expect(hasDistinctTitle(post.title, post.body)).toBe(true);
    expect(formatSheetRowText(post)).toEqual({
      distinctTitle: 'How does Shadow DOM isolate extension UI styles?',
      body: 'Shadow DOM creates an encapsulated subtree.\nHost CSS rules do not leak in.',
      singleLine:
        'How does Shadow DOM isolate extension UI styles? - Shadow DOM creates an encapsulated subtree. Host CSS rules do not leak in.',
    });
  });

  it('suppresses duplicate title on Zhihu HotItem where body === title', () => {
    const post = {
      id: 'zh-hot-1',
      title: 'Trending engineering topic today',
      body: 'Trending   engineering\ntopic today',
    };

    expect(hasDistinctTitle(post.title, post.body)).toBe(false);
    expect(formatSheetRowText(post)).toEqual({
      distinctTitle: undefined,
      body: 'Trending   engineering\ntopic today',
      singleLine: 'Trending engineering topic today',
    });
  });

  it('handles empty title or empty body gracefully', () => {
    expect(hasDistinctTitle('', 'Body only')).toBe(false);
    expect(hasDistinctTitle('Title only', '')).toBe(true);
    expect(
      formatSheetRowText({ id: 'empty-1', title: 'Title only', body: '' }),
    ).toEqual({
      distinctTitle: 'Title only',
      body: '',
      singleLine: 'Title only',
    });
    expect(
      formatSheetRowText({ id: 'fallback-id', title: '', body: '   ' }),
    ).toEqual({
      distinctTitle: undefined,
      body: 'fallback-id',
      singleLine: 'fallback-id',
    });
  });

  it('validates safe external HTTP(S) URLs and rejects unsafe schemes', () => {
    expect(isSafeExternalUrl('https://x.com/alice/status/123')).toBe(true);
    expect(isSafeExternalUrl('http://example.com/path?a=1')).toBe(true);
    expect(isSafeExternalUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeExternalUrl('data:text/html,<script>alert(1)</script>')).toBe(
      false,
    );
    expect(isSafeExternalUrl('not a url')).toBe(false);
    expect(isSafeExternalUrl(undefined)).toBe(false);
    expect(isSafeExternalUrl('')).toBe(false);
  });
});
