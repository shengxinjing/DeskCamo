import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { AUTHOR_PROFILE, BRAND_CONFIG } from '../src/config/brand';
import {
  AuthorModal,
  BUNDLED_DOUYIN_QR_DATA_URL,
  resolveExtensionAsset,
} from '../src/ui/AuthorModal';

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

const EXPECTED_URLS = {
  githubRepo: 'https://github.com/shengxinjing/DeskCamo',
  xiaohongshu: 'https://www.xiaohongshu.com/user/profile/5c7f6b130000000016008ed7',
  bilibili: 'https://space.bilibili.com/26995758',
  github: 'https://github.com/shengxinjing',
  x: 'https://x.com/shengxj1',
  youtube: 'https://www.youtube.com/@shengxj',
} as const;

describe('AuthorModal profile and brand links', () => {
  it('exposes verified author profile links and Douyin handle from profile.json', () => {
    expect(AUTHOR_PROFILE.nameZh).toBe('花果山大圣');
    expect(AUTHOR_PROFILE.nameEn).toBe('Dasheng');
    expect(AUTHOR_PROFILE.handle).toBe('shengxinjing');
    expect(AUTHOR_PROFILE.douyinHandle).toBe('itdasheng');
    expect(AUTHOR_PROFILE.douyinQrAsset).toBe('images/author-douyin-qr.png');

    const byId = Object.fromEntries(
      AUTHOR_PROFILE.links.map((item) => [item.id, item]),
    );
    expect(AUTHOR_PROFILE.links).toHaveLength(5);
    expect(byId.xiaohongshu?.url).toBe(EXPECTED_URLS.xiaohongshu);
    expect(byId.bilibili?.url).toBe(EXPECTED_URLS.bilibili);
    expect(byId.github?.url).toBe(EXPECTED_URLS.github);
    expect(byId.x?.url).toBe(EXPECTED_URLS.x);
    expect(byId.youtube?.url).toBe(EXPECTED_URLS.youtube);

    expect(byId.x?.labelZh).toBe('X');
    expect(byId.x?.labelEn).toBe('X');
    for (const item of AUTHOR_PROFILE.links) {
      expect('ctaZh' in item).toBe(false);
      expect('ctaEn' in item).toBe(false);
    }
  });

  it('renders single-line social link cards without redundant visit-profile subtitles', () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(
          createElement(AuthorModal, {
            isOpen: true,
            onClose: vi.fn(),
            subtitle: 'DeskCamo Test',
          }),
        );
      });

      const links = Array.from(container.querySelectorAll('a'));
      expect(links).toHaveLength(5);
      const modalText = container.textContent ?? '';
      expect(modalText).not.toContain('点击访问');
      expect(modalText).not.toContain('点击关注');
      expect(modalText).not.toContain('Visit ');
      expect(modalText).not.toContain('主页');
      expect(modalText).toContain('小红书');
      expect(modalText).toContain('B 站（哔哩哔哩）');
      expect(modalText).toContain('GitHub');
      expect(modalText).toContain('YouTube');
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  });

  it('replaces all placeholder links in BRAND_CONFIG.links', () => {
    const urls = new Map<string, string>(
      BRAND_CONFIG.links.map((item) => [item.id, item.url]),
    );

    expect(urls.get('github-repo')).toBe(EXPECTED_URLS.githubRepo);
    expect(urls.get('github')).toBe(EXPECTED_URLS.github);
    expect(urls.get('bilibili')).toBe(EXPECTED_URLS.bilibili);
    expect(urls.get('xiaohongshu')).toBe(EXPECTED_URLS.xiaohongshu);
    expect(urls.get('x')).toBe(EXPECTED_URLS.x);
    expect(urls.get('youtube')).toBe(EXPECTED_URLS.youtube);

    for (const item of BRAND_CONFIG.links) {
      expect(item.isPlaceholder).toBe(false);
      expect(item.url).not.toContain('your-handle');
      expect(item.label).not.toContain('your-handle');
    }
  });

  it('bundles the Douyin QR asset as an inline data URL immune to host CSP', () => {
    const qrWebp = resolve(__dirname, '..', 'src', 'assets', 'author-douyin-qr.webp');
    expect(existsSync(qrWebp)).toBe(true);
    expect(BUNDLED_DOUYIN_QR_DATA_URL.startsWith('data:image/webp;base64,')).toBe(
      true,
    );
    expect(BUNDLED_DOUYIN_QR_DATA_URL.length).toBeGreaterThan(10000);
    expect(resolveExtensionAsset(AUTHOR_PROFILE.douyinQrAsset)).toBe(
      '/images/author-douyin-qr.png',
    );
    expect(resolveExtensionAsset('/images/author-douyin-qr.png')).toBe(
      '/images/author-douyin-qr.png',
    );
  });

  it('displays the Douyin QR code image directly in compact popup mode without requiring expansion', () => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    try {
      act(() => {
        root.render(
          createElement(AuthorModal, {
            isOpen: true,
            onClose: vi.fn(),
            subtitle: 'DeskCamo Popup Test',
            compact: true,
          }),
        );
      });

      const qrImg = container.querySelector('img');
      expect(qrImg).not.toBeNull();
      expect(qrImg?.getAttribute('src')).toBe(BUNDLED_DOUYIN_QR_DATA_URL);
      expect(container.textContent).not.toContain('展开抖音二维码');
      expect(container.textContent).toContain('抖音扫码关注');
    } finally {
      act(() => {
        root.unmount();
      });
      container.remove();
    }
  });
});
