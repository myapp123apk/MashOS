import { signOut } from 'firebase/auth';
import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { filesystem } from './filesystem.ts';
import { windowManager } from './windowManager.ts';
import { authManager, isScreenLockedOrLogin } from './auth.ts';
import { settings } from './settings.ts';
import { notifications } from './notifications.ts';
import { getFileAssociation } from './fileAssociations.ts';
import { auth, db } from './firebase.ts';
import { userCloudSync } from './userCloudSync.ts';
import { backgroundRuntime } from './backgroundRuntime.ts';
import { bootMenuManager } from './bootMenu.ts';
import { createLazyApp } from './lazyApp.ts';

// Core lightweight OS applications
import { filesApp } from '../apps/filesApp.ts';
import { notesApp } from '../apps/notesApp.ts';
import { browserApp } from '../apps/browserApp.ts';
import { contactsApp } from '../apps/contactsApp.ts';
import { calendarApp } from '../apps/calendarApp.ts';
import { clockApp, calculatorApp } from '../apps/clockApp.ts';
import { terminalApp } from '../apps/terminalApp.ts';
import { taskManagerApp } from '../apps/taskManagerApp.ts';
import { settingsApp } from '../apps/settingsApp.ts';
import { stickyNotesApp } from '../apps/stickyNotesApp.ts';
import { focusTimerApp } from '../apps/focusTimerApp.ts';
import { marketApp } from '../apps/marketApp.ts';
import { marketService } from './marketService.ts';
import { launcherTheme } from './launcherThemeManager.ts';

function getVirtualOsDisplayName(): string {
  const current = launcherTheme?.currentMode || 'default';
  if (current === 'macos') return 'Parallels Desktop';
  if (current === 'win11') return 'Virtual Box';
  return 'VirtualOS';
}

// Heavy apps loaded lazily on open so startup bundle stays fast
const atlasApp = createLazyApp(
  { id: 'atlas', name: 'ATLAS AI', icon: 'sparkles', width: '1040px', height: '660px' },
  () => import('../apps/atlasApp.ts').then((m) => m.atlasApp)
);
const mailApp = createLazyApp(
  { id: 'mail', name: 'Mail', icon: 'mail', width: '1120px', height: '700px' },
  () => import('../apps/mailApp.ts').then((m) => m.mailApp)
);
const diagnosticsApp = createLazyApp(
  { id: 'diagnostics', name: 'System Diagnostics', icon: 'activity', width: '640px', height: '500px' },
  () => import('../apps/diagnosticsApp.ts').then((m) => m.diagnosticsApp)
);
const mediaPlayerApp = createLazyApp(
  { id: 'mediaplayer', name: 'Media Player', icon: 'music', width: '620px', height: '460px' },
  () => import('../apps/mediaPlayerApp.ts').then((m) => m.mediaPlayerApp)
);
const archiveApp = createLazyApp(
  { id: 'archivemanager', name: 'Archive Manager', icon: 'archive', width: '720px', height: '480px' },
  () => import('../apps/archiveApp.ts').then((m) => m.archiveApp)
);
const paintApp = createLazyApp(
  { id: 'paint', name: 'Paint Studio', icon: 'palette', width: '760px', height: '540px' },
  () => import('../apps/paintApp.ts').then((m) => m.paintApp)
);
const mapsApp = createLazyApp(
  { id: 'maps', name: 'Maps', icon: 'map', width: '940px', height: '620px' },
  () => import('../apps/mapsApp.ts').then((m) => m.mapsApp)
);
const automateApp = createLazyApp(
  { id: 'automate', name: 'Automate', icon: 'workflow', width: '900px', height: '620px' },
  () => import('../apps/automateApp.ts').then((m) => m.automateApp)
);
const wirelessApp = createLazyApp(
  { id: 'wireless', name: 'Wireless', icon: 'wifi', width: '920px', height: '620px' },
  () => import('../apps/wirelessApp.ts').then((m) => m.wirelessApp)
);
const developApp = createLazyApp(
  { id: 'develop', name: 'Develop', icon: 'lightbulb', width: '900px', height: '620px' },
  () => import('../apps/developApp.ts').then((m) => m.developApp)
);
const journalApp = createLazyApp(
  { id: 'journal', name: 'Journal', icon: 'book-open', width: '820px', height: '580px' },
  () => import('../apps/journalApp.ts').then((m) => m.journalApp)
);
const vaultApp = createLazyApp(
  { id: 'vault', name: 'Vault', icon: 'shield-check', width: '680px', height: '560px' },
  () => import('../apps/vaultApp.ts').then((m) => m.vaultApp)
);
const cameraApp = createLazyApp(
  { id: 'camera', name: 'Camera', icon: 'camera', width: '820px', height: '620px' },
  () => import('../apps/cameraApp.ts').then((m) => m.cameraApp)
);
const mashScriptApp = createLazyApp(
  { id: 'mashscript', name: 'MashScript Runner', icon: 'terminal-square', width: '620px', height: '460px' },
  () => import('../apps/mashScriptApp.ts').then((m) => m.mashScriptApp)
);
const mashScriptLearnApp = createLazyApp(
  { id: 'mashscriptlearn', name: 'MashScript Learn', icon: 'book-open', width: '920px', height: '620px' },
  () => import('../apps/mashScriptLearnApp.ts').then((m) => m.mashScriptLearnApp)
);
const imageViewerApp = createLazyApp(
  { id: 'imageviewer', name: 'Image Viewer', icon: 'image', width: '640px', height: '480px' },
  () => import('../apps/viewersApp.ts').then((m) => m.imageViewerApp)
);
const audioPlayerApp = createLazyApp(
  { id: 'audioplayer', name: 'Audio Player', icon: 'music', width: '420px', height: '240px' },
  () => import('../apps/viewersApp.ts').then((m) => m.audioPlayerApp)
);
const videoPlayerApp = createLazyApp(
  { id: 'videoplayer', name: 'Video Player', icon: 'video', width: '680px', height: '440px' },
  () => import('../apps/viewersApp.ts').then((m) => m.videoPlayerApp)
);
const pdfViewerApp = createLazyApp(
  { id: 'pdfviewer', name: 'PDF Viewer', icon: 'file-text', width: '720px', height: '520px' },
  () => import('../apps/viewersApp.ts').then((m) => m.pdfViewerApp)
);
const textViewerApp = createLazyApp(
  { id: 'textviewer', name: 'Code & Document Viewer', icon: 'file-code', width: '680px', height: '460px' },
  () => import('../apps/viewersApp.ts').then((m) => m.textViewerApp)
);
const unknownViewerApp = createLazyApp(
  { id: 'unknownviewer', name: 'File Inspector', icon: 'file-question', width: '520px', height: '400px' },
  () => import('../apps/viewersApp.ts').then((m) => m.unknownViewerApp)
);
import { spotlightSearch } from '../apps/spotlightApp.ts';
import { desktopManager } from './desktopManager.ts';
import { soundSystem } from './soundSystem.ts';
import type { AppDefinition } from './types.ts';
import { escapeHTML, isSafeHttpUrl, refreshIcons, safeRemoveItem } from './utils.ts';
import { osAlert, osConfirm } from './osDialog.ts';
import { toast } from './toast.ts';

