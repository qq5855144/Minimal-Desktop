export const MAX_WALLPAPER_BLUR_PX = 48;

export function normalizeWallpaperBlur(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.min(MAX_WALLPAPER_BLUR_PX, Math.max(0, Math.round(value)));
}

export function getWallpaperBrightness(radius: number): number {
  return 100 - Math.min(radius / 32, 1) * 30;
}

export function getWallpaperBlurStyle(value: unknown) {
  const radius = normalizeWallpaperBlur(value);
  if (!radius) return undefined;
  return {
    // Sample beyond all four clipped edges so the blur doesn't mix in transparent pixels there.
    inset: -radius * 3,
    filter: `blur(${radius}px) brightness(${getWallpaperBrightness(radius)}%)`,
  };
}
