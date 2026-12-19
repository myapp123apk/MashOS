import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import { notifications } from './notifications.ts';
import { automateEngine } from './automateEngine.ts';
import { tauriBridge } from './tauriBridge.ts';
import { CLOUD_PREFS_EVENT, userCloudSync } from './userCloudSync.ts';
import { syncContactsFromCloudNow } from '../apps/contactsApp.ts';
import { syncCalendarCloudNow } from '../apps/calendarApp.ts';
import { syncStickyNotesCloudNow } from '../apps/stickyNotesApp.ts';
import { syncVaultFromCloudSilent } from '../apps/vaultApp.ts';
import { listUserCloudProjects } from './appCloudStore.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import { chatEngine } from './chatEngine.ts';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export interface WorkspaceSnapshotState {
  currentWorkspace: number;
  openWindows: Array<{
    id: string;
    workspaceId: number;
    top: string;
    left: string;
    width: string;
    height: string;
    isMaximized: boolean;
    minimized: boolean;
  }>;
  updatedAt?: number;
}

class BackgroundRuntime {
  private initialized = false;
  private deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
  private swRegistration: ServiceWorkerRegistration | null = null;
  private cloudSaveTimer: any = null;
  private syncInterval: any = null;
  private deferredTickTimer: any = null;
  private isBgSyncRunning = false;
  private lastBgRefreshAt = 0;
  private pendingOpenApp: string | null = null;
  private restoredForUid: string | null = null;
  private resetSuspended = false;
  private sessionWorkspaceCache = new Map<string, WorkspaceSnapshotState>();

  public suspendForReset() {
    this.resetSuspended = true;
    if (this.cloudSaveTimer) {
      clearTimeout(this.cloudSaveTimer);
      this.cloudSaveTimer = null;
    }
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    if (this.deferredTickTimer) {
      clearTimeout(this.deferredTickTimer);
      this.deferredTickTimer = null;
    }
    this.sessionWorkspaceCache.clear();
  }

  public init() {
    if (this.initialized) return;
    this.initialized = true;

    if (isVmSandboxMode()) {
      return;
    }

    try {
      const params = new URLSearchParams(window.location.search);
      const openApp = params.get('openApp');
      if (openApp) this.pendingOpenApp = openApp;
    } catch { /* ignore */ }

    this.registerServiceWorker();
    this.setupInstallPrompt();
    this.setupLifecycleListeners();
    void this.setupTauriListeners();
  }

  private async setupTauriListeners() {
    if (!tauriBridge.isTauri()) return;
    await tauriBridge.setBackgroundMode(this.isTauriBackgroundEnabled());
    const perm = await tauriBridge.getNotificationPermission();
    if (perm === 'prompt') {
      await tauriBridge.requestNotificationPermission();
    }
    await tauriBridge.onNavigateApp((appId) => {
      this.openAppOrQueue(appId);
    });
    await tauriBridge.onTrayAction((action) => {
      if (action === 'lock') {
        (window as any).MashCore?.lock?.();
      }
    });
  }

