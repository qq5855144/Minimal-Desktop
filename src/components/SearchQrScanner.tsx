import jsQR from 'jsqr';
import { ImagePlus, ScanLine } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getScannedHttpUrl } from '@/lib/qrResult';

function decodeFrame(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource,
  width: number,
  height: number,
  maxSize: number,
): string | undefined {
  const scale = Math.min(1, maxSize / Math.max(width, height));
  const frameWidth = Math.max(1, Math.round(width * scale));
  const frameHeight = Math.max(1, Math.round(height * scale));
  const canvas = context.canvas;
  if (canvas.width !== frameWidth) canvas.width = frameWidth;
  if (canvas.height !== frameHeight) canvas.height = frameHeight;
  context.drawImage(source, 0, 0, frameWidth, frameHeight);
  const { data } = context.getImageData(0, 0, frameWidth, frameHeight);
  return jsQR(data, frameWidth, frameHeight)?.data.trim() || undefined;
}

function createScanContext(): CanvasRenderingContext2D {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('Canvas unavailable');
  return context;
}

function cameraErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === 'NotAllowedError') {
    return '相机权限未开启，请检查浏览器权限，或从相册选图。';
  }
  if (error instanceof DOMException && error.name === 'NotFoundError') {
    return '没有可用的相机，可以从相册选图。';
  }
  return '无法启动相机，可以从相册选图。';
}

interface SearchQrScannerProps {
  onUseText: (text: string) => void;
  onOpenUrl: (url: string) => void;
}

export default function SearchQrScanner({ onUseText, onOpenUrl }: SearchQrScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const sessionRef = useRef<AbortController | null>(null);
  const [mode, setMode] = useState<'idle' | 'camera' | 'image'>('idle');
  const [message, setMessage] = useState('');
  const [result, setResult] = useState('');
  const url = getScannedHttpUrl(result);
  const cameraAvailable = typeof navigator.mediaDevices?.getUserMedia === 'function';

  const cancelSession = useCallback(() => {
    sessionRef.current?.abort();
    sessionRef.current = null;
  }, []);

  useEffect(() => {
    const suspend = () => {
      if (!sessionRef.current) return;
      cancelSession();
      setMode('idle');
      setMessage('');
    };
    const onVisibilityChange = () => { if (document.hidden) suspend(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', suspend);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', suspend);
      cancelSession();
    };
  }, [cancelSession]);

  const startCamera = async () => {
    const video = videoRef.current;
    if (!cameraAvailable || !video) return;
    cancelSession();
    const controller = new AbortController();
    sessionRef.current = controller;
    const { signal } = controller;
    setResult('');
    setMode('camera');
    setMessage('正在打开相机…');

    try {
      const context = createScanContext();
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 960 }, height: { ideal: 720 } },
      });
      const stopTracks = () => { for (const track of stream.getTracks()) track.stop(); };
      if (signal.aborted) {
        stopTracks();
        return;
      }
      let timer: number | undefined;
      signal.addEventListener('abort', () => {
        clearTimeout(timer);
        stopTracks();
        video.srcObject = null;
      }, { once: true });
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => {
          cancelSession();
          setMode('idle');
          setMessage('相机已断开，可以重试或从相册选图。');
        }, { once: true, signal });
      }
      video.srcObject = stream;
      await video.play();
      if (signal.aborted) return;
      setMessage('将二维码对准相机。');
      const scan = () => {
        if (signal.aborted) return;
        if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
          try {
            const match = decodeFrame(context, video, video.videoWidth, video.videoHeight, 720);
            if (match) {
              cancelSession();
              setMode('idle');
              setResult(match);
              setMessage('');
              return;
            }
          } catch {
            cancelSession();
            setMode('idle');
            setMessage('无法读取相机画面，请从相册选图。');
            return;
          }
        }
        timer = window.setTimeout(scan, 180);
      };
      scan();
    } catch (error) {
      if (signal.aborted) return;
      cancelSession();
      setMode('idle');
      setMessage(cameraErrorMessage(error));
    }
  };

  const scanImage = async (file: File) => {
    cancelSession();
    const controller = new AbortController();
    sessionRef.current = controller;
    setMode('image');
    setResult('');
    setMessage('正在读取图片…');
    const source = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = source;
      await image.decode();
      if (controller.signal.aborted) return;
      const context = createScanContext();
      const match = decodeFrame(context, image, image.naturalWidth, image.naturalHeight, 1600);
      setResult(match ?? '');
      setMessage(match ? '' : '没有找到二维码，请换一张更清晰的图片。');
    } catch {
      if (!controller.signal.aborted) setMessage('无法读取这张图片，请换一张再试。');
    } finally {
      URL.revokeObjectURL(source);
      if (!controller.signal.aborted) {
        sessionRef.current = null;
        setMode('idle');
      }
    }
  };

  const selectImage = () => {
    cancelSession();
    setMode('idle');
    setMessage('');
    fileRef.current?.click();
  };

  return (
    <>
      <video ref={videoRef} muted playsInline hidden={mode !== 'camera'}
        className="max-h-60 w-full rounded-xl bg-black object-contain" aria-label="相机预览" />
      <input type="file" accept="image/*" ref={fileRef} className="hidden"
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void scanImage(file);
        }} />
      <p role="status" className="text-sm">
        {message || (result ? (url ? '已识别到网址' : '已识别到文本') : cameraAvailable
          ? '用相机扫码，或从相册选取二维码图片。'
          : '当前浏览器无法打开相机，可以从相册选图。')}
      </p>
      {result && (
        <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-current/20 p-3">
          {url && <p className="break-all text-sm font-semibold" dir="ltr">{url.host}</p>}
          <p className="max-h-24 select-text overflow-auto whitespace-pre-wrap break-all text-sm" dir="auto">
            {url?.href ?? result}
          </p>
          <div className="flex flex-wrap gap-2">
            {url && (
              <button type="button" className="min-h-10 rounded-xl bg-primary px-3 text-sm font-medium text-primary-foreground"
                onClick={() => onOpenUrl(url.href)}>打开网址</button>
            )}
            <button type="button" className="min-h-10 rounded-xl border border-current/20 px-3 text-sm"
              onClick={() => onUseText(result)}>填入搜索框</button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        {cameraAvailable && (
          <button type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-current/20 px-3 text-sm"
            onClick={mode === 'camera' ? () => {
              cancelSession();
              setMode('idle');
              setMessage('');
            } : () => { void startCamera(); }}>
            <ScanLine className="h-4 w-4" />{mode === 'camera' ? '关闭相机' : '打开相机'}
          </button>
        )}
        <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-current/20 px-3 text-sm"
          onClick={selectImage}>
          <ImagePlus className="h-4 w-4" />从相册选图
        </button>
      </div>
    </>
  );
}
