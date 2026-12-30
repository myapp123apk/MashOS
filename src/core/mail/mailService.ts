// MashOS Mail — Central Mailbox State, Sync Engine & Notification Manager
// Encrypted Google connection sessions are persisted per authenticated user in Firestore
// (/users/{uid}/google_connections/{accountId}) via googleConnectionStore.ts.
// Non-secret sync metadata (historyId, seen IDs, preferences) lives in users/{uid}/app_state/mail_meta.

import { onAuthStateChanged } from 'firebase/auth';
import { auth, authPersistenceReady } from '../firebase.ts';
import { notifications } from '../notifications.ts';
import { filesystem } from '../filesystem.ts';
import { sanitizeTransferName, isTextLikeFile } from '../driveService.ts';
import { CLOUD_APP_STATE_EVENT, userCloudSync } from '../userCloudSync.ts';
import { isVmSandboxMode } from '../vmSandbox.ts';
import {
  clearGoogleConnectionCryptoCache,
  deleteGoogleConnectionFromFirestore,
  loadGoogleConnectionsFromFirestore,
  saveGoogleConnectionToFirestore,
  subscribeGoogleConnectionsFromFirestore,
  updateGoogleConnectionMetaInFirestore,
  type PersistedGoogleConnection
} from './googleConnectionStore.ts';
import {
  clearAllGmailTokens,
  clearGmailToken,
  ensureFreshGmailToken,
  getAnyCachedDriveSession,
  getCachedDriveToken,
  getCachedGmailEntry,
  getCachedGmailToken,
  hasDriveScope,
  isGmailOAuthConfigured,
  isGmailTokenExpiringSoon,
  onGmailTokenUpdated,
  refreshGmailTokenSilently,
  requestGmailAccessToken,
  revokeGmailToken,
  storeGmailToken,
  storeGmailTokenAt
} from './mailAuth.ts';
import { MAIL_PROVIDERS, MAIL_PROVIDER_CAPABILITIES } from './providers/futureProviders.ts';
import { gmailProvider, MailApiError } from './providers/gmailProvider.ts';
import type {
  MailAccount,
  MailAttachmentMeta,
  MailComposePayload,
  MailFolderId,
  MailLabel,
  MailListResult,
  MailMessageDetail,
  MailMessageSummary,
  MailProviderCapabilities,
  MailProviderId,
  MailThread
} from './types.ts';

export const MASHOS_MAIL_CHANGED_EVENT = 'mashos_mail_changed';
const MAIL_META_APP_ID = 'mail_meta';
const POLL_INTERVAL_MS = 60_000;
const MAX_SEEN_IDS = 200;

export interface MailMetaAccount {
  id: string;
  provider: MailProviderId;
  email: string;
  displayName: string;
  picture?: string;
  historyId?: string;
  lastSyncedAt?: number;
  messagesTotal?: number;
  threadsTotal?: number;
}

export interface MailMetaPayload {
  accounts: MailMetaAccount[];
  activeAccountId: string;
  seenMessageIds: string[];
  pollingEnabled: boolean;
  signatureByAccount: Record<string, string>;
}

const DEFAULT_META: MailMetaPayload = {
  accounts: [],
  activeAccountId: '',
  seenMessageIds: [],
  pollingEnabled: true,
  signatureByAccount: {}
};

function sanitizeAccountMeta(raw: any): MailMetaAccount | null {
  if (!raw || typeof raw !== 'object') return null;
  const email = String(raw.email || '').trim().toLowerCase();
  if (!email || !email.includes('@') || email.length > 254) return null;
  const provider: MailProviderId =
    raw.provider === 'outlook' || raw.provider === 'yahoo' ? raw.provider : 'gmail';
  const id = `${provider}:${email}`;
  const out: MailMetaAccount = {
    id,
    provider,
    email,
    displayName: String(raw.displayName || email.split('@')[0]).trim().slice(0, 120)
  };
  if (typeof raw.picture === 'string' && raw.picture.startsWith('https://') && raw.picture.length <= 1024) {
    out.picture = raw.picture;
  }
  if (typeof raw.historyId === 'string' && raw.historyId.trim() && raw.historyId.length <= 64) {
    out.historyId = raw.historyId.trim();
  }
  if (typeof raw.lastSyncedAt === 'number' && Number.isFinite(raw.lastSyncedAt) && raw.lastSyncedAt >= 0) {
    out.lastSyncedAt = Math.round(raw.lastSyncedAt);
  }
  if (typeof raw.messagesTotal === 'number' && Number.isFinite(raw.messagesTotal) && raw.messagesTotal >= 0) {
    out.messagesTotal = Math.round(raw.messagesTotal);
  }
  if (typeof raw.threadsTotal === 'number' && Number.isFinite(raw.threadsTotal) && raw.threadsTotal >= 0) {
    out.threadsTotal = Math.round(raw.threadsTotal);
  }
  return out;
}

class MashMailService {
  public accounts: MailAccount[] = [];
  public activeAccountId = '';
  public currentFolder: MailFolderId = 'inbox';
  public searchQuery = '';
  public messages: MailMessageSummary[] = [];
  public nextPageToken: string | null = null;
  public labels: MailLabel[] = [];
  public selectedThread: MailThread | null = null;
  public selectedMessageId: string | null = null;
  public selectedDraftId: string | null = null;
  public selectedIds = new Set<string>();
  public loadingList = false;
  public loadingMore = false;
  public loadingThread = false;
  public syncing = false;
  public connecting = false;
  public hydrating = false;
  public restoringSession = false;
  public lastSyncedAt = 0;
  public error: string | null = null;
  public syncNotice: string | null = null;
  public needsReconnect = false;
  public pollingEnabled = true;
  public draftCount = 0;
  public signatureByAccount: Record<string, string> = {};

  private seenMessageIds: string[] = [];
  private seenSet = new Set<string>();
  private initialized = false;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private proactiveRefreshTimer: ReturnType<typeof setTimeout> | null = null;
  private listRequestSeq = 0;
  private threadRequestSeq = 0;
  private lastUserUid: string | null = null;
  private hydratedUid: string | null = null;
  private hydratingPromise: Promise<void> | null = null;
  private subscribedUid: string | null = null;
  private unsubscribeConnections: (() => void) | null = null;

  // Strictly in-memory session caches (zero persistent storage; wiped on sign-out / account removal)
  private folderCache = new Map<string, { messages: MailMessageSummary[]; nextPageToken: string | null; cachedAt: number }>();
  private threadCache = new Map<string, { thread: MailThread; cachedAt: number }>();
  private labelsCache = new Map<string, { labels: MailLabel[]; draftCount: number; cachedAt: number }>();
  private inflightThreadRequests = new Map<string, Promise<MailThread | null>>();
  private inflightFolderRequests = new Map<string, Promise<MailListResult | MailMessageSummary[] | null>>();
  private lastSavedMetaSignature = '';
  private prefetchTimer: ReturnType<typeof setTimeout> | null = null;

