// MashOS App Change Tracker & Uninstall Rollback Engine
// Tracks OS preference changes, filesystem creations/edits/deletions, cloud drafts/shares,
// and app-specific state so uninstalling any Market app cleanly reverts its changes.
import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import type { VFile, VNode } from './types.ts';
import { CLOUD_APP_STATE_EVENT, userCloudSync } from './userCloudSync.ts';
import { isVmSandboxMode } from './vmSandbox.ts';

const JOURNAL_APP_ID = 'app_uninstall_journal';
const MAX_CREATED_PATHS = 400;
const MAX_MODIFIED_SNAPSHOTS = 80;
const MAX_DELETED_SNAPSHOTS = 60;
const MAX_INLINE_SNAPSHOT_BYTES = 180_000;

export interface ModifiedFileSnapshot {
  path: string;
  prevContent: string;
  prevMime: string;
  prevSize: number;
  prevCreated: number;
  prevModified: number;
  prevAppAssociation?: string;
}

export interface DeletedNodeSnapshot {
  path: string;
  node: VNode;
}

export interface AppChangeJournalEntry {
  installedAt: number;
  createdPaths: string[];
  tempMovedPaths: string[];
  modifiedFiles: Record<string, ModifiedFileSnapshot>;
  deletedNodes: Record<string, DeletedNodeSnapshot>;
  prefBaselines: Record<string, any>;
  widgetEngineBaseline?: any | null;
  sharedDocIds: string[];
  stickyNoteIds: string[];
}

export type AppChangeJournalStore = Record<string, AppChangeJournalEntry>;

function normalizePath(p: string): string {
  return (p || '').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
}

function emptyEntry(now = Date.now()): AppChangeJournalEntry {
  return {
    installedAt: now,
    createdPaths: [],
    tempMovedPaths: [],
    modifiedFiles: {},
    deletedNodes: {},
    prefBaselines: {},
    widgetEngineBaseline: null,
    sharedDocIds: [],
    stickyNoteIds: []
  };
}

function cloneCompactNodeForJournal(node: VNode): VNode | null {
  try {
    const raw = JSON.stringify(node);
    if (raw.length > MAX_INLINE_SNAPSHOT_BYTES) {
      return null;
    }
    return JSON.parse(raw) as VNode;
  } catch {
    return null;
  }
}

class AppChangeTrackerService {
  private contextStack: string[] = [];
  private store: AppChangeJournalStore = {};
  private sessionOversizeModified = new Map<string, Map<string, ModifiedFileSnapshot>>();
  private sessionOversizeDeleted = new Map<string, Map<string, DeletedNodeSnapshot>>();
  private loaded = false;

