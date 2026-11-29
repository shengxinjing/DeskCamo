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

  it('re-masks existing icon when SPA mutates its href and restores latest genuine href', async () => {
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.type = 'image/png';
    icon.href = 'https://example.com/initial.png';
    document.head.appendChild(icon);

    const controller = new TabMaskController(document);
    controller.apply('ide');
    expect(icon.getAttribute('href')).toContain('data:image/svg+xml');

    icon.setAttribute('href', 'https://example.com/updated-by-spa.png');
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(icon.getAttribute('href')).toContain('data:image/svg+xml');

    controller.restore();
    expect(icon.getAttribute('href')).toBe('https://example.com/updated-by-spa.png');
  });

  it('masks newly inserted shortcut icon after old icon removal and restores it cleanly', async () => {
    const oldIcon = document.createElement('link');
    oldIcon.rel = 'icon';
    oldIcon.href = 'https://example.com/old.png';
    document.head.appendChild(oldIcon);

    const controller = new TabMaskController(document);
    controller.apply('sheet');
    expect(oldIcon.getAttribute('href')).toContain('data:image/svg+xml');

    oldIcon.remove();
    const newIcon = document.createElement('link');
    newIcon.rel = 'shortcut icon';
    newIcon.type = 'image/x-icon';
    newIcon.href = 'https://example.com/new-shortcut.ico';
    document.head.appendChild(newIcon);

    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(newIcon.getAttribute('href')).toContain('data:image/svg+xml');
    expect(document.querySelector('link[data-deskcamo-favicon="true"]')).toBeNull();

    controller.restore();
    expect(newIcon.getAttribute('href')).toBe('https://example.com/new-shortcut.ico');
    expect(newIcon.getAttribute('rel')).toBe('shortcut icon');
    expect(newIcon.getAttribute('type')).toBe('image/x-icon');
  });
});
