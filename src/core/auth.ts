import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  fetchSignInMethodsForEmail,
  updateProfile as fbUpdateProfile,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendEmailVerification,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged,
  type User
} from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  query,
  setDoc,
  where,
  type DocumentData,
  type DocumentReference,
  type DocumentSnapshot,
  type Query,
  type QuerySnapshot
} from 'firebase/firestore';
import {
  auth,
  db,
  initFirebase,
  authPersistenceReady,
  establishServerProxySession,
  OperationType,
  handleFirestoreError
} from './firebase.ts';
import { lockScreenManager } from './lockScreen.ts';
import { escapeHTML, isSafeImageUrl, refreshIcons, safeGetItem, safeRemoveItem, safeSetItem } from './utils.ts';
import { getVmSandboxOs, isVmSandboxMode } from './vmSandbox.ts';
import type { UserAccount } from './types.ts';

const USERNAME_STORAGE_KEY = 'mashos_username';
const LAST_ACCOUNT_STORAGE_KEY = 'mashos_last_account';
const ACCOUNT_MAP_STORAGE_KEY = 'mashos_account_map';

if (typeof window !== 'undefined') {
  window.addEventListener('unhandledrejection', (event) => {
    const reasonStr = event.reason?.message || (typeof event.reason === 'string' ? event.reason : '');
    if (
      reasonStr.includes('Pending promise was never set') ||
      reasonStr.includes('INTERNAL ASSERTION FAILED') ||
      reasonStr.includes('popup-closed-by-user') ||
      reasonStr.includes('cancelled-popup-request')
    ) {
      event.preventDefault();
    }
  });
}

export function isValidMoId(value: unknown): value is string {
  return typeof value === 'string' && /^MO\d{4}$/.test(value.trim().toUpperCase());
}

export function normalizeMoId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const upper = value.trim().toUpperCase();
  return /^MO\d{4}$/.test(upper) ? upper : undefined;
}

export function isStrictEmailAddress(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim().toLowerCase();
  if (!trimmed || trimmed.length > 254 || /\s/.test(trimmed)) return false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return false;
  if (trimmed.endsWith('@mashos.cloud') || trimmed.endsWith('@mashos.local')) return false;
  const domain = trimmed.split('@')[1] || '';
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;
  return true;
}

// Generate permanent CSPRNG MashOS ID (MO + 4 random digits, e.g. MO4912)
export function generateRandomUserId(): string {
  const buf = new Uint32Array(1);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(buf);
  } else {
    buf[0] = Math.floor(Math.random() * 9000);
  }
  const num = 1000 + (buf[0] % 9000);
  return `MO${num}`;
}

export type AuthView = 'quick_unlock' | 'choice' | 'login' | 'flashcards' | 'signup' | 'forgot_password';

export interface FlashcardItem {
  badge: string;
  category: string;
  title: string;
  description: string;
  tags: string[];
}

export const FLASHCARD_ITEMS: FlashcardItem[] = [
  {
    badge: '🖥️',
    category: 'DESKTOP LAUNCHERS',
    title: 'MashOS, Windows 11 & macOS Launchers',
    description: 'Personalize your workspace experience with 3 full makeover launchers: standard MashOS with quick dock, Windows 11 Makeover with centered taskbar & glass start menu, or macOS Makeover with top menubar & dynamic floating bottom dock.',
    tags: ['Windows 11', 'macOS Dock', 'Workspaces']
  },
  {
    badge: '📑',
    category: 'CORE PRODUCTIVITY SUITE',
    title: 'Docs, Sheets, Slides, Notes & Code Studio',
    description: 'Complete built-in office suite: write formatted documents in Docs, calculate with table formulas in Sheets, design slide presentations, jot notes, and develop code in Code Studio with multi-language execution.',
    tags: ['Docs', 'Spreadsheets', 'Code Studio']
  },
  {
    badge: '🎨',
    category: 'CREATIVE STUDIO',
    title: 'Editor, Converter & Board',
    description: 'Retouch layered images in Editor, convert files locally in Converter, and sketch architecture diagrams on an infinite canvas in Board.',
    tags: ['Editor', 'Converter', 'Board']
  },
  {
    badge: '🎮',
    category: 'WEBGL GAMES',
    title: 'Speed Racer, Chess, Ping Pong & More',
    description: 'Play high-speed WebGL games directly on your desktop: Speed Racer with realistic vehicle physics and multiple camera angles, Chess Master with AI engine, Ping Pong, Carrom board physics, and classic Solitaire.',
    tags: ['Speed Racer', 'Chess', 'Ping Pong']
  },
  {
    badge: '🛠️',
    category: 'SYSTEM UTILITIES',
    title: 'Terminal CLI, Command Palette & Diagnostics',
    description: 'High-power system utilities: MashShell Terminal, Ctrl+Space Global Command Palette, System Diagnostics, Calculator, live Weather with GPS coordinates, and complete Settings controls.',
    tags: ['Terminal', 'Command Palette', 'Diagnostics']
  },
  {
    badge: '🤖',
    category: 'AUTONOMOUS AI',
    title: 'ATLAS Operating Intelligence',
    description: 'Autonomous AI operating assistant integrated into MashOS. Ask ATLAS to execute system commands, analyze files, write code, and streamline your everyday multi-step workflow.',
    tags: ['Autonomous Agent', 'Streaming', 'Automation']
  },
  {
    badge: '💬',
    category: 'REAL-TIME CHAT & CLOUD',
    title: 'Chat, Virtual Filesystem & Firestore Sync',
    description: 'Communicate using permanent MashOS IDs (MOxxxx) and manage your Unix-like virtual filesystem (/Home, /Desktop, /Documents) synchronized to Firebase Firestore.',
    tags: ['Live Chat', 'Firestore Storage', 'MOxxxx ID']
  },
  {
    badge: '🎨',
    category: 'THEMES & WIDGETS',
    title: '6 Aesthetic Themes & Desktop Widgets',
    description: 'Tailor your OS aesthetic with 6 dynamic themes (Light, Dark, Matrix Green, Cyberpunk Neon, Ocean Blue, AMOLED Dark), customizable icon scaling, and live desktop widgets.',
    tags: ['6 Visual Themes', 'Desktop Widgets', 'Custom Icons']
  }
];

export const PRESET_AVATARS = ['🧬', '🚀', '⚡', '👑', '🎨', '💻', '🏎️', '🌟', '🔥', '🎯'];

/**
 * Returns true if the device is currently on the lock screen or login/signup authentication screen
 */
export function isScreenLockedOrLogin(): boolean {
  if (isVmSandboxMode()) return false;
  if (typeof document === 'undefined') return false;

  const startup = document.getElementById('startup-screen');
  if (startup && !startup.classList.contains('hidden') && startup.style.display !== 'none') return true;

  const shutdown = document.getElementById('shutdown-screen');
  if (shutdown && !shutdown.classList.contains('hidden') && shutdown.style.display !== 'none') return true;

  const lock = document.getElementById('lock-screen');
  if (lock && !lock.classList.contains('hidden') && lock.style.display !== 'none') return true;

  const authEl = document.getElementById('auth-screen');
  if (authEl && !authEl.classList.contains('hidden') && authEl.style.display !== 'none') return true;

  const osContainer = document.getElementById('os-container');
  if (!osContainer || osContainer.classList.contains('hidden') || osContainer.style.display === 'none') return true;

  if (sessionStorage.getItem('mashos_session_unlocked') !== 'true') return true;

  return false;
}

if (typeof window !== 'undefined') {
  (window as any).isScreenLockedOrLogin = isScreenLockedOrLogin;
}

function sanitizeDocKey(raw: string): string {
  return (raw || '').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '_') || 'user';
}

function stripSensitiveFields<T extends Record<string, any>>(obj: T): Omit<T, 'password'> {
  const { password: _p, ...rest } = obj || {};
  return rest;
}

function stripCloudTransientFields<T extends Record<string, any>>(obj: T): Record<string, any> {
  const { password: _p, cloudMoVerified: _v, ...rest } = obj || {};
  const cleaned: Record<string, any> = {};
  for (const [k, v] of Object.entries(rest)) {
    if (v !== undefined) {
      cleaned[k] = v;
    }
  }
  return cleaned;
}

export class AuthManager {
  private currentUser: UserAccount | null = null;
  private onUserChangeCallbacks: Array<(user: UserAccount | null) => void> = [];

  public authView: AuthView = 'quick_unlock';
  public flashcardIndex: number = 0;
  public selectedAvatar: string = '🧬';
  private swipeInitialized: boolean = false;
  private avatarDelegationInitialized: boolean = false;
  private isAuthenticating: boolean = false;
  private verifyingCloudIdentity: boolean = false;
  private initialAuthHandled: boolean = false;
  private pendingFreshWipeSignOut: Promise<void> | null = null;
  private forgotPasswordEmail: string = '';

