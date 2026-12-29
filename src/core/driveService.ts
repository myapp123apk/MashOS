// MashOS Files — Real Google Drive v3 API Service
// Google session persistence is managed via Firestore + mailAuth.ts.
// Zero mocked or seeded files/folders; only real Drive API responses are displayed.

import { filesystem } from './filesystem.ts';
import { getFileAssociation } from './fileAssociations.ts';
import {
  clearGmailToken,
  getAnyCachedDriveSession,
  getCachedDriveToken,
  isGmailOAuthConfigured,
  isGmailTokenExpiringSoon
} from './mail/mailAuth.ts';
import { MASHOS_MAIL_CHANGED_EVENT, mailService } from './mail/mailService.ts';
import { notifications } from './notifications.ts';
import { isVmSandboxMode } from './vmSandbox.ts';

export const DRIVE_CHANGED_EVENT = 'mashos_drive_changed';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
const DRIVE_SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
const DRIVE_FILE_FIELDS =
  'nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,iconLink,parents,shared,starred,fileExtension,shortcutDetails)';
const FOLDER_CACHE_TTL_MS = 60_000;
const MAX_CACHED_FOLDERS = 50;
const MAX_OPEN_BLOB_URLS = 20;

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  isFolder: boolean;
  size: number;
  modifiedTime: string;
  modifiedMs: number;
  webViewLink?: string;
  iconLink?: string;
  parents?: string[];
  shared?: boolean;
  starred?: boolean;
  fileExtension?: string;
  shortcutDetails?: {
    targetId?: string;
    targetMimeType?: string;
  };
}

export interface DriveBreadcrumb {
  id: string;
  name: string;
}

export interface DriveTransferState {
  active: boolean;
  label: string;
  completed: number;
  total: number;
}

export interface DriveTransferResult {
  ok: boolean;
  filesTransferred: number;
  foldersCreated: number;
  skipped: string[];
  failed: string[];
}

export function sanitizeTransferName(name: string): string {
  const cleaned = String(name || '').replace(/[\\/]/g, '_').trim();
  return cleaned || 'Untitled';
}

export function isTextLikeFile(mimeType: string, filename: string): boolean {
  const mime = String(mimeType || '').toLowerCase();
  return (
    mime.startsWith('text/') ||
    /json|xml|javascript|typescript|csv|svg|mashscript/i.test(mime) ||
    /\.(txt|md|json|csv|js|ts|jsx|tsx|py|msh|html|htm|css|svg|xml|yml|yaml|log|sh|sql)$/i.test(filename || '')
  );
}

export function decodeDataUrlToBlob(dataUrl: string, fallbackMime = 'application/octet-stream'): Blob | null {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(5, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  const isBase64 = /;base64$/i.test(header);
  const mimeMatch = header.replace(/;base64$/i, '').split(';')[0].trim();
  const mime = mimeMatch || fallbackMime;
  try {
    if (isBase64) {
      const bin = atob(payload);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        bytes[i] = bin.charCodeAt(i);
      }
      return new Blob([bytes], { type: mime });
    }
    return new Blob([decodeURIComponent(payload)], { type: mime });
  } catch {
    return null;
  }
}

class DriveApiError extends Error {
  public readonly status: number;
  public readonly reason: string;

  constructor(status: number, message: string, reason = '') {
    super(message);
    this.status = status;
    this.reason = reason;
  }
}

