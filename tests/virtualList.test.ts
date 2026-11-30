import { describe, expect, it } from 'vitest';
import {
  computeFixedVisibleRange,
  computeScrollAnchorDelta,
  computeScrollToIndexTop,
  computeVirtualLayout,
  computeVisibleRange,
} from '../src/ui/useVirtualList';

describe('useVirtualList pure layout and range helpers', () => {
  it('handles an empty list cleanly', () => {
    const layout = computeVirtualLayout(0, () => 40);
    expect(layout.offsets).toEqual([0]);
    expect(layout.totalHeight).toBe(0);

    expect(computeVisibleRange(layout.offsets, layout.totalHeight, 0, 600, 6)).toEqual({
      startIndex: 0,
      endIndex: -1,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
    });

    expect(computeFixedVisibleRange(0, 32, 0, 600, 6)).toEqual({
      startIndex: 0,
      endIndex: -1,
      topSpacerHeight: 0,
      bottomSpacerHeight: 0,
    });
  });

  it('computes prefix sums and visible range for fixed-height 1,000-item list', () => {
    const count = 1000;
    const rowHeight = 32;
    const viewportHeight = 320; // 10 visible rows
    const overscan = 5;

    // Scroll to row 500 (scrollTop = 16000)
    const range = computeFixedVisibleRange(
      count,
      rowHeight,
      500 * rowHeight,
      viewportHeight,
      overscan,
    );

    expect(range.startIndex).toBe(495);
    expect(range.endIndex).toBe(514);
    expect(range.endIndex - range.startIndex + 1).toBe(20);
    expect(range.topSpacerHeight).toBe(495 * rowHeight);
    expect(range.bottomSpacerHeight).toBe((count - 515) * rowHeight);
    expect(
      range.topSpacerHeight +
        (range.endIndex - range.startIndex + 1) * rowHeight +
        range.bottomSpacerHeight,
    ).toBe(count * rowHeight);
  });

  it('computes exact offsets and binary-search visible range for dynamic heights', () => {
    const heights = Array.from({ length: 1000 }, (_, i) =>
      i % 3 === 0 ? 120 : i % 2 === 0 ? 80 : 50,
    );
    const layout = computeVirtualLayout(heights.length, (i) => heights[i]!);

    expect(layout.offsets.length).toBe(1001);
    const expectedTotal = heights.reduce((sum, h) => sum + h, 0);
    expect(layout.totalHeight).toBe(expectedTotal);

    const scrollTop = layout.offsets[250]!;
    const viewportHeight = 600;
    const range = computeVisibleRange(
      layout.offsets,
      layout.totalHeight,
      scrollTop,
      viewportHeight,
      6,
    );

    expect(range.startIndex).toBe(244);
    // ~7-8 items in 600px + 6 overscan below => around 20 items mounted total
    const mountedCount = range.endIndex - range.startIndex + 1;
    expect(mountedCount).toBeGreaterThanOrEqual(14);
    expect(mountedCount).toBeLessThanOrEqual(26);
    expect(range.topSpacerHeight).toBe(layout.offsets[range.startIndex]);
    expect(range.bottomSpacerHeight).toBe(
      layout.totalHeight - layout.offsets[range.endIndex + 1]!,
    );
  });

  it('clamps overscan at the start and end boundaries', () => {
    const layout = computeVirtualLayout(15, () => 50);

    const topRange = computeVisibleRange(
      layout.offsets,
      layout.totalHeight,
      0,
      200,
      6,
    );
    expect(topRange.startIndex).toBe(0);
    expect(topRange.topSpacerHeight).toBe(0);
    expect(topRange.endIndex).toBe(9); // rows 0..3 visible + 6 overscan

    const bottomRange = computeVisibleRange(
      layout.offsets,
      layout.totalHeight,
      550,
      200,
      6,
    );
    expect(bottomRange.endIndex).toBe(14);
    expect(bottomRange.bottomSpacerHeight).toBe(0);
    expect(bottomRange.startIndex).toBe(5);
  });

  it('uses bounded fallback window when viewportHeight is 0 (e.g. jsdom)', () => {
    const layout = computeVirtualLayout(1000, () => 40);
    const range = computeVisibleRange(
      layout.offsets,
      layout.totalHeight,
      0,
      0,
      6,
      40,
    );

    expect(range.startIndex).toBe(0);
    expect(range.endIndex).toBe(39);
    expect(range.topSpacerHeight).toBe(0);
    expect(range.bottomSpacerHeight).toBe(960 * 40);

    const smallLayout = computeVirtualLayout(12, () => 40);
    const smallRange = computeVisibleRange(
      smallLayout.offsets,
      smallLayout.totalHeight,
      0,
      0,
      6,
      40,
    );
    expect(smallRange.startIndex).toBe(0);
    expect(smallRange.endIndex).toBe(11);
    expect(smallRange.bottomSpacerHeight).toBe(0);

    const fixedFallback = computeFixedVisibleRange(500, 32, 0, 0, 6, 40);
    expect(fixedFallback.startIndex).toBe(0);
    expect(fixedFallback.endIndex).toBe(39);
    expect(fixedFallback.bottomSpacerHeight).toBe(460 * 32);
  });

  it('computes scroll anchor compensation only for items completely above scrollTop', () => {
    // Item above viewport grew from 80px to 140px => +60px compensation
    expect(computeScrollAnchorDelta(120, 500, 80, 140)).toBe(60);
    // Item above viewport shrank from 140px to 90px => -50px compensation
    expect(computeScrollAnchorDelta(200, 500, 140, 90)).toBe(-50);
    // Item straddling scrollTop (top=450, bottom=550 > 500) => 0 compensation so expanding media does not jump viewport
    expect(computeScrollAnchorDelta(450, 500, 100, 360)).toBe(0);
    // Item at or below scrollTop => 0 compensation so reading area stays still
    expect(computeScrollAnchorDelta(500, 500, 80, 140)).toBe(0);
    expect(computeScrollAnchorDelta(720, 500, 80, 140)).toBe(0);
  });

  it('computes scrollToIndex positions for nearest and start alignment', () => {
    const layout = computeVirtualLayout(20, () => 100); // total = 2000

    // Already fully inside [300, 700] => null (no scroll)
    expect(
      computeScrollToIndexTop(layout.offsets, layout.totalHeight, 4, 300, 400, 'nearest'),
    ).toBeNull();

    // Above viewport (index 1 => [100, 200] < 300) => scroll up to 100
    expect(
      computeScrollToIndexTop(layout.offsets, layout.totalHeight, 1, 300, 400, 'nearest'),
    ).toBe(100);

    // Below viewport (index 10 => [1000, 1100] > 700) => scroll down to 700
    expect(
      computeScrollToIndexTop(layout.offsets, layout.totalHeight, 10, 300, 400, 'nearest'),
    ).toBe(700);

    // Start alignment clamps to maxScroll (2000 - 400 = 1600)
    expect(
      computeScrollToIndexTop(layout.offsets, layout.totalHeight, 18, 0, 400, 'start'),
    ).toBe(1600);

    // Out-of-bounds index => null
    expect(
      computeScrollToIndexTop(layout.offsets, layout.totalHeight, -1, 0, 400, 'nearest'),
    ).toBeNull();
    expect(
      computeScrollToIndexTop(layout.offsets, layout.totalHeight, 20, 0, 400, 'nearest'),
    ).toBeNull();
  });
});
