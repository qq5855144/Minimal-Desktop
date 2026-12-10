import type { PrivacyVault } from '@/lib/privacyCrypto';
import type { DesktopData, SyncConfig, WidgetType } from '@/types';
import { CURRENT_DESKTOP_VERSION, parseDesktopData, privacyVaultSchema } from './desktopSchema';
import { DESKTOP_SETTINGS_KEY } from './desktopTheme';
import { findFirstAvailableSlot, LAYOUT_LIMITS, normalizeDesktopColumnCount } from './layoutEngine';
import { normalizeOrientationSettings } from './orientationLayout';
import { normalizeWallpaperBlur } from './wallpaperBlur';
import { createWidgetItem, getWidgetConfig } from './widgetConfig';
import { BUILTIN_DESKTOP_PAGES, BUILTIN_DESKTOP_SETTINGS } from './builtinDesktopData';

export const DESKTOP_DATA_KEY = 'ios_desktop_data';
const SYNC_KEY = 'ios_sync_config';
const SYNC_TOKEN_SESSION_KEY = 'ios_sync_token_session';
const SYNC_TOKEN_KEY = 'ios_sync_token';
export const SYNC_CONFIG_CHANGED_EVENT = 'minimal-desktop-sync-config-changed';
const PRIVACY_VAULT_KEY = 'ios_privacy_vault';
const PIN_LOCKOUT_KEY = 'ios_privacy_lockout';

