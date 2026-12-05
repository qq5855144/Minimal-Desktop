import { Mic, Square } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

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
type RecordingState = 'idle' | 'starting' | 'listening' | 'finishing';

const ERROR_MESSAGES: Record<string, string> = {
  'not-allowed': '麦克风权限未开启，请检查浏览器权限，或改用键盘输入。',
  'service-not-allowed': '当前浏览器无法使用语音识别服务，可以改用键盘输入。',
  'audio-capture': '浏览器无法使用麦克风，请检查麦克风是否可用。',
  'no-speech': '没有听清，请重试。',
  network: '语音识别服务连接失败，请重试或改用键盘输入。',
};

const STATUS_MESSAGES: Record<RecordingState, string> = {
  idle: '',
  starting: '正在启动麦克风…',
  listening: '正在听，请说出要搜索的内容。',
  finishing: '正在识别…',
};

interface SearchVoiceInputProps {
  onUseText: (text: string) => void;
  onUseKeyboard: () => void;
}

export default function SearchVoiceInput({ onUseText, onUseKeyboard }: SearchVoiceInputProps) {
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  const Recognition = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const stopSessionRef = useRef<(() => void) | null>(null);
  const recognitionRef = useRef<BrowserRecognition | null>(null);
  const [state, setState] = useState<RecordingState>('idle');
  const [text, setText] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const cancel = () => {
      if (!stopSessionRef.current) return;
      stopSessionRef.current();
      setState('idle');
    };
    const onVisibilityChange = () => { if (document.hidden) cancel(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', cancel);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', cancel);
      stopSessionRef.current?.();
    };
  }, []);

  const start = () => {
    if (!Recognition || recognitionRef.current) return;
    setText('');
    setError('');
    setState('starting');

    let recognition: BrowserRecognition;
    try {
      recognition = new Recognition();
    } catch {
      setError('当前浏览器无法启动语音识别，可以改用键盘输入。');
      setState('idle');
      return;
    }

    recognitionRef.current = recognition;
    recognition.lang = document.documentElement.lang || navigator.language;
    recognition.interimResults = true;
    recognition.continuous = false;
    let transcript = '';

    const release = () => {
      clearTimeout(timeout);
      recognition.onstart = recognition.onresult = recognition.onerror = recognition.onend = null;
      recognitionRef.current = null;
      stopSessionRef.current = null;
    };
    const cancel = () => {
      release();
      try { recognition.abort(); } catch { /* 未启动或浏览器已经释放 */ }
    };
    const timeout = window.setTimeout(() => {
      cancel();
      setState('idle');
      if (!transcript) setError('语音识别超时，请重试。');
    }, 30000);
    stopSessionRef.current = cancel;

    recognition.onstart = () => setState('listening');
    recognition.onresult = ({ results }) => {
      transcript = Array.from(results, (result) => result[0]?.transcript ?? '').join('').trim();
      setText(transcript);
    };
    recognition.onerror = ({ error: code }) => {
      cancel();
      setState('idle');
      setError(ERROR_MESSAGES[code] ?? '语音识别失败，请重试。');
    };
    recognition.onend = () => {
      release();
      setState('idle');
      if (!transcript) setError('没有识别到内容，请重试。');
    };
    try {
      recognition.start();
    } catch {
      recognition.onerror?.({ error: 'service-not-allowed' });
    }
  };

  const finish = () => {
    const recognition = recognitionRef.current;
    if (!recognition) return;
    setState('finishing');
    try { recognition.stop(); } catch { recognition.onerror?.({ error: 'service-not-allowed' }); }
  };

  return (
    <>
      <p role="status" className="text-sm">
        {error || STATUS_MESSAGES[state] || (Recognition
          ? text ? '识别完成，填入搜索框后可以修改。' : '语音由浏览器识别，部分浏览器会使用在线服务。'
          : '当前浏览器不支持网页语音识别，可使用键盘的语音输入。')}
      </p>
      {text && <p className="whitespace-pre-wrap break-words rounded-xl bg-current/5 px-3 py-2 text-sm select-text">{text}</p>}
      <div className="flex flex-wrap gap-2">
        {Recognition && (
          <button type="button"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-primary px-3 text-sm font-medium text-primary-foreground disabled:opacity-60"
            onClick={state === 'listening' ? finish : start}
            disabled={state === 'starting' || state === 'finishing'}>
            {state === 'listening' ? <Square className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {state === 'listening' ? '结束录音' : text ? '重新录音' : '开始录音'}
          </button>
        )}
        <button type="button" className="min-h-10 rounded-xl border border-current/20 px-3 text-sm"
          onClick={() => text ? onUseText(text) : onUseKeyboard()}>
          {text ? '填入搜索框' : '键盘输入'}
        </button>
      </div>
    </>
  );
}
