import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SyncConfig } from '@/types';
import { CURRENT_DESKTOP_VERSION } from './desktopSchema';
import {
  DEFAULT_BG_IMAGE,
  loadDesktopData,
  loadSettings,
  loadSyncConfig,
  saveSettings,
  saveSyncConfig,
  updateSyncConfig,
  WIDGET_ITEMS,
  SYSTEM_APPS,
} from './storage';

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() { return values.size; },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => { values.delete(key); },
    setItem: (key, value) => { values.set(key, String(value)); },
  };
}

const config: SyncConfig = {
  token: 'github_pat_secret', owner: 'alice', repo: 'backup', branch: 'main',
  path: 'desktop_backup.json', fileName: 'desktop_backup.json',
  syncInterval: 'manual', autoSync: true,
};

describe('sync credential storage', () => {
  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryStorage());
    vi.stubGlobal('sessionStorage', memoryStorage());
  });

  it('keeps GitHub token out of persistent localStorage', () => {
    saveSyncConfig(config);
    expect(localStorage.getItem('ios_sync_config')).not.toContain(config.token);
    expect(loadSyncConfig()?.token).toBe(config.token);
  });

  it('migrates a legacy persisted token into sessionStorage', () => {
    localStorage.setItem('ios_sync_config', JSON.stringify(config));
    expect(loadSyncConfig()?.token).toBe(config.token);
    expect(localStorage.getItem('ios_sync_config')).not.toContain(config.token);
  });

  it('atomically patches sync preferences without losing the latest remote baseline', () => {
    saveSyncConfig({
      ...config,
      lastRemoteHead: 'latest-head',
      lastBackupBlobSha: 'latest-blob',
    });

    const updated = updateSyncConfig({ autoSync: false });

    expect(updated).toMatchObject({
      autoSync: false,
      lastRemoteHead: 'latest-head',
      lastBackupBlobSha: 'latest-blob',
    });
    expect(loadSyncConfig()).toMatchObject({
      autoSync: false,
      lastRemoteHead: 'latest-head',
      lastBackupBlobSha: 'latest-blob',
    });
  });

  it('removes the obsolete configurable automatic sync interval', () => {
    localStorage.setItem('ios_sync_config', JSON.stringify({
      ...config,
      autoSyncDelaySeconds: 15,
    }));

    expect(loadSyncConfig()).not.toHaveProperty('autoSyncDelaySeconds');
    expect(localStorage.getItem('ios_sync_config')).not.toContain('autoSyncDelaySeconds');
  });

  it('removes a legacy conflict lock and resumes automatic sync', () => {
    localStorage.setItem('ios_sync_config', JSON.stringify({
      ...config,
      pendingConflictHead: 'stale-head',
      pendingConflictAt: '2026-09-01T00:00:00.000Z',
    }));

    expect(loadSyncConfig()).toMatchObject({ syncStatus: 'pending', autoSync: true });
    expect(localStorage.getItem('ios_sync_config')).not.toContain('pendingConflict');
  });

  it('recovers an upload interrupted by a page reload', () => {
    localStorage.setItem('ios_sync_config', JSON.stringify({
      ...config,
      syncStatus: 'syncing',
    }));

    expect(loadSyncConfig()?.syncStatus).toBe('pending');
    expect(localStorage.getItem('ios_sync_config')).toContain('"syncStatus":"pending"');
  });

  it.each(['./images/wallpaper-default.svg', './images/wallpaper-default.webp'])(
    'migrates the previous built-in wallpaper %s to the current asset', (bgImage) => {
      localStorage.setItem('ios_desktop_settings', JSON.stringify({
        style: 'glassmorphism',
        bgType: 'image',
        bgImage,
      }));

      expect(loadSettings().bgImage).toBe(DEFAULT_BG_IMAGE);
      expect(DEFAULT_BG_IMAGE).toContain('images/wallpaper-default.webp');
    },
  );

  it('defaults legacy settings to the soft search bar style', () => {
    localStorage.setItem('ios_desktop_settings', JSON.stringify({
      style: 'glassmorphism', iconSize: 46, iconRadiusPct: 25, cols: 4, rows: 8,
    }));
    expect(loadSettings().searchBarStyle).toBe('soft');
  });

  it('persists the liquid glass style in desktop settings', () => {
    expect(saveSettings({ ...loadSettings(), style: 'liquid-glass' })).toBe(true);
    expect(loadSettings().style).toBe('liquid-glass');
  });

  it('loads and normalizes the remembered portrait column count', () => {
    localStorage.setItem('ios_desktop_settings', JSON.stringify({
      style: 'glassmorphism', iconSize: 46, iconRadiusPct: 25,
      cols: 6, portraitCols: 3, rows: 8,
    }));
    expect(loadSettings()).toMatchObject({ cols: 6, portraitCols: 4 });
  });

  it('recognizes system entries inside a folder instead of recreating duplicates', () => {
    localStorage.setItem('ios_desktop_data', JSON.stringify({
      version: CURRENT_DESKTOP_VERSION,
      pages: [[
        ...WIDGET_ITEMS,
        {
          id: 'tools',
          type: 'folder',
          name: '工具',
          color: 'gray',
          page: 0,
          row: 3,
          col: 0,
          folderLayout: '2x2',
          children: [
            { id: 'sys-add', type: 'system', name: '添加应用', color: 'blue', page: 0, row: 3, col: 0 },
            { id: 'sys-settings', type: 'system', name: '设置', color: 'gray', page: 0, row: 3, col: 0 },
            { id: 'sys-sync', type: 'system', name: '同步', color: 'indigo', page: 0, row: 3, col: 0 },
          ],
        },
      ]],
    }));

    const restored = loadDesktopData();
    const ids: string[] = [];
    const visit = (items: typeof restored.pages[number]) => {
      for (const item of items) {
        ids.push(item.id);
        if (item.children) visit(item.children);
      }
    };
    restored.pages.forEach(visit);

    expect(ids.filter((id) => id === 'sys-add')).toHaveLength(1);
    expect(ids.filter((id) => id === 'sys-settings')).toHaveLength(1);
    expect(ids.filter((id) => id === 'sys-sync')).toHaveLength(1);
    expect(restored.pages.flat().find((item) => item.id === 'tools')?.folderLayout).toBe('2x2');
  });

  it('preserves widgets explicitly removed by the user across reloads', () => {
    localStorage.setItem('ios_desktop_data', JSON.stringify({
      version: CURRENT_DESKTOP_VERSION,
      pages: [[
        { id: 'sys-add', type: 'system', name: '添加应用', color: 'blue', page: 0, row: 0, col: 0 },
        { id: 'sys-settings', type: 'system', name: '设置', color: 'gray', page: 0, row: 0, col: 1 },
        { id: 'sys-sync', type: 'system', name: '同步', color: 'indigo', page: 0, row: 0, col: 2 },
      ]],
    }));

    const restored = loadDesktopData();

    expect(restored.pages.flat().some((item) => item.type === 'widget')).toBe(false);
  });

  it('still splits a legacy combined widget into the independent defaults', () => {
    localStorage.setItem('ios_desktop_data', JSON.stringify({
      version: CURRENT_DESKTOP_VERSION,
      pages: [[{
        id: 'widget-combined',
        type: 'widget',
        widgetType: 'combined',
        name: '时钟与搜索',
        color: 'gray',
        page: 0,
        row: 0,
        col: 0,
      }]],
    }));

    const restored = loadDesktopData();
    const ids = restored.pages.flat().map((item) => item.id);

    expect(ids).not.toContain('widget-combined');
    expect(ids).toContain('widget-clock');
    expect(ids).toContain('widget-search');
  });
});