  private setupInstallPrompt() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e as BeforeInstallPromptEvent;
      window.dispatchEvent(new CustomEvent('mashos_pwa_install_available'));
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      window.dispatchEvent(new CustomEvent('mashos_pwa_installed'));
    });
  }

  private registerServiceWorker() {
    if (!('serviceWorker' in navigator) || tauriBridge.isTauri()) return;
    window.addEventListener('load', () => {
      void navigator.serviceWorker.register('/sw.js', { scope: '/' })
        .then((reg) => {
          this.swRegistration = reg;
        })
        .catch(() => { /* ignore registration errors in unsupported contexts */ });
    });

    navigator.serviceWorker.addEventListener('message', (event) => {
      const data = event.data;
      if (!data || typeof data !== 'object') return;
      if (data.type === 'MASHOS_NOTIFICATION_CLICK' && typeof data.appId === 'string') {
        this.openAppOrQueue(data.appId);
      } else if (data.type === 'MASHOS_BACKGROUND_SYNC_TICK') {
        void this.performBackgroundCloudSync();
      }
    });
  }

  private setupLifecycleListeners() {
    window.addEventListener('mashos_window_state_changed', (ev: Event) => {
      const detail = (ev as CustomEvent).detail as WorkspaceSnapshotState;
      this.saveWorkspaceLocally(detail);
      this.scheduleWorkspaceCloudSave(detail);
    });

    window.addEventListener('mashos_user_unlocked', () => {
      void this.onUserUnlocked();
    });

    window.addEventListener('mashos_user_changed', () => {
      this.restoredForUid = null;
    });

    window.addEventListener('mashos_before_logout', () => {
      this.sessionWorkspaceCache.clear();
      this.restoredForUid = null;
    });

    window.addEventListener(CLOUD_PREFS_EVENT, () => {
      if (this.isBackgroundSyncEnabled()) {
        if (!this.syncInterval) this.startBackgroundSyncTimer();
      } else if (this.syncInterval) {
        clearInterval(this.syncInterval);
        this.syncInterval = null;
      }
      if (tauriBridge.isTauri()) {
        void tauriBridge.setBackgroundMode(this.isTauriBackgroundEnabled());
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (this.resetSuspended || isVmSandboxMode()) return;
      if (document.hidden && this.isBackgroundSyncEnabled()) {
        const wm = (window as any).MashCore?.wm;
        if (wm && typeof wm.exportState === 'function') {
          const state = wm.exportState();
          this.saveWorkspaceLocally(state);
          void this.saveWorkspaceToCloud(state);
        }
        void this.performBackgroundCloudSync();
      }
    });

    window.addEventListener('online', () => {
      if (this.isBackgroundSyncEnabled()) {
        const fs = (window as any).MashCore?.files;
        const queued = (fs?.getPendingSyncCount?.() || 0);
        void (async () => {
          await userCloudSync.syncAllUp();
          if (typeof fs?.syncToCloud === 'function') await fs.syncToCloud(true);
          await this.performBackgroundCloudSync();
          if (queued > 0) {
            notifications.add('Back Online', `Synced ${queued} queued offline change${queued === 1 ? '' : 's'}.`, 'success', { appId: 'system', silent: true });
          }
        })();
      }
    });

    window.addEventListener('offline', () => {
      const fs = (window as any).MashCore?.files;
      fs?.refreshStorageAlertUI?.();
      notifications.add('Offline Mode', 'MashOS continues locally via offline cache and will sync once reconnected.', 'warning', { appId: 'system', silent: true });
    });

    // Periodic background cloud sync refresh every 1 minute (60s)
    this.startBackgroundSyncTimer();
  }

  private startBackgroundSyncTimer() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
    this.syncInterval = setInterval(() => {
      if (!this.isBackgroundSyncEnabled() || !navigator.onLine || !auth?.currentUser) return;
      if (
        document.body.classList.contains('is-dragging-window') ||
        document.body.classList.contains('is-resizing-window')
      ) {
        if (this.deferredTickTimer) clearTimeout(this.deferredTickTimer);
        this.deferredTickTimer = setTimeout(() => {
          if (this.isBackgroundSyncEnabled() && navigator.onLine && auth?.currentUser) {
            void this.performBackgroundCloudSync();
          }
        }, 2000);
        return;
      }
      void this.performBackgroundCloudSync();
    }, 60_000);
  }

  public getLastBackgroundRefreshAt(): number {
    return this.lastBgRefreshAt;
  }

  private getCurrentUidKey(): string {
    if (auth?.currentUser?.uid) return auth.currentUser.uid;
    const active = typeof window !== 'undefined' ? (window as any).currentUserAccount : null;
    if (active?.uid) return String(active.uid);
    return 'guest';
  }

  public isRestoreWorkspaceEnabled(): boolean {
    return userCloudSync.getPreferences().restoreWorkspace !== false;
  }

  public setRestoreWorkspaceEnabled(enabled: boolean) {
    userCloudSync.updatePreferences({ restoreWorkspace: !!enabled }, true);
  }

  public isBackgroundSyncEnabled(): boolean {
    return userCloudSync.getPreferences().backgroundSyncEnabled !== false;
  }

  public setBackgroundSyncEnabled(enabled: boolean) {
    userCloudSync.updatePreferences({ backgroundSyncEnabled: !!enabled }, true);
    if (enabled) {
      this.startBackgroundSyncTimer();
      if (navigator.onLine && auth?.currentUser) {
        void this.performBackgroundCloudSync();
      }
    } else if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  public isTauriBackgroundEnabled(): boolean {
    return userCloudSync.getPreferences().tauriBackgroundEnabled !== false;
  }

  public async setTauriBackgroundEnabled(enabled: boolean): Promise<boolean> {
    userCloudSync.updatePreferences({ tauriBackgroundEnabled: !!enabled }, true);
    const res = await tauriBridge.setBackgroundMode(!!enabled);
    return res ?? !!enabled;
  }

  private workspaceKey(): string {
    return `mashos_workspace_state_${this.getCurrentUidKey()}`;
  }

  private saveWorkspaceLocally(state: WorkspaceSnapshotState) {
    this.sessionWorkspaceCache.set(this.workspaceKey(), { ...state, updatedAt: Date.now() });
  }

  private scheduleWorkspaceCloudSave(state: WorkspaceSnapshotState) {
    if (this.resetSuspended || isVmSandboxMode() || !auth?.currentUser || !db || !this.isBackgroundSyncEnabled()) return;
    if (this.cloudSaveTimer) clearTimeout(this.cloudSaveTimer);
    this.cloudSaveTimer = setTimeout(() => {
      void this.saveWorkspaceToCloud(state);
    }, 1500);
  }

  private async saveWorkspaceToCloud(state: WorkspaceSnapshotState) {
    if (this.resetSuspended || isVmSandboxMode()) return;
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    try {
      await setDoc(doc(db, 'users', uid, 'workspace_state', 'current'), {
        ownerUid: uid,
        currentWorkspace: state.currentWorkspace || 1,
        openWindows: (state.openWindows || []).slice(0, 25),
        updatedAt: Date.now()
      });
    } catch {
      // Offline or transient cloud save failure
    }
  }

  private async onUserUnlocked() {
    if (isVmSandboxMode()) return;
    const uidKey = this.getCurrentUidKey();
    if (this.restoredForUid !== uidKey) {
      this.restoredForUid = uidKey;
      notifications.switchUser();
      await this.restoreWorkspaceSession();
    }

    if (this.pendingOpenApp) {
      const target = this.pendingOpenApp;
      this.pendingOpenApp = null;
      this.openAppOrQueue(target);
      try {
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, '', cleanUrl);
      } catch { /* ignore */ }
    }
  }

  private async restoreWorkspaceSession() {
    if (isVmSandboxMode() || !this.isRestoreWorkspaceEnabled()) return;
    const wm = (window as any).MashCore?.wm;
    if (!wm || typeof wm.restoreState !== 'function') return;

    let chosen = this.sessionWorkspaceCache.get(this.workspaceKey()) || null;
    const uid = auth?.currentUser?.uid;
    if (db && uid && navigator.onLine) {
      try {
        const snap = await getDoc(doc(db, 'users', uid, 'workspace_state', 'current'));
        if (snap.exists()) {
          const cloudData = snap.data() as WorkspaceSnapshotState;
          if (!chosen || (cloudData.updatedAt || 0) > (chosen.updatedAt || 0)) {
            chosen = cloudData;
          }
        }
      } catch { /* use session fallback */ }
    }

    if (chosen && Array.isArray(chosen.openWindows) && chosen.openWindows.length > 0 && wm.windows.length === 0) {
      wm.restoreState(chosen);
    }
  }

  public async performBackgroundCloudSync() {
    if (this.resetSuspended || isVmSandboxMode() || this.isBgSyncRunning || !this.isBackgroundSyncEnabled() || !auth?.currentUser || !navigator.onLine) {
      return;
    }
    this.isBgSyncRunning = true;
    try {
      const fs = (window as any).MashCore?.files;
      const chatCtrl = (window as any).MashChatCtrl;
      const contactsCtrl = (window as any).MashContactsCtrl;
      const calendarCtrl = (window as any).MashCalendarCtrl;
      const stickyNotesCtrl = (window as any).MashStickyCtrl || (window as any).MashStickyNotesCtrl;

      await userCloudSync.syncAllUp();
      const results = await Promise.allSettled([
        fs?.refreshCloudSyncSilent
          ? fs.refreshCloudSyncSilent()
          : (typeof fs?.syncToCloud === 'function' ? fs.syncToCloud(false) : Promise.resolve(false)),
        typeof fs?.runTrashAutoEmpty === 'function' ? fs.runTrashAutoEmpty() : Promise.resolve(0),
        chatCtrl?.refreshCloudSilent
          ? chatCtrl.refreshCloudSilent()
          : chatEngine.refreshCloudSilent(),
        contactsCtrl?.refreshCloudSilent ? contactsCtrl.refreshCloudSilent() : syncContactsFromCloudNow(),
        calendarCtrl?.syncCloud ? calendarCtrl.syncCloud() : syncCalendarCloudNow(),
        stickyNotesCtrl?.syncCloud ? stickyNotesCtrl.syncCloud() : syncStickyNotesCloudNow(),
        syncVaultFromCloudSilent(),
        notifications.syncFromCloud(),
        automateEngine.syncFromCloud(),
        userCloudSync.syncAllDown(),
        listUserCloudProjects('board'),
        listUserCloudProjects('imageeditor'),
        listUserCloudProjects('converter'),
        (window as any).AtlasVoice?.syncFromCloud?.() ?? Promise.resolve()
      ]);

      this.lastBgRefreshAt = Date.now();
      if (results.slice(10, 13).some((r) => r.status === 'fulfilled')) {
        window.dispatchEvent(new CustomEvent('mashos_cloud_projects_refreshed', { detail: { updatedAt: this.lastBgRefreshAt } }));
      }
      window.dispatchEvent(new CustomEvent('mashos_bg_cloud_refreshed', { detail: { updatedAt: this.lastBgRefreshAt } }));
    } catch {
      /* ignore silent background refresh errors */
    } finally {
      this.isBgSyncRunning = false;
    }
  }

  public openAppOrQueue(appId: string) {
    const isUnlocked = sessionStorage.getItem('mashos_session_unlocked') === 'true';
    const apps = (window as any).MashCore?.apps;
    if (isUnlocked && apps && typeof apps.open === 'function') {
      apps.open(appId);
    } else {
      this.pendingOpenApp = appId;
    }
  }

  public getInstallState() {
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches
      || (window.navigator as any).standalone === true
      || tauriBridge.isTauri();
    const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) && !(window as any).MSStream;
    return {
      isTauri: tauriBridge.isTauri(),
      isStandalone,
      canPromptInstall: !!this.deferredInstallPrompt,
      isIOS,
      swReady: !!this.swRegistration || ('serviceWorker' in navigator && !!navigator.serviceWorker.controller),
      online: navigator.onLine
    };
  }

  public isBackgroundWorkPermissionGranted(): boolean {
    if (isVmSandboxMode()) return false;
    if (typeof window !== 'undefined') {
      try {
        if (localStorage.getItem('mashos_bg_work_permission') === 'granted') return true;
      } catch { /* ignore */ }
    }
    return userCloudSync.getPreferences().backgroundWorkPermissionGranted === true;
  }

  public setBackgroundWorkPermissionGranted(granted: boolean) {
    if (isVmSandboxMode()) return;
    if (typeof window !== 'undefined') {
      try {
        if (granted) {
          localStorage.setItem('mashos_bg_work_permission', 'granted');
        } else {
          localStorage.removeItem('mashos_bg_work_permission');
        }
      } catch { /* ignore */ }
    }
    userCloudSync.updatePreferences({ backgroundWorkPermissionGranted: !!granted }, true);
  }

  public async getBackgroundPermissionDetails(): Promise<{
    granted: boolean;
    notificationPermission: string;
    storagePersisted: boolean;
    backgroundSyncState: string;
    swActive: boolean;
  }> {
    let storagePersisted = false;
    try {
      if (navigator.storage?.persisted) {
        storagePersisted = await navigator.storage.persisted();
      }
    } catch { /* ignore */ }

    let backgroundSyncState = 'unsupported';
    try {
      if (navigator.permissions?.query) {
        const status = await navigator.permissions.query({ name: 'background-sync' as PermissionName });
        backgroundSyncState = status.state;
      }
    } catch {
      backgroundSyncState = 'unavailable';
    }

    const notificationPermission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    const swActive = !!this.swRegistration || ('serviceWorker' in navigator && !!navigator.serviceWorker?.controller);
    const granted = this.isBackgroundWorkPermissionGranted() || storagePersisted || backgroundSyncState === 'granted';

    return {
      granted,
      notificationPermission,
      storagePersisted,
      backgroundSyncState,
      swActive
    };
  }

  public async requestBackgroundWorkPermission(): Promise<{
    granted: boolean;
    notificationPermission: string;
    storagePersisted: boolean;
  }> {
    let notificationPermission = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        notificationPermission = await Notification.requestPermission();
      }
    } catch { /* ignore */ }

    let storagePersisted = false;
    try {
      if (navigator.storage?.persist) {
        storagePersisted = await navigator.storage.persist();
      }
    } catch { /* ignore */ }

    this.setBackgroundSyncEnabled(true);
    this.setBackgroundWorkPermissionGranted(true);

    if ('serviceWorker' in navigator && !tauriBridge.isTauri()) {
      try {
        const reg = await navigator.serviceWorker.ready;
        this.swRegistration = reg;
        if ('sync' in reg) {
          await (reg as any).sync.register('mashos-background-sync').catch(() => {});
        }
      } catch { /* ignore */ }
    }

    return {
      granted: true,
      notificationPermission,
      storagePersisted
    };
  }

  public async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    if (!this.deferredInstallPrompt) return 'unavailable';
    try {
      await this.deferredInstallPrompt.prompt();
      const choice = await this.deferredInstallPrompt.userChoice;
      this.deferredInstallPrompt = null;
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }
}

export const backgroundRuntime = new BackgroundRuntime();
