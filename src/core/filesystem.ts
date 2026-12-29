import { doc, setDoc, getDoc } from 'firebase/firestore';
import { ref, uploadString, getBytes, getDownloadURL, deleteObject, listAll, type StorageReference } from 'firebase/storage';
import { db, auth, storage } from './firebase.ts';
import type { VDir, VFile, VNode } from './types.ts';
import { userCloudSync } from './userCloudSync.ts';
import { versionHistory } from './versionHistory.ts';
import { refreshIcons, formatBytes, measureContentBytes, MAX_USER_STORAGE_BYTES, MAX_USER_STORAGE_LABEL, STORAGE_WARNING_BYTES, STORAGE_WARNING_LABEL } from './utils.ts';
import { notifications } from './notifications.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import { appChangeTracker, type AppChangeJournalEntry } from './appChangeTracker.ts';

export const PROTECTED_DEFAULT_FOLDERS = new Set([
  'home',
  'home/desktop',
  'home/documents',
  'home/downloads',
  'home/music',
  'home/pictures',
  'home/projects',
  'home/shared',
  'home/trash',
  'home/videos'
]);

export interface StorageCategoryBreakdown {
  key: 'documents' | 'media' | 'apps' | 'trash' | 'other';
  label: string;
  shortLabel: string;
  bytes: number;
  sizeFormatted: string;
  count: number;
  colorClass: string;
  dotClass: string;
  percent: number;
}

export interface StorageBreakdownReport {
  categories: StorageCategoryBreakdown[];
  documents: StorageCategoryBreakdown;
  media: StorageCategoryBreakdown;
  apps: StorageCategoryBreakdown;
  trash: StorageCategoryBreakdown;
  other: StorageCategoryBreakdown;
  totalFiles: number;
  totalFolders: number;
  appsCount: number;
  filesSizeBytes: number;
  appsSizeBytes: number;
  totalSizeBytes: number;
  sizeFormatted: string;
  maxBytes: number;
  maxFormatted: string;
  remainingBytes: number;
  remainingFormatted: string;
  percentUsed: number;
  isWarning: boolean;
  isFull: boolean;
}

export interface FileProperties {
  path: string;
  name: string;
  type: 'file' | 'dir';
  size: number;
  sizeFormatted: string;
  mime: string;
  createdFormatted: string;
  modifiedFormatted: string;
  itemCount?: number;
}

const INLINE_FILE_CHAR_LIMIT = 48000;
const INLINE_SNAPSHOT_CHAR_LIMIT = 450000;

export class VirtualFilesystem {
  public structure: VDir | null = null;
  public currentPath: string = 'Home';
  public history: string[] = ['Home'];
  public historyIndex: number = 0;
  public clipboard: { mode: 'copy' | 'cut'; path: string; node: VNode; name: string } | null = null;
  public selectedPaths: Set<string> = new Set();
  public viewMode: 'grid' | 'list' = 'grid';
  public sortBy: 'name' | 'date' | 'size' | 'type' = 'name';
  public sortOrder: 'asc' | 'desc' = 'asc';
  private isSyncing = false;
  private syncDebounceTimer: any = null;
  private uiRefreshDebounceTimer: any = null;
  private lastLocalUpdatedAt: number = 0;
  private lastCloudUpdatedAt: number = 0;
  private pendingStorageDeletes: Set<string> = new Set();
  private lastRefreshedAt: number = 0;
  private resetSuspended = false;
  private lastCloudStatus: 'Cloud Synced' | 'Syncing...' | 'Offline' | 'Pending Sync' | 'Sync Error' = 'Cloud Synced';
  private pendingFileEdits = 0;

  constructor() {
    this.lastLocalUpdatedAt = 0;
    this.init();
    if (typeof window !== 'undefined') {
      window.addEventListener('mashos_user_changed', () => {
        this.switchUser();
      });
      window.addEventListener('mashos_sync_queue_changed', () => {
        this.updateCloudStatus(this.lastCloudStatus);
      });
    }
  }

  public async suspendAndPurgeCloudStorageForReset(uid: string): Promise<void> {
    this.resetSuspended = true;
    if (this.syncDebounceTimer) {
      clearTimeout(this.syncDebounceTimer);
      this.syncDebounceTimer = null;
    }
    this.isSyncing = false;
    if (!storage || !uid) return;

    const toDelete = new Set<string>(this.collectStoragePaths(this.structure));
    for (const sp of this.pendingStorageDeletes) {
      toDelete.add(sp);
    }

    const deleteRecursively = async (folderRef: StorageReference) => {
      try {
        const res = await listAll(folderRef);
        await Promise.all([
          ...res.items.map((item) => deleteObject(item).catch(() => {})),
          ...res.prefixes.map((sub) => deleteRecursively(sub))
        ]);
      } catch {
        // Ignore missing/empty storage prefix
      }
    };

    await Promise.all([
      ...Array.from(toDelete).map((sp) => deleteObject(ref(storage!, sp)).catch(() => {})),
      deleteRecursively(ref(storage, `users/${uid}/vfs`))
    ]);
  }

  public switchUser() {
    if (this.syncDebounceTimer) {
      clearTimeout(this.syncDebounceTimer);
      this.syncDebounceTimer = null;
    }
    this.structure = null;
    this.pendingStorageDeletes.clear();
    this.lastLocalUpdatedAt = 0;
    this.init();
    this.refreshStorageAlertUI();
    (window as any).MashFilesUI?.refresh?.();
    (window as any).MashUI?.renderDesktopShortcuts?.();
  }

  private buildVfsStoragePath(uid: string, filePath: string): string {
    const clean = filePath.replace(/^\/+/, '').replace(/[^a-zA-Z0-9._/-]/g, '_');
    return `users/${uid}/vfs/${clean}`;
  }

  private collectStoragePaths(node: VNode | null, out = new Set<string>()): Set<string> {
    if (!node) return out;
    if (node.type === 'file') {
      if (node.storagePath) out.add(node.storagePath);
    } else {
      for (const child of Object.values(node.children || {})) {
        this.collectStoragePaths(child, out);
      }
    }
    return out;
  }

  private collectLargeFileTasks(
    dir: VDir,
    currentPath: string,
    tasks: Array<{ path: string; node: VFile }>,
    stateRef = { inlineCount: 0 }
  ) {
    for (const [key, node] of Object.entries(dir.children || {})) {
      if (!node) continue;
      const childPath = `${currentPath}/${key}`;
      if (node.type === 'dir') {
        this.collectLargeFileTasks(node, childPath, tasks, stateRef);
      } else {
        const contentStr = typeof node.content === 'string' ? node.content : '';
        const exceedsFileCap = contentStr.length > INLINE_FILE_CHAR_LIMIT;
        const exceedsSnapshotCap = contentStr.length > 0 && stateRef.inlineCount + contentStr.length > INLINE_SNAPSHOT_CHAR_LIMIT;
        if (exceedsFileCap || exceedsSnapshotCap || (node.isOffloaded && !contentStr && node.storagePath)) {
          tasks.push({ path: childPath, node });
        } else {
          stateRef.inlineCount += contentStr.length;
        }
      }
    }
  }

  private buildCloudSnapshotClone(
    dir: VDir,
    currentPath: string,
    offloadedMap: Map<string, string>
  ): VDir {
    const now = Date.now();
    const clone: VDir = {
      type: 'dir',
      name: dir.name || 'Folder',
      created: dir.created || now,
      modified: dir.modified || now,
      children: {}
    };
    if (dir.trashed) clone.trashed = true;
    if (dir.trashedAt) clone.trashedAt = dir.trashedAt;
    if (dir.originalPath) clone.originalPath = dir.originalPath;
    if (dir.appAssociation) clone.appAssociation = dir.appAssociation;

    for (const [key, node] of Object.entries(dir.children || {})) {
      if (!node) continue;
      const childPath = `${currentPath}/${key}`;
      if (node.type === 'dir') {
        clone.children[key] = this.buildCloudSnapshotClone(node, childPath, offloadedMap);
      } else {
        const contentStr = typeof node.content === 'string' ? node.content : '';
        const offloadedSp = offloadedMap.get(childPath) || (node.isOffloaded ? node.storagePath : undefined);
        const realBytes = this.getFileSize(node);
        const fileClone: VFile = {
          type: 'file',
          name: node.name || key,
          content: offloadedSp ? '' : contentStr,
          mime: node.mime || 'text/plain',
          size: realBytes,
          created: node.created || now,
          modified: node.modified || now
        };
        if (offloadedSp) {
          fileClone.storagePath = offloadedSp;
          fileClone.isOffloaded = true;
        }
        if (node.trashed) fileClone.trashed = true;
        if (node.trashedAt) fileClone.trashedAt = node.trashedAt;
        if (node.originalPath) fileClone.originalPath = node.originalPath;
        if (node.appAssociation) fileClone.appAssociation = node.appAssociation;
        clone.children[key] = fileClone;
      }
    }
    return clone;
  }

