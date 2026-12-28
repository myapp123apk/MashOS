// MashOS Mail & Drive — Client-Side Google OAuth Token Manager
// Uses Google Identity Services (GIS) token flow with the project's Web OAuth Client ID.
// Preserves the user's primary MashOS Firebase Auth session completely untouched.
// Tokens are held in memory for fast API calls and persisted encrypted (AES-256-GCM)
// per authenticated user in Firestore via googleConnectionStore.ts.

import firebaseAppletConfig from '../../../firebase-applet-config.json';
import { clearGoogleConnectionCryptoCache } from './googleConnectionStore.ts';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  DRIVE_SCOPE,
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile'
];

export const GMAIL_SCOPES = GOOGLE_WORKSPACE_SCOPES;

export interface CachedTokenEntry {
  accessToken: string;
  expiresAt: number;
  scope: string;
}

interface GisTokenResponse {
  access_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface GisTokenClient {
  requestAccessToken: (overrideConfig?: { prompt?: string; login_hint?: string }) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            callback: (resp: GisTokenResponse) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => GisTokenClient;
          revoke?: (token: string, callback?: () => void) => void;
        };
      };
    };
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const OAUTH_CLIENT_ID = String((firebaseAppletConfig as any)?.oAuthClientId || '').trim();
const TOKEN_EXPIRY_SKEW_MS = 30_000;
const DEFAULT_PROACTIVE_THRESHOLD_MS = 300_000; // 5 minutes
const SILENT_FAILURE_COOLDOWN_MS = 60_000;

const tokenCache = new Map<string, CachedTokenEntry>();
const inflightSilentRefreshes = new Map<string, Promise<CachedTokenEntry | null>>();
const silentCooldownUntil = new Map<string, number>();
const tokenUpdateListeners = new Set<(email: string, entry: CachedTokenEntry) => void>();
let gisLoadPromise: Promise<void> | null = null;

function ensureGisScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.reject(new Error('Browser environment required.'));
  if (window.google?.accounts?.oauth2?.initTokenClient) return Promise.resolve();
  if (gisLoadPromise) return gisLoadPromise;

  gisLoadPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector(`script[src="${GIS_SCRIPT_URL}"]`) as HTMLScriptElement | null;
    if (existing) {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve();
        return;
      }
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => {
        gisLoadPromise = null;
        reject(new Error('Unable to load Google sign-in script. Check your network connection or content blockers.'));
      }, { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = GIS_SCRIPT_URL;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.oauth2?.initTokenClient) {
        resolve();
      } else {
        gisLoadPromise = null;
        reject(new Error('Google sign-in client failed to initialize.'));
      }
    };
    script.onerror = () => {
      gisLoadPromise = null;
      reject(new Error('Unable to load Google sign-in script. Check your network connection or content blockers.'));
    };
    document.head.appendChild(script);
  });

  return gisLoadPromise;
}

export function isGmailOAuthConfigured(): boolean {
  return Boolean(OAUTH_CLIENT_ID && OAUTH_CLIENT_ID.endsWith('.apps.googleusercontent.com'));
}

function getValidEntry(email: string): CachedTokenEntry | null {
  const key = email.toLowerCase().trim();
  if (!key) return null;
  const entry = tokenCache.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt - TOKEN_EXPIRY_SKEW_MS) {
    tokenCache.delete(key);
    return null;
  }
  return entry;
}

export function hasDriveScope(scopeStr: string): boolean {
  if (!scopeStr) return false;
  const granted = new Set(scopeStr.split(/\s+/).map((s) => s.trim()).filter(Boolean));
  return granted.has(DRIVE_SCOPE) || granted.has('https://www.googleapis.com/auth/drive.readonly') || granted.has('https://www.googleapis.com/auth/drive.file');
}

export function hasDriveWriteScope(scopeStr: string): boolean {
  if (!scopeStr) return false;
  const granted = new Set(scopeStr.split(/\s+/).map((s) => s.trim()).filter(Boolean));
  return granted.has(DRIVE_SCOPE) || granted.has('https://www.googleapis.com/auth/drive.file');
}

