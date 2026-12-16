/**
 * SearchEnginePanel
 * 搜索引擎列表靠搜索框定位。编辑表单独立适配可视视口，避免被软键盘挤到顶部。
 * 图标使用用户提供的内联 SVG data URL，无需网络请求
 */

import { Pencil, Plus, Trash2, X } from 'lucide-react';
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'sonner';
import { useDesktop } from '@/contexts/DesktopContext';
import { useLongPressIntent } from '@/hooks/use-long-press-intent';
import { resolveSearchEnginePanelLayout } from '@/lib/searchEnginePanelLayout';
import {
  type AnyEngine,
  getAvailableSearchEngines,
  getEngineIconSrc,
  isBuiltinSearchEngine,
} from '@/lib/searchEngines';
import { clampFloatingPosition } from '@/lib/viewport';
import type { CustomSearchEngine } from '@/types';

interface SearchEnginePanelProps {
  /** 搜索栏外壳（整个搜索框）的矩形：面板竖直中轴与其对齐，垂直贴其边缘弹出。 */
  anchorRef: React.RefObject<HTMLElement>;
  aboveSearchScreen?: boolean;
  onClose: () => void;
  onEngineSelected?: () => void;
}

// ── 引擎图标：内置用内联 SVG，自定义引擎用多源候选链 ───────────────────────
const EngineIcon: React.FC<{ engine: AnyEngine; size?: number }> = ({ engine, size = 48 }) => {
  const letter = engine.name.slice(0, 1).toUpperCase();
  const iconSize = Math.round(size * 0.72);

  // 内置引擎：使用本地内联 SVG，单一来源不需要多源轮询
  if ('iconSrc' in engine && engine.iconSrc) {
    return (
      <div className="flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
        <img
          src={engine.iconSrc}
          alt={engine.name}
          width={iconSize}
          height={iconSize}
          draggable={false}
          className="object-contain"
        />
      </div>
    );
  }

  // 自定义引擎：iconUrl 可能是 DataURL 或外部 URL，用多源候选兜底
  const domain = (() => {
    try {
      const u = engine.urlTemplate.replace('{q}', 'test').replace(/%s/g, 'test');
      return new URL(u).hostname;
    } catch { return ''; }
  })();
  const iconUrl = 'iconUrl' in engine ? engine.iconUrl : undefined;
  const candidates = iconUrl
    ? [iconUrl, ...getFaviconCandidates(domain)]
    : getFaviconCandidates(domain);

  return (
    <div className="flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <MultiSourceImg
        candidates={candidates}
        alt={engine.name}
        size={iconSize}
        fallbackColor={engine.color}
        fallbackLetter={letter}
      />
    </div>
  );
};

// ── 添加自定义引擎表单 ────────────────────────────────────────────────────────
// ── 预设品牌色 ────────────────────────────────────────────────────────────────
const PRESET_COLORS = [
  '#E53935', '#D81B60', '#8E24AA', '#5E35B1',
  '#1E88E5', '#039BE5', '#00897B', '#43A047',
  '#FB8C00', '#F4511E', '#6D4C41', '#546E7A',
];

// ── 从 URL 自动解析搜索引擎信息 ────────────────────────────────────────────
const SEARCH_PARAMS = ['q', 'query', 'wd', 'keyword', 'kw', 's', 'text', 'search', 'p', 'w'];