  public init() {
    this.loadFromCache();
    if (!this.loaded && typeof window !== 'undefined') {
      this.loaded = true;
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const appId = (ev as CustomEvent)?.detail?.appId;
        if (!appId || appId === JOURNAL_APP_ID) {
          this.loadFromCache();
        }
      });
      window.addEventListener('mashos_before_logout', () => {
        this.contextStack = [];
        this.store = {};
        this.sessionOversizeModified.clear();
        this.sessionOversizeDeleted.clear();
      });
      window.addEventListener('mashos_user_changed', () => {
        this.contextStack = [];
        this.loadFromCache();
      });
    }
  }

  private ensureLoaded() {
    if (!this.loaded) this.init();
  }

  private loadFromCache() {
    const raw = userCloudSync.getAppState<Record<string, any>>(JOURNAL_APP_ID, {});
    const next: AppChangeJournalStore = {};
    if (raw && typeof raw === 'object') {
      for (const [appId, val] of Object.entries(raw)) {
        if (!val || typeof val !== 'object') continue;
        next[appId] = {
          installedAt: Number(val.installedAt || Date.now()),
          createdPaths: Array.isArray(val.createdPaths) ? val.createdPaths.filter((p: any) => typeof p === 'string') : [],
          tempMovedPaths: Array.isArray(val.tempMovedPaths) ? val.tempMovedPaths.filter((p: any) => typeof p === 'string') : [],
          modifiedFiles: val.modifiedFiles && typeof val.modifiedFiles === 'object' ? { ...val.modifiedFiles } : {},
          deletedNodes: val.deletedNodes && typeof val.deletedNodes === 'object' ? { ...val.deletedNodes } : {},
          prefBaselines: val.prefBaselines && typeof val.prefBaselines === 'object' ? { ...val.prefBaselines } : {},
          widgetEngineBaseline: val.widgetEngineBaseline ?? null,
          sharedDocIds: Array.isArray(val.sharedDocIds) ? val.sharedDocIds.filter((s: any) => typeof s === 'string') : [],
          stickyNoteIds: Array.isArray(val.stickyNoteIds) ? val.stickyNoteIds.filter((s: any) => typeof s === 'string') : []
        };
      }
    }
    this.store = next;
  }

  private persist(immediate = false) {
    if (isVmSandboxMode()) return;
    userCloudSync.setAppState(JOURNAL_APP_ID, this.store, immediate);
  }

  private ensureEntry(appId: string): AppChangeJournalEntry {
    this.ensureLoaded();
    if (!this.store[appId]) {
      this.store[appId] = emptyEntry();
    }
    return this.store[appId];
  }

  public getEntrySnapshot(appId: string): AppChangeJournalEntry {
    this.ensureLoaded();
    const base = this.store[appId] ? { ...this.store[appId] } : emptyEntry();
    const extraMod = this.sessionOversizeModified.get(appId);
    const extraDel = this.sessionOversizeDeleted.get(appId);
    const mergedModified = { ...(base.modifiedFiles || {}) };
    if (extraMod) {
      for (const [k, v] of extraMod.entries()) {
        if (!mergedModified[k]) mergedModified[k] = v;
      }
    }
    const mergedDeleted = { ...(base.deletedNodes || {}) };
    if (extraDel) {
      for (const [k, v] of extraDel.entries()) {
        if (!mergedDeleted[k]) mergedDeleted[k] = v;
      }
    }
    return {
      ...base,
      createdPaths: [...(base.createdPaths || [])],
      tempMovedPaths: [...(base.tempMovedPaths || [])],
      modifiedFiles: mergedModified,
      deletedNodes: mergedDeleted,
      prefBaselines: { ...(base.prefBaselines || {}) },
      sharedDocIds: [...(base.sharedDocIds || [])],
      stickyNoteIds: [...(base.stickyNoteIds || [])]
    };
  }

  public getActiveApp(): string | null {
    return this.contextStack.length > 0 ? this.contextStack[this.contextStack.length - 1] : null;
  }

  public runWithApp<T>(appId: string, fn: () => T): T {
    if (!appId) return fn();
    this.contextStack.push(appId);
    try {
      return fn();
    } finally {
      this.contextStack.pop();
    }
  }

  public async runWithAppAsync<T>(appId: string, fn: () => Promise<T>): Promise<T> {
    if (!appId) return await fn();
    this.contextStack.push(appId);
    try {
      return await fn();
    } finally {
      this.contextStack.pop();
    }
  }

  public onInstall(appId: string) {
    if (!appId) return;
    this.ensureLoaded();
    this.store[appId] = emptyEntry(Date.now());
    this.sessionOversizeModified.delete(appId);
    this.sessionOversizeDeleted.delete(appId);
    this.persist(true);
  }

  // --- OS Preference Baselines ---
  public recordPrefMutation(prefKey: string, previousValue: any) {
    const appId = this.getActiveApp();
    if (!appId || !prefKey) return;
    const entry = this.ensureEntry(appId);
    if (!Object.prototype.hasOwnProperty.call(entry.prefBaselines, prefKey)) {
      entry.prefBaselines[prefKey] =
        previousValue !== undefined && previousValue !== null && typeof previousValue === 'object'
          ? JSON.parse(JSON.stringify(previousValue))
          : previousValue;
      this.persist(false);
    }
  }

  public clearPrefKeyAcrossApps(prefKey: string) {
    if (this.getActiveApp()) return;
    this.ensureLoaded();
    let changed = false;
    for (const entry of Object.values(this.store)) {
      if (entry.prefBaselines && Object.prototype.hasOwnProperty.call(entry.prefBaselines, prefKey)) {
        delete entry.prefBaselines[prefKey];
        changed = true;
      }
    }
    if (changed) this.persist(false);
  }

  // --- Widget Engine Baseline ---
  public captureWidgetEngineBaselineIfNeeded(config: any, appId: string = 'widgets_store') {
    if (!config) return;
    const entry = this.ensureEntry(appId);
    if (!entry.widgetEngineBaseline) {
      try {
        entry.widgetEngineBaseline = JSON.parse(JSON.stringify(config));
        this.persist(true);
      } catch { /* ignore */ }
    }
  }

  // --- Share & Sticky Note Tracking ---
  public recordShareCreated(appId: string, shareId: string) {
    if (!appId || !shareId) return;
    const entry = this.ensureEntry(appId);
    if (!entry.sharedDocIds.includes(shareId)) {
      entry.sharedDocIds.push(shareId);
      if (entry.sharedDocIds.length > 200) entry.sharedDocIds = entry.sharedDocIds.slice(-200);
      this.persist(true);
    }
  }

  public recordStickyNoteCreated(noteId: string) {
    const appId = this.getActiveApp();
    if (!appId || !noteId) return;
    const entry = this.ensureEntry(appId);
    if (!entry.stickyNoteIds.includes(noteId)) {
      entry.stickyNoteIds.push(noteId);
      if (entry.stickyNoteIds.length > 200) entry.stickyNoteIds = entry.stickyNoteIds.slice(-200);
      this.persist(false);
    }
  }

  // --- Filesystem Attribution & Pre-App Snapshots ---
  public recordFileCreate(path: string, explicitAppId?: string | null) {
    const appId = explicitAppId || this.getActiveApp();
    const norm = normalizePath(path);
    if (!appId || !norm) return;
    const entry = this.ensureEntry(appId);
    if (!entry.createdPaths.includes(norm)) {
      entry.createdPaths.push(norm);
      if (entry.createdPaths.length > MAX_CREATED_PATHS) {
        entry.createdPaths = entry.createdPaths.slice(-MAX_CREATED_PATHS);
      }
      this.persist(false);
    }
  }

  public recordBeforeFileWrite(path: string, existingFile: VFile, explicitAppId?: string | null) {
    const appId = explicitAppId || this.getActiveApp();
    const norm = normalizePath(path);
    if (!appId || !norm || !existingFile) return;

    const entry = this.ensureEntry(appId);
    if (existingFile.appAssociation === appId || entry.createdPaths.includes(norm)) {
      return;
    }
    if (entry.modifiedFiles[norm] || this.sessionOversizeModified.get(appId)?.has(norm)) {
      return;
    }

    const snap: ModifiedFileSnapshot = {
      path: norm,
      prevContent: typeof existingFile.content === 'string' ? existingFile.content : '',
      prevMime: existingFile.mime || 'text/plain',
      prevSize: Number(existingFile.size || 0),
      prevCreated: Number(existingFile.created || Date.now()),
      prevModified: Number(existingFile.modified || Date.now()),
      prevAppAssociation: existingFile.appAssociation
    };

    if (snap.prevContent.length > MAX_INLINE_SNAPSHOT_BYTES || Object.keys(entry.modifiedFiles).length >= MAX_MODIFIED_SNAPSHOTS) {
      let map = this.sessionOversizeModified.get(appId);
      if (!map) {
        map = new Map();
        this.sessionOversizeModified.set(appId, map);
      }
      map.set(norm, snap);
      return;
    }

    entry.modifiedFiles[norm] = snap;
    this.persist(false);
  }

  public recordBeforeDelete(path: string, existingNode: VNode, explicitAppId?: string | null) {
    const appId = explicitAppId || this.getActiveApp();
    const norm = normalizePath(path);
    if (!appId || !norm || !existingNode) return;
    if (norm === 'Home' || norm === 'Home/Trash') return;

    const entry = this.ensureEntry(appId);
    if (existingNode.appAssociation === appId || entry.createdPaths.includes(norm)) {
      return;
    }
    if (entry.deletedNodes[norm] || this.sessionOversizeDeleted.get(appId)?.has(norm)) {
      return;
    }

    const compact = cloneCompactNodeForJournal(existingNode);
    const fullClone = structuredClone(existingNode);
    if (compact && Object.keys(entry.deletedNodes).length < MAX_DELETED_SNAPSHOTS) {
      entry.deletedNodes[norm] = { path: norm, node: compact };
      this.persist(false);
    } else {
      let map = this.sessionOversizeDeleted.get(appId);
      if (!map) {
        map = new Map();
        this.sessionOversizeDeleted.set(appId, map);
      }
      map.set(norm, { path: norm, node: fullClone });
    }
  }

  public recordRenameOrMove(oldPath: string, newPath: string, existingNode: VNode, explicitAppId?: string | null) {
    const appId = explicitAppId || this.getActiveApp();
    const oldNorm = normalizePath(oldPath);
    const newNorm = normalizePath(newPath);
    if (!appId || !oldNorm || !newNorm || oldNorm === newNorm) return;

    const entry = this.ensureEntry(appId);
    const wasCreatedByApp =
      existingNode.appAssociation === appId || entry.createdPaths.includes(oldNorm);

    if (wasCreatedByApp) {
      entry.createdPaths = entry.createdPaths.map((p) => {
        if (p === oldNorm) return newNorm;
        if (p.startsWith(`${oldNorm}/`)) return `${newNorm}${p.slice(oldNorm.length)}`;
        return p;
      });
      this.persist(false);
      return;
    }

    // Pre-existing item moved/renamed by app -> snapshot original and track temporary destination
    this.recordBeforeDelete(oldNorm, existingNode, appId);
    if (!entry.tempMovedPaths.includes(newNorm)) {
      entry.tempMovedPaths.push(newNorm);
      this.persist(false);
    }
  }

  // --- Full Rollback on Uninstall ---
  public async revertAllForApp(appId: string): Promise<void> {
    this.ensureLoaded();
    const entry = this.getEntrySnapshot(appId);

    // 1. Close app window if open
    try {
      const { windowManager } = await import('./windowManager.ts');
      if (windowManager.windows.some((w) => w.id === appId)) {
        windowManager.close(appId);
      }
    } catch { /* ignore */ }

    // 2. Revert tracked OS preference baselines
    try {
      await this.revertPreferences(entry.prefBaselines);
    } catch (err) {
      console.warn(`Pref rollback note (${appId}):`, err);
    }

    // 3. Revert filesystem additions, edits, and deletions made by this app
    let touchedFsPaths: string[] = [];
    try {
      const { filesystem } = await import('./filesystem.ts');
      touchedFsPaths = await filesystem.revertAppFileChanges(appId, entry);
    } catch (err) {
      console.warn(`FS rollback note (${appId}):`, err);
    }

    // Clean any Firestore file_versions left for files created by this app
    try {
      const uid = auth?.currentUser?.uid;
      if (db && uid && !isVmSandboxMode()) {
        const createdSet = new Set<string>([
          ...entry.createdPaths.map(normalizePath),
          ...touchedFsPaths.map(normalizePath)
        ]);
        if (createdSet.size > 0) {
          const snap = await getDocs(query(collection(db, 'users', uid, 'file_versions'), where('ownerUid', '==', uid)));
          const deletions: Promise<void>[] = [];
          snap.forEach((d) => {
            const data = d.data() as any;
            const p = normalizePath(String(data?.path || ''));
            if (createdSet.has(p)) {
              deletions.push(deleteDoc(d.ref).catch(() => {}));
            }
          });
          await Promise.all(deletions);
        }
      }
    } catch { /* ignore */ }

    // 4. Clean desktop customizations, notification prefs, drafts, pending queue, and workspace layouts
    try {
      const dState = userCloudSync.getDesktopState();
      const nextIcons = { ...(dState.customIcons || {}) };
      const nextLabels = { ...(dState.customLabels || {}) };
      const nextPositions = { ...(dState.iconPositions || {}) };
      let desktopTouched = false;

      if (Object.prototype.hasOwnProperty.call(nextIcons, appId)) {
        delete nextIcons[appId];
        desktopTouched = true;
      }
      if (Object.prototype.hasOwnProperty.call(nextLabels, appId)) {
        delete nextLabels[appId];
        desktopTouched = true;
      }
      const posKey = `app:${appId}`;
      if (Object.prototype.hasOwnProperty.call(nextPositions, posKey)) {
        delete nextPositions[posKey];
        desktopTouched = true;
      }
      const pinned = (dState.pinnedDesktopApps || []).filter((id) => id !== appId);
      const hiddenDesk = (dState.hiddenDesktopShortcuts || []).filter((id) => id !== appId);
      const hiddenStart = (dState.hiddenStartApps || []).filter((id) => id !== appId);
      if (
        pinned.length !== (dState.pinnedDesktopApps || []).length ||
        hiddenDesk.length !== (dState.hiddenDesktopShortcuts || []).length ||
        hiddenStart.length !== (dState.hiddenStartApps || []).length
      ) {
        desktopTouched = true;
      }
      if (desktopTouched) {
        userCloudSync.updateDesktopState(
          {
            customIcons: nextIcons,
            customLabels: nextLabels,
            iconPositions: nextPositions,
            pinnedDesktopApps: pinned,
            hiddenDesktopShortcuts: hiddenDesk,
            hiddenStartApps: hiddenStart
          },
          true
        );
      }
    } catch { /* ignore */ }

    try {
      const { notifications } = await import('./notifications.ts');
      notifications.removeByAppId?.(appId);
    } catch { /* ignore */ }

    try {
      const drafts = { ...userCloudSync.getAppState<Record<string, any>>('app_drafts', {}) };
      const prefix = `${appId}_`;
      let draftChanged = false;
      for (const k of Object.keys(drafts)) {
        if (k.startsWith(prefix)) {
          delete drafts[k];
          draftChanged = true;
        }
      }
      if (draftChanged) {
        userCloudSync.setAppState('app_drafts', drafts, true);
      }
    } catch { /* ignore */ }

    try {
      const pending = { ...userCloudSync.getAppState<Record<string, string[]>>('app_cloud_pending', {}) };
      if (Object.prototype.hasOwnProperty.call(pending, appId)) {
        delete pending[appId];
        userCloudSync.setAppState('app_cloud_pending', pending, true);
      }
    } catch { /* ignore */ }

    try {
      const { workspaceLayouts } = await import('./workspaceLayouts.ts');
      workspaceLayouts.removeAppFromPresets?.(appId);
    } catch { /* ignore */ }

    // 5. Revoke shared links tracked for this app (or owned by Docs / Whiteboard)
    try {
      const { collabManager } = await import('./collabManager.ts');
      const shareIds = new Set(entry.sharedDocIds);
      if (appId === 'docs' || appId === 'board') {
        const myShares = await collabManager.listMyShares(appId);
        for (const s of myShares) {
          if (s?.shareId) shareIds.add(s.shareId);
        }
      }
      for (const sid of shareIds) {
        await collabManager.revokeShare(sid);
      }
    } catch { /* ignore */ }

    // 6. Remove sticky notes created by this app (e.g. Atlas Voice creating sticky notes)
    if (entry.stickyNoteIds.length > 0) {
      try {
        const { removeSyncedStickyNotesByIds } = await import('../apps/stickyNotesApp.ts');
        await removeSyncedStickyNotesByIds(entry.stickyNoteIds);
      } catch { /* ignore */ }
    }

    // 7. App-specific cleanup
    await this.cleanupAppSpecificData(appId, entry);

    // 8. Clear this app's journal entry and flush cloud sync
    delete this.store[appId];
    this.sessionOversizeModified.delete(appId);
    this.sessionOversizeDeleted.delete(appId);
    this.persist(true);
    try {
      await userCloudSync.syncAllUp(false);
    } catch { /* ignore */ }

    // 9. Refresh desktop UI
    if (typeof window !== 'undefined') {
      (window as any).MashUI?.renderDesktopShortcuts?.();
      (window as any).MashUI?.renderStartMenu?.();
      (window as any).MashUI?.renderDock?.();
      (window as any).MashFilesUI?.refresh?.();
    }
  }

  private async revertPreferences(baselines: Record<string, any>) {
    if (!baselines || Object.keys(baselines).length === 0) return;

    const { settings } = await import('./settings.ts');
    const { soundSystem } = await import('./soundSystem.ts');
    const { notifications } = await import('./notifications.ts');
    const launcherTheme = (window as any).MashLauncherTheme;

    if (Object.prototype.hasOwnProperty.call(baselines, '_nightLight') && launcherTheme) {
      const targetNightLight = Boolean(baselines._nightLight);
      if (Boolean(launcherTheme.nightLightActive) !== targetNightLight) {
        launcherTheme.toggleNightLight?.();
      }
    }

    if (Object.prototype.hasOwnProperty.call(baselines, 'launcherMode')) {
      const mode = baselines.launcherMode === 'win11' || baselines.launcherMode === 'macos' ? baselines.launcherMode : 'default';
      if (launcherTheme?.setLauncher && launcherTheme.currentMode !== mode) {
        launcherTheme.setLauncher(mode);
      }
    }

    if (Object.prototype.hasOwnProperty.call(baselines, 'theme')) {
      settings.applyTheme(String(baselines.theme || 'dark'), true);
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'accentColor')) {
      settings.applyAccentColor(String(baselines.accentColor || '#3b82f6'), true);
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'blurIntensity')) {
      settings.applyBlurIntensity(Number(baselines.blurIntensity ?? 24), true);
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'glassOpacity')) {
      settings.applyGlassOpacity(Number(baselines.glassOpacity ?? 0.78), true);
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'iconSize')) {
      const sz = baselines.iconSize;
      if (sz === 'small' || sz === 'medium' || sz === 'large') {
        settings.applyIconSize(sz, true);
      }
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'windowControlStyle')) {
      const st = baselines.windowControlStyle === 'windows11' ? 'windows11' : 'macos';
      settings.applyWindowControlStyle(st, true);
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'preservedMashosWallpaper')) {
      const pwp = String(baselines.preservedMashosWallpaper || '');
      if (pwp) settings.savePreservedMashosWallpaper(pwp);
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'wallpaper')) {
      const wp = String(baselines.wallpaper || '');
      if (wp) {
        settings.applyWallpaper(wp, { syncCloud: true, markOverride: false });
      }
    }

    if (Object.prototype.hasOwnProperty.call(baselines, 'soundVolume')) {
      soundSystem.setVolume(Number(baselines.soundVolume ?? 0.85), false);
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'soundMuted')) {
      soundSystem.setMuted(Boolean(baselines.soundMuted));
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'soundEffectsEnabled')) {
      soundSystem.setSoundEffectsEnabled(Boolean(baselines.soundEffectsEnabled));
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'dnd')) {
      notifications.setDnd(Boolean(baselines.dnd));
    }
    if (Object.prototype.hasOwnProperty.call(baselines, 'atlasVoiceEnabled')) {
      userCloudSync.updatePreferences({ atlasVoiceEnabled: Boolean(baselines.atlasVoiceEnabled) }, true);
    }
  }

  private async cleanupAppSpecificData(appId: string, entry: AppChangeJournalEntry) {
    if (appId === 'atlas') {
      try {
        userCloudSync.setAtlasChatMessages([], true);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('mashos_atlas_reset'));
        }
      } catch { /* ignore */ }

      try {
        const { atlasMemory } = await import('./atlasVoice.ts');
        atlasMemory.clearAll?.();
      } catch { /* ignore */ }

      try {
        const uid = auth?.currentUser?.uid;
        if (db && uid && !isVmSandboxMode()) {
          await setDoc(doc(db, 'users', uid, 'app_atlas', 'memories'), {
            ownerUid: uid,
            memories: [],
            updatedAt: Date.now()
          });
        }
      } catch { /* ignore */ }

      try {
        const curDefs = userCloudSync.getAppState<Record<string, any>>('widget_defaults', {});
        const nextDeleted = Array.isArray(curDefs?.deletedIds)
          ? curDefs.deletedIds.filter((id: any) => id !== 'widget_atlas_quick_chat')
          : [];
        userCloudSync.setAppState(
          'widget_defaults',
          {
            ...curDefs,
            atlasQuickChatSeeded: false,
            atlasQuickChatDismissed: false,
            deletedIds: nextDeleted
          },
          true
        );
      } catch { /* ignore */ }

      try {
        userCloudSync.updatePreferences({ atlasVoiceEnabled: true }, true);
      } catch { /* ignore */ }

      try {
        const { desktopWidgetManager } = await import('./widgetManager.ts');
        desktopWidgetManager.syncAtlasWidgetLifecycle(false);
      } catch { /* ignore */ }
      return;
    }

    if (appId === 'widgets_store') {
      try {
        const { desktopWidgetManager } = await import('./widgetManager.ts');
        desktopWidgetManager.uninstallAllForStoreApp(entry.widgetEngineBaseline || null);
      } catch { /* ignore */ }
      return;
    }

    if (appId === 'board' || appId === 'imageeditor' || appId === 'converter') {
      try {
        const { listUserCloudProjects, deleteUserCloudProject } = await import('./appCloudStore.ts');
        const projects = await listUserCloudProjects(appId);
        for (const p of projects) {
          if (p?.id) {
            await deleteUserCloudProject(appId, p.id);
          }
        }
      } catch { /* ignore */ }
      return;
    }

    if (appId === 'docs') {
      userCloudSync.setAppState('docs_draft', { title: '', html: '' }, true);
      return;
    }

    if (appId === 'chat') {
      userCloudSync.setAppState('chat_tombstones', { ids: [] }, true);
      return;
    }

    if (appId === 'snake') {
      userCloudSync.setAppState('snake', { highScore: 0 }, true);
    }
  }
}

export const appChangeTracker = new AppChangeTrackerService();
(window as any).AppChangeTracker = appChangeTracker;
