import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { isVmSandboxMode } from './vmSandbox.ts';

export interface CloudPreferencesPayload {
  uid?: string;
  ownerUid?: string;
  theme?: string;
  accentColor?: string;
  blurIntensity?: number;
  glassOpacity?: number;
  wallpaper?: string;
  preservedMashosWallpaper?: string;
  iconSize?: 'small' | 'medium' | 'large';
  windowControlStyle?: 'macos' | 'windows11';
  nativeGesturesEnabled?: boolean;
  launcherMode?: 'default' | 'win11' | 'macos';
  soundVolume?: number;
  soundMuted?: boolean;
  soundEffectsEnabled?: boolean;
  restoreWorkspace?: boolean;
  backgroundSyncEnabled?: boolean;
  backgroundWorkPermissionGranted?: boolean;
  tauriBackgroundEnabled?: boolean;
  atlasVoiceEnabled?: boolean;
  dnd?: boolean;
  notifAppPrefs?: Record<string, boolean>;
  updatedAt?: number;
}

export interface CustomAppIconConfig {
  icon?: string;
  bg?: string;
}

export interface CloudDesktopStatePayload {
  ownerUid?: string;
  widgets?: any[];
  iconPositions?: Record<string, { x: number; y: number }>;
  sortMode?: 'name' | 'date' | 'type' | 'custom';
  customLabels?: Record<string, string>;
  customIcons?: Record<string, CustomAppIconConfig>;
  pinnedDesktopApps?: string[];
  hiddenDesktopShortcuts?: string[];
  hiddenStartApps?: string[];
  widgetLayoutUpdatedAt?: number;
  deletedWidgetIds?: string[];
  dismissedDefaultWidgets?: {
    system_status?: boolean;
    atlas_quick_chat?: boolean;
  };
  updatedAt?: number;
}

export const CLOUD_PREFS_EVENT = 'mashos_cloud_prefs_synced';
export const CLOUD_DESKTOP_EVENT = 'mashos_cloud_desktop_synced';
export const CLOUD_APP_STATE_EVENT = 'mashos_cloud_app_state_synced';
export const CLOUD_ATLAS_CHAT_EVENT = 'mashos_cloud_atlas_chat_synced';
export const CLOUD_CRITICAL_SYNC_EVENT = 'mashos_cloud_critical_synced';
export const SYNC_QUEUE_EVENT = 'mashos_sync_queue_changed';

const PREFS_DEFAULT: Required<Omit<CloudPreferencesPayload, 'uid' | 'ownerUid'>> = {
  theme: 'dark',
  accentColor: '#3b82f6',
  blurIntensity: 24,
  glassOpacity: 0.78,
  wallpaper: '',
  preservedMashosWallpaper: '',
  iconSize: 'medium',
  windowControlStyle: 'macos',
  nativeGesturesEnabled: true,
  launcherMode: 'default',
  soundVolume: 0.85,
  soundMuted: false,
  soundEffectsEnabled: true,
  restoreWorkspace: true,
  backgroundSyncEnabled: true,
  backgroundWorkPermissionGranted: false,
  tauriBackgroundEnabled: true,
  atlasVoiceEnabled: true,
  dnd: false,
  notifAppPrefs: {},
  updatedAt: 0
};

const DESKTOP_ALLOWED_KEYS = new Set([
  'ownerUid',
  'widgets',
  'iconPositions',
  'sortMode',
  'customLabels',
  'customIcons',
  'pinnedDesktopApps',
  'hiddenDesktopShortcuts',
  'hiddenStartApps',
  'widgetLayoutUpdatedAt',
  'deletedWidgetIds',
  'dismissedDefaultWidgets',
  'updatedAt'
]);

const DESKTOP_DEFAULT: Required<Omit<CloudDesktopStatePayload, 'ownerUid'>> = {
  widgets: [],
  iconPositions: {},
  sortMode: 'custom',
  customLabels: {},
  customIcons: {},
  pinnedDesktopApps: [],
  hiddenDesktopShortcuts: [],
  hiddenStartApps: [],
  widgetLayoutUpdatedAt: 0,
  deletedWidgetIds: [],
  dismissedDefaultWidgets: {},
  updatedAt: 0
};

class UserCloudSyncService {
  private prefsCache: CloudPreferencesPayload = { ...PREFS_DEFAULT };
  private desktopCache: CloudDesktopStatePayload = { ...DESKTOP_DEFAULT };
  private appStateCache = new Map<string, { data: any; updatedAt: number }>();
  private atlasChatMessages: any[] = [];
  private atlasChatUpdatedAt = 0;

  private activeUid: string | null = null;
  private prefsDirty = false;
  private pendingPrefsPatch: Partial<CloudPreferencesPayload> = {};
  private hasLoadedPrefsFromCloud = false;
  private hasLoadedDesktopFromCloud = false;
  private loadedApps = new Set<string>();
  private desktopDirty = false;
  private dirtyApps = new Set<string>();
  private atlasChatDirty = false;
  private prefsTimer: any = null;
  private desktopTimer: any = null;
  private appTimers = new Map<string, any>();
  private atlasChatTimer: any = null;
  private isSyncingDown = false;
  private listenersBound = false;
  private syncSuspended = false;
  private desktopMutationSeq = 0;
  private desktopPushPromise: Promise<boolean> | null = null;
  private appMutationSeq = new Map<string, number>();
  private appPushPromises = new Map<string, Promise<boolean>>();

