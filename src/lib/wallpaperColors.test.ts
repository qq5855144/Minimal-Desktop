import { describe, expect, it } from 'vitest';
import { averageWallpaperBand, formatWallpaperEdge, getWallpaperCrop } from './wallpaperColors';

describe('wallpaper edge colors', () => {
  it('samples the visible center crop in portrait and landscape', () => {
    expect(getWallpaperCrop(800, 800, 400, 800, 0)).toEqual({ x: 200, y: 0, width: 400, height: 800 });
    expect(getWallpaperCrop(800, 800, 800, 400, 0)).toEqual({ x: 0, y: 200, width: 800, height: 400 });
  });

  it('excludes the wallpaper blur overscan outside the viewport', () => {
    expect(getWallpaperCrop(400, 400, 300, 300, 50)).toEqual({ x: 50, y: 50, width: 300, height: 300 });
  });

  it('uses the fallback for a fully transparent band and weights partial transparency', () => {
    const fallback = [10, 20, 30] as const;
    expect(averageWallpaperBand(new Uint8ClampedArray([255, 255, 0, 0]), fallback)).toEqual(fallback);
    expect(averageWallpaperBand(new Uint8ClampedArray([255, 0, 0, 128, 0, 255, 0, 128]), fallback))
      .toEqual([127.5, 127.5, 0]);
  });

  it('matches the wallpaper brightness and applies the tint after dimming', () => {
    expect(formatWallpaperEdge([200, 100, 50], 0)).toBe('#c86432');
    expect(formatWallpaperEdge([200, 100, 50], 32)).toBe('#8c4623');
    expect(formatWallpaperEdge([200, 100, 50], 32, [0, 0, 255, 0.5])).toBe('#462391');
  });
});
