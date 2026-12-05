import { LoaderCircle, Mic } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';

interface BrowserRecognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type RecognitionConstructor = new () => BrowserRecognition;
type Hold = number | 'keyboard' | 'assistive';
type RecordingState = 'idle' | 'starting' | 'listening' | 'waiting-release' | 'finishing';

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': '请开启麦克风权限，再按住说话。',
  'service-not-allowed': '当前浏览器无法使用语音识别，请改用键盘。',
  'audio-capture': '无法使用麦克风，请检查设备权限。',
  'no-speech': '没有听清，请再按住说一次。',
  network: '无法连接语音识别服务，请重试。',
};

const STATUS_MESSAGES: Record<RecordingState, string> = {
  idle: '按住说话',
  starting: '正在启动麦克风…',
  listening: '松手结束',
  'waiting-release': '松手结束',
  finishing: '正在识别…',
};

interface SearchVoiceInputProps {
  onUseText: (text: string) => void;
  isNeu: boolean;
  compact: boolean;
}

export default function SearchVoiceInput({ onUseText, isNeu, compact }: SearchVoiceInputProps) {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const holdRef = useRef<Hold | null>(null);
  const sessionRef = useRef<{ finish: () => void; cancel: () => void } | null>(null);
  const [state, setState] = useState<RecordingState>('idle');
  const [error, setError] = useState('');

  const cancel = useCallback(() => {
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
    };
  }, [cancel]);

  const start = (hold: Hold) => {
    if (!Recognition || holdRef.current !== null || sessionRef.current) return;
    let recognition: BrowserRecognition;
    try {
      recognition = new Recognition();
    } catch {
      setError('当前浏览器无法启动语音识别，请改用键盘。');
      return;
    }

    holdRef.current = hold;
    setState('starting');
    setError('');
    recognition.lang = document.documentElement.lang || navigator.language;
    recognition.interimResults = true;
    recognition.continuous = false;

    let transcript = '';
    let listening = false;
    let ended = false;
    let released = false;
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
      sessionRef.current = null;
      setState('idle');
      if (transcript) onUseText(transcript);
      else setError('没有识别到内容，请再按住说一次。');
    };
    const onRecognitionEnd = () => {
      stopRecognition();
      if (released) finishTranscript();
      else setState('waiting-release');
    };

    sessionRef.current = {
      finish: () => {
        released = true;
        if (ended) {
          finishTranscript();
          return;
        }
        if (!listening) {
          abortRecognition();
          sessionRef.current = null;
          setState('idle');
          setError('麦克风还未就绪，请授权后再次按住。');
          return;
        }
        setState('finishing');
        clearTimeout(timer);
        timer = window.setTimeout(() => {
          abortRecognition();
          finishTranscript();
        }, 2500);
        try { recognition.stop(); } catch { onRecognitionEnd(); }
      },
      cancel: () => {
        abortRecognition();
        sessionRef.current = null;
      },
    };

    recognition.onstart = () => {
      listening = true;
      setState('listening');
    };
    recognition.onresult = ({ results }) => {
      transcript = Array.from(results, (result) => result[0]?.transcript ?? '').join('').trim();
    };
    recognition.onerror = ({ error: code }) => {
      sessionRef.current?.cancel();
      setState('idle');
      setError(ERROR_MESSAGES[code] ?? '语音识别失败，请重试。');
    };
    recognition.onend = onRecognitionEnd;
    timer = window.setTimeout(() => {
      abortRecognition();
      if (released) finishTranscript();
      else setState('waiting-release');
    }, 30000);

    try { recognition.start(); } catch { recognition.onerror?.({ error: 'service-not-allowed' }); }
  };

  const release = (hold: Hold) => {
    if (holdRef.current !== hold) return;
    holdRef.current = null;
    sessionRef.current?.finish();
  };
  const pressed = state === 'starting' || state === 'listening' || state === 'waiting-release';

  return (
    <div className="flex flex-col items-center gap-2 px-2 text-center">
      {Recognition && (
        <button type="button" aria-label="按住说话" aria-pressed={pressed}
          disabled={state === 'finishing'}
          className={`grid touch-none select-none place-items-center rounded-full border shadow-lg transition-colors
            ${compact ? 'h-12 w-12' : 'h-16 w-16'}
            ${pressed ? 'border-primary bg-primary text-primary-foreground' : isNeu
              ? 'border-white/60 bg-[#e8edf5] text-slate-700 neu-raised-focused'
              : 'border-white/40 bg-white/20 text-white backdrop-blur-sm'}`}
          style={{ WebkitTouchCallout: 'none' }}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0 || holdRef.current !== null) return;
            event.preventDefault();
            event.currentTarget.setPointerCapture?.(event.pointerId);
            start(event.pointerId);
          }}
          onPointerUp={(event) => release(event.pointerId)}
          onPointerCancel={(event) => { if (holdRef.current === event.pointerId) cancel(); }}
          onLostPointerCapture={(event) => { if (holdRef.current === event.pointerId) cancel(); }}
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
          onBlur={() => { if (holdRef.current === 'keyboard') cancel(); }}
          onClick={(event) => {
            if (event.detail !== 0) return;
            if (holdRef.current === 'assistive') release('assistive');
            else start('assistive');
          }}>
          {state === 'finishing'
            ? <LoaderCircle className="h-6 w-6 animate-spin" />
            : <Mic className="h-6 w-6" />}
        </button>
      )}
      <p role="status" className={`text-xs font-medium ${isNeu ? 'text-slate-700' : 'text-white'}`}>
        {Recognition ? error || STATUS_MESSAGES[state] : '当前浏览器不支持网页语音识别，可用键盘语音输入。'}
      </p>
    </div>
  );
}