export function getCachedGmailEntry(email: string): CachedTokenEntry | null {
  return getValidEntry(email);
}

export function isGmailTokenExpiringSoon(email: string, thresholdMs = DEFAULT_PROACTIVE_THRESHOLD_MS): boolean {
  const entry = getValidEntry(email);
  if (!entry) return true;
  return Date.now() >= entry.expiresAt - Math.max(TOKEN_EXPIRY_SKEW_MS, thresholdMs);
}

export function getCachedGmailToken(email: string): string | null {
  return getValidEntry(email)?.accessToken || null;
}

export function getCachedDriveToken(email: string): string | null {
  const entry = getValidEntry(email);
  if (!entry) return null;
  if (!hasDriveScope(entry.scope)) return null;
  return entry.accessToken;
}

export function getAnyCachedDriveSession(): { email: string; accessToken: string } | null {
  const now = Date.now();
  for (const [email, entry] of tokenCache.entries()) {
    if (now >= entry.expiresAt - TOKEN_EXPIRY_SKEW_MS) {
      tokenCache.delete(email);
      continue;
    }
    if (hasDriveScope(entry.scope)) {
      return { email, accessToken: entry.accessToken };
    }
  }
  return null;
}

export function storeGmailToken(email: string, accessToken: string, expiresInSec = 3500, scope = ''): CachedTokenEntry | null {
  const expiresAt = Date.now() + Math.max(60, expiresInSec) * 1000;
  return storeGmailTokenAt(email, accessToken, expiresAt, scope);
}

export function storeGmailTokenAt(
  email: string,
  accessToken: string,
  expiresAtMs: number,
  scope = ''
): CachedTokenEntry | null {
  const key = email.toLowerCase().trim();
  if (!key || !accessToken) return null;
  if (Date.now() >= expiresAtMs - TOKEN_EXPIRY_SKEW_MS) {
    return null;
  }
  const entry: CachedTokenEntry = {
    accessToken,
    expiresAt: Math.round(expiresAtMs),
    scope: scope || GMAIL_SCOPES.join(' ')
  };
  tokenCache.set(key, entry);
  silentCooldownUntil.delete(key);
  return entry;
}

export function clearGmailToken(email: string) {
  const key = email.toLowerCase().trim();
  tokenCache.delete(key);
}

export function clearAllGmailTokens() {
  tokenCache.clear();
  inflightSilentRefreshes.clear();
  silentCooldownUntil.clear();
}

export function onGmailTokenUpdated(
  listener: (email: string, entry: CachedTokenEntry) => void
): () => void {
  tokenUpdateListeners.add(listener);
  return () => tokenUpdateListeners.delete(listener);
}

export function getConnectedGmailEmailsInMemory(): string[] {
  const now = Date.now();
  const valid: string[] = [];
  for (const [email, entry] of tokenCache.entries()) {
    if (now < entry.expiresAt - TOKEN_EXPIRY_SKEW_MS) {
      valid.push(email);
    } else {
      tokenCache.delete(email);
    }
  }
  return valid;
}