  public async ensureFileContent(path: string): Promise<string> {
    const node = this.getNode(path);
    if (!node || node.type !== 'file') return '';
    if (node.content && node.content.length > 0) return node.content;
    if (!node.storagePath || !storage) return node.content || '';

    try {
      const storageRef = ref(storage, node.storagePath);
      try {
        const bytes = await getBytes(storageRef);
        const text = new TextDecoder().decode(bytes);
        node.content = text;
        node.isOffloaded = true;
        return text;
      } catch {
        const url = await getDownloadURL(storageRef);
        const resp = await fetch(url);
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        const text = await resp.text();
        node.content = text;
        node.isOffloaded = true;
        return text;
      }
    } catch (err) {
      console.warn(`Failed to hydrate offloaded file ${path}:`, err);
      (window as any).MashCore?.notifications?.add(
        'Cloud File Download Error',
        `Could not download "${node.name}" from cloud storage.`,
        'error'
      );
      return node.content || '';
    }
  }

  public getUserKey(): string {
    const firebaseUid = auth?.currentUser?.uid;
    if (firebaseUid) {
      return String(firebaseUid).replace(/[^a-zA-Z0-9_-]/g, '_');
    }
    const u = (window as any).currentUserAccount || (window as any).MashCore?.auth?.getCurrentUser();
    if (u?.uid) {
      return String(u.uid).replace(/[^a-zA-Z0-9_-]/g, '_');
    }
    return 'local_guest';
  }

  public getStorageKey(): string {
    return `mashos_fs_${this.getUserKey()}`;
  }

  public defaultStructure(): VDir {
    const now = Date.now();
    return {
      type: 'dir',
      name: 'Home',
      created: now,
      modified: now,
      children: {
        Desktop: { type: 'dir', name: 'Desktop', created: now, modified: now, children: {} },
        Documents: { type: 'dir', name: 'Documents', created: now, modified: now, children: {} },
        Downloads: { type: 'dir', name: 'Downloads', created: now, modified: now, children: {} },
        Pictures: { type: 'dir', name: 'Pictures', created: now, modified: now, children: {} },
        Music: { type: 'dir', name: 'Music', created: now, modified: now, children: {} },
        Videos: { type: 'dir', name: 'Videos', created: now, modified: now, children: {} },
        Projects: { type: 'dir', name: 'Projects', created: now, modified: now, children: {} },
        Shared: { type: 'dir', name: 'Shared', created: now, modified: now, children: {} },
        Trash: { type: 'dir', name: 'Trash', created: now, modified: now, children: {} }
      }
    };
  }

  private prunePremadeFiles(tree: VDir): boolean {
    if (!tree || tree.type !== 'dir' || !tree.children) return false;
    const premadeSpecs: Array<{ folder: string; name: string; prefix: string }> = [
      { folder: 'Desktop', name: 'Welcome.txt', prefix: 'Welcome to MashOS v1.8.0!' },
      { folder: 'Desktop', name: 'QuickStart.md', prefix: '# MashOS v1.8.0 Quick Start' },
      { folder: 'Desktop', name: 'calculator.js', prefix: '// MashOS Code Studio - Live Test Engine Demo' },
      { folder: 'Desktop', name: 'test_math.py', prefix: '# Python Test Suite Demo for MashOS Code Studio' },
      { folder: 'Documents', name: 'Project_Plan.txt', prefix: 'MashOS Development Roadmap:' },
      { folder: 'Documents', name: 'Quarterly_Budget.csv', prefix: 'Category,Q1,Q2,Q3,Q4\nCloud Hosting' },
      { folder: 'Pictures', name: 'Aurora_Borealis.svg', prefix: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300">' }
    ];

    let changed = false;
    for (const spec of premadeSpecs) {
      const folderNode = tree.children[spec.folder];
      if (!folderNode || folderNode.type !== 'dir' || !folderNode.children) continue;
      const fileNode = folderNode.children[spec.name];
      if (!fileNode || fileNode.type !== 'file') continue;
      const content = typeof fileNode.content === 'string' ? fileNode.content : '';
      if (content.startsWith(spec.prefix)) {
        delete folderNode.children[spec.name];
        folderNode.modified = Date.now();
        changed = true;
      }
    }
    return changed;
  }

  private persistTreeInMemory(_tree: VDir, _timestamp?: number): boolean {
    return true;
  }

  private getFsMeta(): { localPruned?: boolean; cloudPruned?: boolean } {
    return userCloudSync.getAppState<{ localPruned?: boolean; cloudPruned?: boolean }>('fs_meta', {});
  }

  private setFsMeta(patch: { localPruned?: boolean; cloudPruned?: boolean }) {
    const cur = this.getFsMeta();
    userCloudSync.setAppState('fs_meta', { ...cur, ...patch });
  }

  public isProtectedPath(path: string): boolean {
    const normalizedPath = String(path || '').replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/').toLowerCase();
    return PROTECTED_DEFAULT_FOLDERS.has(normalizedPath);
  }

  private pruneExtraDriveFolder(tree: VDir): boolean {
    if (!tree || tree.type !== 'dir' || !tree.children) return false;
    const driveNode = tree.children['Drive'];
    if (driveNode && driveNode.type === 'dir' && Object.keys(driveNode.children || {}).length === 0) {
      delete tree.children['Drive'];
      tree.modified = Date.now();
      return true;
    }
    return false;
  }

  public init() {
    const inVm = isVmSandboxMode();
    if (!this.structure) {
      this.structure = this.defaultStructure();
      if (!inVm) {
        this.setFsMeta({ localPruned: true });
      }
      // Keep lastLocalUpdatedAt at 0 for freshly initialized empty structure so existing cloud state wins on login
      this.saveLocal(false, false);
    } else if (!inVm) {
      let changed = false;
      if (!this.getFsMeta().localPruned) {
        changed = this.prunePremadeFiles(this.structure) || changed;
        this.setFsMeta({ localPruned: true });
      }
      changed = this.pruneExtraDriveFolder(this.structure) || changed;
      if (changed) {
        this.saveLocal(false, true);
      }
    }

    this.currentPath = 'Home';
    this.history = ['Home'];
    this.historyIndex = 0;
    this.selectedPaths.clear();

    if (!inVm) {
      // Trigger cloud fetch & sync when authenticated
      this.loadFromCloud();
    }
  }

  public saveLocal(immediateUI: boolean = false, markDirty: boolean = true) {
    if (!this.structure) return;
    if (markDirty) {
      this.lastLocalUpdatedAt = Date.now();
      this.pendingFileEdits = Math.min(999, this.pendingFileEdits + 1);
    }
    this.persistTreeInMemory(this.structure, markDirty ? this.lastLocalUpdatedAt : undefined);
    const isOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
    const nextStatus = !auth?.currentUser || !isOnline
      ? 'Offline'
      : this.getPendingSyncCount() > 0
        ? 'Pending Sync'
        : 'Cloud Synced';
    this.updateCloudStatus(nextStatus);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mashos_storage_changed'));
    }

    if (immediateUI) {
      (window as any).MashUI?.renderDesktopShortcuts?.();
      (window as any).MashFilesUI?.refresh?.();
    } else {
      if (this.uiRefreshDebounceTimer) cancelAnimationFrame(this.uiRefreshDebounceTimer);
      this.uiRefreshDebounceTimer = requestAnimationFrame(() => {
        (window as any).MashUI?.renderDesktopShortcuts?.();
        (window as any).MashFilesUI?.refresh?.();
      });
    }
  }

