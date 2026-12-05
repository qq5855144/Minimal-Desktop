import { LoaderCircle, Mic } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface BrowserRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  processLocally?: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface RecognitionConstructor {
  new (): BrowserRecognition;
  available?(options: { langs: string[]; processLocally: true }): Promise<string>;
}

type Hold = `touch:${number}` | `pointer:${number}` | 'keyboard' | 'tap';
type RecordingState = 'idle' | 'permission-hold' | 'authorizing' | 'authorized' | 'starting' | 'listening' | 'waiting-release' | 'finishing';

const ERROR_MESSAGES: Record<string, string> = {
  aborted: '浏览器或系统中止了语音识别。',
  'service-not-allowed': '当前浏览器无法使用语音识别，请改用键盘。',
  'audio-capture': '无法使用麦克风，请检查设备权限。',
  'no-speech': '没有听清，请再按住说一次。',
  network: '麦克风可用，但无法连接语音识别服务。',
  'language-not-supported': '浏览器的语音识别服务不支持当前语言。',
};

const STATUS_MESSAGES: Record<RecordingState, string> = {
  idle: '按住说话',
  'permission-hold': '松手后授权麦克风',
  authorizing: '正在等待麦克风授权…',
  authorized: '麦克风已授权，请再次按住说话。',
  starting: '正在启动麦克风…',
  listening: '松手结束',
  'waiting-release': '松手结束',
  finishing: '正在识别…',
};

interface SearchVoiceInputProps {
  onUseText: (text: string) => void;
  onUseKeyboard: () => void;
  isNeu: boolean;
  compact: boolean;
}