function parseEngineUrl(input: string): {
  name: string; urlTemplate: string; iconCandidates: string[]; color: string;
} | null {
  try {
    let urlStr = input.trim();
    if (!urlStr) return null;
    if (!/^https?:\/\//i.test(urlStr)) urlStr = 'https://' + urlStr;

    // 支持 %s 占位符（Firefox/Chrome 自定义搜索引擎格式），统一转为内部 {q}
    if (urlStr.includes('%s')) {
      const urlTemplate = urlStr.replace(/%s/g, '{q}');
      const domain = new URL(urlStr.replace(/%s/g, 'placeholder')).hostname;
      const siteName = domain.replace(/^(www\.|m\.|s\.)/i, '').split('.')[0];
      const name = siteName.charAt(0).toUpperCase() + siteName.slice(1);
      const color = PRESET_COLORS[Math.abs(name.charCodeAt(0) % PRESET_COLORS.length)];
      return { name, urlTemplate, iconCandidates: getFaviconCandidates(domain), color };
    }

    const url = new URL(urlStr);
    const domain = url.hostname;
    const siteName = domain.replace(/^(www\.|m\.|s\.)/i, '').split('.')[0];
    const name = siteName.charAt(0).toUpperCase() + siteName.slice(1);
    const color = PRESET_COLORS[Math.abs(name.charCodeAt(0) % PRESET_COLORS.length)];
    const iconCandidates = getFaviconCandidates(domain);

    // 1. URL 末尾是 "param=" 形式
    if (/[?&][a-z_]+=$/.test(urlStr)) {
      return { name, urlTemplate: urlStr + '{q}', iconCandidates, color };
    }

    // 2. URL 中已含已知搜索参数且有值 → 字符串级替换
    for (const p of SEARCH_PARAMS) {
      const re = new RegExp(`([?&]${p}=)[^&]*`);
      if (re.test(urlStr)) {
        return { name, urlTemplate: urlStr.replace(re, `$1{q}`), iconCandidates, color };
      }
    }

    // 3. 未检测到搜索参数 → 追加 ?q={q}
    const base = url.origin + url.pathname.replace(/\/$/, '');
    return { name, urlTemplate: `${base}?q={q}`, iconCandidates, color };
  } catch {
    return null;
  }
}

// ── 多源 favicon 候选 URL ────────────────────────────────────────────────
function getFaviconCandidates(domain: string): string[] {
  return [
    `https://favicon.im/${domain}`,
    `https://icon.horse/icon/${domain}`,
    `https://www.google.com/s2/favicons?domain=${domain}&sz=64`,
    `https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://${domain}&size=64`,
    `https://${domain}/favicon.ico`,
  ];
}

// ── 多源图标组件：按序尝试候选 URL，全部失败则显示字母兜底 ────────────
const MultiSourceImg: React.FC<{
  candidates: string[];
  alt: string;
  size: number;
  fallbackColor: string;
  fallbackLetter: string;
  className?: string;
}> = ({ candidates, alt, size, fallbackColor, fallbackLetter, className }) => {
  const [idx, setIdx] = useState(0);
  const candidateKey = candidates.join('\n');
  useEffect(() => setIdx(0), [candidateKey]);
  const src = candidates[idx] ?? null;
  if (src) {
    return (
      <img
        key={src}
        src={src}
        alt={alt}
        width={size}
        height={size}
        draggable={false}
        referrerPolicy="no-referrer"
        className={`object-contain ${className ?? ''}`}
        onError={() => setIdx((i) => i + 1)}
      />
    );
  }
  // 全部失败 → 字母兜底
  return (
    <div
      className="flex items-center justify-center rounded-2xl shrink-0"
      style={{ width: size, height: size, background: fallbackColor }}
    >
      <span className="text-white font-bold" style={{ fontSize: size * 0.42 }}>
        {fallbackLetter}
      </span>
    </div>
  );
};

// 用 <img> 探测找到第一个可加载的候选 URL（不使用 fetch，彻底避免 CORS 问题）
function pickFirstLoadableIcon(candidates: string[]): Promise<string | null> {
  const tryNext = (i: number): Promise<string | null> => {
    if (i >= candidates.length) return Promise.resolve(null);
    const url = candidates[i];
    if (url.startsWith('data:')) return Promise.resolve(url);
    return new Promise<string | null>((resolve) => {
      const img = new Image();
      img.referrerPolicy = 'no-referrer';
      const timer = setTimeout(() => {
        img.onload = img.onerror = null;
        resolve(tryNext(i + 1));
      }, 4000);
      img.onload = () => { clearTimeout(timer); resolve(url); };
      img.onerror = () => { clearTimeout(timer); resolve(tryNext(i + 1)); };
      img.src = url;
    });
  };
  return tryNext(0);
}

interface EngineEditorFormProps {
  initialEngine?: AnyEngine;
  isNeu: boolean;
  onSave: (engine: CustomSearchEngine) => void;
  onCancel: () => void;
}

const EngineEditorForm: React.FC<EngineEditorFormProps> = ({
  initialEngine,
  isNeu,
  onSave,
  onCancel,
}) => {
  const [rawUrl, setRawUrl] = useState(initialEngine?.urlTemplate ?? '');
  const [customName, setCustomName] = useState(initialEngine?.name ?? '');
  const [selectedIconUrl, setSelectedIconUrl] = useState<string | null>(
    initialEngine ? getEngineIconSrc(initialEngine) : null,
  );
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const fieldsRef = useRef<HTMLDivElement>(null);

  const parsed = parseEngineUrl(rawUrl);
  const displayName = customName.trim() || parsed?.name || '';
  const canSubmit = !!parsed && displayName.length > 0;

  // 预览用图标候选：本地选择 > 自动识别多源候选链
  const previewCandidates: string[] = selectedIconUrl
    ? [selectedIconUrl]
    : (parsed?.iconCandidates ?? []);

  // 解析结果变化时自动填充名称
  useEffect(() => {
    if (!initialEngine && parsed?.name && !customName) setCustomName(parsed.name);
  }, [customName, initialEngine, parsed?.name]);

  // 横屏键盘可能只留出一行输入空间。只滚动表单内容，避免再次平移页面。
  useLayoutEffect(() => {
    const fields = fieldsRef.current;
    if (!fields || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const input = document.activeElement;
      if (!(input instanceof HTMLInputElement) || !fields.contains(input)) return;
      const area = fields.getBoundingClientRect();
      const field = input.getBoundingClientRect();
      if (field.top < area.top || area.height < field.height) {
        fields.scrollTop += field.top - area.top;
      } else if (field.bottom > area.bottom) {
        fields.scrollTop += field.bottom - area.bottom;
      }
    });
    observer.observe(fields);
    return () => observer.disconnect();
  }, []);

  // 选择本地图片文件
  const handleLocalIconChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const result = ev.target?.result;
      if (typeof result === 'string') setSelectedIconUrl(result);
    };
    reader.readAsDataURL(file);
  };

  // 提交：本地图标直接持久化；没有显式图标时从候选链选择可加载来源。
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !parsed || submitting) return;
    setSubmitting(true);
    let persistedIconUrl = selectedIconUrl ?? undefined;
    if (!persistedIconUrl && parsed.iconCandidates.length > 0) {
      persistedIconUrl =
        (await pickFirstLoadableIcon(parsed.iconCandidates)) ?? parsed.iconCandidates[0];
    }
    onSave({
      id: initialEngine?.id ?? `custom-${Date.now()}`,
      name: displayName,
      urlTemplate: parsed.urlTemplate,
      iconUrl: persistedIconUrl,
      color: initialEngine?.color ?? parsed.color,
    });
    setSubmitting(false);
  };

  const handleUrlChange = (value: string) => {
    setRawUrl(value);
    if (!initialEngine) {
      setCustomName('');
      setSelectedIconUrl(null);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="flex min-h-0 flex-col">
      <h2 className={`shrink-0 px-4 pb-2 pt-3 text-sm font-semibold ${isNeu ? 'text-slate-800' : 'text-white'}`}>
        {initialEngine ? '编辑搜索引擎' : '添加搜索引擎'}
      </h2>

      <div ref={fieldsRef} className="min-h-0 space-y-2.5 overflow-y-auto overscroll-contain px-4 py-1">
        {/* URL 输入 */}
        <input
          type="text"
          value={rawUrl}
          onChange={(e) => handleUrlChange(e.target.value)}
          aria-label="搜索引擎网址"
          placeholder="输入搜索引擎网址，如 https://bing.com"
          className={`w-full rounded-xl text-sm px-3 py-2 outline-none focus:ring-1 ${isNeu
            ? 'bg-[#e8edf5] text-slate-800 placeholder:text-slate-400 shadow-[inset_3px_3px_8px_rgba(151,163,180,0.42),inset_-3px_-3px_8px_rgba(255,255,255,0.9)] focus:ring-primary/30'
            : 'bg-white/10 text-white placeholder:text-white/40 focus:ring-white/40'}`}
          style={{ fontSize: 16 }}
          autoComplete="off"
          autoCapitalize="none"
        />

        {/* 自动识别预览 */}
        {parsed && (
          <div className={`flex items-center gap-3 rounded-xl px-3 py-2 ${isNeu ? 'bg-[#e8edf5] shadow-[5px_6px_14px_rgba(151,163,180,0.42),-4px_-4px_12px_rgba(255,255,255,0.9)]' : 'bg-white/8'}`}>
            {/* 图标区：点击可替换为本地图片 */}
            <button
              type="button"
              title="点击选择本地图标"
              onClick={() => fileInputRef.current?.click()}
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 relative group overflow-hidden hover:ring-2 transition-all ${isNeu ? 'bg-[#e8edf5] hover:ring-primary/30 shadow-[4px_5px_11px_rgba(151,163,180,0.46),-3px_-3px_9px_rgba(255,255,255,0.9)]' : 'hover:ring-white/40'}`}
              style={isNeu ? undefined : { background: 'rgba(255,255,255,0.12)' }}
            >
              {previewCandidates.length > 0 ? (
                <MultiSourceImg
                  candidates={previewCandidates}
                  alt={displayName}
                  size={28}
                  fallbackColor={initialEngine?.color ?? parsed.color}
                  fallbackLetter={displayName.slice(0, 1) || '?'}
                />
              ) : (
                <span className={`${isNeu ? 'text-slate-700' : 'text-white'} font-bold text-sm`}>{displayName.slice(0, 1) || '?'}</span>
              )}
              <span className="absolute inset-0 bg-black/40 rounded-xl flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                <span className="text-white text-[9px] leading-tight text-center px-0.5">本地<br/>图标</span>
              </span>
            </button>

            <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handleLocalIconChange} />

            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              aria-label="引擎名称"
              placeholder="引擎名称"
              className={`flex-1 min-w-0 bg-transparent text-sm outline-none pb-0.5 border-b ${isNeu ? 'text-slate-800 placeholder:text-slate-400 border-slate-200' : 'text-white placeholder:text-white/40 border-white/20'}`}
              style={{ fontSize: 16 }}
            />

            {selectedIconUrl && (
              <button type="button" title="重新自动识别图标" onClick={() => setSelectedIconUrl(null)}
                className={`shrink-0 transition-colors ${isNeu ? 'text-slate-400 hover:text-slate-700' : 'text-white/40 hover:text-white/80'}`}>
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        )}

        {rawUrl.trim().length > 0 && !parsed && (
          <p className="text-yellow-400 text-xs">请输入有效的网址</p>
        )}
      </div>

      <div className="flex shrink-0 gap-2 px-4 pt-2.5 pb-[max(0.75rem,env(safe-area-inset-bottom,0px))]">
        <button type="button" onClick={onCancel}
          className={`flex-1 rounded-xl py-2 text-sm transition-colors ${isNeu ? 'text-slate-600 bg-[#e8edf5] shadow-[4px_5px_11px_rgba(151,163,180,0.46),-3px_-3px_9px_rgba(255,255,255,0.9)] hover:bg-[#edf1f7]' : 'text-white/60 bg-white/10 hover:bg-white/15'}`}>
          取消
        </button>
        <button type="submit" disabled={!canSubmit || submitting}
          className="flex-1 rounded-xl py-2 text-sm text-white font-medium bg-primary/70 hover:bg-primary/90 transition-colors disabled:opacity-40">
          {submitting ? '保存中…' : '保存'}
        </button>
      </div>
    </form>
  );
};

interface EngineTileProps {
  engine: AnyEngine;
  active: boolean;
  isNeu: boolean;
  onSelect: () => void;
  onOpenMenu: (x: number, y: number) => void;
}

const EngineTile: React.FC<EngineTileProps> = ({ engine, active, isNeu, onSelect, onOpenMenu }) => {
  const tileRef = useRef<HTMLButtonElement>(null);
  const pressIntent = useLongPressIntent<HTMLButtonElement>({
    onLongPress: onOpenMenu,
  });

  // Android Chromium/WebView 可能在 React 的合成 contextmenu 回调执行前，
  // 已经依据 img 命中结果弹出原生长按菜单。直接在目标元素捕获阶段拦截
  // contextmenu/selectstart/dragstart，确保自定义 500ms 菜单不会被系统菜单覆盖。
  useLayoutEffect(() => {
    const tile = tileRef.current;
    if (!tile) return;
    const preventNativeLongPress = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    tile.addEventListener('contextmenu', preventNativeLongPress, true);
    tile.addEventListener('selectstart', preventNativeLongPress, true);
    tile.addEventListener('dragstart', preventNativeLongPress, true);
    return () => {
      tile.removeEventListener('contextmenu', preventNativeLongPress, true);
      tile.removeEventListener('selectstart', preventNativeLongPress, true);
      tile.removeEventListener('dragstart', preventNativeLongPress, true);
    };
  }, []);

  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (pressIntent.consumeClick()) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    onSelect();
  };

  return (
    <button
      ref={tileRef}
      type="button"
      draggable={false}
      onClick={handleClick}
      onPointerDown={pressIntent.onPointerDown}
      onPointerMove={pressIntent.onPointerMove}
      onPointerUp={pressIntent.onPointerUp}
      onPointerCancel={pressIntent.onPointerCancel}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDragStart={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return;
        event.preventDefault();
        const rect = event.currentTarget.getBoundingClientRect();
        onOpenMenu(rect.left + rect.width / 2, rect.top + rect.height / 2);
      }}
      className="search-engine-tile relative flex flex-col items-center gap-1 group py-0.5 min-w-0 select-none"
      aria-label={`${engine.name}，长按可编辑或删除`}
      aria-pressed={active}
    >
      <div className={`rounded-xl transition-all ${active ? `ring-2 ${isNeu ? 'ring-primary/70' : 'ring-white/80'} ring-offset-1 ring-offset-transparent` : ''}`}>
        <EngineIcon engine={engine} size={36} />
      </div>
      <span className={`${isNeu ? 'text-slate-600' : 'text-white/75'} text-[10px] text-center leading-tight w-full truncate px-0.5`}>
        {engine.name}
      </span>
    </button>
  );
};

// ── 主面板 ───────────────────────────────────────────────────────────────────
const SearchEnginePanel: React.FC<SearchEnginePanelProps> = ({
  anchorRef, aboveSearchScreen, onClose, onEngineSelected,
}) => {
  const { settings, updateSettings, viewport } = useDesktop();
  const isNeu = settings.style === 'neumorphism';
  const isLiquid = settings.style === 'liquid-glass';
  const [showAdd, setShowAdd] = useState(false);
  const [editingEngine, setEditingEngine] = useState<AnyEngine | null>(null);
  const [engineMenu, setEngineMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const engineMenuRef = useRef<HTMLDivElement>(null);
  const [anchorRect, setAnchorRect] = useState<DOMRect | null>(null);
  const [contentHeight, setContentHeight] = useState(0);
  const editorOpen = showAdd || editingEngine !== null;
  const dockEditor = !viewport.isWide || viewport.isHeightConstrained || viewport.isCompactLandscape;

  const currentId = settings.searchEngine ?? 'bing';
  const customEngines = settings.customEngines ?? [];
  const deletedEngineIds = settings.deletedSearchEngineIds ?? [];
  const allEngines = getAvailableSearchEngines(customEngines, deletedEngineIds);
  const activeId = allEngines.some((engine) => engine.id === currentId)
    ? currentId
    : allEngines[0]?.id;

  const measureAnchor = useCallback(() => {
    const next = anchorRef.current?.getBoundingClientRect() ?? null;
    setAnchorRect((previous) => (
      previous?.left === next?.left && previous?.top === next?.top
        && previous?.width === next?.width && previous?.height === next?.height
        ? previous : next
    ));
    if (panelRef.current) setContentHeight(panelRef.current.scrollHeight + 2);
  }, [anchorRef]);

  useLayoutEffect(() => {
    if (!editorOpen) measureAnchor();
  }, [measureAnchor, viewport, anchorRect, editorOpen, allEngines.length]);

  useEffect(() => {
    if (editorOpen || typeof ResizeObserver === 'undefined' || !anchorRef.current || !panelRef.current) return;
    const observer = new ResizeObserver(measureAnchor);
    observer.observe(anchorRef.current);
    observer.observe(panelRef.current);
    return () => observer.disconnect();
  }, [anchorRef, editorOpen, measureAnchor]);

  const hasAnchor = anchorRect !== null;
  useLayoutEffect(() => {
    if (editorOpen || hasAnchor) panelRef.current?.focus({ preventScroll: true });
  }, [editorOpen, hasAnchor]);

  const placement = !editorOpen && anchorRect
    ? resolveSearchEnginePanelLayout(anchorRect, viewport, contentHeight)
    : null;

  // 点击面板外部关闭
  useEffect(() => {
    const handler = (e: PointerEvent) => {
      const target = e.target as Node;
      if (panelRef.current?.contains(target) || engineMenuRef.current?.contains(target)) return;
      onClose();
    };
    const keyHandler = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (engineMenu) setEngineMenu(null);
      else onClose();
    };
    document.addEventListener('pointerdown', handler, true);
    document.addEventListener('keydown', keyHandler);
    return () => {
      document.removeEventListener('pointerdown', handler, true);
      document.removeEventListener('keydown', keyHandler);
    };
  }, [engineMenu, onClose]);

  const selectEngine = useCallback((id: string) => {
    updateSettings({ searchEngine: id });
    onClose();
    onEngineSelected?.();
  }, [updateSettings, onClose, onEngineSelected]);

  const saveEngine = useCallback((engine: CustomSearchEngine) => {
    const list = [
      ...customEngines.filter((candidate) => candidate.id !== engine.id),
      engine,
    ];
    updateSettings({
      customEngines: list,
      deletedSearchEngineIds: deletedEngineIds.filter((id) => id !== engine.id),
      searchEngine: editingEngine ? currentId : engine.id,
    });
    setShowAdd(false);
    setEditingEngine(null);
    onClose();
    toast.success(editingEngine ? '搜索引擎已更新' : '搜索引擎已添加');
  }, [customEngines, currentId, deletedEngineIds, editingEngine, onClose, updateSettings]);

  const removeEngine = useCallback((id: string) => {
    if (allEngines.length <= 1) {
      toast.error('至少需要保留一个搜索引擎');
      setEngineMenu(null);
      return;
    }
    const list = customEngines.filter((candidate) => candidate.id !== id);
    const nextDeleted = isBuiltinSearchEngine(id)
      ? [...new Set([...deletedEngineIds, id])]
      : deletedEngineIds.filter((deletedId) => deletedId !== id);
    const remaining = getAvailableSearchEngines(list, nextDeleted);
    updateSettings({
      customEngines: list,
      deletedSearchEngineIds: nextDeleted,
      searchEngine: currentId === id ? remaining[0].id : currentId,
    });
    setEngineMenu(null);
    toast.success('搜索引擎已删除');
  }, [allEngines.length, customEngines, currentId, deletedEngineIds, updateSettings]);

  const openEngineEditor = useCallback((id: string) => {
    const engine = allEngines.find((candidate) => candidate.id === id);
    if (!engine) return;
    setEngineMenu(null);
    setShowAdd(false);
    setEditingEngine(engine);
  }, [allEngines]);

  // 必须 Portal 到 body：桌面翻页滑轨使用 transform，普通后代的 fixed 定位会被
  // 滑轨接管并受桌面 overflow 裁剪，导致面板实际已打开却落在可视区之外。
  // React Portal 事件仍按组件树冒泡，因此同时阻止指针事件回到 WidgetGridCell，
  // 避免在面板内操作时触发长按菜单或组件拖拽。
  return createPortal(
    <div
      className={`fixed ${aboveSearchScreen ? 'z-[510]' : 'z-[200]'} ${
        editorOpen ? `flex justify-center bg-black/40 ${dockEditor ? 'items-end' : 'items-center p-3'}` : ''
      }`}
      style={{
        left: viewport.visual.left,
        top: viewport.visual.top,
        width: viewport.visual.width,
        height: viewport.visual.height,
      }}
      onClick={onClose}
      onPointerDown={(event) => event.stopPropagation()}
      onPointerMove={(event) => event.stopPropagation()}
      onPointerUp={(event) => event.stopPropagation()}
      onPointerCancel={(event) => event.stopPropagation()}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={editingEngine ? '编辑搜索引擎' : showAdd ? '添加搜索引擎' : '选择搜索引擎'}
        tabIndex={-1}
        className={`rounded-2xl outline-none liquid-panel ${
          editorOpen
            ? `flex max-h-full w-full max-w-md flex-col overflow-hidden ${dockEditor ? 'rounded-b-none' : ''}`
            : `fixed overflow-y-auto overscroll-contain ${placement?.upward ? 'animate-drop-up' : 'animate-drop-down'}`
        }`}
        style={{
          ...(editorOpen ? {} : {
            display: placement ? undefined : 'none',
            left: placement?.left,
            width: placement?.width,
            ...placement?.position,
          }),
          ...(isLiquid ? {} : {
            background: isNeu ? '#e8edf5' : 'rgba(28,28,32,0.94)',
            backdropFilter: isNeu ? undefined : 'blur(24px)',
            WebkitBackdropFilter: isNeu ? undefined : 'blur(24px)',
            border: isNeu ? '1px solid rgba(255,255,255,0.5)' : '1px solid rgba(255,255,255,0.13)',
            boxShadow: isNeu
              ? '8px 10px 26px rgba(151,163,180,0.58), -6px -6px 18px rgba(255,255,255,0.94)'
              : '0 8px 32px rgba(0,0,0,0.45)',
          }),
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {editorOpen ? (
          <EngineEditorForm
            key={editingEngine?.id ?? 'new-engine'}
            initialEngine={editingEngine ?? undefined}
            isNeu={isNeu}
            onSave={saveEngine}
            onCancel={() => {
              setShowAdd(false);
              setEditingEngine(null);
            }}
          />
        ) : (
          <div className="p-2.5">
            {/* 标题行 */}
            <div className="flex items-center justify-between px-1 pb-1.5">
              <span className={`${isNeu ? 'text-slate-500' : 'text-white/60'} text-xs font-medium`}>选择搜索引擎</span>
              <button
                type="button"
                onClick={onClose}
                aria-label="关闭搜索引擎池"
                className={`${isNeu ? 'text-slate-400 hover:text-slate-700' : 'text-white/40 hover:text-white/70'} transition-colors`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid gap-x-0.5 gap-y-2"
              style={{ gridTemplateColumns: `repeat(${placement?.columns ?? 1}, minmax(0, 1fr))` }}>
              {allEngines.map((eng) => {
                return (
                  <EngineTile
                    key={eng.id}
                    engine={eng}
                    active={eng.id === activeId}
                    isNeu={isNeu}
                    onSelect={() => selectEngine(eng.id)}
                    onOpenMenu={(x, y) => setEngineMenu({ id: eng.id, x, y })}
                  />
                );
              })}

              {/* 添加按钮 */}
              <button
                type="button"
                onClick={() => {
                  setEngineMenu(null);
                  setEditingEngine(null);
                  setShowAdd(true);
                }}
                className="flex flex-col items-center gap-1 py-0.5"
              >
                <div
                  className={`w-9 h-9 rounded-xl flex items-center justify-center ${isNeu ? 'bg-[#e8edf5] shadow-[4px_5px_11px_rgba(151,163,180,0.46),-3px_-3px_9px_rgba(255,255,255,0.9)]' : ''}`}
                  style={isNeu ? undefined : { background: 'rgba(255,255,255,0.12)' }}
                >
                  <Plus className={`w-5 h-5 ${isNeu ? 'text-slate-500' : 'text-white/70'}`} />
                </div>
                <span className={`${isNeu ? 'text-slate-500' : 'text-white/60'} text-[10px]`}>添加</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {engineMenu && (() => {
        const menuWidth = Math.min(152, viewport.visual.width);
        const menuHeight = Math.min(100, viewport.visual.height);
        const left = clampFloatingPosition(
          engineMenu.x,
          menuWidth,
          viewport.visual.left,
          viewport.visual.width,
          Math.min(8, (viewport.visual.width - menuWidth) / 2),
        );
        const top = clampFloatingPosition(
          engineMenu.y,
          menuHeight,
          viewport.visual.top,
          viewport.visual.height,
          Math.min(8, (viewport.visual.height - menuHeight) / 2),
        );
        return (
          <div
            ref={engineMenuRef}
            role="menu"
            aria-label="搜索引擎操作"
            className="fixed z-[210] rounded-2xl overflow-y-auto overscroll-contain shadow-2xl animate-scale-in p-1.5 liquid-panel"
            style={{
              left,
              top,
              width: menuWidth,
              maxHeight: menuHeight,
              ...(isLiquid ? {} : {
                background: isNeu ? '#e8edf5' : 'rgba(30,30,40,0.94)',
                backdropFilter: isNeu ? undefined : 'blur(24px)',
                WebkitBackdropFilter: isNeu ? undefined : 'blur(24px)',
                border: isNeu ? '1px solid rgba(255,255,255,0.5)' : '1px solid rgba(255,255,255,0.15)',
                boxShadow: isNeu ? '6px 8px 22px rgba(151,163,180,0.58), -4px -4px 12px rgba(255,255,255,0.94)' : undefined,
              }),
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => openEngineEditor(engineMenu.id)}
              className={`flex items-center gap-2.5 w-full px-3 py-2.5 rounded-lg text-sm transition-colors ${isNeu ? 'text-slate-700 hover:bg-slate-100' : 'text-white/90 hover:bg-white/15'}`}
            >
              <Pencil className="w-4 h-4 text-primary shrink-0" />
              编辑
            </button>
            <div className={`h-px my-0.5 ${isNeu ? 'bg-slate-200' : 'bg-white/10'}`} />
            <button
              type="button"
              role="menuitem"
              onClick={() => removeEngine(engineMenu.id)}
              className={`flex items-center gap-2.5 w-full px-3 py-2.5 rounded-lg text-sm text-red-400 transition-colors ${isNeu ? 'hover:bg-red-50' : 'hover:bg-white/15'}`}
            >
              <Trash2 className="w-4 h-4 shrink-0" />
              删除
            </button>
          </div>
        );
      })()}
    </div>,
    document.body,
  );
};

export default SearchEnginePanel;
