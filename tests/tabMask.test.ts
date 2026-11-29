import { beforeEach, describe, expect, it } from 'vitest';
import { MASKED_TITLES, TabMaskController } from '../src/core/tabMask';

describe('TabMaskController', () => {
  beforeEach(() => {
    document.head.innerHTML = '';
    document.title = 'Original Social Feed';
  });

  it('masks document title and existing favicon, then restores cleanly', () => {
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.type = 'image/png';
    icon.href = 'https://example.com/original-icon.png';
    document.head.appendChild(icon);

    const controller = new TabMaskController(document);
    controller.apply('ide');

    expect(controller.isActive()).toBe(true);
    expect(document.title).toBe(MASKED_TITLES.ide);
    expect(icon.getAttribute('href')).toContain('data:image/svg+xml');
    expect(icon.type).toBe('image/svg+xml');

    controller.apply('sheet');
    expect(document.title).toBe(MASKED_TITLES.sheet);

    controller.restore();
    expect(controller.isActive()).toBe(false);
    expect(document.title).toBe('Original Social Feed');
    expect(icon.getAttribute('href')).toBe('https://example.com/original-icon.png');
    expect(icon.type).toBe('image/png');
  });

  it('injects and later removes temporary favicon when page has none', () => {
    const controller = new TabMaskController(document);
    controller.apply('sheet');

    const injected = document.querySelector('link[data-deskcamo-favicon="true"]');
    expect(injected).not.toBeNull();
    expect(document.title).toBe(MASKED_TITLES.sheet);

    controller.destroy();
    expect(document.querySelector('link[data-deskcamo-favicon="true"]')).toBeNull();
    expect(document.title).toBe('Original Social Feed');
  });

  it('re-applies masked title if an SPA mutates the title element', async () => {
    document.title = 'Initial Title';
    const titleEl = document.head.querySelector('title');
    expect(titleEl).not.toBeNull();

    const controller = new TabMaskController(document);
    controller.apply('ide');
    expect(document.title).toBe(MASKED_TITLES.ide);

    titleEl!.textContent = 'SPA Overwritten Title';
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(document.title).toBe(MASKED_TITLES.ide);

    controller.restore();
    expect(document.title).toBe('Initial Title');
  });
});