export default function SearchVoiceInput({ onUseText, onUseKeyboard, isNeu, compact }: SearchVoiceInputProps) {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const language = document.documentElement.lang || navigator.language;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const holdRef = useRef<{ id: Hold; requestPermission: boolean } | null>(null);
  const sessionRef = useRef<{ finish: () => void; cancel: () => void } | null>(null);
  const permissionRequestRef = useRef<AbortController | null>(null);
  const microphoneReadyRef = useRef(false);
  const localRecognitionReadyRef = useRef(false);
  const [state, setState] = useState<RecordingState>('idle');
  const [error, setError] = useState('');
  const [showTapRetry, setShowTapRetry] = useState(false);

  const cancel = useCallback(() => {
    if (!holdRef.current && !sessionRef.current) return;
    holdRef.current = null;
    sessionRef.current?.cancel();
    setState('idle');
  }, []);

  useEffect(() => {
    const onVisibilityChange = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', cancel);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', cancel);
      holdRef.current = null;
      sessionRef.current?.cancel();
      permissionRequestRef.current?.abort();
      permissionRequestRef.current = null;
    };
  }, [cancel]);

  useEffect(() => {
    if (!Recognition) return;
    let active = true;
    void navigator.permissions?.query?.({ name: 'microphone' }).then((permission) => {
      if (active && permission.state === 'granted') microphoneReadyRef.current = true;
    }).catch(() => { /* 有些浏览器不允许查询麦克风权限 */ });
    void Recognition.available?.({ langs: [language], processLocally: true }).then((availability) => {
      if (active) localRecognitionReadyRef.current = availability === 'available';
    }).catch(() => { /* 没有已安装的语言包时使用浏览器的常规识别服务 */ });
    return () => { active = false; };
  }, [Recognition, language]);

  const needsPermission = useCallback(() => (
    !microphoneReadyRef.current && typeof navigator.mediaDevices?.getUserMedia === 'function'
  ), []);

  const authorize = useCallback(async () => {
    if (permissionRequestRef.current) return;
    const controller = new AbortController();
    permissionRequestRef.current = controller;
    setState('authorizing');
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      for (const track of stream.getTracks()) track.stop();
      if (controller.signal.aborted) return;
      microphoneReadyRef.current = true;
      setState('authorized');
    } catch (error) {
      if (controller.signal.aborted) return;
      setError(error instanceof DOMException && error.name === 'NotAllowedError'
        ? '麦克风权限未开启，请检查浏览器与系统权限。'
        : '无法访问麦克风，请检查设备是否可用。');
      setState('idle');
    } finally {
      if (!controller.signal.aborted) permissionRequestRef.current = null;
    }
  }, []);

  const start = useCallback((hold: Hold) => {
    if (!Recognition || holdRef.current || sessionRef.current || permissionRequestRef.current) return;
    setError('');
    const requestPermission = needsPermission();
    if (requestPermission) {
      holdRef.current = { id: hold, requestPermission };
      setState('permission-hold');
      return;
    }
    let recognition: BrowserRecognition;
    try {
      recognition = new Recognition();
    } catch {
      setShowTapRetry(true);
      setError('当前浏览器无法初始化语音识别。');
      return;
    }

    holdRef.current = { id: hold, requestPermission };
    setState('starting');
    recognition.lang = language;
    recognition.interimResults = true;
    recognition.continuous = false;
    if (localRecognitionReadyRef.current && 'processLocally' in recognition) recognition.processLocally = true;

    let transcript = '';
    let ended = false;
    let released = false;
    let started = false;
    let timer: number | undefined;
    const stopRecognition = () => {
      clearTimeout(timer);
      recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
      ended = true;
    };
    const abortRecognition = () => {
      stopRecognition();
      try { recognition.abort(); } catch { /* 浏览器已经释放麦克风 */ }
    };
    const finishTranscript = () => {
      if (holdRef.current?.id === 'tap') holdRef.current = null;
      sessionRef.current = null;
      setState('idle');
      if (transcript) onUseText(transcript);
      else setError('没有识别到内容，请再按住说一次。');
    };
    const onRecognitionEnd = () => {
      stopRecognition();
      if (released || hold === 'tap') finishTranscript();
      else setState('waiting-release');
    };

    sessionRef.current = {
      finish: () => {
        released = true;
        if (ended) {
          finishTranscript();
          return;
        }
        setState('finishing');
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          abortRecognition();
          finishTranscript();
        }, 4500);
        try { recognition.stop(); } catch { /* 启动尚未完成时由 onstart 补停 */ }
      },
      cancel: () => {
        abortRecognition();
        sessionRef.current = null;
      },
    };

    recognition.onstart = () => {
      started = true;
      microphoneReadyRef.current = true;
      if (released) {
        try { recognition.stop(); } catch {
          abortRecognition();
          finishTranscript();
        }
        return;
      }
      setState('listening');
    };
    recognition.onresult = ({ results }) => {
      transcript = Array.from(results, (result) => result[0]?.transcript ?? '').join('').trim();
    };
    recognition.onerror = ({ error: code }) => {
      if (recognition.processLocally) localRecognitionReadyRef.current = false;
      sessionRef.current?.cancel();
      if (holdRef.current?.id === 'tap') holdRef.current = null;
      if (!started || code !== 'no-speech') setShowTapRetry(true);
      setState('idle');
      const detail = /^[a-z][a-z\d-]{0,39}$/i.test(code) ? `（${code}）` : '';
      const reason = code === 'not-allowed'
        ? microphoneReadyRef.current
          ? '麦克风已授权，但当前浏览器拒绝启动语音识别。'
          : '请开启麦克风权限，再按住说话。'
        : ERROR_MESSAGES[code] ?? '浏览器报告语音识别失败。';
      setError(reason + detail);
    };
    recognition.onend = onRecognitionEnd;
    timer = window.setTimeout(() => {
      abortRecognition();
      if (released || hold === 'tap') finishTranscript();
      else setState('waiting-release');
    }, 30000);

    try { recognition.start(); } catch (cause) {
      if (cause instanceof DOMException && cause.name === 'NotAllowedError') {
        recognition.onerror?.({ error: 'not-allowed' });
      } else {
        recognition.onerror?.({ error: 'start-failed' });
      }
    }
  }, [Recognition, language, needsPermission, onUseText]);

  const release = useCallback((hold: Hold) => {
    const active = holdRef.current;
    if (active?.id !== hold) return;
    holdRef.current = null;
    if (active.requestPermission) void authorize();
    else sessionRef.current?.finish();
  }, [authorize]);

  useEffect(() => {
    const button = buttonRef.current;
    if (!button) return;
    const suppress = (event: Event) => {
      if (event.cancelable) event.preventDefault();
      event.stopPropagation();
    };
    const onTouchStart = (event: TouchEvent) => {
      suppress(event);
      const touch = event.changedTouches[0];
      if (touch) start(`touch:${touch.identifier}`);
    };
    const onTouchEnd = (event: TouchEvent) => {
      suppress(event);
      for (const touch of Array.from(event.changedTouches)) release(`touch:${touch.identifier}`);
    };
    const onTouchCancel = (event: TouchEvent) => {
      suppress(event);
      if (Array.from(event.changedTouches).some(touch => holdRef.current?.id === `touch:${touch.identifier}`)) cancel();
    };
    // 仅拦截麦克风按钮上的原生手势，避免移动浏览器接管长按。
    button.addEventListener('touchstart', onTouchStart, { passive: false });
    button.addEventListener('touchmove', suppress, { passive: false });
    button.addEventListener('touchend', onTouchEnd, { passive: false });
    button.addEventListener('touchcancel', onTouchCancel, { passive: false });
    button.addEventListener('contextmenu', suppress);
    button.addEventListener('selectstart', suppress);
    return () => {
      button.removeEventListener('touchstart', onTouchStart);
      button.removeEventListener('touchmove', suppress);
      button.removeEventListener('touchend', onTouchEnd);
      button.removeEventListener('touchcancel', onTouchCancel);
      button.removeEventListener('contextmenu', suppress);
      button.removeEventListener('selectstart', suppress);
    };
  }, [cancel, release, start]);

  const pressed = state === 'permission-hold' || state === 'starting' || state === 'listening' || state === 'waiting-release';
  const busy = state === 'authorizing' || state === 'finishing';
  const tapRecording = holdRef.current?.id === 'tap';
  const startOrStopTap = () => {
    if (busy) return;
    if (tapRecording) release('tap');
    else if (!holdRef.current && needsPermission()) void authorize();
    else start('tap');
  };

  return (
    <div className="flex flex-col items-center gap-2 px-2 text-center">
      {Recognition && (
        <button ref={buttonRef} type="button" aria-label="按住说话" aria-pressed={pressed}
          aria-disabled={busy}
          className={`grid touch-none select-none place-items-center rounded-full border shadow-lg transition-colors
            ${compact ? 'h-12 w-12' : 'h-16 w-16'}
            ${pressed ? 'border-primary bg-primary text-primary-foreground' : isNeu
              ? 'border-white/60 bg-[#e8edf5] text-slate-700 neu-raised-focused'
              : 'border-white/40 bg-white/20 text-white backdrop-blur-sm'}`}
          style={{ WebkitTouchCallout: 'none' }}
          onPointerDown={(event) => {
            if (busy || event.pointerType === 'touch' || !event.isPrimary || event.button !== 0 || holdRef.current) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture?.(event.pointerId);
            start(`pointer:${event.pointerId}`);
          }}
          onPointerUp={(event) => release(`pointer:${event.pointerId}`)}
          onPointerCancel={(event) => { if (holdRef.current?.id === `pointer:${event.pointerId}`) cancel(); }}
          onLostPointerCapture={(event) => { if (holdRef.current?.id === `pointer:${event.pointerId}`) cancel(); }}
          onKeyDown={(event) => {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            if (!event.repeat) start('keyboard');
          }}
          onKeyUp={(event) => {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            release('keyboard');
          }}
          onBlur={() => { if (holdRef.current?.id === 'keyboard') cancel(); }}
          onClick={(event) => {
            if (event.detail === 0) startOrStopTap();
          }}>
          {busy
            ? <LoaderCircle className="pointer-events-none h-6 w-6 animate-spin" />
            : <Mic className="pointer-events-none h-6 w-6" />}
        </button>
      )}
      <p role="status" className={`text-xs font-medium ${isNeu ? 'text-slate-700' : 'text-white'}`}>
        {Recognition ? error || (tapRecording && state === 'listening'
          ? '正在录音，点一下结束'
          : STATUS_MESSAGES[state]) : '当前浏览器不支持网页语音识别，可用键盘语音输入。'}
      </p>
      {(!Recognition || error || showTapRetry || tapRecording) && (
        <div className="flex flex-wrap justify-center gap-x-2">
          {Recognition && (showTapRetry || tapRecording) && (
            <button type="button" disabled={busy || (pressed && !tapRecording)}
              className={`min-h-8 rounded-lg px-2 text-xs underline disabled:opacity-50 ${isNeu ? 'text-slate-700' : 'text-white'}`}
              onClick={startOrStopTap}>{tapRecording ? '点击结束' : '点按说话'}</button>
          )}
          <button type="button" className={`min-h-8 rounded-lg px-2 text-xs underline ${isNeu ? 'text-slate-700' : 'text-white'}`}
            onClick={() => { cancel(); onUseKeyboard(); }}>改用键盘输入</button>
        </div>
      )}
    </div>
  );
}