  constructor() {
    if (isVmSandboxMode()) return;
    if (typeof window !== 'undefined' && !this.listenersBound) {
      this.listenersBound = true;
      window.addEventListener('mashos_user_changed', () => {
        const nextUid = auth?.currentUser?.uid || null;
        if (nextUid !== this.activeUid) {
          this.resetCachesForUidChange(nextUid);
        }
        if (nextUid) {
          void this.syncAllDown();
        }
      });
      window.addEventListener('mashos_before_logout', () => {
        this.flushPendingTimers();
        this.resetCachesForUidChange(null);
      });
      const flushOnLeave = () => {
        if (this.syncSuspended || isVmSandboxMode()) return;
        const uid = this.getUid();
        if (!db || !uid) return;
        if (this.prefsTimer) {
          clearTimeout(this.prefsTimer);
          this.prefsTimer = null;
        }
        if (this.prefsDirty && Object.keys(this.pendingPrefsPatch).length > 0) {
          void this.pushPreferencesToCloud(uid);
        }
        if (this.desktopTimer) {
          clearTimeout(this.desktopTimer);
          this.desktopTimer = null;
        }
        if (this.desktopDirty) {
          void this.pushDesktopStateToCloud(uid);
        }
        if (this.appTimers.size > 0) {
          this.appTimers.forEach((t) => clearTimeout(t));
          this.appTimers.clear();
        }
        if (this.dirtyApps.size > 0) {
          Array.from(this.dirtyApps).forEach((appId) => {
            void this.pushAppStateToCloud(uid, appId);
          });
        }
      };
      window.addEventListener('beforeunload', flushOnLeave);
      window.addEventListener('pagehide', flushOnLeave);
      document.addEventListener('visibilitychange', () => {
        if (document.hidden) flushOnLeave();
      });
    }
  }

  private resetCachesForUidChange(nextUid: string | null) {
    this.flushPendingTimers();
    this.activeUid = nextUid;
    this.prefsCache = { ...PREFS_DEFAULT };
    this.desktopCache = { ...DESKTOP_DEFAULT };
    this.appStateCache.clear();
    this.atlasChatMessages = [];
    this.atlasChatUpdatedAt = 0;
    this.prefsDirty = false;
    this.pendingPrefsPatch = {};
    this.hasLoadedPrefsFromCloud = false;
    this.hasLoadedDesktopFromCloud = false;
    this.loadedApps.clear();
    this.desktopDirty = false;
    this.dirtyApps.clear();
    this.atlasChatDirty = false;
    this.desktopMutationSeq++;
    this.desktopPushPromise = null;
    this.appMutationSeq.clear();
    this.appPushPromises.clear();
  }

  private flushPendingTimers() {
    if (this.prefsTimer) {
      clearTimeout(this.prefsTimer);
      this.prefsTimer = null;
    }
    if (this.desktopTimer) {
      clearTimeout(this.desktopTimer);
      this.desktopTimer = null;
    }
    if (this.atlasChatTimer) {
      clearTimeout(this.atlasChatTimer);
      this.atlasChatTimer = null;
    }
    this.appTimers.forEach((t) => clearTimeout(t));
    this.appTimers.clear();
  }

  public suspendAndClearAll() {
    this.syncSuspended = true;
    this.resetCachesForUidChange(null);
  }

  public getUid(): string | null {
    if (this.syncSuspended || isVmSandboxMode()) return null;
    return auth?.currentUser?.uid || null;
  }

  public getPreferences(): CloudPreferencesPayload {
    return { ...this.prefsCache };
  }

  public getDesktopState(): CloudDesktopStatePayload {
    const customIconsCopy: Record<string, CustomAppIconConfig> = {};
    for (const [k, v] of Object.entries(this.desktopCache.customIcons || {})) {
      if (v && typeof v === 'object') {
        customIconsCopy[k] = { ...v };
      }
    }
    return {
      ...this.desktopCache,
      widgets: Array.isArray(this.desktopCache.widgets) ? [...this.desktopCache.widgets] : [],
      iconPositions: { ...(this.desktopCache.iconPositions || {}) },
      customLabels: { ...(this.desktopCache.customLabels || {}) },
      customIcons: customIconsCopy,
      pinnedDesktopApps: [...(this.desktopCache.pinnedDesktopApps || [])],
      hiddenDesktopShortcuts: [...(this.desktopCache.hiddenDesktopShortcuts || [])],
      hiddenStartApps: [...(this.desktopCache.hiddenStartApps || [])],
      widgetLayoutUpdatedAt: Number(this.desktopCache.widgetLayoutUpdatedAt || 0),
      deletedWidgetIds: [...(this.desktopCache.deletedWidgetIds || [])],
      dismissedDefaultWidgets: { ...(this.desktopCache.dismissedDefaultWidgets || {}) }
    };
  }

  public getAppState<T = any>(appId: string, fallback: T): T {
    const entry = this.appStateCache.get(appId);
    if (!entry || entry.data === undefined || entry.data === null) return fallback;
    return entry.data as T;
  }

  public getAppStateUpdatedAt(appId: string): number {
    const cleanId = appId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    return Number(this.appStateCache.get(cleanId)?.updatedAt || 0);
  }

  public getAtlasChatMessages(): any[] {
    return [...this.atlasChatMessages];
  }

  public hasPendingPrefsKey(key: keyof CloudPreferencesPayload): boolean {
    return Object.prototype.hasOwnProperty.call(this.pendingPrefsPatch, key);
  }

  public isPrefsDirty(): boolean {
    return this.prefsDirty;
  }

