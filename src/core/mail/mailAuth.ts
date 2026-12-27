// MashOS Mail — Client-Side Google OAuth Token Manager (In-Memory Only)
// Uses Google Identity Services (GIS) popup token flow with the project's existing Web OAuth Client ID.
// Preserves the user's primary MashOS Firebase Auth session completely untouched.
// Access tokens are NEVER stored in localStorage, sessionStorage, or Firestore.

import firebaseAppletConfig from '../../../firebase-applet-config.json';

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive';

export const GOOGLE_WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.modify',
  DRIVE_SCOPE,
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile'
];

export const GMAIL_SCOPES = GOOGLE_WORKSPACE_SCOPES;

interface CachedTokenEntry {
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

const tokenCache = new Map<string, CachedTokenEntry>();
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
  if (Date.now() >= entry.expiresAt - 30_000) {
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
    if (now >= entry.expiresAt - 30_000) {
      tokenCache.delete(email);
      continue;
    }
    if (hasDriveScope(entry.scope)) {
      return { email, accessToken: entry.accessToken };
    }
  }
  return null;
}

export function storeGmailToken(email: string, accessToken: string, expiresInSec = 3500, scope = '') {
  const key = email.toLowerCase().trim();
  if (!key || !accessToken) return;
  tokenCache.set(key, {
    accessToken,
    expiresAt: Date.now() + Math.max(60, expiresInSec) * 1000,
    scope
  });
}

export function clearGmailToken(email: string) {
  tokenCache.delete(email.toLowerCase().trim());
}

export function clearAllGmailTokens() {
  tokenCache.clear();
}

export function getConnectedGmailEmailsInMemory(): string[] {
  const now = Date.now();
  const valid: string[] = [];
  for (const [email, entry] of tokenCache.entries()) {
    if (now < entry.expiresAt - 30_000) {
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
}): Promise<{ accessToken: string; expiresIn: number; scope: string }> {
  if (!isGmailOAuthConfigured()) {
    throw new Error('Google OAuth Web Client ID is not configured in firebase-applet-config.json.');
  }

  await ensureGisScript();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2?.initTokenClient) {
    throw new Error('Google sign-in client is unavailable.');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      fn();
    };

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
        prompt: opts?.silent ? '' : opts?.loginHint ? 'consent' : 'select_account consent',
        login_hint: opts?.loginHint || undefined
      });
    } catch (err: any) {
      finish(() => reject(new Error(err?.message || 'Unable to launch Google sign-in popup.')));
    }
  });
}

export async function revokeGmailToken(email: string): Promise<void> {
  const key = email.toLowerCase().trim();
  const entry = tokenCache.get(key);
  tokenCache.delete(key);
  if (!entry?.accessToken) return;
  try {
    await ensureGisScript();
    window.google?.accounts?.oauth2?.revoke?.(entry.accessToken);
  } catch {
    // Ignore revoke errors on disconnect
  }
}

// Automatically wipe all in-memory OAuth tokens when user signs out of MashOS
if (typeof window !== 'undefined') {
  window.addEventListener('mashos_before_logout', () => {
    clearAllGmailTokens();
  });
}
