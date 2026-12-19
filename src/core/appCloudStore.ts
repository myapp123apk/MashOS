import { collection, deleteDoc, doc, getDoc, getDocs, setDoc } from 'firebase/firestore';
import { ref, uploadString, getBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { db, auth, storage } from './firebase.ts';
import { filesystem } from './filesystem.ts';
import { userCloudSync } from './userCloudSync.ts';
import { appChangeTracker } from './appChangeTracker.ts';

export interface CloudProjectRecord<T = any> {
  id: string;
  name: string;
  appId: 'imageeditor' | 'converter' | 'board';
  updatedAt: number;
  createdAt: number;
  data: T;
  storagePath?: string;
}

const FIRESTORE_PROJECT_INLINE_LIMIT = 700000;
const sessionProjectsCache = new Map<string, CloudProjectRecord<any>[]>();

if (typeof window !== 'undefined') {
  window.addEventListener('mashos_before_logout', () => {
    sessionProjectsCache.clear();
  });
}

export function getCurrentCloudUserKey(): string {
  return filesystem.getUserKey();
}

function getLocalIndexKey(appId: string, userKey: string): string {
  return `${appId}_${userKey}`;
}

function readPendingIds(appId: string, _userKey: string): Set<string> {
  const state = userCloudSync.getAppState<Record<string, string[]>>('app_cloud_pending', {});
  return new Set(Array.isArray(state[appId]) ? state[appId] : []);
}

function writePendingIds(appId: string, _userKey: string, ids: Set<string>): void {
  const state = { ...userCloudSync.getAppState<Record<string, string[]>>('app_cloud_pending', {}) };
  state[appId] = Array.from(ids);
  userCloudSync.setAppState('app_cloud_pending', state);
}

function readMemoryProjectList<T>(localKey: string): CloudProjectRecord<T>[] {
  return [...(sessionProjectsCache.get(localKey) || [])];
}

function writeLocalProjectList<T>(localKey: string, list: CloudProjectRecord<T>[], _pendingIds: Set<string>): void {
  sessionProjectsCache.set(localKey, [...list]);
}

async function hydrateOffloadedRecord<T = any>(record: CloudProjectRecord<T>): Promise<CloudProjectRecord<T>> {
  const dataObj = record?.data as any;
  const sp = dataObj?._storagePath || record?.storagePath;
  if (!dataObj?._offloaded || !sp || !storage) {
    return record;
  }
  try {
    const sRef = ref(storage, sp);
    let jsonText = '';
    try {
      const bytes = await getBytes(sRef);
      jsonText = new TextDecoder().decode(bytes);
    } catch {
      const url = await getDownloadURL(sRef);
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      jsonText = await resp.text();
    }
    return {
      ...record,
      storagePath: sp,
      data: JSON.parse(jsonText) as T
    };
  } catch (e) {
    console.warn(`Failed to hydrate offloaded project ${record.id}:`, e);
    return record;
  }
}

export async function listUserCloudProjects<T = any>(
  appId: 'imageeditor' | 'converter' | 'board'
): Promise<CloudProjectRecord<T>[]> {
  const userKey = getCurrentCloudUserKey();
  const localKey = getLocalIndexKey(appId, userKey);
  const localRecords: CloudProjectRecord<T>[] = readMemoryProjectList<T>(localKey);

  if (db && auth?.currentUser && userKey !== 'local_guest') {
    try {
      const colRef = collection(db, 'users', userKey, `app_${appId}`);
      const snap = await getDocs(colRef);
      const remoteMap = new Map<string, CloudProjectRecord<T>>();
      snap.forEach((d) => {
        const item = d.data() as CloudProjectRecord<T>;
        if (item && item.id) remoteMap.set(item.id, item);
      });

      // Only retain local-only records that are genuinely pending offline sync;
      // otherwise respect cloud deletions when remote snapshot is authoritative.
      const pendingIds = readPendingIds(appId, userKey);
      for (const loc of localRecords) {
        const rem = remoteMap.get(loc.id);
        if (rem) {
          if (loc.updatedAt > rem.updatedAt && pendingIds.has(loc.id)) {
            remoteMap.set(loc.id, loc);
          } else if ((rem.data as any)?._offloaded && !(loc.data as any)?._offloaded && loc.updatedAt === rem.updatedAt) {
            remoteMap.set(loc.id, loc);
          }
        } else if (pendingIds.has(loc.id)) {
          remoteMap.set(loc.id, loc);
        }
      }

      const merged = Array.from(remoteMap.values()).sort((a, b) => b.updatedAt - a.updatedAt);
      writeLocalProjectList(localKey, merged, pendingIds);
      return merged;
    } catch (e) {
      console.warn(`Firestore load note (${appId}):`, e);
    }
  }

  return localRecords.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function saveUserCloudProject<T = any>(
  record: CloudProjectRecord<T>,
  fsMirror?: { folder: string; filename: string; content: string; mime?: string }
): Promise<boolean> {
  const userKey = getCurrentCloudUserKey();
  const localKey = getLocalIndexKey(record.appId, userKey);
  const pendingIds = readPendingIds(record.appId, userKey);

  const list = readMemoryProjectList<T>(localKey);
  const idx = list.findIndex((p) => p.id === record.id);
  if (idx >= 0) list[idx] = record;
  else list.unshift(record);
  writeLocalProjectList(localKey, list, pendingIds);

  // Mirror into MashOS Virtual Filesystem if requested
  if (fsMirror) {
    try {
      appChangeTracker.runWithApp(record.appId, () => {
        filesystem.saveFile(fsMirror.folder, fsMirror.filename, fsMirror.content, fsMirror.mime || 'application/json');
      });
    } catch { /* ignore */ }
  }

  // Persist to Firestore under user-specific subcollection (offload large blobs >700KB to Firebase Storage)
  if (db && auth?.currentUser && userKey !== 'local_guest') {
    const authUid = auth.currentUser.uid;
    try {
      let dataForFirestore: any = record.data;
      const rawDataJson = JSON.stringify(record.data ?? {});
      const dataByteSize = new Blob([rawDataJson]).size;

      if (dataByteSize > FIRESTORE_PROJECT_INLINE_LIMIT) {
        if (!storage) {
          throw new Error('Firebase Storage is unavailable for large project offload');
        }
        if (!filesystem.canStoreAdditionalBytes(dataByteSize)) {
          filesystem.notifyStorageQuotaExceeded(dataByteSize);
          throw new Error('Per-user 10 GB storage limit reached.');
        }
        const safeId = record.id.replace(/[^a-zA-Z0-9_-]/g, '_');
        const storagePath = `users/${authUid}/projects/${record.appId}/${safeId}.json`;
        await uploadString(ref(storage, storagePath), rawDataJson, 'raw', { contentType: 'application/json' });
        dataForFirestore = {
          _offloaded: true,
          _storagePath: storagePath,
          _byteSize: dataByteSize
        };
      }

      const payload = {
        id: record.id,
        name: record.name,
        appId: record.appId,
        createdAt: record.createdAt,
        updatedAt: record.updatedAt,
        ownerKey: userKey,
        ownerUid: authUid,
        data: dataForFirestore
      };

      const docRef = doc(db, 'users', userKey, `app_${record.appId}`, record.id);
      await setDoc(docRef, payload);
      pendingIds.delete(record.id);
      writePendingIds(record.appId, userKey, pendingIds);
      return true;
    } catch (e) {
      console.warn(`Firestore save deferred (${record.appId}):`, e);
      pendingIds.add(record.id);
      writePendingIds(record.appId, userKey, pendingIds);
      return false;
    }
  }

  pendingIds.add(record.id);
  writePendingIds(record.appId, userKey, pendingIds);
  return false;
}

export async function loadUserCloudProject<T = any>(
  appId: 'imageeditor' | 'converter' | 'board',
  id: string
): Promise<CloudProjectRecord<T> | null> {
  const userKey = getCurrentCloudUserKey();
  if (db && auth?.currentUser && userKey !== 'local_guest') {
    try {
      const snap = await getDoc(doc(db, 'users', userKey, `app_${appId}`, id));
      if (snap.exists()) {
        return await hydrateOffloadedRecord<T>(snap.data() as CloudProjectRecord<T>);
      }
    } catch { /* fallback to local */ }
  }
  const all = await listUserCloudProjects<T>(appId);
  const match = all.find((p) => p.id === id) || null;
  return match ? await hydrateOffloadedRecord<T>(match) : null;
}

export async function deleteUserCloudProject(
  appId: 'imageeditor' | 'converter' | 'board',
  id: string
): Promise<void> {
  const userKey = getCurrentCloudUserKey();
  const localKey = getLocalIndexKey(appId, userKey);
  let knownStoragePath: string | undefined;
  const pendingIds = readPendingIds(appId, userKey);
  const parsed = readMemoryProjectList(localKey);
  const target = parsed.find((p) => p.id === id);
  knownStoragePath = (target?.data as any)?._storagePath || target?.storagePath;
  const list = parsed.filter((p) => p.id !== id);
  writeLocalProjectList(localKey, list, pendingIds);
  pendingIds.delete(id);
  writePendingIds(appId, userKey, pendingIds);

  if (db && auth?.currentUser && userKey !== 'local_guest') {
    const authUid = auth.currentUser.uid;
    try {
      await deleteDoc(doc(db, 'users', userKey, `app_${appId}`, id));
    } catch { /* ignore */ }
    if (storage) {
      const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fallbackPath = knownStoragePath || `users/${authUid}/projects/${appId}/${safeId}.json`;
      try {
        await deleteObject(ref(storage, fallbackPath));
      } catch { /* ignore if never offloaded */ }
    }
  }
}

export function saveLocalDraft<T = any>(appId: string, key: string, data: T): void {
  const draftKey = `${appId}_${key}`;
  const state = { ...userCloudSync.getAppState<Record<string, any>>('app_drafts', {}) };
  state[draftKey] = data;
  userCloudSync.setAppState('app_drafts', state);
}

export function loadLocalDraft<T = any>(appId: string, key: string): T | null {
  const draftKey = `${appId}_${key}`;
  const state = userCloudSync.getAppState<Record<string, any>>('app_drafts', {});
  return draftKey in state ? (state[draftKey] as T) : null;
}