/** 读取加密 vault */
export function loadPrivacyVault(): PrivacyVault | null {
  try {
    const raw = localStorage.getItem(PRIVACY_VAULT_KEY);
    if (!raw) return null;
    const parsed = privacyVaultSchema.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch { return null; }
}

/** 保存加密 vault */
export function savePrivacyVault(vault: PrivacyVault): boolean {
  try {
    localStorage.setItem(PRIVACY_VAULT_KEY, JSON.stringify(vault));
    return true;
  } catch {
    return false;
  }
}

/** 清除 vault（重置密码时调用，旧数据永久丢失） */
export function clearPrivacyVault(): boolean {
  try {
    localStorage.removeItem(PRIVACY_VAULT_KEY);
    return true;
  } catch {
    return false;
  }
}

interface LockoutState { failCount: number; lockedUntil: number; }

/** 读取锁定状态 */
export function loadLockout(): LockoutState {
  try {
    const raw = localStorage.getItem(PIN_LOCKOUT_KEY);
    if (raw) return JSON.parse(raw) as LockoutState;
  } catch { /* ignore */ }
  return { failCount: 0, lockedUntil: 0 };
}

/** 保存锁定状态 */
export function saveLockout(state: LockoutState): void {
  try { localStorage.setItem(PIN_LOCKOUT_KEY, JSON.stringify(state)); } catch { /* ignore */ }
}

/** 清除锁定状态 */
export function clearLockout(): void {
  try { localStorage.removeItem(PIN_LOCKOUT_KEY); } catch { /* ignore */ }
}

// 默认组件通过配置声明占位与基础信息，新增桌面组件时只需补配置并声明默认顺序
const DEFAULT_WIDGET_TYPES: WidgetType[] = ['clock', 'search'];

// 按 rowSpan 累加：clock(row=0, span=2) → search(row=2, span=1) → 系统应用(row=3)
export const WIDGET_ITEMS: import('@/types').DesktopItem[] = (() => {
  let nextRow = 0;
  return DEFAULT_WIDGET_TYPES.map((widgetType) => {
    const item = createWidgetItem(widgetType, 0, nextRow);
    nextRow += getWidgetConfig(widgetType).rowSpan;
    return item;
  });
})();

export const SYSTEM_APPS: import('@/types').DesktopItem[] = (() => {
  // 系统应用起始行 = 所有默认 widget 累计占用的行数
  const widgetRows = DEFAULT_WIDGET_TYPES.reduce(
    (sum, t) => sum + getWidgetConfig(t).rowSpan, 0,
  );
  return [
    { id: 'sys-add',      type: 'system', name: '添加应用', color: 'blue',   page: 0, row: widgetRows,     col: 0 },
    { id: 'sys-settings', type: 'system', name: '设置',     color: 'gray',   page: 0, row: widgetRows,     col: 1 },
    { id: 'sys-bookmarks', type: 'system', name: '书签', color: 'orange', page: 0, row: widgetRows, col: 3 },
    { id: 'sys-drive', type: 'system', name: '云盘', color: 'teal', page: 0, row: widgetRows + 1, col: 0 },
    { id: 'sys-sync',     type: 'system', name: '同步',     color: 'indigo', page: 0, row: widgetRows,     col: 2 },
  ] as import('@/types').DesktopItem[];
})();

/**
 * 默认桌面 = 内置桌面快照（作者桌面备份中的普通桌面数据）。
 * - 已剔除隐私桌面（privacyVault）与书签（bookmarks / 书签内容），不随内置数据下发；
 * - 快照内的网站快捷方式、文件夹、组件均为普通条目，用户删除后不会被迁移逻辑补回；
 * - 其中 sys-* 为应用核心功能项（添加应用 / 设置 / 书签入口 / 云盘 / 同步），
 *   沿用原有迁移逻辑：缺失时自动补回，避免核心入口被误删后无法找回。
 */
export const defaultDesktopData: DesktopData = {
  pages: BUILTIN_DESKTOP_PAGES,
  version: CURRENT_DESKTOP_VERSION,
};

function containsItemId(items: import('@/types').DesktopItem[], id: string): boolean {
  return items.some((item) => item.id === id || containsItemId(item.children ?? [], id));
}

export function loadDesktopData(): DesktopData {
  try {
    const raw = localStorage.getItem(DESKTOP_DATA_KEY);
    if (raw) {
      const validated = parseDesktopData(JSON.parse(raw));
      if (validated.ok) {
        const ensured = JSON.parse(JSON.stringify(validated.data)) as DesktopData;
        // ── 迁移 1：确保系统应用存在（允许位于文件夹内）──
        const layoutSettings = normalizeOrientationSettings(loadSettings());
        for (const sysApp of SYSTEM_APPS) {
          const exists = ensured.pages.some((page) => containsItemId(page, sysApp.id));
          if (!exists) {
            let placed = false;
            for (let p = 0; p < ensured.pages.length; p++) {
              const slot = findFirstAvailableSlot(
                ensured.pages[p],
                sysApp,
                layoutSettings.cols,
                layoutSettings.rows,
              );
              if (!slot) continue;
              ensured.pages[p].push({ ...sysApp, page: p, ...slot });
              placed = true;
              break;
            }
            if (!placed && ensured.pages.length < LAYOUT_LIMITS.maxPages) {
              ensured.pages.push([{ ...sysApp, page: ensured.pages.length, row: 0, col: 0 }]);
            }
          }
        }

        // ── 迁移 2：仅在确实存在旧 combined widget 时拆分为两个独立组件 ──
        // 当前数据中缺失的 clock/search 代表用户明确隐藏，不能在每次启动时补回。
        const hadLegacyCombinedWidget = ensured.pages.some((page) => (
          page.some((item) => item.id === 'widget-combined')
        ));
        for (let p = 0; p < ensured.pages.length; p++) {
          ensured.pages[p] = ensured.pages[p].filter((it) => it.id !== 'widget-combined');
        }
        if (hadLegacyCombinedWidget) {
          for (const w of WIDGET_ITEMS) {
            const exists = ensured.pages.flat().some((it) => it.id === w.id);
            if (!exists) {
              const migrationRows = Math.max(
                layoutSettings.rows,
                getWidgetConfig(w.widgetType).rowSpan,
              );
              const slot = findFirstAvailableSlot(
                ensured.pages[0],
                w,
                layoutSettings.cols,
                migrationRows,
              );
              if (slot) {
                ensured.pages[0].push({ ...w, page: 0, ...slot });
              } else {
                const newPage = ensured.pages.length;
                ensured.pages.push([{ ...w, page: newPage, row: 0, col: 0 }]);
              }
            }
          }
        }

        ensured.version = CURRENT_DESKTOP_VERSION;
        return ensured;
      }
    }
  } catch {
    // ignore
  }
  return JSON.parse(JSON.stringify(defaultDesktopData));
}

export function serializeDesktopData(data: DesktopData): string {
  // 隐私字段不进入普通桌面 localStorage：vault 单独存储。
  const { privacyVault: _v, privacyItems: _legacyItems, pinHash: _legacyPin, ...rest } = data;
  return JSON.stringify(rest);
}

export function saveDesktopData(data: DesktopData): boolean {
  try {
    localStorage.setItem(DESKTOP_DATA_KEY, serializeDesktopData(data));
    return true;
  } catch {
    return false;
  }
}

export function loadSyncConfig(): SyncConfig | null {
  try {
    const raw = localStorage.getItem(SYNC_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SyncConfig & {
        autoSyncDelaySeconds?: unknown;
        pendingConflictHead?: unknown;
        pendingConflictAt?: unknown;
      };
      // 迁移旧字段
      if (!parsed.fileName) parsed.fileName = 'desktop_backup.json';
      if (!parsed.syncInterval) parsed.syncInterval = 'manual';
      if (parsed.autoSync === undefined) parsed.autoSync = false;
      // 短暂版本曾提供可选间隔；当前由统一调度器管理，不再持久化该字段。
      const hadObsoleteAutoSyncDelay = Object.prototype.hasOwnProperty.call(
        parsed,
        'autoSyncDelaySeconds',
      );
      const hadLegacyConflict = Object.prototype.hasOwnProperty.call(parsed, 'pendingConflictHead')
        || Object.prototype.hasOwnProperty.call(parsed, 'pendingConflictAt');
      const hadInterruptedSync = parsed.syncStatus === 'syncing';
      delete parsed.autoSyncDelaySeconds;
      delete parsed.pendingConflictHead;
      delete parsed.pendingConflictAt;
      // 旧版冲突锁会让自动同步永久停住。升级后将任务恢复为待同步，并由新队列自动重试。
      if (hadLegacyConflict && parsed.autoSync) parsed.syncStatus = 'pending';
      else if (parsed.syncStatus === 'syncing') parsed.syncStatus = parsed.autoSync ? 'pending' : 'idle';
      else if (!parsed.syncStatus) parsed.syncStatus = parsed.lastSyncAt ? 'synced' : 'idle';
      if (parsed.rememberToken === undefined) parsed.rememberToken = false;
      // 旧版本曾把 PAT 明文写入 localStorage。迁移时立即移除，仅保留本会话副本。
      const legacyToken = parsed.token;
      if (legacyToken) {
        try { sessionStorage.setItem(SYNC_TOKEN_SESSION_KEY, legacyToken); } catch { /* ignore */ }
        parsed.token = '';
        try { localStorage.setItem(SYNC_KEY, JSON.stringify(parsed)); } catch { /* ignore */ }
      } else if (hadObsoleteAutoSyncDelay || hadLegacyConflict || hadInterruptedSync) {
        try { localStorage.setItem(SYNC_KEY, JSON.stringify(parsed)); } catch { /* ignore */ }
      }
      // 恢复 Token：勾选"保持登录"时持久化于 localStorage，否则仅当前会话副本。
      try {
        parsed.token = localStorage.getItem(SYNC_TOKEN_KEY) ?? '';
        if (!parsed.token) parsed.token = sessionStorage.getItem(SYNC_TOKEN_SESSION_KEY) ?? '';
      } catch { parsed.token = ''; }
      return parsed;
    }
  } catch {
    // ignore
  }
  return null;
}

export function saveSyncConfig(config: SyncConfig): void {
  const { token, ...persisted } = config;
  try { localStorage.setItem(SYNC_KEY, JSON.stringify({ ...persisted, token: '' })); } catch { /* ignore */ }
  try {
    if (config.rememberToken) {
      // 持久化模式：Token 写入 localStorage，并清除会话副本
      if (token) localStorage.setItem(SYNC_TOKEN_KEY, token);
      else localStorage.removeItem(SYNC_TOKEN_KEY);
      sessionStorage.removeItem(SYNC_TOKEN_SESSION_KEY);
    } else {
      // 会话模式：Token 仅保留在当前浏览会话，并清除持久化副本
      if (token) sessionStorage.setItem(SYNC_TOKEN_SESSION_KEY, token);
      else sessionStorage.removeItem(SYNC_TOKEN_SESSION_KEY);
      localStorage.removeItem(SYNC_TOKEN_KEY);
    }
  } catch { /* ignore */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SYNC_CONFIG_CHANGED_EVENT));
}

