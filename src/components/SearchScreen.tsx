/**
 * SearchScreen — 搜索专用全屏覆盖层
 * - 打开时自动聚焦输入框
 * - 空查询时显示搜索历史（本地存储，最多 20 条）
 * - 有输入时拉取搜索建议（扩展后台代理 / 可选 Web JSON API）
 * - 与主页搜索框使用相同的引擎 & 跳转逻辑
 */

import { ArrowUpLeft, Clock, Search, X } from 'lucide-react';
import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDesktop } from '@/contexts/DesktopContext';
import { openExternalUrl } from '@/lib/openExternal';
import { buildSearchUrl, getEngineById } from '@/lib/searchEngines';
import { shouldUseKeyboardForVoice } from '@/lib/voiceInputEnvironment';
import {
  fetchSandboxedBaiduSuggest,
  normalizeSuggestionList,
} from '@/lib/searchSuggestions';
import SearchEngineButton from './SearchEngineButton';
import SearchEnginePanel from './SearchEnginePanel';
import SearchVoiceInput from './SearchVoiceInput';

const SearchQrScanner = lazy(() => import('./SearchQrScanner'));

// ── 历史记录工具 ──────────────────────────────────────────────────────────────
const HISTORY_KEY = 'search-history';
const MAX_HISTORY = 20;

function loadHistory(): string[] {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
  } catch {
    return [];
  }
}

function saveHistory(list: string[]) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, MAX_HISTORY)));
}

function pushHistory(query: string) {
  const list = loadHistory().filter((h) => h !== query);
  saveHistory([query, ...list]);
}

// ── 搜索建议 ─────────────────────────────────────────────────────────────────
// 扩展环境由 background SW 请求；Web 优先使用部署方配置的同源 JSON API，
// 静态部署则在无同源权限的 sandbox iframe 内请求 JSONP，隔离第三方脚本。

// 内存缓存：最近 30 条，避免重复请求同一关键词
const suggestCache = new Map<string, string[]>();
const CACHE_MAX = 30;
function cacheSet(key: string, val: string[]) {
  if (suggestCache.size >= CACHE_MAX) suggestCache.delete(suggestCache.keys().next().value!);
  suggestCache.set(key, val);
}

async function fetchBaiduSuggest(wd: string, signal: AbortSignal): Promise<string[]> {
  // 缓存命中直接返回
  if (suggestCache.has(wd)) return suggestCache.get(wd)!;

  // ── 扩展环境：background service worker 代理 ──────────────────────────────
  if (import.meta.env.VITE_IS_EXTENSION === 'true') {
    try {
      const resp = await new Promise<{ ok: boolean; data: string[] }>((resolve, reject) => {
        if (signal.aborted) { reject(new DOMException('Aborted', 'AbortError')); return; }
        chrome.runtime.sendMessage({ type: 'FETCH_SUGGEST', query: wd }, (res) => {
          if (chrome.runtime.lastError) { reject(chrome.runtime.lastError); return; }
          resolve(res);
        });
        signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
      });
      const result = resp?.ok ? (resp.data ?? []) : [];
      if (result.length) cacheSet(wd, result);
      return result;
    } catch {
      return [];
    }
  }

  // Web：部署方可优先配置可信同源/边缘代理，
  // 例如 { suggestions: ["..."] } 或 { data: ["..."] }。
  const endpoint = import.meta.env.VITE_SUGGEST_API_URL?.trim();
  if (endpoint) {
    try {
      const url = new URL(endpoint, window.location.origin);
      if (url.origin === window.location.origin) {
        url.searchParams.set('q', wd);
        const response = await fetch(url, { signal, credentials: 'omit', referrerPolicy: 'no-referrer' });
        if (response.ok) {
          const body = await response.json() as { suggestions?: unknown; data?: unknown };
          const raw = Array.isArray(body.suggestions) ? body.suggestions : body.data;
          const result = normalizeSuggestionList(raw);
          if (result.length) {
            cacheSet(wd, result);
            return result;
          }
        }
      }
    } catch (error) {
      if (signal.aborted) throw error;
      // 同源代理暂时不可用时，继续使用下方的静态站点安全降级。
    }
  }

  const result = await fetchSandboxedBaiduSuggest(wd, signal);
  if (result.length) cacheSet(wd, result);
  return result;
}

