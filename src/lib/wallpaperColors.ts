import { getWallpaperBrightness } from './wallpaperBlur';

type RGB = readonly [number, number, number];
export type WallpaperTint = readonly [number, number, number, number];
export type WallpaperEdgeColors = readonly [top: RGB, bottom: RGB];
export type WallpaperMedia = HTMLImageElement | HTMLVideoElement;

// Match the colors of the bundled wallpaper while the selected media is loading.
export const DEFAULT_WALLPAPER_EDGES: WallpaperEdgeColors = [[18, 97, 145], [47, 119, 185]];
export const GRADIENT_EDGES: WallpaperEdgeColors = [[133, 163, 224], [82, 177, 224]];
export const NEUMORPHISM_EDGES: WallpaperEdgeColors = [[232, 237, 245], [232, 237, 245]];

const SAMPLE_SIZE = 24;
const BAND_ROWS = 3;

export function getWallpaperCrop(
  mediaWidth: number, mediaHeight: number, width: number, height: number, inset: number,
) {
  // object-fit: cover fills the enlarged blur layer. Only sample the portion visible in the viewport.
  const scale = Math.max((width + 2 * inset) / mediaWidth, (height + 2 * inset) / mediaHeight);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  return {
    x: (mediaWidth - cropWidth) / 2,
    y: (mediaHeight - cropHeight) / 2,
    width: cropWidth,
    height: cropHeight,
  };
}

export function averageWallpaperBand(data: Uint8ClampedArray, fallback: RGB): RGB {
  let red = 0;
  let green = 0;
  let blue = 0;
  let weight = 0;
  for (let offset = 0; offset < data.length; offset += 4) {
    const alpha = data[offset + 3];
    red += data[offset] * alpha;
    green += data[offset + 1] * alpha;
    blue += data[offset + 2] * alpha;
    weight += alpha;
  }
  return weight ? [red / weight, green / weight, blue / weight] : fallback;
}

export function sampleWallpaperEdges(
  media: WallpaperMedia, frame: HTMLElement, radius: number, fallback: WallpaperEdgeColors,
): WallpaperEdgeColors {
  const image = media instanceof HTMLImageElement;
  if (image ? !media.complete : media.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return fallback;
  const mediaWidth = image ? media.naturalWidth : media.videoWidth;
  const mediaHeight = image ? media.naturalHeight : media.videoHeight;
  const { clientWidth, clientHeight } = frame;
  if (!mediaWidth || !mediaHeight || !clientWidth || !clientHeight) return fallback;

  const crop = getWallpaperCrop(mediaWidth, mediaHeight, clientWidth, clientHeight, radius * 3);
  const canvas = document.createElement('canvas');
  canvas.width = SAMPLE_SIZE;
  canvas.height = SAMPLE_SIZE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return fallback;

  try {
    context.drawImage(media, crop.x, crop.y, crop.width, crop.height, 0, 0, SAMPLE_SIZE, SAMPLE_SIZE);
    return [
      averageWallpaperBand(context.getImageData(0, 0, SAMPLE_SIZE, BAND_ROWS).data, fallback[0]),
      averageWallpaperBand(context.getImageData(0, SAMPLE_SIZE - BAND_ROWS, SAMPLE_SIZE, BAND_ROWS).data, fallback[1]),
    ];
  } catch {
    // A wallpaper can be displayed even when its server disallows reading canvas pixels.
    return fallback;
  }
}

export function formatWallpaperEdge(color: RGB, radius: number, tint?: WallpaperTint): string {
  const brightness = getWallpaperBrightness(radius) / 100;
  return '#' + color.map((channel, index) => {
    const dimmed = channel * brightness;
    const tinted = tint ? dimmed * (1 - tint[3]) + tint[index] * tint[3] : dimmed;
    return Math.round(tinted).toString(16).padStart(2, '0');
  }).join('');
}