function escapeDriveQueryLiteral(value: string): string {
  return String(value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function isGoogleWorkspaceMime(mime: string): boolean {
  return mime.startsWith('application/vnd.google-apps.');
}

function resolveExportSpec(item: DriveFileItem, mode: 'view' | 'download'): {
  exportMime: string;
  filename: string;
  targetAppId?: string;
} | null {
  const mime = item.mimeType;
  const baseName = item.name || 'Document';
  if (mime === 'application/vnd.google-apps.document') {
    if (mode === 'view') {
      return { exportMime: 'application/pdf', filename: `${baseName}.pdf`, targetAppId: 'pdfviewer' };
    }
    return { exportMime: 'application/pdf', filename: `${baseName}.pdf` };
  }
  if (mime === 'application/vnd.google-apps.spreadsheet') {
    return mode === 'view'
      ? { exportMime: 'text/csv', filename: `${baseName}.csv`, targetAppId: 'spreadsheets' }
      : {
          exportMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          filename: `${baseName}.xlsx`
        };
  }
  if (mime === 'application/vnd.google-apps.presentation') {
    return { exportMime: 'application/pdf', filename: `${baseName}.pdf`, targetAppId: 'pdfviewer' };
  }
  if (mime === 'application/vnd.google-apps.drawing') {
    return { exportMime: 'image/png', filename: `${baseName}.png`, targetAppId: 'imageviewer' };
  }
  if (mime === 'application/vnd.google-apps.script') {
    return { exportMime: 'application/vnd.google-apps.script+json', filename: `${baseName}.json`, targetAppId: 'textviewer' };
  }
  return null;
}

export function getDriveItemTypeLabel(item: DriveFileItem): string {
  if (item.isFolder) return 'Folder';
  const mime = item.mimeType || '';
  if (mime === 'application/vnd.google-apps.document') return 'Google Doc';
  if (mime === 'application/vnd.google-apps.spreadsheet') return 'Google Sheet';
  if (mime === 'application/vnd.google-apps.presentation') return 'Google Slides';
  if (mime === 'application/vnd.google-apps.drawing') return 'Google Drawing';
  if (mime === 'application/vnd.google-apps.form') return 'Google Form';
  if (mime === DRIVE_SHORTCUT_MIME) return 'Drive Shortcut';
  if (mime === 'application/pdf') return 'PDF Document';
  if (mime.startsWith('image/')) return 'Image';
  if (mime.startsWith('audio/')) return 'Audio';
  if (mime.startsWith('video/')) return 'Video';
  if (mime.startsWith('text/')) return 'Text Document';
  if (item.fileExtension) return `${item.fileExtension.toUpperCase()} File`;
  return 'File';
}

export function getDriveItemIcon(item: DriveFileItem): string {
  if (item.isFolder) return 'folder';
  const mime = item.mimeType || '';
  if (mime === 'application/vnd.google-apps.document') return 'file-text';
  if (mime === 'application/vnd.google-apps.spreadsheet') return 'table';
  if (mime === 'application/vnd.google-apps.presentation') return 'presentation';
  if (mime === 'application/vnd.google-apps.drawing') return 'image';
  if (mime === 'application/vnd.google-apps.form') return 'clipboard-list';
  if (mime === DRIVE_SHORTCUT_MIME) return 'corner-up-right';
  if (mime === 'application/pdf') return 'file-text';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('audio/')) return 'music';
  if (mime.startsWith('video/')) return 'video';
  return getFileAssociation(item.name).icon || 'file';
}

class GoogleDriveService {
  public currentFolderId = 'root';
  public breadcrumbs: DriveBreadcrumb[] = [{ id: 'root', name: 'Drive' }];
  public items: DriveFileItem[] = [];
  public nextPageToken: string | null = null;
  public searchQuery = '';
  public loading = false;
  public loadingMore = false;
  public busyFileId: string | null = null;
  public error: string | null = null;
  public selectedId: string | null = null;

  public syncStatus: 'idle' | 'syncing' | 'synced' | 'failed' = 'idle';
  public lastSyncedAt: number | null = null;
  public syncError: string | null = null;
  public viewMode: 'files' | 'trash' = 'files';
  public trashItems: DriveFileItem[] = [];
  public trashNextPageToken: string | null = null;
  public trashLoading = false;
  public trashLoadingMore = false;
  public trashError: string | null = null;
  public transferState: DriveTransferState | null = null;

  private folderCache = new Map<string, { items: DriveFileItem[]; nextPageToken: string | null; cachedAt: number }>();
  private openBlobUrls: string[] = [];
  private requestSeq = 0;
  private initialized = false;

  public init() {
    if (this.initialized || typeof window === 'undefined') return;
    this.initialized = true;

    window.addEventListener('mashos_before_logout', () => {
      this.resetSession();
      this.emitChange();
    });

    window.addEventListener('mashos_user_changed', () => {
      this.resetSession();
      this.emitChange();
    });

    window.addEventListener(MASHOS_MAIL_CHANGED_EVENT, () => {
      const session = this.getActiveSession();
      if (!session && this.items.length > 0 && !mailService.hydrating && !mailService.restoringSession) {
        this.items = [];
        this.nextPageToken = null;
        this.folderCache.clear();
      } else if (session && this.error && /sign in|expired/i.test(this.error)) {
        this.error = null;
      }
      this.emitChange();
    });
  }

  private emitChange() {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(DRIVE_CHANGED_EVENT));
      if (this.transferState?.active) {
        const total = Math.max(1, this.transferState.total);
        const completed = Math.max(0, Math.min(total, this.transferState.completed));
        const pct = Math.round((completed / total) * 100);
        window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
          detail: {
            id: 'drive-transfer',
            label: this.transferState.label || 'Transferring Drive files…',
            detail: `${completed} of ${total} items`,
            progress: pct,
            active: true
          }
        }));
      } else {
        window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
          detail: { id: 'drive-transfer', active: false }
        }));
      }

      if (this.syncStatus === 'syncing' && !this.transferState?.active) {
        window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
          detail: { id: 'drive-sync', label: 'Syncing Google Drive…', active: true }
        }));
      } else {
        window.dispatchEvent(new CustomEvent('mashos_bg_task_changed', {
          detail: { id: 'drive-sync', active: false }
        }));
      }
    }
  }

  private trackBlobUrl(url: string) {
    this.openBlobUrls.push(url);
    while (this.openBlobUrls.length > MAX_OPEN_BLOB_URLS) {
      const oldest = this.openBlobUrls.shift();
      if (oldest) {
        try {
          URL.revokeObjectURL(oldest);
        } catch {
          // ignore
        }
      }
    }
  }

  public resetSession() {
    this.currentFolderId = 'root';
    this.breadcrumbs = [{ id: 'root', name: 'Drive' }];
    this.items = [];
    this.nextPageToken = null;
    this.searchQuery = '';
    this.loading = false;
    this.loadingMore = false;
    this.busyFileId = null;
    this.error = null;
    this.selectedId = null;
    this.folderCache.clear();
    while (this.openBlobUrls.length > 0) {
      const u = this.openBlobUrls.pop();
      if (u) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    }
  }

  public isOAuthConfigured(): boolean {
    return isGmailOAuthConfigured();
  }

  public getActiveSession(): { email: string; accessToken: string } | null {
    const active = mailService.getActiveAccount();
    if (active && active.provider === 'gmail') {
      const tok = getCachedDriveToken(active.email);
      if (tok) return { email: active.email, accessToken: tok };
    }
    return getAnyCachedDriveSession();
  }

  public hasAccess(): boolean {
    return Boolean(this.getActiveSession());
  }

  public getConnectedEmail(): string | null {
    const session = this.getActiveSession();
    if (session) return session.email;
    const active = mailService.getActiveAccount();
    return active?.provider === 'gmail' ? active.email : null;
  }

  public isConnecting(): boolean {
    return mailService.connecting;
  }

  public isRestoring(): boolean {
    return mailService.hydrating || mailService.restoringSession;
  }

  private async resolveDriveSession(interactive = false): Promise<{ email: string; accessToken: string } | null> {
    const current = this.getActiveSession();
    if (current && !isGmailTokenExpiringSoon(current.email, 60_000)) {
      return current;
    }
    return mailService.ensureValidSessionForDrive(interactive);
  }

  private async authorizedDriveFetch(
    url: string,
    init: RequestInit = {},
    interactive = true
  ): Promise<{ res: Response; session: { email: string; accessToken: string } }> {
    const session = await this.resolveDriveSession(interactive);
    if (!session) {
      throw new DriveApiError(401, 'Sign in with Google to access Drive files.');
    }

    const doFetch = (token: string) => {
      const headers = new Headers(init.headers || {});
      headers.set('Authorization', `Bearer ${token}`);
      return fetch(url, { ...init, headers });
    };

    const res = await doFetch(session.accessToken);
    if (res.status !== 401) {
      return { res, session };
    }

    clearGmailToken(session.email);
    const refreshed = await mailService.ensureValidSessionForDrive(true);
    if (!refreshed?.accessToken) {
      return { res, session };
    }
    const retryRes = await doFetch(refreshed.accessToken);
    return { res: retryRes, session: refreshed };
  }

  public async connectGoogleDrive(): Promise<boolean> {
    if (isVmSandboxMode()) {
      this.error = 'Google Drive sign-in is disabled inside isolated Guest VM frames.';
      this.emitChange();
      return false;
    }
    if (!this.isOAuthConfigured()) {
      this.error = 'Google OAuth Web Client ID is not configured.';
      this.emitChange();
      return false;
    }

    this.error = null;
    this.emitChange();

    const active = mailService.getActiveAccount();
    const loginHint = active?.provider === 'gmail' ? active.email : undefined;
    const ok = await mailService.connectGmailAccount(loginHint);
    if (!ok) {
      this.error = mailService.error || 'Unable to connect Google Drive.';
      this.emitChange();
      return false;
    }

    if (!this.hasAccess()) {
      this.error = 'Google Drive read-only permission was not granted. Please approve Google Drive access when signing in.';
      this.emitChange();
      return false;
    }

    this.folderCache.clear();
    await this.loadFolder(this.currentFolderId || 'root', { force: true });
    return true;
  }

  private normalizeFile(raw: any): DriveFileItem {
    const mimeType = String(raw?.mimeType || 'application/octet-stream');
    const shortcutTargetMime = String(raw?.shortcutDetails?.targetMimeType || '');
    const isFolder =
      mimeType === DRIVE_FOLDER_MIME ||
      (mimeType === DRIVE_SHORTCUT_MIME && shortcutTargetMime === DRIVE_FOLDER_MIME);
    const modifiedTime = String(raw?.modifiedTime || '');
    const parsedMs = modifiedTime ? Date.parse(modifiedTime) : 0;

    return {
      id: String(raw?.id || ''),
      name: String(raw?.name || 'Untitled'),
      mimeType,
      isFolder,
      size: Number(raw?.size || 0) || 0,
      modifiedTime,
      modifiedMs: Number.isFinite(parsedMs) ? parsedMs : 0,
      webViewLink: typeof raw?.webViewLink === 'string' ? raw.webViewLink : undefined,
      iconLink: typeof raw?.iconLink === 'string' ? raw.iconLink : undefined,
      parents: Array.isArray(raw?.parents) ? raw.parents : undefined,
      shared: Boolean(raw?.shared),
      starred: Boolean(raw?.starred),
      fileExtension: typeof raw?.fileExtension === 'string' ? raw.fileExtension : undefined,
      shortcutDetails: raw?.shortcutDetails
        ? {
            targetId: typeof raw.shortcutDetails.targetId === 'string' ? raw.shortcutDetails.targetId : undefined,
            targetMimeType: shortcutTargetMime || undefined
          }
        : undefined
    };
  }

  private async fetchDriveJson<T>(url: string, _accessToken?: string): Promise<T> {
    const { res } = await this.authorizedDriveFetch(url, {}, true);

    if (!res.ok) {
      let msg = `Google Drive request failed (${res.status}).`;
      let reason = '';
      try {
        const body = await res.json();
        const apiErr = body?.error;
        if (apiErr?.message) msg = String(apiErr.message);
        if (Array.isArray(apiErr?.errors) && apiErr.errors[0]?.reason) {
          reason = String(apiErr.errors[0].reason);
        }
      } catch {
        // ignore JSON parse failure
      }
      throw new DriveApiError(res.status, msg, reason);
    }

    return res.json() as Promise<T>;
  }

  private handleDriveError(err: unknown, sessionEmail?: string): string {
    if (err instanceof DriveApiError) {
      const isAuthFailure =
        err.status === 401 ||
        (err.status === 403 &&
          /insufficientPermissions|forbidden|authError|accessNotConfigured/i.test(`${err.reason} ${err.message}`));
      if (isAuthFailure && sessionEmail) {
        clearGmailToken(sessionEmail);
        this.folderCache.clear();
        this.items = [];
        this.nextPageToken = null;
      }
      if (err.status === 401) {
        return 'Your Google Drive session expired. Sign in with Google to continue.';
      }
      if (err.status === 403 && /insufficientPermissions/i.test(err.reason)) {
        return 'Google Drive permission is required. Click Sign in with Google to grant Drive access.';
      }
      return err.message;
    }
    return err instanceof Error ? err.message : 'Unable to load Google Drive files.';
  }

  private storeFolderCache(key: string, items: DriveFileItem[], nextPageToken: string | null) {
    this.folderCache.delete(key);
    this.folderCache.set(key, {
      items: [...items],
      nextPageToken,
      cachedAt: Date.now()
    });
    while (this.folderCache.size > MAX_CACHED_FOLDERS) {
      const oldest = this.folderCache.keys().next().value;
      if (!oldest) break;
      this.folderCache.delete(oldest);
    }
  }

  public async openRoot(force = false): Promise<void> {
    this.breadcrumbs = [{ id: 'root', name: 'Drive' }];
    this.searchQuery = '';
    this.selectedId = null;
    await this.loadFolder('root', { force });
  }

  public async enterFolder(folderId: string, folderName: string, targetIdOverride?: string): Promise<void> {
    const resolvedId = targetIdOverride || folderId;
    if (!resolvedId) return;
    const existingIdx = this.breadcrumbs.findIndex((b) => b.id === resolvedId);
    if (existingIdx >= 0) {
      this.breadcrumbs = this.breadcrumbs.slice(0, existingIdx + 1);
    } else {
      this.breadcrumbs = [...this.breadcrumbs, { id: resolvedId, name: folderName || 'Folder' }];
    }
    this.searchQuery = '';
    this.selectedId = null;
    await this.loadFolder(resolvedId);
  }

  public async jumpToBreadcrumb(index: number): Promise<void> {
    if (index < 0 || index >= this.breadcrumbs.length) return;
    this.breadcrumbs = this.breadcrumbs.slice(0, index + 1);
    const target = this.breadcrumbs[this.breadcrumbs.length - 1];
    this.searchQuery = '';
    this.selectedId = null;
    await this.loadFolder(target.id);
  }

  public setStack(stack: DriveBreadcrumb[], skipFetch = false): Promise<void> | void {
    this.breadcrumbs = stack.length > 0 ? stack.map((b) => ({ ...b })) : [{ id: 'root', name: 'Drive' }];
    this.searchQuery = '';
    this.selectedId = null;
    const target = this.breadcrumbs[this.breadcrumbs.length - 1];
    if (!skipFetch) {
      return this.loadFolder(target.id);
    }
    this.currentFolderId = target.id;
  }

  public async refreshCurrent(): Promise<void> {
    if (this.searchQuery.trim()) {
      await this.search(this.searchQuery);
    } else {
      await this.loadFolder(this.currentFolderId || 'root', { force: true });
    }
  }

  public async loadFolder(folderId: string, opts?: { force?: boolean; pageToken?: string }): Promise<void> {
    const targetId = folderId || 'root';
    this.currentFolderId = targetId;
    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.loading = false;
      this.loadingMore = false;
      this.items = [];
      this.nextPageToken = null;
      this.emitChange();
      return;
    }

    const cacheKey = `${session.email}::folder::${targetId}`;
    const isAppend = Boolean(opts?.pageToken);
    if (!isAppend && !opts?.force) {
      const cached = this.folderCache.get(cacheKey);
      if (cached && Date.now() - cached.cachedAt < FOLDER_CACHE_TTL_MS) {
        this.items = [...cached.items];
        this.nextPageToken = cached.nextPageToken;
        this.loading = false;
        this.error = null;
        this.emitChange();
        return;
      }
    }

    const seq = ++this.requestSeq;
    this.error = null;
    if (isAppend) {
      this.loadingMore = true;
    } else {
      this.loading = true;
      this.items = [];
      this.nextPageToken = null;
    }
    this.emitChange();

    try {
      const escapedParent = escapeDriveQueryLiteral(targetId);
      const params = new URLSearchParams({
        q: `'${escapedParent}' in parents and trashed = false`,
        fields: DRIVE_FILE_FIELDS,
        orderBy: 'folder,name_natural',
        pageSize: '100',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true'
      });
      if (opts?.pageToken) {
        params.set('pageToken', opts.pageToken);
      }

      const data = await this.fetchDriveJson<{ files?: any[]; nextPageToken?: string }>(
        `${DRIVE_API_BASE}/files?${params.toString()}`,
        session.accessToken
      );

      if (seq !== this.requestSeq) return;

      const parsed = (Array.isArray(data.files) ? data.files : []).map((f) => this.normalizeFile(f));
      const merged = isAppend ? [...this.items, ...parsed] : parsed;
      const nextToken = typeof data.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : null;

      this.items = merged;
      this.nextPageToken = nextToken;
      this.loading = false;
      this.loadingMore = false;
      this.storeFolderCache(cacheKey, merged, nextToken);
      this.emitChange();
    } catch (err) {
      if (seq !== this.requestSeq) return;
      this.loading = false;
      this.loadingMore = false;
      this.error = this.handleDriveError(err, session.email);
      this.emitChange();
    }
  }

  public async loadMore(): Promise<void> {
    if (!this.nextPageToken || this.loadingMore || this.loading) return;
    if (this.searchQuery.trim()) {
      await this.search(this.searchQuery, this.nextPageToken);
    } else {
      await this.loadFolder(this.currentFolderId, { pageToken: this.nextPageToken });
    }
  }

  public async search(query: string, pageToken?: string): Promise<void> {
    const trimmed = query.trim();
    this.searchQuery = query;
    if (!trimmed) {
      await this.loadFolder(this.currentFolderId || 'root');
      return;
    }

    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.items = [];
      this.nextPageToken = null;
      this.emitChange();
      return;
    }

    const seq = ++this.requestSeq;
    const isAppend = Boolean(pageToken);
    this.error = null;
    if (isAppend) {
      this.loadingMore = true;
    } else {
      this.loading = true;
    }
    this.emitChange();

    try {
      const escapedQuery = escapeDriveQueryLiteral(trimmed);
      const params = new URLSearchParams({
        q: `name contains '${escapedQuery}' and trashed = false`,
        fields: DRIVE_FILE_FIELDS,
        orderBy: 'folder,modifiedTime desc',
        pageSize: '60',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true'
      });
      if (pageToken) params.set('pageToken', pageToken);

      const data = await this.fetchDriveJson<{ files?: any[]; nextPageToken?: string }>(
        `${DRIVE_API_BASE}/files?${params.toString()}`,
        session.accessToken
      );

      if (seq !== this.requestSeq) return;

      const parsed = (Array.isArray(data.files) ? data.files : []).map((f) => this.normalizeFile(f));
      this.items = isAppend ? [...this.items, ...parsed] : parsed;
      this.nextPageToken = typeof data.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : null;
      this.loading = false;
      this.loadingMore = false;
      this.emitChange();
    } catch (err) {
      if (seq !== this.requestSeq) return;
      this.loading = false;
      this.loadingMore = false;
      this.error = this.handleDriveError(err, session.email);
      this.emitChange();
    }
  }

  public getItemById(id: string): DriveFileItem | undefined {
    return this.items.find((i) => i.id === id);
  }

  private async fetchDriveFileBlob(
    item: DriveFileItem,
    mode: 'view' | 'download'
  ): Promise<{ blob: Blob; filename: string; mimeType: string; targetAppId?: string }> {
    const effectiveId =
      item.mimeType === DRIVE_SHORTCUT_MIME && item.shortcutDetails?.targetId
        ? item.shortcutDetails.targetId
        : item.id;
    const effectiveMime =
      item.mimeType === DRIVE_SHORTCUT_MIME && item.shortcutDetails?.targetMimeType
        ? item.shortcutDetails.targetMimeType
        : item.mimeType;

    const effectiveItem: DriveFileItem = {
      ...item,
      id: effectiveId,
      mimeType: effectiveMime
    };

    const exportSpec = resolveExportSpec(effectiveItem, mode);
    if (!exportSpec && isGoogleWorkspaceMime(effectiveMime)) {
      throw new Error(`${getDriveItemTypeLabel(effectiveItem)} cannot be downloaded or previewed directly in MashOS.`);
    }

    const url = exportSpec
      ? `${DRIVE_API_BASE}/files/${encodeURIComponent(effectiveId)}/export?mimeType=${encodeURIComponent(exportSpec.exportMime)}`
      : `${DRIVE_API_BASE}/files/${encodeURIComponent(effectiveId)}?alt=media&supportsAllDrives=true`;

    const { res } = await this.authorizedDriveFetch(url, {}, true);

    if (!res.ok) {
      let msg = `Unable to fetch "${item.name}" (${res.status}).`;
      let reason = '';
      try {
        const body = await res.json();
        if (body?.error?.message) msg = String(body.error.message);
        if (Array.isArray(body?.error?.errors) && body.error.errors[0]?.reason) {
          reason = String(body.error.errors[0].reason);
        }
      } catch {
        // ignore
      }
      throw new DriveApiError(res.status, msg, reason);
    }

    const blob = await res.blob();
    return {
      blob,
      filename: exportSpec ? exportSpec.filename : item.name,
      mimeType: exportSpec ? exportSpec.exportMime : effectiveMime || blob.type || 'application/octet-stream',
      targetAppId: exportSpec?.targetAppId
    };
  }

  public async openItem(item: DriveFileItem): Promise<void> {
    if (item.isFolder) {
      const targetId =
        item.mimeType === DRIVE_SHORTCUT_MIME && item.shortcutDetails?.targetId
          ? item.shortcutDetails.targetId
          : item.id;
      await this.enterFolder(item.id, item.name, targetId);
      return;
    }

    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.error = 'Sign in with Google to open Drive files.';
      this.emitChange();
      return;
    }

    this.busyFileId = item.id;
    this.error = null;
    this.emitChange();

    try {
      const { blob, filename, mimeType, targetAppId } = await this.fetchDriveFileBlob(item, 'view');

      if (mimeType === 'application/pdf' || filename.toLowerCase().endsWith('.pdf')) {
        const blobUrl = URL.createObjectURL(blob);
        this.trackBlobUrl(blobUrl);
        (window as any)._activeOpenFile = {
          name: filename,
          content: blobUrl,
          mime: 'application/pdf',
          size: blob.size
        };
        (window as any).MashCore?.apps?.open('pdfviewer', { reload: true });
      } else if (mimeType.startsWith('image/')) {
        const isSvg = mimeType.startsWith('image/svg+xml');
        const content = isSvg ? await blob.text() : URL.createObjectURL(blob);
        if (!isSvg) this.trackBlobUrl(content);
        (window as any)._activeOpenFile = {
          name: filename,
          content,
          mime: mimeType,
          size: blob.size
        };
        (window as any).MashCore?.apps?.open('imageviewer', { reload: true });
      } else if (mimeType.startsWith('audio/')) {
        const blobUrl = URL.createObjectURL(blob);
        this.trackBlobUrl(blobUrl);
        (window as any)._activeOpenFile = {
          name: filename,
          content: blobUrl,
          mime: mimeType,
          size: blob.size
        };
        (window as any).MashCore?.apps?.open('audioplayer', { reload: true });
      } else if (mimeType.startsWith('video/')) {
        const blobUrl = URL.createObjectURL(blob);
        this.trackBlobUrl(blobUrl);
        (window as any)._activeOpenFile = {
          name: filename,
          content: blobUrl,
          mime: mimeType,
          size: blob.size
        };
        (window as any).MashCore?.apps?.open('videoplayer', { reload: true });
      } else if (
        targetAppId === 'spreadsheets' ||
        mimeType === 'text/csv' ||
        filename.toLowerCase().endsWith('.csv')
      ) {
        const text = await blob.text();
        (window as any)._activeOpenFile = {
          name: filename,
          content: text,
          mime: 'text/csv',
          size: blob.size
        };
        (window as any).MashCore?.apps?.open('spreadsheets', { reload: true });
      } else if (
        mimeType.startsWith('text/') ||
        /json|xml|javascript|typescript|x-sh|x-python|sql|yaml|markdown/i.test(mimeType) ||
        /\.(txt|md|json|js|ts|jsx|tsx|py|html|htm|css|sh|sql|yaml|yml|xml|log|csv|ini|env)$/i.test(filename)
      ) {
        const text = await blob.text();
        (window as any)._activeOpenFile = {
          name: filename,
          content: text,
          mime: mimeType || 'text/plain',
          size: blob.size
        };
        (window as any).MashCore?.apps?.open('textviewer', { reload: true });
      } else {
        this.triggerBrowserBlobDownload(filename, blob);
        notifications.add('Drive Download Started', `Downloaded "${filename}" from Google Drive.`, 'info', {
          appId: 'files',
          tag: `drive_dl_${item.id}`
        });
      }
    } catch (err) {
      const msg = this.handleDriveError(err, session.email);
      this.error = msg;
      notifications.add('Google Drive', msg, 'warning', {
        appId: 'files',
        tag: `drive_err_${item.id}`
      });
    } finally {
      this.busyFileId = null;
      this.emitChange();
    }
  }

  private triggerBrowserBlobDownload(filename: string, blob: Blob) {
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

  public async downloadItem(item: DriveFileItem): Promise<void> {
    if (item.isFolder) return;
    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.error = 'Sign in with Google to download Drive files.';
      this.emitChange();
      return;
    }

    this.busyFileId = item.id;
    this.error = null;
    this.emitChange();

    try {
      const { blob, filename } = await this.fetchDriveFileBlob(item, 'download');
      this.triggerBrowserBlobDownload(filename, blob);
      notifications.add('Drive Download', `Downloaded "${filename}".`, 'success', {
        appId: 'files',
        tag: `drive_dl_${item.id}`
      });
    } catch (err) {
      const msg = this.handleDriveError(err, session.email);
      this.error = msg;
      notifications.add('Drive Download Failed', msg, 'warning', {
        appId: 'files',
        tag: `drive_err_${item.id}`
      });
    } finally {
      this.busyFileId = null;
      this.emitChange();
    }
  }

  private async listAllFolderChildren(folderId: string): Promise<DriveFileItem[]> {
    const out: DriveFileItem[] = [];
    let pageToken: string | undefined;
    const escapedParent = escapeDriveQueryLiteral(folderId || 'root');
    do {
      const params = new URLSearchParams({
        q: `'${escapedParent}' in parents and trashed = false`,
        fields: DRIVE_FILE_FIELDS,
        orderBy: 'folder,name_natural',
        pageSize: '100',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true'
      });
      if (pageToken) params.set('pageToken', pageToken);
      const data = await this.fetchDriveJson<{ files?: any[]; nextPageToken?: string }>(
        `${DRIVE_API_BASE}/files?${params.toString()}`
      );
      const files = Array.isArray(data.files) ? data.files : [];
      for (const f of files) out.push(this.normalizeFile(f));
      pageToken = typeof data.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : undefined;
    } while (pageToken && out.length < 2000);
    return out;
  }

  public async listFoldersForPicker(parentId = 'root'): Promise<DriveFileItem[]> {
    const session = await this.resolveDriveSession(true);
    if (!session) {
      throw new Error('Connect Google Drive first to browse folders.');
    }
    const escapedParent = escapeDriveQueryLiteral(parentId || 'root');
    const out: DriveFileItem[] = [];
    let pageToken: string | undefined;
    do {
      const params = new URLSearchParams({
        q: `'${escapedParent}' in parents and mimeType = '${DRIVE_FOLDER_MIME}' and trashed = false`,
        fields: DRIVE_FILE_FIELDS,
        orderBy: 'name_natural',
        pageSize: '100',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true'
      });
      if (pageToken) params.set('pageToken', pageToken);
      const data = await this.fetchDriveJson<{ files?: any[]; nextPageToken?: string }>(
        `${DRIVE_API_BASE}/files?${params.toString()}`,
        session.accessToken
      );
      const files = Array.isArray(data.files) ? data.files : [];
      for (const f of files) out.push(this.normalizeFile(f));
      pageToken = typeof data.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : undefined;
    } while (pageToken && out.length < 500);
    return out;
  }

  public async createDriveFolderIn(folderName: string, parentId = 'root'): Promise<string> {
    const safeName = sanitizeTransferName(folderName);
    const { res } = await this.authorizedDriveFetch(
      `${DRIVE_API_BASE}/files?supportsAllDrives=true`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          name: safeName,
          mimeType: DRIVE_FOLDER_MIME,
          parents: [parentId || 'root']
        })
      },
      true
    );

    if (!res.ok) {
      let msg = `Failed to create folder "${safeName}" in Google Drive.`;
      try {
        const body = await res.json();
        if (body?.error?.message) msg = String(body.error.message);
      } catch { /* ignore */ }
      throw new DriveApiError(res.status, msg);
    }

    const created = await res.json();
    if (!created?.id) {
      throw new Error(`Google Drive did not return an ID for folder "${safeName}".`);
    }
    this.folderCache.clear();
    return String(created.id);
  }

  private async uploadFileDirect(file: File, parentId: string): Promise<string> {
    const metadata = {
      name: sanitizeTransferName(file.name),
      parents: [parentId || 'root']
    };
    const form = new FormData();
    form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
    form.append('file', file);

    const { res } = await this.authorizedDriveFetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true',
      {
        method: 'POST',
        body: form
      },
      true
    );

    if (!res.ok) {
      let msg = `Failed to upload "${file.name}" to Google Drive.`;
      try {
        const body = await res.json();
        if (body?.error?.message) msg = String(body.error.message);
      } catch { /* ignore */ }
      throw new DriveApiError(res.status, msg);
    }
    const created = await res.json();
    return String(created?.id || '');
  }

  private async trashDriveItemDirect(itemId: string): Promise<void> {
    const { res } = await this.authorizedDriveFetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(itemId)}?supportsAllDrives=true`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashed: true })
      },
      true
    );
    if (!res.ok) {
      let msg = 'Failed to move item to Drive Trash.';
      try {
        const body = await res.json();
        if (body?.error?.message) msg = String(body.error.message);
      } catch { /* ignore */ }
      throw new DriveApiError(res.status, msg);
    }
  }

  private countLocalSubtree(node: import('./types.ts').VNode, depth = 0): number {
    if (depth > 15) return 0;
    if (node.type === 'file') return 1;
    let total = 1;
    for (const child of Object.values(node.children || {})) {
      total += this.countLocalSubtree(child, depth + 1);
    }
    return total;
  }

  private setTransferProgress(label: string, completed: number, total: number) {
    this.transferState = {
      active: true,
      label,
      completed,
      total: Math.max(1, total)
    };
    this.emitChange();
  }

  private clearTransferProgress() {
    this.transferState = null;
    this.emitChange();
  }

  private async saveDriveFileIntoLocalDir(
    item: DriveFileItem,
    targetDirPath: string
  ): Promise<{ savedName: string | null; skippedReason?: string }> {
    const effectiveMime =
      item.mimeType === DRIVE_SHORTCUT_MIME && item.shortcutDetails?.targetMimeType
        ? item.shortcutDetails.targetMimeType
        : item.mimeType;

    if (isGoogleWorkspaceMime(effectiveMime) && !resolveExportSpec({ ...item, mimeType: effectiveMime }, 'view')) {
      return { savedName: null, skippedReason: `${item.name} (${getDriveItemTypeLabel(item)})` };
    }

    const { blob, filename, mimeType } = await this.fetchDriveFileBlob(item, 'view');
    const safeName = sanitizeTransferName(filename);
    const isText = isTextLikeFile(mimeType, safeName);

    let content: string;
    if (isText) {
      content = await blob.text();
    } else {
      content = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(`Failed to encode "${safeName}" for MashOS storage.`));
        reader.readAsDataURL(blob);
      });
    }

    const saved = filesystem.createFile(`${targetDirPath}/${safeName}`, content, mimeType);
    return { savedName: saved || null };
  }

  public async saveCopyToMashOS(item: DriveFileItem): Promise<void> {
    if (item.isFolder) {
      await this.transferDriveToMashOS([item], 'Home/Downloads', 'copy');
      return;
    }
    await this.transferDriveToMashOS([item], 'Home/Downloads', 'copy');
  }

  public async transferLocalToDrive(
    paths: string[],
    targetDriveFolderId = 'root',
    mode: 'copy' | 'move' = 'copy'
  ): Promise<DriveTransferResult> {
    const result: DriveTransferResult = {
      ok: false,
      filesTransferred: 0,
      foldersCreated: 0,
      skipped: [],
      failed: []
    };

    const validPaths = paths.filter(Boolean);
    if (validPaths.length === 0) return result;

    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.error = 'Sign in with Google to transfer items to Drive.';
      this.emitChange();
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return result;
    }

    let totalItems = 0;
    for (const p of validPaths) {
      const n = filesystem.getNode(p);
      if (n) totalItems += this.countLocalSubtree(n);
    }

    let completed = 0;
    const actionLabel = mode === 'move' ? 'Moving to Drive' : 'Copying to Drive';
    this.syncStatus = 'syncing';
    this.syncError = null;
    this.setTransferProgress(`${actionLabel}...`, 0, totalItems);

    const uploadSubtree = async (
      fullPath: string,
      parentDriveId: string,
      depth: number
    ): Promise<boolean> => {
      const node = filesystem.getNode(fullPath);
      if (!node) {
        result.failed.push(`${fullPath} (missing)`);
        return false;
      }
      if (depth > 15) {
        result.skipped.push(`${node.name} (max folder depth reached)`);
        return false;
      }

      if (node.type === 'dir') {
        this.setTransferProgress(`${actionLabel}: ${node.name}`, completed, totalItems);
        let newFolderId: string;
        try {
          newFolderId = await this.createDriveFolderIn(node.name, parentDriveId);
          result.foldersCreated++;
          completed++;
          this.setTransferProgress(`${actionLabel}: ${node.name}`, completed, totalItems);
        } catch (err: any) {
          result.failed.push(`${node.name}: ${err?.message || 'folder creation failed'}`);
          completed++;
          return false;
        }

        let allChildrenOk = true;
        for (const childName of Object.keys(node.children || {})) {
          const ok = await uploadSubtree(`${fullPath}/${childName}`, newFolderId, depth + 1);
          if (!ok) allChildrenOk = false;
        }
        return allChildrenOk;
      }

      // File node
      this.setTransferProgress(`${actionLabel}: ${node.name}`, completed, totalItems);
      try {
        const rawContent = await filesystem.ensureFileContent(fullPath);
        const mime = node.mime || 'application/octet-stream';
        let blob: Blob;
        if (typeof rawContent === 'string' && rawContent.startsWith('data:')) {
          const decoded = decodeDataUrlToBlob(rawContent, mime);
          blob = decoded || new Blob([rawContent], { type: mime });
        } else {
          blob = new Blob([rawContent || ''], { type: mime || 'text/plain' });
        }
        const fileObj = new File([blob], sanitizeTransferName(node.name), {
          type: blob.type || mime || 'application/octet-stream'
        });
        await this.uploadFileDirect(fileObj, parentDriveId);
        result.filesTransferred++;
        completed++;
        this.setTransferProgress(`${actionLabel}: ${node.name}`, completed, totalItems);
        return true;
      } catch (err: any) {
        result.failed.push(`${node.name}: ${err?.message || 'upload failed'}`);
        completed++;
        return false;
      }
    };

    try {
      const movedPaths: string[] = [];
      for (const p of validPaths) {
        if (mode === 'move' && filesystem.isProtectedPath(p)) {
          result.skipped.push(`${p} (default folder cannot be moved; use Copy instead)`);
          continue;
        }
        const subtreeOk = await uploadSubtree(p, targetDriveFolderId || 'root', 0);
        if (mode === 'move' && subtreeOk && !filesystem.isProtectedPath(p)) {
          const deleted = await filesystem.deleteItemAndSync(p, true);
          if (deleted) movedPaths.push(p);
        }
      }

      result.ok = result.failed.length === 0 && (result.filesTransferred > 0 || result.foldersCreated > 0);
      this.folderCache.clear();
      this.syncStatus = result.failed.length > 0 ? 'failed' : 'synced';
      this.lastSyncedAt = Date.now();

      const parts: string[] = [];
      if (result.foldersCreated > 0) parts.push(`${result.foldersCreated} folder${result.foldersCreated === 1 ? '' : 's'}`);
      if (result.filesTransferred > 0) parts.push(`${result.filesTransferred} file${result.filesTransferred === 1 ? '' : 's'}`);
      const summary = parts.length > 0 ? parts.join(' and ') : '0 items';

      if (result.failed.length > 0 || result.skipped.length > 0) {
        const extra = [
          result.failed.length > 0 ? `${result.failed.length} failed` : '',
          result.skipped.length > 0 ? `${result.skipped.length} skipped` : ''
        ].filter(Boolean).join(', ');
        notifications.add(
          mode === 'move' ? 'Move to Drive Incomplete' : 'Copy to Drive Incomplete',
          `Transferred ${summary} (${extra}). Items with issues were kept in MashOS.`,
          'warning',
          { appId: 'files' }
        );
      } else {
        notifications.add(
          mode === 'move' ? 'Moved to Drive' : 'Copied to Drive',
          `${mode === 'move' ? 'Moved' : 'Copied'} ${summary} to Google Drive.`,
          'success',
          { appId: 'files' }
        );
      }

      if (movedPaths.length > 0) {
        movedPaths.forEach((mp) => filesystem.selectedPaths.delete(mp));
      }
      await this.refreshCurrent();
      (window as any).MashFilesUI?.refresh?.();
      return result;
    } catch (err: any) {
      this.syncStatus = 'failed';
      this.error = this.handleDriveError(err, session.email);
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return result;
    } finally {
      this.clearTransferProgress();
    }
  }

  public async transferDriveToMashOS(
    items: DriveFileItem[],
    targetLocalFolderPath = 'Home/Downloads',
    mode: 'copy' | 'move' = 'copy'
  ): Promise<DriveTransferResult> {
    const result: DriveTransferResult = {
      ok: false,
      filesTransferred: 0,
      foldersCreated: 0,
      skipped: [],
      failed: []
    };

    const validItems = items.filter(Boolean);
    if (validItems.length === 0) return result;

    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.error = 'Sign in with Google to transfer Drive items to MashOS.';
      this.emitChange();
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return result;
    }

    const destNode = filesystem.getNode(targetLocalFolderPath);
    if (!destNode || destNode.type !== 'dir') {
      notifications.add('Transfer Failed', 'Selected MashOS destination folder does not exist.', 'warning', { appId: 'files' });
      return result;
    }

    let totalEstimate = validItems.length;
    let completed = 0;
    const actionLabel = mode === 'move' ? 'Moving to MashOS' : 'Copying to MashOS';
    const visitedFolderIds = new Set<string>();
    this.error = null;
    this.syncStatus = 'syncing';
    this.setTransferProgress(`${actionLabel}...`, 0, totalEstimate);

    const downloadSubtree = async (
      item: DriveFileItem,
      destDir: string,
      depth: number
    ): Promise<boolean> => {
      if (depth > 15) {
        result.skipped.push(`${item.name} (max folder depth reached)`);
        return false;
      }

      if (item.isFolder) {
        const targetId =
          item.mimeType === DRIVE_SHORTCUT_MIME && item.shortcutDetails?.targetId
            ? item.shortcutDetails.targetId
            : item.id;
        if (visitedFolderIds.has(targetId)) {
          result.skipped.push(`${item.name} (circular folder shortcut)`);
          return false;
        }
        visitedFolderIds.add(targetId);

        const safeFolderName = sanitizeTransferName(item.name);
        this.setTransferProgress(`${actionLabel}: ${safeFolderName}`, completed, totalEstimate);
        const createdName = filesystem.createFolder(`${destDir}/${safeFolderName}`);
        if (!createdName) {
          result.failed.push(`${safeFolderName}: could not create local folder`);
          completed++;
          return false;
        }
        result.foldersCreated++;
        completed++;

        const nextLocalPath = `${destDir}/${createdName}`;
        let children: DriveFileItem[] = [];
        try {
          children = await this.listAllFolderChildren(targetId);
          totalEstimate += children.length;
          this.setTransferProgress(`${actionLabel}: ${safeFolderName}`, completed, totalEstimate);
        } catch (err: any) {
          result.failed.push(`${safeFolderName}: ${err?.message || 'failed to list folder'}`);
          return false;
        }

        let allChildrenOk = true;
        for (const child of children) {
          const ok = await downloadSubtree(child, nextLocalPath, depth + 1);
          if (!ok) allChildrenOk = false;
        }
        return allChildrenOk;
      }

      // Single file
      this.setTransferProgress(`${actionLabel}: ${item.name}`, completed, totalEstimate);
      try {
        const { savedName, skippedReason } = await this.saveDriveFileIntoLocalDir(item, destDir);
        if (skippedReason) {
          result.skipped.push(skippedReason);
          completed++;
          return false;
        }
        if (!savedName) {
          result.failed.push(`${item.name}: storage full or save blocked`);
          completed++;
          return false;
        }
        result.filesTransferred++;
        completed++;
        this.setTransferProgress(`${actionLabel}: ${item.name}`, completed, totalEstimate);
        return true;
      } catch (err: any) {
        result.failed.push(`${item.name}: ${err?.message || 'download failed'}`);
        completed++;
        return false;
      }
    };

    try {
      let trashedAny = false;
      for (const item of validItems) {
        const ok = await downloadSubtree(item, targetLocalFolderPath, 0);
        if (mode === 'move' && ok) {
          try {
            await this.trashDriveItemDirect(item.id);
            trashedAny = true;
          } catch (err: any) {
            result.failed.push(`${item.name}: copied to MashOS, but failed to remove from Drive (${err?.message || 'error'})`);
          }
        }
      }

      result.ok = result.failed.length === 0 && (result.filesTransferred > 0 || result.foldersCreated > 0);
      this.syncStatus = result.failed.length > 0 ? 'failed' : 'synced';
      this.lastSyncedAt = Date.now();

      const parts: string[] = [];
      if (result.foldersCreated > 0) parts.push(`${result.foldersCreated} folder${result.foldersCreated === 1 ? '' : 's'}`);
      if (result.filesTransferred > 0) parts.push(`${result.filesTransferred} file${result.filesTransferred === 1 ? '' : 's'}`);
      const summary = parts.length > 0 ? parts.join(' and ') : '0 items';

      if (result.failed.length > 0 || result.skipped.length > 0) {
        const extra = [
          result.failed.length > 0 ? `${result.failed.length} failed` : '',
          result.skipped.length > 0 ? `${result.skipped.length} skipped` : ''
        ].filter(Boolean).join(', ');
        notifications.add(
          mode === 'move' ? 'Move to MashOS Incomplete' : 'Copy to MashOS Incomplete',
          `Transferred ${summary} into ${targetLocalFolderPath} (${extra}). Items with issues were kept in Drive.`,
          'warning',
          { appId: 'files' }
        );
      } else {
        notifications.add(
          mode === 'move' ? 'Moved to MashOS' : 'Copied to MashOS',
          `${mode === 'move' ? 'Moved' : 'Copied'} ${summary} into ${targetLocalFolderPath}.`,
          'success',
          { appId: 'files' }
        );
      }

      if (trashedAny) {
        this.folderCache.clear();
        await this.refreshCurrent();
      }
      (window as any).MashFilesUI?.refresh?.();
      return result;
    } catch (err: any) {
      this.syncStatus = 'failed';
      this.error = this.handleDriveError(err, session.email);
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return result;
    } finally {
      this.clearTransferProgress();
    }
  }

  public async createFolder(folderName: string): Promise<boolean> {
    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.error = 'Sign in with Google to create folders in Drive.';
      this.emitChange();
      return false;
    }

    try {
      const { res } = await this.authorizedDriveFetch(
        `${DRIVE_API_BASE}/files`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            name: folderName,
            mimeType: DRIVE_FOLDER_MIME,
            parents: [this.currentFolderId || 'root']
          })
        },
        true
      );

      if (!res.ok) {
        let msg = 'Failed to create folder in Google Drive.';
        try {
          const body = await res.json();
          if (body?.error?.message) msg = String(body.error.message);
        } catch { /* ignore */ }
        throw new DriveApiError(res.status, msg);
      }

      notifications.add('Google Drive', `Folder "${folderName}" created successfully.`, 'success', { appId: 'files' });
      await this.refreshCurrent();
      return true;
    } catch (err: any) {
      this.error = this.handleDriveError(err, session.email);
      this.emitChange();
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return false;
    }
  }

  public async uploadFile(file: File): Promise<boolean> {
    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.error = 'Sign in with Google to upload files to Drive.';
      this.emitChange();
      return false;
    }

    this.syncStatus = 'syncing';
    this.syncError = null;
    this.emitChange();

    try {
      // Conflict detection: check if file with same name exists in current folder
      const escapedName = escapeDriveQueryLiteral(file.name);
      const escapedParent = escapeDriveQueryLiteral(this.currentFolderId || 'root');
      const { res: checkRes } = await this.authorizedDriveFetch(
        `${DRIVE_API_BASE}/files?q=${encodeURIComponent(`'${escapedParent}' in parents and name = '${escapedName}' and trashed = false`)}&fields=${DRIVE_FILE_FIELDS}`,
        {},
        true
      );
      if (checkRes.ok) {
        const checkData = await checkRes.json();
        const existingFiles = Array.isArray(checkData.files) ? checkData.files : [];
        if (existingFiles.length > 0) {
          const proceed = window.confirm(`A file named "${file.name}" already exists in this Drive folder. Do you want to overwrite it? (Click Cancel to keep both or abort)`);
          if (!proceed) {
            this.syncStatus = 'idle';
            this.emitChange();
            return false;
          }
        }
      }

      const metadata = {
        name: file.name,
        parents: [this.currentFolderId || 'root']
      };

      const form = new FormData();
      form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
      form.append('file', file);

      const { res } = await this.authorizedDriveFetch(
        'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
        {
          method: 'POST',
          body: form
        },
        true
      );

      if (!res.ok) {
        let msg = 'Failed to upload file to Google Drive.';
        try {
          const body = await res.json();
          if (body?.error?.message) msg = String(body.error.message);
        } catch { /* ignore */ }
        throw new DriveApiError(res.status, msg);
      }

      this.syncStatus = 'synced';
      this.lastSyncedAt = Date.now();
      notifications.add('Google Drive', `File "${file.name}" uploaded successfully.`, 'success', { appId: 'files' });
      await this.refreshCurrent();
      return true;
    } catch (err: any) {
      this.syncStatus = 'failed';
      this.syncError = err?.message || 'Upload failed';
      this.error = this.handleDriveError(err, session.email);
      this.emitChange();
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return false;
    }
  }

  public async openTrash(force = false): Promise<void> {
    this.viewMode = 'trash';
    this.selectedId = null;
    await this.loadTrash({ force });
  }

  public exitTrash(): void {
    this.viewMode = 'files';
    this.selectedId = null;
    this.emitChange();
  }

  public async loadTrash(opts?: { pageToken?: string; force?: boolean }): Promise<void> {
    const session = await this.resolveDriveSession(true);
    if (!session) {
      this.trashLoading = false;
      this.trashLoadingMore = false;
      this.trashItems = [];
      this.trashNextPageToken = null;
      this.emitChange();
      return;
    }

    const isAppend = Boolean(opts?.pageToken);
    this.trashError = null;
    if (isAppend) {
      this.trashLoadingMore = true;
    } else {
      this.trashLoading = true;
      if (opts?.force) {
        this.trashItems = [];
        this.trashNextPageToken = null;
      }
    }
    this.emitChange();

    try {
      const params = new URLSearchParams({
        q: 'trashed = true',
        fields: DRIVE_FILE_FIELDS,
        orderBy: 'modifiedTime desc',
        pageSize: '100',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true'
      });
      if (opts?.pageToken) params.set('pageToken', opts.pageToken);

      const data = await this.fetchDriveJson<{ files?: any[]; nextPageToken?: string }>(
        `${DRIVE_API_BASE}/files?${params.toString()}`,
        session.accessToken
      );

      const parsed = (Array.isArray(data.files) ? data.files : []).map((f) => this.normalizeFile(f));
      this.trashItems = isAppend ? [...this.trashItems, ...parsed] : parsed;
      this.trashNextPageToken = typeof data.nextPageToken === 'string' && data.nextPageToken ? data.nextPageToken : null;
      this.trashLoading = false;
      this.trashLoadingMore = false;
      this.syncStatus = 'synced';
      this.lastSyncedAt = Date.now();
      this.emitChange();
    } catch (err: any) {
      this.trashLoading = false;
      this.trashLoadingMore = false;
      this.trashError = this.handleDriveError(err, session.email);
      this.syncStatus = 'failed';
      this.emitChange();
    }
  }

  public async loadMoreTrash(): Promise<void> {
    if (!this.trashNextPageToken || this.trashLoadingMore || this.trashLoading) return;
    await this.loadTrash({ pageToken: this.trashNextPageToken });
  }

  public async moveToTrash(item: DriveFileItem): Promise<boolean> {
    const session = await this.resolveDriveSession(true);
    if (!session) return false;

    const confirmed = window.confirm(`Move "${item.name}" to Drive Trash? You can restore it later from the Drive Trash view.`);
    if (!confirmed) return false;

    this.busyFileId = item.id;
    this.syncStatus = 'syncing';
    this.emitChange();

    try {
      const { res } = await this.authorizedDriveFetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(item.id)}?supportsAllDrives=true`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ trashed: true })
        },
        true
      );

      if (!res.ok) {
        throw new DriveApiError(res.status, 'Failed to move item to Drive Trash.');
      }

      notifications.add('Google Drive', `Moved "${item.name}" to Drive Trash.`, 'success', { appId: 'files' });
      this.folderCache.clear();
      this.syncStatus = 'synced';
      this.lastSyncedAt = Date.now();
      await this.refreshCurrent();
      if (this.viewMode === 'trash') {
        await this.loadTrash({ force: true });
      }
      return true;
    } catch (err: any) {
      this.syncStatus = 'failed';
      this.error = this.handleDriveError(err, session.email);
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return false;
    } finally {
      this.busyFileId = null;
      this.emitChange();
    }
  }

  public async restoreFromTrash(item: DriveFileItem): Promise<boolean> {
    const session = await this.resolveDriveSession(true);
    if (!session) return false;

    this.busyFileId = item.id;
    this.syncStatus = 'syncing';
    this.emitChange();

    try {
      const { res } = await this.authorizedDriveFetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(item.id)}?supportsAllDrives=true`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ trashed: false })
        },
        true
      );

      if (!res.ok) {
        throw new DriveApiError(res.status, 'Failed to restore item from Drive Trash.');
      }

      notifications.add('Google Drive', `Restored "${item.name}" from Drive Trash.`, 'success', { appId: 'files' });
      this.folderCache.clear();
      this.syncStatus = 'synced';
      this.lastSyncedAt = Date.now();
      await this.loadTrash({ force: true });
      await this.refreshCurrent();
      return true;
    } catch (err: any) {
      this.syncStatus = 'failed';
      this.error = this.handleDriveError(err, session.email);
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return false;
    } finally {
      this.busyFileId = null;
      this.emitChange();
    }
  }

  public async permanentlyDeleteFromTrash(item: DriveFileItem): Promise<boolean> {
    const session = await this.resolveDriveSession(true);
    if (!session) return false;

    const confirmed = window.confirm(`Permanently delete "${item.name}"? This action cannot be undone and will remove the item from Google Drive forever.`);
    if (!confirmed) return false;

    this.busyFileId = item.id;
    this.syncStatus = 'syncing';
    this.emitChange();

    try {
      const { res } = await this.authorizedDriveFetch(
        `${DRIVE_API_BASE}/files/${encodeURIComponent(item.id)}?supportsAllDrives=true`,
        {
          method: 'DELETE'
        },
        true
      );

      if (!res.ok) {
        throw new DriveApiError(res.status, 'Failed to permanently delete item.');
      }

      notifications.add('Google Drive', `Permanently deleted "${item.name}".`, 'success', { appId: 'files' });
      this.syncStatus = 'synced';
      this.lastSyncedAt = Date.now();
      await this.loadTrash({ force: true });
      return true;
    } catch (err: any) {
      this.syncStatus = 'failed';
      this.error = this.handleDriveError(err, session.email);
      notifications.add('Google Drive', this.error, 'warning', { appId: 'files' });
      return false;
    } finally {
      this.busyFileId = null;
      this.emitChange();
    }
  }
}

export const driveService = new GoogleDriveService();
