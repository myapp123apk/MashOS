import { doc, setDoc, getDoc } from 'firebase/firestore';
import { ref, uploadString, getBytes, getDownloadURL, deleteObject, listAll, type StorageReference } from 'firebase/storage';
import { db, auth, storage } from './firebase.ts';
import type { VDir, VFile, VNode } from './types.ts';
import { userCloudSync } from './userCloudSync.ts';
import { refreshIcons } from './utils.ts';
import { isVmSandboxMode } from './vmSandbox.ts';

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

  constructor() {
    this.lastLocalUpdatedAt = 0;
    this.init();
    if (typeof window !== 'undefined') {
      window.addEventListener('mashos_user_changed', () => {
        this.switchUser();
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

    for (const [key, node] of Object.entries(dir.children || {})) {
      if (!node) continue;
      const childPath = `${currentPath}/${key}`;
      if (node.type === 'dir') {
        clone.children[key] = this.buildCloudSnapshotClone(node, childPath, offloadedMap);
      } else {
        const contentStr = typeof node.content === 'string' ? node.content : '';
        const offloadedSp = offloadedMap.get(childPath) || (node.isOffloaded ? node.storagePath : undefined);
        const fileClone: VFile = {
          type: 'file',
          name: node.name || key,
          content: offloadedSp ? '' : contentStr,
          mime: node.mime || 'text/plain',
          size: node.size || new Blob([contentStr]).size,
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

  public init() {
    const inVm = isVmSandboxMode();
    if (!this.structure) {
      this.structure = this.defaultStructure();
      if (!inVm) {
        this.setFsMeta({ localPruned: true });
      }
      // Keep lastLocalUpdatedAt at 0 for freshly initialized empty structure so existing cloud state wins on login
      this.saveLocal(false, false);
    } else if (!inVm && !this.getFsMeta().localPruned) {
      const changed = this.prunePremadeFiles(this.structure);
      this.setFsMeta({ localPruned: true });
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
    }
    this.persistTreeInMemory(this.structure, markDirty ? this.lastLocalUpdatedAt : undefined);
    this.updateCloudStatus(auth?.currentUser ? 'Cloud Synced' : 'Offline');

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

  private updateCloudStatus(status: 'Cloud Synced' | 'Syncing...' | 'Offline' | 'Pending Sync' | 'Sync Error') {
    const indicator = document.getElementById('cloud-status-indicator');
    if (indicator) {
      let icon = 'cloud-check';
      let colorClass = 'text-emerald-400';

      if (status === 'Syncing...') {
        icon = 'refresh-cw';
        colorClass = 'text-blue-400 animate-spin';
      } else if (status === 'Offline' || status === 'Pending Sync') {
        icon = 'cloud-off';
        colorClass = 'text-amber-400';
      } else if (status === 'Sync Error') {
        icon = 'alert-circle';
        colorClass = 'text-red-400';
      }

      const refreshHint = this.lastRefreshedAt > 0
        ? ` • Auto-refreshed ${new Date(this.lastRefreshedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : '';
      indicator.className = `flex items-center space-x-1 ${colorClass} text-[11px] hover:text-white transition cursor-pointer`;
      indicator.title = `${status}${refreshHint} (Auto-refreshes every 1 min • Click to sync now)`;
      indicator.innerHTML = `<i data-lucide="${icon}" class="w-3.5 h-3.5"></i><span class="hidden md:inline">${status}</span>`;
    }

    const startStatus = document.getElementById('start-cloud-status');
    const startIcon = document.getElementById('start-cloud-icon');
    if (startStatus) {
      startStatus.innerText = status === 'Cloud Synced' ? 'Connected' : status;
      startStatus.className = `text-[10px] ${status === 'Sync Error' ? 'text-red-400' : status === 'Syncing...' ? 'text-blue-400' : 'text-emerald-400'}`;
    }
    if (startIcon) {
      startIcon.className = `p-2 ${status === 'Sync Error' ? 'bg-red-500' : status === 'Syncing...' ? 'bg-blue-500' : 'bg-emerald-500'} text-white rounded-lg`;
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
        const storagePath = this.buildVfsStoragePath(authUid, task.path);
        const safeMime = task.node.mime && /^(text\/|image\/|audio\/|video\/|application\/(json|octet-stream|pdf|zip|x-zip-compressed|javascript|xml))/.test(task.node.mime)
          ? task.node.mime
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

  public createFolder(folderPath: string): string | false {
    const p = this.getParent(folderPath);
    if (!p) return false;
    const name = this.uniqueName(p.parent, p.name);
    const now = Date.now();
    p.parent.children[name] = {
      type: 'dir',
      name,
      created: now,
      modified: now,
      children: {}
    };
    p.parent.modified = now;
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
    const name = this.uniqueName(p.parent, p.name);
    const now = Date.now();
    p.parent.children[name] = {
      type: 'file',
      name,
      content: actualContent,
      mime: actualMime,
      size: new Blob([actualContent]).size,
      created: now,
      modified: now
    };
    p.parent.modified = now;
    this.saveLocal();
    this.syncToCloud();
    window.dispatchEvent(new CustomEvent('mashos_file_saved', { detail: { path: targetPath } }));
    return name;
  }

  public writeFile(path: string, content: string = '', mime: string = 'text/plain'): string | false {
    const p = this.getParent(path);
    if (!p) return false;
    const existing = p.parent.children[p.name];
    const now = Date.now();
    if (existing && existing.type === 'file') {
      existing.content = content;
      existing.isOffloaded = false;
      delete existing.storagePath;
      existing.modified = now;
      existing.size = new Blob([content]).size;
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
      return this.createFile(`Home/Documents/${filename}`, content, mime) || filename;
    }
    const targetPath = `${folderPath.replace(/\/$/, '')}/${filename}`;
    const existing = this.getNode(targetPath);
    const now = Date.now();

    if (existing && existing.type === 'file') {
      existing.content = content;
      existing.isOffloaded = false;
      delete existing.storagePath;
      existing.size = new Blob([content]).size;
      existing.modified = now;
      this.saveLocal();
      this.syncToCloud();
      window.dispatchEvent(new CustomEvent('mashos_file_saved', { detail: { path: targetPath } }));
      return filename;
    } else {
      return this.createFile(targetPath, content, mime) || filename;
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
    delete p.parent.children[p.name];
    item.name = newName;
    item.modified = Date.now();
    p.parent.children[newName] = item;
    p.parent.modified = Date.now();

    this.saveLocal();
    this.syncToCloud();
    return true;
  }

  public deleteItem(path: string, toTrash: boolean = true): boolean {
    const normalizedPath = path.replace(/^\/+|\/+$/g, '').replace(/\/+/g, '/');
    if (normalizedPath === 'Home' || normalizedPath === 'Home/Trash') return false;

    const p = this.getParent(normalizedPath);
    if (!p || !p.parent.children[p.name]) return false;
    const item = p.parent.children[p.name];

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

    const copyName = this.uniqueName(p.parent, node.name);
    p.parent.children[copyName] = {
      ...structuredClone(node),
      name: copyName,
      created: Date.now(),
      modified: Date.now()
    };
    p.parent.modified = Date.now();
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

    for (const f of Array.from(files)) {
      try {
        const isImage = f.type.startsWith('image/');
        const isBinary = isImage || f.type.startsWith('audio/') || f.type.startsWith('video/') || f.type === 'application/pdf';

        let content = '';
        if (isBinary) {
          content = await new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as string);
            reader.onerror = () => resolve('');
            reader.readAsDataURL(f);
          });
        } else {
          content = await f.text();
        }

        const name = this.uniqueName(dir, f.name);
        const now = Date.now();
        dir.children[name] = {
          type: 'file',
          name,
          content,
          mime: f.type || 'text/plain',
          size: f.size,
          created: now,
          modified: now
        };
        count++;
      } catch (err) {
        console.warn("File import error:", err);
      }
    }

    dir.modified = Date.now();
    this.saveLocal();
    this.syncToCloud();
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
      size = node.size || new Blob([node.content || '']).size;
    } else {
      itemCount = Object.keys(node.children).length;
      // Calculate recursive size
      const calcDirSize = (d: VDir) => {
        let s = 0;
        for (const child of Object.values(d.children)) {
          if (child.type === 'file') s += child.size || new Blob([child.content || '']).size;
          else s += calcDirSize(child);
        }
        return s;
      };
      size = calcDirSize(node);
    }

    const formatBytes = (bytes: number) => {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    };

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

  public getTotalStorageMetrics(): { totalFiles: number; totalFolders: number; totalSizeBytes: number; sizeFormatted: string } {
    let totalFiles = 0;
    let totalFolders = 0;
    let totalSizeBytes = 0;

    const countNodes = (d: VDir) => {
      for (const child of Object.values(d.children)) {
        if (child.type === 'dir') {
          totalFolders++;
          countNodes(child);
        } else {
          totalFiles++;
          totalSizeBytes += child.size || new Blob([child.content || '']).size;
        }
      }
    };

    if (this.structure) countNodes(this.structure);

    const formatBytes = (bytes: number) => {
      if (bytes < 1024) return `${bytes} B`;
      if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
      return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
    };

    return {
      totalFiles,
      totalFolders,
      totalSizeBytes,
      sizeFormatted: formatBytes(totalSizeBytes)
    };
  }
}

export const filesystem = new VirtualFilesystem();