  public init() {
    if (this.initialized || typeof window === 'undefined' || isVmSandboxMode()) return;
    this.initialized = true;
    this.lastUserUid = auth?.currentUser?.uid || null;
    this.loadMetaFromCloud();

    onGmailTokenUpdated((email, entry) => {
      const account = this.accounts.find((a) => a.provider === 'gmail' && a.email === email);
      if (account) {
        account.connectedInSession = true;
        account.needsReconnect = false;
        if (account.id === this.activeAccountId) {
          this.needsReconnect = false;
          this.restoringSession = false;
          if (this.error && /session.*expired|reconnect/i.test(this.error)) {
            this.error = null;
          }
        }
        void saveGoogleConnectionToFirestore({
          provider: 'gmail',
          email: account.email,
          displayName: account.displayName,
          picture: account.picture,
          scope: entry.scope,
          accessToken: entry.accessToken,
          expiresAt: entry.expiresAt,
          historyId: account.historyId,
          lastSyncedAt: account.lastSyncedAt,
          messagesTotal: account.messagesTotal,
          threadsTotal: account.threadsTotal,
          needsUserAction: false
        }).catch(() => {});
        this.scheduleProactiveRefresh();
        this.emitChange();
      }
    });

    if (auth) {
      onAuthStateChanged(auth, (user) => {
        const nextUid = user?.uid || null;
        if (nextUid !== this.lastUserUid) {
          this.lastUserUid = nextUid;
          clearAllGmailTokens();
          clearGoogleConnectionCryptoCache();
          this.resetSessionState();
          this.loadMetaFromCloud();
        }
        if (nextUid) {
          this.ensureConnectionsSubscription(nextUid);
          void this.hydrateConnectionsFromFirestore();
        }
        this.emitChange();
      });
    }

    void authPersistenceReady.then(() => {
      if (auth?.currentUser?.uid) {
        void this.hydrateConnectionsFromFirestore();
      }
    });

    window.addEventListener('mashos_user_changed', () => {
      const nextUid = auth?.currentUser?.uid || null;
      if (nextUid !== this.lastUserUid) {
        this.lastUserUid = nextUid;
        clearAllGmailTokens();
        clearGoogleConnectionCryptoCache();
        this.resetSessionState();
      }
      this.loadMetaFromCloud();
      if (nextUid) {
        this.ensureConnectionsSubscription(nextUid);
        void this.hydrateConnectionsFromFirestore();
      }
      this.emitChange();
    });

    window.addEventListener('mashos_user_unlocked', () => {
      const uid = auth?.currentUser?.uid || null;
      if (uid) {
        this.ensureConnectionsSubscription(uid);
        void this.hydrateConnectionsFromFirestore();
      }
    });

    window.addEventListener('mashos_before_logout', () => {
      clearAllGmailTokens();
      clearGoogleConnectionCryptoCache();
      this.resetSessionState();
      this.emitChange();
    });

    window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
      const detail = (ev as CustomEvent)?.detail;
      if (detail?.appId === MAIL_META_APP_ID) {
        this.loadMetaFromCloud();
        this.emitChange();
      }
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.ensureProactiveActiveSession().then(() => this.runBackgroundPoll());
      }
    });

    window.addEventListener('online', () => {
      void this.ensureProactiveActiveSession().then(() => this.runBackgroundPoll());
    });

    if (this.pollTimer) clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => {
      void this.runBackgroundPoll();
    }, POLL_INTERVAL_MS);
  }

  private resetSessionState() {
    this.accounts = [];
    this.activeAccountId = '';
    this.currentFolder = 'inbox';
    this.searchQuery = '';
    this.messages = [];
    this.nextPageToken = null;
    this.labels = [];
    this.selectedThread = null;
    this.selectedMessageId = null;
    this.selectedDraftId = null;
    this.selectedIds.clear();
    this.loadingList = false;
    this.loadingMore = false;
    this.loadingThread = false;
    this.syncing = false;
    this.connecting = false;
    this.hydrating = false;
    this.restoringSession = false;
    this.lastSyncedAt = 0;
    this.error = null;
    this.syncNotice = null;
    this.needsReconnect = false;
    this.draftCount = 0;
    this.seenMessageIds = [];
    this.seenSet.clear();
    this.signatureByAccount = {};
    this.folderCache.clear();
    this.threadCache.clear();
    this.labelsCache.clear();
    this.inflightThreadRequests.clear();
    this.inflightFolderRequests.clear();
    this.lastSavedMetaSignature = '';
    this.hydratedUid = null;
    this.hydratingPromise = null;
    this.teardownConnectionsSubscription();
    if (this.proactiveRefreshTimer) {
      clearTimeout(this.proactiveRefreshTimer);
      this.proactiveRefreshTimer = null;
    }
  }

  private teardownConnectionsSubscription() {
    if (this.unsubscribeConnections) {
      try {
        this.unsubscribeConnections();
      } catch { /* ignore */ }
      this.unsubscribeConnections = null;
    }
    this.subscribedUid = null;
  }

  private ensureConnectionsSubscription(uid: string) {
    if (!uid || isVmSandboxMode()) return;
    if (this.subscribedUid === uid && this.unsubscribeConnections) return;
    this.teardownConnectionsSubscription();
    this.subscribedUid = uid;
    this.unsubscribeConnections = subscribeGoogleConnectionsFromFirestore(
      uid,
      ({ connections, removedAccountIds, isInitial }) => {
        if (auth?.currentUser?.uid !== uid) return;
        this.applyRemoteConnectionsSnapshot(connections, removedAccountIds, isInitial);
      }
    );
  }

  private applyRemoteConnectionsSnapshot(
    connections: PersistedGoogleConnection[],
    removedAccountIds: string[],
    isInitial: boolean
  ) {
    const now = Date.now();
    let changed = false;
    let shouldRefreshMailbox = false;

    if (!isInitial && removedAccountIds.length > 0) {
      const removedSet = new Set(removedAccountIds);
      for (const acc of this.accounts) {
        if (removedSet.has(acc.id)) {
          this.invalidateAccountCaches(acc.id);
          if (acc.provider === 'gmail') clearGmailToken(acc.email);
          delete this.signatureByAccount[acc.id];
          changed = true;
        }
      }
      if (changed) {
        this.accounts = this.accounts.filter((a) => !removedSet.has(a.id));
        if (removedSet.has(this.activeAccountId)) {
          this.activeAccountId = this.accounts[0]?.id || '';
          this.messages = [];
          this.nextPageToken = null;
          this.labels = [];
          this.selectedThread = null;
          this.selectedMessageId = null;
          this.selectedDraftId = null;
          this.selectedIds.clear();
          this.draftCount = 0;
          const next = this.getActiveAccount();
          this.needsReconnect = Boolean(next && !next.connectedInSession);
          this.restoringSession = false;
          this.error = null;
          if (next?.connectedInSession) shouldRefreshMailbox = true;
        }
      }
    }

    for (const conn of connections) {
      const existing = this.accounts.find((a) => a.id === conn.accountId);
      const cached = getCachedGmailEntry(conn.email);
      let hasValidToken = Boolean(cached);

      // Adopt a fresher encrypted token pushed by another device automatically
      if (
        conn.tokenDecrypted &&
        conn.accessToken &&
        conn.expiresAt > now + 30_000 &&
        (!cached || conn.expiresAt > cached.expiresAt + 10_000)
      ) {
        const stored = storeGmailTokenAt(conn.email, conn.accessToken, conn.expiresAt, conn.scope);
        if (stored) {
          hasValidToken = true;
          changed = true;
        }
      }

      const merged: MailAccount = {
        id: conn.accountId,
        provider: conn.provider,
        email: conn.email,
        displayName: conn.displayName || existing?.displayName || conn.email.split('@')[0],
        picture: conn.picture || existing?.picture || '',
        historyId: existing?.historyId || conn.historyId || '',
        lastSyncedAt: Math.max(existing?.lastSyncedAt || 0, conn.lastSyncedAt || 0) || undefined,
        messagesTotal: conn.messagesTotal ?? existing?.messagesTotal,
        threadsTotal: conn.threadsTotal ?? existing?.threadsTotal,
        connectedInSession: hasValidToken,
        needsReconnect: !hasValidToken
      };

      if (existing) {
        if (
          existing.connectedInSession !== merged.connectedInSession ||
          existing.displayName !== merged.displayName ||
          existing.picture !== merged.picture ||
          existing.historyId !== merged.historyId
        ) {
          changed = true;
        }
        const idx = this.accounts.indexOf(existing);
        this.accounts[idx] = merged;
      } else {
        this.accounts.push(merged);
        changed = true;
      }

      if (!this.activeAccountId) {
        this.activeAccountId = merged.id;
        changed = true;
      }

      if (merged.id === this.activeAccountId && hasValidToken) {
        this.needsReconnect = false;
        this.restoringSession = false;
        if (this.error && /session.*expired|reconnect/i.test(this.error)) {
          this.error = null;
        }
        if (merged.lastSyncedAt) {
          this.lastSyncedAt = Math.max(this.lastSyncedAt, merged.lastSyncedAt);
        }
        this.scheduleProactiveRefresh();
        if (this.messages.length === 0) {
          shouldRefreshMailbox = true;
        }
      }
    }

    if (changed) {
      this.emitChange();
    }
    if (shouldRefreshMailbox && !this.syncing && !this.loadingList) {
      void this.refreshMailbox(true);
    }
  }

  private getFolderCacheKey(accountId: string, folder: MailFolderId, searchQuery: string): string {
    return `${accountId}::${folder}::${searchQuery.trim()}`;
  }

  private getThreadCacheKey(accountId: string, threadId: string): string {
    return `${accountId}::${threadId}`;
  }

  private storeFolderCache(accountId: string, folder: MailFolderId, searchQuery: string, messages: MailMessageSummary[], nextPageToken: string | null) {
    if (!accountId) return;
    const key = this.getFolderCacheKey(accountId, folder, searchQuery);
    this.folderCache.delete(key);
    this.folderCache.set(key, {
      messages: [...messages],
      nextPageToken,
      cachedAt: Date.now()
    });
    while (this.folderCache.size > 40) {
      const oldest = this.folderCache.keys().next().value;
      if (!oldest) break;
      this.folderCache.delete(oldest);
    }
  }

  private storeThreadCache(accountId: string, thread: MailThread) {
    if (!accountId || !thread?.id) return;
    const key = this.getThreadCacheKey(accountId, thread.id);
    this.threadCache.delete(key);
    this.threadCache.set(key, {
      thread,
      cachedAt: Date.now()
    });
    while (this.threadCache.size > 80) {
      const oldest = this.threadCache.keys().next().value;
      if (!oldest) break;
      this.threadCache.delete(oldest);
    }
  }

  private invalidateAccountCaches(accountId: string, opts?: { keepThreads?: boolean; onlyFolders?: MailFolderId[] }) {
    for (const key of Array.from(this.folderCache.keys())) {
      if (!key.startsWith(`${accountId}::`)) continue;
      if (opts?.onlyFolders) {
        const matches = opts.onlyFolders.some((f) => key.startsWith(`${accountId}::${f}::`));
        if (!matches) continue;
      }
      this.folderCache.delete(key);
    }
    if (!opts?.keepThreads) {
      for (const key of Array.from(this.threadCache.keys())) {
        if (key.startsWith(`${accountId}::`)) this.threadCache.delete(key);
      }
    }
    if (!opts?.onlyFolders) {
      this.labelsCache.delete(accountId);
    }
  }

  private updateThreadCacheMessage(accountId: string, updater: (m: MailMessageDetail) => void) {
    for (const [key, entry] of this.threadCache.entries()) {
      if (!key.startsWith(`${accountId}::`)) continue;
      entry.thread.messages.forEach(updater);
    }
  }

  private emitChange() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(MASHOS_MAIL_CHANGED_EVENT));
    }
  }

  private loadMetaFromCloud() {
    const raw = userCloudSync.getAppState<Partial<MailMetaPayload>>(MAIL_META_APP_ID, DEFAULT_META);
    const metaAccounts: MailAccount[] = [];
    const seenIds = new Set<string>();

    if (Array.isArray(raw?.accounts)) {
      for (const item of raw.accounts.slice(0, 8)) {
        const clean = sanitizeAccountMeta(item);
        if (!clean || seenIds.has(clean.id)) continue;
        seenIds.add(clean.id);
        const hasToken = clean.provider === 'gmail' ? Boolean(getCachedGmailToken(clean.email)) : false;
        const existing = this.accounts.find((a) => a.id === clean.id);
        metaAccounts.push({
          ...clean,
          historyId: existing?.historyId || clean.historyId,
          lastSyncedAt: Math.max(existing?.lastSyncedAt || 0, clean.lastSyncedAt || 0) || undefined,
          connectedInSession: hasToken,
          needsReconnect: !hasToken
        });
      }
    }

    // Preserve any newly connected in-memory account not yet echoed back from cloud
    for (const acc of this.accounts) {
      if (!seenIds.has(acc.id)) {
        const hasToken = acc.provider === 'gmail' ? Boolean(getCachedGmailToken(acc.email)) : false;
        metaAccounts.push({
          ...acc,
          connectedInSession: hasToken,
          needsReconnect: !hasToken
        });
        seenIds.add(acc.id);
      }
    }

    this.accounts = metaAccounts;

    const rawActive = typeof raw?.activeAccountId === 'string' ? raw.activeAccountId : '';
    if (this.activeAccountId && this.accounts.some((a) => a.id === this.activeAccountId)) {
      // keep current selection
    } else if (rawActive && this.accounts.some((a) => a.id === rawActive)) {
      this.activeAccountId = rawActive;
    } else {
      this.activeAccountId = this.accounts[0]?.id || '';
    }

    this.pollingEnabled = raw?.pollingEnabled !== false;

    const sigs: Record<string, string> = {};
    if (raw?.signatureByAccount && typeof raw.signatureByAccount === 'object' && !Array.isArray(raw.signatureByAccount)) {
      let count = 0;
      for (const [k, v] of Object.entries(raw.signatureByAccount)) {
        if (count >= 8) break;
        if (typeof v === 'string') {
          sigs[k.slice(0, 265)] = v.slice(0, 1000);
          count++;
        }
      }
    }
    this.signatureByAccount = { ...sigs, ...this.signatureByAccount };

    if (Array.isArray(raw?.seenMessageIds)) {
      const merged = Array.from(new Set([...this.seenMessageIds, ...raw.seenMessageIds.filter((x) => typeof x === 'string' && x.length <= 128)]));
      this.seenMessageIds = merged.slice(-MAX_SEEN_IDS);
      this.seenSet = new Set(this.seenMessageIds);
    }

    const active = this.getActiveAccount();
    this.needsReconnect = Boolean(active && !active.connectedInSession && !this.hydrating && !this.restoringSession);
    if (active?.lastSyncedAt) {
      this.lastSyncedAt = Math.max(this.lastSyncedAt, active.lastSyncedAt);
    }
  }

  public async waitForInitialHydration(): Promise<void> {
    if (isVmSandboxMode()) return;
    await authPersistenceReady;
    const uid = auth?.currentUser?.uid || null;
    if (!uid) return;
    if (this.hydratedUid === uid) return;
    if (this.hydratingPromise) {
      await this.hydratingPromise;
      return;
    }
    await this.hydrateConnectionsFromFirestore();
  }

  public async hydrateConnectionsFromFirestore(force = false): Promise<void> {
    if (typeof window === 'undefined' || isVmSandboxMode()) return;
    await authPersistenceReady;
    const uid = auth?.currentUser?.uid || null;
    if (!uid) return;

    if (!force && this.hydratedUid === uid) {
      return;
    }
    this.ensureConnectionsSubscription(uid);
    if (this.hydratingPromise) {
      await this.hydratingPromise;
      return;
    }

    this.hydrating = true;
    this.emitChange();

    const run = (async () => {
      try {
        const persisted = await loadGoogleConnectionsFromFirestore();
        if (auth?.currentUser?.uid !== uid) return;

        const now = Date.now();
        const accountsToRefreshSilently: MailAccount[] = [];
        let activeRestoredFresh = false;

        for (const conn of persisted) {
          const existing = this.accounts.find((a) => a.id === conn.accountId);
          let restoredValid = false;

          if (conn.tokenDecrypted && conn.accessToken && conn.expiresAt > now + 30_000) {
            const stored = storeGmailTokenAt(conn.email, conn.accessToken, conn.expiresAt, conn.scope);
            restoredValid = Boolean(stored);
          } else if (getCachedGmailToken(conn.email)) {
            restoredValid = true;
          }

          const merged: MailAccount = {
            id: conn.accountId,
            provider: conn.provider,
            email: conn.email,
            displayName: conn.displayName || existing?.displayName || conn.email.split('@')[0],
            picture: conn.picture || existing?.picture || '',
            historyId: existing?.historyId || conn.historyId || '',
            lastSyncedAt: Math.max(existing?.lastSyncedAt || 0, conn.lastSyncedAt || 0) || undefined,
            messagesTotal: conn.messagesTotal ?? existing?.messagesTotal,
            threadsTotal: conn.threadsTotal ?? existing?.threadsTotal,
            connectedInSession: restoredValid,
            needsReconnect: false
          };

          if (existing) {
            const idx = this.accounts.indexOf(existing);
            this.accounts[idx] = merged;
          } else {
            this.accounts.push(merged);
          }

          if (!restoredValid || isGmailTokenExpiringSoon(conn.email, 300_000)) {
            accountsToRefreshSilently.push(merged);
          }
          if (merged.id === this.activeAccountId && restoredValid) {
            activeRestoredFresh = true;
          }
        }

        if (!this.activeAccountId || !this.accounts.some((a) => a.id === this.activeAccountId)) {
          this.activeAccountId = this.accounts[0]?.id || '';
        }

        this.hydratedUid = uid;

        const active = this.getActiveAccount();
        if (active && active.connectedInSession) {
          this.needsReconnect = false;
          this.restoringSession = false;
          if (active.lastSyncedAt) {
            this.lastSyncedAt = Math.max(this.lastSyncedAt, active.lastSyncedAt);
          }
          this.scheduleProactiveRefresh();
          if (activeRestoredFresh && this.messages.length === 0) {
            void this.refreshMailbox(true);
          }
        } else if (active && !active.connectedInSession) {
          this.restoringSession = true;
          this.needsReconnect = false;
        }

        this.hydrating = false;
        this.emitChange();

        if (accountsToRefreshSilently.length > 0 && navigator.onLine) {
          for (const acc of accountsToRefreshSilently) {
            if (auth?.currentUser?.uid !== uid) break;
            const refreshed = await refreshGmailTokenSilently(acc.email);
            if (refreshed) {
              acc.connectedInSession = true;
              acc.needsReconnect = false;
              if (acc.id === this.activeAccountId) {
                this.needsReconnect = false;
                this.restoringSession = false;
                this.scheduleProactiveRefresh();
                if (this.messages.length === 0) {
                  void this.refreshMailbox(true);
                }
              }
            } else if (!getCachedGmailToken(acc.email)) {
              acc.connectedInSession = false;
              acc.needsReconnect = true;
              if (acc.id === this.activeAccountId) {
                this.restoringSession = false;
                this.needsReconnect = true;
              }
              // Keep needsReconnect local to this browser so another device's active session stays intact.
            }
            this.emitChange();
          }
        } else {
          this.restoringSession = false;
          if (active && !active.connectedInSession) {
            active.needsReconnect = true;
            this.needsReconnect = true;
          }
          this.emitChange();
        }
      } catch (err) {
        console.warn('Google connection hydration warning:', err);
        this.hydrating = false;
        this.restoringSession = false;
        const active = this.getActiveAccount();
        if (active && !active.connectedInSession) {
          active.needsReconnect = true;
          this.needsReconnect = true;
        }
        this.emitChange();
      } finally {
        this.hydratingPromise = null;
      }
    })();

    this.hydratingPromise = run;
    await run;
  }

  private scheduleProactiveRefresh() {
    if (this.proactiveRefreshTimer) {
      clearTimeout(this.proactiveRefreshTimer);
      this.proactiveRefreshTimer = null;
    }
    if (typeof window === 'undefined' || isVmSandboxMode()) return;
    const active = this.getActiveAccount();
    if (!active || active.provider !== 'gmail') return;
    const entry = getCachedGmailEntry(active.email);
    if (!entry) return;

    const refreshInMs = Math.max(10_000, entry.expiresAt - Date.now() - 240_000);
    this.proactiveRefreshTimer = setTimeout(() => {
      this.proactiveRefreshTimer = null;
      void this.ensureProactiveActiveSession();
    }, refreshInMs);
  }

  private async ensureProactiveActiveSession(): Promise<void> {
    if (this.connecting || isVmSandboxMode()) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const active = this.getActiveAccount();
    if (!active || active.provider !== 'gmail') return;
    if (!isGmailTokenExpiringSoon(active.email, 300_000)) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;

    const refreshed = await refreshGmailTokenSilently(active.email);
    if (refreshed) {
      active.connectedInSession = true;
      active.needsReconnect = false;
      if (active.id === this.activeAccountId) {
        this.needsReconnect = false;
      }
      this.scheduleProactiveRefresh();
      this.emitChange();
    }
  }

  public async ensureValidSessionForDrive(interactive = false): Promise<{ email: string; accessToken: string } | null> {
    await this.waitForInitialHydration();

    const active = this.getActiveAccount();
    if (active && active.provider === 'gmail') {
      const existingDrive = getCachedDriveToken(active.email);
      if (existingDrive && !isGmailTokenExpiringSoon(active.email, 60_000)) {
        return { email: active.email, accessToken: existingDrive };
      }
      const refreshed = await ensureFreshGmailToken(active.email, {
        ignoreCooldown: interactive,
        minRemainingMs: 60_000
      });
      if (refreshed && hasDriveScope(refreshed.scope)) {
        return { email: active.email, accessToken: refreshed.accessToken };
      }
      if (existingDrive) {
        return { email: active.email, accessToken: existingDrive };
      }
    }

    const anyDrive = getAnyCachedDriveSession();
    if (anyDrive) return anyDrive;

    for (const acc of this.accounts) {
      if (acc.provider !== 'gmail') continue;
      const refreshed = await ensureFreshGmailToken(acc.email, {
        ignoreCooldown: interactive,
        minRemainingMs: 60_000
      });
      if (refreshed && hasDriveScope(refreshed.scope)) {
        return { email: acc.email, accessToken: refreshed.accessToken };
      }
    }

    return null;
  }

  private saveMetaToCloud(force = false) {
    const cleanAccounts: MailMetaAccount[] = this.accounts.slice(0, 8).map((a) => {
      const clean = sanitizeAccountMeta(a);
      return clean || {
        id: a.id,
        provider: a.provider,
        email: a.email,
        displayName: a.displayName
      };
    });

    const cleanSigs: Record<string, string> = {};
    let sigCount = 0;
    for (const [k, v] of Object.entries(this.signatureByAccount)) {
      if (sigCount >= 8) break;
      if (typeof v === 'string' && v.trim()) {
        cleanSigs[k.slice(0, 265)] = v.slice(0, 1000);
        sigCount++;
      }
    }

    const payload: MailMetaPayload = {
      accounts: cleanAccounts,
      activeAccountId: this.activeAccountId.slice(0, 265),
      seenMessageIds: this.seenMessageIds.slice(-MAX_SEEN_IDS),
      pollingEnabled: this.pollingEnabled,
      signatureByAccount: cleanSigs
    };

    const sig = JSON.stringify({
      accounts: cleanAccounts.map((a) => ({
        id: a.id,
        email: a.email,
        displayName: a.displayName,
        historyId: a.historyId || ''
      })),
      activeAccountId: payload.activeAccountId,
      seenLen: payload.seenMessageIds.length,
      seenLast: payload.seenMessageIds[payload.seenMessageIds.length - 1] || '',
      pollingEnabled: payload.pollingEnabled,
      sigs: cleanSigs
    });

    if (!force && sig === this.lastSavedMetaSignature) {
      return;
    }
    this.lastSavedMetaSignature = sig;
    userCloudSync.setAppState<MailMetaPayload>(MAIL_META_APP_ID, payload);
  }

  private recordSeenIds(ids: string[]) {
    let added = false;
    for (const id of ids) {
      if (!id || this.seenSet.has(id)) continue;
      this.seenSet.add(id);
      this.seenMessageIds.push(id);
      added = true;
    }
    if (this.seenMessageIds.length > MAX_SEEN_IDS) {
      this.seenMessageIds = this.seenMessageIds.slice(-MAX_SEEN_IDS);
      this.seenSet = new Set(this.seenMessageIds);
    }
    return added;
  }

  public isOAuthConfigured(): boolean {
    return isGmailOAuthConfigured();
  }

  public getProviderCapabilities(): MailProviderCapabilities[] {
    return MAIL_PROVIDER_CAPABILITIES;
  }

  public getActiveAccount(): MailAccount | null {
    if (!this.activeAccountId) return null;
    return this.accounts.find((a) => a.id === this.activeAccountId) || null;
  }

  public getActiveSignature(): string {
    const acc = this.getActiveAccount();
    if (!acc) return '';
    return this.signatureByAccount[acc.id] || '';
  }

  public setSignature(accountId: string, signature: string) {
    const trimmed = signature.slice(0, 1000);
    if (trimmed.trim()) {
      this.signatureByAccount[accountId] = trimmed;
    } else {
      delete this.signatureByAccount[accountId];
    }
    this.saveMetaToCloud(true);
    this.emitChange();
  }

  public setPollingEnabled(enabled: boolean) {
    this.pollingEnabled = Boolean(enabled);
    this.saveMetaToCloud(true);
    this.emitChange();
  }

  public getInboxUnreadCount(): number {
    const inbox = this.labels.find((l) => l.id === 'INBOX');
    return inbox?.messagesUnread || 0;
  }

  private async getFreshActiveTokenOrThrow(allowSilentRefresh = true): Promise<{ account: MailAccount; accessToken: string }> {
    await this.waitForInitialHydration();
    const account = this.getActiveAccount();
    if (!account) {
      throw new MailApiError(401, 'No email account connected. Sign in with Google to connect Gmail.', 'NO_ACCOUNT');
    }
    if (account.provider !== 'gmail') {
      throw new Error(`${MAIL_PROVIDERS[account.provider].name} is not available yet.`);
    }

    let token = getCachedGmailToken(account.email);
    if (token && isGmailTokenExpiringSoon(account.email, 60_000) && allowSilentRefresh) {
      const refreshed = await refreshGmailTokenSilently(account.email);
      if (refreshed) token = refreshed.accessToken;
    }

    if (!token) {
      // Check Firestore once in case another device just refreshed the token
      try {
        const persisted = await loadGoogleConnectionsFromFirestore();
        const match = persisted.find((c) => c.accountId === account.id);
        if (match?.tokenDecrypted && match.accessToken && match.expiresAt > Date.now() + 30_000) {
          const restored = storeGmailTokenAt(match.email, match.accessToken, match.expiresAt, match.scope);
          if (restored) token = restored.accessToken;
        }
      } catch { /* ignore */ }
    }

    if (!token && allowSilentRefresh) {
      const refreshed = await refreshGmailTokenSilently(account.email, { ignoreCooldown: true });
      if (refreshed) token = refreshed.accessToken;
    }

    if (!token) {
      account.connectedInSession = false;
      account.needsReconnect = true;
      this.needsReconnect = true;
      this.restoringSession = false;
      this.emitChange();
      throw new MailApiError(401, `Your session for ${account.email} has expired. Reconnect Gmail to continue.`, 'GMAIL_TOKEN_EXPIRED');
    }

    account.connectedInSession = true;
    account.needsReconnect = false;
    this.needsReconnect = false;
    return { account, accessToken: token };
  }

  private async runWithActiveToken<T>(
    op: (ctx: { account: MailAccount; accessToken: string }) => Promise<T>
  ): Promise<{ ctx: { account: MailAccount; accessToken: string }; result: T }> {
    const ctx = await this.getFreshActiveTokenOrThrow(true);
    try {
      const result = await op(ctx);
      return { ctx, result };
    } catch (err) {
      if (err instanceof MailApiError && err.status === 401 && err.code !== 'NO_ACCOUNT') {
        clearGmailToken(ctx.account.email);
        const refreshed = await refreshGmailTokenSilently(ctx.account.email, { ignoreCooldown: true });
        if (refreshed?.accessToken) {
          const retryCtx = { account: ctx.account, accessToken: refreshed.accessToken };
          const result = await op(retryCtx);
          return { ctx: retryCtx, result };
        }
      }
      throw err;
    }
  }

  private handleApiError(err: unknown, account?: MailAccount, silent = false): string {
    const msg = err instanceof Error ? err.message : 'Mail operation failed.';
    if (err instanceof MailApiError && err.status === 401 && err.code !== 'NO_ACCOUNT') {
      if (account && account.provider === 'gmail') {
        clearGmailToken(account.email);
        this.invalidateAccountCaches(account.id);
        account.connectedInSession = false;
        account.needsReconnect = true;
        void updateGoogleConnectionMetaInFirestore('gmail', account.email, {
          needsUserAction: true
        }).catch(() => {});
      }
      if (!account || account.id === this.activeAccountId) {
        this.restoringSession = false;
        this.needsReconnect = true;
        if (!silent) {
          this.error = `Your Gmail session expired. Click Reconnect to sign in again.`;
        }
      }
      this.emitChange();
      return msg;
    }
    if (!silent) {
      this.error = msg;
      this.emitChange();
    }
    return msg;
  }

  public clearError() {
    this.error = null;
    this.syncNotice = null;
    this.emitChange();
  }

  public async connectGmailAccount(loginHint?: string): Promise<boolean> {
    if (this.connecting) return false;
    this.connecting = true;
    this.error = null;
    this.syncNotice = null;
    this.emitChange();

    try {
      let tokenRes;
      try {
        tokenRes = await requestGmailAccessToken({ loginHint });
      } catch (firstErr: any) {
        const errMsg = String(firstErr?.message || '');
        if (/consent_required|interaction_required|login_required/i.test(errMsg)) {
          tokenRes = await requestGmailAccessToken({ loginHint, forceConsent: true });
        } else {
          throw firstErr;
        }
      }

      const profile = await gmailProvider.getProfile(tokenRes.accessToken);
      const email = String(profile.email || '').trim().toLowerCase();
      if (!email) {
        throw new Error('Could not determine your Gmail address from Google.');
      }

      const stored = storeGmailToken(email, tokenRes.accessToken, tokenRes.expiresIn, tokenRes.scope);
      const expiresAt = stored?.expiresAt || Date.now() + Math.max(60, tokenRes.expiresIn) * 1000;

      const id = `gmail:${email}`;
      const existing = this.accounts.find((a) => a.id === id);
      const now = Date.now();
      const account: MailAccount = {
        id,
        provider: 'gmail',
        email,
        displayName: profile.displayName || existing?.displayName || email.split('@')[0],
        picture: profile.picture || existing?.picture || '',
        historyId: existing?.historyId || profile.historyId || '',
        lastSyncedAt: now,
        messagesTotal: profile.messagesTotal || 0,
        threadsTotal: profile.threadsTotal || 0,
        connectedInSession: true,
        needsReconnect: false
      };

      if (existing) {
        const idx = this.accounts.indexOf(existing);
        this.accounts[idx] = account;
      } else {
        this.accounts.push(account);
      }

      this.activeAccountId = account.id;
      this.needsReconnect = false;
      this.restoringSession = false;
      this.lastSyncedAt = now;

      const connectionPayload = {
        provider: 'gmail' as const,
        email,
        displayName: account.displayName,
        picture: account.picture,
        scope: tokenRes.scope,
        accessToken: tokenRes.accessToken,
        expiresAt,
        historyId: account.historyId,
        lastSyncedAt: now,
        messagesTotal: account.messagesTotal,
        threadsTotal: account.threadsTotal,
        needsUserAction: false
      };

      let savedToCloud = false;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          await saveGoogleConnectionToFirestore(connectionPayload);
          savedToCloud = true;
          break;
        } catch (saveErr) {
          if (attempt === 0) {
            await new Promise((r) => setTimeout(r, 800));
          } else {
            console.warn('Unable to persist Google connection to Firestore:', saveErr);
          }
        }
      }
      if (!savedToCloud) {
        this.syncNotice = 'Connected in this tab, but cloud sync to your MashOS account did not finish yet. Check your connection and try again to sync across devices.';
      }

      if (auth?.currentUser?.uid) {
        this.ensureConnectionsSubscription(auth.currentUser.uid);
      }

      this.saveMetaToCloud(true);
      this.scheduleProactiveRefresh();
      this.connecting = false;
      this.emitChange();

      await this.refreshMailbox(false);
      notifications.add('Gmail Connected', `Connected ${email} to Mail.`, 'success', {
        appId: 'mail',
        tag: `mail_connect_${email}`
      });
      return true;
    } catch (err: any) {
      this.connecting = false;
      this.error = err?.message || 'Unable to connect Gmail account.';
      this.emitChange();
      return false;
    }
  }

  public async reconnectActiveAccount(): Promise<boolean> {
    const active = this.getActiveAccount();
    return this.connectGmailAccount(active?.email);
  }

  public async disconnectAccount(accountId: string): Promise<void> {
    const target = this.accounts.find((a) => a.id === accountId);
    if (!target) return;

    this.invalidateAccountCaches(accountId);
    if (target.provider === 'gmail') {
      await revokeGmailToken(target.email);
      await deleteGoogleConnectionFromFirestore('gmail', target.email).catch(() => {});
    }

    this.accounts = this.accounts.filter((a) => a.id !== accountId);
    delete this.signatureByAccount[accountId];

    if (this.activeAccountId === accountId) {
      this.activeAccountId = this.accounts[0]?.id || '';
      this.messages = [];
      this.nextPageToken = null;
      this.labels = [];
      this.selectedThread = null;
      this.selectedMessageId = null;
      this.selectedDraftId = null;
      this.selectedIds.clear();
      this.draftCount = 0;
      const next = this.getActiveAccount();
      this.needsReconnect = Boolean(next && !next.connectedInSession);
      this.error = null;
      this.syncNotice = null;
      if (next?.connectedInSession) {
        this.scheduleProactiveRefresh();
        this.saveMetaToCloud(true);
        this.emitChange();
        await this.refreshMailbox(false);
        return;
      }
    }

    this.saveMetaToCloud(true);
    this.emitChange();
  }

  public async switchAccount(accountId: string): Promise<void> {
    if (accountId === this.activeAccountId) return;
    const target = this.accounts.find((a) => a.id === accountId);
    if (!target) return;

    this.activeAccountId = accountId;
    this.currentFolder = 'inbox';
    this.searchQuery = '';
    this.selectedThread = null;
    this.selectedMessageId = null;
    this.selectedDraftId = null;
    this.selectedIds.clear();
    this.error = null;
    this.syncNotice = null;

    const cachedFolder = this.folderCache.get(this.getFolderCacheKey(accountId, 'inbox', ''));
    const cachedLabels = this.labelsCache.get(accountId);
    this.messages = cachedFolder ? [...cachedFolder.messages] : [];
    this.nextPageToken = cachedFolder ? cachedFolder.nextPageToken : null;
    this.labels = cachedLabels ? [...cachedLabels.labels] : [];
    this.draftCount = cachedLabels ? cachedLabels.draftCount : 0;

    let hasToken = target.provider === 'gmail' ? Boolean(getCachedGmailToken(target.email)) : false;
    if (!hasToken && target.provider === 'gmail') {
      const refreshed = await refreshGmailTokenSilently(target.email, { ignoreCooldown: true });
      hasToken = Boolean(refreshed?.accessToken);
    }
    target.connectedInSession = hasToken;
    target.needsReconnect = !hasToken;
    this.needsReconnect = !hasToken;

    this.saveMetaToCloud(true);
    this.emitChange();

    if (hasToken) {
      this.scheduleProactiveRefresh();
      await this.refreshMailbox(Boolean(cachedFolder));
    }
  }

  public async setFolder(folder: MailFolderId): Promise<void> {
    if (this.currentFolder === folder && this.messages.length > 0 && !this.loadingList) {
      return;
    }
    this.currentFolder = folder;
    this.selectedIds.clear();
    this.selectedThread = null;
    this.selectedMessageId = null;
    this.selectedDraftId = null;
    this.error = null;

    const cacheKey = this.getFolderCacheKey(this.activeAccountId, folder, this.searchQuery);
    const cached = this.folderCache.get(cacheKey);
    if (cached) {
      this.messages = [...cached.messages];
      this.nextPageToken = cached.nextPageToken;
      this.loadingList = false;
      this.emitChange();
      this.scheduleTopThreadPrefetch();
      // Stale-while-revalidate in background if older than 10s
      if (Date.now() - cached.cachedAt > 10_000) {
        await this.loadMessages({ append: false, silent: true });
      }
      return;
    }

    this.messages = [];
    this.nextPageToken = null;
    this.emitChange();
    await this.loadMessages({ append: false });
  }

  public async setSearch(query: string): Promise<void> {
    const clean = query.trim();
    this.searchQuery = clean;
    this.selectedIds.clear();
    const cached = this.folderCache.get(this.getFolderCacheKey(this.activeAccountId, this.currentFolder, clean));
    if (cached) {
      this.messages = [...cached.messages];
      this.nextPageToken = cached.nextPageToken;
      this.loadingList = false;
      this.emitChange();
      if (Date.now() - cached.cachedAt > 10_000) {
        await this.loadMessages({ append: false, silent: true });
      }
      return;
    }
    this.emitChange();
    await this.loadMessages({ append: false });
  }

  private updateDraftCountFromLabels(labels: MailLabel[]) {
    const draftLabel = labels.find((l) => l.id === 'DRAFT');
    if (draftLabel && typeof draftLabel.messagesTotal === 'number') {
      this.draftCount = draftLabel.messagesTotal;
    }
  }

  public async refreshMailbox(silent = false): Promise<void> {
    let initialCtx: { account: MailAccount; accessToken: string };
    try {
      initialCtx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }

    if (this.syncing) return;
    this.syncing = true;
    const hasExistingMessages = this.messages.length > 0;
    if (!silent) {
      this.error = null;
      this.syncNotice = null;
    }
    this.emitChange();

    let activeAccount = initialCtx.account;
    try {
      const forceRefresh = !silent;
      const folderPromise = this.loadMessages({
        append: false,
        silent: silent || hasExistingMessages,
        forceRefresh
      });

      const { ctx, result } = await this.runWithActiveToken(async (c) => {
        activeAccount = c.account;
        const [labelsResult, syncResult] = await Promise.all([
          gmailProvider.listLabels(c.accessToken, forceRefresh),
          gmailProvider.syncHistory(c.accessToken, c.account.historyId)
        ]);
        return { labelsResult, syncResult };
      });
      await folderPromise;

      const { labelsResult, syncResult } = result;
      this.labels = labelsResult;
      this.updateDraftCountFromLabels(labelsResult);
      this.labelsCache.set(ctx.account.id, {
        labels: labelsResult,
        draftCount: this.draftCount,
        cachedAt: Date.now()
      });

      const prevHistoryId = ctx.account.historyId || '';
      if (syncResult.historyId) {
        ctx.account.historyId = syncResult.historyId;
      }
      ctx.account.lastSyncedAt = Date.now();
      this.lastSyncedAt = ctx.account.lastSyncedAt;

      if (syncResult.mode === 'recovery' || syncResult.resetRequired) {
        this.syncNotice = 'Mailbox history expired and was resynchronized automatically.';
        this.recordSeenIds(syncResult.newMessages.map((m) => m.id));
      } else if (syncResult.mode === 'incremental' && syncResult.newMessages.length > 0) {
        this.notifyNewMessages(syncResult.newMessages);
      } else if (syncResult.mode === 'initial') {
        this.recordSeenIds(syncResult.newMessages.map((m) => m.id));
      }

      if (syncResult.changed && this.currentFolder === 'inbox') {
        // Re-fetch inbox if history reported delta while parallel list used stale state
        void this.loadMessages({ append: false, silent: true, forceRefresh: true });
      }

      if (syncResult.historyId && syncResult.historyId !== prevHistoryId) {
        void updateGoogleConnectionMetaInFirestore('gmail', ctx.account.email, {
          historyId: ctx.account.historyId,
          lastSyncedAt: ctx.account.lastSyncedAt
        }).catch(() => {});
      }

      this.saveMetaToCloud();
    } catch (err) {
      this.handleApiError(err, activeAccount, silent);
    } finally {
      this.syncing = false;
      this.emitChange();
    }
  }

  private notifyNewMessages(newMessages: MailMessageSummary[]) {
    const fresh = newMessages.filter(
      (m) => m.isUnread && m.labelIds.includes('INBOX') && !this.seenSet.has(m.id)
    );
    this.recordSeenIds(newMessages.map((m) => m.id));
    if (fresh.length === 0) return;

    if (fresh.length === 1) {
      const m = fresh[0];
      notifications.add(
        `New email from ${m.fromName || m.fromEmail || 'Unknown sender'}`,
        m.subject || '(no subject)',
        'info',
        { appId: 'mail', tag: `mail_${m.id}`, channel: 'notification' }
      );
    } else {
      notifications.add(
        `${fresh.length} new emails`,
        `Latest from ${fresh[0].fromName || fresh[0].fromEmail || 'Unknown'}: ${fresh[0].subject || '(no subject)'}`,
        'info',
        { appId: 'mail', tag: `mail_batch_${fresh[0].id}`, channel: 'notification' }
      );
    }
  }

  public async runBackgroundPoll(): Promise<void> {
    if (!this.pollingEnabled || this.syncing || this.connecting || this.hydrating) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const account = this.getActiveAccount();
    if (!account || account.provider !== 'gmail') return;

    let accessToken = getCachedGmailToken(account.email);
    if (!accessToken || isGmailTokenExpiringSoon(account.email, 300_000)) {
      const refreshed = await refreshGmailTokenSilently(account.email);
      if (refreshed?.accessToken) {
        accessToken = refreshed.accessToken;
      }
    }

    if (!accessToken) {
      if (account.connectedInSession) {
        account.connectedInSession = false;
        account.needsReconnect = true;
        this.needsReconnect = true;
        this.emitChange();
      }
      return;
    }

    try {
      const prevHistoryId = account.historyId || '';
      let syncResult;
      try {
        syncResult = await gmailProvider.syncHistory(accessToken, account.historyId);
      } catch (err) {
        if (err instanceof MailApiError && err.status === 401) {
          clearGmailToken(account.email);
          const refreshed = await refreshGmailTokenSilently(account.email, { ignoreCooldown: true });
          if (refreshed?.accessToken) {
            accessToken = refreshed.accessToken;
            syncResult = await gmailProvider.syncHistory(accessToken, account.historyId);
          } else {
            throw err;
          }
        } else {
          throw err;
        }
      }

      const historyChanged = Boolean(syncResult.historyId && syncResult.historyId !== prevHistoryId);
      if (syncResult.historyId) account.historyId = syncResult.historyId;
      account.lastSyncedAt = Date.now();
      this.lastSyncedAt = account.lastSyncedAt;

      let stateChanged = false;
      if (syncResult.mode === 'recovery' || syncResult.resetRequired) {
        this.syncNotice = 'Mailbox history expired and was resynchronized automatically.';
        this.recordSeenIds(syncResult.newMessages.map((m) => m.id));
        this.invalidateAccountCaches(account.id);
        const [labels] = await Promise.all([
          gmailProvider.listLabels(accessToken, true).catch(() => this.labels),
          this.loadMessages({ append: false, silent: true, forceRefresh: true })
        ]);
        this.labels = labels;
        this.updateDraftCountFromLabels(labels);
        stateChanged = true;
      } else if (syncResult.changed) {
        if (syncResult.newMessages.length > 0) {
          this.notifyNewMessages(syncResult.newMessages);
        }
        this.invalidateAccountCaches(account.id);
        const [labels] = await Promise.all([
          gmailProvider.listLabels(accessToken, true).catch(() => this.labels),
          this.loadMessages({ append: false, silent: true, forceRefresh: true })
        ]);
        this.labels = labels;
        this.updateDraftCountFromLabels(labels);
        stateChanged = true;
      }
      if (stateChanged || historyChanged) {
        this.saveMetaToCloud();
        if (historyChanged) {
          void updateGoogleConnectionMetaInFirestore('gmail', account.email, {
            historyId: account.historyId,
            lastSyncedAt: account.lastSyncedAt
          }).catch(() => {});
        }
      }
      if (stateChanged) {
        this.emitChange();
      }
    } catch (err) {
      this.handleApiError(err, account, true);
    }
  }

  public async loadMessages(opts?: { append?: boolean; silent?: boolean; forceRefresh?: boolean }): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }

    const append = Boolean(opts?.append);
    const forceRefresh = Boolean(opts?.forceRefresh);
    const folder = this.currentFolder;
    const searchQ = this.searchQuery;
    const reqSeq = ++this.listRequestSeq;

    if (append) {
      if (!this.nextPageToken || this.loadingMore) return;
      this.loadingMore = true;
      this.emitChange();
    } else if (!opts?.silent && this.messages.length === 0) {
      this.loadingList = true;
      this.emitChange();
    }

    try {
      if (folder === 'drafts' && !searchQ) {
        const key = this.getFolderCacheKey(ctx.account.id, 'drafts', '');
        let inflight = !forceRefresh ? this.inflightFolderRequests.get(key) : undefined;
        if (!inflight) {
          inflight = this.runWithActiveToken((c) => gmailProvider.listDrafts(c.accessToken, forceRefresh))
            .then((r) => r.result)
            .finally(() => {
              this.inflightFolderRequests.delete(key);
            });
          this.inflightFolderRequests.set(key, inflight);
        }
        const drafts = (await inflight) as MailMessageSummary[];
        if (reqSeq !== this.listRequestSeq) return;
        this.messages = drafts;
        this.nextPageToken = null;
        this.draftCount = drafts.length;
        this.storeFolderCache(ctx.account.id, 'drafts', '', drafts, null);
      } else {
        const inflightKey = !append
          ? this.getFolderCacheKey(ctx.account.id, folder, searchQ)
          : '';
        let res: MailListResult;
        if (!append && !forceRefresh && inflightKey && this.inflightFolderRequests.has(inflightKey)) {
          res = (await this.inflightFolderRequests.get(inflightKey)!) as MailListResult;
        } else {
          const p = this.runWithActiveToken((c) =>
            gmailProvider.listMessages(c.accessToken, {
              folder,
              q: searchQ || undefined,
              pageToken: append ? this.nextPageToken : null,
              maxResults: 25,
              refresh: forceRefresh
            })
          ).then((r) => r.result);
          if (inflightKey) {
            this.inflightFolderRequests.set(
              inflightKey,
              p.finally(() => this.inflightFolderRequests.delete(inflightKey))
            );
          }
          res = await p;
        }
        if (reqSeq !== this.listRequestSeq) return;

        if (append) {
          const seen = new Set(this.messages.map((m) => m.id));
          this.messages = [...this.messages, ...res.messages.filter((m) => !seen.has(m.id))];
        } else {
          this.messages = res.messages;
        }
        this.nextPageToken = res.nextPageToken;
        this.storeFolderCache(ctx.account.id, folder, searchQ, this.messages, this.nextPageToken);
        if (folder === 'inbox' && !searchQ && !append) {
          this.recordSeenIds(res.messages.map((m) => m.id));
        }
      }
      this.error = null;
      this.scheduleTopThreadPrefetch();
    } catch (err) {
      if (reqSeq === this.listRequestSeq) {
        this.handleApiError(err, ctx.account, opts?.silent);
      }
    } finally {
      if (reqSeq === this.listRequestSeq) {
        this.loadingList = false;
        this.loadingMore = false;
        this.emitChange();
      }
    }
  }

  private scheduleTopThreadPrefetch() {
    if (this.prefetchTimer) clearTimeout(this.prefetchTimer);
    this.prefetchTimer = setTimeout(() => {
      this.prefetchTimer = null;
      const top = this.messages.filter((m) => !m.isDraft && m.threadId).slice(0, 3);
      for (const m of top) {
        void this.prefetchThread(m);
      }
    }, 120);
  }

  public async prefetchThread(summary: MailMessageSummary): Promise<void> {
    if (!summary?.threadId || summary.isDraft) return;
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(false);
    } catch {
      return;
    }
    const cacheKey = this.getThreadCacheKey(ctx.account.id, summary.threadId);
    const cached = this.threadCache.get(cacheKey);
    if (cached && Date.now() - cached.cachedAt < 45_000) return;
    if (this.inflightThreadRequests.has(cacheKey)) return;

    const p = gmailProvider
      .getThread(ctx.accessToken, summary.threadId)
      .then((thread) => {
        this.storeThreadCache(ctx.account.id, thread);
        return thread;
      })
      .catch(() => null)
      .finally(() => {
        this.inflightThreadRequests.delete(cacheKey);
      });
    this.inflightThreadRequests.set(cacheKey, p);
    await p;
  }

  public async loadMore(): Promise<void> {
    await this.loadMessages({ append: true });
  }

  private markThreadReadLocally(accountId: string, threadId: string, hadInboxUnread: boolean) {
    if (this.selectedThread?.id === threadId) {
      this.selectedThread.messages.forEach((m) => {
        m.isUnread = false;
        m.labelIds = m.labelIds.filter((l) => l !== 'UNREAD');
      });
    }
    this.updateThreadCacheMessage(accountId, (m) => {
      if (m.threadId === threadId) {
        m.isUnread = false;
        m.labelIds = m.labelIds.filter((l) => l !== 'UNREAD');
      }
    });
    this.messages.forEach((m) => {
      if (m.threadId === threadId) {
        m.isUnread = false;
        m.labelIds = m.labelIds.filter((l) => l !== 'UNREAD');
      }
    });
    for (const [key, entry] of this.folderCache.entries()) {
      if (!key.startsWith(`${accountId}::`)) continue;
      entry.messages.forEach((m) => {
        if (m.threadId === threadId) {
          m.isUnread = false;
          m.labelIds = m.labelIds.filter((l) => l !== 'UNREAD');
        }
      });
    }
    const inboxLabel = this.labels.find((l) => l.id === 'INBOX');
    if (inboxLabel && inboxLabel.messagesUnread > 0 && hadInboxUnread) {
      inboxLabel.messagesUnread = Math.max(0, inboxLabel.messagesUnread - 1);
    }
  }

  public async openThread(summary: MailMessageSummary): Promise<MailMessageDetail | null> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return null;
    }

    const reqSeq = ++this.threadRequestSeq;
    this.selectedMessageId = summary.id;
    this.selectedDraftId = summary.draftId || null;
    this.error = null;

    if (summary.isDraft && summary.draftId) {
      this.loadingThread = true;
      this.emitChange();
      try {
        const { result: draft } = await this.runWithActiveToken((c) => gmailProvider.getDraft(c.accessToken, summary.draftId!));
        if (reqSeq !== this.threadRequestSeq) return null;
        this.selectedThread = {
          id: draft.threadId || draft.id,
          historyId: draft.historyId,
          messages: [draft]
        };
        this.loadingThread = false;
        this.emitChange();
        return draft;
      } catch (err) {
        if (reqSeq === this.threadRequestSeq) {
          this.loadingThread = false;
          this.handleApiError(err, ctx.account, false);
        }
        return null;
      }
    }

    const cacheKey = this.getThreadCacheKey(ctx.account.id, summary.threadId);
    const cached = this.threadCache.get(cacheKey);

    if (cached) {
      const thread = cached.thread;
      this.selectedThread = thread;
      this.loadingThread = false;
      const unreadIds = thread.messages.filter((m) => m.isUnread).map((m) => m.id);
      if (unreadIds.length > 0 || summary.isUnread) {
        const targetIds = unreadIds.length > 0 ? unreadIds : [summary.id];
        this.markThreadReadLocally(ctx.account.id, summary.threadId, summary.labelIds.includes('INBOX') && summary.isUnread);
        void gmailProvider.batchModify(ctx.accessToken, targetIds, [], ['UNREAD']).catch(() => {});
      }
      this.emitChange();
      // Background refresh if cached thread is older than 30s
      if (Date.now() - cached.cachedAt > 30_000) {
        void gmailProvider.getThread(ctx.accessToken, summary.threadId).then((fresh) => {
          this.storeThreadCache(ctx.account.id, fresh);
          if (reqSeq === this.threadRequestSeq && this.selectedThread?.id === fresh.id) {
            if (fresh.messages.length !== thread.messages.length) {
              this.selectedThread = fresh;
              this.emitChange();
            }
          }
        }).catch(() => {});
      }
      return thread.messages[thread.messages.length - 1] || null;
    }

    this.loadingThread = true;
    this.emitChange();

    try {
      let thread: MailThread | null = null;
      const inflight = this.inflightThreadRequests.get(cacheKey);
      if (inflight) {
        thread = await inflight;
      }
      if (!thread) {
        const p = gmailProvider.getThread(ctx.accessToken, summary.threadId).finally(() => {
          this.inflightThreadRequests.delete(cacheKey);
        });
        this.inflightThreadRequests.set(cacheKey, p);
        thread = await p;
      }
      if (reqSeq !== this.threadRequestSeq || !thread) return null;

      this.storeThreadCache(ctx.account.id, thread);
      this.selectedThread = thread;
      this.loadingThread = false;

      // Optimistically mark unread messages in this thread as read synchronously, then persist in background
      const unreadIds = thread.messages.filter((m) => m.isUnread).map((m) => m.id);
      if (unreadIds.length > 0) {
        this.markThreadReadLocally(
          ctx.account.id,
          summary.threadId,
          summary.labelIds.includes('INBOX') && summary.isUnread
        );
        void gmailProvider.batchModify(ctx.accessToken, unreadIds, [], ['UNREAD']).catch(() => {});
      }

      this.emitChange();
      return thread.messages[thread.messages.length - 1] || null;
    } catch (err) {
      if (reqSeq === this.threadRequestSeq) {
        this.loadingThread = false;
        this.handleApiError(err, ctx.account, false);
      }
      return null;
    }
  }

  public clearSelection() {
    this.selectedIds.clear();
    this.emitChange();
  }

  public toggleSelectId(id: string) {
    if (this.selectedIds.has(id)) this.selectedIds.delete(id);
    else this.selectedIds.add(id);
    this.emitChange();
  }

  public toggleSelectAll() {
    if (this.selectedIds.size > 0 && this.selectedIds.size === this.messages.length) {
      this.selectedIds.clear();
    } else {
      this.selectedIds = new Set(this.messages.map((m) => m.id));
    }
    this.emitChange();
  }

  public closeReader() {
    this.selectedThread = null;
    this.selectedMessageId = null;
    this.selectedDraftId = null;
    this.emitChange();
  }

  private async refreshLabelsQuietly() {
    try {
      const { ctx, result: labels } = await this.runWithActiveToken((c) => gmailProvider.listLabels(c.accessToken, true));
      this.labels = labels;
      this.updateDraftCountFromLabels(labels);
      this.labelsCache.set(ctx.account.id, {
        labels,
        draftCount: this.draftCount,
        cachedAt: Date.now()
      });
      this.emitChange();
    } catch { /* ignore */ }
  }

  public async toggleStar(messageId: string, currentlyStarred: boolean): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }

    const add = currentlyStarred ? [] : ['STARRED'];
    const remove = currentlyStarred ? ['STARRED'] : [];

    const applyStarLocal = (starred: boolean) => {
      const mutate = (m: MailMessageSummary) => {
        if (m.id === messageId) {
          m.isStarred = starred;
          m.labelIds = starred
            ? Array.from(new Set([...m.labelIds, 'STARRED']))
            : m.labelIds.filter((l) => l !== 'STARRED');
        }
      };
      this.messages.forEach(mutate);
      if (this.selectedThread) {
        this.selectedThread.messages.forEach(mutate);
      }
      this.updateThreadCacheMessage(ctx.account.id, mutate);
      for (const [key, entry] of this.folderCache.entries()) {
        if (key.startsWith(`${ctx.account.id}::`)) {
          entry.messages.forEach(mutate);
        }
      }
    };

    const prevMessages = this.currentFolder === 'starred' && currentlyStarred ? [...this.messages] : null;
    applyStarLocal(!currentlyStarred);
    if (prevMessages) {
      this.messages = this.messages.filter((m) => m.id !== messageId);
    }
    this.invalidateAccountCaches(ctx.account.id, { keepThreads: true, onlyFolders: ['starred'] });
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => gmailProvider.modifyMessage(c.accessToken, messageId, add, remove));
    } catch (err) {
      if (prevMessages) this.messages = prevMessages;
      applyStarLocal(currentlyStarred);
      this.handleApiError(err, ctx.account, false);
      this.emitChange();
    }
  }

  public async toggleRead(messageId: string, currentlyUnread: boolean): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    const add = currentlyUnread ? [] : ['UNREAD'];
    const remove = currentlyUnread ? ['UNREAD'] : [];
    const applyReadLocal = (unread: boolean) => {
      const mutate = (m: MailMessageSummary) => {
        if (m.id === messageId) {
          m.isUnread = unread;
          m.labelIds = unread
            ? Array.from(new Set([...m.labelIds, 'UNREAD']))
            : m.labelIds.filter((l) => l !== 'UNREAD');
        }
      };
      this.messages.forEach(mutate);
      if (this.selectedThread) {
        this.selectedThread.messages.forEach(mutate);
      }
      this.updateThreadCacheMessage(ctx.account.id, mutate);
      for (const [key, entry] of this.folderCache.entries()) {
        if (key.startsWith(`${ctx.account.id}::`)) {
          entry.messages.forEach(mutate);
        }
      }
    };

    const inboxLabel = this.labels.find((l) => l.id === 'INBOX');
    const isInboxMsg = this.messages.find((m) => m.id === messageId)?.labelIds.includes('INBOX');
    if (inboxLabel && isInboxMsg) {
      inboxLabel.messagesUnread = Math.max(0, inboxLabel.messagesUnread + (currentlyUnread ? -1 : 1));
    }

    applyReadLocal(!currentlyUnread);
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => gmailProvider.modifyMessage(c.accessToken, messageId, add, remove));
    } catch (err) {
      if (inboxLabel && isInboxMsg) {
        inboxLabel.messagesUnread = Math.max(0, inboxLabel.messagesUnread + (currentlyUnread ? 1 : -1));
      }
      applyReadLocal(currentlyUnread);
      this.handleApiError(err, ctx.account, false);
      this.emitChange();
    }
  }

  public async archiveMessage(messageId: string): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    const prevMessages = [...this.messages];
    this.messages = this.messages.filter((m) => m.id !== messageId);
    if (this.selectedMessageId === messageId) {
      this.selectedThread = null;
      this.selectedMessageId = null;
      this.selectedDraftId = null;
    }
    this.syncNotice = 'Message archived.';
    this.invalidateAccountCaches(ctx.account.id, { keepThreads: true, onlyFolders: ['inbox', 'archive', 'all'] });
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => gmailProvider.modifyMessage(c.accessToken, messageId, [], ['INBOX']));
      void this.refreshLabelsQuietly();
    } catch (err) {
      this.messages = prevMessages;
      this.handleApiError(err, ctx.account, false);
    }
  }

  public async moveToInbox(messageId: string): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    const prevMessages = [...this.messages];
    this.messages = this.messages.filter((m) => m.id !== messageId);
    if (this.selectedMessageId === messageId) {
      this.selectedThread = null;
      this.selectedMessageId = null;
      this.selectedDraftId = null;
    }
    this.syncNotice = 'Moved back to Inbox.';
    this.invalidateAccountCaches(ctx.account.id, { keepThreads: true, onlyFolders: ['inbox', 'spam', 'all'] });
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => gmailProvider.modifyMessage(c.accessToken, messageId, ['INBOX'], ['SPAM']));
      void this.refreshLabelsQuietly();
    } catch (err) {
      this.messages = prevMessages;
      this.handleApiError(err, ctx.account, false);
    }
  }

  public async reportSpam(messageId: string): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    const prevMessages = [...this.messages];
    this.messages = this.messages.filter((m) => m.id !== messageId);
    if (this.selectedMessageId === messageId) {
      this.selectedThread = null;
      this.selectedMessageId = null;
      this.selectedDraftId = null;
    }
    this.syncNotice = 'Reported as spam.';
    this.invalidateAccountCaches(ctx.account.id, { keepThreads: true, onlyFolders: ['inbox', 'spam', 'all'] });
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => gmailProvider.modifyMessage(c.accessToken, messageId, ['SPAM'], ['INBOX']));
      void this.refreshLabelsQuietly();
    } catch (err) {
      this.messages = prevMessages;
      this.handleApiError(err, ctx.account, false);
    }
  }

  public async trashMessage(messageId: string): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    const prevMessages = [...this.messages];
    this.messages = this.messages.filter((m) => m.id !== messageId);
    this.selectedIds.delete(messageId);
    if (this.selectedMessageId === messageId) {
      this.selectedThread = null;
      this.selectedMessageId = null;
      this.selectedDraftId = null;
    }
    this.syncNotice = 'Moved to Trash.';
    this.invalidateAccountCaches(ctx.account.id, { keepThreads: true });
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => gmailProvider.trashMessage(c.accessToken, messageId));
      void this.refreshLabelsQuietly();
    } catch (err) {
      this.messages = prevMessages;
      this.handleApiError(err, ctx.account, false);
    }
  }

  public async untrashMessage(messageId: string): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    const prevMessages = [...this.messages];
    this.messages = this.messages.filter((m) => m.id !== messageId);
    if (this.selectedMessageId === messageId) {
      this.selectedThread = null;
      this.selectedMessageId = null;
      this.selectedDraftId = null;
    }
    this.syncNotice = 'Restored from Trash.';
    this.invalidateAccountCaches(ctx.account.id, { keepThreads: true });
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => gmailProvider.untrashMessage(c.accessToken, messageId));
      void this.refreshLabelsQuietly();
    } catch (err) {
      this.messages = prevMessages;
      this.handleApiError(err, ctx.account, false);
    }
  }

  public async batchAction(action: 'read' | 'unread' | 'star' | 'archive' | 'spam' | 'trash'): Promise<void> {
    const ids = Array.from(this.selectedIds);
    if (ids.length === 0) return;

    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }

    const prevMessages = [...this.messages];
    const selectedSnapshot = new Set(ids);

    // Apply optimistic state immediately
    if (action === 'trash') {
      this.messages = this.messages.filter((m) => !selectedSnapshot.has(m.id));
      this.syncNotice = `Moved ${ids.length} message${ids.length === 1 ? '' : 's'} to Trash.`;
    } else if (action === 'read') {
      this.messages.forEach((m) => {
        if (selectedSnapshot.has(m.id)) {
          m.isUnread = false;
          m.labelIds = m.labelIds.filter((l) => l !== 'UNREAD');
        }
      });
    } else if (action === 'unread') {
      this.messages.forEach((m) => {
        if (selectedSnapshot.has(m.id)) {
          m.isUnread = true;
          m.labelIds = Array.from(new Set([...m.labelIds, 'UNREAD']));
        }
      });
    } else if (action === 'star') {
      this.messages.forEach((m) => {
        if (selectedSnapshot.has(m.id)) m.isStarred = true;
      });
    } else if (action === 'archive') {
      this.messages = this.messages.filter((m) => !selectedSnapshot.has(m.id));
      this.syncNotice = `Archived ${ids.length} message${ids.length === 1 ? '' : 's'}.`;
    } else if (action === 'spam') {
      this.messages = this.messages.filter((m) => !selectedSnapshot.has(m.id));
      this.syncNotice = `Reported ${ids.length} message${ids.length === 1 ? '' : 's'} as spam.`;
    }

    if (this.selectedMessageId && selectedSnapshot.has(this.selectedMessageId) && ['archive', 'spam', 'trash'].includes(action)) {
      this.selectedThread = null;
      this.selectedMessageId = null;
      this.selectedDraftId = null;
    }
    this.selectedIds.clear();
    this.invalidateAccountCaches(ctx.account.id, { keepThreads: true });
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => {
        if (action === 'trash') {
          return gmailProvider.batchModify(c.accessToken, ids, ['TRASH'], ['INBOX']);
        } else if (action === 'read') {
          return gmailProvider.batchModify(c.accessToken, ids, [], ['UNREAD']);
        } else if (action === 'unread') {
          return gmailProvider.batchModify(c.accessToken, ids, ['UNREAD'], []);
        } else if (action === 'star') {
          return gmailProvider.batchModify(c.accessToken, ids, ['STARRED'], []);
        } else if (action === 'archive') {
          return gmailProvider.batchModify(c.accessToken, ids, [], ['INBOX']);
        }
        return gmailProvider.batchModify(c.accessToken, ids, ['SPAM'], ['INBOX']);
      });
      void this.refreshLabelsQuietly();
    } catch (err) {
      this.messages = prevMessages;
      this.handleApiError(err, ctx.account, false);
    }
  }

  public async applyLabel(messageId: string, labelId: string, add: boolean): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    const mutate = (m: MailMessageSummary) => {
      if (m.id === messageId) {
        m.labelIds = add
          ? Array.from(new Set([...m.labelIds, labelId]))
          : m.labelIds.filter((l) => l !== labelId);
      }
    };
    this.messages.forEach(mutate);
    if (this.selectedThread) {
      this.selectedThread.messages.forEach(mutate);
    }
    this.updateThreadCacheMessage(ctx.account.id, mutate);
    this.emitChange();

    try {
      await this.runWithActiveToken((c) => gmailProvider.modifyMessage(c.accessToken, messageId, add ? [labelId] : [], add ? [] : [labelId]));
      this.invalidateAccountCaches(ctx.account.id, { keepThreads: true });
      void this.refreshLabelsQuietly();
    } catch (err) {
      this.handleApiError(err, ctx.account, false);
    }
  }

  public async createLabel(name: string): Promise<MailLabel | null> {
    const clean = name.trim();
    if (!clean) return null;
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return null;
    }
    try {
      const { result: label } = await this.runWithActiveToken((c) => gmailProvider.createLabel(c.accessToken, clean));
      this.labels = [...this.labels, label].sort((a, b) => a.name.localeCompare(b.name));
      this.emitChange();
      return label;
    } catch (err) {
      this.handleApiError(err, ctx.account, false);
      return null;
    }
  }

  public async deleteLabel(labelId: string): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    try {
      await this.runWithActiveToken((c) => gmailProvider.deleteLabel(c.accessToken, labelId));
      this.labels = this.labels.filter((l) => l.id !== labelId);
      this.invalidateAccountCaches(ctx.account.id);
      if (this.currentFolder === `label:${labelId}`) {
        await this.setFolder('inbox');
      } else {
        this.emitChange();
      }
    } catch (err) {
      this.handleApiError(err, ctx.account, false);
    }
  }

  public async sendMessage(payload: MailComposePayload): Promise<{ id: string; threadId: string; from: string }> {
    const initialCtx = await this.getFreshActiveTokenOrThrow(true);
    try {
      const { ctx, result: res } = await this.runWithActiveToken((c) =>
        gmailProvider.sendMessage(c.accessToken, {
          ...payload,
          senderName: payload.senderName || c.account.displayName
        })
      );
      if (payload.draftId) {
        void gmailProvider.deleteDraft(ctx.accessToken, payload.draftId).catch(() => {});
      }
      this.invalidateAccountCaches(ctx.account.id, {
        keepThreads: true,
        onlyFolders: ['sent', 'drafts', 'all']
      });
      if (payload.threadId) {
        this.threadCache.delete(this.getThreadCacheKey(ctx.account.id, payload.threadId));
      }
      this.syncNotice = `Email sent from ${res.from || ctx.account.email}.`;
      this.emitChange();
      void this.refreshLabelsQuietly();
      if (this.currentFolder === 'sent' || this.currentFolder === 'drafts') {
        void this.loadMessages({ append: false, silent: true, forceRefresh: true });
      }
      return res;
    } catch (err) {
      this.handleApiError(err, initialCtx.account, false);
      throw err;
    }
  }

  public async saveDraft(payload: MailComposePayload): Promise<{ draftId: string; messageId: string; threadId: string }> {
    const initialCtx = await this.getFreshActiveTokenOrThrow(true);
    try {
      const { ctx, result: res } = await this.runWithActiveToken((c) =>
        gmailProvider.saveDraft(c.accessToken, {
          ...payload,
          senderName: payload.senderName || c.account.displayName
        })
      );
      this.invalidateAccountCaches(ctx.account.id, {
        keepThreads: true,
        onlyFolders: ['drafts']
      });
      this.syncNotice = 'Draft saved.';
      this.emitChange();
      void this.refreshLabelsQuietly();
      if (this.currentFolder === 'drafts') {
        void this.loadMessages({ append: false, silent: true, forceRefresh: true });
      }
      return res;
    } catch (err) {
      this.handleApiError(err, initialCtx.account, false);
      throw err;
    }
  }

  public async deleteDraft(draftId: string): Promise<void> {
    const initialCtx = await this.getFreshActiveTokenOrThrow(true);
    try {
      await this.runWithActiveToken((c) => gmailProvider.deleteDraft(c.accessToken, draftId));
      this.messages = this.messages.filter((m) => m.draftId !== draftId);
      if (this.selectedDraftId === draftId) this.closeReader();
      this.invalidateAccountCaches(initialCtx.account.id, {
        keepThreads: true,
        onlyFolders: ['drafts']
      });
      this.syncNotice = 'Draft deleted.';
      this.emitChange();
      void this.refreshLabelsQuietly();
    } catch (err) {
      this.handleApiError(err, initialCtx.account, false);
    }
  }

  public async getDraft(draftId: string): Promise<MailMessageDetail> {
    const { result } = await this.runWithActiveToken((c) => gmailProvider.getDraft(c.accessToken, draftId));
    return result;
  }

  public async downloadAttachment(messageId: string, attachment: MailAttachmentMeta): Promise<void> {
    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return;
    }
    try {
      const { result: blob } = await this.runWithActiveToken((c) =>
        gmailProvider.downloadAttachment(
          c.accessToken,
          messageId,
          attachment.attachmentId,
          attachment.filename,
          attachment.mimeType
        )
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = attachment.filename || 'attachment';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5_000);
    } catch (err) {
      this.handleApiError(err, ctx.account, false);
    }
  }

  private async blobToMashContent(blob: Blob, mimeType: string, safeName: string): Promise<string> {
    if (isTextLikeFile(mimeType, safeName)) {
      return blob.text();
    }
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error(`Failed to read "${safeName}".`));
      reader.readAsDataURL(blob);
    });
  }

  public async saveAttachmentToDownloads(
    messageId: string,
    attachment: MailAttachmentMeta,
    opts?: { silent?: boolean }
  ): Promise<string | null> {
    if (!attachment.attachmentId) {
      if (!opts?.silent) {
        notifications.add('Download Unavailable', `"${attachment.filename || 'Attachment'}" cannot be downloaded directly.`, 'warning', { appId: 'mail' });
      }
      return null;
    }

    let ctx: { account: MailAccount; accessToken: string };
    try {
      ctx = await this.getFreshActiveTokenOrThrow(true);
    } catch {
      return null;
    }

    const safeName = sanitizeTransferName(attachment.filename || 'attachment');
    const mimeType = attachment.mimeType || 'application/octet-stream';
    const taskId = `mail-dl-${attachment.attachmentId.slice(0, 12)}`;

    if (!opts?.silent && typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
        detail: {
          id: taskId,
          label: `Saving ${safeName}…`,
          detail: 'To Home/Downloads',
          active: true
        }
      }));
    }

    try {
      const { result: blob } = await this.runWithActiveToken((c) =>
        gmailProvider.downloadAttachment(
          c.accessToken,
          messageId,
          attachment.attachmentId,
          safeName,
          mimeType
        )
      );

      const content = await this.blobToMashContent(blob, mimeType, safeName);
      const savedName = filesystem.createFile(`Home/Downloads/${safeName}`, content, mimeType);
      if (!savedName) {
        return null;
      }

      if (!opts?.silent) {
        notifications.add(
          'Saved to Downloads',
          `"${savedName}" saved to Home/Downloads.`,
          'success',
          { appId: 'mail' }
        );
      }

      void filesystem.syncToCloud?.(false);
      (window as any).MashFilesUI?.refresh?.();
      return savedName;
    } catch (err) {
      this.handleApiError(err, ctx.account, false);
      if (!opts?.silent) {
        notifications.add('Save Failed', `Could not save "${safeName}" to MashOS Downloads.`, 'error', { appId: 'mail' });
      }
      return null;
    } finally {
      if (!opts?.silent && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
          detail: { id: taskId, active: false }
        }));
      }
    }
  }

  public async saveAllAttachmentsToDownloads(messageId: string, attachments: MailAttachmentMeta[]): Promise<number> {
    const valid = attachments.filter((a) => Boolean(a.attachmentId));
    if (valid.length === 0) return 0;

    const taskId = `mail-dl-all-${messageId.slice(0, 10)}`;
    let savedCount = 0;

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
        detail: {
          id: taskId,
          label: `Saving attachments (0/${valid.length})…`,
          detail: 'To Home/Downloads',
          progress: 0,
          active: true
        }
      }));
    }

    try {
      for (let i = 0; i < valid.length; i++) {
        const att = valid[i];
        const saved = await this.saveAttachmentToDownloads(messageId, att, { silent: true });
        if (saved) savedCount++;
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
            detail: {
              id: taskId,
              label: `Saving attachments (${i + 1}/${valid.length})…`,
              detail: att.filename || 'To Home/Downloads',
              progress: Math.round(((i + 1) / valid.length) * 100),
              active: true
            }
          }));
        }
      }

      if (savedCount > 0) {
        notifications.add(
          'Saved to Downloads',
          `Saved ${savedCount} of ${valid.length} attachment${valid.length === 1 ? '' : 's'} to Home/Downloads.`,
          'success',
          { appId: 'mail' }
        );
      } else {
        notifications.add('Save Failed', 'Could not save attachments to MashOS Downloads.', 'error', { appId: 'mail' });
      }
      return savedCount;
    } finally {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
          detail: { id: taskId, active: false }
        }));
      }
    }
  }
}

export const mailService = new MashMailService();
if (typeof window !== 'undefined') {
  (window as any).MashMailService = mailService;
}
