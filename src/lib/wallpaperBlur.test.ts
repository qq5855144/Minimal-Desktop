import { describe, expect, it } from 'vitest';
import { getWallpaperBlurStyle, MAX_WALLPAPER_BLUR_PX, normalizeWallpaperBlur } from './wallpaperBlur';

describe('wallpaper Gaussian blur', () => {
  it('does not filter or enlarge an unblurred wallpaper', () => {
    expect(getWallpaperBlurStyle(undefined)).toBeUndefined();
    expect(getWallpaperBlurStyle(0)).toBeUndefined();
  });

  it('applies a uniform blur with space to sample beyond every edge', () => {
    expect(getWallpaperBlurStyle(32)).toEqual({ inset: -96, filter: 'blur(32px) brightness(70%)' });
  });

  it('keeps saved values within the slider range', () => {
    expect(normalizeWallpaperBlur(null)).toBe(0);
    expect(normalizeWallpaperBlur(-1)).toBe(0);
    expect(normalizeWallpaperBlur(Infinity)).toBe(0);
    expect(normalizeWallpaperBlur(12.7)).toBe(13);
    expect(normalizeWallpaperBlur(200)).toBe(MAX_WALLPAPER_BLUR_PX);
  });
});