export class MashCoreEngine {
  public version = "1.8.0";
  public apps = {
    registry: {} as Record<string, AppDefinition>,
    register(app: AppDefinition) {
      this.registry[app.id] = app;
    },
    unregister(id: string) {
      delete this.registry[id];
    },
    open(id: string, options?: { reload?: boolean }) {
      const app = this.registry[id];
      if (app) {
        windowManager.createWindow(app, options);
        return;
      }
      if (marketService.isMarketApp(id)) {
        const entry = marketService.getEntry(id);
        notifications.add(
          'Install from Market',
          `Install ${entry?.name || id} from Market to open it.`,
          'info',
          { appId: 'market' }
        );
        marketService.openInMarket(id);
      }
    }
  };

  public openWebsiteTab(url: string, title: string, icon: string) {
    if (!isSafeHttpUrl(url)) {
      notifications.add('Blocked Navigation', 'Only http/https web addresses can be opened.', 'warning');
      return;
    }
    const browser = this.apps.registry['browser'];
    if (browser) {
      windowManager.createWindow(browser);
      windowManager.focus('browser');
      const win = windowManager.windows.find(w => w.id === 'browser');
      if (win && win.el.classList.contains('hidden')) {
        win.el.classList.remove('hidden');
      }
      setTimeout(() => {
        (window as any).MashBrowserCtrl?.openTab(url, title, icon);
      }, 50);
    }
  }

  public wm = windowManager;
  public files = filesystem;
  public auth = authManager;
  public themes = {
    apply(name: string) {
      settings.applyTheme(name);
    }
  };
  public notifications = notifications;
  public toast = toast;
  public settings = settings;
  public bootMenu = bootMenuManager;

  public hardware = {
    async connectBluetooth() {
      const btStatus = document.getElementById('bt-status-text');
      const macBtStatus = document.getElementById('macos-cc-bt-status');
      const macBtIcon = document.getElementById('macos-cc-bt-icon');

      const setBtLabel = (text: string, connected?: boolean) => {
        if (btStatus) btStatus.innerText = text;
        if (macBtStatus) macBtStatus.innerText = text;
        if (macBtIcon && typeof connected === 'boolean') {
          macBtIcon.classList.toggle('bg-blue-600', connected);
          macBtIcon.classList.toggle('bg-emerald-500', false);
          macBtIcon.classList.toggle('bg-white/15', !connected);
        }
      };

      if (!('bluetooth' in navigator)) {
        setBtLabel('Unsupported', false);
        await osAlert({ title: 'Bluetooth', message: 'Web Bluetooth API is not supported in this browser.' });
        return;
      }
      try {
        setBtLabel('Pairing...');
        const device = await (navigator as any).bluetooth.requestDevice({ acceptAllDevices: true });
        if (!device) {
          setBtLabel('Click to Pair', false);
          return;
        }
        const deviceName = device.name || 'External Device';
        setBtLabel('Connecting...');
        if (device.gatt && typeof device.gatt.connect === 'function') {
          await device.gatt.connect();
          device.addEventListener?.('gattserverdisconnected', () => {
            setBtLabel('Disconnected', false);
            notifications.add('Bluetooth Disconnected', `${deviceName} disconnected.`, 'info');
          }, { once: true });
        }
        setBtLabel(deviceName, true);
        notifications.add('Bluetooth Connected', `Connected to ${deviceName}`, 'success');
      } catch (err: any) {
        if (err?.name === 'NotFoundError') {
          setBtLabel('Click to Pair', false);
        } else {
          console.warn(err);
          setBtLabel('Pairing Failed', false);
          notifications.add('Bluetooth Error', err?.message || 'Failed to connect GATT server.', 'error');
        }
      }
    }
  };

  public recovery = {
    open() {
      document.getElementById('recovery-mode')?.classList.remove('hidden');
    },
    reloadOS() {
      bootMenuManager.startRestartSequence();
    },
    restart() {
      bootMenuManager.startRestartSequence();
    },
    resetUI() {
      windowManager.windows.forEach(w => windowManager.close(w.id));
      document.getElementById('recovery-mode')?.classList.add('hidden');
    },
    clearCache() {
      settings.resetThemeBuilder();
      location.reload();
    },
    async factoryReset() {
      const ok = await osConfirm({
        title: 'Factory Reset Account',
        message: 'Permanently delete ALL files, settings, widgets, notes, chats, contacts, calendar events, automations, and workspace data from your account?',
        confirmText: 'Delete All Data & Reset',
        danger: true
      });
      if (!ok) return;

      const uid = auth?.currentUser?.uid || null;
      const curAccount = authManager.getCurrentUser();

      // 1. Suspend all cloud syncs/timers immediately so closing UI or resetting doesn't re-write deleted data
      userCloudSync.suspendAndClearAll();
      backgroundRuntime.suspendForReset();

      // 2. Purge Firebase Storage VFS blobs + Firestore collections & subcollections owned by this user
      if (uid) {
        try {
          await filesystem.suspendAndPurgeCloudStorageForReset(uid);
        } catch { /* ignore */ }

        if (db) {
          const deleteQueryDocs = async (q: ReturnType<typeof query>, filterFn?: (data: any) => boolean) => {
            try {
              const snap = await getDocs(q);
              await Promise.all(
                snap.docs
                  .filter((d) => !filterFn || filterFn(d.data()))
                  .map((d) => deleteDoc(d.ref).catch(() => {}))
              );
            } catch { /* ignore rule/missing */ }
          };

          await Promise.all([
            deleteQueryDocs(query(collection(db, 'users', uid, 'files'), where('ownerId', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'contacts'), where('ownerId', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'chats'), where('ownerId', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'settings'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'desktop_state'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'workspace_state'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_state'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_calendar'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_stickynotes'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_atlas'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_automate'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'notifications'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_playgroundc'), where('ownerKey', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_imageeditor'), where('ownerKey', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_converter'), where('ownerKey', '==', uid))),
            deleteQueryDocs(query(collection(db, 'users', uid, 'app_board'), where('ownerKey', '==', uid))),
            deleteQueryDocs(query(collection(db, 'mashos_cloud'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'wireless_peers'), where('ownerUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'wireless_signals'), where('fromUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'wireless_signals'), where('toUid', '==', uid))),
            deleteQueryDocs(query(collection(db, 'develop_submissions'), where('authorUid', '==', uid)), (d) => d?.status === 'pending')
          ]);

          // Also wipe profile customizations on /users/{uid}/profile/info and /public_profiles/{moId} & /cloud_accounts
          try {
            const profSnap = await getDocs(query(collection(db, 'users', uid, 'profile'), where('uid', '==', uid)));
            await Promise.all(
              profSnap.docs.map((d) => {
                if (d.id === 'info') {
                  return setDoc(
                    d.ref,
                    {
                      bio: '',
                      emoji: '🧬',
                      photoURL: null,
                      theme: 'dark',
                      wallpaper: '',
                      iconSize: 'medium',
                      updatedAt: Date.now()
                    },
                    { merge: true }
                  ).catch(() => {});
                }
                return deleteDoc(d.ref).catch(() => {});
              })
            );
          } catch { /* ignore */ }

          try {
            const moId = curAccount?.userId;
            if (moId && /^MO\d{4}$/.test(moId)) {
              await setDoc(
                doc(db, 'public_profiles', moId),
                { emoji: '🧬', photoURL: null, bio: '', lastSeen: Date.now() },
                { merge: true }
              ).catch(() => {});
            }
          } catch { /* ignore */ }

          try {
            const accSnap = await getDocs(query(collection(db, 'cloud_accounts'), where('ownerUid', '==', uid)));
            await Promise.all(
              accSnap.docs.map((d) =>
                setDoc(d.ref, { emoji: '🧬', photoURL: null, bio: '', updatedAt: Date.now() }, { merge: true }).catch(() => {})
              )
            );
          } catch { /* ignore */ }
        }
      }

      // 3. Clear CacheStorage + localStorage + sessionStorage completely
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
        }
      } catch { /* ignore */ }

