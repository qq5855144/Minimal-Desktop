import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useWallpaperChrome } from '@/hooks/use-wallpaper-chrome';
import { IDB_VIDEO_MARKER } from '@/lib/videoStorage';
import { getWallpaperBlurStyle, normalizeWallpaperBlur } from '@/lib/wallpaperBlur';
import {
  DEFAULT_WALLPAPER_EDGES, GRADIENT_EDGES, NEUMORPHISM_EDGES, type WallpaperMedia, type WallpaperTint,
} from '@/lib/wallpaperColors';
import { getRenderableWallpaperSource } from '@/lib/wallpaperStorage';
import type { BgOverlayScheme, DesktopSettings } from '@/types';

const OVERLAYS: Record<BgOverlayScheme, [WallpaperTint, WallpaperTint, WallpaperTint]> = {
  aurora: [[60, 40, 120, 0.45], [30, 70, 140, 0.38], [20, 110, 130, 0.35]],
  sunset: [[140, 60, 30, 0.45], [120, 40, 80, 0.38], [60, 40, 120, 0.35]],
  forest: [[20, 60, 50, 0.48], [40, 90, 60, 0.38], [30, 80, 100, 0.35]],
  midnight: [[10, 25, 60, 0.55], [20, 40, 90, 0.45], [10, 20, 50, 0.4]],
  warm: [[120, 80, 20, 0.45], [140, 90, 30, 0.38], [80, 50, 30, 0.35]],
};

interface DesktopWallpaperProps {
  settings: DesktopSettings;
  left: number;
  width: number;
}

export default function DesktopWallpaper({ settings, left, width }: DesktopWallpaperProps) {
  const bgImageSource = getRenderableWallpaperSource(settings.bgImage);
  const bgVideoSource = settings.bgVideo === IDB_VIDEO_MARKER ? undefined : settings.bgVideo;
  // 壁纸加载失败标记：失败时回退默认渐变背景；切换壁纸后重置
  const [bgLoadFailed, setBgLoadFailed] = useState(false);
  const bgErrorToastRef = useRef(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const mediaRef = useRef<WallpaperMedia | null>(null);
  const setMediaRef = useCallback((media: WallpaperMedia | null) => { mediaRef.current = media; }, []);
  useEffect(() => {
    setBgLoadFailed(false);
    bgErrorToastRef.current = false;
  }, [bgImageSource, bgVideoSource]);

  const neumorphism = settings.style === 'neumorphism';
  const noCustomWallpaper = !settings.bgImage && !settings.bgVideo;
  const imageSource = !neumorphism && settings.bgType === 'image' && !bgLoadFailed ? bgImageSource : undefined;
  const videoSource = !neumorphism && settings.bgType === 'video' ? bgVideoSource : undefined;
  const radius = neumorphism ? 0 : normalizeWallpaperBlur(settings.bgBlurPx);
  const overlay = !neumorphism && settings.bgOverlayEnabled && (settings.applyOverlayToWallpaper || noCustomWallpaper)
    ? OVERLAYS[settings.bgOverlayScheme ?? 'aurora'] ?? OVERLAYS.aurora
    : undefined;
  const source = imageSource || videoSource;
  const fallback = neumorphism ? NEUMORPHISM_EDGES : source ? DEFAULT_WALLPAPER_EDGES : GRADIENT_EDGES;
  useWallpaperChrome(frameRef, mediaRef, source, radius, fallback, overlay?.[0], overlay?.[2]);

  // 壁纸独立于随键盘缩短的桌面内容区，避免把页面底色露在键盘上方。
  return (
    <div ref={frameRef} aria-hidden="true" data-desktop-wallpaper="true"
      className="pointer-events-none fixed inset-y-0 min-h-[100lvh] overflow-hidden"
      style={{ left, width }}>
      <div className="absolute inset-0" style={getWallpaperBlurStyle(radius)}>
        {/* 壁纸背景 —— neumorphism 不使用壁纸，固定浅灰色背景 */}
        {neumorphism ? (
          <div className="absolute inset-0 neu-bg" data-desktop-layer="true" />
        ) : videoSource ? (
          <video
            key={videoSource}
            ref={setMediaRef}
            className="absolute inset-0 w-full h-full object-cover"
            data-desktop-layer="true"
            src={videoSource}
            autoPlay loop muted playsInline
          />
        ) : imageSource ? (
          <img
            key={imageSource}
            ref={setMediaRef}
            src={imageSource}
            alt=""
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
            data-desktop-layer="true"
            onError={(event) => {
              // key 会为新地址创建新节点；额外核对 src，忽略旧请求迟到的错误事件。
              if (event.currentTarget.getAttribute('src') !== imageSource) return;
              // 加载失败（链接失效/图床防盗链/格式异常）：回退默认渐变，避免静默空白
              setBgLoadFailed(true);
              if (!bgErrorToastRef.current) {
                bgErrorToastRef.current = true;
                toast.error('壁纸加载失败，已回退默认背景');
              }
            }}
          />
        ) : (
          <div className="absolute inset-0 bg-gradient-background" data-desktop-layer="true" />
        )}
        {/* 光晕叠层：仅毛玻璃 + 无自定义壁纸时显示 */}
        {!neumorphism && noCustomWallpaper && (
          <div className="absolute inset-0 opacity-30" data-desktop-layer="true">
            <div className="absolute top-[10%] left-[15%] w-72 h-72 rounded-full bg-primary/20 blur-[100px]" />
            <div className="absolute bottom-[20%] right-[10%] w-96 h-96 rounded-full bg-accent/20 blur-[120px]" />
            <div className="absolute top-[40%] right-[30%] w-64 h-64 rounded-full bg-purple-500/15 blur-[90px]" />
          </div>
        )}
      </div>
      {/* 背景遮罩：毛玻璃模式下启用，始终在壁纸上层 */}
      {overlay && (
        <div
          className="absolute inset-0 z-[1] pointer-events-none"
          data-desktop-layer="true"
          style={{ background: `linear-gradient(180deg, rgba(${overlay[0]}) 0%, rgba(${overlay[1]}) 45%, rgba(${overlay[2]}) 100%)` }}
        />
      )}
    </div>
  );
}