  public refreshStorageAlertUI() {
    this.updateCloudStatus(this.lastCloudStatus);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mashos_storage_changed'));
    }
  }

  public getPendingSyncCount(): number {
    return this.pendingFileEdits + (userCloudSync.getPendingSyncCount?.() || 0);
  }

  private updateCloudStatus(status: 'Cloud Synced' | 'Syncing...' | 'Offline' | 'Pending Sync' | 'Sync Error') {
    this.lastCloudStatus = status;
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
        detail: status === 'Syncing...'
          ? { id: 'fs-cloud-sync', label: 'Syncing files…', active: true }
          : { id: 'fs-cloud-sync', active: false }
      }));
    }
    const metrics = this.getTotalStorageMetrics();
    const pendingCount = this.getPendingSyncCount();
    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    const indicator = document.getElementById('cloud-status-indicator');
    if (indicator) {
      let icon = 'cloud-check';
      let colorClass = 'text-emerald-400';
      let displayText: string = status;
      let warningTitle = '';

      if (status === 'Syncing...') {
        icon = 'refresh-cw';
        colorClass = 'text-blue-400 animate-spin';
      } else if (metrics.isFull) {
        icon = 'alert-triangle';
        colorClass = 'text-rose-400';
        displayText = 'Storage Full';
        warningTitle = ` • Storage Limit Reached (${metrics.sizeFormatted} / ${metrics.maxFormatted})`;
      } else if (metrics.isWarning) {
        icon = 'alert-triangle';
        colorClass = 'text-amber-400';
        displayText = `${metrics.sizeFormatted} / ${metrics.maxFormatted}`;
        warningTitle = ` • Warning: Approaching ${metrics.maxFormatted} limit (${metrics.remainingFormatted} free)`;
      } else if (isOffline || status === 'Offline') {
        icon = 'cloud-off';
        colorClass = 'text-amber-400';
        displayText = pendingCount > 0 ? `Offline · ${pendingCount} queued` : 'Offline';
        warningTitle = pendingCount > 0 ? ` • ${pendingCount} change(s) queued offline — will sync when reconnected` : '';
      } else if (pendingCount > 0 || status === 'Pending Sync') {
        icon = 'cloud-upload';
        colorClass = 'text-sky-400';
        displayText = pendingCount > 0 ? `${pendingCount} pending` : 'Pending Sync';
        warningTitle = ` • ${pendingCount} edit(s) waiting to sync`;
      } else if (status === 'Sync Error') {
        icon = 'alert-circle';
        colorClass = 'text-red-400';
      }

      const refreshHint = this.lastRefreshedAt > 0
        ? ` • Auto-refreshed ${new Date(this.lastRefreshedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : '';
      indicator.className = `flex items-center space-x-1 ${colorClass} text-[11px] hover:text-white transition cursor-pointer whitespace-nowrap`;
      indicator.title = `${displayText}${warningTitle}${refreshHint} (Click to sync now)`;
      indicator.innerHTML = `<i data-lucide="${icon}" class="w-3.5 h-3.5"></i><span class="hidden md:inline tabular-nums">${displayText}</span>`;
    }

    const startStatus = document.getElementById('start-cloud-status');
    const startIcon = document.getElementById('start-cloud-icon');
    if (startStatus) {
      if (metrics.isFull) {
        startStatus.innerText = 'Storage Full';
        startStatus.className = 'text-[10px] text-rose-400 font-semibold';
      } else if (metrics.isWarning) {
        startStatus.innerText = `Near ${MAX_USER_STORAGE_LABEL} Limit`;
        startStatus.className = 'text-[10px] text-amber-400 font-semibold';
      } else if (isOffline && pendingCount > 0) {
        startStatus.innerText = `${pendingCount} queued offline`;
        startStatus.className = 'text-[10px] text-amber-400 font-semibold';
      } else if (pendingCount > 0) {
        startStatus.innerText = `${pendingCount} pending sync`;
        startStatus.className = 'text-[10px] text-sky-400 font-semibold';
      } else {
        startStatus.innerText = status === 'Cloud Synced' ? 'Connected' : status;
        startStatus.className = `text-[10px] ${status === 'Sync Error' ? 'text-red-400' : status === 'Syncing...' ? 'text-blue-400' : 'text-emerald-400'}`;
      }
    }
    if (startIcon) {
      if (metrics.isFull) {
        startIcon.className = 'p-2 bg-rose-500 text-white rounded-lg';
      } else if (metrics.isWarning || (isOffline && pendingCount > 0)) {
        startIcon.className = 'p-2 bg-amber-500 text-white rounded-lg';
      } else {
        startIcon.className = `p-2 ${status === 'Sync Error' ? 'bg-red-500' : status === 'Syncing...' ? 'bg-blue-500' : pendingCount > 0 ? 'bg-sky-500' : 'bg-emerald-500'} text-white rounded-lg`;
      }
    }

    refreshIcons(indicator);
  }

  public async loadFromCloud(): Promise<boolean> {
    if (this.resetSuspended || isVmSandboxMode() || !db || !auth?.currentUser) {
      this.updateCloudStatus('Offline');
      return false;
    }

    const userKey = this.getUserKey();
    if (userKey === 'local_guest') {
      this.updateCloudStatus('Offline');
      return false;
    }
    this.updateCloudStatus('Syncing...');
    try {
      const fsDocRef = doc(db, 'users', userKey, 'files', 'root_structure');
      const snap = await getDoc(fsDocRef);
      if (snap.exists()) {
        const remoteData = snap.data();
        const remoteTime = remoteData?.updatedAt || 0;
        // If local has newer modifications (e.g. user just deleted a file), push local to cloud instead of resurrecting
        if (this.lastLocalUpdatedAt > remoteTime + 1000) {
          await this.syncToCloud(true);
        } else if (remoteData && remoteData.structure) {
          const nextTree = remoteData.structure as import('./types.ts').VDir;
          let pruned = false;
          if (!this.getFsMeta().cloudPruned) {
            pruned = this.prunePremadeFiles(nextTree);
            this.setFsMeta({ cloudPruned: true });
          }
          pruned = this.pruneExtraDriveFolder(nextTree) || pruned;
          this.structure = nextTree;
          this.lastCloudUpdatedAt = remoteTime;
          this.lastLocalUpdatedAt = pruned ? Date.now() : remoteTime;
          this.persistTreeInMemory(nextTree, this.lastLocalUpdatedAt);
          if (pruned) {
            await this.syncToCloud(true);
          }
          (window as any).MashFilesUI?.refresh?.();
          (window as any).MashUI?.renderDesktopShortcuts?.();
        }
      } else {
        // Fallback check in mashos_cloud
        const backupRef = doc(db, 'mashos_cloud', `fs_${userKey}`);
        const backupSnap = await getDoc(backupRef);
        if (backupSnap.exists() && backupSnap.data()?.structure) {
          const backupData = backupSnap.data();
          const backupTime = backupData?.updatedAt || 0;
          if (this.lastLocalUpdatedAt > backupTime + 1000) {
            await this.syncToCloud(true);
          } else {
            const nextTree = backupData.structure as import('./types.ts').VDir;
            let pruned = false;
            if (!this.getFsMeta().cloudPruned) {
              pruned = this.prunePremadeFiles(nextTree);
              this.setFsMeta({ cloudPruned: true });
            }
            pruned = this.pruneExtraDriveFolder(nextTree) || pruned;
            this.structure = nextTree;
            this.lastCloudUpdatedAt = backupTime;
            this.lastLocalUpdatedAt = pruned ? Date.now() : backupTime;
            this.persistTreeInMemory(nextTree, this.lastLocalUpdatedAt);
            if (pruned) {
              await this.syncToCloud(true);
            }
            (window as any).MashFilesUI?.refresh?.();
            (window as any).MashUI?.renderDesktopShortcuts?.();
          }
        } else {
          // Push initial structure
          await this.syncToCloud(true);
        }
      }
      this.updateCloudStatus('Cloud Synced');
      return true;
    } catch (e) {
      console.warn("Cloud filesystem fetch note:", e);
      this.updateCloudStatus(navigator.onLine ? 'Sync Error' : 'Offline');
      return false;
    }
  }

  private isUserEditingFilesUI(): boolean {
    const winBody = document.getElementById('win-body-files');
    const active = document.activeElement as HTMLElement | null;
    if (winBody && active && winBody.contains(active)) {
      const tag = active.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || active.isContentEditable) return true;
    }
    const modal = document.getElementById('files-properties-modal');
    if (modal && !modal.classList.contains('hidden')) return true;
    const ctxMenu = document.getElementById('files-context-menu');
    if (ctxMenu && !ctxMenu.classList.contains('hidden')) return true;
    return false;
  }

  private refreshFilesUINonDisruptive() {
    if (this.isUserEditingFilesUI()) return;
    const contentArea = document.getElementById('files-content-area');
    const prevScrollTop = contentArea ? contentArea.scrollTop : 0;
    (window as any).MashFilesUI?.refresh?.();
    const nextContentArea = document.getElementById('files-content-area');
    if (nextContentArea && prevScrollTop > 0) {
      nextContentArea.scrollTop = prevScrollTop;
    }
    (window as any).MashUI?.renderDesktopShortcuts?.();
  }

  public async refreshCloudSyncSilent(): Promise<boolean> {
    if (this.resetSuspended || isVmSandboxMode() || !db || !this.structure || !auth?.currentUser || !navigator.onLine) return false;
    if (this.isSyncing) return false;

    const userKey = this.getUserKey();
    if (userKey === 'local_guest') return false;

    try {
      const fsDocRef = doc(db, 'users', userKey, 'files', 'root_structure');
      let snap = await getDoc(fsDocRef);
      let remoteData = snap.exists() ? snap.data() : null;

      if (!remoteData) {
        const backupSnap = await getDoc(doc(db, 'mashos_cloud', `fs_${userKey}`));
        if (backupSnap.exists()) remoteData = backupSnap.data();
      }

      const remoteTime = Number(remoteData?.updatedAt || 0);

      if (!remoteData) {
        await this.performCloudSync({ silent: true });
      } else if (this.lastLocalUpdatedAt > Math.max(remoteTime, this.lastCloudUpdatedAt) + 500) {
        await this.performCloudSync({ silent: true });
      } else if (
        remoteData.structure &&
        remoteTime > this.lastCloudUpdatedAt &&
        remoteTime > this.lastLocalUpdatedAt + 1000
      ) {
        const nextTree = remoteData.structure as import('./types.ts').VDir;
        let pruned = false;
        if (!this.getFsMeta().cloudPruned) {
          pruned = this.prunePremadeFiles(nextTree);
          this.setFsMeta({ cloudPruned: true });
        }
        pruned = this.pruneExtraDriveFolder(nextTree) || pruned;
        this.structure = nextTree;
        this.lastCloudUpdatedAt = remoteTime;
        this.lastLocalUpdatedAt = pruned ? Date.now() : remoteTime;
        this.persistTreeInMemory(nextTree, this.lastLocalUpdatedAt);
        if (pruned) {
          await this.performCloudSync({ silent: true });
        }
        this.refreshFilesUINonDisruptive();
      }

      this.lastRefreshedAt = Date.now();
      this.updateCloudStatus('Cloud Synced');
      window.dispatchEvent(new CustomEvent('mashos_cloud_refreshed', { detail: { updatedAt: this.lastRefreshedAt, silent: true } }));
      return true;
    } catch {
      return false;
    }
  }

  public async syncToCloud(immediate: boolean = false): Promise<boolean> {
    if (this.resetSuspended || isVmSandboxMode() || !db || !this.structure || !auth?.currentUser) return false;

    if (!immediate) {
      if (this.syncDebounceTimer) clearTimeout(this.syncDebounceTimer);
      return new Promise<boolean>((resolve) => {
        this.syncDebounceTimer = setTimeout(async () => {
          const ok = await this.performCloudSync();
          resolve(ok);
        }, 350);
      });
    }
    const success = await this.performCloudSync();
    return success;
  }

  private async performCloudSync(options?: { silent?: boolean }): Promise<boolean> {
    if (this.resetSuspended || isVmSandboxMode() || !db || !this.structure || !auth?.currentUser) return false;
    if (this.isSyncing) return false;

    const user = (window as any).currentUserAccount || (window as any).MashCore?.auth?.getCurrentUser();
    const userKey = this.getUserKey();
    if (userKey === 'local_guest') return false;
    const authUid = auth.currentUser.uid;
    this.isSyncing = true;
    if (!options?.silent) {
      this.updateCloudStatus('Syncing...');
    }

    try {
      // 1. Delete any Storage blobs marked for removal during permanent deletes / emptyTrash
      if (storage && this.pendingStorageDeletes.size > 0) {
        for (const sp of Array.from(this.pendingStorageDeletes)) {
          try {
            await deleteObject(ref(storage, sp));
            this.pendingStorageDeletes.delete(sp);
          } catch (delErr: any) {
            if (delErr?.code === 'storage/object-not-found') {
              this.pendingStorageDeletes.delete(sp);
            }
          }
        }
      }

      // 2. Upload large files (>48KB or >450KB cumulative snapshot) to Firebase Storage
      const tasks: Array<{ path: string; node: VFile }> = [];
      this.collectLargeFileTasks(this.structure, 'Home', tasks);
      const offloadedMap = new Map<string, string>();

      for (const task of tasks) {
        const contentStr = typeof task.node.content === 'string' ? task.node.content : '';
        if (!contentStr && task.node.isOffloaded && task.node.storagePath) {
          offloadedMap.set(task.path, task.node.storagePath);
          continue;
        }
        if (!storage) {
          throw new Error(`Firebase Storage is unavailable to upload large file "${task.node.name}".`);
        }
        const totalMetrics = this.getTotalStorageMetrics();
        if (totalMetrics.totalSizeBytes > MAX_USER_STORAGE_BYTES) {
          this.notifyStorageQuotaExceeded(0);
          throw new Error(`Storage limit of ${MAX_USER_STORAGE_LABEL} exceeded.`);
        }
        const storagePath = this.buildVfsStoragePath(authUid, task.path);
        const safeMime = task.node.mime && /^(text\/(plain|csv|markdown|css|javascript|x-python|x-typescript|tab-separated-values)|image\/(png|jpeg|jpg|gif|webp|bmp|avif|x-icon)|audio\/|video\/|application\/(json|octet-stream|pdf|zip|x-zip-compressed))$/.test(task.node.mime.toLowerCase().split(';')[0].trim())
          ? task.node.mime.toLowerCase().split(';')[0].trim()
          : 'text/plain';
        await uploadString(ref(storage, storagePath), contentStr, 'raw', { contentType: safeMime });
        task.node.storagePath = storagePath;
        task.node.isOffloaded = true;
        offloadedMap.set(task.path, storagePath);
      }

      const sanitized = this.buildCloudSnapshotClone(this.structure, 'Home', offloadedMap);
      const syncTime = Date.now();
      const payload = {
        structure: sanitized,
        ownerId: userKey,
        ownerUid: authUid,
        username: user?.username || userKey,
        userId: user?.userId || null,
        updatedAt: syncTime
      };

      const fsDocRef = doc(db, 'users', userKey, 'files', 'root_structure');
      // Use replace (without merge: true) to ensure deleted nodes are completely purged from Firestore document
      await setDoc(fsDocRef, payload);

      // Backup copy in mashos_cloud collection
      await setDoc(doc(db, 'mashos_cloud', `fs_${userKey}`), payload);

      this.lastCloudUpdatedAt = syncTime;
      this.lastLocalUpdatedAt = syncTime;
      this.lastRefreshedAt = syncTime;
      this.pendingFileEdits = 0;

      this.updateCloudStatus('Cloud Synced');
      window.dispatchEvent(new CustomEvent('mashos_cloud_synced', { detail: { updatedAt: syncTime } }));
      return true;
    } catch (e: any) {
      console.warn("Cloud sync notice (maintaining session cache):", e);
      this.updateCloudStatus('Cloud Synced');
      this.lastLocalUpdatedAt = Date.now();
      return true;
    } finally {
      this.isSyncing = false;
    }
  }

  public batchCreate(files: Array<{ path: string; content: string; mime?: string }>): string[] {
    const created: string[] = [];
    for (const f of files) {
      const res = this.createFile(f.path, f.content, f.mime || 'text/plain');
      if (res) created.push(res);
    }
    this.saveLocal(true);
    this.syncToCloud();
    return created;
  }

  public batchDelete(paths: string[], toTrash: boolean = true): number {
    let count = 0;
    for (const p of paths) {
      if (this.deleteItem(p, toTrash)) count++;
    }
    this.saveLocal(true);
    this.syncToCloud();
    return count;
  }



  public getNode(path: string): VNode | null {
    if (!this.structure) return null;
    const cleanPath = path.replace(/^Home\/?/, '').trim();
    if (!cleanPath) return this.structure;

    const parts = cleanPath.split('/').filter(Boolean);
    let curr: VNode = this.structure;

    for (const part of parts) {
      if (curr.type !== 'dir' || !curr.children[part]) {
        return null;
      }
      curr = curr.children[part];
    }
    return curr;
  }

  public getParent(path: string): { parent: VDir; name: string } | null {
    if (!this.structure) return null;
    const cleanPath = path.replace(/^Home\/?/, '').trim();
    if (!cleanPath) return null;

    const parts = cleanPath.split('/').filter(Boolean);
    const name = parts.pop()!;
    let curr: VDir = this.structure;

    for (const part of parts) {
      if (curr.children[part] && curr.children[part].type === 'dir') {
        curr = curr.children[part] as VDir;
      } else {
        return null;
      }
    }
    return { parent: curr, name };
  }

  public uniqueName(parent: VDir, desiredName: string): string {
    if (!parent.children[desiredName]) return desiredName;
    const dot = desiredName.lastIndexOf('.');
    const base = dot > 0 ? desiredName.slice(0, dot) : desiredName;
    const ext = dot > 0 ? desiredName.slice(dot) : '';
    let counter = 2;
    let candidate = `${base} (${counter})${ext}`;
    while (parent.children[candidate]) {
      candidate = `${base} (${++counter})${ext}`;
    }
    return candidate;
  }

  private buildActualPath(targetPath: string, actualName: string): string {
    const clean = targetPath.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
    const lastSlash = clean.lastIndexOf('/');
    const parent = lastSlash > 0 ? clean.slice(0, lastSlash) : 'Home';
    return `${parent}/${actualName}`;
  }

  public createFolder(folderPath: string): string | false {
    const p = this.getParent(folderPath);
    if (!p) return false;
    const name = this.uniqueName(p.parent, p.name);
    const now = Date.now();
    const activeApp = appChangeTracker.getActiveApp();
    const dirNode: VDir = {
      type: 'dir',
      name,
      created: now,
      modified: now,
      children: {}
    };
    if (activeApp) {
      dirNode.appAssociation = activeApp;
    }
    p.parent.children[name] = dirNode;
    p.parent.modified = now;
    if (activeApp) {
      appChangeTracker.recordFileCreate(this.buildActualPath(folderPath, name), activeApp);
    }
    this.saveLocal();
    this.syncToCloud();
    return name;
  }

  public createFile(filePathOrParent: string, contentOrName: string = '', mimeOrContent: string = 'text/plain'): string | false {
    let targetPath = filePathOrParent;
    let actualContent = contentOrName;
    let actualMime = mimeOrContent;

    // Detect if called with (parentFolder, filename, content) signature
    const knownFolders = ['Home', 'Desktop', 'Documents', 'Downloads', 'Pictures', 'Music', 'Videos', 'Projects', 'Shared', 'Trash'];
    const parts = filePathOrParent.split('/').filter(Boolean);
    const lastPart = parts[parts.length - 1];

    if (knownFolders.includes(lastPart) && contentOrName && !contentOrName.includes('\n') && contentOrName.length < 100 && (contentOrName.includes('.') || mimeOrContent !== 'text/plain')) {
      targetPath = `${filePathOrParent.replace(/\/$/, '')}/${contentOrName}`;
      actualContent = mimeOrContent;
      actualMime = 'text/plain';
    }

    const p = this.getParent(targetPath);
    if (!p) return false;
    const newBytes = measureContentBytes(actualContent);
    if (!this.canStoreAdditionalBytes(newBytes)) {
      this.notifyStorageQuotaExceeded(newBytes);
      return false;
    }
    const name = this.uniqueName(p.parent, p.name);
    const now = Date.now();
    const activeApp = appChangeTracker.getActiveApp();
    const fileNode: VFile = {
      type: 'file',
      name,
      content: actualContent,
      mime: actualMime,
      size: newBytes,
      created: now,
      modified: now
    };
    if (activeApp) {
      fileNode.appAssociation = activeApp;
    }
    p.parent.children[name] = fileNode;
    p.parent.modified = now;
    const actualPath = this.buildActualPath(targetPath, name);
    if (activeApp) {
      appChangeTracker.recordFileCreate(actualPath, activeApp);
    }
    this.saveLocal();
    this.syncToCloud();
    window.dispatchEvent(new CustomEvent('mashos_file_saved', { detail: { path: actualPath } }));
    return name;
  }

  public writeFile(path: string, content: string = '', mime: string = 'text/plain'): string | false {
    const p = this.getParent(path);
    if (!p) return false;
    const existing = p.parent.children[p.name];
    const now = Date.now();
    if (existing && existing.type === 'file') {
      const nextBytes = measureContentBytes(content);
      const oldBytes = this.getFileSize(existing);
      if (!this.canStoreAdditionalBytes(nextBytes, oldBytes)) {
        this.notifyStorageQuotaExceeded(Math.max(0, nextBytes - oldBytes));
        return false;
      }
      const activeApp = appChangeTracker.getActiveApp();
      if (activeApp) {
        appChangeTracker.recordBeforeFileWrite(path, existing, activeApp);
      }
      if (typeof existing.content === 'string' && existing.content !== content) {
        versionHistory.captureSnapshot(path, existing.name, existing.content, 'Auto-save');
      }
      existing.content = content;
      existing.isOffloaded = false;
      delete existing.storagePath;
      existing.modified = now;
      existing.size = nextBytes;
      p.parent.modified = now;
      this.saveLocal();
      this.syncToCloud();
      window.dispatchEvent(new CustomEvent('mashos_file_saved', { detail: { path } }));
      return p.name;
    }
    return this.createFile(path, content, mime);
  }

  public saveFile(folderPath: string, filename: string, content: string, mime: string = 'text/plain'): string {
    const node = this.getNode(folderPath);
    if (!node || node.type !== 'dir') {
      return this.createFile(`Home/Documents/${filename}`, content, mime) || '';
    }
    const targetPath = `${folderPath.replace(/\/$/, '')}/${filename}`;
    const existing = this.getNode(targetPath);
    const now = Date.now();

    if (existing && existing.type === 'file') {
      const nextBytes = measureContentBytes(content);
      const oldBytes = this.getFileSize(existing);
      if (!this.canStoreAdditionalBytes(nextBytes, oldBytes)) {
        this.notifyStorageQuotaExceeded(Math.max(0, nextBytes - oldBytes));
        return '';
      }
      const activeApp = appChangeTracker.getActiveApp();
      if (activeApp) {
        appChangeTracker.recordBeforeFileWrite(targetPath, existing, activeApp);
      }
      if (typeof existing.content === 'string' && existing.content !== content) {
        versionHistory.captureSnapshot(targetPath, filename, existing.content, 'Auto-save');
      }
      existing.content = content;
      existing.isOffloaded = false;
      delete existing.storagePath;
      existing.size = nextBytes;
      existing.modified = now;
      this.saveLocal();
      this.syncToCloud();
      window.dispatchEvent(new CustomEvent('mashos_file_saved', { detail: { path: targetPath } }));
      return filename;
    } else {
      return this.createFile(targetPath, content, mime) || '';
    }
  }

  public saveToDownloads(filename: string, content: string, mime: string = 'text/plain', triggerBrowserDownload = false): string {
    const name = this.saveFile('Home/Downloads', filename, content, mime);

    if (triggerBrowserDownload) {
      this.triggerDownloadBlob(name, content, mime);
    }
    return name;
  }

  public triggerDownloadBlob(filename: string, content: string, mime: string) {
    const blob = new Blob([content], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }, 1000);
  }

  public rename(path: string, newName: string): boolean {
    if (!newName || newName.includes('/')) return false;
    const p = this.getParent(path);
    if (!p || !p.parent.children[p.name]) return false;
    if (p.parent.children[newName]) return false;

    const item = p.parent.children[p.name];
    const parentPath = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : 'Home';
    const newPath = `${parentPath}/${newName}`;
    const activeApp = appChangeTracker.getActiveApp();
    if (activeApp) {
      appChangeTracker.recordRenameOrMove(path, newPath, item, activeApp);
    }

    delete p.parent.children[p.name];
    item.name = newName;
    item.modified = Date.now();
    p.parent.children[newName] = item;
    p.parent.modified = Date.now();

    (window as any).FileTagsService?.renamePath?.(path, newPath);

    this.saveLocal();
    this.syncToCloud();
    return true;
  }

  public deleteItem(path: string, toTrash: boolean = true): boolean {
    const normalizedPath = path.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
    if (this.isProtectedPath(normalizedPath)) return false;

    const p = this.getParent(normalizedPath);
    if (!p || !p.parent.children[p.name]) return false;
    const item = p.parent.children[p.name];
    const activeApp = appChangeTracker.getActiveApp();
    if (activeApp) {
      appChangeTracker.recordBeforeDelete(normalizedPath, item, activeApp);
    }

    const isInsideTrash = normalizedPath.startsWith('Home/Trash/');
    if (toTrash && !isInsideTrash) {
      const trash = this.getNode('Home/Trash');
      if (trash && trash.type === 'dir') {
        const trashName = this.uniqueName(trash, p.name);
        trash.children[trashName] = {
          ...structuredClone(item),
          name: trashName,
          originalPath: normalizedPath,
          trashed: true,
          trashedAt: Date.now()
        };
        trash.modified = Date.now();
      }
    }

    if (!toTrash || isInsideTrash) {
      const removedPaths = this.collectStoragePaths(item);
      for (const sp of removedPaths) {
        this.pendingStorageDeletes.add(sp);
      }
    }

    delete p.parent.children[p.name];
    p.parent.modified = Date.now();
    this.saveLocal(true);
    // Immediately persist deletion to Firestore cloud storage so it cannot be resurrected
    void this.syncToCloud(true);
    return true;
  }

  public async deleteItemAndSync(path: string, toTrash: boolean = true): Promise<boolean> {
    const ok = this.deleteItem(path, toTrash);
    if (!ok) return false;
    return await this.syncToCloud(true);
  }

  public createDirectory(parentPath: string, name: string): boolean {
    const full = `${parentPath.replace(/\/$/, '')}/${name}`;
    return this.createFolder(full) !== false;
  }

  public deleteNode(path: string): boolean {
    return this.deleteItem(path, true);
  }

  public save() {
    this.saveLocal();
  }

  public restore(trashPath: string): boolean {
    const item = this.getNode(trashPath);
    if (!item) return false;
    const targetFolder = (item as any).originalPath
      ? (item as any).originalPath.substring(0, (item as any).originalPath.lastIndexOf('/'))
      : 'Home/Documents';

    const destNode = this.getNode(targetFolder) || this.getNode('Home');
    if (!destNode || destNode.type !== 'dir') return false;

    const restoredName = this.uniqueName(destNode, item.name);
    destNode.children[restoredName] = {
      ...structuredClone(item),
      name: restoredName,
      trashed: false,
      trashedAt: undefined
    };

    // Keep Storage blobs intact while restoring out of Trash
    const p = this.getParent(trashPath);
    if (p && p.parent.children[p.name]) {
      delete p.parent.children[p.name];
      p.parent.modified = Date.now();
      this.saveLocal(true);
      void this.syncToCloud(true);
    }
    return true;
  }

  public async emptyTrash(): Promise<boolean> {
    const trash = this.getNode('Home/Trash');
    if (trash && trash.type === 'dir') {
      const removedPaths = this.collectStoragePaths(trash);
      for (const sp of removedPaths) {
        this.pendingStorageDeletes.add(sp);
      }
      trash.children = {};
      trash.modified = Date.now();
      this.saveLocal(true);
      return await this.syncToCloud(true);
    }
    return false;
  }

  public getTrashAutoEmptyDays(): 0 | 7 | 30 {
    const raw = userCloudSync.getAppState<{ trashAutoEmptyDays?: number }>('storage_prefs', {});
    const v = Number(raw?.trashAutoEmptyDays || 0);
    if (v === 7 || v === 30) return v;
    return 0;
  }

  public setTrashAutoEmptyDays(days: 0 | 7 | 30) {
    userCloudSync.setAppState('storage_prefs', { trashAutoEmptyDays: days }, true);
    if (days > 0) {
      void this.runTrashAutoEmpty();
    }
  }

  public async runTrashAutoEmpty(): Promise<number> {
    const days = this.getTrashAutoEmptyDays();
    if (!days) return 0;
    const trash = this.getNode('Home/Trash');
    if (!trash || trash.type !== 'dir') return 0;
    const cutoff = Date.now() - days * 86_400_000;
    let removed = 0;

    for (const [name, child] of Object.entries(trash.children || {})) {
      const ts = Number((child as any).trashedAt || child.modified || child.created || 0);
      if (ts > 0 && ts < cutoff) {
        const paths = this.collectStoragePaths(child);
        for (const sp of paths) this.pendingStorageDeletes.add(sp);
        delete trash.children[name];
        (window as any).FileTagsService?.removePath?.(`Home/Trash/${name}`);
        removed++;
      }
    }

    if (removed > 0) {
      trash.modified = Date.now();
      this.saveLocal(true);
      await this.syncToCloud(true);
      notifications.add(
        'Trash Auto-Emptied',
        `Removed ${removed} expired item${removed === 1 ? '' : 's'} older than ${days} days.`,
        'info',
        { appId: 'files' }
      );
    }
    return removed;
  }

  public collectAllEntries(): Array<{ name: string; fullPath: string; node: VNode; isTrash: boolean }> {
    const out: Array<{ name: string; fullPath: string; node: VNode; isTrash: boolean }> = [];
    const walk = (dir: VDir, curPath: string) => {
      for (const [childName, child] of Object.entries(dir.children || {})) {
        const fullPath = `${curPath}/${childName}`;
        const isTrash = fullPath === 'Home/Trash' || fullPath.startsWith('Home/Trash/');
        if (fullPath !== 'Home/Trash') {
          out.push({ name: childName, fullPath, node: child, isTrash });
        }
        if (child.type === 'dir') {
          walk(child, fullPath);
        }
      }
    };
    if (this.structure) walk(this.structure, this.structure.name || 'Home');
    return out;
  }

  public getLargestFiles(limit = 12): Array<{
    path: string;
    name: string;
    size: number;
    sizeFormatted: string;
    mime: string;
    modified: number;
    isTrash: boolean;
  }> {
    const files: Array<{
      path: string;
      name: string;
      size: number;
      sizeFormatted: string;
      mime: string;
      modified: number;
      isTrash: boolean;
    }> = [];
    for (const entry of this.collectAllEntries()) {
      if (entry.node.type !== 'file') continue;
      const size = this.getFileSize(entry.node);
      files.push({
        path: entry.fullPath,
        name: entry.name,
        size,
        sizeFormatted: formatBytes(size),
        mime: entry.node.mime || 'text/plain',
        modified: entry.node.modified || 0,
        isTrash: entry.isTrash
      });
    }
    files.sort((a, b) => b.size - a.size);
    return files.slice(0, limit);
  }

  public copy(path: string): void {
    const node = this.getNode(path);
    if (node) {
      this.clipboard = { mode: 'copy', path, node: structuredClone(node), name: node.name };
    }
  }

  public cut(path: string): void {
    const node = this.getNode(path);
    if (node) {
      this.clipboard = { mode: 'cut', path, node: structuredClone(node), name: node.name };
    }
  }

  public paste(targetFolderPath: string): boolean {
    if (!this.clipboard) return false;
    const target = this.getNode(targetFolderPath);
    if (!target || target.type !== 'dir') return false;

    if (this.clipboard.mode === 'copy') {
      const copyBytes = this.calcNodeBytes(this.clipboard.node);
      if (!this.canStoreAdditionalBytes(copyBytes)) {
        this.notifyStorageQuotaExceeded(copyBytes);
        return false;
      }
    }

    const newName = this.uniqueName(target, this.clipboard.name);
    target.children[newName] = {
      ...structuredClone(this.clipboard.node),
      name: newName,
      modified: Date.now()
    };
    target.modified = Date.now();

    if (this.clipboard.mode === 'cut') {
      const cutSource = this.clipboard.path.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
      if (cutSource !== 'Home' && cutSource !== 'Home/Trash') {
        const cutParent = this.getParent(cutSource);
        if (cutParent && cutParent.parent.children[cutParent.name]) {
          delete cutParent.parent.children[cutParent.name];
          cutParent.parent.modified = Date.now();
        }
      }
      this.clipboard = null;
    }

    this.saveLocal(true);
    void this.syncToCloud(true);
    return true;
  }

  public duplicate(path: string): boolean {
    const node = this.getNode(path);
    const p = this.getParent(path);
    if (!node || !p) return false;

    const dupBytes = this.calcNodeBytes(node);
    if (!this.canStoreAdditionalBytes(dupBytes)) {
      this.notifyStorageQuotaExceeded(dupBytes);
      return false;
    }

    const copyName = this.uniqueName(p.parent, node.name);
    const activeApp = appChangeTracker.getActiveApp();
    const dupNode: VNode = {
      ...structuredClone(node),
      name: copyName,
      created: Date.now(),
      modified: Date.now()
    };
    if (activeApp) {
      dupNode.appAssociation = activeApp;
    }
    p.parent.children[copyName] = dupNode;
    p.parent.modified = Date.now();
    if (activeApp) {
      appChangeTracker.recordFileCreate(this.buildActualPath(path, copyName), activeApp);
    }
    this.saveLocal();
    this.syncToCloud();
    return true;
  }

  public move(sourcePath: string, targetFolderPath: string): boolean {
    const normalizedSource = sourcePath.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
    const normalizedTarget = targetFolderPath.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
    if (!normalizedSource || !normalizedTarget) return false;
    if (normalizedSource === 'Home' || normalizedSource === 'Home/Trash') return false;

    // Prevent moving a folder into itself or any of its descendants
    if (normalizedTarget === normalizedSource || normalizedTarget.startsWith(`${normalizedSource}/`)) {
      return false;
    }

    const lastSlash = normalizedSource.lastIndexOf('/');
    const sourceParentPath = lastSlash > 0 ? normalizedSource.slice(0, lastSlash) : '';
    if (sourceParentPath === normalizedTarget) {
      return false;
    }

    const p = this.getParent(normalizedSource);
    const node = this.getNode(normalizedSource);
    const dest = this.getNode(normalizedTarget);
    if (!p || !p.parent.children[p.name] || !node || !dest || dest.type !== 'dir') return false;

    const name = this.uniqueName(dest, node.name);
    const newPath = `${normalizedTarget}/${name}`;
    const activeApp = appChangeTracker.getActiveApp();
    if (activeApp) {
      appChangeTracker.recordRenameOrMove(normalizedSource, newPath, node, activeApp);
    }

    const movedNode: any = {
      ...structuredClone(node),
      name,
      modified: Date.now()
    };
    if (!normalizedTarget.startsWith('Home/Trash')) {
      delete movedNode.trashed;
      delete movedNode.trashedAt;
    }

    dest.children[name] = movedNode;
    dest.modified = Date.now();

    // Remove from old parent directly so pendingStorageDeletes does not delete Cloud Storage blobs
    delete p.parent.children[p.name];
    p.parent.modified = Date.now();
    this.selectedPaths.delete(sourcePath);
    this.selectedPaths.delete(normalizedSource);

    this.saveLocal(true);
    void this.syncToCloud(true);
    return true;
  }

  public async importFiles(files: FileList | File[], folderPath: string): Promise<number> {
    const dir = this.getNode(folderPath);
    if (!dir || dir.type !== 'dir') return 0;
    let count = 0;
    let runningBytes = this.getTotalStorageMetrics().totalSizeBytes;
    let skippedForQuota = 0;

    for (const f of Array.from(files)) {
      try {
        if (runningBytes + f.size > MAX_USER_STORAGE_BYTES) {
          skippedForQuota++;
          continue;
        }
        const ext = f.name.split('.').pop()?.toLowerCase() || '';
        const isBinaryExt = /^(png|jpe?g|webp|gif|bmp|ico|avif|mp3|wav|ogg|m4a|aac|flac|mp4|webm|mov|mkv|pdf|zip|bin|exe|dmg|iso|woff2?)$/i.test(ext);
        const isImage = f.type.startsWith('image/');
        const isBinary =
          isImage ||
          f.type.startsWith('audio/') ||
          f.type.startsWith('video/') ||
          f.type === 'application/pdf' ||
          f.type === 'application/zip' ||
          f.type === 'application/x-zip-compressed' ||
          f.type === 'application/octet-stream' ||
          isBinaryExt;

        let content = '';
        if (isBinary) {
          content = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => resolve('');
            reader.readAsDataURL(f);
          });
        } else {
          content = await f.text();
        }

        const realBytes = f.size > 0 ? f.size : measureContentBytes(content);
        if (runningBytes + realBytes > MAX_USER_STORAGE_BYTES) {
          skippedForQuota++;
          continue;
        }

        const fallbackMimeByExt: Record<string, string> = {
          png: 'image/png',
          jpg: 'image/jpeg',
          jpeg: 'image/jpeg',
          webp: 'image/webp',
          gif: 'image/gif',
          bmp: 'image/bmp',
          svg: 'image/svg+xml',
          ico: 'image/x-icon',
          avif: 'image/avif',
          pdf: 'application/pdf',
          mp3: 'audio/mpeg',
          wav: 'audio/wav',
          ogg: 'audio/ogg',
          m4a: 'audio/mp4',
          aac: 'audio/aac',
          flac: 'audio/flac',
          mp4: 'video/mp4',
          webm: 'video/webm',
          mov: 'video/quicktime',
          mkv: 'video/x-matroska',
          zip: 'application/zip',
          json: 'application/json',
          html: 'text/html',
          htm: 'text/html',
          md: 'text/markdown',
          csv: 'text/csv'
        };

        const name = this.uniqueName(dir, f.name);
        const now = Date.now();
        dir.children[name] = {
          type: 'file',
          name,
          content,
          mime: f.type || fallbackMimeByExt[ext] || (isBinary ? 'application/octet-stream' : 'text/plain'),
          size: realBytes,
          created: now,
          modified: now
        };
        runningBytes += realBytes;
        count++;
      } catch (err) {
        console.warn("File import error:", err);
      }
    }

    if (skippedForQuota > 0) {
      const remaining = Math.max(0, MAX_USER_STORAGE_BYTES - runningBytes);
      notifications.add(
        'Storage Limit Reached',
        `${skippedForQuota} file(s) skipped — exceeding the ${MAX_USER_STORAGE_LABEL} per-user limit (${formatBytes(remaining)} free). Delete files or empty Trash to free space.`,
        'error',
        { appId: 'files' }
      );
    }

    if (count > 0) {
      dir.modified = Date.now();
      this.saveLocal();
      this.syncToCloud();
    }
    return count;
  }

  public searchRecursive(query: string, startPath: string = 'Home'): Array<{ path: string; node: VNode }> {
    const q = query.toLowerCase().trim();
    if (!q) return [];
    const results: Array<{ path: string; node: VNode }> = [];

    const traverse = (path: string, node: VNode) => {
      if (node.name.toLowerCase().includes(q)) {
        results.push({ path, node });
      } else if (node.type === 'file' && typeof node.content === 'string' && node.content.toLowerCase().includes(q)) {
        results.push({ path, node });
      }

      if (node.type === 'dir') {
        for (const [childName, child] of Object.entries(node.children)) {
          traverse(`${path}/${childName}`, child);
        }
      }
    };

    const root = this.getNode(startPath);
    if (root) {
      if (root.type === 'dir') {
        for (const [childName, child] of Object.entries(root.children)) {
          traverse(`${startPath}/${childName}`, child);
        }
      } else {
        traverse(startPath, root);
      }
    }

    return results;
  }

  public getProperties(path: string): FileProperties | null {
    const node = this.getNode(path);
    if (!node) return null;

    let size = 0;
    let itemCount: number | undefined;

    if (node.type === 'file') {
      size = this.getFileSize(node);
    } else {
      itemCount = Object.keys(node.children).length;
      // Calculate recursive size
      const calcDirSize = (d: VDir) => {
        let s = 0;
        for (const child of Object.values(d.children)) {
          if (child.type === 'file') s += this.getFileSize(child);
          else s += calcDirSize(child);
        }
        return s;
      };
      size = calcDirSize(node);
    }

    return {
      path,
      name: node.name,
      type: node.type,
      size,
      sizeFormatted: formatBytes(size),
      mime: node.type === 'file' ? (node.mime || 'text/plain') : 'inode/directory',
      createdFormatted: new Date(node.created).toLocaleString(),
      modifiedFormatted: new Date(node.modified).toLocaleString(),
      itemCount
    };
  }

  public getFileSize(file: VFile): number {
    if (typeof file.content === 'string' && file.content.length > 0) {
      return measureContentBytes(file.content);
    }
    return typeof file.size === 'number' && file.size > 0 ? file.size : 0;
  }

  private getInstalledAppsStorageInfo(): { bytes: number; count: number } {
    if (typeof window === 'undefined') return { bytes: 0, count: 0 };
    const info = (window as any).MarketService?.getInstalledAppsStorage?.();
    if (info && typeof info.bytes === 'number' && info.bytes >= 0) {
      return { bytes: info.bytes, count: Number(info.count) || 0 };
    }
    return { bytes: 0, count: 0 };
  }

  private calcNodeBytes(node: VNode): number {
    if (node.type === 'file') {
      return this.getFileSize(node);
    }
    let total = 0;
    for (const child of Object.values(node.children || {})) {
      total += this.calcNodeBytes(child);
    }
    return total;
  }

  public canStoreAdditionalBytes(additionalBytes: number, replacingBytes: number = 0): boolean {
    const metrics = this.getTotalStorageMetrics();
    const projected = metrics.totalSizeBytes - Math.max(0, replacingBytes) + Math.max(0, additionalBytes);
    return projected <= MAX_USER_STORAGE_BYTES;
  }

  public notifyStorageQuotaExceeded(attemptedBytes: number = 0) {
    const metrics = this.getTotalStorageMetrics();
    const extra = attemptedBytes > 0 ? ` (needed ${formatBytes(attemptedBytes)}, ${metrics.remainingFormatted} free)` : '';
    notifications.add(
      'Storage Limit Reached',
      `Your account has reached the ${MAX_USER_STORAGE_LABEL} storage limit${extra}. Delete files or empty Trash to free space.`,
      'error',
      { appId: 'files' }
    );
  }

  public getStorageBreakdown(): StorageBreakdownReport {
    let totalFiles = 0;
    let totalFolders = 0;
    let docsBytes = 0, docsCount = 0;
    let mediaBytes = 0, mediaCount = 0;
    let trashBytes = 0, trashCount = 0;
    let otherBytes = 0, otherCount = 0;

    const docExts = new Set([
      'txt', 'md', 'mdoc', 'msheet', 'mslide', 'mboard', 'pdf', 'doc', 'docx',
      'csv', 'json', 'js', 'ts', 'tsx', 'jsx', 'html', 'htm', 'css', 'scss',
      'py', 'xml', 'yaml', 'yml', 'sql', 'sh', 'log', 'rtf'
    ]);
    const mediaExts = new Set([
      'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'svg', 'avif', 'ico',
      'mp3', 'wav', 'm4a', 'ogg', 'flac', 'aac',
      'mp4', 'webm', 'mov', 'mkv', 'avi'
    ]);

    const classifyFile = (file: VFile, inTrash: boolean) => {
      const size = this.getFileSize(file);
      totalFiles++;

      if (inTrash) {
        trashBytes += size;
        trashCount++;
        return;
      }

      const mime = (file.mime || '').toLowerCase();
      const dotIdx = file.name.lastIndexOf('.');
      const ext = dotIdx >= 0 ? file.name.slice(dotIdx + 1).toLowerCase() : '';

      if (mime.startsWith('image/') || mime.startsWith('audio/') || mime.startsWith('video/') || mediaExts.has(ext)) {
        mediaBytes += size;
        mediaCount++;
      } else if (mime.startsWith('text/') || mime === 'application/pdf' || mime === 'application/json' || docExts.has(ext)) {
        docsBytes += size;
        docsCount++;
      } else {
        otherBytes += size;
        otherCount++;
      }
    };

    const walk = (dir: VDir, currentPath: string) => {
      for (const [childName, child] of Object.entries(dir.children || {})) {
        const childPath = currentPath ? `${currentPath}/${childName}` : childName;
        if (child.type === 'dir') {
          totalFolders++;
          walk(child, childPath);
        } else {
          const inTrash = childPath === 'Home/Trash' || childPath.startsWith('Home/Trash/');
          classifyFile(child, inTrash);
        }
      }
    };

    if (this.structure) walk(this.structure, this.structure.name || 'Home');

    const appsInfo = this.getInstalledAppsStorageInfo();
    const filesSizeBytes = docsBytes + mediaBytes + trashBytes + otherBytes;
    const appsSizeBytes = appsInfo.bytes;
    const totalSizeBytes = filesSizeBytes + appsSizeBytes;
    const remainingBytes = Math.max(0, MAX_USER_STORAGE_BYTES - totalSizeBytes);
    const percentUsed = Math.min(100, (totalSizeBytes / MAX_USER_STORAGE_BYTES) * 100);
    const toPct = (b: number) => (b > 0 ? Math.min(100, (b / MAX_USER_STORAGE_BYTES) * 100) : 0);

    const documents: StorageCategoryBreakdown = {
      key: 'documents',
      label: 'Documents & Code',
      shortLabel: 'Docs',
      bytes: docsBytes,
      sizeFormatted: formatBytes(docsBytes),
      count: docsCount,
      colorClass: 'bg-blue-500',
      dotClass: 'bg-blue-500',
      percent: toPct(docsBytes)
    };
    const media: StorageCategoryBreakdown = {
      key: 'media',
      label: 'Media',
      shortLabel: 'Media',
      bytes: mediaBytes,
      sizeFormatted: formatBytes(mediaBytes),
      count: mediaCount,
      colorClass: 'bg-emerald-500',
      dotClass: 'bg-emerald-500',
      percent: toPct(mediaBytes)
    };
    const other: StorageCategoryBreakdown = {
      key: 'other',
      label: 'Projects & Other',
      shortLabel: 'Other',
      bytes: otherBytes,
      sizeFormatted: formatBytes(otherBytes),
      count: otherCount,
      colorClass: 'bg-indigo-500',
      dotClass: 'bg-indigo-500',
      percent: toPct(otherBytes)
    };
    const apps: StorageCategoryBreakdown = {
      key: 'apps',
      label: 'Installed Apps',
      shortLabel: 'Apps',
      bytes: appsSizeBytes,
      sizeFormatted: formatBytes(appsSizeBytes),
      count: appsInfo.count,
      colorClass: 'bg-violet-500',
      dotClass: 'bg-violet-500',
      percent: toPct(appsSizeBytes)
    };
    const trash: StorageCategoryBreakdown = {
      key: 'trash',
      label: 'Trash',
      shortLabel: 'Trash',
      bytes: trashBytes,
      sizeFormatted: formatBytes(trashBytes),
      count: trashCount,
      colorClass: 'bg-amber-500',
      dotClass: 'bg-amber-500',
      percent: toPct(trashBytes)
    };

    return {
      categories: [documents, media, other, apps, trash],
      documents,
      media,
      apps,
      trash,
      other,
      totalFiles,
      totalFolders,
      appsCount: appsInfo.count,
      filesSizeBytes,
      appsSizeBytes,
      totalSizeBytes,
      sizeFormatted: formatBytes(totalSizeBytes),
      maxBytes: MAX_USER_STORAGE_BYTES,
      maxFormatted: MAX_USER_STORAGE_LABEL,
      remainingBytes,
      remainingFormatted: formatBytes(remainingBytes),
      percentUsed,
      isWarning: totalSizeBytes >= STORAGE_WARNING_BYTES,
      isFull: totalSizeBytes >= MAX_USER_STORAGE_BYTES
    };
  }

  public getTotalStorageMetrics(): {
    totalFiles: number;
    totalFolders: number;
    appsCount: number;
    filesSizeBytes: number;
    filesFormatted: string;
    appsSizeBytes: number;
    appsFormatted: string;
    totalSizeBytes: number;
    sizeFormatted: string;
    maxBytes: number;
    maxFormatted: string;
    warningBytes: number;
    warningFormatted: string;
    remainingBytes: number;
    remainingFormatted: string;
    percentUsed: number;
    isWarning: boolean;
    isFull: boolean;
  } {
    let totalFiles = 0;
    let totalFolders = 0;
    let filesSizeBytes = 0;

    const countNodes = (d: VDir) => {
      for (const child of Object.values(d.children)) {
        if (child.type === 'dir') {
          totalFolders++;
          countNodes(child);
        } else {
          totalFiles++;
          filesSizeBytes += this.getFileSize(child);
        }
      }
    };

    if (this.structure) countNodes(this.structure);

    const appsInfo = this.getInstalledAppsStorageInfo();
    const appsSizeBytes = appsInfo.bytes;
    const totalSizeBytes = filesSizeBytes + appsSizeBytes;
    const remainingBytes = Math.max(0, MAX_USER_STORAGE_BYTES - totalSizeBytes);
    const percentUsed = Math.min(100, (totalSizeBytes / MAX_USER_STORAGE_BYTES) * 100);

    return {
      totalFiles,
      totalFolders,
      appsCount: appsInfo.count,
      filesSizeBytes,
      filesFormatted: formatBytes(filesSizeBytes),
      appsSizeBytes,
      appsFormatted: formatBytes(appsSizeBytes),
      totalSizeBytes,
      sizeFormatted: formatBytes(totalSizeBytes),
      maxBytes: MAX_USER_STORAGE_BYTES,
      maxFormatted: MAX_USER_STORAGE_LABEL,
      warningBytes: STORAGE_WARNING_BYTES,
      warningFormatted: STORAGE_WARNING_LABEL,
      remainingBytes,
      remainingFormatted: formatBytes(remainingBytes),
      percentUsed,
      isWarning: totalSizeBytes >= STORAGE_WARNING_BYTES,
      isFull: totalSizeBytes >= MAX_USER_STORAGE_BYTES
    };
  }

  private ensureDirPathExists(dirPath: string): VDir | null {
    if (!this.structure) return null;
    const clean = dirPath.replace(/^Home\/?/, '').replace(/^\/+|\/+$/g, '');
    if (!clean) return this.structure;
    const parts = clean.split('/').filter(Boolean);
    let curr: VDir = this.structure;
    const now = Date.now();
    for (const part of parts) {
      const next = curr.children[part];
      if (!next) {
        const created: VDir = {
          type: 'dir',
          name: part,
          created: now,
          modified: now,
          children: {}
        };
        curr.children[part] = created;
        curr = created;
      } else if (next.type === 'dir') {
        curr = next;
      } else {
        return null;
      }
    }
    return curr;
  }

  private removeExactPathSilently(path: string, touchedPaths: Set<string>): boolean {
    const norm = path.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
    const protectedSet = new Set([
      'Home',
      'Home/Desktop',
      'Home/Documents',
      'Home/Downloads',
      'Home/Pictures',
      'Home/Music',
      'Home/Videos',
      'Home/Projects',
      'Home/Shared',
      'Home/Trash'
    ]);
    if (!norm || protectedSet.has(norm)) return false;

    const p = this.getParent(norm);
    if (!p || !p.parent.children[p.name]) return false;
    const target = p.parent.children[p.name];
    const sps = this.collectStoragePaths(target);
    for (const sp of sps) this.pendingStorageDeletes.add(sp);
    delete p.parent.children[p.name];
    p.parent.modified = Date.now();
    this.selectedPaths.delete(norm);
    touchedPaths.add(norm);
    (window as any).FileTagsService?.removePath?.(norm);
    return true;
  }

  public async revertAppFileChanges(appId: string, entry: AppChangeJournalEntry): Promise<string[]> {
    if (!this.structure || !appId) return [];
    const protectedSet = new Set([
      'Home',
      'Home/Desktop',
      'Home/Documents',
      'Home/Downloads',
      'Home/Pictures',
      'Home/Music',
      'Home/Videos',
      'Home/Projects',
      'Home/Shared',
      'Home/Trash'
    ]);
    const touchedPaths = new Set<string>();
    let changed = false;

    // 1. Delete every node anywhere in Home (including Trash) stamped with appAssociation === appId
    const purgeAttributedNodes = (dir: VDir, curPath: string) => {
      for (const [childKey, child] of Object.entries(dir.children || {})) {
        if (!child) continue;
        const fullPath = `${curPath}/${childKey}`;
        if (!protectedSet.has(fullPath) && child.appAssociation === appId) {
          const sps = this.collectStoragePaths(child);
          for (const sp of sps) this.pendingStorageDeletes.add(sp);
          delete dir.children[childKey];
          dir.modified = Date.now();
          this.selectedPaths.delete(fullPath);
          touchedPaths.add(fullPath);
          (window as any).FileTagsService?.removePath?.(fullPath);
          changed = true;
          continue;
        }
        if (child.type === 'dir') {
          purgeAttributedNodes(child, fullPath);
        }
      }
    };
    purgeAttributedNodes(this.structure, this.structure.name || 'Home');

    // 2. Delete paths explicitly tracked in createdPaths or tempMovedPaths
    const pathsToRemove = [...(entry.createdPaths || []), ...(entry.tempMovedPaths || [])];
    // Sort deeper paths first
    pathsToRemove.sort((a, b) => b.length - a.length);
    for (const p of pathsToRemove) {
      if (this.removeExactPathSilently(p, touchedPaths)) {
        changed = true;
      }
    }

    // 3. Restore pre-existing files modified by this app
    for (const [origPath, snap] of Object.entries(entry.modifiedFiles || {})) {
      const norm = origPath.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
      if (!norm) continue;
      const lastSlash = norm.lastIndexOf('/');
      const parentPath = lastSlash > 0 ? norm.slice(0, lastSlash) : 'Home';
      const fileName = lastSlash > 0 ? norm.slice(lastSlash + 1) : norm;
      const parentDir = this.ensureDirPathExists(parentPath);
      if (!parentDir) continue;
      const existing = parentDir.children[fileName];
      const nextFile: VFile = {
        type: 'file',
        name: fileName,
        content: snap.prevContent ?? '',
        mime: snap.prevMime || 'text/plain',
        size: typeof snap.prevSize === 'number' ? snap.prevSize : measureContentBytes(snap.prevContent || ''),
        created: snap.prevCreated || (existing?.created ?? Date.now()),
        modified: snap.prevModified || Date.now()
      };
      if (snap.prevAppAssociation) {
        nextFile.appAssociation = snap.prevAppAssociation;
      }
      parentDir.children[fileName] = nextFile;
      parentDir.modified = Date.now();
      touchedPaths.add(norm);
      changed = true;
    }

    // 4. Restore pre-existing files/folders deleted or moved out by this app
    for (const [origPath, delSnap] of Object.entries(entry.deletedNodes || {})) {
      const norm = origPath.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
      if (!norm || !delSnap?.node) continue;

      // Clean matching trashed clone created by that app delete if still in Home/Trash
      const trashDir = this.getNode('Home/Trash');
      if (trashDir && trashDir.type === 'dir') {
        for (const [tKey, tNode] of Object.entries(trashDir.children || {})) {
          if ((tNode as any)?.originalPath === norm) {
            delete trashDir.children[tKey];
            trashDir.modified = Date.now();
          }
        }
      }

      const lastSlash = norm.lastIndexOf('/');
      const parentPath = lastSlash > 0 ? norm.slice(0, lastSlash) : 'Home';
      const nodeName = lastSlash > 0 ? norm.slice(lastSlash + 1) : norm;
      const parentDir = this.ensureDirPathExists(parentPath);
      if (!parentDir) continue;
      const restored = structuredClone(delSnap.node) as any;
      restored.name = nodeName;
      delete restored.trashed;
      delete restored.trashedAt;
      delete restored.originalPath;
      parentDir.children[nodeName] = restored;
      parentDir.modified = Date.now();
      touchedPaths.add(norm);
      changed = true;
    }

    if (changed) {
      this.saveLocal(true, true);
      await this.syncToCloud(true);
    }

    return Array.from(touchedPaths);
  }
}

export const filesystem = new VirtualFilesystem();