      try {
        Object.keys(localStorage)
          .filter((k) => !k.startsWith('firebase:'))
          .forEach((k) => safeRemoveItem(k));
        sessionStorage.clear();
      } catch { /* ignore */ }

      settings.resetThemeBuilder(false);

      // 4. Sign out cleanly and reboot to login screen
      try {
        if (auth?.currentUser) {
          await signOut(auth);
        }
      } catch { /* ignore */ }

      window.location.reload();
    },
    _shutdownInterval: null as any,
    shutdown() {
      const shutdownEl = document.getElementById('shutdown-screen');
      const startMenu = document.getElementById('start-menu');
      if (startMenu) startMenu.classList.add('hidden');
      if (shutdownEl) shutdownEl.classList.remove('hidden');

      if (this._shutdownInterval) {
        clearInterval(this._shutdownInterval);
        this._shutdownInterval = null;
      }

      let remaining = 5;
      const countdownEl = document.getElementById('shutdown-countdown');
      if (countdownEl) countdownEl.innerText = `Closing tab in ${remaining}s...`;
      this._shutdownInterval = setInterval(() => {
        remaining--;
        if (countdownEl) {
          countdownEl.innerText = `Closing tab in ${remaining}s...`;
        }
        if (remaining <= 0) {
          clearInterval(this._shutdownInterval);
          this._shutdownInterval = null;
          try {
            window.close();
          } catch { /* ignore */ }
          setTimeout(() => {
            document.body.innerHTML = `
              <div class="h-screen w-screen bg-black text-white flex flex-col items-center justify-center font-mono select-none">
                <div class="text-4xl mb-4">🧬</div>
                <h1 class="text-lg font-bold tracking-widest uppercase">MashOS has been shut down.</h1>
                <p class="text-xs text-gray-500 mt-2">You may now safely close this browser tab.</p>
                <button onclick="location.reload()" class="mt-6 px-4 py-2 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-semibold transition cursor-pointer">
                  Restart MashOS
                </button>
              </div>
            `;
          }, 300);
        }
      }, 1000);
    }
  };

  constructor() {
    this.registerAllApps();
  }

  private registerAllApps() {
    // Core pre-installed OS apps
    this.apps.register(browserApp);
    this.apps.register(notesApp);
    this.apps.register(filesApp);
    this.apps.register(settingsApp);
    this.apps.register(marketApp);
    this.apps.register(mailApp);

    // System Utilities
    this.apps.register(contactsApp);
    this.apps.register(calendarApp);
    this.apps.register(clockApp);
    this.apps.register(calculatorApp);
    this.apps.register(terminalApp);
    this.apps.register(taskManagerApp);
    this.apps.register(mediaPlayerApp);
    this.apps.register(diagnosticsApp);
    this.apps.register(archiveApp);
    this.apps.register(stickyNotesApp);
    this.apps.register(focusTimerApp);
    this.apps.register(paintApp);
    this.apps.register(mapsApp);
    this.apps.register(automateApp);
    this.apps.register(wirelessApp);
    this.apps.register(developApp);
    this.apps.register(vaultApp);
    this.apps.register(journalApp);
    this.apps.register(cameraApp);
    this.apps.register(mashScriptApp);
    this.apps.register(mashScriptLearnApp);
    this.apps.register(atlasApp);
    (window as any).MashScriptRuntime = {
      launch: async (source: string, meta?: { filePath?: string; fileName?: string }) => {
        const mod = await import('../apps/mashScriptApp.ts');
        return mod.launchMashScriptWindow(source, meta);
      }
    };
    if (typeof window !== 'undefined' && !(window as any).MashSpatial3D) {
      (window as any).MashSpatial3D = {
        toggleARView: async () => {
          const mod = await import('./spatial3DView.ts');
          mod.spatial3DViewManager.toggleARView();
        }
      };
    }

    // Viewers
    this.apps.register(imageViewerApp);
    this.apps.register(audioPlayerApp);
    this.apps.register(videoPlayerApp);
    this.apps.register(pdfViewerApp);
    this.apps.register(textViewerApp);
    this.apps.register(unknownViewerApp);
  }
}

export const mashCore = new MashCoreEngine();

