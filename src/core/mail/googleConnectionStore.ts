// MashOS Mail & Drive — Encrypted Persistent Google Connection Store (Firestore)
// Stores connected Google accounts per authenticated MashOS user under:
//   users/{uid}/google_connections/{accountId}
// Tokens are encrypted client-side with AES-256-GCM before being written to Firestore;
// plaintext accessToken/refreshToken fields are strictly excluded and rejected by firestore.rules.

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where
} from 'firebase/firestore';
import firebaseAppletConfig from '../../../firebase-applet-config.json';
import { auth, db, handleFirestoreError, OperationType } from '../firebase.ts';
import type { MailProviderId } from './types.ts';

const GOOGLE_CONNECTIONS_COLLECTION = 'google_connections';
const MAX_STORED_CONNECTIONS = 8;

export interface PersistedGoogleConnection {
  id: string; // e.g. gmail_a1b2c3...
  accountId: string; // e.g. gmail:user@gmail.com
  provider: MailProviderId;
  email: string;
  displayName: string;
  picture?: string;
  scope: string;
  accessToken: string; // empty string if decryption failed or expired-only metadata
  expiresAt: number;
  historyId?: string;
  lastSyncedAt?: number;
  messagesTotal?: number;
  threadsTotal?: number;
  needsUserAction: boolean;
  connectedAt: number;
  updatedAt: number;
  tokenDecrypted: boolean;
}

export interface SaveGoogleConnectionInput {
  provider: MailProviderId;
  email: string;
  displayName?: string;
  picture?: string;
  scope: string;
  accessToken: string;
  expiresAt: number;
  historyId?: string;
  lastSyncedAt?: number;
  messagesTotal?: number;
  threadsTotal?: number;
  needsUserAction?: boolean;
}

interface EncryptedTokenEnvelope {
  v: 1;
  accessToken: string;
  expiresAt: number;
  scope: string;
  email: string;
  uid: string;
}

const keyCache = new Map<string, Promise<CryptoKey>>();
const connectedAtCache = new Map<string, number>();

function textToBytes(str: string): Uint8Array {
  return new TextEncoder().encode(str);
}

function bytesToText(bytes: Uint8Array): string {
  return new TextDecoder().decode(bytes);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function normalizeEmail(email: string): string {
  return String(email || '').trim().toLowerCase();
}

export async function toGoogleConnectionDocId(provider: MailProviderId, email: string): Promise<string> {
  const cleanProvider = provider === 'outlook' || provider === 'yahoo' ? provider : 'gmail';
  const normalized = `${cleanProvider}:${normalizeEmail(email)}`;
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const digest = await crypto.subtle.digest('SHA-256', textToBytes(normalized) as unknown as BufferSource);
    const hex = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);
    return `${cleanProvider}_${hex}`;
  }
  let hash = 2166136261;
  for (let i = 0; i < normalized.length; i++) {
    hash ^= normalized.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `${cleanProvider}_${(hash >>> 0).toString(16)}`;
}

async function getAesKeyForUser(uid: string): Promise<CryptoKey> {
  const existing = keyCache.get(uid);
  if (existing) return existing;

  const promise = (async () => {
    if (typeof crypto === 'undefined' || !crypto.subtle) {
      throw new Error('Web Crypto API is unavailable in this environment.');
    }
    const projectId = String((firebaseAppletConfig as any)?.projectId || 'mashos').trim();
    const databaseId = String((firebaseAppletConfig as any)?.firestoreDatabaseId || 'default').trim();
    const secretMaterial = `${uid}::${projectId}::${databaseId}::mashos_google_conn_v1`;
    const baseKey = await crypto.subtle.importKey(
      'raw',
      textToBytes(secretMaterial) as unknown as BufferSource,
      'PBKDF2',
      false,
      ['deriveKey']
    );
    const salt = textToBytes(`mashos-google-session-${projectId}-${uid}`);
    return crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as unknown as BufferSource,
        iterations: 10000,
        hash: 'SHA-256'
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  })().catch((err) => {
    keyCache.delete(uid);
    throw err;
  });

  keyCache.set(uid, promise);
  return promise;
}