  private sanitizePrefsPatch(uid: string, patch: Partial<CloudPreferencesPayload>): CloudPreferencesPayload {
    const payload: CloudPreferencesPayload = {
      uid,
      ownerUid: uid,
      updatedAt: Date.now()
    };
    if ('theme' in patch && typeof patch.theme === 'string') {
      payload.theme = patch.theme.slice(0, 32) || 'dark';
    }
    if ('accentColor' in patch && typeof patch.accentColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(patch.accentColor)) {
      payload.accentColor = patch.accentColor.toLowerCase();
    }
    if ('blurIntensity' in patch && Number.isFinite(Number(patch.blurIntensity))) {
      payload.blurIntensity = Math.max(0, Math.min(36, Math.round(Number(patch.blurIntensity))));
    }
    if ('glassOpacity' in patch && Number.isFinite(Number(patch.glassOpacity))) {
      payload.glassOpacity = Math.max(0.35, Math.min(0.98, Number(Number(patch.glassOpacity).toFixed(2))));
    }
    if ('iconSize' in patch && ['small', 'medium', 'large'].includes(String(patch.iconSize))) {
      payload.iconSize = patch.iconSize as 'small' | 'medium' | 'large';
    }
    if ('windowControlStyle' in patch && (patch.windowControlStyle === 'macos' || patch.windowControlStyle === 'windows11')) {
      payload.windowControlStyle = patch.windowControlStyle;
    }
    if ('nativeGesturesEnabled' in patch && typeof patch.nativeGesturesEnabled === 'boolean') {
      payload.nativeGesturesEnabled = patch.nativeGesturesEnabled;
    }
    if ('launcherMode' in patch && ['default', 'win11', 'macos'].includes(String(patch.launcherMode))) {
      payload.launcherMode = patch.launcherMode as 'default' | 'win11' | 'macos';
    }
    if ('soundVolume' in patch && Number.isFinite(Number(patch.soundVolume))) {
      payload.soundVolume = Math.max(0, Math.min(1, Number(patch.soundVolume)));
    }
    if ('soundMuted' in patch && typeof patch.soundMuted === 'boolean') {
      payload.soundMuted = patch.soundMuted;
    }
    if ('soundEffectsEnabled' in patch && typeof patch.soundEffectsEnabled === 'boolean') {
      payload.soundEffectsEnabled = patch.soundEffectsEnabled;
    }
    if ('restoreWorkspace' in patch && typeof patch.restoreWorkspace === 'boolean') {
      payload.restoreWorkspace = patch.restoreWorkspace;
    }
    if ('backgroundSyncEnabled' in patch && typeof patch.backgroundSyncEnabled === 'boolean') {
      payload.backgroundSyncEnabled = patch.backgroundSyncEnabled;
    }
    if ('backgroundWorkPermissionGranted' in patch && typeof patch.backgroundWorkPermissionGranted === 'boolean') {
      payload.backgroundWorkPermissionGranted = patch.backgroundWorkPermissionGranted;
    }
    if ('tauriBackgroundEnabled' in patch && typeof patch.tauriBackgroundEnabled === 'boolean') {
      payload.tauriBackgroundEnabled = patch.tauriBackgroundEnabled;
    }
    if ('atlasVoiceEnabled' in patch && typeof patch.atlasVoiceEnabled === 'boolean') {
      payload.atlasVoiceEnabled = patch.atlasVoiceEnabled;
    }
    if ('dnd' in patch && typeof patch.dnd === 'boolean') {
      payload.dnd = patch.dnd;
    }
    if ('notifAppPrefs' in patch && patch.notifAppPrefs && typeof patch.notifAppPrefs === 'object') {
      payload.notifAppPrefs = { ...patch.notifAppPrefs };
    }
    if ('wallpaper' in patch && typeof patch.wallpaper === 'string' && patch.wallpaper.length > 0 && patch.wallpaper.length <= 2048) {
      payload.wallpaper = patch.wallpaper;
    }
    if ('preservedMashosWallpaper' in patch && typeof patch.preservedMashosWallpaper === 'string' && patch.preservedMashosWallpaper.length > 0 && patch.preservedMashosWallpaper.length <= 2048) {
      payload.preservedMashosWallpaper = patch.preservedMashosWallpaper;
    }
    return payload;
  }

  public updatePreferences(patch: Partial<CloudPreferencesPayload>, immediate = false) {
    const cleanPatch: Partial<CloudPreferencesPayload> = {};
    for (const [k, v] of Object.entries(patch || {})) {
      if (v === undefined || k === 'uid' || k === 'ownerUid' || k === 'updatedAt') continue;
      (cleanPatch as any)[k] = v;
    }
    if (Object.keys(cleanPatch).length === 0) return;

    const now = Date.now();
    this.prefsCache = {
      ...this.prefsCache,
      ...cleanPatch,
      updatedAt: now
    };
    this.pendingPrefsPatch = {
      ...this.pendingPrefsPatch,
      ...cleanPatch
    };
    this.prefsDirty = true;
    const uid = this.getUid();
    if (!db || !uid) return;

    if (immediate) {
      if (this.prefsTimer) {
        clearTimeout(this.prefsTimer);
        this.prefsTimer = null;
      }
      void this.pushPreferencesToCloud(uid);
      return;
    }

    if (this.prefsTimer) clearTimeout(this.prefsTimer);
    this.prefsTimer = setTimeout(() => {
      this.prefsTimer = null;
      const curUid = this.getUid();
      if (curUid === uid) void this.pushPreferencesToCloud(uid);
    }, 250);
  }

