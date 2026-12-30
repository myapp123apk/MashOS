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
import { escapeHTML } from './utils.ts';

export interface BackgroundTaskEntry {
  id: string;
  label: string;
  detail?: string;
  progress?: number; // 0..100
  startedAt: number;
}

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
  private activeBgTasks = new Map<string, BackgroundTaskEntry>();
  private bgPopoverOpen = false;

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
    this.setupBackgroundActivityUI();
    void this.setupTauriListeners();
  }

  private setupBackgroundActivityUI() {
    window.addEventListener('mashos_bg_task_changed', (ev: Event) => {
      const d = (ev as CustomEvent).detail as {
        id?: string;
        label?: string;
        detail?: string;
        progress?: number;
        active?: boolean;
      } | undefined;
      if (!d || typeof d.id !== 'string' || !d.id) return;
      if (d.active === false) {
        this.clearBackgroundTask(d.id);
      } else {
        this.setBackgroundTask(d.id, d.label || 'Working in background…', {
          detail: d.detail,
          progress: d.progress
        });
      }
    });

    document.getElementById('bg-activity-tab')?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.bgPopoverOpen = !this.bgPopoverOpen;
      this.renderBackgroundActivityUI();
    });

    document.addEventListener('click', (e) => {
      if (!this.bgPopoverOpen) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest?.('#bg-activity-wrap')) {
        this.bgPopoverOpen = false;
        this.renderBackgroundActivityUI();
      }
    });

    (window as any).MashBgActivity = {
      start: (id: string, label: string, detail?: string, progress?: number) =>
        this.setBackgroundTask(id, label, { detail, progress }),
      update: (id: string, label: string, detail?: string, progress?: number) =>
        this.setBackgroundTask(id, label, { detail, progress }),
      end: (id: string) => this.clearBackgroundTask(id),
      list: () => Array.from(this.activeBgTasks.values())
    };
  }

  public setBackgroundTask(id: string, label: string, opts?: { detail?: string; progress?: number }) {
    const existing = this.activeBgTasks.get(id);
    const clampedProgress = typeof opts?.progress === 'number' && Number.isFinite(opts.progress)
      ? Math.max(0, Math.min(100, opts.progress))
      : undefined;
    this.activeBgTasks.set(id, {
      id,
      label: String(label || 'Working…'),
      detail: opts?.detail ? String(opts.detail) : undefined,
      progress: clampedProgress,
      startedAt: existing?.startedAt || Date.now()
    });
    this.renderBackgroundActivityUI();
  }

  public clearBackgroundTask(id: string) {
    if (!this.activeBgTasks.delete(id)) return;
    if (this.activeBgTasks.size === 0) {
      this.bgPopoverOpen = false;
    }
    this.renderBackgroundActivityUI();
  }

  private renderBackgroundActivityUI() {
    const wrap = document.getElementById('bg-activity-wrap');
    if (!wrap) return;
    const tasks = Array.from(this.activeBgTasks.values());
    if (tasks.length === 0) {
      wrap.classList.add('hidden');
      document.getElementById('bg-activity-popover')?.classList.add('hidden');
      return;
    }

    wrap.classList.remove('hidden');
    const primary = tasks[0];
    const labelEl = document.getElementById('bg-activity-label');
    const countEl = document.getElementById('bg-activity-count');
    const progressTrack = document.getElementById('bg-activity-progress-track');
    const progressFill = document.getElementById('bg-activity-progress-fill');
    const popover = document.getElementById('bg-activity-popover');
    const popCount = document.getElementById('bg-activity-popover-count');
    const listEl = document.getElementById('bg-activity-list');

    if (labelEl) labelEl.textContent = primary.label;
    if (countEl) {
      if (tasks.length > 1) {
        countEl.textContent = `+${tasks.length - 1}`;
        countEl.classList.remove('hidden');
      } else {
        countEl.classList.add('hidden');
      }
    }
    if (progressTrack && progressFill) {
      if (typeof primary.progress === 'number') {
        progressTrack.classList.remove('hidden');
        progressFill.style.width = `${primary.progress.toFixed(0)}%`;
      } else {
        progressTrack.classList.add('hidden');
      }
    }

    if (popover) popover.classList.toggle('hidden', !this.bgPopoverOpen);
    if (popCount) popCount.textContent = `${tasks.length} active`;
    if (listEl) {
      listEl.innerHTML = tasks.map((t) => {
        const hasPct = typeof t.progress === 'number';
        return `
          <div class="p-2 rounded-xl bg-white/5 border border-white/10 space-y-1">
            <div class="flex items-center justify-between gap-2 text-[11px]">
              <span class="font-medium text-gray-100 truncate">${escapeHTML(t.label)}</span>
              ${hasPct ? `<span class="text-[10px] text-sky-300 tabular-nums shrink-0">${Math.round(t.progress!)}%</span>` : `<span class="w-2.5 h-2.5 rounded-full border border-sky-400/30 border-t-sky-400 animate-spin shrink-0"></span>`}
            </div>
            ${t.detail ? `<div class="text-[10px] text-gray-400 truncate">${escapeHTML(t.detail)}</div>` : ''}
            ${hasPct ? `<div class="h-1 bg-white/10 rounded-full overflow-hidden"><div class="h-full bg-sky-400 transition-all duration-150" style="width:${t.progress!.toFixed(0)}%"></div></div>` : ''}
          </div>
        `;
      }).join('');
    }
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
    const earlyPrompt = (window as any).__mashDeferredInstallPrompt as BeforeInstallPromptEvent | null | undefined;
    if (earlyPrompt && !this.deferredInstallPrompt) {
      this.deferredInstallPrompt = earlyPrompt;
      window.dispatchEvent(new CustomEvent('mashos_pwa_install_available'));
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e as BeforeInstallPromptEvent;
      (window as any).__mashDeferredInstallPrompt = e;
      window.dispatchEvent(new CustomEvent('mashos_pwa_install_available'));
    });

    window.addEventListener('appinstalled', () => {
      this.deferredInstallPrompt = null;
      (window as any).__mashDeferredInstallPrompt = null;
      (window as any).__mashPwaInstalled = true;
      window.dispatchEvent(new CustomEvent('mashos_pwa_installed'));
    });
  }

  public async ensureServiceWorkerRegistered(): Promise<ServiceWorkerRegistration | null> {
    if (!('serviceWorker' in navigator) || tauriBridge.isTauri()) return null;
    try {
      const existing = await navigator.serviceWorker.getRegistration('/');
      if (existing) {
        this.swRegistration = existing;
        return existing;
      }
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      this.swRegistration = reg;
      return reg;
    } catch {
      return null;
    }
  }

  private registerServiceWorker() {
    if (!('serviceWorker' in navigator) || tauriBridge.isTauri()) return;
    const doRegister = () => {
      void this.ensureServiceWorkerRegistered();
    };
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
      doRegister();
    } else {
      window.addEventListener('load', doRegister, { once: true });
    }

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
    this.setBackgroundTask('bg-cloud-sync', 'Syncing cloud…', { detail: 'Refreshing files, apps & settings' });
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
      this.clearBackgroundTask('bg-cloud-sync');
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
    const deferred = this.deferredInstallPrompt || ((window as any).__mashDeferredInstallPrompt as BeforeInstallPromptEvent | null | undefined) || null;
    if (deferred && !this.deferredInstallPrompt) {
      this.deferredInstallPrompt = deferred;
    }
    const isStandalone = window.matchMedia?.('(display-mode: standalone)').matches
      || (window.navigator as any).standalone === true
      || Boolean((window as any).__mashPwaInstalled)
      || tauriBridge.isTauri();
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream;
    const isOpera = /\bOPR\//i.test(ua);
    const isOperaGX = isOpera && /\bGX\b/i.test(ua);
    return {
      isTauri: tauriBridge.isTauri(),
      isStandalone,
      canPromptInstall: !!deferred,
      isIOS,
      isOpera,
      isOperaGX,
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

  public waitForInstallPrompt(timeoutMs = 2500): Promise<boolean> {
    if (this.deferredInstallPrompt || (window as any).__mashDeferredInstallPrompt) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      let done = false;
      const finish = (found: boolean) => {
        if (done) return;
        done = true;
        window.removeEventListener('mashos_pwa_install_available', onReady);
        clearTimeout(timer);
        resolve(found);
      };
      const onReady = () => finish(true);
      const timer = setTimeout(() => finish(Boolean(this.deferredInstallPrompt || (window as any).__mashDeferredInstallPrompt)), timeoutMs);
      window.addEventListener('mashos_pwa_install_available', onReady, { once: true });
    });
  }

  public async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    const promptEvent = this.deferredInstallPrompt || ((window as any).__mashDeferredInstallPrompt as BeforeInstallPromptEvent | null | undefined) || null;
    if (!promptEvent) return 'unavailable';
    this.deferredInstallPrompt = null;
    (window as any).__mashDeferredInstallPrompt = null;
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      return choice.outcome;
    } catch {
      return 'unavailable';
    }
  }
}

export const backgroundRuntime = new BackgroundRuntime();