async function encryptTokenEnvelope(
  uid: string,
  envelope: EncryptedTokenEnvelope
): Promise<{ ciphertext: string; iv: string }> {
  const key = await getAesKeyForUser(uid);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = textToBytes(JSON.stringify(envelope));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    plaintext as unknown as BufferSource
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv)
  };
}

async function decryptTokenEnvelope(
  uid: string,
  ciphertext: string,
  iv: string
): Promise<EncryptedTokenEnvelope | null> {
  if (!ciphertext || !iv) return null;
  try {
    const key = await getAesKeyForUser(uid);
    const decrypted = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(iv) as unknown as BufferSource },
      key,
      base64ToBytes(ciphertext) as unknown as BufferSource
    );
    const parsed = JSON.parse(bytesToText(new Uint8Array(decrypted)));
    if (
      parsed &&
      parsed.v === 1 &&
      typeof parsed.accessToken === 'string' &&
      parsed.accessToken.length > 0 &&
      parsed.uid === uid
    ) {
      return parsed as EncryptedTokenEnvelope;
    }
    return null;
  } catch {
    return null;
  }
}

function getAuthenticatedUid(): string | null {
  const uid = auth?.currentUser?.uid;
  return typeof uid === 'string' && uid.trim() ? uid.trim() : null;
}

function buildSanitizedMetadataFields(input: {
  displayName?: string;
  picture?: string;
  historyId?: string;
  lastSyncedAt?: number;
  messagesTotal?: number;
  threadsTotal?: number;
  needsUserAction?: boolean;
}) {
  const extra: Record<string, unknown> = {};
  if (typeof input.displayName === 'string' && input.displayName.trim()) {
    extra.displayName = input.displayName.trim().slice(0, 120);
  }
  if (typeof input.picture === 'string' && input.picture.startsWith('https://') && input.picture.length <= 1024) {
    extra.picture = input.picture;
  }
  if (typeof input.historyId === 'string' && input.historyId.trim() && input.historyId.length <= 64) {
    extra.historyId = input.historyId.trim();
  }
  if (typeof input.lastSyncedAt === 'number' && Number.isFinite(input.lastSyncedAt) && input.lastSyncedAt >= 0) {
    extra.lastSyncedAt = Math.round(input.lastSyncedAt);
  }
  if (typeof input.messagesTotal === 'number' && Number.isFinite(input.messagesTotal) && input.messagesTotal >= 0) {
    extra.messagesTotal = Math.round(input.messagesTotal);
  }
  if (typeof input.threadsTotal === 'number' && Number.isFinite(input.threadsTotal) && input.threadsTotal >= 0) {
    extra.threadsTotal = Math.round(input.threadsTotal);
  }
  if (typeof input.needsUserAction === 'boolean') {
    extra.needsUserAction = input.needsUserAction;
  }
  return extra;
}

async function mapConnectionDoc(uid: string, docIdFallback: string, data: Record<string, any>): Promise<PersistedGoogleConnection | null> {
  const email = normalizeEmail(data.email);
  if (!email || !email.includes('@')) return null;

  const provider: MailProviderId =
    data.provider === 'outlook' || data.provider === 'yahoo' ? data.provider : 'gmail';
  const docId = String(data.id || docIdFallback);
  const connectedAt = Number(data.connectedAt || 0) || Date.now();
  connectedAtCache.set(`${uid}:${docId}`, connectedAt);

  const decrypted = await decryptTokenEnvelope(
    uid,
    typeof data.ciphertext === 'string' ? data.ciphertext : '',
    typeof data.iv === 'string' ? data.iv : ''
  );

  const expiresAt = Number(decrypted?.expiresAt || data.expiresAt || 0) || 0;
  const scope = String(decrypted?.scope || data.scope || '').slice(0, 2048);

  return {
    id: docId,
    accountId: `${provider}:${email}`,
    provider,
    email,
    displayName: String(data.displayName || email.split('@')[0]).slice(0, 120),
    picture: typeof data.picture === 'string' && data.picture.startsWith('https://') ? data.picture : undefined,
    scope,
    accessToken: decrypted?.accessToken || '',
    expiresAt,
    historyId: typeof data.historyId === 'string' && data.historyId ? data.historyId : undefined,
    lastSyncedAt: typeof data.lastSyncedAt === 'number' ? data.lastSyncedAt : undefined,
    messagesTotal: typeof data.messagesTotal === 'number' ? data.messagesTotal : undefined,
    threadsTotal: typeof data.threadsTotal === 'number' ? data.threadsTotal : undefined,
    needsUserAction: Boolean(data.needsUserAction),
    connectedAt,
    updatedAt: Number(data.updatedAt || connectedAt) || connectedAt,
    tokenDecrypted: Boolean(decrypted?.accessToken)
  };
}