export async function requestGmailAccessToken(opts?: {
  loginHint?: string;
  silent?: boolean;
  forceConsent?: boolean;
}): Promise<{ accessToken: string; expiresIn: number; scope: string }> {
  if (!isGmailOAuthConfigured()) {
    throw new Error('Google OAuth Web Client ID is not configured in firebase-applet-config.json.');
  }

  await ensureGisScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('Google sign-in client is unavailable.');
  }

  const prompt = opts?.silent
    ? ''
    : opts?.forceConsent
      ? opts?.loginHint
        ? 'consent'
        : 'select_account consent'
      : opts?.loginHint
        ? ''
        : 'select_account';

  return new Promise((resolve, reject) => {
    let settled = false;
    let timeoutHandle: ReturnType<typeof setTimeout> | null = null;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      if (timeoutHandle) {
        clearTimeout(timeoutHandle);
        timeoutHandle = null;
      }
      fn();
    };

    if (opts?.silent) {
      timeoutHandle = setTimeout(() => {
        finish(() => reject(new Error('Silent Google session refresh timed out.')));
      }, 12_000);
    }

    const client = oauth2.initTokenClient({
      client_id: OAUTH_CLIENT_ID,
      scope: GMAIL_SCOPES.join(' '),
      callback: (resp: GisTokenResponse) => {
        if (resp?.error || !resp?.access_token) {
          const msg =
            resp?.error_description ||
            (resp?.error === 'access_denied'
              ? 'Permission was denied. Please approve Google access to continue.'
              : `Google sign-in returned an error (${resp?.error || 'no_token'}).`);
          finish(() => reject(new Error(msg)));
          return;
        }
        finish(() =>
          resolve({
            accessToken: resp.access_token!,
            expiresIn: Number(resp.expires_in || 3500),
            scope: String(resp.scope || GMAIL_SCOPES.join(' '))
          })
        );
      },
      error_callback: (err) => {
        const type = err?.type || 'unknown';
        const message =
          type === 'popup_closed'
            ? 'Google sign-in popup was closed before completing.'
            : type === 'popup_failed_to_open'
              ? 'Popup was blocked by the browser. Please allow popups for this site and try again.'
              : err?.message || 'Google sign-in failed.';
        finish(() => reject(new Error(message)));
      }
    });

    try {
      client.requestAccessToken({
        prompt,
        login_hint: opts?.loginHint || undefined
      });
    } catch (err: any) {
      finish(() => reject(new Error(err?.message || 'Unable to launch Google sign-in.')));
    }
  });
}

export async function refreshGmailTokenSilently(
  email: string,
  opts?: { ignoreCooldown?: boolean }
): Promise<CachedTokenEntry | null> {
  const key = email.toLowerCase().trim();
  if (!key || !isGmailOAuthConfigured() || typeof window === 'undefined') return null;

  const inflight = inflightSilentRefreshes.get(key);
  if (inflight) return inflight;

  if (!opts?.ignoreCooldown) {
    const cooldown = silentCooldownUntil.get(key) || 0;
    if (Date.now() < cooldown) {
      return null;
    }
  }

  const p = (async () => {
    try {
      const res = await requestGmailAccessToken({ loginHint: key, silent: true });
      const stored = storeGmailToken(key, res.accessToken, res.expiresIn, res.scope);
      if (stored) {
        for (const listener of tokenUpdateListeners) {
          try {
            listener(key, stored);
          } catch { /* ignore */ }
        }
      }
      return stored;
    } catch {
      silentCooldownUntil.set(key, Date.now() + SILENT_FAILURE_COOLDOWN_MS);
      return null;
    } finally {
      inflightSilentRefreshes.delete(key);
    }
  })();

  inflightSilentRefreshes.set(key, p);
  return p;
}

export async function ensureFreshGmailToken(
  email: string,
  opts?: { ignoreCooldown?: boolean; minRemainingMs?: number }
): Promise<CachedTokenEntry | null> {
  const key = email.toLowerCase().trim();
  if (!key) return null;
  const existing = getValidEntry(key);
  const minRemaining = opts?.minRemainingMs ?? 60_000;
  if (existing && existing.expiresAt - Date.now() > minRemaining) {
    return existing;
  }
  const refreshed = await refreshGmailTokenSilently(key, { ignoreCooldown: opts?.ignoreCooldown });
  return refreshed || existing;
}

export async function revokeGmailToken(email: string): Promise<void> {
  const key = email.toLowerCase().trim();
  const entry = tokenCache.get(key);
  tokenCache.delete(key);
  inflightSilentRefreshes.delete(key);
  silentCooldownUntil.delete(key);
  if (!entry?.accessToken) return;
  try {
    await ensureGisScript();
    window.google?.accounts?.oauth2?.revoke?.(entry.accessToken);
  } catch {
    // Ignore revoke errors on disconnect
  }
}

// Automatically wipe all in-memory OAuth tokens and crypto keys when user signs out of MashOS
if (typeof window !== 'undefined') {
  window.addEventListener('mashos_before_logout', () => {
    clearAllGmailTokens();
    clearGoogleConnectionCryptoCache();
  });
}
