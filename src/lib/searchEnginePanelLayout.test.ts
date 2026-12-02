import { describe, expect, it } from 'vitest';
import { resolveSearchEnginePanelLayout } from './searchEnginePanelLayout';
import { resolveViewportGeometry } from './viewport';

function anchor(left: number, top: number, width: number) {
  const height = 44;
  return { left, top, width, height, right: left + width, bottom: top + height };
}

describe('search engine panel placement', () => {
  it('aligns with the search box and keeps the six-column grid where it fits', () => {
    const viewport = resolveViewportGeometry({ layoutWidth: 320, layoutHeight: 640 });
    const result = resolveSearchEnginePanelLayout(anchor(16, 40, 288), viewport, 140);
    expect(result).toMatchObject({
      width: 288, left: 16, columns: 6, upward: false, position: { top: 94 },
    });
  });

  it('reduces columns inside a narrow visual viewport with a horizontal offset', () => {
    const viewport = resolveViewportGeometry({
      layoutWidth: 768, layoutHeight: 520, visualWidth: 240, visualOffsetLeft: 40,
    });
    const result = resolveSearchEnginePanelLayout(anchor(60, 40, 300), viewport, 140);
    expect(result).toMatchObject({ width: 216, left: 52, columns: 4 });
    expect(result.left + result.width).toBeLessThan(viewport.visual.right);
  });

  it('opens upwards when there is more space above a low desktop search bar', () => {
    const viewport = resolveViewportGeometry({ layoutWidth: 700, layoutHeight: 320 });
    const result = resolveSearchEnginePanelLayout(anchor(130, 250, 440), viewport, 180);
    expect(result).toMatchObject({
      width: 340, left: 180, upward: true, position: { bottom: 80, maxHeight: 208 },
    });
  });

  it('keeps the editor in a scrollable panel when the keyboard limits both sides', () => {
    const viewport = resolveViewportGeometry({
      layoutWidth: 690, layoutHeight: 380, visualHeight: 118, visualOffsetTop: 52,
    });
    const result = resolveSearchEnginePanelLayout(anchor(160, 74, 360), viewport, 290);
    expect(result.position).toEqual({ top: 60, maxHeight: 102 });
    expect(result.position.top! + result.position.maxHeight).toBeLessThan(viewport.visual.bottom);
  });
});
