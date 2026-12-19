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
  updatedAt?: number;
}

export const CLOUD_PREFS_EVENT = 'mashos_cloud_prefs_synced';
export const CLOUD_DESKTOP_EVENT = 'mashos_cloud_desktop_synced';
export const CLOUD_APP_STATE_EVENT = 'mashos_cloud_app_state_synced';
export const CLOUD_ATLAS_CHAT_EVENT = 'mashos_cloud_atlas_chat_synced';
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

const DESKTOP_DEFAULT: Required<Omit<CloudDesktopStatePayload, 'ownerUid'>> = {
  widgets: [],
  iconPositions: {},
  sortMode: 'custom',
  customLabels: {},
  customIcons: {},
  pinnedDesktopApps: [],
  hiddenDesktopShortcuts: [],
  hiddenStartApps: [],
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
    this.desktopDirty = false;
    this.dirtyApps.clear();
    this.atlasChatDirty = false;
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
      hiddenStartApps: [...(this.desktopCache.hiddenStartApps || [])]
    };
  }

  public getAppState<T = any>(appId: string, fallback: T): T {
    const entry = this.appStateCache.get(appId);
    if (!entry || entry.data === undefined || entry.data === null) return fallback;
    return entry.data as T;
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

  private async pushDesktopStateToCloud(uid: string): Promise<boolean> {
    if (this.syncSuspended || isVmSandboxMode() || !db || !uid) return false;
    try {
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
      const sanitizedPinned = Array.isArray(d.pinnedDesktopApps)
        ? Array.from(new Set(d.pinnedDesktopApps.filter((id) => typeof id === 'string' && id.trim().length > 0).map((id) => id.trim().slice(0, 64)))).slice(0, 120)
        : [];
      await setDoc(
        doc(db, 'users', uid, 'desktop_state', 'main'),
        {
          ownerUid: uid,
          widgets: Array.isArray(d.widgets) ? d.widgets.slice(0, 60) : [],
          iconPositions: d.iconPositions && typeof d.iconPositions === 'object' ? d.iconPositions : {},
          sortMode: (['name', 'date', 'type', 'custom'].includes(String(d.sortMode)) ? d.sortMode : 'name'),
          customLabels: d.customLabels && typeof d.customLabels === 'object' ? d.customLabels : {},
          customIcons: sanitizedCustomIcons,
          pinnedDesktopApps: sanitizedPinned,
          hiddenDesktopShortcuts: Array.isArray(d.hiddenDesktopShortcuts) ? d.hiddenDesktopShortcuts.slice(0, 120) : [],
          hiddenStartApps: Array.isArray(d.hiddenStartApps) ? d.hiddenStartApps.slice(0, 120) : [],
          updatedAt: Date.now()
        },
        { merge: true }
      );
      this.desktopDirty = false;
      this.emitQueueChanged();
      return true;
    } catch {
      return false;
    }
  }

  public setAppState<T = any>(appId: string, data: T, immediate = false) {
    const cleanId = appId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const now = Date.now();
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
    const entry = this.appStateCache.get(appId);
    if (!entry) return false;
    try {
      await setDoc(
        doc(db, 'users', uid, 'app_state', appId),
        {
          appId,
          ownerUid: uid,
          data: entry.data ?? {},
          updatedAt: Date.now()
        }
      );
      this.dirtyApps.delete(appId);
      this.emitQueueChanged();
      return true;
    } catch {
      return false;
    }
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
      const appIds = [
        'maps',
        'snake',
        'notes_draft',
        'docs_draft',
        'wireless_prefs',
        'weather_cache',
        'automate_logs',
        'chat_tombstones',
        'fs_meta',
        'app_cloud_pending',
        'app_drafts',
        'market_installed',
        'voice_memos',
        'workspace_layouts',
        'clipboard_history',
        'saved_macros',
        'widget_defaults',
        'storage_prefs',
        'file_tags',
        'market_ratings',
        'habit_journal',
        'widget_engine',
        'widget_store',
        'app_uninstall_journal'
      ];

      const [prefSnap, desktopSnap, atlasChatSnap, ...appSnaps] = await Promise.all([
        getDoc(doc(firestore, 'users', uid, 'settings', 'preferences')).catch(() => null),
        getDoc(doc(firestore, 'users', uid, 'desktop_state', 'main')).catch(() => null),
        getDoc(doc(firestore, 'users', uid, 'app_atlas', 'chat')).catch(() => null),
        ...appIds.map((id) => getDoc(doc(firestore, 'users', uid, 'app_state', id)).catch(() => null))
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

      if (desktopSnap && desktopSnap.exists()) {
        const remoteDesktop = desktopSnap.data() as CloudDesktopStatePayload;
        const rTime = Number(remoteDesktop.updatedAt || 0);
        if (!this.desktopDirty && rTime >= Number(this.desktopCache.updatedAt || 0)) {
          this.desktopCache = { ...this.desktopCache, ...remoteDesktop };
          this.desktopDirty = false;
        }
        window.dispatchEvent(new CustomEvent(CLOUD_DESKTOP_EVENT, { detail: { desktop: this.desktopCache } }));
      }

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

      appIds.forEach((appId, idx) => {
        const snap = appSnaps[idx];
        if (snap && snap.exists()) {
          const remote = snap.data();
          const rTime = Number(remote?.updatedAt || 0);
          const cur = this.appStateCache.get(appId);
          if (!this.dirtyApps.has(appId) && (!cur || rTime >= cur.updatedAt)) {
            this.appStateCache.set(appId, { data: remote?.data ?? {}, updatedAt: rTime });
            this.dirtyApps.delete(appId);
            window.dispatchEvent(new CustomEvent(CLOUD_APP_STATE_EVENT, { detail: { appId, data: remote?.data ?? {} } }));
          }
        }
      });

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