export async function loadGoogleConnectionsFromFirestore(): Promise<PersistedGoogleConnection[]> {
  const uid = getAuthenticatedUid();
  if (!uid || !db) return [];

  const path = `users/${uid}/${GOOGLE_CONNECTIONS_COLLECTION}`;
  let snap;
  try {
    snap = await getDocs(
      query(
        collection(db, 'users', uid, GOOGLE_CONNECTIONS_COLLECTION),
        where('ownerUid', '==', uid),
        limit(MAX_STORED_CONNECTIONS)
      )
    );
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      handleFirestoreError(error, OperationType.LIST, path);
    }
    throw error;
  }

  const results: PersistedGoogleConnection[] = [];
  for (const docSnap of snap.docs) {
    const mapped = await mapConnectionDoc(uid, docSnap.id, docSnap.data() || {});
    if (mapped) results.push(mapped);
  }

  return results;
}

export function subscribeGoogleConnectionsFromFirestore(
  uid: string,
  onUpdate: (payload: { connections: PersistedGoogleConnection[]; removedAccountIds: string[]; isInitial: boolean }) => void
): () => void {
  if (!uid || !db) return () => {};
  const path = `users/${uid}/${GOOGLE_CONNECTIONS_COLLECTION}`;
  const q = query(
    collection(db, 'users', uid, GOOGLE_CONNECTIONS_COLLECTION),
    where('ownerUid', '==', uid),
    limit(MAX_STORED_CONNECTIONS)
  );
  let active = true;
  let initialSnapshot = true;

  const unsub = onSnapshot(
    q,
    (snap) => {
      if (!active || getAuthenticatedUid() !== uid) return;
      const removedAccountIds: string[] = [];
      for (const change of snap.docChanges()) {
        if (change.type === 'removed') {
          const data = change.doc.data() || {};
          const email = normalizeEmail(data.email);
          const provider: MailProviderId =
            data.provider === 'outlook' || data.provider === 'yahoo' ? data.provider : 'gmail';
          if (email && email.includes('@')) {
            removedAccountIds.push(`${provider}:${email}`);
          }
          connectedAtCache.delete(`${uid}:${change.doc.id}`);
        }
      }
      const isInitial = initialSnapshot;
      initialSnapshot = false;

      void (async () => {
        const connections: PersistedGoogleConnection[] = [];
        for (const docSnap of snap.docs) {
          const mapped = await mapConnectionDoc(uid, docSnap.id, docSnap.data() || {});
          if (mapped) connections.push(mapped);
        }
        if (!active || getAuthenticatedUid() !== uid) return;
        onUpdate({ connections, removedAccountIds, isInitial });
      })();
    },
    (error) => {
      const code = (error as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    }
  );

  return () => {
    active = false;
    try {
      unsub();
    } catch { /* ignore */ }
  };
}

export async function saveGoogleConnectionToFirestore(input: SaveGoogleConnectionInput): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid || !db) return;

  const email = normalizeEmail(input.email);
  if (!email || !email.includes('@')) return;
  if (!input.accessToken) return;

  const provider: MailProviderId =
    input.provider === 'outlook' || input.provider === 'yahoo' ? input.provider : 'gmail';
  const docId = await toGoogleConnectionDocId(provider, email);
  const cacheKey = `${uid}:${docId}`;
  const path = `users/${uid}/${GOOGLE_CONNECTIONS_COLLECTION}/${docId}`;
  const docRef = doc(db, 'users', uid, GOOGLE_CONNECTIONS_COLLECTION, docId);

  const now = Date.now();
  const safeScope = String(input.scope || 'https://www.googleapis.com/auth/gmail.modify').trim().slice(0, 2048);
  const expiresAt = Math.max(0, Math.round(Number(input.expiresAt) || now + 3500_000));

  const { ciphertext, iv } = await encryptTokenEnvelope(uid, {
    v: 1,
    accessToken: input.accessToken,
    expiresAt,
    scope: safeScope,
    email,
    uid
  });

  let existingConnectedAt = connectedAtCache.get(cacheKey);
  if (existingConnectedAt === undefined) {
    try {
      const existingSnap = await getDoc(docRef);
      if (existingSnap.exists()) {
        const existingData = existingSnap.data();
        const ts = Number(existingData?.connectedAt || 0);
        if (ts > 0) {
          existingConnectedAt = ts;
          connectedAtCache.set(cacheKey, ts);
        }
      }
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  }

  const metaFields = buildSanitizedMetadataFields({
    displayName: input.displayName || email.split('@')[0],
    picture: input.picture,
    historyId: input.historyId,
    lastSyncedAt: input.lastSyncedAt ?? now,
    messagesTotal: input.messagesTotal,
    threadsTotal: input.threadsTotal,
    needsUserAction: input.needsUserAction ?? false
  });

  if (existingConnectedAt !== undefined) {
    try {
      await updateDoc(docRef, {
        scope: safeScope,
        ciphertext,
        iv,
        expiresAt,
        updatedAt: now,
        ...metaFields
      });
      return;
    } catch (error) {
      const code = (error as { code?: string })?.code || '';
      if (code === 'permission-denied') {
        handleFirestoreError(error, OperationType.UPDATE, path);
      }
      if (code !== 'not-found') {
        throw error;
      }
      connectedAtCache.delete(cacheKey);
    }
  }

  const connectedAt = now;
  const payload = {
    id: docId,
    ownerUid: uid,
    provider: provider === 'gmail' ? 'gmail' : 'google',
    email,
    scope: safeScope,
    ciphertext,
    iv,
    expiresAt,
    connectedAt,
    updatedAt: now,
    ...metaFields
  };

  try {
    await setDoc(docRef, payload);
    connectedAtCache.set(cacheKey, connectedAt);
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'permission-denied') {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
    throw error;
  }
}

