import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  setPersistence,
  browserSessionPersistence,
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
    authPersistenceReady = setPersistence(auth, browserSessionPersistence).catch(() => {});
    try {
      setLogLevel('error');
    } catch { /* ignore */ }

    const databaseId = firebaseAppletConfig?.firestoreDatabaseId;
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
  try {
    await (auth as any).authStateReady?.();
  } catch { /* ignore */ }
  if (!auth.currentUser) return null;
  try {
    return await auth.currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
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