/** 基于最新持久化值原子合并，避免并发同步用旧配置覆盖刚写入的远端基线。 */
export function updateSyncConfig(patch: Partial<SyncConfig>): SyncConfig | null {
  const current = loadSyncConfig();
  if (!current) return null;
  const next = { ...current, ...patch };
  saveSyncConfig(next);
  return next;
}

export function clearSyncConfig(): void {
  try { localStorage.removeItem(SYNC_KEY); } catch { /* ignore */ }
  try { sessionStorage.removeItem(SYNC_TOKEN_SESSION_KEY); } catch { /* ignore */ }
  try { localStorage.removeItem(SYNC_TOKEN_KEY); } catch { /* ignore */ }
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(SYNC_CONFIG_CHANGED_EVENT));
}

// 内置默认壁纸（本地资源，导出供其他模块引用）
export const DEFAULT_BG_IMAGE = `${import.meta.env.BASE_URL}images/wallpaper-default.webp?v=b0da2e8c`;

/** 同时识别新版 WebP 与旧版 SVG，确保升级和云端旧设置都迁移到当前默认壁纸。 */
export function isBuiltInDefaultWallpaper(source?: string): boolean {
  if (!source) return false;
  const path = source.split(/[?#]/, 1)[0];
  return path.endsWith('/images/wallpaper-default.webp')
    || path.endsWith('/images/wallpaper-default.svg')
    || path === 'images/wallpaper-default.webp'
    || path === 'images/wallpaper-default.svg';
}

const DEFAULT_SETTINGS: import('@/types').DesktopSettings = {
  style: 'glassmorphism',
  iconSize: 46,
  iconRadiusPct: 25,
  cols: 4,
  rows: 8,
  bgType: 'image',
  bgImage: DEFAULT_BG_IMAGE,
  bgOverlayEnabled: false,
  bgOverlayScheme: 'aurora',
  applyOverlayToWallpaper: false,
  searchBarStyle: 'soft',
  searchEngine: 'bing',
  customEngines: [],
  deletedSearchEngineIds: [],
};

/**
 * 首次启动使用的默认外观：沿用内置桌面快照的设置，保证图标尺寸 / 行数与快照布局一致。
 * 背景仍使用内置默认壁纸，避免依赖快照中的 __default_wallpaper__ 占位符。
 */
const BUILTIN_DEFAULT_SETTINGS: import('@/types').DesktopSettings = {
  ...DEFAULT_SETTINGS,
  ...BUILTIN_DESKTOP_SETTINGS,
  bgType: 'image',
  bgImage: DEFAULT_BG_IMAGE,
};

export function loadSettings(): import('@/types').DesktopSettings {
  try {
    const raw = localStorage.getItem(DESKTOP_SETTINGS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      delete parsed.pixabayKey; // 已移除共享/客户端壁纸 API Key 方案
      const settings = { ...DEFAULT_SETTINGS, ...parsed } as import('@/types').DesktopSettings;
      if (parsed.bgBlurPx !== undefined) settings.bgBlurPx = normalizeWallpaperBlur(parsed.bgBlurPx);
      settings.cols = normalizeDesktopColumnCount(Number(parsed.cols ?? DEFAULT_SETTINGS.cols));
      settings.portraitCols = parsed.portraitCols === undefined
        ? undefined
        : normalizeDesktopColumnCount(Number(parsed.portraitCols));
      if (settings.landscapeCols !== undefined) {
        settings.landscapeCols = normalizeDesktopColumnCount(Number(settings.landscapeCols));
      }
      if (isBuiltInDefaultWallpaper(settings.bgImage)) settings.bgImage = DEFAULT_BG_IMAGE;
      return settings;
    }
  } catch { /* ignore */ }
  return { ...BUILTIN_DEFAULT_SETTINGS };
}

export function saveSettings(s: import('@/types').DesktopSettings): boolean {
  // blob: URL 刷新后失效；本地媒体本体已写入 IndexedDB，这里只保存恢复标记。
  const bgVideo =
    s.bgVideo?.startsWith('blob:') ? '__idb__' : s.bgVideo;
  const bgImage =
    s.bgImage?.startsWith('blob:') ? '__idb_wallpaper__' : s.bgImage;
  const toSave = { ...s, bgVideo, bgImage };
  try {
    localStorage.setItem(DESKTOP_SETTINGS_KEY, JSON.stringify(toSave));
    return true;
  } catch {
    return false;
  }
}