// ── Props ────────────────────────────────────────────────────────────────────
export type SearchMode = 'keyboard' | 'voice' | 'scan';

interface SearchScreenProps {
  mode: SearchMode | null;
  onModeChange: (mode: SearchMode | null) => void;
}

// ── 主组件 ───────────────────────────────────────────────────────────────────
const SearchScreen: React.FC<SearchScreenProps> = ({ mode, onModeChange }) => {
  const open = mode !== null;
  const showSearch = open && mode !== 'scan';
  const keyboardVoice = mode === 'voice' && shouldUseKeyboardForVoice({
    userAgent: navigator.userAgent,
    clientPlatform: (navigator as Navigator & { userAgentData?: { platform: string } }).userAgentData?.platform,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
  });
  const { settings, viewport } = useDesktop();
  const [query, setQuery] = useState('');
  const [suggests, setSuggests] = useState<string[]>([]);
  const [history, setHistory] = useState<string[]>([]);
  const [enginePanelOpen, setEnginePanelOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchBarRef = useRef<HTMLDivElement>(null);
  const engineButtonRef = useRef<HTMLButtonElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const captureCloseRef = useRef<HTMLButtonElement>(null);
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const suggestTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const isNeu = settings.style === 'neumorphism';
  const isLiquid = settings.style === 'liquid-glass';
  const isOutline = settings.searchBarStyle === 'outline';
  const currentEngine = getEngineById(
    settings.searchEngine ?? 'bing',
    settings.customEngines,
    settings.deletedSearchEngineIds,
  );
  const { visual } = viewport;

  const closeSearch = useCallback(() => {
    setEnginePanelOpen(false);
    setQuery('');
    onModeChange(null);
  }, [onModeChange]);

  const openEnginePanel = useCallback(() => {
    clearTimeout(focusTimer.current);
    inputRef.current?.blur();
    setEnginePanelOpen(true);
  }, []);

  const closeEnginePanel = useCallback(() => {
    setEnginePanelOpen(false);
    engineButtonRef.current?.focus({ preventScroll: true });
  }, []);

  const focusSearchInput = useCallback(() => {
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  // 移动端的软键盘需要在点击入口的同一轮交互内聚焦，避免延时后只移动光标。
  useLayoutEffect(() => {
    if (keyboardVoice) focusSearchInput();
  }, [keyboardVoice, focusSearchInput]);

  // 浏览器返回键 → 关闭搜索屏回到桌面
  // 原理：open=true 时向 history 栈 push 一条记录，监听 popstate；
  //      其他途径关闭时主动 go(-1) 清掉该记录，避免 history 累积。
  const pushedRef = useRef(false);
  useEffect(() => {
    if (open) {
      window.history.pushState({ searchScreen: true }, '');
      pushedRef.current = true;
    } else {
      // 非 popstate 触发的关闭（如点击遮罩/Esc）：回退刚才 push 的记录
      if (pushedRef.current) {
        pushedRef.current = false;
        window.history.go(-1);
      }
    }
  }, [open]);

  useEffect(() => {
    const onPopState = () => {
      if (pushedRef.current) {
        pushedRef.current = false;
        closeSearch();
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [closeSearch]);

  // 语音和扫码入口不自动唤出软键盘。
  useEffect(() => {
    if (!open) return;
    setHistory(loadHistory());
    setSuggests([]);
  }, [open]);

  useEffect(() => {
    if (mode === 'scan') {
      captureCloseRef.current?.focus({ preventScroll: true });
      return;
    }
    if (mode === 'keyboard') {
      focusTimer.current = setTimeout(focusSearchInput, 80);
      return () => clearTimeout(focusTimer.current);
    }
  }, [mode, focusSearchInput]);

  // 原生 touch 事件拦截（防御性）：经 Portal 渲染后覆盖层已脱离 swipeContainerRef
  // 的 DOM 子树，touch 事件不会再冒泡到 Desktop 的原生翻页监听器。此处保留
  // stopPropagation 作为双重保险，防止后续重构改变挂载位置时回归。
  useLayoutEffect(() => {
    const el = overlayRef.current;
    if (!el) return;
    const stop = (e: TouchEvent) => e.stopPropagation();
    el.addEventListener('touchstart', stop, { passive: true });
    el.addEventListener('touchmove', stop, { passive: false });
    el.addEventListener('touchend', stop, { passive: true });
    el.addEventListener('touchcancel', stop, { passive: true });
    return () => {
      el.removeEventListener('touchstart', stop);
      el.removeEventListener('touchmove', stop);
      el.removeEventListener('touchend', stop);
      el.removeEventListener('touchcancel', stop);
    };
  }, [open]); // open 变 true → div 渲染 → layoutEffect 同步挂载监听器

  // 实时拉取建议（防抖 150ms + AbortController 取消旧请求）
  useEffect(() => {
    if (suggestTimer.current) clearTimeout(suggestTimer.current);
    abortRef.current?.abort();
    abortRef.current = null;
    if (!showSearch) return;
    const trimmed = query.trim();
    if (!trimmed) { setSuggests([]); return; }
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    suggestTimer.current = setTimeout(() => {
      void fetchBaiduSuggest(trimmed, ctrl.signal)
        .then((list) => {
          if (!ctrl.signal.aborted) setSuggests(list);
        })
        .catch(() => {
          // 快速输入会主动取消上一请求；网络或策略失败也应静默降级为直接搜索。
          if (!ctrl.signal.aborted) setSuggests([]);
        });
    }, 150);
    return () => {
      if (suggestTimer.current) clearTimeout(suggestTimer.current);
      ctrl.abort();
      if (abortRef.current === ctrl) abortRef.current = null;
    };
  }, [showSearch, query]);

  // 执行搜索
  const doSearch = useCallback((term: string) => {
    const t = term.trim();
    if (!t) return;
    pushHistory(t);
    const isUrl =
      /^https?:\/\//i.test(t) ||
      /^[a-zA-Z0-9-]+(\.[a-zA-Z]{2,})(\/.*)?$/.test(t);
    const url = isUrl
      ? (/^https?:\/\//i.test(t) ? t : `https://${t}`)
      : buildSearchUrl(currentEngine, t);
    openExternalUrl(url);
    setHistory(loadHistory());
    closeSearch();
  }, [currentEngine, closeSearch]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    doSearch(query);
  };

  const fillQuery = (term: string) => {
    setQuery(term);
    inputRef.current?.focus();
  };

  const openScannedUrl = (url: string) => {
    // 扫码是异步结果。当前标签页可以立即跳转，也可用返回键回到原来的桌面。
    const replaceSearchEntry = pushedRef.current && window.history.state?.searchScreen;
    pushedRef.current = false;
    closeSearch();
    if (replaceSearchEntry) {
      window.location.replace(url);
    } else {
      window.location.assign(url);
    }
  };

  const deleteHistory = (item: string) => {
    const next = history.filter((h) => h !== item);
    setHistory(next);
    saveHistory(next);
  };

  const clearAllHistory = () => {
    setHistory([]);
    saveHistory([]);
  };

  if (!open) return null;

  // 样式变量
  const isGlass = !isNeu;
  const backdrop = isGlass
    ? 'bg-black/30 backdrop-blur-2xl'
    : 'bg-[#e8edf5]';
  const inputBar = isOutline
    ? `flex h-11 items-center gap-1 rounded-[12px] border-2 bg-transparent px-3 ${
      isGlass ? 'border-white/90 shadow-[0_4px_14px_rgba(0,0,0,0.10)]' : 'border-slate-400/80'
    }`
    : isGlass
      ? 'flex h-11 items-center gap-1 rounded-full bg-white/25 px-3 shadow-lg'
      : 'flex h-11 items-center gap-1 rounded-full px-3 neu-raised-focused';
  const inputCls = isGlass
    ? 'flex-1 min-w-0 bg-transparent text-white placeholder:text-white/50 outline-none text-sm'
    : 'flex-1 min-w-0 bg-transparent text-slate-700 placeholder:text-slate-400 outline-none text-sm';
  const labelCls = isGlass ? 'text-white/70 text-sm font-medium' : 'text-slate-500 text-sm font-medium';
  const itemBg = isGlass ? 'liquid-control bg-white/15 hover:bg-white/25' : 'neu-suggest-item';
  const itemTextCls = isGlass ? 'text-white text-sm' : 'text-slate-700 text-sm';
  const iconCls = isGlass ? 'text-white/50 shrink-0 w-4 h-4' : 'text-slate-400 shrink-0 w-4 h-4';
  const actionCls = isGlass
    ? 'shrink-0 text-white/40 hover:text-white/80 transition-colors'
    : 'shrink-0 text-slate-400 hover:text-slate-600 transition-colors';

  // 通过 Portal 渲染到 document.body：
  // SearchScreen 在 React 树中挂载于 WidgetGridCell 内（SearchBar 作为 widget），
  // 而 WidgetGridCell 容器带有 `touch-none`（touch-action: none）。
  // CSS 规范规定：祖先的 touch-action: none 会禁用所有后代的原生触摸滚动，
  // 导致建议列表 overflow-y-auto 失效——手指滑动列表时无法滚动，浏览器转而把触摸
  // 判定为「点击」→ 触发建议项 onClick → doSearch → onClose →「返回桌面」。
  // 渲染到 body 后脱离 touch-none 祖先，原生滚动恢复。
  // 同时拦截 pointer 事件冒泡：React 合成事件即使经 Portal 仍按 React 树冒泡，
  // 不拦截会让 Portal 内事件回到 WidgetGridCell 的长按意图识别器。
  return createPortal(
    <div
      ref={overlayRef}
      data-search-overlay="true"
      role="dialog"
      aria-label={mode === 'voice' ? '语音输入' : mode === 'scan' ? '扫描二维码' : '专用搜索'}
      aria-modal={!enginePanelOpen}
      className="fixed inset-0 z-[500]"
      onClick={(e) => { if (e.target === e.currentTarget) closeSearch(); }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !enginePanelOpen && !e.nativeEvent.isComposing) closeSearch();
      }}
      onPointerDown={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onPointerCancel={(e) => e.stopPropagation()}
    >
      {/* 键盘只约束输入框和列表。背景铺满页面，避免视口缩短时露出一条底色。 */}
      <div aria-hidden="true" data-search-backdrop="true"
        className={`pointer-events-none absolute inset-0 min-h-[100lvh] ${backdrop}`}
        style={isGlass && !isLiquid ? { backdropFilter: 'blur(32px)', WebkitBackdropFilter: 'blur(32px)' } : undefined} />
      <div className="absolute flex min-h-0 max-w-xl -translate-x-1/2 flex-col gap-3 overflow-hidden"
        style={{
          left: visual.left + visual.width / 2,
          top: visual.top,
          width: visual.width,
          height: visual.height,
          paddingTop: `max(env(safe-area-inset-top, 0px), ${visual.height < 420 ? 12 : 40}px)`,
          paddingLeft: 'max(1rem, env(safe-area-inset-left, 0px))',
          paddingRight: 'max(1rem, env(safe-area-inset-right, 0px))',
        }}>
        {showSearch ? (<>
        {/* 搜索栏 */}
        <form className="shrink-0" onSubmit={handleSubmit}>
          <div ref={searchBarRef} className={`${inputBar} liquid-search`}
            data-search-style={isOutline ? 'outline' : 'soft'}
            style={isGlass && !isOutline && !isLiquid ? { backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } : undefined}>
            <SearchEngineButton ref={engineButtonRef} engine={currentEngine}
              expanded={enginePanelOpen} largeTarget onClick={openEnginePanel} />

            <input
              ref={inputRef}
              type="text"
              inputMode={keyboardVoice ? 'text' : 'search'}
              enterKeyHint="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索或输入网址后回车"
              className={inputCls}
              style={{ fontSize: 16 }}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
            />

            {/* 右侧唯一 × 按钮：有内容=清空，无内容=关闭搜索屏 */}
            <button
              type="button"
              onClick={() => (query ? setQuery('') : closeSearch())}
              className={`${actionCls} -mr-2 flex h-10 w-10 items-center justify-center`}
              aria-label={query ? '清空输入' : '关闭搜索'}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </form>
        {keyboardVoice && (
          <p role="status" className={`${labelCls} px-2 text-xs`}>请使用键盘上的麦克风输入。</p>
        )}

        {/* 内容区：建议 / 历史 */}
        <div
          className="flex-1 overflow-y-auto overscroll-contain min-h-0 scrollbar-none space-y-2 pb-[max(1rem,env(safe-area-inset-bottom))] px-2 pt-1"
          onTouchMove={(e) => e.stopPropagation()}
        >
          {query.trim() ? (
            /* 搜索建议 */
            <>
              <p className={labelCls}>搜索建议</p>
              <div className="space-y-1.5">
                {suggests.length === 0 && (
                  /* 建议加载中 or 无结果：直接回车搜索提示 */
                  <div className={`flex items-center gap-3 px-3 h-10 rounded-2xl ${itemBg} cursor-pointer transition-all active:scale-[0.98]`}
                    onClick={() => doSearch(query)}>
                    <Search className={iconCls} />
                    <span className={`${itemTextCls} flex-1 min-w-0 truncate`}>{query}</span>
                    <ArrowUpLeft className={actionCls + ' w-4 h-4'} />
                  </div>
                )}
                {suggests.map((s) => (
                  <div
                    key={s}
                    className={`flex items-center gap-3 px-3 h-10 rounded-2xl ${itemBg} cursor-pointer transition-all active:scale-[0.98]`}
                    onClick={() => doSearch(s)}
                  >
                    <Search className={iconCls} />
                    <span className={`${itemTextCls} flex-1 min-w-0 truncate`}>{s}</span>
                    {/* 填入输入框——44×44 最小触摸目标 */}
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); fillQuery(s); }}
                      className={`${actionCls} min-w-[44px] min-h-[44px] flex items-center justify-center -mr-1`}
                      aria-label="填入搜索框"
                    >
                      <ArrowUpLeft className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </>
          ) : (
            /* 搜索历史 */
            mode !== 'voice' && history.length > 0 && (
              <>
                <div className="flex items-center justify-between">
                  <p className={labelCls}>搜索历史</p>
                  <button type="button" onClick={clearAllHistory} className={actionCls + ' text-xs'}>
                    清除全部
                  </button>
                </div>
                <div className="space-y-1.5">
                  {history.map((h) => (
                    <div
                      key={h}
                      className={`flex items-center gap-3 px-3 h-10 rounded-2xl ${itemBg} cursor-pointer transition-all active:scale-[0.98]`}
                      onClick={() => doSearch(h)}
                    >
                      <Clock className={iconCls} />
                      <span className={`${itemTextCls} flex-1 min-w-0 truncate`}>{h}</span>
                      {/* 删除历史——44×44 最小触摸目标 */}
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); deleteHistory(h); }}
                        className={`${actionCls} min-w-[44px] min-h-[44px] flex items-center justify-center -mr-1`}
                        aria-label="删除该条历史"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              </>
            )
          )}
        </div>
        {mode === 'voice' && !keyboardVoice && !enginePanelOpen && (
          <div className="shrink-0"
            style={{ paddingBottom: `max(env(safe-area-inset-bottom, 0px), ${Math.min(48, visual.height * 0.065)}px)` }}>
            <SearchVoiceInput onUseText={setQuery} onUseKeyboard={focusSearchInput}
              isNeu={isNeu} compact={visual.height < 420} />
          </div>
        )}
        </>) : (
          <div className={`liquid-panel flex min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] ${isGlass ? 'bg-slate-950/45 text-white' : 'bg-white/60 text-slate-800'}`}>
            <header className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold">扫描二维码</h2>
              <button type="button" ref={captureCloseRef} aria-label="关闭搜索"
                className={`${actionCls} -mr-2 grid h-10 w-10 place-items-center rounded-full`}
                onClick={closeSearch}>
                <X className="h-5 w-5" />
              </button>
            </header>
            <Suspense fallback={<p role="status" className="text-sm">正在加载扫码功能…</p>}>
              <SearchQrScanner onOpenUrl={openScannedUrl} />
            </Suspense>
          </div>
        )}
      </div>
      {enginePanelOpen && (
        <SearchEnginePanel anchorRef={searchBarRef} aboveSearchScreen onClose={closeEnginePanel}
          onEngineSelected={focusSearchInput} />
      )}
    </div>,
    document.body,
  );
};

export default SearchScreen;