// UI Controller for Taskbar, Dock, Desktop, Start Menu, Quick Settings, Palette
export const mashUI = {
  startMenuCategory: 'all',
  _shortcutsBound: false,
  _storageEventsBound: false,
  _clockInterval: null as any,

  init() {
    this.renderStartMenu();
    this.renderDock();
    this.renderDesktopShortcuts();
    this.renderStartStorageMeter();
    if (!this._shortcutsBound) {
      this._shortcutsBound = true;
      this.bindGlobalShortcuts();
    }
    if (!this._storageEventsBound) {
      this._storageEventsBound = true;
      window.addEventListener('mashos_storage_changed', () => this.renderStartStorageMeter());
      window.addEventListener('mashos_cloud_synced', () => this.renderStartStorageMeter());
      window.addEventListener('mashos_bg_cloud_refreshed', () => this.renderStartStorageMeter());
      window.addEventListener('mashos_user_changed', () => this.renderStartStorageMeter());
    }
    this.startClockTimer();
    windowManager.updateWorkspaceIndicators();
    desktopManager.init();
    spotlightSearch.init();
    launcherTheme.init();
    this.syncQuickSettingsAudio();
  },

  renderStartStorageMeter() {
    const container = document.getElementById('start-storage-meter');
    if (!container) return;

    const b = filesystem.getStorageBreakdown();
    const borderTone = b.isFull
      ? 'border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/15'
      : b.isWarning
        ? 'border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/15'
        : 'border-white/10 bg-white/5 hover:bg-white/10';
    const labelTone = b.isFull
      ? 'text-rose-300'
      : b.isWarning
        ? 'text-amber-300'
        : 'text-gray-300';
    const statusText = b.isFull
      ? 'Limit reached'
      : b.isWarning
        ? 'Near 4.5 GB threshold'
        : `${b.remainingFormatted} free`;

    const nonZeroCats = b.categories.filter(c => c.bytes > 0);
    const totalPct = b.percentUsed;
    const minDisplayPct = b.totalSizeBytes > 0 && totalPct < 1.5 ? 1.5 : totalPct;

    const segmentsHtml = nonZeroCats.length > 0
      ? nonZeroCats.map(c => {
          const rawShare = b.totalSizeBytes > 0 ? (c.bytes / b.totalSizeBytes) * minDisplayPct : 0;
          return `<div class="h-full ${c.colorClass} transition-all" style="width:${rawShare.toFixed(2)}%" title="${escapeHTML(c.label)}: ${escapeHTML(c.sizeFormatted)} (${c.count})"></div>`;
        }).join('')
      : '';

    const legendItems = [
      ...(b.apps.bytes > 0 ? [{ label: 'Apps', size: b.apps.sizeFormatted, dot: b.apps.dotClass }] : []),
      { label: 'Docs', size: b.documents.sizeFormatted, dot: b.documents.dotClass },
      { label: 'Media', size: b.media.sizeFormatted, dot: b.media.dotClass },
      ...(b.trash.bytes > 0 ? [{ label: 'Trash', size: b.trash.sizeFormatted, dot: b.trash.dotClass }] : []),
      { label: 'Free', size: b.remainingFormatted, dot: 'bg-white/25' }
    ];

    container.innerHTML = `
      <button type="button"
        onclick="window.MashCore.apps.open('settings'); setTimeout(() => window.MashSettingsAppCtrl?.switchTab('cloud'), 60); document.getElementById('start-menu')?.classList.add('hidden');"
        class="w-full text-left p-2.5 rounded-xl border ${borderTone} transition cursor-pointer"
        title="Open Storage Settings">
        <div class="flex items-center justify-between gap-2 mb-1.5">
          <div class="flex items-center gap-1.5 min-w-0">
            <i data-lucide="${b.isWarning || b.isFull ? 'alert-triangle' : 'hard-drive'}" class="w-3.5 h-3.5 shrink-0 ${labelTone}"></i>
            <span class="text-[11px] font-semibold text-white">Storage</span>
            ${(b.isWarning || b.isFull) ? `<span class="text-[10px] font-semibold ${labelTone}">${b.isFull ? 'Full' : 'Warning'}</span>` : ''}
          </div>
          <span class="text-[11px] font-medium tabular-nums ${labelTone}">${escapeHTML(b.sizeFormatted)} / ${escapeHTML(b.maxFormatted)}</span>
        </div>
        <div class="relative w-full h-1.5 bg-white/10 rounded-full overflow-hidden flex">
          ${segmentsHtml}
          <span class="absolute top-0 bottom-0 w-px bg-white/30" style="left:90%" title="4.5 GB warning threshold"></span>
        </div>
        <div class="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-gray-400">
          <div class="flex items-center gap-2 min-w-0 flex-wrap">
            ${legendItems.map(item => `
              <span class="inline-flex items-center gap-1 whitespace-nowrap">
                <span class="w-1.5 h-1.5 rounded-full ${item.dot}"></span>
                <span>${item.label}</span>
                <span class="tabular-nums text-gray-300">${escapeHTML(item.size)}</span>
              </span>
            `).join('')}
          </div>
        </div>
        ${(b.isWarning || b.isFull) ? `<div class="mt-1 text-[10px] ${labelTone}">${escapeHTML(statusText)} · Click to manage</div>` : ''}
      </button>
    `;
    refreshIcons(container);
  },

  syncQuickSettingsAudio() {
    soundSystem.subscribe(() => {
      const state = soundSystem.getPlaybackState();
      const titleEl = document.getElementById('qs-track-title');
      const artistEl = document.getElementById('qs-track-artist');
      const playBtn = document.getElementById('qs-media-play-btn');

      const macosSongEl = document.getElementById('macos-cc-song');
      const macosPlayBtn = document.getElementById('macos-cc-play-btn');

      const win11TitleEl = document.getElementById('win11-media-title');
      const win11ArtistEl = document.getElementById('win11-media-artist');
      const win11PlayBtn = document.getElementById('win11-media-play-btn');

      if (titleEl) titleEl.innerText = state.track.title;
      if (artistEl) artistEl.innerText = state.track.artist;
      if (macosSongEl) macosSongEl.innerText = `${state.track.title} - ${state.track.artist}`;

      if (win11TitleEl) win11TitleEl.innerText = state.track.title;
      if (win11ArtistEl) win11ArtistEl.innerText = state.track.artist;

      if (playBtn) {
        playBtn.innerHTML = `<i data-lucide="${state.isPlaying ? 'pause' : 'play'}" class="w-3.5 h-3.5 fill-current"></i>`;
        refreshIcons(playBtn);
      }
      if (macosPlayBtn) {
        macosPlayBtn.innerHTML = `<i data-lucide="${state.isPlaying ? 'pause' : 'play'}" class="w-4 h-4 fill-current"></i>`;
        refreshIcons(macosPlayBtn);
      }
      if (win11PlayBtn) {
        win11PlayBtn.innerHTML = `<i data-lucide="${state.isPlaying ? 'pause' : 'play'}" class="w-3.5 h-3.5 fill-current"></i>`;
        refreshIcons(win11PlayBtn);
      }
    });
  },

  setStartFilter(cat: string) {
    this.startMenuCategory = cat;
    document.querySelectorAll('.start-filter-btn').forEach((btn: any) => {
      if (btn.dataset.cat === cat) {
        btn.setAttribute('data-active', 'true');
        btn.className = "start-filter-btn px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white transition cursor-pointer";
      } else {
        btn.removeAttribute('data-active');
        btn.className = "start-filter-btn px-2.5 py-0.5 rounded-full text-[10px] font-medium text-gray-300 hover:text-white hover:bg-white/10 transition cursor-pointer";
      }
    });
    this.renderStartMenu();
  },

  renderStartMenu() {
    const grid = document.getElementById('start-apps-grid');
    if (!grid) return;

    // Filter out internal viewers; installed apps always remain in the Start Menu
    let launchableApps = Object.values(mashCore.apps.registry).filter(a =>
      !['imageviewer', 'audioplayer', 'videoplayer', 'pdfviewer', 'textviewer', 'unknownviewer'].includes(a.id)
    );

    const gameIds = ['racer', 'pingpong', 'chess', 'carrom', 'minesweeper', 'solitaire', 'snake', 'marvelcardforge'];
    const prodIds = ['atlas', 'mail', 'docs', 'spreadsheets', 'slides', 'notes', 'journal', 'codeeditor', 'imageeditor', 'board', 'calendar', 'focustimer', 'chat', 'automate', 'develop', 'voicememos', 'camera', 'mashscript', 'mashscriptlearn'];
    const utilIds = ['atlas', 'market', 'virtualos', 'maps', 'chat', 'terminal', 'taskmanager', 'archivemanager', 'converter', 'imageeditor', 'calculator', 'clock', 'paint', 'stickynotes', 'diagnostics', 'settings', 'contacts', 'automate', 'wireless', 'develop', 'vault', 'voicememos', 'camera', 'mashscript', 'mashscriptlearn'];

    if (this.startMenuCategory === 'games') {
      launchableApps = launchableApps.filter(a => gameIds.includes(a.id));
    } else if (this.startMenuCategory === 'productivity') {
      launchableApps = launchableApps.filter(a => prodIds.includes(a.id));
    } else if (this.startMenuCategory === 'utilities') {
      launchableApps = launchableApps.filter(a => utilIds.includes(a.id));
    }

    if (launchableApps.length === 0) {
      grid.innerHTML = `<div class="col-span-4 py-8 text-center text-xs text-gray-400">No applications in this category</div>`;
      return;
    }

    const customLabels = desktopManager.getCustomLabels();

    grid.innerHTML = launchableApps.map(app => {
      const isCustomApp = app.id.startsWith('custom_') || app.id.startsWith('app_');
      const emojiMatch = app.name.match(/^(\p{Extended_Pictographic}+|\S+)\s/u);
      const emoji = isCustomApp && emojiMatch ? emojiMatch[1] : null;
      const safeId = escapeHTML(app.id);
      const displayName = customLabels[app.id] || app.name;
      const appearance = desktopManager.getAppAppearance(
        app.id,
        app.icon || 'app-window',
        isCustomApp ? 'bg-slate-800 border border-slate-700' : undefined
      );
      const hasCustom = Boolean(desktopManager.getCustomIcons()[app.id]);

      return `
        <button data-app-id="${safeId}" data-launcher-fullname="${escapeHTML(displayName)}" title="${escapeHTML(displayName)} (Right-click for options)"
          onclick="if(window.DesktopMgr?.wasJustLongPressed()) return; window.MashCore.apps.open(this.dataset.appId); window.MashUI.toggleStartMenu();"
          oncontextmenu="window.DesktopMgr.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.appId, 'start'); event.preventDefault(); event.stopPropagation();"
          ontouchstart="window.DesktopMgr.handleTouchStart(event, 'app', this.dataset.appId, 'start')"
          ontouchmove="window.DesktopMgr.handleTouchMove(event)"
          ontouchend="window.DesktopMgr.handleTouchEnd()"
          class="flex flex-col items-center group p-2 hover:bg-white/10 rounded-xl transition cursor-pointer select-none relative">
          <div class="w-10 h-10 ${escapeHTML(appearance.bgClass)} rounded-xl flex items-center justify-center text-white shadow-md group-hover:scale-105 transition text-lg"
            ${appearance.bgStyle ? `style="${escapeHTML(appearance.bgStyle)}"` : ''}>
            ${emoji && !hasCustom ? escapeHTML(emoji) : `<i data-lucide="${escapeHTML(appearance.icon)}" class="w-5 h-5"></i>`}
          </div>
          <span class="text-[11px] mt-1 text-gray-300 group-hover:text-white truncate max-w-[70px]">${escapeHTML(displayName)}</span>
        </button>
      `;
    }).join('');

    refreshIcons(grid);
  },

  renderDock() {
    if (launcherTheme.currentMode !== 'default') return;
    const dock = document.getElementById('dock-apps-container');
    if (!dock) return;

    // Core Dock apps (uninstalled Market apps are skipped automatically)
    const dockAppIds = ['market', 'browser', 'files', 'chat', 'taskmanager'];
    const customIcons = desktopManager.getCustomIcons();
    const customLabels = desktopManager.getCustomLabels();

    dock.innerHTML = dockAppIds.map(id => {
      const app = mashCore.apps.registry[id];
      if (!app) return '';
      const isRunning = windowManager.windows.some(w => w.id === id);
      const safeId = escapeHTML(app.id);
      const custom = customIcons[id];
      const appearance = desktopManager.getAppAppearance(id, app.icon || 'app-window', 'bg-white/20');
      const displayName = customLabels[id] || app.name;
      const customBgClass = custom?.bg ? appearance.bgClass : 'bg-white/20 hover:bg-white/30';
      const iconTextClass = custom?.bg ? 'text-white' : 'text-gray-800';

      return `
        <button data-app-id="${safeId}"
          onclick="if(window.DesktopMgr?.wasJustLongPressed()) return; window.MashCore.apps.open(this.dataset.appId)"
          oncontextmenu="window.DesktopMgr.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.appId, 'dock'); event.preventDefault(); event.stopPropagation();"
          ontouchstart="window.DesktopMgr.handleTouchStart(event, 'app', this.dataset.appId, 'dock')"
          ontouchmove="window.DesktopMgr.handleTouchMove(event)"
          ontouchend="window.DesktopMgr.handleTouchEnd()"
          ${custom?.bg && appearance.bgStyle ? `style="${escapeHTML(appearance.bgStyle)}"` : ''}
          class="w-11 h-11 ${escapeHTML(customBgClass)} backdrop-blur-md rounded-2xl flex items-center justify-center ${iconTextClass} shadow-sm hover:scale-110 active:scale-95 transition group relative cursor-pointer ${isRunning ? 'border-b-2 mash-accent-border' : ''}">
          <i data-lucide="${escapeHTML(appearance.icon)}" class="w-5 h-5 ${iconTextClass}"></i>
          <span class="absolute left-16 bg-gray-900 text-white text-xs px-2.5 py-1 rounded-lg shadow-xl opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-50">
            ${escapeHTML(displayName)}
          </span>
          ${isRunning ? '<span class="absolute bottom-1 w-1 h-1 rounded-full mash-accent-bg"></span>' : ''}
        </button>
      `;
    }).join('');

    refreshIcons(dock);
  },

  renderDesktopShortcuts() {
    const container = document.getElementById('desktop-shortcuts');
    if (!container) return;

    // Load actual items from Home/Desktop/
    const desktopDir = filesystem.getNode('Home/Desktop');
    let desktopFiles = desktopDir && desktopDir.type === 'dir'
      ? Object.entries(desktopDir.children).map(([name, node]) => ({ name, node, fullPath: `Home/Desktop/${name}` }))
      : [];

    desktopFiles = desktopManager.sortDesktopItems(desktopFiles);

    // System default shortcuts + user-pinned Desktop apps from Start Menu / Spotlight
    const hiddenShortcuts = desktopManager.getHiddenDesktopShortcuts();
    const customLabels = desktopManager.getCustomLabels();
    const pinnedDesktopApps = desktopManager.getPinnedDesktopApps();

    const defaultSystemShortcuts = [
      { id: 'atlas', fallbackName: 'ATLAS AI', defaultIcon: 'sparkles', defaultBg: 'bg-gradient-to-tr from-sky-500 via-indigo-600 to-violet-600' },
      { id: 'market', fallbackName: 'Market', defaultIcon: 'shopping-bag', defaultBg: 'bg-sky-600/90' },
      { id: 'files', fallbackName: 'Files', defaultIcon: 'folder-open', defaultBg: 'bg-amber-600/80' },
      { id: 'maps', fallbackName: 'Maps', defaultIcon: 'map', defaultBg: 'bg-emerald-600/80' },
      { id: 'chat', fallbackName: 'Chat', defaultIcon: 'message-square', defaultBg: 'bg-amber-500/90' },
      { id: 'mail', fallbackName: 'Mail', defaultIcon: 'mail', defaultBg: 'bg-blue-600/90' },
      { id: 'docs', fallbackName: 'Docs', defaultIcon: 'file-text', defaultBg: 'bg-sky-600/80' },
      { id: 'virtualos', fallbackName: getVirtualOsDisplayName(), defaultIcon: 'layers', defaultBg: 'bg-indigo-600/90' },
      { id: 'marvelcardforge', fallbackName: 'Marvel Card Forge', defaultIcon: 'shield', defaultBg: 'bg-emerald-700/90' },
      { id: 'gemini', fallbackName: 'Gemini', defaultIcon: 'sparkles', defaultBg: 'bg-gradient-to-tr from-blue-600 via-indigo-500 to-sky-400' },
      { id: 'grok', fallbackName: 'Grok', defaultIcon: 'zap', defaultBg: 'bg-neutral-900/95' },
      { id: 'deepseek', fallbackName: 'DeepSeek', defaultIcon: 'brain', defaultBg: 'bg-blue-700/95' },
      { id: 'metaai', fallbackName: 'Meta AI', defaultIcon: 'circle-dot', defaultBg: 'bg-gradient-to-tr from-blue-600 via-sky-500 to-purple-600' }
    ];

    const shortcutMap = new Map<string, { id: string; name: string; icon: string; bgClass: string; bgStyle: string }>();

    for (const s of defaultSystemShortcuts) {
      const reg = mashCore.apps.registry[s.id];
      if (!reg || hiddenShortcuts.includes(s.id)) continue;
      const appAppearance = desktopManager.getAppAppearance(s.id, s.defaultIcon, s.defaultBg);
      shortcutMap.set(s.id, {
        id: s.id,
        name: customLabels[s.id] || s.fallbackName || reg.name,
        icon: appAppearance.icon,
        bgClass: appAppearance.bgClass,
        bgStyle: appAppearance.bgStyle
      });
    }

    for (const appId of pinnedDesktopApps) {
      if (shortcutMap.has(appId) || hiddenShortcuts.includes(appId)) continue;
      const reg = mashCore.apps.registry[appId];
      if (!reg) continue;
      const appAppearance = desktopManager.getAppAppearance(appId, reg.icon || 'app-window');
      shortcutMap.set(appId, {
        id: appId,
        name: customLabels[appId] || (appId === 'virtualos' ? getVirtualOsDisplayName() : reg.name),
        icon: appAppearance.icon,
        bgClass: appAppearance.bgClass,
        bgStyle: appAppearance.bgStyle
      });
    }

    const systemShortcuts = Array.from(shortcutMap.values());

    const allKeys = [
      ...systemShortcuts.map((app) => `app:${app.id}`),
      ...desktopFiles.map((item) => `file:${item.fullPath}`)
    ];
    const positions = desktopManager.resolveDesktopItemPositions(allKeys, container);

    let html = '';

    // Render system & pinned desktop apps
    for (const app of systemShortcuts) {
      const safeId = escapeHTML(app.id);
      const desktopKey = `app:${app.id}`;
      const pos = positions[desktopKey] || { x: 4, y: 4 };
      html += `
        <div data-app-id="${safeId}" data-desktop-key="${escapeHTML(desktopKey)}"
          style="position: absolute; left: ${pos.x}px; top: ${pos.y}px; width: 88px; touch-action: none;"
          onclick="if(window.DesktopMgr?.wasJustLongPressed() || window.DesktopMgr?.wasJustDragged()) return; window.MashCore.apps.open(this.dataset.appId)"
          oncontextmenu="window.DesktopMgr.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.appId, 'desktop'); event.preventDefault(); event.stopPropagation();"
          ontouchstart="window.DesktopMgr.handleTouchStart(event, 'app', this.dataset.appId, 'desktop')"
          ontouchmove="window.DesktopMgr.handleTouchMove(event)"
          ontouchend="window.DesktopMgr.handleTouchEnd()"
          class="flex flex-col items-center justify-center p-2 rounded-2xl hover:bg-white/20 cursor-pointer text-white transition group select-none">
          <div class="w-12 h-12 ${escapeHTML(app.bgClass)} rounded-2xl flex items-center justify-center shadow-lg group-hover:scale-105 transition backdrop-blur-xs"
            ${app.bgStyle ? `style="${escapeHTML(app.bgStyle)}"` : ''}>
            <i data-lucide="${escapeHTML(app.icon)}" class="w-6 h-6 text-white"></i>
          </div>
          <span class="text-xs mt-1 font-medium drop-shadow-md text-center truncate max-w-[80px]">${escapeHTML(app.name)}</span>
        </div>
      `;
    }

    // Render actual desktop files
    for (const item of desktopFiles) {
      const isDir = item.node.type === 'dir';
      const assoc = isDir ? null : getFileAssociation(item.name);
      const iconName = isDir ? 'folder' : (assoc?.icon || 'file');
      const safePath = escapeHTML(item.fullPath);
      const desktopKey = `file:${item.fullPath}`;
      const pos = positions[desktopKey] || { x: 4, y: 4 };

      html += `
        <div data-path="${safePath}" data-desktop-key="${escapeHTML(desktopKey)}" data-is-dir="${isDir ? 'true' : 'false'}"
          style="position: absolute; left: ${pos.x}px; top: ${pos.y}px; width: 88px; touch-action: none;"
          ondblclick="if(window.DesktopMgr?.wasJustLongPressed() || window.DesktopMgr?.wasJustDragged()) return; window.MashFilesUI.handleDoubleClick(this.dataset.path)"
          onclick="if(window.DesktopMgr?.wasJustLongPressed() || window.DesktopMgr?.wasJustDragged()) return; window.MashFilesUI.selectItem(event, this.dataset.path)"
          oncontextmenu="window.DesktopMgr.showItemContextMenu(event.clientX, event.clientY, 'file', this.dataset.path); event.preventDefault(); event.stopPropagation();"
          ontouchstart="window.DesktopMgr.handleTouchStart(event, 'file', this.dataset.path)"
          ontouchmove="window.DesktopMgr.handleTouchMove(event)"
          ontouchend="window.DesktopMgr.handleTouchEnd()"
          class="flex flex-col items-center justify-center p-2 rounded-2xl hover:bg-white/20 cursor-pointer text-white transition group select-none">
          <div class="w-12 h-12 ${isDir ? 'bg-amber-500/80' : 'bg-emerald-600/80'} rounded-2xl flex items-center justify-center shadow-lg group-hover:scale-105 transition backdrop-blur-xs">
            <i data-lucide="${escapeHTML(iconName)}" class="w-6 h-6 text-white"></i>
          </div>
          <span class="text-xs mt-1 font-medium drop-shadow-md text-center truncate max-w-[80px]" title="${escapeHTML(item.name)}">
            ${escapeHTML(item.name)}
          </span>
        </div>
      `;
    }

    container.innerHTML = html;
    desktopManager.bindDesktopIconDragging(container);
    refreshIcons(container);
    const widgetMgr = (window as any).DesktopWidgetMgr;
    if (widgetMgr?.isInitialized?.()) {
      widgetMgr.repositionAllWidgets();
    }
  },

  toggleStartMenu() {
    const el = document.getElementById('start-menu');
    const notif = document.getElementById('notification-panel');
    if (notif) notif.classList.add('hidden');
    if (el) {
      const opening = el.classList.contains('hidden');
      el.classList.toggle('hidden');
      if (opening) this.renderStartStorageMeter();
    }
  },

  toggleNotifications() {
    const el = document.getElementById('notification-panel');
    const start = document.getElementById('start-menu');
    if (start) start.classList.add('hidden');
    if (el) el.classList.toggle('hidden');
  },

  toggleQuickSettings() {
    const el = document.getElementById('quick-settings-panel');
    if (el) el.classList.toggle('hidden');
  },

  openCommandPalette() {
    spotlightSearch.open();
  },

  closeCommandPalette() {
    spotlightSearch.close();
    document.getElementById('command-palette')?.classList.add('hidden');
  },

  filterCommandPalette(q: string) {
    const res = document.getElementById('palette-results');
    if (!res) return;

    const term = q.trim().toLowerCase();
    const matchingApps = Object.values(mashCore.apps.registry).filter(a =>
      !term || a.name.toLowerCase().includes(term) || a.id.toLowerCase().includes(term)
    );

    const matchingFiles = term ? filesystem.searchRecursive(term, 'Home') : [];

    let html = '';

    if (matchingApps.length > 0) {
      html += `<div class="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-2 py-1">Applications</div>`;
      html += matchingApps.slice(0, 5).map(a => `
        <div data-app-id="${escapeHTML(a.id)}" onclick="window.MashCore.apps.open(this.dataset.appId); window.MashUI.closeCommandPalette();"
          class="p-2 hover:bg-white/10 rounded-xl cursor-pointer flex items-center justify-between text-xs text-white">
          <div class="flex items-center space-x-2.5">
            <i data-lucide="${escapeHTML(a.icon)}" class="w-4 h-4 text-blue-400"></i>
            <span class="font-medium">${escapeHTML(a.name)}</span>
          </div>
          <span class="text-[10px] text-gray-400">App</span>
        </div>
      `).join('');
    }

    if (matchingFiles.length > 0) {
      html += `<div class="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-2 py-1 mt-2">Files & Documents</div>`;
      html += matchingFiles.slice(0, 6).map(f => `
        <div data-path="${escapeHTML(f.path)}" onclick="window.MashFilesUI.handleDoubleClick(this.dataset.path); window.MashUI.closeCommandPalette();"
          class="p-2 hover:bg-white/10 rounded-xl cursor-pointer flex items-center justify-between text-xs text-white">
          <div class="flex items-center space-x-2.5">
            <i data-lucide="${f.node.type === 'dir' ? 'folder' : 'file'}" class="w-4 h-4 text-emerald-400"></i>
            <span class="font-medium truncate max-w-xs">${escapeHTML(f.node.name)}</span>
          </div>
          <span class="text-[10px] text-gray-400 truncate max-w-[120px]">${escapeHTML(f.path)}</span>
        </div>
      `).join('');
    }

    if (!html) {
      html = `<div class="p-4 text-center text-xs text-gray-400">No matching apps or files</div>`;
    }

    res.innerHTML = html;
    refreshIcons(res);
  },

  handleGlobalSearch(val: string) {
    spotlightSearch.open();
    const input = document.getElementById('spotlight-input') as HTMLInputElement | null;
    if (input) {
      input.value = val;
      spotlightSearch.query(val);
    }
  },

  toggleFullscreen() {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  },

  hideContextMenu() {
    const menu = document.getElementById('mash-global-context-menu');
    if (menu) menu.classList.add('hidden');
  },

  showContextMenu(e: MouseEvent) {
    const menu = document.getElementById('mash-global-context-menu');
    if (!menu) return;

    // Prevent default browser right-click menu
    e.preventDefault();
    e.stopPropagation();

    // Close other flyouts
    document.getElementById('start-menu')?.classList.add('hidden');
    document.getElementById('notification-panel')?.classList.add('hidden');
    document.getElementById('quick-settings-panel')?.classList.add('hidden');

    // Display menu first so rendered geometry can be measured
    menu.classList.remove('hidden');
    refreshIcons(menu);

    const menuWidth = menu.offsetWidth || 224;
    const menuHeight = menu.offsetHeight || 360;

    let posX = e.clientX;
    let posY = e.clientY;

    // If clicked near bottom of the viewport/webpage, sprout upwards from cursor!
    if (e.clientY + menuHeight > window.innerHeight - 15) {
      posY = Math.max(10, e.clientY - menuHeight);
    } else {
      posY = Math.max(10, Math.min(e.clientY, window.innerHeight - menuHeight - 15));
    }

    // If clicked near right edge of viewport, sprout inwards to the left
    if (e.clientX + menuWidth > window.innerWidth - 15) {
      posX = Math.max(10, e.clientX - menuWidth);
    } else {
      posX = Math.max(10, Math.min(e.clientX, window.innerWidth - menuWidth - 15));
    }

    menu.style.left = `${posX}px`;
    menu.style.top = `${posY}px`;
  },

  createDesktopDocument() {
    const docName = `Doc_${new Date().toISOString().slice(0, 10)}_${Math.random().toString(36).substring(2, 5)}.md`;
    const fullPath = `Home/Desktop/${docName}`;
    filesystem.createFile(fullPath, `# New Document\n\nCreated from MashOS desktop menu.\n`, 'text/markdown');
    this.renderDesktopShortcuts();
  },

  bindGlobalShortcuts() {
    // Global right-click handler for OS workspace and desktop background
    window.addEventListener('contextmenu', (e: MouseEvent) => {
      // Disallow right-click completely on lock screen or login screen
      if (isScreenLockedOrLogin() || (e.target as HTMLElement | null)?.closest('#lock-screen, #auth-screen')) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }

      const target = e.target as HTMLElement;
      // If user right clicks on a text input or text area, allow browser menu
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
        return;
      }
      // If user right-clicks on a filesApp item, filesApp handles it separately
      if (target.closest('[oncontextmenu*="MashFilesUI"]')) {
        return;
      }

      // If user clicked inside an active draggable window, let default or window handler deal with it
      if (target.closest('.draggable-window')) {
        return;
      }

      // Desktop background / workspace right-click: open Desktop Context Menu
      e.preventDefault();
      desktopManager.showDesktopContextMenu(e.clientX, e.clientY);
    });

    window.addEventListener('keydown', (e) => {
      // Disallow OS shortcuts on lock screen or login screen
      if (isScreenLockedOrLogin()) {
        return;
      }

      // Windows Key (Meta / Super) or Ctrl+Escape -> Toggle Start Menu
      if (((e.key === 'Meta' || e.code === 'MetaLeft' || e.code === 'MetaRight') && !e.ctrlKey && !e.altKey) || (e.ctrlKey && e.key === 'Escape')) {
        e.preventDefault();
        if (launcherTheme.currentMode === 'win11') {
          launcherTheme.toggleWin11StartMenu();
        } else {
          this.toggleStartMenu();
        }
      }

      // Ctrl+Space or Ctrl+K or Cmd+Space -> Spotlight Universal Search
      if ((e.ctrlKey || e.metaKey) && (e.code === 'Space' || e.key === 'k')) {
        e.preventDefault();
        this.openCommandPalette();
      }

      // Auto-open Spotlight when Start Menu is open and user starts typing
      const startMenuEl = document.getElementById('start-menu');
      const spotlightModalEl = document.getElementById('spotlight-modal');
      if (
        startMenuEl &&
        !startMenuEl.classList.contains('hidden') &&
        (!spotlightModalEl || spotlightModalEl.classList.contains('hidden')) &&
        typeof e.key === 'string' &&
        e.key.length === 1 &&
        /\S/.test(e.key) &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        const activeTag = (document.activeElement as HTMLElement | null)?.tagName;
        const isEditable = activeTag === 'INPUT' || activeTag === 'TEXTAREA' || activeTag === 'SELECT' || Boolean((document.activeElement as HTMLElement | null)?.isContentEditable);
        if (!isEditable) {
          e.preventDefault();
          startMenuEl.classList.add('hidden');
          spotlightSearch.open(e.key);
          return;
        }
      }

      // Escape closes overlays
      if (e.key === 'Escape') {
        this.closeCommandPalette();
        this.hideContextMenu();
        desktopManager.hideContextMenu();
        desktopManager.hideItemContextMenu();
        desktopManager.closeWallpaperModal();
        desktopManager.closeCreateFileModal();
        desktopManager.closeCustomizeIconModal();
        launcherTheme.closeAllFlyouts();
        document.getElementById('start-menu')?.classList.add('hidden');
        document.getElementById('notification-panel')?.classList.add('hidden');
        document.getElementById('quick-settings-panel')?.classList.add('hidden');
      }
    });

    // Close menus when clicking outside
    document.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      if (!target.closest('#mash-global-context-menu')) {
        this.hideContextMenu();
      }
      if (!target.closest('#desktop-right-click-menu, #desktop-right-click-submenu')) {
        desktopManager.hideContextMenu();
      }
      if (!target.closest('#mash-item-context-menu')) {
        desktopManager.hideItemContextMenu();
      }
      if (!target.closest('#start-menu') && !target.closest('#start-btn')) {
        document.getElementById('start-menu')?.classList.add('hidden');
      }
      if (!target.closest('#win11-start-menu') && !target.closest('#win11-start-btn')) {
        document.getElementById('win11-start-menu')?.classList.add('hidden');
      }
      if (!target.closest('#notification-panel') && !target.closest('[title="Notifications"]') && !target.closest('#win11-clock-btn')) {
        document.getElementById('notification-panel')?.classList.add('hidden');
      }
      if (!target.closest('#quick-settings-panel') && !target.closest('#clock-btn') && !target.closest('#win11-action-center-btn')) {
        document.getElementById('quick-settings-panel')?.classList.add('hidden');
      }
    });
  },

  startClockTimer() {
    const updateTime = () => {
      const timeEl = document.getElementById('clock-time');
      const dateEl = document.getElementById('clock-date');
      const now = new Date();

      if (timeEl) {
        timeEl.innerText = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      }
      if (dateEl) {
        dateEl.innerText = now.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
      }
    };
    updateTime();
    if (this._clockInterval) clearInterval(this._clockInterval);
    this._clockInterval = setInterval(updateTime, 1000);
  }
};