export async function updateGoogleConnectionMetaInFirestore(
  provider: MailProviderId,
  email: string,
  meta: {
    displayName?: string;
    picture?: string;
    historyId?: string;
    lastSyncedAt?: number;
    messagesTotal?: number;
    threadsTotal?: number;
    needsUserAction?: boolean;
  }
): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid || !db) return;

  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return;
  const docId = await toGoogleConnectionDocId(provider, cleanEmail);
  const path = `users/${uid}/${GOOGLE_CONNECTIONS_COLLECTION}/${docId}`;
  const docRef = doc(db, 'users', uid, GOOGLE_CONNECTIONS_COLLECTION, docId);
  const fields = buildSanitizedMetadataFields(meta);
  if (Object.keys(fields).length === 0) return;

  try {
    await updateDoc(docRef, {
      ...fields,
      updatedAt: Date.now()
    });
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') return;
    if (code === 'permission-denied') {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
}

export async function deleteGoogleConnectionFromFirestore(
  provider: MailProviderId,
  email: string
): Promise<void> {
  const uid = getAuthenticatedUid();
  if (!uid || !db) return;

  const cleanEmail = normalizeEmail(email);
  if (!cleanEmail) return;
  const docId = await toGoogleConnectionDocId(provider, cleanEmail);
  const path = `users/${uid}/${GOOGLE_CONNECTIONS_COLLECTION}/${docId}`;
  connectedAtCache.delete(`${uid}:${docId}`);

  try {
    await deleteDoc(doc(db, 'users', uid, GOOGLE_CONNECTIONS_COLLECTION, docId));
  } catch (error) {
    const code = (error as { code?: string })?.code || '';
    if (code === 'not-found') return;
    if (code === 'permission-denied') {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

export function clearGoogleConnectionCryptoCache(): void {
  keyCache.clear();
  connectedAtCache.clear();
}
