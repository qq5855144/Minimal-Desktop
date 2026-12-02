import { clampFloatingPosition, type ViewportGeometry, type ViewportRect } from './viewport';

const ANCHOR_GAP = 10;
const MIN_ANCHORED_HEIGHT = 120;

export function resolveSearchEnginePanelLayout(anchor: ViewportRect, viewport: ViewportGeometry, contentHeight: number) {
  const { visual, layout } = viewport;
  const sideMargin = Math.min(12, visual.width / 4);
  const verticalMargin = Math.min(8, visual.height / 4);
  const width = Math.min(340, anchor.width, visual.width - sideMargin * 2);
  const left = clampFloatingPosition(anchor.left + (anchor.width - width) / 2, width, visual.left, visual.width, sideMargin);
  const columns = Math.min(6, Math.max(1, Math.floor((width - 20) / 44)));
  const below = visual.bottom - verticalMargin - Math.max(visual.top, anchor.bottom) - ANCHOR_GAP;
  const above = Math.min(visual.bottom, anchor.top) - ANCHOR_GAP - visual.top - verticalMargin;
  const preferredHeight = Math.min(Math.max(contentHeight, 1), visual.height * 0.65);
  const upward = below < preferredHeight && above > below;
  const space = upward ? above : below;

  // Give the panel its own scrollable area when the keyboard leaves no usable anchored side.
  if (space < Math.min(preferredHeight, MIN_ANCHORED_HEIGHT)
      || anchor.bottom <= visual.top || anchor.top >= visual.bottom) {
    return {
      left, width, columns, upward: false,
      position: { top: visual.top + verticalMargin, maxHeight: visual.height - verticalMargin * 2 },
    };
  }

  const maxHeight = Math.min(space, visual.height * 0.65);
  const position = upward
    ? { bottom: layout.height - Math.min(anchor.top, visual.bottom) + ANCHOR_GAP, maxHeight }
    : { top: Math.max(anchor.bottom, visual.top) + ANCHOR_GAP, maxHeight };
  return { left, width, columns, upward, position };
}
