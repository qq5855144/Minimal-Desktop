import { type RefObject, useEffect, useLayoutEffect, useState } from 'react';
import {
  formatWallpaperEdge, sampleWallpaperEdges,
  type WallpaperEdgeColors, type WallpaperMedia, type WallpaperTint,
} from '@/lib/wallpaperColors';

function needsAnonymousImage(source?: string): boolean {
  if (!source) return false;
  try {
    const url = new URL(source, window.location.href);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin !== window.location.origin;
  } catch {
    return false;
  }
}

export function useWallpaperChrome(
  frameRef: RefObject<HTMLDivElement>,
  mediaRef: RefObject<WallpaperMedia>,
  source: string | undefined,
  radius: number,
  fallback: WallpaperEdgeColors,
  topTint?: WallpaperTint,
  bottomTint?: WallpaperTint,
) {
  const [anonymousImage, setAnonymousImage] = useState<{ source: string; image: HTMLImageElement }>();
  useEffect(() => {
    if (!source || !(mediaRef.current instanceof HTMLImageElement) || !needsAnonymousImage(source)) {
      setAnonymousImage(undefined);
      return;
    }
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => setAnonymousImage({ source, image });
    image.onerror = () => setAnonymousImage(undefined);
    image.src = source;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [mediaRef, source]);

  useLayoutEffect(() => {
    const elements = [document.documentElement, document.body, document.getElementById('root')];
    const backgrounds = elements.map(element => element?.style.backgroundColor);
    const gradientHost = elements[2] ?? document.body;
    const gradient = gradientHost.style.backgroundImage;
    const selector = 'meta[name="theme-color"]:not([media])';
    const existing = document.head.querySelector<HTMLMetaElement>(selector);
    const theme = existing ?? document.createElement('meta');
    const content = existing?.getAttribute('content');
    if (!existing) {
      theme.name = 'theme-color';
      document.head.append(theme);
    }

    return () => {
      elements.forEach((element, index) => {
        if (element) element.style.backgroundColor = backgrounds[index] ?? '';
      });
      gradientHost.style.backgroundImage = gradient;
      if (!existing) theme.remove();
      else if (content == null) theme.removeAttribute('content');
      else theme.content = content;
    };
  }, []);

  useLayoutEffect(() => {
    const frame = frameRef.current;
    const displayedMedia = mediaRef.current;
    const corsImage = anonymousImage?.source === source ? anonymousImage?.image : undefined;
    const media = displayedMedia instanceof HTMLImageElement && needsAnonymousImage(source)
      ? corsImage
      : displayedMedia;
    const elements = [document.documentElement, document.body, document.getElementById('root')];
    const gradientHost = elements[2] ?? document.body;
    const theme = document.head.querySelector<HTMLMetaElement>('meta[name="theme-color"]:not([media])');

    function update() {
      const [topSample, bottomSample] = media && frame
        ? sampleWallpaperEdges(media, frame, radius, fallback)
        : fallback;
      const top = formatWallpaperEdge(topSample, radius, topTint);
      const bottom = formatWallpaperEdge(bottomSample, radius, bottomTint);
      elements.forEach(element => {
        if (element) element.style.backgroundColor = top;
      });
      gradientHost.style.backgroundImage = top === bottom ? 'none' : `linear-gradient(${top}, ${bottom})`;
      if (theme && theme.content !== top) theme.content = top;
    }

    update();
    if (!media || !frame) return;

    // A video contributes a frame when ready and on resize, so the system bars do not flicker.
    const ready = media instanceof HTMLImageElement ? 'load' : 'loadeddata';
    media.addEventListener(ready, update);
    let resizeTimer: number;
    let sampledWidth = frame.clientWidth;
    let sampledHeight = frame.clientHeight;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        if (sampledWidth === frame.clientWidth && sampledHeight === frame.clientHeight) return;
        sampledWidth = frame.clientWidth;
        sampledHeight = frame.clientHeight;
        update();
      }, 80);
    });
    observer.observe(frame);
    return () => {
      window.clearTimeout(resizeTimer);
      observer.disconnect();
      media.removeEventListener(ready, update);
    };
  }, [frameRef, mediaRef, source, radius, fallback, topTint, bottomTint, anonymousImage]);
}