  constructor() {
    if (isVmSandboxMode()) {
      if (typeof window !== 'undefined') {
        const enterVm = () => this.enterVmSandboxGuest();
        if (document.readyState === 'loading') {
          window.addEventListener('DOMContentLoaded', enterVm);
        } else {
          enterVm();
        }
      }
      return;
    }

    initFirebase();
    this.migrateAndScrubLegacyAuthStorage();
    this.initAuthState();

    if (typeof window !== 'undefined') {
      const onReady = () => {
        this.setupAuthScreen();
        this.initFlashcardSwipe();
      };
      if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', onReady);
      } else {
        queueMicrotask(onReady);
      }
    }
  }

  private enterVmSandboxGuest() {
    const vmOs = getVmSandboxOs();
    const vmDisplayName =
      vmOs === 'win11' ? 'Windows 11 Guest' : vmOs === 'macos' ? 'macOS Guest' : 'Guest User';
    const vmEmoji = vmOs === 'win11' ? '🪟' : vmOs === 'macos' ? '🍎' : '🖥️';
    const guestAccount: UserAccount = {
      uid: 'vm-sandbox-guest',
      username: 'guest',
      cleanUsername: 'guest',
      fullname: vmDisplayName,
      userId: '',
      email: '',
      createdAt: Date.now(),
      emoji: vmEmoji,
      cloudMoVerified: false
    };
    this.currentUser = guestAccount;
    if (typeof window !== 'undefined') {
      (window as any).currentUserAccount = guestAccount;
    }
    this.syncUserIdentityAcrossUI(guestAccount);
    document.getElementById('startup-screen')?.classList.add('hidden');
    document.getElementById('lock-screen')?.classList.add('hidden');
    document.getElementById('auth-screen')?.classList.add('hidden');
    document.getElementById('os-container')?.classList.remove('hidden');
    (window as any).MashCore?.files?.init?.();
    (window as any).MashUI?.renderDesktopShortcuts?.();
  }

  private migrateAndScrubLegacyAuthStorage() {
    try {
      if (typeof localStorage === 'undefined') return;
      let existingUsername = (safeGetItem(USERNAME_STORAGE_KEY) || '').trim();
      if (!existingUsername) {
        for (const legacyKey of ['mashos_active_user', 'mashos_last_user']) {
          const raw = safeGetItem(legacyKey);
          if (!raw) continue;
          try {
            const parsed = JSON.parse(raw);
            const candidate = String(parsed?.username || parsed?.email || parsed?.cleanUsername || '').trim();
            if (candidate) {
              existingUsername = candidate;
              break;
            }
          } catch { /* ignore */ }
        }
        if (existingUsername) {
          safeSetItem(USERNAME_STORAGE_KEY, existingUsername);
        }
      }

      this.scrubNonUsernameLocalStorage(true);
    } catch { /* ignore */ }
  }

  private scrubNonUsernameLocalStorage(preserveUidWidgetCaches = false) {
    try {
      if (typeof localStorage === 'undefined') return;
      const keepKeys = new Set([
        USERNAME_STORAGE_KEY,
        LAST_ACCOUNT_STORAGE_KEY,
        ACCOUNT_MAP_STORAGE_KEY,
        'mashos_host_launcher_mode',
        'mashos_preserved_wallpaper'
      ]);
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (!key || keepKeys.has(key) || key.startsWith('firebase:')) continue;
        if (preserveUidWidgetCaches && key.startsWith('mashos_widgets_v2_') && key !== 'mashos_widgets_v2_guest') {
          continue;
        }
        safeRemoveItem(key);
      }
    } catch { /* ignore */ }
  }

  public getStoredUsername(): string {
    if (isVmSandboxMode()) return '';
    return (safeGetItem(USERNAME_STORAGE_KEY) || '').trim();
  }

  public saveStoredUsername(usernameOrEmail: string | null | undefined) {
    if (isVmSandboxMode()) return;
    const clean = (usernameOrEmail || '').trim().slice(0, 254);
    if (!clean) return;
    safeSetItem(USERNAME_STORAGE_KEY, clean);
  }

  public getAccountKey(identifier: string): string {
    return `acc_${sanitizeDocKey(identifier)}`;
  }

  public isVerifyingCloudIdentity(): boolean {
    return this.verifyingCloudIdentity;
  }

  public getLastUser(): UserAccount | null {
    const active = this.getCurrentUser();
    if (active && (active.cloudMoVerified || isValidMoId(active.userId) || active.email)) return active;

    try {
      const raw = safeGetItem(LAST_ACCOUNT_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && parsed.uid) {
          return parsed as UserAccount;
        }
      }
    } catch { /* ignore */ }
    return null;
  }

  public getCurrentUser(): UserAccount | null {
    return this.currentUser;
  }

  public getDisplayUser(): UserAccount | null {
    if (this.currentUser) return this.currentUser;
    if (!isVmSandboxMode() && auth?.currentUser) {
      return this.buildFallbackAccount(auth.currentUser);
    }
    return null;
  }

  public isEmailVerified(): boolean {
    return true;
  }

  public isFirebaseEmailVerified(): boolean {
    const fbUser = auth?.currentUser;
    if (!fbUser) return false;
    const email = (fbUser.email || '').trim().toLowerCase();
    if (!email || email.endsWith('@mashos.cloud') || email.endsWith('@mashos.local')) {
      return false;
    }
    return Boolean(fbUser.emailVerified);
  }

  public async sendOptionalVerificationEmail(): Promise<void> {
    const fbUser = auth?.currentUser;
    if (!fbUser || !fbUser.email || !isStrictEmailAddress(fbUser.email)) {
      throw new Error('Sign in with a valid personal email address to verify your email.');
    }
    try {
      await fbUser.reload();
    } catch { /* ignore transient offline reload */ }
    if (fbUser.emailVerified) {
      return;
    }
    try {
      await sendEmailVerification(fbUser);
    } catch (err: any) {
      throw this.mapFirebaseAuthError(err);
    }
  }

  public async refreshOptionalEmailVerification(): Promise<boolean> {
    const fbUser = auth?.currentUser;
    if (!fbUser) return false;
    await fbUser.reload();
    return this.isFirebaseEmailVerified();
  }

  public onUserChange(cb: (user: UserAccount | null) => void) {
    this.onUserChangeCallbacks.push(cb);
  }

  private notifyUserChange(user: UserAccount | null) {
    const finalUser = user ? (stripSensitiveFields(user as any) as UserAccount) : null;
    if (finalUser) {
      const normalized = normalizeMoId(finalUser.userId);
      if (normalized) finalUser.userId = normalized;
      else delete finalUser.userId;
    }

    this.currentUser = finalUser;
    if (finalUser) {
      this.saveStoredUsername(finalUser.username || finalUser.email || finalUser.cleanUsername);

      // Persist verified user profile for reliable offline & reload recovery
      try {
        const cachedAccount: UserAccount = {
          uid: finalUser.uid,
          username: finalUser.username,
          cleanUsername: finalUser.cleanUsername,
          fullname: finalUser.fullname,
          userId: finalUser.userId,
          email: finalUser.email,
          createdAt: finalUser.createdAt || Date.now(),
          emoji: finalUser.emoji,
          photoURL: finalUser.photoURL,
          cloudMoVerified: finalUser.cloudMoVerified
        };
        safeSetItem(LAST_ACCOUNT_STORAGE_KEY, JSON.stringify(cachedAccount));

        if (finalUser.email && isStrictEmailAddress(finalUser.email)) {
          const rawMap = safeGetItem(ACCOUNT_MAP_STORAGE_KEY);
          const map: Record<string, string> = rawMap ? JSON.parse(rawMap) : {};
          const targetEmail = finalUser.email.trim();
          if (finalUser.cleanUsername) map[finalUser.cleanUsername.toLowerCase().trim()] = targetEmail;
          if (finalUser.username) map[finalUser.username.toLowerCase().trim()] = targetEmail;
          if (finalUser.userId) map[finalUser.userId.toUpperCase().trim()] = targetEmail;
          safeSetItem(ACCOUNT_MAP_STORAGE_KEY, JSON.stringify(map));
        }
      } catch { /* ignore */ }
      if (finalUser.uid && typeof localStorage !== 'undefined') {
        try {
          const activeWidgetKey = `mashos_widgets_v2_${finalUser.uid}`;
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const key = localStorage.key(i);
            if (key && key.startsWith('mashos_widgets_v2_') && key !== activeWidgetKey) {
              safeRemoveItem(key);
            }
          }
        } catch { /* ignore */ }
      }
      if (typeof window !== 'undefined') {
        (window as any).currentUserAccount = finalUser;
      }
    } else if (typeof window !== 'undefined') {
      (window as any).currentUserAccount = null;
    }

    try {
      this.syncUserIdentityAcrossUI(finalUser);
    } catch (err) {
      console.warn('UI identity sync warning:', err);
    }
    this.onUserChangeCallbacks.forEach((cb) => {
      try {
        cb(finalUser);
      } catch (err) {
        console.warn('User change listener warning:', err);
      }
    });
    if (typeof window !== 'undefined') {
      try {
        window.dispatchEvent(new CustomEvent('mashos_user_changed', { detail: finalUser }));
      } catch (err) {
        console.warn('User changed event warning:', err);
      }
    }
    try {
      lockScreenManager.updateUserBadge();
    } catch { /* ignore */ }
  }

  private isDeletedAuthError(err: any): boolean {
    const code = String(err?.code || '');
    return (
      code === 'auth/user-not-found' ||
      code === 'auth/user-disabled' ||
      code === 'auth/user-token-expired' ||
      code === 'auth/invalid-user-token'
    );
  }

  private async initAuthState() {
    if (isVmSandboxMode()) return;

    // A brand-new browser tab starts with an empty sessionStorage.
    // Register the fresh-tab cleanup promise synchronously so an immediate login attempt waits instead of being signed out mid-flight.
    const TAB_BOOT_KEY = 'mashos_tab_booted';
    const isFreshBrowserTab = !sessionStorage.getItem(TAB_BOOT_KEY);
    if (isFreshBrowserTab) {
      sessionStorage.setItem(TAB_BOOT_KEY, '1');
      sessionStorage.removeItem('mashos_session_unlocked');
      this.pendingFreshWipeSignOut = (async () => {
        await authPersistenceReady;
        if (
          auth?.currentUser &&
          !this.isAuthenticating &&
          sessionStorage.getItem('mashos_session_unlocked') !== 'true'
        ) {
          try {
            await signOut(auth);
          } catch { /* ignore */ }
        }
      })().finally(() => {
        this.pendingFreshWipeSignOut = null;
      });
      await this.pendingFreshWipeSignOut;
    } else {
      await authPersistenceReady;
    }

    if (auth) {
      onAuthStateChanged(auth, async (user: User | null) => {
        if (this.pendingFreshWipeSignOut) {
          await this.pendingFreshWipeSignOut;
          user = auth?.currentUser || null;
        }
        if (this.isAuthenticating) {
          return;
        }
        const isFirstAuthEvent = !this.initialAuthHandled;
        this.initialAuthHandled = true;
        const isSessionUnlocked = sessionStorage.getItem('mashos_session_unlocked') === 'true';

        if (user) {
          this.verifyingCloudIdentity = true;
          const provisionalAccount =
            this.currentUser?.uid === user.uid ? this.currentUser : this.buildFallbackAccount(user);
          try {
            this.syncUserIdentityAcrossUI(provisionalAccount);
          } catch { /* ignore */ }
          lockScreenManager.updateUserBadge();
          try {
            if (typeof navigator === 'undefined' || navigator.onLine) {
              try {
                await user.reload();
              } catch (reloadErr: any) {
                if (this.isDeletedAuthError(reloadErr)) {
                  sessionStorage.removeItem('mashos_session_unlocked');
                  try { if (auth) await signOut(auth); } catch { /* ignore */ }
                  this.verifyingCloudIdentity = false;
                  this.notifyUserChange(null);
                  lockScreenManager.lock(false);
                  this.setupAuthScreen();
                  return;
                }
              }
            }

            if (!auth?.currentUser || auth.currentUser.uid !== user.uid) {
              this.verifyingCloudIdentity = false;
              return;
            }

            let account: UserAccount;
            try {
              account = await this.withTimeout(
                this.resolveCloudAccount(user),
                8000,
                'resolveCloudAccount'
              );
            } catch (resolveErr) {
              console.warn('Cloud profile lookup timed out, using Firebase fallback:', resolveErr);
              account = this.currentUser?.uid === user.uid ? this.currentUser : this.buildFallbackAccount(user);
            }

            if (!auth?.currentUser || auth.currentUser.uid !== user.uid) {
              this.verifyingCloudIdentity = false;
              return;
            }

            this.verifyingCloudIdentity = false;
            this.notifyUserChange(account);

            if (isValidMoId(account.userId)) {
              const authEmail = account.email || user.email || `${account.cleanUsername}@mashos.cloud`;
              this.syncDirectoryAndPublicRecords(account, authEmail).catch(() => {});
            }

            establishServerProxySession().catch(() => {});
            if (isSessionUnlocked) {
              this.showDesktopUI(account);
            } else {
              lockScreenManager.lock(false);
              if (!isFirstAuthEvent || this.authView === 'quick_unlock' || this.authView === 'choice') {
                this.setupAuthScreen();
              }
            }
          } catch (err) {
            console.warn('Cloud identity verification error:', err);
            this.verifyingCloudIdentity = false;
            if (auth?.currentUser && auth.currentUser.uid === user.uid) {
              const fallback = this.currentUser?.uid === user.uid ? this.currentUser : this.buildFallbackAccount(user);
              this.notifyUserChange(fallback);
              if (isSessionUnlocked) {
                this.showDesktopUI(fallback);
              } else {
                lockScreenManager.updateUserBadge();
              }
            } else {
              lockScreenManager.updateUserBadge();
            }
          }
        } else {
          // No active Firebase Auth session -> keep only stored username and route to login/choice
          this.verifyingCloudIdentity = false;
          sessionStorage.removeItem('mashos_session_unlocked');
          const hadCurrentUser = Boolean(this.currentUser);
          this.notifyUserChange(null);
          lockScreenManager.lock(false);
          if (hadCurrentUser || !isFirstAuthEvent || this.authView === 'quick_unlock' || this.authView === 'choice') {
            this.setupAuthScreen();
          }
        }
      });
    } else {
      sessionStorage.removeItem('mashos_session_unlocked');
      lockScreenManager.lock(false);
      this.setupAuthScreen();
    }
  }

  private withTimeout<T>(promise: Promise<T>, ms: number, label = 'operation'): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`Timeout after ${ms}ms (${label})`)), ms);
    });
    return Promise.race([promise, timeoutPromise]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  private buildFallbackAccount(firebaseUser: User): UserAccount {
    const uid = firebaseUser.uid;
    const rawEmail = (firebaseUser.email || '').trim().toLowerCase();
    const cleanUsername = sanitizeDocKey(rawEmail ? rawEmail.split('@')[0] : 'user_' + uid.slice(0, 6)).slice(0, 120);
    const cached = this.getLastUser();
    const matchedCached = cached && cached.uid === uid ? cached : null;
    const validMoId = normalizeMoId(matchedCached?.userId);
    return {
      uid,
      username: String(matchedCached?.username || rawEmail || cleanUsername).slice(0, 120),
      cleanUsername: String(matchedCached?.cleanUsername || cleanUsername).slice(0, 120),
      fullname: String(matchedCached?.fullname || firebaseUser.displayName || rawEmail || cleanUsername).slice(0, 120),
      email: String(matchedCached?.email || rawEmail || `${cleanUsername}@mashos.cloud`).slice(0, 254),
      ...(validMoId ? { userId: validMoId } : {}),
      createdAt: Number(matchedCached?.createdAt || Date.now()),
      photoURL:
        (matchedCached?.photoURL && isSafeImageUrl(matchedCached.photoURL) ? matchedCached.photoURL : undefined) ||
        (firebaseUser.photoURL && isSafeImageUrl(firebaseUser.photoURL) ? firebaseUser.photoURL : undefined),
      emoji: String(matchedCached?.emoji || '🧬').slice(0, 32),
      cloudMoVerified: Boolean(validMoId && matchedCached?.cloudMoVerified)
    };
  }

  private async fetchServerDocSafe(ref: DocumentReference<DocumentData>): Promise<DocumentSnapshot<DocumentData> | null> {
    if (!db) return null;
    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        return await this.withTimeout(getDocFromServer(ref), 4000, 'getDocFromServer');
      } catch (err: any) {
        const msg = String(err?.code || err?.message || '').toLowerCase();
        if (msg.includes('permission')) throw err;
      }
    }
    try {
      return await this.withTimeout(getDoc(ref), 2500, 'getDoc');
    } catch {
      return null;
    }
  }

  private async fetchServerQuerySafe(q: Query<DocumentData>): Promise<QuerySnapshot<DocumentData> | null> {
    if (!db) return null;
    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        return await this.withTimeout(getDocsFromServer(q), 4000, 'getDocsFromServer');
      } catch (err: any) {
        const msg = String(err?.code || err?.message || '').toLowerCase();
        if (msg.includes('permission')) throw err;
      }
    }
    try {
      return await this.withTimeout(getDocs(q), 2500, 'getDocs');
    } catch {
      return null;
    }
  }

  private async allocateUniqueMoId(uid: string): Promise<string> {
    for (let attempt = 0; attempt < 25; attempt++) {
      const candidate = generateRandomUserId();
      if (!db || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        return candidate;
      }
      try {
        const [pubSnap, presSnap] = await Promise.all([
          this.fetchServerDocSafe(doc(db, 'public_profiles', candidate)).catch(() => null),
          this.fetchServerDocSafe(doc(db, 'presence', candidate)).catch(() => null)
        ]);
        const pubTakenByOther = Boolean(pubSnap && pubSnap.exists() && pubSnap.data()?.ownerUid !== uid);
        const presTakenByOther = Boolean(presSnap && presSnap.exists() && presSnap.data()?.ownerUid !== uid);
        if (!pubTakenByOther && !presTakenByOther) {
          return candidate;
        }
      } catch {
        // Retry another candidate if lookup errored
      }
    }
    return generateRandomUserId();
  }

  private async resolveCloudAccount(
    firebaseUser: User,
    options?: { preferred?: Partial<UserAccount>; appointedMoId?: string; isNewSignup?: boolean }
  ): Promise<UserAccount> {
    const uid = firebaseUser.uid;
    const rawEmail = (firebaseUser.email || '').trim().toLowerCase();
    const preferred = options?.preferred;
    const cleanUsername = sanitizeDocKey(
      preferred?.cleanUsername ||
      (rawEmail ? rawEmail.split('@')[0] : 'user_' + uid.slice(0, 6))
    ).slice(0, 120);
    const defaultFullname = String(preferred?.fullname || firebaseUser.displayName || rawEmail || cleanUsername).slice(0, 120);

    let canonicalMoId: string | undefined;
    let cloudProfileData: Record<string, any> = {};
    let primaryProfileExists = false;
    let primaryProfileHasValidMoId = false;
    let queriedCloudSuccessfully = false;

    if (db) {
      const userDocRef = doc(db, 'users', uid, 'profile', 'info');
      try {
        // 1. Check authoritative primary profile doc (/users/{uid}/profile/info)
        const primarySnap = await this.fetchServerDocSafe(userDocRef);
        if (primarySnap) {
          queriedCloudSuccessfully = true;
          if (primarySnap.exists()) {
            primaryProfileExists = true;
            const d = stripSensitiveFields(primarySnap.data());
            cloudProfileData = { ...d };
            const idFromPrimary = normalizeMoId(d.userId);
            if (idFromPrimary) {
              canonicalMoId = idFromPrimary;
              primaryProfileHasValidMoId = true;
            }
          }
        }

        // 2. Check any secondary docs in /users/{uid}/profile
        if (!canonicalMoId) {
          const profileListSnap = await this.fetchServerQuerySafe(
            query(collection(db, 'users', uid, 'profile'), limit(5))
          ).catch(() => null);
          if (profileListSnap) {
            queriedCloudSuccessfully = true;
            profileListSnap.forEach((docSnap) => {
              const d = stripSensitiveFields(docSnap.data());
              const candidateId = normalizeMoId(d.userId);
              if (!canonicalMoId && candidateId) {
                canonicalMoId = candidateId;
                cloudProfileData = { ...d, ...cloudProfileData };
              }
            });
          }
        }

        // 3. Check /cloud_accounts for this uid, matching email and/or username
        const cloudAccSnap = await this.fetchServerQuerySafe(
          query(collection(db, 'cloud_accounts'), where('ownerUid', '==', uid), limit(10))
        ).catch(() => null);
        if (cloudAccSnap) {
          queriedCloudSuccessfully = true;
          const docs: Array<Record<string, any>> = [];
          cloudAccSnap.forEach((docSnap) => docs.push(stripSensitiveFields(docSnap.data())));
          const exactMatch = docs.find((d) => {
            const dEmail = typeof d.email === 'string' ? d.email.trim().toLowerCase() : '';
            const dClean = typeof d.cleanUsername === 'string' ? d.cleanUsername.trim().toLowerCase() : '';
            return (rawEmail && dEmail === rawEmail) || (cleanUsername && dClean === cleanUsername);
          });
          const bestAcc = exactMatch || docs.find((d) => isValidMoId(d.userId));
          if (bestAcc) {
            const idFromAcc = normalizeMoId(bestAcc.userId);
            if (!canonicalMoId && idFromAcc) {
              canonicalMoId = idFromAcc;
            }
            cloudProfileData = { ...bestAcc, ...cloudProfileData };
          }
        }

        // 4. Check /account_directory/user_{cleanUsername} (wrapped in try/catch per owner-only get rules)
        if (!canonicalMoId) {
          const dirUserKeys = Array.from(
            new Set([
              `user_${sanitizeDocKey(cleanUsername)}`,
              ...(rawEmail ? [`user_${sanitizeDocKey(rawEmail.split('@')[0])}`] : [])
            ])
          );
          for (const key of dirUserKeys) {
            try {
              const dirSnap = await this.fetchServerDocSafe(doc(db, 'account_directory', key));
              if (dirSnap && dirSnap.exists()) {
                const dirData = dirSnap.data();
                const idFromDir = normalizeMoId(dirData?.userId);
                if (idFromDir) {
                  canonicalMoId = idFromDir;
                  break;
                }
              }
            } catch {
              // Missing docs fail get rule because resource.data.uid is evaluated on existing docs
            }
          }
        }
      } catch (err: any) {
        console.warn('Could not read profile from Firestore:', err);
      }
    }

    // Only accept appointed MO ID during fresh signup or online server backfill when no cloud ID existed anywhere
    if (!canonicalMoId && options?.isNewSignup && isValidMoId(options.appointedMoId)) {
      canonicalMoId = normalizeMoId(options.appointedMoId);
    }

    if (!canonicalMoId && queriedCloudSuccessfully && (typeof navigator === 'undefined' || navigator.onLine)) {
      canonicalMoId = await this.allocateUniqueMoId(uid);
    }

    // If completely offline and server couldn't be queried, preserve verified UID-matched in-memory account only
    if (!canonicalMoId && !queriedCloudSuccessfully) {
      if (this.currentUser?.uid === uid && this.currentUser.cloudMoVerified && isValidMoId(this.currentUser.userId)) {
        canonicalMoId = normalizeMoId(this.currentUser.userId);
      }
    }

    const baseAccount: UserAccount = {
      uid,
      username: String(cloudProfileData.username || preferred?.username || rawEmail || cleanUsername).slice(0, 120),
      cleanUsername: String(cloudProfileData.cleanUsername || cleanUsername).slice(0, 120),
      fullname: String(cloudProfileData.fullname || defaultFullname).slice(0, 120),
      email: String(cloudProfileData.email || rawEmail || `${cleanUsername}@mashos.cloud`).slice(0, 254),
      ...(canonicalMoId ? { userId: canonicalMoId } : {}),
      createdAt: Number(cloudProfileData.createdAt || preferred?.createdAt || Date.now()),
      photoURL:
        (cloudProfileData.photoURL && isSafeImageUrl(cloudProfileData.photoURL) ? cloudProfileData.photoURL : undefined) ||
        (firebaseUser.photoURL && isSafeImageUrl(firebaseUser.photoURL) ? firebaseUser.photoURL : undefined),
      emoji: String(cloudProfileData.emoji || preferred?.emoji || '🧬').slice(0, 32),
      ...(typeof cloudProfileData.bio === 'string' ? { bio: cloudProfileData.bio.slice(0, 500) } : {}),
      cloudMoVerified: Boolean(canonicalMoId && (queriedCloudSuccessfully || options?.isNewSignup))
    };

    // Persist profile to Firestore ONLY if missing OR missing its canonical userId (never overwrite existing MO ID!)
    if (db) {
      const userDocRef = doc(db, 'users', uid, 'profile', 'info');
      try {
        const rawEmailVal = isStrictEmailAddress(baseAccount.email) ? baseAccount.email : undefined;
        if (!primaryProfileExists) {
          const payload = stripCloudTransientFields({
            ...baseAccount,
            ownerUid: uid,
            ...(rawEmailVal ? { email: rawEmailVal } : {}),
            updatedAt: Date.now()
          });
          if (!rawEmailVal) {
            delete payload.email;
          }
          await setDoc(userDocRef, payload);
        } else if (canonicalMoId && !primaryProfileHasValidMoId) {
          // One-time backfill of missing MO ID on existing profile doc without touching createdAt
          const backfillPayload = stripCloudTransientFields({
            uid,
            ownerUid: uid,
            username: baseAccount.username,
            cleanUsername: baseAccount.cleanUsername,
            fullname: baseAccount.fullname,
            ...(rawEmailVal ? { email: rawEmailVal } : {}),
            userId: canonicalMoId,
            emoji: baseAccount.emoji,
            updatedAt: Date.now()
          });
          if (!rawEmailVal) {
            delete backfillPayload.email;
          }
          await setDoc(userDocRef, backfillPayload, { merge: true });
        }
      } catch (err: any) {
        console.warn('Could not sync profile to Firestore:', err);
      }
    }

    const finalAccount = stripSensitiveFields(baseAccount) as UserAccount;
    this.saveStoredUsername(finalAccount.username || finalAccount.email || finalAccount.cleanUsername);
    return finalAccount;
  }

  private async resolveAuthEmail(identifier: string): Promise<{ authEmail: string; aliasKey: string }> {
    const trimmed = (identifier || '').trim();
    const lower = trimmed.toLowerCase();
    const localPart = lower.includes('@') ? lower.split('@')[0] : lower;
    const safeClean = sanitizeDocKey(localPart);
    const upper = trimmed.toUpperCase();
    const isMoId = /^MO\d{4}$/.test(upper);
    const aliasKey = isMoId ? `moid_${upper}` : `user_${safeClean}`;

    if (trimmed.includes('@') && lower.includes('.')) {
      return { authEmail: lower, aliasKey: `user_${safeClean}` };
    }

    // 1. Check current in-memory user or cached last user
    const active = this.currentUser || this.getLastUser();
    if (
      active?.email &&
      (active.cleanUsername === safeClean ||
        (typeof active.username === 'string' && active.username.toLowerCase() === lower) ||
        (typeof active.userId === 'string' && active.userId.toUpperCase() === upper) ||
        (active.email.toLowerCase() === lower) ||
        (active.email.split('@')[0].toLowerCase() === lower))
    ) {
      return { authEmail: active.email.toLowerCase(), aliasKey };
    }

    // 2. Check stored username if it contains an email
    const storedUsername = this.getStoredUsername().toLowerCase();
    if (
      storedUsername &&
      storedUsername.includes('@') &&
      (storedUsername === lower ||
        storedUsername.split('@')[0] === lower ||
        sanitizeDocKey(storedUsername.split('@')[0]) === safeClean)
    ) {
      return { authEmail: storedUsername, aliasKey };
    }

    // 3. Check persistent account map (cleanUsername / username / MO ID -> email)
    try {
      const rawMap = safeGetItem(ACCOUNT_MAP_STORAGE_KEY);
      if (rawMap) {
        const map = JSON.parse(rawMap);
        const mappedEmail = map[lower] || map[safeClean] || (isMoId ? map[upper] : null);
        if (mappedEmail && mappedEmail.includes('@')) {
          return { authEmail: mappedEmail.toLowerCase(), aliasKey };
        }
      }
    } catch { /* ignore */ }

    // 4. Check Firestore account_directory and cloud_accounts
    if (db) {
      try {
        const snap = await this.fetchServerDocSafe(doc(db, 'account_directory', aliasKey));
        if (snap && snap.exists()) {
          const data = snap.data();
          if (typeof data.authEmail === 'string' && data.authEmail.includes('@')) {
            return { authEmail: data.authEmail.toLowerCase(), aliasKey };
          }
        }

        if (auth?.currentUser) {
          const cloudQuery = await this.fetchServerQuerySafe(
            query(collection(db, 'cloud_accounts'), where('ownerUid', '==', auth.currentUser.uid), limit(10))
          ).catch(() => null);
          if (cloudQuery && !cloudQuery.empty) {
            const matchedDoc = cloudQuery.docs.find((d) => {
              const data = d.data();
              return (
                (typeof data.cleanUsername === 'string' && data.cleanUsername.toLowerCase() === safeClean) ||
                (typeof data.username === 'string' && data.username.toLowerCase() === lower) ||
                (typeof data.userId === 'string' && data.userId.toUpperCase() === upper)
              );
            });
            const accData = matchedDoc?.data();
            if (accData && typeof accData.email === 'string' && accData.email.includes('@')) {
              return { authEmail: accData.email.toLowerCase(), aliasKey };
            }
          }
        }
      } catch (err) {
        console.warn("Account resolution lookup warning:", err);
      }
    }

    if (lower.includes('@') && lower.includes('.')) {
      return { authEmail: lower, aliasKey: `user_${safeClean}` };
    }

    throw new Error('ACCOUNT_NOT_FOUND');
  }

  private async syncDirectoryAndPublicRecords(account: UserAccount, authEmail: string) {
    if (!db || !auth?.currentUser || auth.currentUser.uid !== account.uid) return;

    const moId = normalizeMoId(account.userId);
    if (!moId) return;

    const uid = account.uid;
    const safeUserKey = `user_${sanitizeDocKey(account.cleanUsername || account.username)}`;
    const safeAccKey = this.getAccountKey(account.cleanUsername || account.username);
    const now = Date.now();

    try {
      // Strictly NO email PII in public_profiles
      await setDoc(doc(db, 'public_profiles', moId), {
        userId: moId,
        ownerUid: uid,
        name: account.fullname,
        emoji: account.emoji || '🧬',
        ...(account.photoURL && isSafeImageUrl(account.photoURL) ? { photoURL: account.photoURL } : {}),
        lastSeen: now
      }, { merge: true });

      const userDirRef = doc(db, 'account_directory', safeUserKey);
      let existingUserDir: Record<string, any> | null = null;
      try {
        const snap = await getDoc(userDirRef);
        if (snap.exists()) existingUserDir = snap.data();
      } catch { /* ignore owner-only read miss */ }

      const userDirMoId = normalizeMoId(existingUserDir?.userId) || moId;
      await setDoc(userDirRef, {
        aliasKey: safeUserKey,
        authEmail,
        uid,
        ownerUid: uid,
        userId: userDirMoId,
        updatedAt: now
      }, { merge: true });

      const moDirRef = doc(db, 'account_directory', `moid_${moId}`);
      await setDoc(moDirRef, {
        aliasKey: `moid_${moId}`,
        authEmail,
        uid,
        ownerUid: uid,
        userId: moId,
        updatedAt: now
      }, { merge: true });

      // Cloud account metadata record without any password field; preserve existing createdAt & userId
      const accRef = doc(db, 'cloud_accounts', safeAccKey);
      let existingAcc: Record<string, any> | null = null;
      try {
        const accSnap = await getDoc(accRef);
        if (accSnap.exists()) existingAcc = accSnap.data();
      } catch { /* ignore */ }

      const accMoId = normalizeMoId(existingAcc?.userId) || moId;
      const cloudAccPayload = stripCloudTransientFields({
        uid,
        ownerUid: uid,
        username: account.username,
        cleanUsername: account.cleanUsername,
        fullname: account.fullname,
        userId: accMoId,
        email: account.email,
        emoji: account.emoji || '🧬',
        photoURL: account.photoURL && isSafeImageUrl(account.photoURL) ? account.photoURL : undefined,
        bio: typeof account.bio === 'string' ? account.bio : undefined,
        createdAt: existingAcc ? existingAcc.createdAt : (account.createdAt || now),
        updatedAt: now
      });
      await setDoc(accRef, cloudAccPayload, { merge: true });
    } catch (err) {
      console.warn('Directory/profile background sync warning:', err);
    }
  }

  // --------------------------------------------------------------------------
  // Multi-View Navigation & Setup
  // --------------------------------------------------------------------------

  public setupAuthScreen() {
    this.renderAvatarPresets();
    this.initFlashcardSwipe();

    const lastUser = this.getLastUser();
    const quickAvatar = document.getElementById('quick-avatar-text');
    const quickUserAvatar = document.getElementById('quick-user-avatar');
    const quickName = document.getElementById('quick-user-name');
    const quickIdEl = document.getElementById('quick-user-id');
    const quickNotName = document.getElementById('quick-not-name');
    const choiceBack = document.getElementById('choice-back-quick-container');
    const quickPassInput = document.getElementById('quick-password-input') as HTMLInputElement | null;

    if (lastUser && (lastUser.cloudMoVerified || isValidMoId(lastUser.userId) || lastUser.email || lastUser.username)) {
      const displayName = lastUser.fullname || lastUser.username || 'MashOS User';
      if (quickName) quickName.innerText = displayName;
      if (quickIdEl) {
        if (isValidMoId(lastUser.userId)) {
          quickIdEl.innerText = normalizeMoId(lastUser.userId) || '';
          quickIdEl.classList.remove('hidden');
        } else {
          quickIdEl.innerText = '';
          quickIdEl.classList.add('hidden');
        }
      }
      if (quickNotName) quickNotName.innerText = displayName;

      if (lastUser.photoURL && isSafeImageUrl(lastUser.photoURL) && quickUserAvatar) {
        quickUserAvatar.innerHTML = `<img src="${escapeHTML(lastUser.photoURL)}" class="w-full h-full object-cover rounded-full" alt="${escapeHTML(displayName)}" />`;
      } else if (quickUserAvatar) {
        const emojiText = escapeHTML(lastUser.emoji || '🧬');
        quickUserAvatar.innerHTML = `<span id="quick-avatar-text" class="select-none">${emojiText}</span>`;
      } else if (quickAvatar) {
        quickAvatar.innerText = lastUser.emoji || '🧬';
      }

      if (choiceBack) choiceBack.classList.remove('hidden');
      if (quickPassInput) quickPassInput.value = '';

      this.showAuthView('quick_unlock');
    } else {
      if (quickIdEl) {
        quickIdEl.innerText = '';
        quickIdEl.classList.add('hidden');
      }
      if (choiceBack) choiceBack.classList.add('hidden');
      this.showAuthView('choice');
    }
  }

  public showAuthView(view: AuthView) {
    this.authView = view;

    const views: Record<AuthView, string> = {
      quick_unlock: 'auth-view-quick',
      choice: 'auth-view-choice',
      login: 'auth-view-login',
      flashcards: 'auth-view-flashcards',
      signup: 'auth-view-signup',
      forgot_password: 'auth-view-forgot-password'
    };

    Object.values(views).forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    });

    const targetEl = document.getElementById(views[view]);
    if (targetEl) {
      targetEl.classList.remove('hidden');
    }

    ['quick-auth-error', 'login-auth-error', 'signup-auth-error', 'forgot-auth-error'].forEach(id => {
      const errEl = document.getElementById(id);
      if (errEl) {
        errEl.replaceChildren();
        errEl.classList.add('hidden');
      }
    });

    if (view === 'forgot_password') {
      const emailInput = document.getElementById('forgot-email-input') as HTMLInputElement | null;
      if (emailInput && !emailInput.value.trim() && this.forgotPasswordEmail) {
        emailInput.value = this.forgotPasswordEmail;
      }
      setTimeout(() => {
        const emailEl = document.getElementById('forgot-email-input') as HTMLInputElement | null;
        emailEl?.focus();
      }, 50);
    } else if (view === 'quick_unlock') {
      setTimeout(() => {
        const pass = document.getElementById('quick-password-input') as HTMLInputElement | null;
        pass?.focus();
      }, 50);
    } else if (view === 'login') {
      const loginInput = document.getElementById('login-username-input') as HTMLInputElement | null;
      const savedUsername = this.getStoredUsername();
      if (loginInput && !loginInput.value.trim() && savedUsername) {
        loginInput.value = savedUsername;
      }
      setTimeout(() => {
        const u = document.getElementById('login-username-input') as HTMLInputElement | null;
        const p = document.getElementById('login-password-input') as HTMLInputElement | null;
        if (u && u.value.trim()) {
          p?.focus();
        } else {
          u?.focus();
        }
      }, 50);
    } else if (view === 'flashcards') {
      this.flashcardIndex = 0;
      this.renderFlashcard();
      this.initFlashcardSwipe();
    } else if (view === 'signup') {
      this.renderAvatarPresets();
      setTimeout(() => {
        const fn = document.getElementById('signup-fullname') as HTMLInputElement | null;
        fn?.focus();
      }, 50);
    }

    refreshIcons(document.getElementById('auth-screen'));
  }

  public switchToLogin(prefillIdentifier?: string) {
    const loginInput = document.getElementById('login-username-input') as HTMLInputElement | null;
    const signupInput = document.getElementById('signup-username') as HTMLInputElement | null;
    const candidate = (prefillIdentifier ?? (signupInput?.value || this.getStoredUsername())).trim();
    if (loginInput && candidate) {
      loginInput.value = candidate;
    }
    this.showAuthView('login');
  }

  // --------------------------------------------------------------------------
  // Swipeable Interactive Feature Onboarding Flow
  // --------------------------------------------------------------------------

  public initFlashcardSwipe() {
    if (this.swipeInitialized) return;
    const card = document.getElementById('flashcard-card');
    if (!card) return;

    this.swipeInitialized = true;
    let startX = 0;
    let currentDeltaX = 0;
    let isSwiping = false;

    const handleStart = (clientX: number) => {
      isSwiping = true;
      startX = clientX;
      currentDeltaX = 0;
      card.style.transition = 'none';
    };

    const handleMove = (clientX: number) => {
      if (!isSwiping) return;
      currentDeltaX = clientX - startX;
      const rotation = currentDeltaX * 0.03;
      card.style.transform = `translateX(${currentDeltaX}px) rotate(${rotation}deg)`;
      const opacity = Math.max(0.4, 1 - Math.abs(currentDeltaX) / 380);
      card.style.opacity = `${opacity}`;
    };

    const handleEnd = () => {
      if (!isSwiping) return;
      isSwiping = false;
      card.style.transition = 'transform 0.28s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.28s ease-out';

      if (currentDeltaX < -65) {
        this.nextFlashcard();
      } else if (currentDeltaX > 65) {
        this.prevFlashcard();
      } else {
        card.style.transform = 'translateX(0) rotate(0deg)';
        card.style.opacity = '1';
      }
    };

    card.addEventListener('pointerdown', (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, a')) return;
      handleStart(e.clientX);
    });

    window.addEventListener('pointermove', (e: PointerEvent) => {
      if (isSwiping) handleMove(e.clientX);
    });

    window.addEventListener('pointerup', () => {
      if (isSwiping) handleEnd();
    });

    window.addEventListener('pointercancel', () => {
      if (isSwiping) handleEnd();
    });
  }

  public renderFlashcard() {
    const cardData = FLASHCARD_ITEMS[this.flashcardIndex];
    const cardEl = document.getElementById('flashcard-card');
    if (!cardData || !cardEl) return;

    cardEl.style.transition = 'none';
    cardEl.style.transform = 'translateX(0) rotate(0deg)';
    cardEl.style.opacity = '1';

    const badgeEl = document.getElementById('flashcard-icon-badge');
    const catEl = document.getElementById('flashcard-category');
    const titleEl = document.getElementById('flashcard-title');
    const descEl = document.getElementById('flashcard-desc');
    const dotsContainer = document.getElementById('flashcard-dots');
    const prevBtn = document.getElementById('flashcard-prev-btn') as HTMLButtonElement | null;
    const nextBtn = document.getElementById('flashcard-next-btn') as HTMLButtonElement | null;
    const readySection = document.getElementById('flashcard-ready-section');

    if (badgeEl) badgeEl.innerText = cardData.badge;
    if (catEl) catEl.innerText = cardData.category;
    if (titleEl) titleEl.innerText = cardData.title;
    if (descEl) {
      descEl.innerHTML = `
        <span>${escapeHTML(cardData.description)}</span>
        <div class="flex flex-wrap gap-1 mt-2.5">
          ${cardData.tags.map(t => `<span class="text-[9px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-300 border border-blue-400/20 font-mono font-medium">${escapeHTML(t)}</span>`).join('')}
        </div>
      `;
    }

    if (dotsContainer) {
      dotsContainer.innerHTML = FLASHCARD_ITEMS.map((_, i) => {
        const isActive = i === this.flashcardIndex;
        return `<div class="h-1.5 transition-all duration-300 ${isActive ? 'w-5 bg-blue-500 rounded-full' : 'w-1.5 bg-white/25 rounded-full'}"></div>`;
      }).join('');
    }

    if (prevBtn) {
      prevBtn.disabled = this.flashcardIndex === 0;
      prevBtn.classList.toggle('opacity-30', this.flashcardIndex === 0);
      prevBtn.classList.toggle('cursor-not-allowed', this.flashcardIndex === 0);
    }

    const isLastCard = this.flashcardIndex === FLASHCARD_ITEMS.length - 1;
    if (readySection) {
      readySection.classList.toggle('hidden', !isLastCard);
    }
    if (nextBtn) {
      nextBtn.innerHTML = isLastCard ? '<span>Ready</span> <span class="font-mono">→</span>' : 'Next →';
    }
  }

  public nextFlashcard() {
    if (this.flashcardIndex < FLASHCARD_ITEMS.length - 1) {
      this.flashcardIndex++;
      this.renderFlashcard();
    } else {
      this.finishFlashcards();
    }
  }

  public prevFlashcard() {
    if (this.flashcardIndex > 0) {
      this.flashcardIndex--;
      this.renderFlashcard();
    }
  }

  public skipFlashcards() {
    this.showAuthView('signup');
  }

  public finishFlashcards() {
    this.showAuthView('signup');
  }

  // --------------------------------------------------------------------------
  // Avatar Selection in Sign Up (10 Presets or Custom via Event Delegation)
  // --------------------------------------------------------------------------

  public renderAvatarPresets() {
    const grid = document.getElementById('avatar-presets-grid');
    if (!grid) return;

    if (!this.avatarDelegationInitialized) {
      this.avatarDelegationInitialized = true;
      grid.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement).closest('button[data-avatar]') as HTMLElement | null;
        if (btn && btn.dataset.avatar) {
          this.selectAvatar(btn.dataset.avatar);
        }
      });
    }

    grid.innerHTML = PRESET_AVATARS.map(avatar => {
      const isSelected = this.selectedAvatar === avatar;
      return `
        <button type="button" data-avatar="${escapeHTML(avatar)}"
          class="w-8 h-8 rounded-xl flex items-center justify-center text-sm transition-all cursor-pointer ${
            isSelected
              ? 'bg-blue-600/80 border-2 border-white ring-2 ring-blue-400 scale-110 shadow-lg'
              : 'bg-white/10 hover:bg-white/20 border border-white/10'
          }" title="Preset ${escapeHTML(avatar)}">
          <span>${escapeHTML(avatar)}</span>
        </button>
      `;
    }).join('');

    const preview = document.getElementById('signup-avatar-preview');
    if (preview) preview.textContent = this.selectedAvatar;
  }

  public selectAvatar(avatar: string) {
    this.selectedAvatar = avatar;
    const customInput = document.getElementById('signup-custom-icon') as HTMLInputElement | null;
    if (customInput) customInput.value = '';
    this.renderAvatarPresets();
  }

  public onCustomAvatarInput(val: string) {
    const clean = val.trim();
    if (clean) {
      this.selectedAvatar = clean;
      const preview = document.getElementById('signup-avatar-preview');
      if (preview) preview.textContent = clean;

      const buttons = document.querySelectorAll('#avatar-presets-grid button');
      buttons.forEach(btn => {
        btn.className = 'w-8 h-8 rounded-xl flex items-center justify-center text-sm transition-all cursor-pointer bg-white/10 hover:bg-white/20 border border-white/10';
      });
    }
  }

  // --------------------------------------------------------------------------
  // Centralized Firebase Auth Credential Verification
  // Passwords are NEVER stored locally or in plaintext Firestore.
  // --------------------------------------------------------------------------

  private mapFirebaseAuthError(err: any): Error {
    const code = err?.code || '';
    if (
      code === 'auth/wrong-password' ||
      code === 'auth/invalid-credential' ||
      code === 'auth/invalid-login-credentials'
    ) {
      return new Error('WRONG_PASSWORD');
    }
    if (code === 'auth/user-not-found') {
      return new Error('ACCOUNT_NOT_FOUND');
    }
    if (code === 'auth/email-already-in-use') {
      return new Error('ACCOUNT_EXISTS');
    }
    if (code === 'auth/weak-password') {
      return new Error('Password must be at least 6 characters long.');
    }
    if (code === 'auth/invalid-email' || code === 'auth/missing-email') {
      return new Error('Please enter a valid email address (e.g. name@example.com), not plain text or words.');
    }
    if (code === 'auth/too-many-requests') {
      return new Error('Too many requests. Please wait a minute before trying again.');
    }
    if (code === 'auth/network-request-failed') {
      return new Error('Network error reaching Firebase. Check your internet connection and try again.');
    }
    if (code === 'auth/operation-not-allowed') {
      return new Error('Email/Password sign-in is disabled in Firebase Console. Enable it in Firebase Authentication > Sign-in method.');
    }
    if (err?.message === 'PLEASE_ENTER_EMAIL') {
      return new Error('Please enter your full registered email address (e.g. name@example.com) to sign in.');
    }
    return new Error(err?.message || 'Cloud authentication error. Please try again.');
  }

  public async authenticateUser(usernameOrEmail: string, password: string): Promise<UserAccount> {
    if (!auth) {
      throw new Error("Cloud Authentication unavailable. Please check internet connection.");
    }

    if (this.pendingFreshWipeSignOut) {
      await this.pendingFreshWipeSignOut.catch(() => {});
    }

    const { authEmail } = await this.resolveAuthEmail(usernameOrEmail);

    this.isAuthenticating = true;
    try {
      const cred = await signInWithEmailAndPassword(auth, authEmail, password);
      void cred.user.reload().catch(() => {});

      let account: UserAccount;
      try {
        account = await this.withTimeout(this.resolveCloudAccount(cred.user), 6000, 'resolveCloudAccount');
      } catch (resolveErr) {
        console.warn('Fast-unlock fallback used (cloud profile lookup timed out):', resolveErr);
        account = this.buildFallbackAccount(cred.user);
      }

      // Never block session unlock on background directory/proxy sync
      if (isValidMoId(account.userId)) {
        void this.syncDirectoryAndPublicRecords(account, authEmail).catch(() => {});
      }
      void establishServerProxySession().catch(() => {});

      this.saveStoredUsername(account.username || usernameOrEmail || authEmail);

      return account;
    } catch (err: any) {
      console.warn('Authentication error:', err?.code || err?.message || err);
      throw this.mapFirebaseAuthError(err);
    } finally {
      this.isAuthenticating = false;
    }
  }

  public async unlockFromLockScreen(password: string): Promise<UserAccount> {
    if (this.pendingFreshWipeSignOut) {
      await this.pendingFreshWipeSignOut.catch(() => {});
    }

    const storedU = this.getStoredUsername();
    const active = this.getCurrentUser() || this.getLastUser() || (storedU ? {
      email: storedU.includes('@') ? storedU : '',
      cleanUsername: sanitizeDocKey(storedU),
      username: storedU
    } : null);
    if (!active || (!active.email && !active.username && !active.cleanUsername)) {
      this.showAuthView('login');
      throw new Error("ACCOUNT_NOT_FOUND");
    }

    const targetEmail = (active.email || (storedU.includes('@') ? storedU : '')).trim().toLowerCase();
    const fbEmail = (auth?.currentUser?.email || '').trim().toLowerCase();
    const shouldReauthCurrent = Boolean(
      auth?.currentUser && fbEmail && (!targetEmail || fbEmail === targetEmail)
    );

    if (shouldReauthCurrent && auth?.currentUser) {
      this.isAuthenticating = true;
      try {
        const credential = EmailAuthProvider.credential(fbEmail, password);
        await reauthenticateWithCredential(auth.currentUser, credential);
        void auth.currentUser.reload().catch(() => {});

        let account: UserAccount;
        try {
          account = await this.withTimeout(this.resolveCloudAccount(auth.currentUser), 6000, 'resolveCloudAccount');
        } catch (resolveErr) {
          console.warn('Fast-unlock fallback used (cloud profile lookup timed out):', resolveErr);
          account = this.buildFallbackAccount(auth.currentUser);
        }

        if (isValidMoId(account.userId)) {
          void this.syncDirectoryAndPublicRecords(
            account,
            account.email || fbEmail || `${account.cleanUsername}@mashos.cloud`
          ).catch(() => {});
        }
        void establishServerProxySession().catch(() => {});
        return account;
      } catch (err: any) {
        const mapped = this.mapFirebaseAuthError(err);
        if (mapped.message === 'WRONG_PASSWORD' || err?.code === 'auth/too-many-requests') {
          throw mapped;
        }
        if (this.isDeletedAuthError(err)) {
          try { await signOut(auth); } catch { /* ignore */ }
          this.notifyUserChange(null);
          throw new Error('ACCOUNT_NOT_FOUND');
        }
        console.warn('Reauth fallback to full sign-in:', err?.code || err?.message || err);
      } finally {
        this.isAuthenticating = false;
      }
    }

    const identifier = active.email || active.cleanUsername || active.username || storedU || '';
    if (!identifier) {
      this.showAuthView('login');
      throw new Error("ACCOUNT_NOT_FOUND");
    }
    try {
      return await this.authenticateUser(identifier, password);
    } catch (err: any) {
      if (err?.message === 'ACCOUNT_NOT_FOUND') {
        this.notifyUserChange(null);
      }
      throw err;
    }
  }

  // --------------------------------------------------------------------------
  // Form Submission Handlers
  // --------------------------------------------------------------------------

  private setButtonLoading(btn: HTMLButtonElement | null, loading: boolean, loadingLabel = 'Unlocking...') {
    if (!btn) return;
    if (loading) {
      if (!btn.dataset.origHtml) {
        btn.dataset.origHtml = btn.innerHTML;
      }
      btn.disabled = true;
      btn.classList.add('opacity-75', 'cursor-wait');
      btn.innerHTML = `<span class="inline-block w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin"></span><span>${escapeHTML(loadingLabel)}</span>`;
    } else {
      btn.disabled = false;
      btn.classList.remove('opacity-75', 'cursor-wait');
      if (btn.dataset.origHtml) {
        btn.innerHTML = btn.dataset.origHtml;
        delete btn.dataset.origHtml;
      }
    }
  }

  public async handleQuickUnlock(e: Event) {
    e.preventDefault();
    const passInput = document.getElementById('quick-password-input') as HTMLInputElement | null;
    const errorDiv = document.getElementById('quick-auth-error');
    const submitBtn = document.getElementById('quick-unlock-btn') as HTMLButtonElement | null;

    if (errorDiv) {
      errorDiv.replaceChildren();
      errorDiv.classList.add('hidden');
    }

    const lastUser = this.getLastUser();
    const storedU = this.getStoredUsername();
    const password = passInput?.value || '';
    if (!password) {
      if (errorDiv) {
        errorDiv.innerText = "Please enter your password.";
        errorDiv.classList.remove('hidden');
      }
      return;
    }

    if (!lastUser && !storedU) {
      this.showAuthView('choice');
      return;
    }

    this.setButtonLoading(submitBtn, true, 'Unlocking...');

    try {
      const account = await this.unlockFromLockScreen(password);

      this.notifyUserChange(account);
      this.showDesktopUI(account);
      if (passInput) passInput.value = '';
      try {
        (window as any).MashCore?.notifications?.add(
          "Session Active",
          `Welcome back, ${account.fullname || account.username} (${account.userId || 'MO----'})`,
          'success'
        );
      } catch { /* ignore notification errors */ }
    } catch (err: any) {
      if (err?.message === "ACCOUNT_NOT_FOUND") {
        const prefill = lastUser?.email || lastUser?.username || storedU || '';
        this.switchToLogin(prefill);
        const loginErr = document.getElementById('login-auth-error');
        if (loginErr) {
          loginErr.innerText = prefill && !prefill.includes('@')
            ? `Please enter your full registered email address for "${prefill}" to unlock.`
            : "Please sign in with your email and password to continue.";
          loginErr.classList.remove('hidden');
        }
        return;
      }
      if (errorDiv) {
        if (err?.message === "WRONG_PASSWORD") {
          errorDiv.innerText = "Incorrect password. Please try again.";
        } else {
          errorDiv.innerText = err?.message || "Failed to unlock session.";
        }
        errorDiv.classList.remove('hidden');
      }
    } finally {
      this.setButtonLoading(submitBtn, false);
    }
  }

  public async handleStandardLogin(e: Event) {
    e.preventDefault();
    const usernameEl = document.getElementById('login-username-input') as HTMLInputElement | null;
    const passwordEl = document.getElementById('login-password-input') as HTMLInputElement | null;
    const errorDiv = document.getElementById('login-auth-error');
    const submitBtn = document.getElementById('login-submit-btn') as HTMLButtonElement | null;

    const usernameOrEmail = usernameEl?.value.trim() || '';
    const password = passwordEl?.value || '';

    if (errorDiv) {
      errorDiv.replaceChildren();
      errorDiv.classList.add('hidden');
    }

    if (!usernameOrEmail || !password) {
      if (errorDiv) {
        errorDiv.innerText = "Please enter both username/email and password.";
        errorDiv.classList.remove('hidden');
      }
      return;
    }

    this.setButtonLoading(submitBtn, true, 'Signing in...');

    try {
      const account = await this.authenticateUser(usernameOrEmail, password);

      this.notifyUserChange(account);
      this.showDesktopUI(account);
      if (passwordEl) passwordEl.value = '';
      try {
        (window as any).MashCore?.notifications?.add(
          "Session Active",
          `Welcome back, ${account.fullname || account.username} (${account.userId || 'MO----'})`,
          'success'
        );
      } catch { /* ignore notification errors */ }
    } catch (err: any) {
      if (errorDiv) {
        if (err?.message === "ACCOUNT_NOT_FOUND") {
          errorDiv.innerText = !usernameOrEmail.includes('@')
            ? `No saved account found for username "${usernameOrEmail}". If you registered with an email address, enter your full email address.`
            : "Invalid email or password. Please check your credentials and try again.";
        } else if (err?.message === "WRONG_PASSWORD") {
          errorDiv.innerText = !usernameOrEmail.includes('@')
            ? "Could not sign in with that username and password. Check your password or enter your full email address."
            : "Invalid email or password. Please check your credentials and try again.";
        } else {
          errorDiv.innerText = err?.message || "Authentication error. Please try again.";
        }
        errorDiv.classList.remove('hidden');
      }
    } finally {
      this.setButtonLoading(submitBtn, false);
    }
  }

  public async handleStandardSignup(e: Event) {
    e.preventDefault();
    const fullnameEl = document.getElementById('signup-fullname') as HTMLInputElement | null;
    const usernameEl = document.getElementById('signup-username') as HTMLInputElement | null;
    const passwordEl = document.getElementById('signup-password') as HTMLInputElement | null;
    const errorDiv = document.getElementById('signup-auth-error');
    const submitBtn = document.getElementById('signup-submit-btn') as HTMLButtonElement | null;

    const fullname = (fullnameEl?.value.trim() || '').slice(0, 120);
    const rawEmail = (usernameEl?.value.trim() || '').slice(0, 254);
    const password = passwordEl?.value || '';
    const avatar = (this.selectedAvatar || '🧬').slice(0, 32);

    if (errorDiv) {
      errorDiv.replaceChildren();
      errorDiv.classList.add('hidden');
    }

    if (!fullname || !rawEmail || !password) {
      if (errorDiv) {
        errorDiv.innerText = "Please fill in all fields.";
        errorDiv.classList.remove('hidden');
      }
      return;
    }

    if (password.length < 6) {
      if (errorDiv) {
        errorDiv.innerText = "Password must be at least 6 characters.";
        errorDiv.classList.remove('hidden');
      }
      return;
    }

    if (!auth || !db) {
      if (errorDiv) {
        errorDiv.innerText = "Cloud authentication is unavailable offline.";
        errorDiv.classList.remove('hidden');
      }
      return;
    }

    const authEmail = rawEmail.toLowerCase();
    if (authEmail.endsWith('@mashos.cloud') || authEmail.endsWith('@mashos.local')) {
      if (errorDiv) {
        errorDiv.innerText = "Please enter a real personal or work email address (not an internal @mashos.cloud address).";
        errorDiv.classList.remove('hidden');
      }
      return;
    }

    const cleanInput = sanitizeDocKey(authEmail.split('@')[0] || authEmail).slice(0, 120);

    if (submitBtn) submitBtn.disabled = true;

    this.isAuthenticating = true;
    try {
      // Check email format directly against Firebase Auth first (rejects plain words / non-emails with auth/invalid-email)
      try {
        const existingMethods = await fetchSignInMethodsForEmail(auth, authEmail);
        if (Array.isArray(existingMethods) && existingMethods.length > 0) {
          throw { code: 'auth/email-already-in-use' };
        }
      } catch (precheckErr: any) {
        const preCode = String(precheckErr?.code || '');
        if (preCode === 'auth/invalid-email' || preCode === 'auth/missing-email' || preCode === 'auth/email-already-in-use') {
          throw precheckErr;
        }
      }

      if (!isStrictEmailAddress(authEmail)) {
        throw { code: 'auth/invalid-email' };
      }

      const cred = await createUserWithEmailAndPassword(auth, authEmail, password);
      try {
        await fbUpdateProfile(cred.user, { displayName: fullname });
      } catch { /* ignore */ }

      const permanentUserId = await this.allocateUniqueMoId(cred.user.uid);
      const draftAccount: UserAccount = {
        uid: cred.user.uid,
        username: authEmail,
        cleanUsername: cleanInput,
        fullname,
        userId: permanentUserId,
        email: authEmail.slice(0, 254),
        createdAt: Date.now(),
        emoji: avatar,
        cloudMoVerified: true
      };

      const newAccount = await this.resolveCloudAccount(cred.user, {
        preferred: draftAccount,
        appointedMoId: permanentUserId,
        isNewSignup: true
      });

      await this.syncDirectoryAndPublicRecords(newAccount, authEmail);
      await establishServerProxySession();

      this.saveStoredUsername(newAccount.username || authEmail);
      this.notifyUserChange(newAccount);

      this.showDesktopUI(newAccount);
      (window as any).MashCore?.notifications?.add(
        "Welcome to MashOS",
        `Cloud Account created for ${newAccount.fullname} (${newAccount.userId})`,
        'success'
      );
    } catch (err: any) {
      const mapped = this.mapFirebaseAuthError(err);
      if (errorDiv) {
        errorDiv.replaceChildren();
        if (mapped.message === "ACCOUNT_EXISTS") {
          const msg = document.createElement('div');
          msg.textContent = `An account for "${authEmail}" already exists. Log in below.`;
          errorDiv.appendChild(msg);

          const actions = document.createElement('div');
          actions.className = 'mt-2 flex flex-wrap items-center justify-center gap-2';

          const loginBtn = document.createElement('button');
          loginBtn.type = 'button';
          loginBtn.className = 'px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold cursor-pointer transition';
          loginBtn.textContent = 'Log In Instead →';
          loginBtn.onclick = () => this.switchToLogin(authEmail);
          actions.appendChild(loginBtn);

          errorDiv.appendChild(actions);
        } else {
          errorDiv.innerText = mapped.message || "Failed to create cloud account.";
        }
        errorDiv.classList.remove('hidden');
      }
    } finally {
      this.isAuthenticating = false;
      if (submitBtn) submitBtn.disabled = false;
    }
  }

  // --------------------------------------------------------------------------
  // Status Banner & Session Helpers
  // --------------------------------------------------------------------------

  private setStatusBanner(elId: string, tone: 'info' | 'success' | 'error', text: string) {
    const el = document.getElementById(elId);
    if (!el) return;
    if (!text) {
      el.replaceChildren();
      el.classList.add('hidden');
      return;
    }
    el.className = `text-xs font-medium px-3 py-2 rounded-xl border text-center ${
      tone === 'success'
        ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-200'
        : tone === 'error'
          ? 'bg-rose-500/15 border-rose-400/35 text-rose-200'
          : 'bg-sky-500/15 border-sky-400/35 text-sky-200'
    }`;
    el.textContent = text;
    el.classList.remove('hidden');
  }

  public async logoutToChoice() {
    if (auth) {
      try { await signOut(auth); } catch { /* ignore */ }
    }
    sessionStorage.removeItem('mashos_session_unlocked');
    this.notifyUserChange(null);
    this.showAuthView('choice');
  }

  // --------------------------------------------------------------------------
  // Forgot Password via Firebase Authentication (sendPasswordResetEmail)
  // --------------------------------------------------------------------------

  public resetForgotPasswordFlow() {
    const stepEmail = document.getElementById('forgot-step-email');
    const stepDone = document.getElementById('forgot-step-done');
    const emailInput = document.getElementById('forgot-email-input') as HTMLInputElement | null;

    stepEmail?.classList.remove('hidden');
    stepDone?.classList.add('hidden');
    if (emailInput && this.forgotPasswordEmail) {
      emailInput.value = this.forgotPasswordEmail;
    }
    this.setStatusBanner('forgot-auth-error', 'info', '');
  }

  public async requestPasswordResetUI(prefillIdentifier?: string, _errorElId?: string) {
    const candidates = [
      prefillIdentifier,
      this.currentUser?.email,
      auth?.currentUser?.email,
      this.getStoredUsername()
    ];
    const resolvedEmail = candidates.find(c => isStrictEmailAddress(c))?.trim().toLowerCase() || '';
    this.forgotPasswordEmail = resolvedEmail;
    this.resetForgotPasswordFlow();

    const lockEl = document.getElementById('lock-screen');
    if (lockEl && !lockEl.classList.contains('hidden')) {
      lockScreenManager.unlockSlideUp('forgot_password');
    } else {
      document.getElementById('auth-screen')?.classList.remove('hidden');
      this.showAuthView('forgot_password');
    }

    setTimeout(() => {
      const emailInput = document.getElementById('forgot-email-input') as HTMLInputElement | null;
      if (emailInput && resolvedEmail) {
        emailInput.value = resolvedEmail;
      }
    }, 60);
  }

  public async sendFirebasePasswordReset(email: string): Promise<void> {
    const cleanEmail = (email || '').trim().toLowerCase();
    if (!isStrictEmailAddress(cleanEmail)) {
      throw new Error('Please enter a valid personal or work email address.');
    }
    if (!auth) {
      throw new Error('Firebase Authentication is unavailable. Check your internet connection.');
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (err: any) {
      const mapped = this.mapFirebaseAuthError(err);
      // Avoid disclosing whether an email address is registered
      if (mapped.message === 'ACCOUNT_NOT_FOUND') {
        return;
      }
      throw mapped;
    }
  }

  public async handleSendFirebasePasswordReset(e: Event) {
    e.preventDefault();
    const emailInput = document.getElementById('forgot-email-input') as HTMLInputElement | null;
    const btn = document.getElementById('forgot-send-reset-btn') as HTMLButtonElement | null;
    const email = (emailInput?.value || '').trim().toLowerCase();

    if (!isStrictEmailAddress(email)) {
      this.setStatusBanner('forgot-auth-error', 'error', 'Please enter a valid personal or work email address.');
      return;
    }

    if (btn) btn.disabled = true;
    this.setStatusBanner('forgot-auth-error', 'info', '');
    try {
      await this.sendFirebasePasswordReset(email);
      this.forgotPasswordEmail = email;

      const doneLabel = document.getElementById('forgot-done-email-label');
      if (doneLabel) doneLabel.textContent = email;

      document.getElementById('forgot-step-email')?.classList.add('hidden');
      document.getElementById('forgot-step-done')?.classList.remove('hidden');
      this.setStatusBanner('forgot-auth-error', 'success', 'If an account exists for that email, a password reset link has been sent.');
    } catch (err: any) {
      this.setStatusBanner('forgot-auth-error', 'error', err?.message || 'Failed to send Firebase password reset link.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  public async handleRequestPasswordOtp(e: Event) {
    return this.handleSendFirebasePasswordReset(e);
  }

  public async resendFirebasePasswordReset() {
    const email = this.forgotPasswordEmail || (document.getElementById('forgot-email-input') as HTMLInputElement | null)?.value.trim().toLowerCase() || '';
    const btn = document.getElementById('forgot-resend-reset-btn') as HTMLButtonElement | null;
    if (!isStrictEmailAddress(email)) {
      this.resetForgotPasswordFlow();
      this.setStatusBanner('forgot-auth-error', 'error', 'Enter a valid email address first.');
      return;
    }
    if (btn) btn.disabled = true;
    try {
      await this.sendFirebasePasswordReset(email);
      this.setStatusBanner('forgot-auth-error', 'success', `A fresh Firebase password reset link was sent to ${email}.`);
    } catch (err: any) {
      this.setStatusBanner('forgot-auth-error', 'error', err?.message || 'Could not resend password reset link.');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  public async handleSubmit(e: Event) {
    if (this.authView === 'quick_unlock') {
      return this.handleQuickUnlock(e);
    }
    if (this.authView === 'signup') {
      return this.handleStandardSignup(e);
    }
    return this.handleStandardLogin(e);
  }

  public getMode(): 'login' | 'signin' {
    return this.authView === 'signup' ? 'signin' : 'login';
  }

  public setMode(m: 'login' | 'signin') {
    if (m === 'login') {
      this.showAuthView('login');
    } else {
      this.showAuthView('signup');
    }
  }

  // --------------------------------------------------------------------------
  // Session Termination & Profile
  // --------------------------------------------------------------------------

  public async logout() {
    try {
      (window as any).AtlasVoice?.endSession?.();
    } catch { /* ignore */ }
    try {
      const { userCloudSync } = await import('./userCloudSync.ts');
      await Promise.race([
        userCloudSync.syncAllUp(),
        new Promise((resolve) => setTimeout(resolve, 1500))
      ]);
    } catch { /* ignore */ }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mashos_before_logout'));
    }
    if (auth) {
      try { await signOut(auth); } catch { /* ignore */ }
    }
    fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    this.notifyUserChange(null);
    this.scrubNonUsernameLocalStorage(false);

    if ((window as any).MashCore?.wm?.windows) {
      (window as any).MashCore.wm.windows.slice().forEach((w: any) => {
        (window as any).MashCore.wm.close(w.id);
      });
    }

    sessionStorage.removeItem('mashos_session_unlocked');
    document.getElementById('os-container')?.classList.add('hidden');
    lockScreenManager.lock(true);

    this.setupAuthScreen();
  }

  public async updateProfile(updates: Partial<UserAccount>): Promise<UserAccount> {
    let current = this.getCurrentUser();
    if (!current) throw new Error("No active user session");

    if (auth?.currentUser && !isValidMoId(current.userId)) {
      current = await this.resolveCloudAccount(auth.currentUser);
    }

    const immutableMoId = normalizeMoId(current.userId);
    if (!immutableMoId) {
      throw new Error("Verified MashOS ID not ready yet. Please try again once connected to the cloud.");
    }

    const sanitizedUpdates = stripSensitiveFields({ ...updates } as any);
    delete (sanitizedUpdates as any).userId;
    delete (sanitizedUpdates as any).uid;
    delete (sanitizedUpdates as any).createdAt;

    if (sanitizedUpdates.photoURL && !isSafeImageUrl(sanitizedUpdates.photoURL)) {
      throw new Error('Invalid profile image URL. Only HTTPS/HTTP or raster data images are allowed.');
    }

    const updated: UserAccount = {
      ...current,
      ...sanitizedUpdates,
      userId: immutableMoId,
      uid: auth?.currentUser?.uid || current.uid,
      cloudMoVerified: true
    };

    if (auth?.currentUser && sanitizedUpdates.fullname) {
      try {
        await fbUpdateProfile(auth.currentUser, { displayName: sanitizedUpdates.fullname });
      } catch { /* ignore */ }
    }

    if (db && auth?.currentUser) {
      const uid = auth.currentUser.uid;
      const profilePath = `users/${uid}/profile/info`;
      try {
        const profilePayload = stripCloudTransientFields({
          uid,
          ownerUid: uid,
          userId: immutableMoId,
          username: updated.username,
          cleanUsername: updated.cleanUsername,
          fullname: updated.fullname,
          email: updated.email,
          emoji: updated.emoji,
          photoURL: updated.photoURL,
          bio: updated.bio,
          updatedAt: Date.now()
        });
        await setDoc(doc(db, 'users', uid, 'profile', 'info'), profilePayload, { merge: true });

        await this.syncDirectoryAndPublicRecords(updated, updated.email || auth.currentUser.email || `${updated.cleanUsername}@mashos.cloud`);
      } catch (err: any) {
        if (String(err?.message || '').toLowerCase().includes('permission')) {
          handleFirestoreError(err, OperationType.WRITE, profilePath);
        }
        console.warn("Could not save profile updates to Firestore:", err);
      }
    }

    this.saveStoredUsername(updated.username || updated.email);
    this.notifyUserChange(updated);
    this.showDesktopUI(updated);
    return updated;
  }

  public syncUserIdentityAcrossUI(account: UserAccount | null) {
    if (typeof document === 'undefined') return;

    const inVm = isVmSandboxMode();
    const vmOs = inVm ? getVmSandboxOs() : 'default';
    const vmGuestName =
      vmOs === 'win11' ? 'Windows 11 Guest' : vmOs === 'macos' ? 'macOS Guest' : 'Guest User';
    const moId = inVm
      ? 'GUEST-VM'
      : (account && isValidMoId(account.userId) ? normalizeMoId(account.userId)! : 'MO----');
    const fullname = inVm ? vmGuestName : (account?.fullname || account?.username || 'MashOS User');
    const emailPart = inVm
      ? 'Isolated Guest VM • No Account Data'
      : (account?.email || account?.cleanUsername || (account ? 'Signed in' : 'Signed out'));
    const safeAvatarContent =
      !inVm && account?.photoURL && isSafeImageUrl(account.photoURL)
        ? `<img src="${escapeHTML(account.photoURL)}" class="w-full h-full object-cover rounded-full" alt="avatar" />`
        : escapeHTML(account?.emoji || (fullname ? fullname.substring(0, 2).toUpperCase() : '🧬'));

    // Default Start Menu & Taskbar Avatar
    const startUname = document.getElementById('start-username');
    const startUemail = document.getElementById('start-useremail');
    const startAvatar = document.getElementById('start-avatar');
    const userAvatarText = document.getElementById('user-avatar-text');
    if (startUname) startUname.innerText = fullname;
    if (startUemail) {
      startUemail.innerText = inVm
        ? 'Isolated Guest VM • No Account Data'
        : (account ? `${emailPart} • ${moId}` : 'user@mashos.local');
    }
    if (startAvatar) startAvatar.innerHTML = safeAvatarContent;
    if (userAvatarText) userAvatarText.innerHTML = safeAvatarContent;

    // Windows 11 Start Menu Footer
    const win11Name = document.getElementById('win11-start-username');
    const win11Email = document.getElementById('win11-start-useremail');
    const win11Avatar = document.getElementById('win11-start-avatar');
    if (win11Name) win11Name.innerText = fullname;
    if (win11Email) {
      win11Email.innerText = inVm
        ? 'Isolated Guest VM • No Account Data'
        : (account ? `${emailPart} • ${moId}` : 'Signed out');
    }
    if (win11Avatar) win11Avatar.innerHTML = safeAvatarContent;

    // Quick Unlock Card
    const quickName = document.getElementById('quick-user-name');
    const quickIdEl = document.getElementById('quick-user-id');
    const quickNotName = document.getElementById('quick-not-name');
    if (!inVm && account && isValidMoId(account.userId)) {
      if (quickName) quickName.innerText = fullname;
      if (quickNotName) quickNotName.innerText = fullname;
      if (quickIdEl) {
        quickIdEl.innerText = moId;
        quickIdEl.classList.remove('hidden');
      }
    }

    // Settings App Live Badges
    const setPreviewName = document.getElementById('settings-profile-preview-name');
    const setPreviewEmail = document.getElementById('settings-profile-preview-email');
    const setPreviewId = document.getElementById('settings-profile-preview-id');
    const setDisplayId = document.getElementById('profile-display-userid');
    const setInputId = document.getElementById('profile-input-userid') as HTMLInputElement | null;
    if (setPreviewName && (inVm || account)) setPreviewName.innerText = fullname;
    if (setPreviewEmail && (inVm || account)) setPreviewEmail.innerText = emailPart;
    if (setPreviewId) setPreviewId.innerText = moId;
    if (setDisplayId) setDisplayId.innerText = moId;
    if (setInputId) setInputId.value = moId;

    // Chat App Header Meta
    const chatMeta = document.getElementById('chat-sidebar-user-meta');
    if (chatMeta) chatMeta.innerText = inVm ? 'Guest VM • Isolated Sandbox' : `${moId} • ${fullname}`;
  }

  public showDesktopUI(account: UserAccount) {
    sessionStorage.setItem('mashos_session_unlocked', 'true');
    lockScreenManager.onSessionUnlocked();

    try {
      this.syncUserIdentityAcrossUI(account);
    } catch (err) {
      console.warn('syncUserIdentityAcrossUI warning:', err);
    }

    document.getElementById('startup-screen')?.classList.add('hidden');
    document.getElementById('auth-screen')?.classList.add('hidden');
    document.getElementById('lock-screen')?.classList.add('hidden');
    document.getElementById('os-container')?.classList.remove('hidden');

    try {
      lockScreenManager.updateUserBadge();
    } catch { /* ignore */ }

    try { (window as any).MashCore?.files?.init?.(); } catch (err) { console.warn('files.init warning:', err); }
    try { (window as any).MashUI?.renderDesktopShortcuts?.(); } catch (err) { console.warn('renderDesktopShortcuts warning:', err); }
    try { (window as any).MashFilesUI?.refresh?.(); } catch { /* ignore */ }
    try {
      window.dispatchEvent(new CustomEvent('mashos_user_unlocked', { detail: { account } }));
    } catch (err) {
      console.warn('mashos_user_unlocked dispatch warning:', err);
    }
  }
}

export const authManager = new AuthManager();
