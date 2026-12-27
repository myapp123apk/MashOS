import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  onIdTokenChanged,
  setPersistence,
  browserLocalPersistence,
  type Auth,
} from 'firebase/auth';
import { isVmSandboxMode } from './vmSandbox.ts';
import {
  getFirestore,
  type Firestore,
  doc,
  getDocFromServer,
  setLogLevel
} from 'firebase/firestore';
import {
  getStorage,
  type FirebaseStorage,
} from 'firebase/storage';
import firebaseAppletConfig from '../../firebase-applet-config.json';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
  };
}

export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null): never {
  const currentAuth = auth;
  const currentUser = currentAuth?.currentUser;
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentUser?.uid || null,
      email: currentUser?.email || null,
      emailVerified: currentUser?.emailVerified || null,
      isAnonymous: currentUser?.isAnonymous || null,
    },
    operationType,
    path
  };
  console.warn('Firestore Error caught:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

let app: FirebaseApp | null = null;
export let auth: Auth | null = null;
export let db: Firestore | null = null;
export let storage: FirebaseStorage | null = null;
export let isCloudConnected = false;
export let authPersistenceReady: Promise<void> = Promise.resolve();

let cachedIdToken: string | null = null;
let cachedIdTokenUid: string | null = null;
let cachedIdTokenExpiresAt = 0;
let inflightTokenReq: Promise<string | null> | null = null;
let authStateReadyResolved = false;

function decodeJwtExpMs(token: string): number {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return Date.now() + 60_000;
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = JSON.parse(atob(b64));
    if (typeof json?.exp === 'number') {
      return json.exp * 1000;
    }
  } catch { /* ignore */ }
  return Date.now() + 60_000;
}

export function initFirebase() {
  if (isVmSandboxMode()) {
    isCloudConnected = false;
    authPersistenceReady = Promise.resolve();
    return { app: null, auth: null, db: null, storage: null };
  }

  if (app) return { app, auth, db, storage };

  if (!firebaseAppletConfig || !firebaseAppletConfig.apiKey || !firebaseAppletConfig.projectId) {
    console.warn('Firebase configuration missing in firebase-applet-config.json.');
    isCloudConnected = false;
    return { app, auth, db, storage };
  }

  const config = {
    apiKey: firebaseAppletConfig.apiKey,
    authDomain: firebaseAppletConfig.authDomain,
    projectId: firebaseAppletConfig.projectId,
    storageBucket: firebaseAppletConfig.storageBucket,
    messagingSenderId: firebaseAppletConfig.messagingSenderId,
    appId: firebaseAppletConfig.appId,
  };

  try {
    const existingApps = getApps();
    app = existingApps.length > 0 ? existingApps[0] : initializeApp(config);
    auth = getAuth(app);
    authPersistenceReady = setPersistence(auth, browserLocalPersistence).catch(() => {});
    onIdTokenChanged(auth, (user) => {
      authStateReadyResolved = true;
      if (!user) {
        cachedIdToken = null;
        cachedIdTokenUid = null;
        cachedIdTokenExpiresAt = 0;
        return;
      }
      if (user.uid !== cachedIdTokenUid) {
        cachedIdToken = null;
        cachedIdTokenUid = user.uid;
        cachedIdTokenExpiresAt = 0;
      }
      void user.getIdToken().then((tok) => {
        if (auth?.currentUser?.uid === user.uid && tok) {
          cachedIdToken = tok;
          cachedIdTokenUid = user.uid;
          cachedIdTokenExpiresAt = decodeJwtExpMs(tok);
        }
      }).catch(() => {});
    });
    try {
      setLogLevel('error');
    } catch { /* ignore */ }

    const databaseId = (firebaseAppletConfig as Record<string, any>)?.firestoreDatabaseId;
    db = databaseId ? getFirestore(app, databaseId) : getFirestore(app);
    try {
      storage = getStorage(app);
    } catch {
      storage = null;
    }
    isCloudConnected = typeof navigator !== 'undefined' ? navigator.onLine : true;

    testConnection().catch(() => {});
  } catch (e) {
    console.warn("Firebase initialization warning:", e);
    isCloudConnected = false;
  }

  return { app, auth, db, storage };
}

export async function testConnection(): Promise<boolean> {
  if (!db) return false;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    isCloudConnected = true;
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.warn("Please check your Firebase configuration (client offline).");
    }
    isCloudConnected = typeof navigator !== 'undefined' ? navigator.onLine : false;
    return isCloudConnected;
  }
}

export const testCloudConnection = testConnection;

export async function getFirebaseIdToken(forceRefresh = false): Promise<string | null> {
  if (isVmSandboxMode() || !auth) return null;

  const user = auth.currentUser;
  if (
    !forceRefresh &&
    user &&
    cachedIdToken &&
    cachedIdTokenUid === user.uid &&
    cachedIdTokenExpiresAt - Date.now() > 120_000
  ) {
    return cachedIdToken;
  }

  if (!forceRefresh && inflightTokenReq) {
    return inflightTokenReq;
  }

  inflightTokenReq = (async () => {
    try {
      if (!authStateReadyResolved) {
        await (auth as any)?.authStateReady?.();
        authStateReadyResolved = true;
      }
      const cur = auth?.currentUser;
      if (!cur) {
        cachedIdToken = null;
        cachedIdTokenUid = null;
        cachedIdTokenExpiresAt = 0;
        return null;
      }
      const tok = await cur.getIdToken(forceRefresh);
      if (tok) {
        cachedIdToken = tok;
        cachedIdTokenUid = cur.uid;
        cachedIdTokenExpiresAt = decodeJwtExpMs(tok);
      }
      return tok;
    } catch {
      return null;
    } finally {
      inflightTokenReq = null;
    }
  })();

  return inflightTokenReq;
}

export async function establishServerProxySession(): Promise<void> {
  if (isVmSandboxMode()) return;
  const token = await getFirebaseIdToken();
  if (!token) return;
  try {
    await fetch('/api/auth/session', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      credentials: 'include'
    });
  } catch { /* ignore in offline mode */ }
}