  private async pushPreferencesToCloud(uid: string): Promise<boolean> {
    if (this.syncSuspended || isVmSandboxMode() || !db || !uid) return false;
    const patchSnapshot: Partial<CloudPreferencesPayload> = { ...this.pendingPrefsPatch };
    const patchKeys = Object.keys(patchSnapshot) as Array<keyof CloudPreferencesPayload>;
    if (patchKeys.length === 0) {
      this.prefsDirty = false;
      return true;
    }
    const settingsPath = `users/${uid}/settings/preferences`;
    try {
      const payload = this.sanitizePrefsPatch(uid, patchSnapshot);
      await setDoc(doc(db, 'users', uid, 'settings', 'preferences'), payload, { merge: true });
      for (const k of patchKeys) {
        if ((this.pendingPrefsPatch as any)[k] === (patchSnapshot as any)[k]) {
          delete (this.pendingPrefsPatch as any)[k];
        }
      }
      this.prefsDirty = Object.keys(this.pendingPrefsPatch).length > 0;
      this.emitQueueChanged();
      return true;
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('permission')) {
        try {
          handleFirestoreError(err, OperationType.WRITE, settingsPath);
        } catch { /* logged for diagnostics */ }
      }
      return false;
    }
  }

  public updateDesktopState(patch: Partial<CloudDesktopStatePayload>, immediate = false) {
    const now = Date.now();
    this.desktopMutationSeq++;
    this.desktopCache = {
      ...this.desktopCache,
      ...patch,
      updatedAt: now
    };
    this.desktopDirty = true;
    this.emitQueueChanged();
    const uid = this.getUid();
    if (!db || !uid) return;

    if (immediate) {
      if (this.desktopTimer) {
        clearTimeout(this.desktopTimer);
        this.desktopTimer = null;
      }
      void this.pushDesktopStateToCloud(uid);
      return;
    }

    if (this.desktopTimer) clearTimeout(this.desktopTimer);
    this.desktopTimer = setTimeout(() => {
      this.desktopTimer = null;
      const curUid = this.getUid();
      if (curUid === uid) void this.pushDesktopStateToCloud(uid);
    }, 350);
  }

  public hasLoadedDesktop(): boolean {
    return this.hasLoadedDesktopFromCloud;
  }

  public hasLoadedApp(appId: string): boolean {
    const cleanId = appId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    return this.loadedApps.has(cleanId);
  }

  private stripUndefinedDeep<T>(value: T): T {
    if (value === null || typeof value === 'boolean' || typeof value === 'string') return value;
    if (typeof value === 'number') {
      return (Number.isFinite(value) ? value : 0) as unknown as T;
    }
    if (typeof value !== 'object') return null as unknown as T;
    if (Array.isArray(value)) {
      return value
        .filter((item) => item !== undefined)
        .map((item) => this.stripUndefinedDeep(item)) as unknown as T;
    }
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(value as Record<string, any>)) {
      if (v === undefined) continue;
      out[k] = this.stripUndefinedDeep(v);
    }
    return out as T;
  }

  private sanitizeStringList(list: unknown, maxLen: number, maxItemLen = 128): string[] {
    if (!Array.isArray(list)) return [];
    return Array.from(
      new Set(
        list
          .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
          .map((item) => item.trim().slice(0, maxItemLen))
      )
    ).slice(0, maxLen);
  }

  private sanitizeDesktopPayload(uid: string): Required<CloudDesktopStatePayload> {
    const d = this.desktopCache;
    const sanitizedCustomIcons: Record<string, CustomAppIconConfig> = {};
    if (d.customIcons && typeof d.customIcons === 'object') {
      let count = 0;
      for (const [appId, cfg] of Object.entries(d.customIcons)) {
        if (count >= 200) break;
        if (!appId || !cfg || typeof cfg !== 'object') continue;
        const entry: CustomAppIconConfig = {};
        if (typeof cfg.icon === 'string' && cfg.icon.trim()) entry.icon = cfg.icon.trim().slice(0, 64);
        if (typeof cfg.bg === 'string' && cfg.bg.trim()) entry.bg = cfg.bg.trim().slice(0, 180);
        if (entry.icon || entry.bg) {
          sanitizedCustomIcons[appId.slice(0, 64)] = entry;
          count++;
        }
      }
    }

    const sanitizedIconPositions: Record<string, { x: number; y: number }> = {};
    if (d.iconPositions && typeof d.iconPositions === 'object') {
      let count = 0;
      for (const [k, v] of Object.entries(d.iconPositions)) {
        if (count >= 200) break;
        if (!k || !v || typeof v !== 'object') continue;
        const x = Number((v as any).x);
        const y = Number((v as any).y);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          sanitizedIconPositions[k.slice(0, 200)] = { x: Math.round(x), y: Math.round(y) };
          count++;
        }
      }
    }

    const sanitizedCustomLabels: Record<string, string> = {};
    if (d.customLabels && typeof d.customLabels === 'object') {
      let count = 0;
      for (const [k, v] of Object.entries(d.customLabels)) {
        if (count >= 200) break;
        if (!k || typeof v !== 'string') continue;
        sanitizedCustomLabels[k.slice(0, 128)] = v.slice(0, 120);
        count++;
      }
    }

    const sanitizedWidgets = Array.isArray(d.widgets)
      ? this.stripUndefinedDeep(d.widgets.filter((w) => w && typeof w === 'object').slice(0, 60))
      : [];

    const dismissed: { system_status?: boolean; atlas_quick_chat?: boolean } = {};
    if (d.dismissedDefaultWidgets && typeof d.dismissedDefaultWidgets === 'object') {
      if (typeof d.dismissedDefaultWidgets.system_status === 'boolean') {
        dismissed.system_status = d.dismissedDefaultWidgets.system_status;
      }
      if (typeof d.dismissedDefaultWidgets.atlas_quick_chat === 'boolean') {
        dismissed.atlas_quick_chat = d.dismissedDefaultWidgets.atlas_quick_chat;
      }
    }

    const widgetTs = Number(d.widgetLayoutUpdatedAt || 0);

    return {
      ownerUid: uid,
      widgets: sanitizedWidgets,
      iconPositions: sanitizedIconPositions,
      sortMode: (['name', 'date', 'type', 'custom'].includes(String(d.sortMode)) ? d.sortMode : 'custom') as 'name' | 'date' | 'type' | 'custom',
      customLabels: sanitizedCustomLabels,
      customIcons: sanitizedCustomIcons,
      pinnedDesktopApps: this.sanitizeStringList(d.pinnedDesktopApps, 120, 64),
      hiddenDesktopShortcuts: this.sanitizeStringList(d.hiddenDesktopShortcuts, 120, 64),
      hiddenStartApps: this.sanitizeStringList(d.hiddenStartApps, 120, 64),
      widgetLayoutUpdatedAt: Number.isFinite(widgetTs) && widgetTs >= 0 ? widgetTs : 0,
      deletedWidgetIds: this.sanitizeStringList(d.deletedWidgetIds, 100, 128),
      dismissedDefaultWidgets: dismissed,
      updatedAt: Date.now()
    };
  }

  private sanitizeWidgetAppState(appId: string, raw: any): any {
    const clean = this.stripUndefinedDeep(raw ?? {});
    if (!clean || typeof clean !== 'object' || Array.isArray(clean)) return {};
    if (appId === 'widget_defaults') {
      const out: Record<string, any> = {};
      if (typeof clean.systemStatusSeeded === 'boolean') out.systemStatusSeeded = clean.systemStatusSeeded;
      if (typeof clean.systemStatusDismissed === 'boolean') out.systemStatusDismissed = clean.systemStatusDismissed;
      if (typeof clean.atlasQuickChatSeeded === 'boolean') out.atlasQuickChatSeeded = clean.atlasQuickChatSeeded;
      if (typeof clean.atlasQuickChatDismissed === 'boolean') out.atlasQuickChatDismissed = clean.atlasQuickChatDismissed;
      if (Array.isArray(clean.deletedIds)) out.deletedIds = this.sanitizeStringList(clean.deletedIds, 100, 128);
      if (clean.layoutUpdatedAt !== undefined) {
        const ts = Number(clean.layoutUpdatedAt);
        out.layoutUpdatedAt = Number.isFinite(ts) && ts >= 0 ? ts : 0;
      }
      return out;
    }
    if (appId === 'widget_store') {
      return {
        installed: this.sanitizeStringList(clean.installed, 60, 64)
      };
    }
    if (appId === 'widget_engine') {
      const out: Record<string, any> = {};
      const validThemes = ['dark', 'light', 'amoled', 'glass', 'nord'];
      if (typeof clean.defaultTheme === 'string' && validThemes.includes(clean.defaultTheme)) {
        out.defaultTheme = clean.defaultTheme;
      }
      if (typeof clean.defaultOpacity === 'number' && Number.isFinite(clean.defaultOpacity)) {
        out.defaultOpacity = Math.max(0.3, Math.min(1, clean.defaultOpacity));
      }
      if (typeof clean.autoRefreshSec === 'number' && Number.isFinite(clean.autoRefreshSec)) {
        out.autoRefreshSec = Math.max(0, Math.min(3600, Math.round(clean.autoRefreshSec)));
      }
      if (typeof clean.startupRestore === 'boolean') out.startupRestore = clean.startupRestore;
      if (typeof clean.performanceMode === 'boolean') out.performanceMode = clean.performanceMode;
      if (typeof clean.lockAll === 'boolean') out.lockAll = clean.lockAll;
      if (typeof clean.activeMonitorId === 'string' && clean.activeMonitorId.trim().length > 0) {
        out.activeMonitorId = clean.activeMonitorId.trim().slice(0, 64);
      }
      if (Array.isArray(clean.monitors)) {
        out.monitors = clean.monitors.slice(0, 12);
      }
      if (clean.monitorLayouts && typeof clean.monitorLayouts === 'object' && !Array.isArray(clean.monitorLayouts)) {
        const layouts: Record<string, any[]> = {};
        let mCount = 0;
        for (const [mId, list] of Object.entries(clean.monitorLayouts)) {
          if (mCount >= 12) break;
          if (!mId || !Array.isArray(list)) continue;
          layouts[mId.slice(0, 64)] = list.filter((w) => w && typeof w === 'object').slice(0, 60);
          mCount++;
        }
        out.monitorLayouts = layouts;
      }
      if (clean.permissions && typeof clean.permissions === 'object' && !Array.isArray(clean.permissions)) {
        const perms: Record<string, boolean> = {};
        let pCount = 0;
        for (const [pk, pv] of Object.entries(clean.permissions)) {
          if (pCount >= 10) break;
          perms[pk.slice(0, 64)] = Boolean(pv);
          pCount++;
        }
        out.permissions = perms;
      }
      return out;
    }
    if (appId === 'mail_meta') {
      const accounts: any[] = [];
      if (Array.isArray(clean.accounts)) {
        for (const a of clean.accounts.slice(0, 8)) {
          if (!a || typeof a !== 'object') continue;
          const email = typeof a.email === 'string' ? a.email.trim().toLowerCase().slice(0, 254) : '';
          if (!email || !email.includes('@')) continue;
          const provider = a.provider === 'outlook' || a.provider === 'yahoo' ? a.provider : 'gmail';
          const entry: Record<string, any> = {
            id: `${provider}:${email}`,
            provider,
            email,
            displayName: typeof a.displayName === 'string' ? a.displayName.trim().slice(0, 120) : email.split('@')[0]
          };
          if (typeof a.picture === 'string' && a.picture.startsWith('https://') && a.picture.length <= 1024) {
            entry.picture = a.picture;
          }
          if (typeof a.historyId === 'string' && a.historyId.trim() && a.historyId.length <= 64) {
            entry.historyId = a.historyId.trim();
          }
          if (typeof a.lastSyncedAt === 'number' && Number.isFinite(a.lastSyncedAt) && a.lastSyncedAt >= 0) {
            entry.lastSyncedAt = Math.round(a.lastSyncedAt);
          }
          if (typeof a.messagesTotal === 'number' && Number.isFinite(a.messagesTotal) && a.messagesTotal >= 0) {
            entry.messagesTotal = Math.round(a.messagesTotal);
          }
          if (typeof a.threadsTotal === 'number' && Number.isFinite(a.threadsTotal) && a.threadsTotal >= 0) {
            entry.threadsTotal = Math.round(a.threadsTotal);
          }
          accounts.push(entry);
        }
      }
      const signatureByAccount: Record<string, string> = {};
      if (clean.signatureByAccount && typeof clean.signatureByAccount === 'object' && !Array.isArray(clean.signatureByAccount)) {
        let sCount = 0;
        for (const [sk, sv] of Object.entries(clean.signatureByAccount)) {
          if (sCount >= 8) break;
          if (typeof sv === 'string' && sv.trim()) {
            signatureByAccount[sk.slice(0, 265)] = sv.slice(0, 1000);
            sCount++;
          }
        }
      }
      return {
        accounts,
        activeAccountId: typeof clean.activeAccountId === 'string' ? clean.activeAccountId.slice(0, 265) : '',
        seenMessageIds: this.sanitizeStringList(clean.seenMessageIds, 200, 128),
        pollingEnabled: typeof clean.pollingEnabled === 'boolean' ? clean.pollingEnabled : true,
        signatureByAccount
      };
    }
    return clean;
  }

  private isPermissionDeniedError(err: any): boolean {
    const code = String(err?.code || '').toLowerCase();
    const msg = String(err?.message || '').toLowerCase();
    return code.includes('permission-denied') || msg.includes('permission') || msg.includes('insufficient');
  }

  private async pushDesktopStateToCloud(uid: string): Promise<boolean> {
    if (this.syncSuspended || isVmSandboxMode() || !db || !uid) return false;
    if (this.desktopPushPromise) {
      return this.desktopPushPromise;
    }
    const desktopPath = `users/${uid}/desktop_state/main`;
    const ref = doc(db, 'users', uid, 'desktop_state', 'main');

    const runLoop = async (): Promise<boolean> => {
      let lastOk = true;
      while (!this.syncSuspended && !isVmSandboxMode() && db && this.getUid() === uid && this.desktopDirty) {
        const seqAtStart = this.desktopMutationSeq;
        const payload = this.sanitizeDesktopPayload(uid);
        this.desktopCache.updatedAt = payload.updatedAt;
        try {
          await setDoc(ref, payload);
          if (this.desktopMutationSeq === seqAtStart) {
            this.desktopDirty = false;
            this.emitQueueChanged();
          }
          lastOk = true;
        } catch (err: any) {
          lastOk = false;
          try {
            handleFirestoreError(err, OperationType.WRITE, desktopPath);
          } catch { /* logged for diagnostics */ }
          break;
        }
      }
      return lastOk;
    };

    const promise = runLoop().finally(() => {
      if (this.desktopPushPromise === promise) {
        this.desktopPushPromise = null;
      }
    });
    this.desktopPushPromise = promise;
    return promise;
  }

  public setAppState<T = any>(appId: string, data: T, immediate = false) {
    const cleanId = appId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const now = Date.now();
    this.appMutationSeq.set(cleanId, (this.appMutationSeq.get(cleanId) || 0) + 1);
    this.appStateCache.set(cleanId, { data, updatedAt: now });
    this.dirtyApps.add(cleanId);
    this.emitQueueChanged();
    const uid = this.getUid();
    if (!db || !uid) return;

    const existingTimer = this.appTimers.get(cleanId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.appTimers.delete(cleanId);
    }

    if (immediate) {
      void this.pushAppStateToCloud(uid, cleanId);
      return;
    }

    const timer = setTimeout(() => {
      this.appTimers.delete(cleanId);
      if (this.getUid() === uid) void this.pushAppStateToCloud(uid, cleanId);
    }, 450);
    this.appTimers.set(cleanId, timer);
  }

  private async pushAppStateToCloud(uid: string, appId: string): Promise<boolean> {
    if (this.syncSuspended || isVmSandboxMode() || !db || !uid) return false;
    const inflight = this.appPushPromises.get(appId);
    if (inflight) {
      return inflight;
    }
    const appPath = `users/${uid}/app_state/${appId}`;
    const ref = doc(db, 'users', uid, 'app_state', appId);

    const runLoop = async (): Promise<boolean> => {
      let lastOk = true;
      while (!this.syncSuspended && !isVmSandboxMode() && db && this.getUid() === uid && this.dirtyApps.has(appId)) {
        const entry = this.appStateCache.get(appId);
        if (!entry) break;
        const seqAtStart = this.appMutationSeq.get(appId) || 0;
        const now = Date.now();
        const payload = {
          appId,
          ownerUid: uid,
          data: this.sanitizeWidgetAppState(appId, entry.data),
          updatedAt: now
        };
        entry.updatedAt = now;
        try {
          await setDoc(ref, payload);
          if ((this.appMutationSeq.get(appId) || 0) === seqAtStart) {
            this.dirtyApps.delete(appId);
            this.emitQueueChanged();
          }
          lastOk = true;
        } catch (err: any) {
          lastOk = false;
          try {
            handleFirestoreError(err, OperationType.WRITE, appPath);
          } catch { /* logged for diagnostics */ }
          break;
        }
      }
      return lastOk;
    };

    const promise = runLoop().finally(() => {
      if (this.appPushPromises.get(appId) === promise) {
        this.appPushPromises.delete(appId);
      }
    });
    this.appPushPromises.set(appId, promise);
    return promise;
  }

  public async fetchAppState<T = any>(appId: string, fallback: T): Promise<T> {
    const cleanId = appId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const uid = this.getUid();
    if (!db || !uid) return this.getAppState<T>(cleanId, fallback);
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'app_state', cleanId));
      if (snap.exists()) {
        const d = snap.data();
        const local = this.appStateCache.get(cleanId);
        const remoteUpdatedAt = Number(d?.updatedAt || 0);
        if (!local || remoteUpdatedAt >= local.updatedAt) {
          this.appStateCache.set(cleanId, { data: d?.data ?? fallback, updatedAt: remoteUpdatedAt });
        }
      }
    } catch { /* ignore */ }
    return this.getAppState<T>(cleanId, fallback);
  }

  public setAtlasChatMessages(messages: any[], immediate = false) {
    const sanitized = (messages || [])
      .filter((m) => m && !m.isStreaming && typeof m.content === 'string')
      .slice(-120)
      .map((m) => ({
        id: String(m.id || `msg_${Date.now()}`).slice(0, 64),
        role: m.role === 'user' ? 'user' : 'assistant',
        content: String(m.content).slice(0, 20000),
        timestamp: Number(m.timestamp || Date.now()),
        streamingStats: typeof m.streamingStats === 'string' ? m.streamingStats.slice(0, 120) : undefined,
        actions: Array.isArray(m.actions) ? m.actions.slice(0, 20) : undefined
      }));
    this.atlasChatMessages = sanitized;
    this.atlasChatUpdatedAt = Date.now();
    this.atlasChatDirty = true;
    const uid = this.getUid();
    if (!db || !uid) return;

    if (this.atlasChatTimer) clearTimeout(this.atlasChatTimer);
    if (immediate) {
      this.atlasChatTimer = null;
      void this.pushAtlasChatToCloud(uid);
      return;
    }
    this.atlasChatTimer = setTimeout(() => {
      this.atlasChatTimer = null;
      if (this.getUid() === uid) void this.pushAtlasChatToCloud(uid);
    }, 600);
  }

  private async pushAtlasChatToCloud(uid: string): Promise<boolean> {
    if (this.syncSuspended || isVmSandboxMode() || !db || !uid) return false;
    try {
      await setDoc(doc(db, 'users', uid, 'app_atlas', 'chat'), {
        ownerUid: uid,
        messages: this.atlasChatMessages,
        updatedAt: Date.now()
      });
      this.atlasChatDirty = false;
      return true;
    } catch {
      return false;
    }
  }

  public async syncAllDown(): Promise<boolean> {
    if (this.syncSuspended || isVmSandboxMode()) return false;
    const uid = this.getUid();
    const firestore = db;
    if (!firestore || !uid || this.isSyncingDown) return false;
    this.isSyncingDown = true;
    this.activeUid = uid;
    try {
      // Stage 1: Critical startup docs needed immediately by Desktop, Files, Widgets, Market & Mail
      // Load widget_defaults / widget_engine / widget_store BEFORE market_installed so Market events see hydrated widget metadata
      const criticalAppIds = [
        'fs_meta',
        'app_cloud_pending',
        'widget_defaults',
        'widget_engine',
        'widget_store',
        'market_installed',
        'workspace_layouts',
        'mail_meta'
      ];
      const startDesktopSeq = this.desktopMutationSeq;
      const startAppSeqs = new Map<string, number>();
      criticalAppIds.forEach((id) => startAppSeqs.set(id, this.appMutationSeq.get(id) || 0));

      const secondaryAppIds = [
        'maps',
        'snake',
        'notes_draft',
        'docs_draft',
        'wireless_prefs',
        'weather_cache',
        'automate_logs',
        'chat_tombstones',
        'app_drafts',
        'voice_memos',
        'clipboard_history',
        'saved_macros',
        'storage_prefs',
        'file_tags',
        'market_ratings',
        'habit_journal',
        'app_uninstall_journal'
      ];

      const readWithLog = (path: string, ref: ReturnType<typeof doc>) =>
        getDoc(ref).catch((err) => {
          if (this.isPermissionDeniedError(err)) {
            try {
              handleFirestoreError(err, OperationType.GET, path);
            } catch { /* logged for diagnostics */ }
          }
          return null;
        });

      const [prefSnap, desktopSnap, ...criticalAppSnaps] = await Promise.all([
        readWithLog(`users/${uid}/settings/preferences`, doc(firestore, 'users', uid, 'settings', 'preferences')),
        readWithLog(`users/${uid}/desktop_state/main`, doc(firestore, 'users', uid, 'desktop_state', 'main')),
        ...criticalAppIds.map((id) => readWithLog(`users/${uid}/app_state/${id}`, doc(firestore, 'users', uid, 'app_state', id)))
      ]);

      if (this.getUid() !== uid) return false;

      if (prefSnap && prefSnap.exists()) {
        const remote = prefSnap.data() as CloudPreferencesPayload;
        const rTime = Number(remote.updatedAt || 0);
        const shouldApplyRemote = !this.hasLoadedPrefsFromCloud || rTime >= Number(this.prefsCache.updatedAt || 0) || this.prefsDirty;
        if (shouldApplyRemote) {
          const merged: CloudPreferencesPayload = { ...this.prefsCache };
          for (const [k, v] of Object.entries(remote)) {
            if (v === undefined) continue;
            if (k === 'uid' || k === 'ownerUid' || k === 'updatedAt') continue;
            if (!Object.prototype.hasOwnProperty.call(this.pendingPrefsPatch, k)) {
              (merged as any)[k] = v;
            }
          }
          merged.updatedAt = Math.max(Number(this.prefsCache.updatedAt || 0), rTime);
          this.prefsCache = merged;
          this.prefsDirty = Object.keys(this.pendingPrefsPatch).length > 0;
        }
        this.hasLoadedPrefsFromCloud = true;
        window.dispatchEvent(new CustomEvent(CLOUD_PREFS_EVENT, { detail: { prefs: this.prefsCache } }));
      } else {
        this.hasLoadedPrefsFromCloud = true;
        if (this.prefsDirty && Object.keys(this.pendingPrefsPatch).length > 0) {
          void this.pushPreferencesToCloud(uid);
        }
      }

      const updatedAppEvents: Array<{ appId: string; data: any }> = [];
      const ingestAppSnaps = (
        ids: string[],
        snaps: Array<any>,
        targetEvents: Array<{ appId: string; data: any }>,
        expectedSeqs?: Map<string, number>
      ) => {
        ids.forEach((appId, idx) => {
          const snap = snaps[idx];
          if (snap) {
            this.loadedApps.add(appId);
            if (snap.exists()) {
              const remote = snap.data();
              const rTime = Number(remote?.updatedAt || 0);
              const cur = this.appStateCache.get(appId);
              const curSeq = this.appMutationSeq.get(appId) || 0;
              const startSeq = expectedSeqs ? (expectedSeqs.get(appId) || 0) : curSeq;
              if (!this.dirtyApps.has(appId) && curSeq === startSeq && (!cur || rTime >= cur.updatedAt)) {
                const appData = remote?.data ?? {};
                this.appStateCache.set(appId, { data: appData, updatedAt: rTime });
                this.dirtyApps.delete(appId);
                targetEvents.push({ appId, data: appData });
              }
            }
          }
        });
      };

      ingestAppSnaps(criticalAppIds, criticalAppSnaps, updatedAppEvents, startAppSeqs);

      if (desktopSnap) {
        this.hasLoadedDesktopFromCloud = true;
        if (desktopSnap.exists()) {
          const remoteRaw = desktopSnap.data() as Record<string, any>;
          const cleanedRemote: CloudDesktopStatePayload = {};
          for (const [k, v] of Object.entries(remoteRaw)) {
            if (DESKTOP_ALLOWED_KEYS.has(k) && v !== undefined) {
              (cleanedRemote as any)[k] = v;
            }
          }
          const rTime = Number(cleanedRemote.updatedAt || 0);
          if (!this.desktopDirty && this.desktopMutationSeq === startDesktopSeq && rTime >= Number(this.desktopCache.updatedAt || 0)) {
            this.desktopCache = { ...this.desktopCache, ...cleanedRemote };
            this.desktopDirty = false;
          }
        }
        window.dispatchEvent(new CustomEvent(CLOUD_DESKTOP_EVENT, {
          detail: { desktop: this.desktopCache, exists: desktopSnap.exists() }
        }));
      }

      updatedAppEvents.forEach(({ appId, data }) => {
        window.dispatchEvent(new CustomEvent(CLOUD_APP_STATE_EVENT, { detail: { appId, data } }));
      });
      window.dispatchEvent(new CustomEvent(CLOUD_CRITICAL_SYNC_EVENT, { detail: { uid } }));

      // Stage 2: Defer secondary app_state & Atlas chat hydration until after critical boot settles
      const runSecondaryHydration = async () => {
        if (this.getUid() !== uid || this.syncSuspended || isVmSandboxMode()) return;
        try {
          const [atlasChatSnap, ...secondarySnaps] = await Promise.all([
            readWithLog(`users/${uid}/app_atlas/chat`, doc(firestore, 'users', uid, 'app_atlas', 'chat')),
            ...secondaryAppIds.map((id) => readWithLog(`users/${uid}/app_state/${id}`, doc(firestore, 'users', uid, 'app_state', id)))
          ]);
          if (this.getUid() !== uid) return;

          if (atlasChatSnap && atlasChatSnap.exists()) {
            const chatData = atlasChatSnap.data();
            const rTime = Number(chatData?.updatedAt || 0);
            if (!this.atlasChatDirty && Array.isArray(chatData?.messages) && rTime >= this.atlasChatUpdatedAt) {
              this.atlasChatMessages = chatData.messages;
              this.atlasChatUpdatedAt = rTime;
              this.atlasChatDirty = false;
              window.dispatchEvent(new CustomEvent(CLOUD_ATLAS_CHAT_EVENT, { detail: { messages: this.atlasChatMessages } }));
            }
          }

          const deferredEvents: Array<{ appId: string; data: any }> = [];
          ingestAppSnaps(secondaryAppIds, secondarySnaps, deferredEvents);
          deferredEvents.forEach(({ appId, data }) => {
            window.dispatchEvent(new CustomEvent(CLOUD_APP_STATE_EVENT, { detail: { appId, data } }));
          });
        } catch { /* ignore background secondary fetch errors */ }
      };

      const ric = (window as any).requestIdleCallback as ((cb: () => void, opts?: { timeout: number }) => void) | undefined;
      if (typeof ric === 'function') {
        ric(() => {
          void runSecondaryHydration();
        }, { timeout: 1200 });
      } else {
        setTimeout(() => {
          void runSecondaryHydration();
        }, 650);
      }

      return true;
    } catch {
      return false;
    } finally {
      this.isSyncingDown = false;
    }
  }

  public async syncAllUp(forceAll = false): Promise<boolean> {
    if (this.syncSuspended || isVmSandboxMode()) return false;
    const uid = this.getUid();
    if (!db || !uid) return false;
    const tasks: Array<Promise<boolean>> = [];
    if (this.prefsDirty || (forceAll && Number(this.prefsCache.updatedAt || 0) > 0)) {
      tasks.push(this.pushPreferencesToCloud(uid));
    }
    if (this.desktopDirty || (forceAll && Number(this.desktopCache.updatedAt || 0) > 0)) {
      tasks.push(this.pushDesktopStateToCloud(uid));
    }
    if (this.atlasChatDirty || (forceAll && this.atlasChatMessages.length > 0)) {
      tasks.push(this.pushAtlasChatToCloud(uid));
    }
    const appsToPush = forceAll ? Array.from(this.appStateCache.keys()) : Array.from(this.dirtyApps);
    appsToPush.forEach((appId) => {
      tasks.push(this.pushAppStateToCloud(uid, appId));
    });
    if (tasks.length === 0) return true;
    const results = await Promise.all(tasks);
    this.emitQueueChanged();
    return results.every(Boolean);
  }

  public getPendingSyncCount(): number {
    return (
      (this.prefsDirty ? 1 : 0) +
      (this.desktopDirty ? 1 : 0) +
      (this.atlasChatDirty ? 1 : 0) +
      this.dirtyApps.size
    );
  }

  private emitQueueChanged() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(SYNC_QUEUE_EVENT, { detail: { count: this.getPendingSyncCount() } }));
    }
  }
}

export const userCloudSync = new UserCloudSyncService();
(window as any).UserCloudSync = userCloudSync;