describe('bookmark entry migration', () => {
  it('adds the bookmark system entry once without moving existing applications', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    localStorage.setItem('ios_desktop_data', JSON.stringify({ version: 5, pages: [[{ id: 'existing', type: 'app', name: 'existing', url: 'https://example.com', color: 'blue', page: 0, row: 5, col: 2 }]] }));
    const first = loadDesktopData();
    expect(first.pages.flat().filter((item) => item.id === 'sys-bookmarks')).toHaveLength(1);
    expect(first.pages.flat().find((item) => item.id === 'existing')).toMatchObject({ row: 5, col: 2 });
    localStorage.setItem('ios_desktop_data', JSON.stringify(first));
    expect(loadDesktopData().pages.flat().filter((item) => item.id === 'sys-bookmarks')).toHaveLength(1);
    vi.unstubAllGlobals();
  });
});

describe('default desktop', () => {
  it('keeps legacy desktops within the page limit when the drive icon has no available slot', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    try {
      localStorage.setItem('ios_desktop_settings', JSON.stringify({ cols: 4, rows: 1 }));
      const systems = SYSTEM_APPS.filter((item) => item.id !== 'sys-drive');
      const pages = Array.from({ length: 20 }, (_, page) => Array.from({ length: 4 }, (_, col) => (
        page === 0
          ? { ...systems[col], row: 0, col }
          : { id: `app-${page}-${col}`, type: 'app', name: '应用', color: 'blue', page, row: 0, col }
      )));
      localStorage.setItem('ios_desktop_data', JSON.stringify({ version: CURRENT_DESKTOP_VERSION, pages }));
      expect(loadDesktopData().pages).toEqual(pages);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('starts a new desktop from the built-in snapshot without privacy vault or bookmarks', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    try {
      const desktop = loadDesktopData();
      // 首次启动即为内置桌面快照（而不是空白页）
      const items = desktop.pages.flat();
      expect(items.length).toBeGreaterThan(0);
      // 快照内的网站快捷方式 / 文件夹 / 组件都是普通条目，删除后不会被迁移逻辑补回；
      // 仅 sys-* 核心功能项保留原有的自动补回行为。
      const userItems = items.filter((item) => item.type !== 'system');
      expect(userItems.length).toBeGreaterThan(0);
      expect(userItems.every((item) => item.id.startsWith('sys-'))).toBe(false);
      // 隐私桌面与书签不随内置数据下发
      expect(desktop.privacyVault).toBeUndefined();
      expect(desktop.bookmarks).toBeUndefined();
      // 内置图标占位符已全部还原为真实 dataURL
      expect(items.every((item) => !item.iconUrl || !item.iconUrl.startsWith('@@ICON@@'))).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('removes retired shortcuts from old desktops without moving custom shortcuts', () => {
    vi.stubGlobal('localStorage', memoryStorage());
    try {
      const desktop = loadDesktopData();
      const preset = { id: 'site-maps', type: 'app' as const, name: '高德地图', url: 'https://www.amap.com/', color: 'green' as const, page: 0, row: 5, col: 0 };
      const custom = { ...preset, id: 'custom-map', row: 6, col: 2 };
      const folder = {
        id: 'my-folder', type: 'folder' as const, name: '出行', color: 'blue' as const, page: 0, row: 5, col: 1,
        children: [{ ...preset, id: 'site-rail' }, { ...custom, id: 'custom-map-in-folder' }],
      };
      desktop.pages[0].push(preset, custom, folder);
      localStorage.setItem('ios_desktop_data', JSON.stringify(desktop));
      expect(loadDesktopData().pages[0]).toEqual([
        ...desktop.pages[0].slice(0, -3), custom, { ...folder, children: [folder.children[1]] },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
