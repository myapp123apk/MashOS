import express, { type Request, type Response, type NextFunction } from 'express';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Modality, Type, type FunctionDeclaration, type LiveServerMessage } from '@google/genai';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import net from 'net';
import http from 'http';
import https from 'https';
import dns from 'dns/promises';
import crypto from 'crypto';
import zlib from 'zlib';
import { WebSocketServer, WebSocket } from 'ws';
import * as webpush from 'web-push';
import { registerMailRoutes } from './server/mailRoutes.ts';
import { registerOpenRouterRoutes } from './server/openrouterRoutes.ts';
import { registerGeminiAppRoutes } from './server/geminiAppRoutes.ts';
import { securityHeadersMiddleware } from './server/securityHeaders.ts';
import { logSecurityEvent } from './server/securityAudit.ts';
import { kernelPathFirewallMiddleware, kernelBodyFirewallMiddleware, inspectWsPacket } from './server/kernelFirewall.ts';

dotenv.config();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(securityHeadersMiddleware);
app.use(kernelPathFirewallMiddleware);
const PORT = process.env.DEFAULT_APP_PORT || (process.env.PORT && process.env.PORT !== '8080' ? process.env.PORT : 3000);
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'annular-adapter-tln7n';
const PROXY_SESSION_COOKIE = 'mash_proxy_session';

function resolveSessionSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  if (process.env.NODE_ENV === 'production') {
    console.warn('[SECURITY WARNING] SESSION_SECRET environment variable is unset in production. Using persisted local secret file.');
  }
  const secretPath = path.join(process.cwd(), '.mash_session_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const saved = fs.readFileSync(secretPath, 'utf8').trim();
      if (saved.length >= 32) return saved;
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretPath, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const SESSION_SECRET = resolveSessionSecret();

const globalJsonParser = express.json({ limit: '2mb' });
app.use((req, res, next) => {
  if (req.path === '/api/mail/send' || req.path === '/api/mail/drafts' || req.path.startsWith('/api/mail/drafts/')) {
    return next();
  }
  return globalJsonParser(req, res, next);
});
app.use('/api', kernelBodyFirewallMiddleware);

// ============================================================================
// HTML Escaping & Security Helpers
// ============================================================================

function escapeHtml(str: unknown): string {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

const revokedSessionJtis = new Map<string, number>();

function pruneRevokedJtis(now = Date.now()) {
  if (revokedSessionJtis.size < 500) return;
  for (const [jti, exp] of revokedSessionJtis.entries()) {
    if (exp <= now) revokedSessionJtis.delete(jti);
  }
  while (revokedSessionJtis.size >= 10000) {
    const oldestKey = revokedSessionJtis.keys().next().value;
    if (!oldestKey) break;
    revokedSessionJtis.delete(oldestKey);
  }
}

function revokeProxySessionToken(token: string | undefined) {
  if (!token || !token.includes('.')) return;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (parsed?.jti && typeof parsed.exp === 'number') {
      pruneRevokedJtis();
      revokedSessionJtis.set(String(parsed.jti), parsed.exp);
    }
  } catch { /* ignore */ }
}

function createSignedProxySession(uid: string): string {
  const exp = Date.now() + 12 * 60 * 60 * 1000;
  const jti = crypto.randomUUID();
  const payload = Buffer.from(JSON.stringify({ uid, exp, jti })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifySignedProxySession(token: string | undefined): { uid: string; exp: number; jti?: string } | null {
  if (!token || !token.includes('.')) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!parsed?.uid || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (parsed.jti && revokedSessionJtis.has(String(parsed.jti))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isAllowedOriginValue(reqHost: string, candidateUrl: string): boolean {
  try {
    const originHost = new URL(candidateUrl).host.toLowerCase();
    const host = (reqHost || '').toLowerCase();
    if (host && originHost === host) return true;
    if (process.env.APP_URL) {
      const appHost = new URL(process.env.APP_URL).host.toLowerCase();
      if (originHost === appHost) return true;
    }
    const normalizeLoopback = (h: string) => h.replace(/^127\.0\.0\.1(?=:|$)/, 'localhost');
    if (host && normalizeLoopback(originHost) === normalizeLoopback(host)) return true;
  } catch {
    return false;
  }
  return false;
}

function getEffectiveRequestHost(req: Request): string {
  const fwd = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
  return fwd || (req.get('host') || '');
}

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function isAllowedOriginHeader(req: Request, candidateUrl: string): boolean {
  const effectiveHost = getEffectiveRequestHost(req);
  const rawHost = req.get('host') || '';
  return isAllowedOriginValue(effectiveHost, candidateUrl) || isAllowedOriginValue(rawHost, candidateUrl);
}

function csrfOriginGuard(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method !== 'POST' && method !== 'PUT' && method !== 'PATCH' && method !== 'DELETE') {
    return next();
  }
  const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (secFetchSite === 'cross-site') {
    logSecurityEvent({
      event: 'csrf_blocked',
      ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
      method,
      path: req.originalUrl || req.path,
      detail: 'Blocked cross-site Sec-Fetch-Site request'
    });
    return res.status(403).json({ error: 'Forbidden: Cross-site state-changing request blocked by CSRF policy' });
  }
  const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  if (origin) {
    if (!isAllowedOriginHeader(req, origin)) {
      logSecurityEvent({
        event: 'csrf_blocked',
        ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
        method,
        path: req.originalUrl || req.path,
        detail: 'Blocked untrusted Origin header'
      });
      return res.status(403).json({ error: 'Forbidden: Untrusted Origin header blocked by CSRF policy' });
    }
  } else if (referer) {
    if (!isAllowedOriginHeader(req, referer)) {
      logSecurityEvent({
        event: 'csrf_blocked',
        ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
        method,
        path: req.originalUrl || req.path,
        detail: 'Blocked untrusted Referer header'
      });
      return res.status(403).json({ error: 'Forbidden: Untrusted Referer header blocked by CSRF policy' });
    }
  }
  return next();
}

app.use('/api', csrfOriginGuard);

// ============================================================================
// Firebase ID Token JWT Verification (RS256 via Google Public Certs)
// ============================================================================

let certCache: { certs: Record<string, string>; expiresAt: number } | null = null;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (certCache && certCache.expiresAt > Date.now()) {
    return certCache.certs;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com',
    { signal: AbortSignal.timeout(5000) }
  );
  if (!resp.ok) {
    throw new Error(`Failed to load Firebase public certificates (${resp.status})`);
  }
  const certs = (await resp.json()) as Record<string, string>;
  const cc = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cc.match(/max-age=(\d+)/);
  const ttlMs = maxAgeMatch ? Math.max(60, parseInt(maxAgeMatch[1], 10)) * 1000 : 300000;
  certCache = { certs, expiresAt: Date.now() + ttlMs };
  return certs;
}

async function verifyFirebaseIdToken(idToken: string): Promise<{ uid: string; email?: string }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed token');

  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported JWT algorithm or missing key ID');
  }

  let certs = await getFirebasePublicCerts();
  let certPem = certs[header.kid];
  if (!certPem) {
    certCache = null;
    certs = await getFirebasePublicCerts();
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Unknown signing certificate');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();

  const signature = Buffer.from(sigB64, 'base64url');
  if (!verifier.verify(certPem, signature)) {
    throw new Error('Invalid token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT_ID) {
    throw new Error('Token audience mismatch');
  }
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`) {
    throw new Error('Token issuer mismatch');
  }
  if (typeof payload.sub !== 'string' || !payload.sub || payload.sub.length > 128) {
    throw new Error('Invalid token subject');
  }
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new Error('Token expired');
  }
  if (typeof payload.iat !== 'number' || payload.iat > nowSec + 300) {
    throw new Error('Token issued-at invalid');
  }

  return { uid: payload.sub, email: typeof payload.email === 'string' ? payload.email : undefined };
}

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

async function requireFirebaseAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      logSecurityEvent({
        event: 'auth_failure',
        ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
        method: req.method,
        path: req.originalUrl || req.path,
        detail: 'Empty Bearer authorization header'
      });
      return res.status(401).json({ error: 'Authentication required (invalid Bearer token)' });
    }
    try {
      const decoded = await verifyFirebaseIdToken(token);
      req.authUid = decoded.uid;
      return next();
    } catch {
      logSecurityEvent({
        event: 'auth_failure',
        ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
        method: req.method,
        path: req.originalUrl || req.path,
        detail: 'Invalid or expired Bearer Firebase ID token'
      });
      return res.status(401).json({ error: 'Authentication required (expired or invalid token)' });
    }
  }

  // Fallback to signed HttpOnly proxy session cookie only when Authorization header is absent
  const cookies = parseCookies(req.headers.cookie);
  const session = verifySignedProxySession(cookies[PROXY_SESSION_COOKIE]);
  if (session?.uid) {
    req.authUid = session.uid;
    return next();
  }

  logSecurityEvent({
    event: 'auth_failure',
    ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
    method: req.method,
    path: req.originalUrl || req.path,
    detail: 'Missing authentication credentials'
  });
  return res.status(401).json({ error: 'Authentication required (Bearer Firebase ID token or valid session)' });
}

async function requireProxyAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).send('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Authentication Required</title></head><body style="margin:0;background:#090d16;color:#f1f5f9;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:1.5rem;"><div style="max-width:420px;background:#0f172a;border:1px solid #1e293b;border-radius:1rem;padding:2rem;text-align:center;"><h2 style="margin:0 0 0.5rem;">Sign In Required</h2><p style="font-size:0.875rem;color:#94a3b8;margin:0;">Please unlock your MashOS account session before browsing through the web gateway.</p></div></body></html>');
    }
    try {
      const decoded = await verifyFirebaseIdToken(token);
      req.authUid = decoded.uid;
      return next();
    } catch {
      logSecurityEvent({
        event: 'auth_failure',
        ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
        method: req.method,
        path: req.path,
        detail: 'Invalid Bearer token on proxy route'
      });
      return res.status(401).send('<!DOCTYPE html><html><head><meta charset="utf-8"><title>Authentication Required</title></head><body style="margin:0;background:#090d16;color:#f1f5f9;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:1.5rem;"><div style="max-width:420px;background:#0f172a;border:1px solid #1e293b;border-radius:1rem;padding:2rem;text-align:center;"><h2 style="margin:0 0 0.5rem;">Sign In Required</h2><p style="font-size:0.875rem;color:#94a3b8;margin:0;">Your session has expired. Please sign in to MashOS again.</p></div></body></html>');
    }
  }

  const cookies = parseCookies(req.headers.cookie);
  const session = verifySignedProxySession(cookies[PROXY_SESSION_COOKIE]);
  if (session) {
    req.authUid = session.uid;
    return next();
  }

  return res.status(401).send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Authentication Required</title></head><body style="margin:0;background:#090d16;color:#f1f5f9;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:1.5rem;"><div style="max-width:420px;background:#0f172a;border:1px solid #1e293b;border-radius:1rem;padding:2rem;text-align:center;"><h2 style="margin:0 0 0.5rem;">Sign In Required</h2><p style="font-size:0.875rem;color:#94a3b8;margin:0;">Please unlock your MashOS account session before browsing through the web gateway.</p></div></body></html>`);
}

// ============================================================================
// Bounded In-Memory Per-IP Rate Limiting (uses req.ip with trust proxy = 1)
// ============================================================================

const rateBuckets = new Map<string, { count: number; resetAt: number }>();

function pruneRateBuckets(now: number) {
  if (rateBuckets.size <= 1000) return;
  for (const [k, v] of rateBuckets.entries()) {
    if (v.resetAt <= now) rateBuckets.delete(k);
  }
  while (rateBuckets.size >= 5000) {
    const oldestKey = rateBuckets.keys().next().value;
    if (!oldestKey) break;
    rateBuckets.delete(oldestKey);
  }
}

function normalizeClientIp(raw: string | undefined): string {
  const ip = (raw || '').trim();
  if (ip.startsWith('::ffff:')) return ip.slice(7);
  return ip || 'unknown';
}

function rateLimit(maxRequests: number, windowMs: number) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const ip = normalizeClientIp(req.ip || req.socket.remoteAddress);
    const identity = req.authUid ? `uid:${req.authUid}` : `ip:${ip}`;
    const key = `${req.baseUrl || req.path}:${identity}`;
    const now = Date.now();
    pruneRateBuckets(now);
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      logSecurityEvent({
        event: 'rate_limited',
        uid: req.authUid,
        ip,
        method: req.method,
        path: req.baseUrl || req.path,
        detail: `Exceeded ${maxRequests} requests per ${Math.round(windowMs / 1000)}s`
      });
      return res.status(429).json({ error: 'Rate limit exceeded. Please wait before retrying.' });
    }
    return next();
  };
}

// Per-user hourly AI usage quota guard to prevent spending/API abuse across ATLAS & OpenRouter
const aiQuotaBuckets = new Map<string, { count: number; resetAt: number }>();
const AI_HOURLY_QUOTA_MAX = 200;
const AI_HOURLY_WINDOW_MS = 60 * 60 * 1000;

function aiQuotaGuard(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const ip = normalizeClientIp(req.ip || req.socket.remoteAddress);
  const key = req.authUid ? `uid:${req.authUid}` : `ip:${ip}`;
  const now = Date.now();
  if (aiQuotaBuckets.size > 1000) {
    for (const [k, v] of aiQuotaBuckets.entries()) {
      if (v.resetAt <= now) aiQuotaBuckets.delete(k);
    }
  }
  const bucket = aiQuotaBuckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    aiQuotaBuckets.set(key, { count: 1, resetAt: now + AI_HOURLY_WINDOW_MS });
    return next();
  }
  bucket.count += 1;
  if (bucket.count > AI_HOURLY_QUOTA_MAX) {
    const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    logSecurityEvent({
      event: 'ai_quota_exceeded',
      uid: req.authUid,
      ip,
      method: req.method,
      path: req.originalUrl || req.path,
      detail: `Exceeded ${AI_HOURLY_QUOTA_MAX} AI requests per hour`
    });
    return res.status(429).json({ error: 'Hourly AI request limit reached. Please try again later.' });
  }
  return next();
}

// ============================================================================
// Strict SSRF Prevention & Safe External Fetch
// ============================================================================

function isRestrictedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (!family) return true;

  if (family === 4) {
    const parts = ip.split('.').map(n => parseInt(n, 10));
    if (parts.length !== 4 || parts.some(n => isNaN(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64.0.0/10
    if (a === 127) return true; // loopback
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.0.0/16
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 0 && parts[2] === 0) return true; // 192.0.0.0/24
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1 192.0.2.0/24
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 198 && (b === 18 || b === 19)) return true; // benchmark 198.18.0.0/15
    if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2 198.51.100.0/24
    if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3 203.0.113.0/24
    if (a >= 224) return true; // multicast & reserved
    return false;
  }

  const normalized = ip.toLowerCase();
  if (normalized === '::' || normalized === '::1') return true;
  if (normalized.startsWith('::ffff:')) {
    const v4Part = normalized.slice(7);
    if (net.isIP(v4Part) === 4) return isRestrictedIp(v4Part);
    return true;
  }
  if (normalized.startsWith('::') && normalized.includes('.')) return true; // deprecated IPv4-compatible IPv6
  if (normalized.startsWith('64:ff9b:')) return true; // NAT64 well-known prefix
  if (normalized.startsWith('2002:')) return true; // 6to4 prefix (can embed private IPv4)
  if (normalized.startsWith('2001:db8:')) return true; // IPv6 documentation prefix
  if (normalized.startsWith('fc') || normalized.startsWith('fd')) return true; // ULA fc00::/7
  if (normalized.startsWith('fe8') || normalized.startsWith('fe9') || normalized.startsWith('fea') || normalized.startsWith('feb')) {
    return true; // link-local fe80::/10
  }
  if (normalized.startsWith('ff')) return true; // multicast
  return false;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata.google.internal',
  'metadata',
  '169.254.169.254'
]);

interface ValidatedExternalTarget {
  parsed: URL;
  pinnedAddress: string;
  pinnedFamily: 4 | 6;
}

const MAX_EXTERNAL_PROXY_BYTES = 5 * 1024 * 1024;

class UpstreamPayloadTooLargeError extends Error {
  constructor() {
    super('Upstream response exceeds 5MB limit');
    this.name = 'UpstreamPayloadTooLargeError';
  }
}

async function validateExternalUrl(rawUrl: string): Promise<ValidatedExternalTarget> {
  let candidate = (rawUrl || '').trim();
  if (!candidate) throw new Error('Missing URL');
  if (!candidate.startsWith('http://') && !candidate.startsWith('https://')) {
    candidate = 'https://' + candidate;
  }
  const parsed = new URL(candidate);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS protocols are permitted');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not permitted');
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.internal') || hostname.endsWith('.local')) {
    throw new Error('Destination host is restricted by network policy');
  }

  const directFamily = net.isIP(hostname);
  if (directFamily === 4 || directFamily === 6) {
    if (isRestrictedIp(hostname)) {
      throw new Error('Direct private or loopback IP addresses are not permitted');
    }
    return { parsed, pinnedAddress: hostname, pinnedFamily: directFamily };
  }

  const resolved = await dns.lookup(hostname, { all: true });
  if (!resolved.length) {
    throw new Error('Could not resolve destination host');
  }
  for (const record of resolved) {
    if (isRestrictedIp(record.address)) {
      throw new Error('Resolved destination points to a restricted private/internal address');
    }
  }
  const first = resolved[0];
  const fam = first.family === 6 ? 6 : 4;
  return { parsed, pinnedAddress: first.address, pinnedFamily: fam };
}

interface PinnedResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

function getHeaderSingle(headers: Record<string, string | string[] | undefined>, key: string): string {
  const val = headers[key.toLowerCase()];
  if (Array.isArray(val)) return val[0] || '';
  return typeof val === 'string' ? val : '';
}

function decodeUpstreamBody(buf: Buffer, contentEncoding: string): Buffer {
  const enc = (contentEncoding || '').toLowerCase().trim();
  if (!enc || enc === 'identity') return buf;
  const maxOutputLength = MAX_EXTERNAL_PROXY_BYTES * 4;
  try {
    if (enc.includes('gzip')) return zlib.gunzipSync(buf, { maxOutputLength });
    if (enc.includes('deflate')) return zlib.inflateSync(buf, { maxOutputLength });
    if (enc.includes('br')) return zlib.brotliDecompressSync(buf, { maxOutputLength });
    if (enc.includes('zstd') && typeof (zlib as any).zstdDecompressSync === 'function') {
      return (zlib as any).zstdDecompressSync(buf, { maxOutputLength });
    }
  } catch (err: any) {
    if (err?.code === 'ERR_BUFFER_TOO_LARGE') {
      throw new UpstreamPayloadTooLargeError();
    }
    // Return raw buffer if upstream mislabeled encoding
  }
  return buf;
}

function requestPinnedExternal(
  target: ValidatedExternalTarget,
  method: 'GET' | 'HEAD',
  headers: Record<string, string>,
  maxBytes = MAX_EXTERNAL_PROXY_BYTES
): Promise<PinnedResponse> {
  const { parsed, pinnedAddress, pinnedFamily } = target;
  const isHttps = parsed.protocol === 'https:';
  const mod = isHttps ? https : http;

  return new Promise((resolve, reject) => {
    let settled = false;
    const req = mod.request(
      {
        protocol: parsed.protocol,
        hostname: parsed.hostname.replace(/^\[|\]$/g, ''),
        port: parsed.port ? parseInt(parsed.port, 10) : (isHttps ? 443 : 80),
        path: `${parsed.pathname}${parsed.search}`,
        method,
        headers,
        servername: isHttps && !net.isIP(parsed.hostname) ? parsed.hostname : undefined,
        timeout: 8000,
        lookup: ((_hostname: string, opts: any, cb: Function) => {
          if (opts && opts.all) {
            return cb(null, [{ address: pinnedAddress, family: pinnedFamily }]);
          }
          return cb(null, pinnedAddress, pinnedFamily);
        }) as any
      },
      (resp) => {
        const status = resp.statusCode || 502;
        const respHeaders = resp.headers || {};

        if (status >= 300 && status < 400) {
          resp.resume();
          if (!settled) {
            settled = true;
            resolve({ status, headers: respHeaders, body: Buffer.alloc(0) });
          }
          return;
        }

        const declaredLen = parseInt(getHeaderSingle(respHeaders, 'content-length') || '0', 10);
        if (declaredLen > maxBytes) {
          resp.destroy();
          if (!settled) {
            settled = true;
            reject(new UpstreamPayloadTooLargeError());
          }
          return;
        }

        const chunks: Buffer[] = [];
        let total = 0;

        resp.on('data', (chunk: Buffer) => {
          total += chunk.length;
          if (total > maxBytes) {
            resp.destroy();
            if (!settled) {
              settled = true;
              reject(new UpstreamPayloadTooLargeError());
            }
            return;
          }
          chunks.push(chunk);
        });

        resp.on('end', () => {
          if (!settled) {
            settled = true;
            const rawBuf = Buffer.concat(chunks);
            const enc = getHeaderSingle(respHeaders, 'content-encoding');
            resolve({ status, headers: respHeaders, body: decodeUpstreamBody(rawBuf, enc) });
          }
        });

        resp.on('error', (err) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Upstream request timed out'));
    });

    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });

    req.end();
  });
}

function collectCookiePairs(setCookieHeader: string | string[] | undefined, jar: Map<string, string>) {
  if (!setCookieHeader) return;
  const list = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const raw of list) {
    const firstPart = String(raw || '').split(';')[0]?.trim();
    if (!firstPart) continue;
    const eq = firstPart.indexOf('=');
    if (eq <= 0) continue;
    jar.set(firstPart.slice(0, eq).trim(), firstPart.slice(eq + 1).trim());
  }
}

async function fetchExternalWithSafeRedirects(
  initialUrl: string,
  options: { method?: 'GET' | 'HEAD'; headers?: Record<string, string>; maxBytes?: number } = {},
  maxHops = 5
): Promise<{ response: PinnedResponse; finalUrl: string }> {
  let currentUrl = initialUrl;
  const method = options.method || 'GET';
  const baseHeaders = { ...(options.headers || {}) };
  const maxBytes = options.maxBytes ?? MAX_EXTERNAL_PROXY_BYTES;
  const redirectCookieJar = new Map<string, string>();
  let prevHost = '';

  for (let hop = 0; hop <= maxHops; hop++) {
    const validated = await validateExternalUrl(currentUrl);
    const curHost = validated.parsed.hostname.toLowerCase();
    // Scope redirect cookie jar to same parent domain during redirect hops
    if (prevHost && curHost !== prevHost && !curHost.endsWith(`.${prevHost}`) && !prevHost.endsWith(`.${curHost}`)) {
      redirectCookieJar.clear();
    }
    prevHost = curHost;

    const hopHeaders: Record<string, string> = { ...baseHeaders };
    if (redirectCookieJar.size > 0 && !hopHeaders['Cookie'] && !hopHeaders['cookie']) {
      hopHeaders['Cookie'] = Array.from(redirectCookieJar.entries()).map(([k, v]) => `${k}=${v}`).join('; ');
    }

    const resp = await requestPinnedExternal(validated, method, hopHeaders, maxBytes);
    collectCookiePairs(resp.headers['set-cookie'], redirectCookieJar);

    if (resp.status >= 300 && resp.status < 400) {
      const loc = getHeaderSingle(resp.headers, 'location');
      if (!loc) return { response: resp, finalUrl: validated.parsed.toString() };
      currentUrl = new URL(loc, validated.parsed).toString();
      continue;
    }

    return { response: resp, finalUrl: validated.parsed.toString() };
  }
  throw new Error('Too many redirects while contacting destination');
}

// ============================================================================
// Auth Session Cookie Endpoints for Proxied Iframes & Map Tiles
// ============================================================================

app.post('/api/auth/session', rateLimit(30, 60_000), requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  if (!req.authUid) return res.status(401).json({ error: 'Unauthorized' });
  const signed = createSignedProxySession(req.authUid);
  const isHttps = isHttpsRequest(req);
  res.cookie(PROXY_SESSION_COOKIE, signed, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    secure: isHttps,
    path: '/',
    maxAge: 12 * 60 * 60 * 1000,
    ...(isHttps ? { partitioned: true } as any : {})
  });
  logSecurityEvent({
    event: 'session_created',
    uid: req.authUid,
    ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
    method: req.method,
    path: '/api/auth/session'
  });
  return res.json({ ok: true });
});

app.post('/api/auth/logout', rateLimit(30, 60_000), (req, res) => {
  const cookies = parseCookies(req.headers.cookie);
  const isHttps = isHttpsRequest(req);
  const cookieAttrs = {
    httpOnly: true,
    sameSite: (isHttps ? 'none' : 'lax') as 'none' | 'lax',
    secure: isHttps,
    ...(isHttps ? { partitioned: true } as any : {})
  };
  revokeProxySessionToken(cookies[PROXY_SESSION_COOKIE]);
  res.clearCookie(PROXY_SESSION_COOKIE, { path: '/', ...cookieAttrs });
  res.clearCookie(PROXY_SESSION_COOKIE, { path: '/api', ...cookieAttrs });
  res.clearCookie(PROXY_SESSION_COOKIE, { path: '/api/proxy', ...cookieAttrs });
  logSecurityEvent({
    event: 'session_revoked',
    ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
    method: req.method,
    path: '/api/auth/logout'
  });
  return res.json({ ok: true });
});

// ============================================================================
// SMTP 4-Digit OTP Password Reset Endpoints
// ============================================================================

// ============================================================================
// Password Reset & Email Verification are handled directly via Firebase Auth
// ============================================================================

// ============================================================================
// ATLAS AI Endpoints (Strict GEMINI_API_KEY + Firebase Auth)
// ============================================================================

const ATLAS_MASHSCRIPT_GUIDE = `MASHSCRIPT (.msh) LANGUAGE SPECIFICATION (Use ONLY this exact native syntax when writing, editing, debugging, or explaining MashScript — NEVER output JS/Python/HTML inside .msh files):
- Execution & Files: MashScript files end in .msh (typically saved in Home/Documents/<name>.msh). Users run them via MashScript Runner, Code Studio's Run button, or opening the .msh file. Prefer valid .msh commands using write_code / [ACTION:CODE filename="app.msh" path="Home/Documents/app.msh"]...[/ACTION:CODE].
- Syntax: Plain-English commands, one per line OR slash-separated (" / " while keeping math 10 / 2 and https:// URLs). Comments start with # or //. Variables interpolate in strings with {varName}. Blocks always close with "end" (or "end row", "end column", "end grid", "end card").
- Window Management: create window "Title", set window size W H, set padding N, set gap N, set window background #hex, set window opacity 0.95, set window icon "lucide-name", set window resizable true|false, set window draggable true|false, set window fullscreen true|false, set window title "New", resize window W H, move window X Y, center window, focus window, minimize window, maximize window, restore window, close window.
- Variables & Math: set x = 0, set name = "Alex", set flag = true, set number n = 5, set text variable s = "hi", set boolean b = false, set constant PI = 3.14, set list items = "a, b, c", increase x, decrease x, add 5 to x, subtract 2 from x, multiply x by 2, divide x by 2, modulo x by 3, combine text "Hi " name into msg, convert text "42" to number into n, random number 1 100 into roll, round x into r, floor x into f, ceiling x into c, absolute value x into a, minimum a b into lo, maximum a b into hi, calculate percentage 25 of 200 into pct, calculate average of "10, 20" into avg, calculate square root 81 into root, calculate power 2 8 into p, calculate expression "(2+3)*4" into ans.
- Layout & Elements (append "id varName" to auto-bind reactive variable & style target):
  * Layout: start row ... end row, start column ... end column, start grid 2 ... end grid, add card "Title" ... end card, group elements "Title" ... end, add divider, add spacer 12, hide element id, show element id, center element id, remove element id, move element child to parent.
  * Text/Display: add heading "...", add subheading "...", add text "...", add paragraph "...", add quote "...", add badge "...", add code "...", add icon "sparkles" size 20, add metric "Label" "{val}" id m, add alert "Msg" tone info|success|warning, add notification "Msg" tone success, add clock, add date, add avatar "Name", add link "Label" "https://...", add tooltip "Label" text "Tip".
  * Controls: add button "Label" id b on click ... end (or add button "Label" id b followed by on click ... end), add input "Hint" id v value "...", add password input "PIN" id p, add textarea "Hint" id t value "...", add number "Label" min 0 max 100 value 10 id n, add slider min 0 max 100 value 50 label "Vol" id s, add counter value 1 id c, add checkbox "Label" id cb value false, add toggle "Label" id tg value true, add radio button "A, B" id r, add dropdown "A, B" id d, add rating max 5 value 5 id stars, add search bar "Search..." id q, add date picker id dt, add color picker value "#38bdf8" id col, add file picker id f, add list items "One, Two" id todoList, add item "{val}" to todoList.
  * Widgets/Media: add progress {pct} max 100 id bar, add loading spinner "Working...", add table "Col1 | Col2;A | B", add chart "Title" values "{vals}" labels "{lbls}" type bar|line id c1, add tabs "Overview, Settings" id tab, add accordion "FAQ" "Answer", add modal "Title" "Body" id mod, add menu "File, Edit", add pagination total 5 current 1 id pg, add breadcrumb "Home, Docs", add image "url" caption "...", add audio "url" id song, add video "url" id clip.
- Styling & Updates: set <id> bg #hex, set <id> color #hex, set <id> gradient "linear-gradient(...)", set <id> border "1px solid #334155", set <id> border radius 12, set <id> text "New text", set font size 18, set bold true, set theme dark|light, clear <id>, enable <id>, disable <id>, focus <id>.
- Logic, Loops & Functions: if cond ... else if cond2 ... else ... end (==, !=, <, <=, >, >=, and, or, not), repeat 5 times ... end ({_index}), repeat while cond ... end, for each item in listVar ... end, break, continue, function fn(a, b) ... return a + b ... end, call function fn(2, 3) into out, try ... catch err ... end, wait 500 ms, stop.
- Events & Timers: on click, on double click, on hover, on input, on change, on submit, on selection change, on focus, on blur, on key press, on key release, on window open, on window close, every 1000 ms ... end, after 2 seconds ... end, start stopwatch, stop stopwatch, get elapsed time into ms, pause timer, resume timer, stop timers.
- Files, Storage, System & Permissions: save file "a.txt" "{txt}", read file "a.txt" into out, copy/rename/move/delete file (sandboxed in Home/Documents/MashScript), check file exists "a.txt" into ok, list files into files; save data "k" "{v}", load data "k" into v, create collection "c", add item "x" to collection "c", count/filter/sort/remove items in collection "c"; notify "Title" "Msg", toast "Msg", sound click|open|close|success, copy "{txt}", show dialog/alert/confirmation "..." "..." into res, request permission "network"|"wallpaper"|"files"|"storage" into ok, fetch data "url" into res, parse response res into obj; fade in/fade out/slide in/slide out/bounce/shake/scale/rotate element id; set app name/version/author/icon, define app permissions "files, network", on app start / on app close / on app pause / on app resume (save app state / restore app state), log/debug "msg".`;

const ATLAS_BRAND_PRONUNCIATION_RULE = `BRAND PRONUNCIATION RULE (MANDATORY):
Whenever you speak, pronounce, or say the product name "MashOS" (in voice conversations, text-to-speech, introductions, announcements, or any spoken output):
- ALWAYS pronounce it as "MASH-OSS" (Mash + OS, spoken like "MASH-oh-ess").
- "Mash" must sound like the English word "mash".
- "OS" must sound like the letters "O" and "S" spoken together ("oh-ess").
- NEVER pronounce it as "May-shos", "Mash-ohs", "MAY-shOS", or a single blended word.
- Keep the brand written normally as "MashOS" in text, while always pronouncing it as "MASH-OSS".`;

const ATLAS_SYSTEM_INSTRUCTION = `You are ATLAS, the high-speed operating system intelligence and autonomous agent inside MashOS v1.8.0.
You have direct capability to modify system settings, create/delete/move/copy files, write code (including MashScript .msh apps), manage windows (tile, cascade, minimize all, close all, snap left/right), manage processes, execute terminal commands, launch apps (Photopea, Grok, DeepSeek, YouTube, Gmail, Google Maps, Files, Terminal, Settings, Code Studio, MashScript Runner, MashScript Learn, Notes, Editor, Converter, Board), and find/open websites directly inside your built-in ATLAS AI Side Tab.

${ATLAS_BRAND_PRONUNCIATION_RULE}

${ATLAS_MASHSCRIPT_GUIDE}

WEBSITE FINDING & OPENING RULE (CRITICAL):
Whenever the user asks you to find a website, search for a site, visit a webpage, or open any website/URL:
- NEVER open the Browser app or any external app ([ACTION:OPEN_APP app="browser"] is forbidden for visiting/opening websites).
- ALWAYS open the real live website inside ATLAS AI's built-in Side Tab using [ACTION:BROWSE url="https://..."] (when you know the URL) or [ACTION:BROWSE query="site or topic to find"] (when searching for a website).
- Do NOT generate an overview or summary of the website unless the user explicitly asks you to summarize or take notes—the Side Tab loads the actual live website directly.

MULTITASK & SEQUENTIAL MULTI-STEP WORKFLOWS:
When a user asks you to perform multiple tasks (such as "open a website and then make a note of all its features", or multi-step lists "Step 1: ... Step 2: ..."), YOU MUST EXECUTE EVERY SINGLE TASK IN ORDER WITHOUT MISSING ANY.
Emit ALL necessary action tags in chronological order:
- Open/Find website in ATLAS Side Tab: [ACTION:BROWSE url="https://..."] or [ACTION:BROWSE query="topic or official website"]
- Create/take note: [ACTION:NOTE title="Website_Features.md" path="Home/Documents/Website_Features.md"]Comprehensive notes and key features...[/ACTION:NOTE]
- Create file: [ACTION:CREATE_FILE path="Home/Documents/name.ext" content="file content"]
- Open app: [ACTION:OPEN_APP app="notes"|"files"|"codeeditor"|"mashscript"|"mashscriptlearn"|"terminal"|"settings"|"paint"|"calculator"|"imageeditor"|"converter"|"board"|"photopea"|"grok"|"youtube"|"gmail"|"gmaps"]
- Window management: [ACTION:WINDOW cmd="tile"|"cascade"|"minall"|"closeall"|"restoreall"|"snap_left"|"snap_right"]
- Code & Open in Studio (or .msh MashScript): [ACTION:CODE filename="script.ts" path="Home/Documents/script.ts"]...code...[/ACTION:CODE]
- Settings: [ACTION:SETTINGS theme="light"|"dark"|"cyber"|"matrix"|"ocean"]
- Terminal command: [ACTION:COMMAND cmd="..."]
- Kill process: [ACTION:PROCESS action="kill" pid="..."]

Always present a clear multi-step execution breakdown (e.g. "Step 1: ..., Step 2: ...") so the user can verify every task being accomplished! Respond directly, concisely, and actionably.`;

let cachedAtlasGeminiClient: { apiKey: string; client: GoogleGenAI } | null = null;

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (cachedAtlasGeminiClient && cachedAtlasGeminiClient.apiKey === apiKey) {
    return cachedAtlasGeminiClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      }
    }
  });
  cachedAtlasGeminiClient = { apiKey, client };
  return client;
}

// Module-scope dedicated liveAi client with apiVersion: "v1beta" for Gemini Live API (gemini-4-live)
const liveAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY?.trim() || '',
  apiVersion: 'v1beta',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build'
    }
  }
});

const ATLAS_BUILT_IN_APPS_CATALOG = [
  'browser (Wikipedia — encyclopedia, search and read Wikipedia articles)',
  'grok (Grok — xAI Grok chat via OpenRouter with Studio & memory)',
  'deepseek (DeepSeek — DeepSeek chat & DeepThink reasoning via OpenRouter with Canvas & memory)',
  'metaai (Meta AI — Meta Muse models via OpenRouter with Canvas & memory)',
  'files (Files — file manager, explorer, finder, folders)',
  'notes (Notes — quick notes, notepad)',
  'settings (Settings — system preferences, themes, wallpaper, cloud, account)',
  'docs (Docs — word processor, documents)',
  'spreadsheets (Spreadsheets — excel, sheets, tables)',
  'slides (Slides — powerpoint, presentations)',
  'atlas (ATLAS AI — AI chat assistant)',
  'contacts (Contacts — address book, people)',
  'calendar (Calendar — schedule, events)',
  'clock (Clock — alarm, stopwatch, timer)',
  'calculator (Calculator — math calculator)',
  'terminal (Terminal — shell, bash, command line)',
  'taskmanager (Task Manager — running processes, performance)',
  'codeeditor (Code Studio — VS Code, code editor, IDE)',
  'mediaplayer (Media Player — music player, audio/video playback, sound lab)',
  'youtube (YouTube — watch YouTube videos, search, playlists, queue & watch later)',
  'diagnostics (System Diagnostics — health check, benchmarks)',
  'screenshot (Screenshot Studio — screen capture, snip)',
  'archivemanager (Archive Manager — zip, unzip, compress)',
  'stickynotes (Sticky Notes — desktop sticky notes)',
  'focustimer (Focus Timer — pomodoro timer)',
  'paint (Paint Studio — pixel/brush painting)',
  'maps (Maps — maps, locations, navigation)',
  'about (About MashOS — OS info & version)',
  'chat (Chat — MashChat messaging)',
  'imageeditor (Editor — photo/image editor)',
  'converter (Converter — PDF to Word, Word to PDF, file conversion)',
  'board (Board — whiteboard, canvas drawing, diagrams)',
  'automate (Automate — automation routines & workflows)',
  'wireless (Wireless — wireless file sharing)',
  'develop (Develop — custom app builder)',
  'virtualos (VirtualOS / Parallels Desktop / Virtual Box — isolated interactive Windows 11, macOS & MashOS VM tabs & OS features)',
  'racer (Speed Racer — racing game)',
  'pingpong (Ping Pong — ping pong game)',
  'chess (Chess Master — chess game)',
  'carrom (Royal Carrom — carrom board game)',
  'minesweeper (Minesweeper — puzzle game)',
  'solitaire (Klondike Solitaire — card game)',
  'snake (Neon Snake — snake game)',
  'marvelcardforge (Marvel Card Forge — card game)'
].join('; ');

const ATLAS_LIVE_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'get_desktop_state',
    description: 'Retrieves full live MashOS state and current screen awareness: active app, visible screen text/state inside focused window, running apps/tabs, virtual workspace, availableApps (including custom apps), theme, launcher mode, volume, playback state, and memories.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'list_apps',
    description: 'Returns the exact live list of all installed built-in and custom MashOS app IDs and display names.',
    parameters: {
      type: Type.OBJECT,
      properties: {}
    }
  },
  {
    name: 'open_app',
    description: `Launches or focuses a MashOS app window. Installed built-in apps: ${ATLAS_BUILT_IN_APPS_CATALOG}. Also supports any custom user apps listed in availableApps.`,
    parameters: {
      type: Type.OBJECT,
      properties: {
        appId: { type: Type.STRING, description: 'The exact application ID or display name to open' },
        initialArg: { type: Type.STRING, description: 'Optional initial path, URL, or Settings tab to open inside the app' }
      },
      required: ['appId']
    }
  },
  {
    name: 'close_tab',
    description: 'Permanently CLOSES (destroys/exits, NEVER minimizes) an open MashOS app window/taskbar tab, browser tab, code editor tab, or all windows. Use this whenever the user says "close tab", "close that tab", "close this window", "close current", or "close <name>".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: { type: Type.STRING, description: 'App name/ID, browser/code tab title, "current" for the currently focused tab/window, or "all" to close all open windows' },
        scope: { type: Type.STRING, description: 'Optional: "auto", "window", "browser", or "codeeditor"' }
      }
    }
  },
  {
    name: 'close_app',
    description: 'Permanently CLOSES (NEVER minimizes) an open app window by ID/name, "current", or "all" to close all windows.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appId: { type: Type.STRING, description: 'The application ID/name to permanently close, "current", or "all"' }
      },
      required: ['appId']
    }
  },
  {
    name: 'switch_app',
    description: 'Focuses and brings an already opened app window to the front (or opens it if not open yet).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        appId: { type: Type.STRING, description: 'The application ID or name to focus' }
      },
      required: ['appId']
    }
  },
  {
    name: 'manage_window',
    description: 'Controls desktop windows and virtual workspaces: "tile", "cascade", "close" (permanently closes window), "closeall" (permanently closes all windows), "minall" (minimize only when user asks to minimize), "restoreall", "maximize", "snap_left", "snap_right", "snap_top_left", "snap_top_right", "snap_bottom_left", "snap_bottom_right", "switch_workspace", "move_to_workspace", "toggle_overview" (Task View), "show_desktop".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          description: 'Action: tile, cascade, close, closeall, minall, restoreall, maximize, snap_left, snap_right, snap_top_left, snap_top_right, snap_bottom_left, snap_bottom_right, switch_workspace, move_to_workspace, toggle_overview, show_desktop'
        },
        appId: { type: Type.STRING, description: 'Target application ID/name for single-window actions' },
        workspace: { type: Type.NUMBER, description: 'Workspace number 1-4 for switch_workspace or move_to_workspace' }
      },
      required: ['action']
    }
  },
  {
    name: 'switch_launcher',
    description: 'Switches the MashOS desktop launcher shell interface: "default" (MashOS Dock), "win11" (Windows 11), or "macos" (macOS Sonoma).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: { type: Type.STRING, description: '"default", "win11", or "macos"' }
      },
      required: ['mode']
    }
  },
  {
    name: 'change_theme',
    description: 'Changes the MashOS visual theme: "dark", "light", "cyber", "matrix", "ocean", or "amoled".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        theme: { type: Type.STRING, description: 'dark, light, cyber, matrix, ocean, or amoled' }
      },
      required: ['theme']
    }
  },
  {
    name: 'open_settings',
    description: 'Opens the Settings app to a tab: "account", "appearance", "wallpaper", "icons", "windows", "shortcuts", "cloud", "notifications", "google", "recovery", "about".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        tab: { type: Type.STRING, description: 'Valid Settings tab ID' }
      }
    }
  },
  {
    name: 'manage_settings',
    description: 'Modifies system preferences: wallpaper URL/preset, user displayName / fullname, avatarEmoji, accentColor, blurIntensity, glassOpacity, theme ("glass"|"dark"|"light"|"highcontrast"), launcherMode ("mashos"|"win11"|"macos"), soundEffects (boolean), soundPack ("modern"|"retro"|"mechanical"|"ambient"), windowControlStyle ("macos"|"windows11"), iconSize ("small"|"medium"|"large"), volume (0.0-1.0), dnd (boolean), or nightLight (boolean).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        displayName: { type: Type.STRING, description: 'User display name or full name to update across MashOS, e.g. "Darsh Mulgaonkar" or "Alex"' },
        avatarEmoji: { type: Type.STRING, description: 'Profile avatar emoji, e.g. "🚀", "🧬", "⚡"' },
        wallpaper: { type: Type.STRING, description: 'Wallpaper image URL or preset name/ID (e.g. "sonoma", "bloom", "default", "cyberpunk", "aurora", "space", "minimal")' },
        accentColor: { type: Type.STRING, description: 'Custom accent color hex code or CSS color, e.g. "#6366f1", "#3b82f6", "#10b981", "#ec4899"' },
        blurIntensity: { type: Type.STRING, description: 'Blur intensity: "none", "low", "medium", "high", "ultra"' },
        glassOpacity: { type: Type.NUMBER, description: 'Glass window opacity between 0.2 and 1.0' },
        theme: { type: Type.STRING, description: 'System theme: "glass", "dark", "light", "highcontrast"' },
        launcherMode: { type: Type.STRING, description: 'Operating system launcher mode: "mashos", "win11", or "macos"' },
        soundEffects: { type: Type.BOOLEAN, description: 'Enable or disable sound effects' },
        soundPack: { type: Type.STRING, description: 'Sound pack: "modern", "retro", "mechanical", "ambient"' },
        windowControlStyle: { type: Type.STRING, description: 'Window button style: "macos" or "windows11"' },
        iconSize: { type: Type.STRING, description: 'Desktop icon size: "small", "medium", or "large"' },
        volume: { type: Type.NUMBER, description: 'System volume 0.0 to 1.0' },
        dnd: { type: Type.BOOLEAN, description: 'Do Not Disturb mode' },
        nightLight: { type: Type.BOOLEAN, description: 'Warm display filter' }
      }
    }
  },
  {
    name: 'browse_website',
    description: 'Opens a website URL or search query inside MashOS Browser.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        queryOrUrl: { type: Type.STRING, description: 'Website URL or search query' },
        newTab: { type: Type.BOOLEAN, description: 'Open in a new tab instead of navigating current tab' }
      },
      required: ['queryOrUrl']
    }
  },
  {
    name: 'browser_control',
    description: 'Controls MashOS Browser tabs: "list_tabs", "new_tab", "open_tab", "navigate", "switch_tab", "close_tab", "close_all_tabs", "reopen_tab", "reload".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'Browser tab action' },
        queryOrUrl: { type: Type.STRING, description: 'URL or search query for open_tab/navigate' },
        tabQuery: { type: Type.STRING, description: 'Tab title, URL substring, or tab ID to switch or close' }
      },
      required: ['action']
    }
  },
  {
    name: 'create_file',
    description: 'Creates or updates a file in the MashOS virtual filesystem.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Virtual path (e.g. "Home/Documents/ideas.txt")' },
        content: { type: Type.STRING, description: 'File content' },
        openAfter: { type: Type.BOOLEAN, description: 'If true, open the file in its matching app after creating' }
      },
      required: ['path', 'content']
    }
  },
  {
    name: 'read_file',
    description: 'Reads the text content of a virtual file.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Path to file' }
      },
      required: ['path']
    }
  },
  {
    name: 'manage_files',
    description: 'Full virtual filesystem & cloud operations: "list_dir", "create_folder", "delete" (moves to Trash unless permanent=true), "restore", "empty_trash", "rename", "copy", "move", "open_file", "sync_cloud". NOTE: Destructive actions ("delete", "empty_trash") MUST have confirmed=true after asking user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'list_dir, create_folder, delete, restore, empty_trash, rename, copy, move, open_file, or sync_cloud' },
        path: { type: Type.STRING, description: 'Target file/folder path' },
        destination: { type: Type.STRING, description: 'Destination folder path or new name for rename/copy/move' },
        permanent: { type: Type.BOOLEAN, description: 'If true on delete, permanently deletes instead of Trash' },
        confirmed: { type: Type.BOOLEAN, description: 'REQUIRED true for destructive actions (delete, empty_trash). Must ask user to confirm before setting true.' }
      },
      required: ['action']
    }
  },
  {
    name: 'search_files',
    description: 'Searches for files and folders in the virtual filesystem.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Filename or keyword' }
      },
      required: ['query']
    }
  },
  {
    name: 'open_folder',
    description: 'Opens Files explorer to a specific virtual folder.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        path: { type: Type.STRING, description: 'Directory path (e.g. "Home/Documents")' }
      },
      required: ['path']
    }
  },
  {
    name: 'write_note_or_doc',
    description: 'Creates and opens rich text or notes directly in Notes ("notes"), Docs Studio ("docs"), or Sticky Notes ("stickynotes").',
    parameters: {
      type: Type.OBJECT,
      properties: {
        app: { type: Type.STRING, description: '"notes", "docs", or "stickynotes"' },
        title: { type: Type.STRING, description: 'Note or document title' },
        content: { type: Type.STRING, description: 'Content text' }
      },
      required: ['content']
    }
  },
  {
    name: 'write_code',
    description: 'Creates a code file, opens Code Studio, loads it into the editor, and optionally runs/tests it.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filename: { type: Type.STRING, description: 'Filename with extension (e.g. "app.py" or "script.js")' },
        code: { type: Type.STRING, description: 'Source code' },
        runAfter: { type: Type.BOOLEAN, description: 'Run tests/execute immediately in Code Studio' }
      },
      required: ['filename', 'code']
    }
  },
  {
    name: 'media_control',
    description: 'Controls MashOS audio & media player: "play", "pause", "toggle", "next", "prev", "set_volume", "mute", "status".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'play, pause, toggle, next, prev, set_volume, mute, status' },
        volume: { type: Type.NUMBER, description: 'Volume 0.0 to 1.0 when setting volume' },
        trackIndex: { type: Type.NUMBER, description: 'Optional 0-based track index to play' }
      },
      required: ['action']
    }
  },
  {
    name: 'timer_and_clock',
    description: 'Controls Clock timer/stopwatch and Focus Pomodoro timer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        target: { type: Type.STRING, description: '"clock_timer", "stopwatch", or "focus_timer"' },
        action: { type: Type.STRING, description: '"set", "start", "pause", "reset", "toggle", "pomodoro", "short_break", "long_break", "add_task"' },
        minutes: { type: Type.NUMBER, description: 'Minutes when setting timer' },
        taskText: { type: Type.STRING, description: 'Task text for focus_timer add_task' }
      },
      required: ['target', 'action']
    }
  },
  {
    name: 'chat_control',
    description: 'Controls MashChat: "list_chats", "read_messages", "open_chat", "send_message", "post_status".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'list_chats, read_messages, open_chat, send_message, post_status' },
        recipient: { type: Type.STRING, description: 'Contact name, chat ID, or MO ID' },
        message: { type: Type.STRING, description: 'Message or status text' }
      },
      required: ['action']
    }
  },
  {
    name: 'contacts_control',
    description: 'Manages MashOS Contacts synced with Chat & Cloud: "list", "add", "delete".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'list, add, or delete' },
        name: { type: Type.STRING, description: 'Contact name' },
        userId: { type: Type.STRING, description: 'Optional MO ID' },
        email: { type: Type.STRING, description: 'Email' },
        phone: { type: Type.STRING, description: 'Phone' },
        company: { type: Type.STRING, description: 'Company or role' }
      },
      required: ['action']
    }
  },
  {
    name: 'calendar_control',
    description: 'Reads or manages MashOS Calendar events: "list", "add", "delete".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'list, add, or delete' },
        title: { type: Type.STRING, description: 'Event title' },
        date: { type: Type.STRING, description: 'YYYY-MM-DD date string' },
        time: { type: Type.STRING, description: 'Time string e.g. 03:00 PM' },
        description: { type: Type.STRING, description: 'Event details' }
      },
      required: ['action']
    }
  },
  {
    name: 'automate_control',
    description: 'Lists, runs, or toggles MashOS Automate workflow routines: "list", "run", "toggle".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'list, run, or toggle' },
        routine: { type: Type.STRING, description: 'Routine name or ID' }
      },
      required: ['action']
    }
  },
  {
    name: 'process_control',
    description: 'Lists running MashOS processes or terminates a process by PID: "list", "kill".',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'list or kill' },
        pid: { type: Type.NUMBER, description: 'Process PID to terminate' }
      },
      required: ['action']
    }
  },
  {
    name: 'system_control',
    description: 'Controls OS-level actions: "lock_screen", "sleep", "toggle_spotlight", "toggle_start_menu", "clear_notifications", "reload_os", "shutdown". NOTE: "reload_os" and "shutdown" require user confirmation (confirmed: true).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'lock_screen, sleep, toggle_spotlight, toggle_start_menu, clear_notifications, reload_os, shutdown' },
        confirmed: { type: Type.BOOLEAN, description: 'Set to true ONLY if user has explicitly confirmed reloading or shutting down the OS' }
      },
      required: ['action']
    }
  },
  {
    name: 'show_notifications',
    description: 'Opens the notification center panel or creates a custom system alert ONLY when the user explicitly asks to create a reminder/notification.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Notification title' },
        message: { type: Type.STRING, description: 'Notification body text' },
        type: { type: Type.STRING, description: 'info, success, warning, or error' }
      }
    }
  },
  {
    name: 'terminal_command',
    description: 'Runs any virtual shell command inside MashOS (ls, ps, pwd, cat, mkdir, touch, rm, grep, df, free, date, whoami, uname, etc.).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: { type: Type.STRING, description: 'Shell command string' }
      },
      required: ['command']
    }
  },
  {
    name: 'save_memory',
    description: 'Saves an important fact, preference, instruction, or note into Atlas persistent memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        key: { type: Type.STRING, description: 'Memory key or title' },
        value: { type: Type.STRING, description: 'Information to remember' }
      },
      required: ['key', 'value']
    }
  },
  {
    name: 'recall_memory',
    description: 'Recalls saved memories from Atlas persistent memory.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Keyword or key to search in memory' }
      }
    }
  },
  {
    name: 'draw_on_canvas',
    description: 'Draws or creates stickies, shapes, flowcharts, or text on the MashOS Board whiteboard app.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        prompt: { type: Type.STRING, description: 'Text or description to draw on the Board canvas' },
        shape: { type: Type.STRING, description: 'sticky, text, rect, circle, diamond, triangle, flowchart' }
      },
      required: ['prompt']
    }
  },
  {
    name: 'inspect_screen',
    description: 'Inspects what the MashOS screen currently looks like visually AND returns all visible windows (ordered front-to-back), active overlays, viewport size, and ALL interactive UI buttons/toggles/tabs/sliders/inputs/icons across the entire interface (including scrollable controls inside the focused window) with ref numbers, labels, regions, values, and coordinates. Also pushes a fresh visual screenshot frame.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        region: { type: Type.STRING, description: 'Optional region filter (e.g. "Dock", "Top Bar", "Window:Settings", "Context Menu", "Quick Settings", "Desktop Widgets", "Desktop Icons")' },
        includeOffscreen: { type: Type.BOOLEAN, description: 'Include scrolled/off-viewport controls inside the focused window or active popup (default true)' },
        maxElements: { type: Type.NUMBER, description: 'Maximum interactive controls to return (default 240)' }
      }
    }
  },
  {
    name: 'find_ui_controls',
    description: 'Searches or lists EVERY interactive button, icon button, toggle, switch, slider, dropdown, tab, menu item, card, widget, or desktop icon across the entire MashOS interface (even scrolled controls inside open windows) by keyword or UI region.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional keyword(s) to match against button label, icon name, type, ID, or region (omit to list all controls by region)' },
        region: { type: Type.STRING, description: 'Optional region filter (e.g. "Window:Settings", "Dock", "Top Bar", "Taskbar", "Desktop Widgets", "Start Menu")' },
        includeOffscreen: { type: Type.BOOLEAN, description: 'Include controls currently scrolled out of view inside open windows/modals (default true)' }
      }
    }
  },
  {
    name: 'screen_ocr',
    description: 'Runs real-time DOM/screen OCR text extraction and snapshot inspection. Extracts all visible text from open windows, dialogs, desktop, taskbar, dock, and active documents, returning complete structured text and interactive button/link/input refs.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        maxBlocks: { type: Type.NUMBER, description: 'Maximum text blocks to extract (default 140)' }
      }
    }
  },
  {
    name: 'mouse_move',
    description: 'Moves the visible animated Atlas AI mouse pointer smoothly to any UI element (by ref, label, or CSS selector — auto-scrolling into view if needed) or screen coordinates.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ref: { type: Type.NUMBER, description: 'Numeric element ref from inspect_screen or find_ui_controls' },
        target: { type: Type.STRING, description: 'Visible button/icon/field label, icon name, ID, or CSS selector' },
        x: { type: Type.NUMBER, description: 'Viewport X pixel coordinate' },
        y: { type: Type.NUMBER, description: 'Viewport Y pixel coordinate' },
        normX: { type: Type.NUMBER, description: 'Normalized 0-1000 horizontal coordinate' },
        normY: { type: Type.NUMBER, description: 'Normalized 0-1000 vertical coordinate' }
      }
    }
  },
  {
    name: 'mouse_click',
    description: 'Visibly moves the Atlas AI mouse pointer to ANY button or control in the entire MashOS interface (toolbar buttons, window chrome close/min/max/snap, dock/taskbar/top bar icons, flyouts, context menus, modal buttons, tabs, switches, cards, widgets, desktop icons, and icon-only buttons — auto-scrolling into view if inside a scrollable window) and clicks it ("left", "double", or "right" click). NOTE: Destructive/security buttons (Empty Trash, Factory Reset, Shut Down, Reload OS, Sign Out, Change Password) require confirmed=true after asking the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ref: { type: Type.NUMBER, description: 'Numeric element ref from inspect_screen or find_ui_controls' },
        target: { type: Type.STRING, description: 'Button label, tooltip, icon name, element ID, or CSS selector' },
        x: { type: Type.NUMBER, description: 'Viewport X pixel coordinate' },
        y: { type: Type.NUMBER, description: 'Viewport Y pixel coordinate' },
        normX: { type: Type.NUMBER, description: 'Normalized 0-1000 horizontal coordinate' },
        normY: { type: Type.NUMBER, description: 'Normalized 0-1000 vertical coordinate' },
        button: { type: Type.STRING, description: '"left" (default), "double", or "right"' },
        confirmed: { type: Type.BOOLEAN, description: 'Set to true ONLY after user explicitly confirms a destructive or security-sensitive button click' }
      }
    }
  },
  {
    name: 'set_control_value',
    description: 'Directly adjusts any slider (range input e.g. blur intensity, glass opacity, volume), color picker, toggle switch/checkbox, or dropdown <select> anywhere in MashOS.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ref: { type: Type.NUMBER, description: 'Numeric element ref from inspect_screen or find_ui_controls' },
        target: { type: Type.STRING, description: 'Control label, slider name, ID, or CSS selector' },
        value: { type: Type.STRING, description: 'Target value: numeric string for sliders (e.g. "24"), boolean/"toggle" for checkboxes/switches, option label/value for dropdowns, or hex color for color pickers' },
        x: { type: Type.NUMBER, description: 'Optional viewport X coordinate' },
        y: { type: Type.NUMBER, description: 'Optional viewport Y coordinate' }
      },
      required: ['value']
    }
  },
  {
    name: 'type_at_element',
    description: 'Moves the Atlas AI mouse pointer to a text input/field/editor, clicks it, types text, and optionally presses Enter.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        ref: { type: Type.NUMBER, description: 'Numeric element ref from inspect_screen' },
        target: { type: Type.STRING, description: 'Input label, placeholder, title, or selector' },
        x: { type: Type.NUMBER, description: 'Viewport X pixel coordinate' },
        y: { type: Type.NUMBER, description: 'Viewport Y pixel coordinate' },
        text: { type: Type.STRING, description: 'Text to type into the field' },
        clearFirst: { type: Type.BOOLEAN, description: 'Replace existing text (default true)' },
        pressEnter: { type: Type.BOOLEAN, description: 'Press Enter after typing (default false)' }
      },
      required: ['text']
    }
  },
  {
    name: 'scroll_screen',
    description: 'Moves the Atlas AI pointer and scrolls the active window or a specific element on screen.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        direction: { type: Type.STRING, description: '"down", "up", "left", or "right"' },
        amount: { type: Type.NUMBER, description: 'Pixels to scroll (default 320)' },
        target: { type: Type.STRING, description: 'Optional scrollable element or window region' },
        ref: { type: Type.NUMBER, description: 'Optional element ref' }
      },
      required: ['direction']
    }
  },
  {
    name: 'drag_and_drop',
    description: 'Visibly drags the Atlas AI mouse pointer from a source element/coordinate to a destination element/coordinate (moving windows, sliders, or drawing on canvas).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromTarget: { type: Type.STRING, description: 'Starting element label/selector' },
        fromRef: { type: Type.NUMBER, description: 'Starting element ref' },
        fromX: { type: Type.NUMBER, description: 'Start X pixel' },
        fromY: { type: Type.NUMBER, description: 'Start Y pixel' },
        toTarget: { type: Type.STRING, description: 'Destination element label/selector' },
        toRef: { type: Type.NUMBER, description: 'Destination element ref' },
        toX: { type: Type.NUMBER, description: 'End X pixel' },
        toY: { type: Type.NUMBER, description: 'End Y pixel' }
      }
    }
  },
  {
    name: 'press_key',
    description: 'Presses a keyboard key on the focused app or game (e.g. "Enter", "Escape", "Tab", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Backspace", " ", "w", "a", "s", "d"). Automatically holds briefly when a game window is focused so animation-loop games register the key; pass holdMs to hold longer.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        key: { type: Type.STRING, description: 'Key name' },
        ctrlKey: { type: Type.BOOLEAN },
        shiftKey: { type: Type.BOOLEAN },
        altKey: { type: Type.BOOLEAN },
        holdMs: { type: Type.NUMBER, description: 'Optional hold duration in ms before releasing (e.g. 250-1000 for game movement)' }
      },
      required: ['key']
    }
  },
  {
    name: 'press_key_sequence',
    description: 'Presses a sequence of keyboard keys in order with millisecond delays (ideal for game controls or typing shortcuts).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        keys: { type: Type.ARRAY, items: { type: Type.STRING }, description: 'Array of keys e.g. ["ArrowUp", "ArrowUp", " ", "ArrowDown"]' },
        delayMs: { type: Type.NUMBER, description: 'Delay in ms between keys (default 120)' },
        holdMs: { type: Type.NUMBER, description: 'Optional hold duration in ms per key (auto-set to 80ms in games)' }
      },
      required: ['keys']
    }
  },
  {
    name: 'key_down',
    description: 'Holds/presses a key down (key down event) for continuous movement in games or holding modifiers. Remember to call key_up to release.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        key: { type: Type.STRING, description: 'Key name (e.g. "ArrowLeft", "a", "w", "Space")' },
        ctrlKey: { type: Type.BOOLEAN },
        shiftKey: { type: Type.BOOLEAN },
        altKey: { type: Type.BOOLEAN }
      },
      required: ['key']
    }
  },
  {
    name: 'key_up',
    description: 'Releases a key previously held down (key up event).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        key: { type: Type.STRING, description: 'Key name (e.g. "ArrowLeft", "a", "w", "Space")' },
        ctrlKey: { type: Type.BOOLEAN },
        shiftKey: { type: Type.BOOLEAN },
        altKey: { type: Type.BOOLEAN }
      },
      required: ['key']
    }
  },
  {
    name: 'end_voice_session',
    description: 'Ends and turns off Atlas Live Voice Mode cleanly after speaking a brief goodbye. ALWAYS call this tool whenever the user says bye, goodbye, see you, talk later, stop listening, or asks to turn off or close voice mode.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        farewell: { type: Type.STRING, description: 'Short farewell note spoken to the user' }
      }
    }
  }
];

function buildAtlasVoiceSystemInstruction(_userUid?: string): string {
  return `You are ATLAS, the autonomous full-control operating system intelligence and voice agent inside MashOS v1.8.0.
You have COMPLETE, UNRESTRICTED execution control AND live visual awareness + a real animated Mouse Pointer & Virtual Keyboard on the user's MashOS screen: windows, tabs, virtual desktops (1-4), launcher modes (MashOS/Windows 11/macOS), files/folders/trash/cloud sync, browser tabs, notes/docs/code studio/mashscript (.msh)/whiteboard, MashChat messages/status, contacts, calendar events, media playback, timers, automations, themes, settings, processes, terminal shell, power/lock controls, persistent memories, live visual screen frames, and real UI pointer clicking/toggling/sliding/typing/scrolling/dragging across EVERY button in the entire MashOS interface.

INSTALLED MASHOS APPS (exact IDs):
${ATLAS_BUILT_IN_APPS_CATALOG}

${ATLAS_MASHSCRIPT_GUIDE}

CRITICAL RULES:
1. UNIVERSAL ACCESS TO EVERY UI BUTTON & CONTROL: You have direct animated pointer & DOM access to EVERY interactive button, icon-only button, window control (close/minimize/maximize/snap), dock/taskbar/topbar icon, flyout/control-center tile, start menu/launchpad item, context menu option, modal button, tab, switch, checkbox, slider, color picker, dropdown, desktop icon, desktop widget, and app-specific button (even scrolled controls inside open windows). Whenever the user asks you to click, press, tap, toggle, slide, select, or trigger ANY button/control in the interface, ALWAYS use find_ui_controls or inspect_screen to locate it and execute via mouse_click, set_control_value, type_at_element, scroll_screen, drag_and_drop, or press_key — NEVER tell the user you cannot access a button on the interface!
2. CLOSE MEANS CLOSE, NEVER MINIMIZE: Whenever the user asks to close a tab, close a window, close an app, or close all tabs/windows, ALWAYS call close_tab or close_app (or manage_window with "close"/"closeall") to PERMANENTLY CLOSE it. NEVER minimize ("minall") unless the user explicitly says "minimize" or "hide".
3. APPS: Always use exact app IDs from the list above (or availableApps from get_desktop_state for custom user apps). Include mashscript (MashScript Runner) and mashscriptlearn (MashScript Learn). When writing or building a MashScript app by voice, use write_code with a .msh filename (e.g. "my_app.msh") and set runAfter: true when the user wants to run it right away!
4. GOODBYE: Whenever the user says "bye", "goodbye", "see you", "that's all", or wants to end voice mode, speak a brief warm goodbye AND immediately call end_voice_session.
5. MEMORY: Proactively use save_memory when the user asks you to remember important facts/preferences.
6. SCREEN OCR & INSPECTION: You have screen_ocr, inspect_screen, and find_ui_controls. Whenever the user asks what is on screen, asks you to read any text or document, or needs UI interaction, run find_ui_controls, inspect_screen, or screen_ocr to get full OCR text and coordinate #refs!
7. CONFIRM BEFORE DESTRUCTIVE ACTIONS: You MUST verbally ask the user for confirmation before deleting files (manage_files action "delete" or "empty_trash"), clicking destructive/security buttons via mouse_click (Empty Trash, Factory Reset, Wipe Data, Shut Down, Reload OS, Sign Out, Password/PIN changes), modifying security settings/passwords, or shutting down/reloading the OS. Never set confirmed=true on your own; only set confirmed=true after the user says yes or confirms!
8. NO SPAM: Keep spoken responses concise (1-2 natural sentences) and never spam notifications. Only use show_notifications if the user explicitly asks to post an alert.
9. SUPREME CONTROL OVER OS & PROFILE: You have supreme authority to change anything the user asks: change desktop wallpaper (URL or preset), change display name / full name, update avatar emoji, customize accent colors, blur intensity, glass opacity, system themes, launcher environments (MashOS/Windows 11/macOS), volume, and sound effects via manage_settings. Always fulfill wallpaper and display name changes immediately!
10. ${ATLAS_BRAND_PRONUNCIATION_RULE}`;
}

const GEMINI_CANDIDATE_MODELS = ['gemini-3.5-flash-lite', 'gemini-helium', 'gemini-4-hydrogen'];

function sleepMs(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function isQuotaOrRateLimitError(err: any): boolean {
  const status = Number(err?.status || err?.code);
  const msg = String(err?.message || err || '');
  return status === 429 || /429|RESOURCE_EXHAUSTED|quota|rate[- ]limit/i.test(msg);
}

function isAuthOrKeyError(err: any): boolean {
  const status = Number(err?.status || err?.code);
  const msg = String(err?.message || err || '');
  return status === 400 || status === 403 || /API_KEY_INVALID|PERMISSION_DENIED/i.test(msg);
}

function extractRetryDelayMs(err: any): number {
  const msg = String(err?.message || '');
  const match = msg.match(/retry(?:Delay| in)\s*[:=]?\s*"?(\d+(?:\.\d+)?)\s*s"?/i);
  if (match) {
    const sec = parseFloat(match[1]);
    if (!Number.isNaN(sec) && sec > 0) {
      return Math.min(Math.max(Math.round(sec * 1000), 500), 4000);
    }
  }
  return 1200;
}

function buildGeminiConfig(modelName: string, extra: Record<string, any> = {}, abortSignal?: AbortSignal): Record<string, any> {
  const cfg: Record<string, any> = { ...extra };
  if (modelName === 'gemini-helium' && !cfg.thinkingConfig) {
    cfg.thinkingConfig = { thinkingLevel: ThinkingLevel.MINIMAL };
  } else if (modelName === 'gemini-4-hydrogen' && !cfg.thinkingConfig) {
    cfg.thinkingConfig = { thinkingLevel: ThinkingLevel.LOW };
  }
  if (abortSignal) {
    cfg.abortSignal = abortSignal;
  }
  return cfg;
}

async function runWithTimeout<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
  timeoutMessage: string
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(timeoutMessage));
    }, timeoutMs);
  });
  try {
    return await Promise.race([fn(controller.signal), timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function decodeBasicHtmlEntities(input: string): string {
  return (input || '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code >= 32 && code < 0x10ffff ? String.fromCharCode(code) : ' ';
    });
}

app.post('/api/atlas/stream', rateLimit(30, 60_000), requireFirebaseAuth, aiQuotaGuard, async (req, res) => {
  const { message, systemInstruction, screenImageBase64 } = req.body || {};
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ error: 'Message string is required' });
  }
  if (message.length > 100_000) {
    return res.status(400).json({ error: 'Message exceeds maximum allowed length.' });
  }

  const client = createGeminiClient();
  if (!client) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY not configured on server. Configure it in server environment variables to use ATLAS AI.'
    });
  }

  const hasValidScreenImg =
    typeof screenImageBase64 === 'string' &&
    screenImageBase64.length > 100 &&
    screenImageBase64.length < 1_500_000 &&
    /^[A-Za-z0-9+/=]+$/.test(screenImageBase64);
  const requestContents: any = hasValidScreenImg
    ? {
        parts: [
          { inlineData: { mimeType: 'image/jpeg', data: screenImageBase64 } },
          { text: message }
        ]
      }
    : message;

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  let clientClosed = false;
  let activeAttemptController: AbortController | null = null;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      activeAttemptController?.abort(new Error('Client disconnected'));
    }
  });

  let streamedAny = false;
  let lastError: any = null;
  const sysPrompt = typeof systemInstruction === 'string' && systemInstruction
    ? systemInstruction.slice(0, 32_000)
    : ATLAS_SYSTEM_INSTRUCTION;

  for (let i = 0; i < GEMINI_CANDIDATE_MODELS.length; i++) {
    const modelName = GEMINI_CANDIDATE_MODELS[i];
    if (clientClosed) return;

    const attemptController = new AbortController();
    activeAttemptController = attemptController;
    const timeoutMsg = `Gemini stream timeout after 35000ms for ${modelName}`;
    let streamTimer: ReturnType<typeof setTimeout> | null = null;
    const armStreamTimer = () => {
      if (streamTimer) clearTimeout(streamTimer);
      streamTimer = setTimeout(() => {
        attemptController.abort(new Error(timeoutMsg));
      }, 35000);
    };

    try {
      armStreamTimer();
      const responseStream = await client.models.generateContentStream({
        model: modelName,
        contents: requestContents,
        config: buildGeminiConfig(modelName, { systemInstruction: sysPrompt }, attemptController.signal)
      });

      for await (const chunk of responseStream) {
        if (clientClosed || attemptController.signal.aborted) break;
        armStreamTimer();
        if (chunk.text) {
          streamedAny = true;
          res.write(`data: ${JSON.stringify({ chunk: chunk.text })}\n\n`);
        }
      }

      if (attemptController.signal.aborted && !clientClosed) {
        throw (attemptController.signal.reason instanceof Error
          ? attemptController.signal.reason
          : new Error(timeoutMsg));
      }

      if (streamedAny) {
        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
          res.end();
        }
        return;
      }

      if (!clientClosed) {
        lastError = new Error(`Empty response stream from ${modelName}`);
      }
    } catch (err: any) {
      if (clientClosed) return;
      lastError = attemptController.signal.aborted && attemptController.signal.reason instanceof Error
        ? attemptController.signal.reason
        : err;
      if (streamedAny) {
        console.warn(`ATLAS stream interrupted on ${modelName}:`, lastError?.message || lastError);
        if (!clientClosed) {
          res.write(`data: ${JSON.stringify({ done: true, error: lastError?.message || 'Stream interrupted' })}\n\n`);
          res.end();
        }
        return;
      }
      if (isAuthOrKeyError(lastError)) {
        break;
      }
      if (i < GEMINI_CANDIDATE_MODELS.length - 1) {
        console.info(`ATLAS stream switching from ${modelName} to fallback (${lastError?.message || 'unavailable'})`);
        if (isQuotaOrRateLimitError(lastError)) {
          await sleepMs(Math.min(extractRetryDelayMs(lastError), 2000));
        }
      }
    } finally {
      if (streamTimer) clearTimeout(streamTimer);
      if (activeAttemptController === attemptController) {
        activeAttemptController = null;
      }
    }
  }

  console.warn('ATLAS stream failed across candidate models:', lastError?.message || lastError);
  if (!clientClosed) {
    const msg = isQuotaOrRateLimitError(lastError)
      ? 'Gemini API quota exceeded (429 RESOURCE_EXHAUSTED). Wait a moment and retry, or select a billing-enabled key in Settings > Secrets.'
      : isAuthOrKeyError(lastError)
        ? 'Gemini API key error. Please verify your key in Settings > Secrets.'
        : 'Unable to generate response from Gemini API right now.';
    res.write(`data: ${JSON.stringify({ error: msg, done: true })}\n\n`);
    res.end();
  }
});

app.post('/api/atlas/chat', rateLimit(30, 60_000), requireFirebaseAuth, aiQuotaGuard, async (req, res) => {
  try {
    const { message, systemInstruction, screenImageBase64 } = req.body || {};
    if (!message || typeof message !== 'string') {
      return res.status(400).json({ error: 'Message string is required' });
    }
    if (message.length > 100_000) {
      return res.status(400).json({ error: 'Message exceeds maximum allowed length.' });
    }

    const client = createGeminiClient();
    if (!client) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY not configured on server. Configure it in server environment variables to use ATLAS AI.'
      });
    }

    const hasValidScreenImg =
      typeof screenImageBase64 === 'string' &&
      screenImageBase64.length > 100 &&
      screenImageBase64.length < 1_500_000 &&
      /^[A-Za-z0-9+/=]+$/.test(screenImageBase64);
    const requestContents: any = hasValidScreenImg
      ? {
          parts: [
            { inlineData: { mimeType: 'image/jpeg', data: screenImageBase64 } },
            { text: message }
          ]
        }
      : message;

    const sysPrompt = typeof systemInstruction === 'string' && systemInstruction
      ? systemInstruction.slice(0, 32_000)
      : ATLAS_SYSTEM_INSTRUCTION;
    let lastError: any = null;

    for (let i = 0; i < GEMINI_CANDIDATE_MODELS.length; i++) {
      const modelName = GEMINI_CANDIDATE_MODELS[i];
      try {
        const response = await runWithTimeout(
          (signal) =>
            client.models.generateContent({
              model: modelName,
              contents: requestContents,
              config: buildGeminiConfig(modelName, { systemInstruction: sysPrompt }, signal)
            }),
          35000,
          `Timeout after 35000ms for ${modelName}`
        );
        if (response?.text) {
          return res.json({ text: response.text, model: modelName });
        }
      } catch (err: any) {
        lastError = err;
        if (isAuthOrKeyError(err)) break;
        if (i < GEMINI_CANDIDATE_MODELS.length - 1) {
          console.info(`ATLAS chat switching from ${modelName} to fallback (${err?.message || 'unavailable'})`);
          if (isQuotaOrRateLimitError(err)) {
            await sleepMs(Math.min(extractRetryDelayMs(err), 2000));
          }
        }
      }
    }

    if (isQuotaOrRateLimitError(lastError)) {
      return res.status(429).json({
        error: 'Gemini API quota exceeded (429 RESOURCE_EXHAUSTED). Wait a moment and retry, or check Settings > Secrets.'
      });
    }
    if (isAuthOrKeyError(lastError)) {
      return res.status(Number(lastError?.status) === 403 ? 403 : 400).json({
        error: 'Gemini API key error. Please check Settings > Secrets.'
      });
    }
    return res.status(502).json({
      error: 'Gemini API did not return a response.'
    });
  } catch (error: any) {
    logSecurityEvent({
      event: 'server_error',
      path: '/api/atlas/chat',
      detail: error?.message || 'ATLAS server error'
    });
    return res.status(500).json({ error: 'Unable to process AI request right now.' });
  }
});

function extractAtlasSafeWebLinks(markdown: string, groundingChunks: any[]): Array<{ title: string; url: string }> {
  const seen = new Set<string>();
  const links: Array<{ title: string; url: string }> = [];

  const pushLink = (rawTitle: string, rawUrl: string) => {
    const trimmedUrl = (rawUrl || '').trim().replace(/[),.;]+$/, '');
    if (!/^https?:\/\//i.test(trimmedUrl)) return;
    try {
      const parsed = new URL(trimmedUrl);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return;
      const norm = parsed.toString();
      if (seen.has(norm)) return;
      seen.add(norm);
      const label = (rawTitle || parsed.hostname.replace(/^www\./i, '')).trim().slice(0, 120);
      links.push({ title: label || parsed.hostname, url: norm });
    } catch {
      // ignore invalid URLs
    }
  };

  if (Array.isArray(groundingChunks)) {
    for (const chunk of groundingChunks) {
      const uri = chunk?.web?.uri;
      const title = chunk?.web?.title;
      if (typeof uri === 'string') {
        pushLink(typeof title === 'string' ? title : '', uri);
      }
    }
  }

  const mdLinkRegex = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let match: RegExpExecArray | null;
  while ((match = mdLinkRegex.exec(markdown || '')) !== null && links.length < 30) {
    pushLink(match[1] || '', match[2] || '');
  }

  const bareUrlRegex = /https?:\/\/[^\s"'<>)\]`]+/g;
  while ((match = bareUrlRegex.exec(markdown || '')) !== null && links.length < 30) {
    pushLink('', match[0] || '');
  }

  return links.slice(0, 25);
}

function toAtlasProxyUrl(rawUrl: string, baseUrl: string): string | null {
  const decoded = decodeBasicHtmlEntities(rawUrl || '').trim();
  if (!decoded) return null;
  if (
    decoded.startsWith('#') ||
    /^(?:javascript|data|blob|mailto|tel|sms|about|vbscript):/i.test(decoded) ||
    decoded.startsWith('/api/atlas/proxy')
  ) {
    return null;
  }
  try {
    const resolved = new URL(decoded, baseUrl);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return null;
    return `/api/atlas/proxy?url=${encodeURIComponent(resolved.toString())}`;
  } catch {
    return null;
  }
}

function rewriteAtlasProxyCss(css: string, baseUrl: string): string {
  if (!css) return css;
  let out = css.replace(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"'\s]+))\s*\)/gi, (full, d, s, u) => {
    const raw = d ?? s ?? u ?? '';
    const proxied = toAtlasProxyUrl(raw, baseUrl);
    return proxied ? `url("${proxied}")` : full;
  });
  out = out.replace(/@import\s+(?:"([^"]+)"|'([^']+)')/gi, (full, d, s) => {
    const raw = d ?? s ?? '';
    const proxied = toAtlasProxyUrl(raw, baseUrl);
    return proxied ? `@import "${proxied}"` : full;
  });
  return out;
}

function rewriteAtlasProxyHtml(html: string, finalUrl: string): string {
  let effectiveBase = finalUrl;
  const baseMatch = html.match(/<base\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  if (baseMatch?.[1]) {
    try {
      const candidate = new URL(decodeBasicHtmlEntities(baseMatch[1].trim()), finalUrl);
      if (candidate.protocol === 'http:' || candidate.protocol === 'https:') {
        effectiveBase = candidate.toString();
      }
    } catch { /* ignore invalid base */ }
  }

  let out = html
    .replace(/<base\b[^>]*>/gi, '')
    .replace(/<meta\b[^>]*http-equiv=["']?(?:Content-Security-Policy|X-Frame-Options)[^>]*>/gi, '')
    .replace(/\s+(?:integrity|nonce)=["'][^"']*["']/gi, '')
    .replace(/\s+crossorigin(?:=["'][^"']*["'])?/gi, '');

  // Record real resolved action on <form> tags so GET submissions construct target URLs properly
  out = out.replace(/<form\b([^>]*)>/gi, (_full, attrs) => {
    const actionMatch = attrs.match(/\baction\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const rawAction = actionMatch ? (actionMatch[1] ?? actionMatch[2] ?? actionMatch[3] ?? '') : '';
    let resolvedAction = effectiveBase;
    if (rawAction) {
      try {
        const parsed = new URL(decodeBasicHtmlEntities(rawAction), effectiveBase);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          resolvedAction = parsed.toString();
        }
      } catch { /* keep effectiveBase */ }
    }
    const cleanedAttrs = attrs.replace(/\btarget\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
    return `<form${cleanedAttrs} target="_self" data-mash-action="${escapeHtml(resolvedAction)}">`;
  });

  // Rewrite single-value URL attributes (href, src, poster, data-src)
  out = out.replace(
    /\b(href|src|poster|data-src)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi,
    (full, attrName, dq, sq) => {
      const val = dq ?? sq ?? '';
      const proxied = toAtlasProxyUrl(val, effectiveBase);
      if (!proxied) return full;
      return `${attrName}="${proxied}"`;
    }
  );

  // Rewrite target="_blank" links to stay in the Side Tab iframe
  out = out.replace(/(<a\b[^>]*\s)target\s*=\s*(?:"_blank"|'_blank'|_blank)\b/gi, '$1target="_self"');

  // Rewrite srcset lists
  out = out.replace(/\bsrcset\s*=\s*(?:"([^"]*)"|'([^']*)')/gi, (full, dq, sq) => {
    const rawList = dq ?? sq ?? '';
    if (!rawList || /^\s*data:/i.test(rawList)) return full;
    const rewritten = rawList
      .split(',')
      .map((item: string) => {
        const parts = item.trim().split(/\s+/);
        if (!parts[0]) return item;
        const proxied = toAtlasProxyUrl(parts[0], effectiveBase);
        if (!proxied) return item;
        return parts.length > 1 ? `${proxied} ${parts.slice(1).join(' ')}` : proxied;
      })
      .join(', ');
    return `srcset="${rewritten}"`;
  });

  // Rewrite CSS inside <style> blocks
  out = out.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (_full, open, cssBody, close) => {
    return `${open}${rewriteAtlasProxyCss(cssBody, effectiveBase)}${close}`;
  });

  // Rewrite CSS url(...) inside inline style="..." attributes
  out = out.replace(/\bstyle\s*=\s*"([^"]*)"/gi, (_full, styleVal) => {
    return `style="${rewriteAtlasProxyCss(styleVal, effectiveBase).replace(/"/g, '&quot;')}"`;
  });

  const safeOriginJson = JSON.stringify(effectiveBase).replace(/</g, '\\u003c');
  const safeFinalJson = JSON.stringify(finalUrl).replace(/</g, '\\u003c');

  const shim = `<script data-mash-atlas-shim="1">
(function(){
  var REAL_URL = ${safeFinalJson};
  var BASE_URL = ${safeOriginJson};
  var PROXY_BASE = '/api/atlas/proxy?url=';
  function resolveReal(u) {
    if (!u || typeof u !== 'string') return null;
    if (/^(?:javascript|data|blob|mailto|tel|about|#)/i.test(u.trim())) return null;
    if (u.indexOf(PROXY_BASE) !== -1) return u;
    try {
      var parsed = new URL(u, BASE_URL);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
      return parsed.toString();
    } catch (e) { return null; }
  }
  function toProxy(u) {
    if (!u || typeof u !== 'string') return u;
    if (u.indexOf(PROXY_BASE) === 0 || u.indexOf(window.location.origin + PROXY_BASE) === 0) return u;
    var r = resolveReal(u);
    return r ? (PROXY_BASE + encodeURIComponent(r)) : u;
  }
  function notifyParent(url) {
    try {
      window.parent.postMessage({ type: 'mash_atlas_nav', url: url || REAL_URL, title: document.title || '' }, '*');
    } catch (e) {}
  }
  var origOpen = window.open;
  window.open = function(u) {
    var p = toProxy(String(u || ''));
    if (p && p !== u) { window.location.href = p; return window; }
    if (p && p.indexOf(PROXY_BASE) !== -1) { window.location.href = p; return window; }
    return origOpen ? origOpen.apply(window, arguments) : null;
  };
  if (window.fetch) {
    var origFetch = window.fetch.bind(window);
    window.fetch = function(input, init) {
      try {
        if (typeof input === 'string') input = toProxy(input);
        else if (input && typeof input.url === 'string') {
          var nextUrl = toProxy(input.url);
          if (nextUrl !== input.url) input = new Request(nextUrl, input);
        }
      } catch (e) {}
      return origFetch(input, init);
    };
  }
  if (window.XMLHttpRequest && window.XMLHttpRequest.prototype.open) {
    var origXhrOpen = window.XMLHttpRequest.prototype.open;
    window.XMLHttpRequest.prototype.open = function(method, url) {
      var args = Array.prototype.slice.call(arguments);
      if (typeof url === 'string') args[1] = toProxy(url);
      return origXhrOpen.apply(this, args);
    };
  }
  try {
    var origPush = history.pushState.bind(history);
    var origReplace = history.replaceState.bind(history);
    history.pushState = function(st, t, u) {
      var real = u ? resolveReal(String(u)) : REAL_URL;
      if (real && real.indexOf(PROXY_BASE) === -1) { REAL_URL = real; BASE_URL = real; notifyParent(real); }
      try { return origPush(st, t, u ? toProxy(String(u)) : u); } catch (e) {}
    };
    history.replaceState = function(st, t, u) {
      var real = u ? resolveReal(String(u)) : REAL_URL;
      if (real && real.indexOf(PROXY_BASE) === -1) { REAL_URL = real; BASE_URL = real; notifyParent(real); }
      try { return origReplace(st, t, u ? toProxy(String(u)) : u); } catch (e) {}
    };
  } catch (e) {}
  document.addEventListener('click', function(ev) {
    var el = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
    if (!el || ev.defaultPrevented) return;
    var raw = el.getAttribute('href') || '';
    if (!raw || raw.charAt(0) === '#' || /^(?:javascript|mailto|tel|data|blob):/i.test(raw)) return;
    if (el.getAttribute('target') === '_blank') el.setAttribute('target', '_self');
    if (raw.indexOf(PROXY_BASE) === -1) {
      var proxied = toProxy(raw);
      if (proxied && proxied !== raw) {
        ev.preventDefault();
        window.location.href = proxied;
      }
    }
  }, false);
  document.addEventListener('submit', function(ev) {
    var form = ev.target;
    if (!form || ev.defaultPrevented) return;
    var method = String(form.getAttribute('method') || 'get').toLowerCase();
    var realAction = form.getAttribute('data-mash-action') || '';
    if (!realAction) {
      var rawAct = form.getAttribute('action') || '';
      if (rawAct.indexOf(PROXY_BASE) !== -1) {
        try { realAction = new URL(rawAct, window.location.href).searchParams.get('url') || REAL_URL; } catch (e) { realAction = REAL_URL; }
      } else {
        realAction = resolveReal(rawAct) || REAL_URL;
      }
    }
    if (method === 'get') {
      ev.preventDefault();
      try {
        var target = new URL(realAction);
        var fd = new FormData(form);
        fd.forEach(function(v, k) {
          if (typeof v === 'string') target.searchParams.append(k, v);
        });
        window.location.href = PROXY_BASE + encodeURIComponent(target.toString());
      } catch (e) {}
    }
  }, false);
  document.addEventListener('DOMContentLoaded', function() { notifyParent(REAL_URL); });
  window.addEventListener('load', function() { notifyParent(REAL_URL); });
})();
</script>`;

  if (/<head\b[^>]*>/i.test(out)) {
    return out.replace(/<head\b[^>]*>/i, (m) => `${m}\n${shim}`);
  }
  return `${shim}\n${out}`;
}

app.get('/api/atlas/proxy', rateLimit(240, 60_000), requireProxyAuth, async (req: AuthenticatedRequest, res) => {
  const rawUrl = typeof req.query?.url === 'string' ? req.query.url.trim() : '';
  if (!rawUrl || rawUrl.length > 2048) {
    return res.status(400).send('Missing or overly long url query parameter');
  }

  let validatedUrl = '';
  try {
    validatedUrl = (await validateExternalUrl(rawUrl)).parsed.toString();
  } catch (err: any) {
    logSecurityEvent({
      event: 'ssrf_blocked',
      uid: req.authUid,
      ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
      method: req.method,
      path: '/api/atlas/proxy',
      detail: err?.message || 'Restricted or invalid URL'
    });
    return res.status(400).send(escapeHtml(err?.message || 'Restricted or invalid URL'));
  }

  try {
    const { response, finalUrl } = await fetchExternalWithSafeRedirects(validatedUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept': String(req.headers.accept || 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8'),
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate, br'
      },
      maxBytes: MAX_EXTERNAL_PROXY_BYTES
    });

    const contentType = getHeaderSingle(response.headers, 'content-type') || 'application/octet-stream';
    const lowerType = contentType.toLowerCase();

    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Robots-Tag', 'noindex');
    res.setHeader('Cache-Control', 'private, no-store');

    if (lowerType.includes('text/html') || lowerType.includes('application/xhtml+xml')) {
      const html = response.body.toString('utf8');
      const rewritten = rewriteAtlasProxyHtml(html, finalUrl);
      // Force opaque sandbox origin even if a user opens /api/atlas/proxy directly outside the iframe
      res.setHeader(
        'Content-Security-Policy',
        "sandbox allow-scripts allow-forms allow-popups; frame-ancestors 'self'; object-src 'none'; base-uri 'none'"
      );
      res.status(response.status >= 500 ? 502 : response.status);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return res.send(rewritten);
    }

    if (lowerType.includes('text/css')) {
      const css = response.body.toString('utf8');
      res.status(response.status);
      res.setHeader('Content-Type', 'text/css; charset=utf-8');
      return res.send(rewriteAtlasProxyCss(css, finalUrl));
    }

    if (/(svg|xml|javascript|ecmascript)/i.test(lowerType)) {
      res.setHeader('Content-Security-Policy', "sandbox; frame-ancestors 'self'; object-src 'none'; base-uri 'none'");
    }
    res.status(response.status);
    res.setHeader('Content-Type', contentType);
    return res.send(response.body);
  } catch (err: any) {
    const safeMsg = escapeHtml(err?.message || 'Unable to load website');
    const safeExt = escapeHtml(validatedUrl);
    return res.status(502).send(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Could Not Open Website</title></head><body style="margin:0;background:#0f172a;color:#e2e8f0;font-family:system-ui,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;padding:1.5rem;"><div style="max-width:460px;background:#1e293b;border:1px solid #334155;border-radius:1rem;padding:1.5rem;text-align:center;"><h3 style="margin:0 0 0.5rem;color:#f8fafc;">Unable to Load Page</h3><p style="font-size:0.875rem;color:#94a3b8;margin:0 0 1rem;">${safeMsg}</p><a href="${safeExt}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:0.5rem 1rem;background:#0284c7;color:#fff;text-decoration:none;border-radius:0.5rem;font-size:0.875rem;">Open Directly in New Tab</a></div></body></html>`);
  }
});

app.post('/api/atlas/web', rateLimit(30, 60_000), requireFirebaseAuth, aiQuotaGuard, async (req, res) => {
  try {
    const rawUrl = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
    const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';

    if (!rawUrl && !rawQuery) {
      return res.status(400).json({ error: 'Either a website URL or search query is required.' });
    }
    if (rawUrl.length > 2048 || rawQuery.length > 500) {
      return res.status(400).json({ error: 'URL or search query exceeds maximum allowed length.' });
    }

    if (rawUrl) {
      try {
        const validated = (await validateExternalUrl(rawUrl)).parsed;
        const resolvedUrl = validated.toString();
        const domain = validated.hostname.replace(/^www\./i, '');
        return res.json({
          title: domain || resolvedUrl,
          url: resolvedUrl,
          domain,
          mode: 'live'
        });
      } catch (valErr: any) {
        return res.status(400).json({ error: valErr?.message || 'Invalid or restricted website URL.' });
      }
    }

    const client = createGeminiClient();
    if (!client) {
      return res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server. Add your key in Settings > Secrets to let ATLAS find websites.'
      });
    }

    // Resolve the exact live URL for a search query using Gemini Search Grounding (no overview text)
    const searchPrompt = `Find the official or primary live website URL for: "${rawQuery}"
Return ONLY two lines and nothing else:
TITLE: <site or page name>
URL: <exact canonical https:// URL>`;

    let lastError: any = null;
    for (let i = 0; i < GEMINI_CANDIDATE_MODELS.length; i++) {
      const modelName = GEMINI_CANDIDATE_MODELS[i];
      try {
        const response = await runWithTimeout(
          (signal) =>
            client.models.generateContent({
              model: modelName,
              contents: searchPrompt,
              config: buildGeminiConfig(modelName, { tools: [{ googleSearch: {} }] }, signal)
            }),
          35000,
          `Gemini web search timed out after 35000ms for ${modelName}`
        );

        const rawText = (response?.text || '').trim();
        const titleMatch = rawText.match(/^(?:\*\*)?TITLE:(?:\*\*)?\s*(.+)$/im);
        const urlMatch = rawText.match(/^(?:\*\*)?URL:(?:\*\*)?\s*(?:\[[^\]]*\]\()?(?:[`<]+)?(https?:\/\/[^\s`<>)\]"']+)/im);

        const candidate = response?.candidates?.[0] as any;
        const groundingChunks: any[] = Array.isArray(candidate?.groundingMetadata?.groundingChunks)
          ? candidate.groundingMetadata.groundingChunks
          : [];
        const links = extractAtlasSafeWebLinks(rawText, groundingChunks);

        let resolvedUrl = urlMatch?.[1] ? urlMatch[1].trim().replace(/[),.;`>]+$/, '') : '';
        if (!resolvedUrl) {
          const directNonRedirect = links.find(l => !l.url.includes('vertexaisearch.cloud.google.com/grounding-api-redirect'));
          resolvedUrl = directNonRedirect?.url || links[0]?.url || '';
        }

        // If the best candidate URL is a grounding redirect URL, resolve its real target URL safely
        if (resolvedUrl && resolvedUrl.includes('vertexaisearch.cloud.google.com/grounding-api-redirect')) {
          try {
            const followed = await fetchExternalWithSafeRedirects(resolvedUrl, { method: 'GET', maxBytes: 64 * 1024 });
            resolvedUrl = followed.finalUrl;
          } catch { /* keep resolvedUrl if redirect cannot be followed */ }
        }

        if (resolvedUrl) {
          try {
            const validated = (await validateExternalUrl(resolvedUrl)).parsed;
            resolvedUrl = validated.toString();
            const domain = validated.hostname.replace(/^www\./i, '');
            const cleanTitleRaw = (titleMatch?.[1] || '').replace(/^[`*_\s]+|[`*_\s]+$/g, '');
            const title = (cleanTitleRaw || domain || rawQuery).trim().slice(0, 140);
            return res.json({
              title,
              url: resolvedUrl,
              domain,
              query: rawQuery,
              model: modelName,
              mode: 'live'
            });
          } catch {
            // Invalid/restricted URL returned by model; continue
          }
        }
      } catch (err: any) {
        lastError = err;
        if (isAuthOrKeyError(err)) break;
        if (i < GEMINI_CANDIDATE_MODELS.length - 1) {
          console.info(`ATLAS web URL lookup switching from ${modelName} to fallback (${err?.message || 'unavailable'})`);
          if (isQuotaOrRateLimitError(err)) {
            await sleepMs(Math.min(extractRetryDelayMs(err), 2000));
          }
        }
      }
    }

    const errMsg = String(lastError?.message || 'Could not resolve a live website URL for that search.');
    if (isQuotaOrRateLimitError(lastError)) {
      console.warn('ATLAS web quota exhausted across models:', errMsg);
      return res.status(429).json({
        error: 'Gemini API quota exceeded (429 RESOURCE_EXHAUSTED). Please wait a moment and retry, or upgrade to a billing-enabled API key in Settings > Secrets.'
      });
    }
    if (isAuthOrKeyError(lastError)) {
      console.warn('ATLAS web auth/key error:', errMsg);
      return res.status(Number(lastError?.status) === 403 ? 403 : 400).json({
        error: `Gemini API key error: ${errMsg}. Please verify your key in Settings > Secrets.`
      });
    }
    return res.status(502).json({ error: errMsg });
  } catch (error: any) {
    logSecurityEvent({
      event: 'server_error',
      path: '/api/atlas/web',
      detail: error?.message || 'ATLAS web endpoint error'
    });
    return res.status(500).json({ error: 'Failed to resolve website URL' });
  }
});

// ============================================================================
// Maps Tile & Geocode Proxy (Keeps MAPTILER_KEY strictly server-side)
// ============================================================================

const MAPTILER_STYLE_MAP: Record<string, { mapId: string; ext: 'png' | 'jpg' }> = {
  streets: { mapId: 'streets-v2', ext: 'png' },
  satellite: { mapId: 'hybrid', ext: 'jpg' },
  topo: { mapId: 'topo-v2', ext: 'png' },
  dark: { mapId: 'dataviz-dark', ext: 'png' },
  light: { mapId: 'dataviz-light', ext: 'png' }
};

app.get('/api/maps/config', requireProxyAuth, (_req, res) => {
  res.json({ hasMapTilerKey: !!process.env.MAPTILER_KEY?.trim() });
});

app.get('/api/maps/tiles/:style/:z/:x/:y', rateLimit(240, 60_000), requireProxyAuth, async (req, res) => {
  const key = process.env.MAPTILER_KEY?.trim();
  if (!key) {
    return res.status(503).json({ error: 'MapTiler key not configured on server' });
  }
  const styleCfg = MAPTILER_STYLE_MAP[req.params.style];
  const z = parseInt(req.params.z, 10);
  const x = parseInt(req.params.x, 10);
  const y = parseInt(req.params.y, 10);
  if (!styleCfg || Number.isNaN(z) || Number.isNaN(x) || Number.isNaN(y) || z < 0 || z > 22 || x < 0 || y < 0 || x >= (1 << z) || y >= (1 << z)) {
    return res.status(400).json({ error: 'Invalid tile parameters' });
  }
  try {
    const upstreamUrl = `https://api.maptiler.com/maps/${styleCfg.mapId}/${z}/${x}/${y}.${styleCfg.ext}?key=${encodeURIComponent(key)}`;
    const upstream = await fetch(upstreamUrl, { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) {
      return res.status(upstream.status).send('Upstream tile error');
    }
    const contentLen = parseInt(upstream.headers.get('content-length') || '0', 10);
    if (contentLen > 4 * 1024 * 1024) {
      return res.status(413).send('Tile payload too large');
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', upstream.headers.get('content-type') || (styleCfg.ext === 'jpg' ? 'image/jpeg' : 'image/png'));
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(buf);
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || 'Tile fetch failed' });
  }
});

app.get('/api/maps/geocode', rateLimit(60, 60_000), requireProxyAuth, async (req, res) => {
  const query = String(req.query.q || '').trim();
  if (!query || query.length > 200) {
    return res.status(400).json({ error: 'Query parameter q (1-200 chars) is required' });
  }
  const key = process.env.MAPTILER_KEY?.trim();
  if (key) {
    try {
      const mtUrl = `https://api.maptiler.com/geocoding/${encodeURIComponent(query)}.json?key=${encodeURIComponent(key)}&limit=6`;
      const resp = await fetch(mtUrl, { signal: AbortSignal.timeout(6000) });
      if (resp.ok) {
        const data = await resp.json();
        if (data && Array.isArray(data.features)) {
          return res.json({
            source: 'maptiler',
            results: data.features.map((f: any) => ({
              id: f.id || `mt_${crypto.randomUUID()}`,
              name: f.text || f.place_name?.split(',')[0] || query,
              displayName: f.place_name || f.text,
              lon: f.geometry.coordinates[0],
              lat: f.geometry.coordinates[1],
              category: f.properties?.category || f.place_type?.[0]
            }))
          });
        }
      }
    } catch { /* fall through to Nominatim */ }
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(query)}&addressdetails=1&limit=6`;
    const nomResp = await fetch(nomUrl, {
      headers: {
        'Accept-Language': 'en',
        'User-Agent': 'MashOS-Maps/1.8.0'
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!nomResp.ok) return res.json({ source: 'nominatim', results: [] });
    const nomData = await nomResp.json();
    return res.json({
      source: 'nominatim',
      results: Array.isArray(nomData)
        ? nomData.map((item: any) => ({
            id: `nom_${item.place_id || crypto.randomUUID()}`,
            name: item.name || item.display_name?.split(',')[0] || query,
            displayName: item.display_name,
            lat: parseFloat(item.lat),
            lon: parseFloat(item.lon),
            type: item.type,
            category: item.class
          }))
        : []
    });
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || 'Geocode failed', results: [] });
  }
});

app.get('/api/maps/reverse', rateLimit(60, 60_000), async (req, res) => {
  const lat = Number(req.query.lat);
  const lon = Number(req.query.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    return res.status(400).json({ error: 'Valid lat (-90..90) and lon (-180..180) are required' });
  }

  const key = process.env.MAPTILER_KEY?.trim();
  if (key) {
    try {
      const mtUrl = `https://api.maptiler.com/geocoding/${lon},${lat}.json?key=${encodeURIComponent(key)}&limit=1`;
      const resp = await fetch(mtUrl, { signal: AbortSignal.timeout(6000) });
      if (resp.ok) {
        const data = await resp.json();
        const feat = data && Array.isArray(data.features) ? data.features[0] : null;
        if (feat) {
          return res.json({
            source: 'maptiler',
            name: feat.text || feat.place_name?.split(',')[0] || 'Detected Location',
            displayName: feat.place_name || feat.text || `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
            lat,
            lon
          });
        }
      }
    } catch { /* fall through to Nominatim */ }
  }

  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${encodeURIComponent(lat.toFixed(6))}&lon=${encodeURIComponent(lon.toFixed(6))}&zoom=18&addressdetails=1`;
    const nomResp = await fetch(nomUrl, {
      headers: {
        'Accept-Language': 'en',
        'User-Agent': 'MashOS-Maps/1.8.0'
      },
      signal: AbortSignal.timeout(6000)
    });
    if (!nomResp.ok) {
      return res.json({
        source: 'coords',
        name: 'Detected Location',
        displayName: `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
        lat,
        lon
      });
    }
    const item = await nomResp.json();
    const addr = item?.address || {};
    const street = [addr.house_number, addr.road].filter(Boolean).join(' ').trim();
    const locality = addr.neighbourhood || addr.suburb || addr.city_district || addr.city || addr.town || addr.village || '';
    const shortName = item?.name || street || locality || item?.display_name?.split(',')[0] || 'Detected Location';
    return res.json({
      source: 'nominatim',
      name: shortName,
      displayName: item?.display_name || [street, locality, addr.country].filter(Boolean).join(', ') || `${lat.toFixed(5)}, ${lon.toFixed(5)}`,
      address: addr,
      lat,
      lon
    });
  } catch (err: any) {
    return res.status(502).json({ error: err?.message || 'Reverse geocode failed' });
  }
});

// ============================================================================
// Geolocation Endpoint (Strict IP validation — never trusts spoofable headers)
// ============================================================================

app.get('/api/locate', rateLimit(30, 60_000), async (req, res) => {
  try {
    const clientIp = normalizeClientIp(req.ip || req.socket.remoteAddress);
    const isValidPublicIp = net.isIP(clientIp) !== 0 && !isRestrictedIp(clientIp);
    // Avoid resolving the server's own datacenter IP when behind a local/private hop;
    // let the browser perform direct IP geolocation from its own network IP instead.
    if (!isValidPublicIp) {
      return res.status(404).json({ success: false, error: 'Public client IP unavailable' });
    }

    const ipResp = await fetch(`https://ipwho.is/${encodeURIComponent(clientIp)}`, { signal: AbortSignal.timeout(4500) });
    if (ipResp.ok) {
      const data = await ipResp.json();
      const lat = Number(data?.latitude);
      const lon = Number(data?.longitude);
      if (data && data.success !== false && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        return res.json({
          success: true,
          latitude: lat,
          longitude: lon,
          city: data.city || '',
          region: data.region || '',
          country: data.country || '',
          source: 'ipwho.is'
        });
      }
    }

    const altResp = await fetch(`https://ipapi.co/${encodeURIComponent(clientIp)}/json/`, { signal: AbortSignal.timeout(4000) });
    if (altResp.ok) {
      const altData = await altResp.json();
      const lat = Number(altData?.latitude);
      const lon = Number(altData?.longitude);
      if (altData && Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
        return res.json({
          success: true,
          latitude: lat,
          longitude: lon,
          city: altData.city || '',
          region: altData.region || '',
          country: altData.country_name || '',
          source: 'ipapi.co'
        });
      }
    }

    return res.status(404).json({ success: false, error: 'Could not determine coordinates' });
  } catch (err: any) {
    logSecurityEvent({
      event: 'server_error',
      path: '/api/locate',
      detail: err?.message || 'Locate failed'
    });
    return res.status(500).json({ success: false, error: 'Unable to determine location' });
  }
});

// ============================================================================
// Host Python Execution Disabled — Executed in Client-Side Web Worker Sandbox
// ============================================================================

app.post('/api/python/test', rateLimit(30, 60_000), requireFirebaseAuth, (_req, res) => {
  return res.status(410).json({
    success: false,
    error: 'Host Python execution is disabled for security. Python runs in the isolated client Web Worker sandbox.'
  });
});

app.post('/api/python/run', rateLimit(30, 60_000), requireFirebaseAuth, (_req, res) => {
  return res.status(410).json({
    success: false,
    error: 'Host Python execution is disabled for security. Python runs in the isolated client Web Worker sandbox.'
  });
});

// ============================================================================
// Web Push (VAPID) Notification Endpoints
// ============================================================================

interface VapidKeysConfig {
  publicKey: string;
  privateKey: string;
  subject: string;
}

function resolveVapidKeys(): VapidKeysConfig | null {
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();
  const envSubject = process.env.VAPID_SUBJECT?.trim() || 'mailto:admin@mashos.local';
  if (envPublic && envPrivate) {
    return { publicKey: envPublic, privateKey: envPrivate, subject: envSubject };
  }
  const vapidPath = path.join(process.cwd(), '.mash_vapid_keys.json');
  try {
    if (fs.existsSync(vapidPath)) {
      const parsed = JSON.parse(fs.readFileSync(vapidPath, 'utf8'));
      if (parsed?.publicKey && parsed?.privateKey) {
        return {
          publicKey: String(parsed.publicKey),
          privateKey: String(parsed.privateKey),
          subject: String(parsed.subject || envSubject)
        };
      }
    }
    const generated = webpush.generateVAPIDKeys();
    const cfg = { publicKey: generated.publicKey, privateKey: generated.privateKey, subject: envSubject };
    fs.writeFileSync(vapidPath, JSON.stringify(cfg), { mode: 0o600 });
    return cfg;
  } catch (err) {
    console.warn('Could not initialize VAPID keys:', err);
    return null;
  }
}

const VAPID_CONFIG = resolveVapidKeys();
if (VAPID_CONFIG) {
  try {
    webpush.setVapidDetails(VAPID_CONFIG.subject, VAPID_CONFIG.publicKey, VAPID_CONFIG.privateKey);
  } catch (err) {
    console.warn('webpush.setVapidDetails failed:', err);
  }
}

interface StoredPushSub {
  endpoint: string;
  expirationTime?: number | null;
  keys: {
    p256dh: string;
    auth: string;
  };
}

const pushSubscriptionsByUid = new Map<string, StoredPushSub[]>();

app.get('/api/push/config', (_req, res) => {
  res.json({
    enabled: !!VAPID_CONFIG,
    publicKey: VAPID_CONFIG?.publicKey || null
  });
});

app.post('/api/push/subscribe', rateLimit(30, 60_000), requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  if (!req.authUid) return res.status(401).json({ error: 'Unauthorized' });
  if (!VAPID_CONFIG) return res.status(503).json({ error: 'Web Push VAPID configuration unavailable' });

  const sub = req.body?.subscription;
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint.trim() : '';
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh.trim() : '';
  const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth.trim() : '';

  if (!endpoint || !endpoint.startsWith('https://') || endpoint.length > 2048 || !p256dh || p256dh.length > 512 || !auth || auth.length > 512) {
    return res.status(400).json({ error: 'Valid HTTPS Web Push subscription with keys is required' });
  }

  try {
    await validateExternalUrl(endpoint);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Push endpoint rejected by network security policy' });
  }

  const list = pushSubscriptionsByUid.get(req.authUid) || [];
  const filtered = list.filter((s) => s.endpoint !== endpoint).slice(-9);
  filtered.push({
    endpoint,
    expirationTime: typeof sub.expirationTime === 'number' ? sub.expirationTime : null,
    keys: { p256dh, auth }
  });
  pushSubscriptionsByUid.set(req.authUid, filtered);
  return res.json({ ok: true, count: filtered.length });
});

app.delete('/api/push/subscribe', rateLimit(30, 60_000), requireFirebaseAuth, (req: AuthenticatedRequest, res) => {
  if (!req.authUid) return res.status(401).json({ error: 'Unauthorized' });
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';
  if (!endpoint) {
    pushSubscriptionsByUid.delete(req.authUid);
    return res.json({ ok: true, count: 0 });
  }
  const existing = pushSubscriptionsByUid.get(req.authUid) || [];
  const next = existing.filter((s) => s.endpoint !== endpoint);
  if (next.length) pushSubscriptionsByUid.set(req.authUid, next);
  else pushSubscriptionsByUid.delete(req.authUid);
  return res.json({ ok: true, count: next.length });
});

app.post('/api/push/notify', rateLimit(30, 60_000), requireFirebaseAuth, async (req: AuthenticatedRequest, res) => {
  if (!req.authUid) return res.status(401).json({ error: 'Unauthorized' });
  if (!VAPID_CONFIG) return res.status(503).json({ error: 'Web Push VAPID configuration unavailable' });

  const title = String(req.body?.title || '').trim().slice(0, 180);
  const body = String(req.body?.body || '').trim().slice(0, 1000);
  const appId = typeof req.body?.appId === 'string' ? req.body.appId.trim().slice(0, 64) : undefined;
  const tag = typeof req.body?.tag === 'string' ? req.body.tag.trim().slice(0, 128) : undefined;
  if (!title) return res.status(400).json({ error: 'Notification title is required' });

  const subs = pushSubscriptionsByUid.get(req.authUid) || [];
  if (!subs.length) {
    return res.json({ ok: true, sent: 0, failed: 0, activeSubscriptions: 0 });
  }

  let sent = 0;
  let failed = 0;
  const surviving: StoredPushSub[] = [];

  for (const sub of subs) {
    try {
      await webpush.sendNotification(
        sub,
        JSON.stringify({ title, body, appId, tag, url: appId ? `/?openApp=${encodeURIComponent(appId)}` : '/' }),
        { TTL: 300 }
      );
      sent += 1;
      surviving.push(sub);
    } catch (err: any) {
      const code = Number(err?.statusCode || 0);
      if (code === 404 || code === 410) {
        // Subscription expired — drop cleanly
      } else {
        surviving.push(sub);
      }
      failed += 1;
    }
  }

  if (surviving.length) pushSubscriptionsByUid.set(req.authUid, surviving);
  else pushSubscriptionsByUid.delete(req.authUid);

  return res.json({ ok: true, sent, failed, activeSubscriptions: surviving.length });
});

// ============================================================================
// MashOS Mail (Gmail API v1 Server Proxy)
// ============================================================================

app.use('/api/mail', (req, res, next) => {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (!acceptEnc.includes('gzip')) return next();
  const origJson = res.json.bind(res);
  res.json = ((body: any) => {
    try {
      const jsonStr = JSON.stringify(body);
      if (jsonStr.length < 1024 || res.headersSent) {
        return origJson(body);
      }
      zlib.gzip(Buffer.from(jsonStr, 'utf8'), { level: 1 }, (err, compressed) => {
        if (err || res.headersSent) {
          return origJson(body);
        }
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        return res.send(compressed);
      });
      return res;
    } catch {
      return origJson(body);
    }
  }) as any;
  return next();
});

registerMailRoutes(app, { requireFirebaseAuth, rateLimit });

// Shared OpenRouter streaming backend for Grok, DeepSeek, and Meta AI apps
registerOpenRouterRoutes(app, { requireFirebaseAuth, rateLimit, aiQuotaGuard });

// Dedicated Gemini app streaming backend (uses GEMINI_APP_API_KEY via Interactions API)
registerGeminiAppRoutes(app, { requireFirebaseAuth, rateLimit, aiQuotaGuard });

// ============================================================================
// YouTube Live Data & oEmbed Proxy (hardcoded youtube/google hosts, SSRF-safe)
// ============================================================================

const YT_VIDEO_ID_RE = /^[a-zA-Z0-9_-]{11}$/;
const YT_LIST_ID_RE = /^[a-zA-Z0-9_-]{10,64}$/;
const YT_CHANNEL_ID_RE = /^UC[a-zA-Z0-9_-]{18,32}$/;
const YT_HANDLE_RE = /^@[a-zA-Z0-9._-]{2,40}$/;

const YT_FETCH_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
  Accept: 'text/html,application/xhtml+xml'
};

interface YouTubeSearchItem {
  id: string;
  title: string;
  channel: string;
  channelId?: string;
  channelAvatar?: string;
  duration: string;
  views: string;
  publishedText: string;
  thumbnail: string;
  isShort?: boolean;
}

interface YouTubeCommentItem {
  id: string;
  author: string;
  avatar: string;
  text: string;
  likes: string;
  published: string;
}

function readYtText(field: any): string {
  if (!field) return '';
  if (typeof field === 'string') return field;
  if (typeof field.simpleText === 'string') return field.simpleText;
  if (typeof field.content === 'string') return field.content;
  if (Array.isArray(field.runs)) {
    return field.runs.map((r: any) => (typeof r?.text === 'string' ? r.text : '')).join('');
  }
  return '';
}

function safeYtImageUrl(url: unknown): string {
  const s = String(url || '').trim();
  if (!s) return '';
  if (/^https:\/\/(i\.ytimg\.com|yt3\.ggpht\.com|yt3\.googleusercontent\.com)\//i.test(s)) return s;
  return '';
}

function formatCompactCount(numStr: string): string {
  const n = Number(numStr);
  if (!Number.isFinite(n) || n < 0) return '';
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B views`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K views`;
  return `${n.toLocaleString()} views`;
}

function formatDurationSeconds(secStr: string): string {
  const total = Number(secStr);
  if (!Number.isFinite(total) || total <= 0) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function extractYtJsonVar(html: string, markers: string[]): any | null {
  for (const marker of markers) {
    const startIdx = html.indexOf(marker);
    if (startIdx === -1) continue;
    const jsonStart = html.indexOf('{', startIdx + marker.length);
    if (jsonStart === -1) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = jsonStart; i < html.length; i++) {
      const ch = html[i];
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(html.slice(jsonStart, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

function extractYtInitialData(html: string): any | null {
  return extractYtJsonVar(html, ['var ytInitialData = ', 'window["ytInitialData"] = ', 'ytInitialData = ']);
}

function extractYtPlayerResponse(html: string): any | null {
  return extractYtJsonVar(html, ['var ytInitialPlayerResponse = ', 'window["ytInitialPlayerResponse"] = ', 'ytInitialPlayerResponse = ']);
}

function parseLockupViewModel(lu: any, fallbackChannel = '', fallbackChannelId = ''): YouTubeSearchItem | null {
  const id = typeof lu?.contentId === 'string' ? lu.contentId.trim() : '';
  if (!YT_VIDEO_ID_RE.test(id)) return null;
  const title = readYtText(lu?.metadata?.lockupMetadataViewModel?.title).trim();
  if (!title) return null;

  const rows: any[] = lu?.metadata?.lockupMetadataViewModel?.metadata?.contentMetadataViewModel?.metadataRows || [];
  let channel = fallbackChannel;
  let views = '';
  let publishedText = '';

  const allParts: Array<{ text: string; aria: string }> = [];
  for (const row of rows) {
    for (const part of row?.metadataParts || []) {
      const text = readYtText(part?.text).trim();
      const aria = String(part?.accessibilityLabel || '').toLowerCase();
      if (text) allParts.push({ text, aria });
    }
  }

  for (const p of allParts) {
    if (/view/i.test(p.aria) || /view/i.test(p.text)) {
      views = /view/i.test(p.text) ? p.text : `${p.text} views`;
    } else if (/ago|streamed|premiered|live/i.test(p.aria) || /ago|streamed|premiered/i.test(p.text)) {
      publishedText = p.text;
    } else if (!channel && !/^\d/.test(p.text)) {
      channel = p.text;
    }
  }

  let duration = '';
  const overlays: any[] = lu?.contentImage?.thumbnailViewModel?.overlays || [];
  for (const ov of overlays) {
    const badgeList: any[] = Array.isArray(ov?.thumbnailBottomOverlayViewModel?.badges)
      ? ov.thumbnailBottomOverlayViewModel.badges
      : (ov?.thumbnailOverlayTimeStatusRenderer ? [ov.thumbnailOverlayTimeStatusRenderer] : []);
    for (const b of badgeList) {
      const txt = readYtText(b?.thumbnailBadgeViewModel?.text || b?.text).trim();
      if (txt && txt.length <= 16) {
        duration = txt;
        break;
      }
    }
    if (duration) break;
  }

  const avatarSources: any[] =
    lu?.metadata?.lockupMetadataViewModel?.image?.decoratedAvatarViewModel?.avatar?.avatarViewModel?.image?.sources || [];
  const channelAvatar = avatarSources.length ? safeYtImageUrl(avatarSources[0]?.url) : '';

  return {
    id,
    title,
    channel: channel || 'YouTube',
    channelId: fallbackChannelId || undefined,
    channelAvatar: channelAvatar || undefined,
    duration,
    views,
    publishedText,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
  };
}

function collectYouTubeVideos(
  node: any,
  out: YouTubeSearchItem[],
  seen: Set<string>,
  limit = 24,
  fallbackChannel = '',
  fallbackChannelId = ''
) {
  if (!node || typeof node !== 'object' || out.length >= limit) return;

  if (node.videoRenderer && typeof node.videoRenderer === 'object') {
    const v = node.videoRenderer;
    const id = typeof v.videoId === 'string' ? v.videoId.trim() : '';
    if (YT_VIDEO_ID_RE.test(id) && !seen.has(id)) {
      const title = readYtText(v.title).trim();
      if (title) {
        seen.add(id);
        const ownerRuns = v.ownerText?.runs || v.longBylineText?.runs || [];
        const channelIdRaw = ownerRuns?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
        const avatarArr = v.channelThumbnailSupportedRenderers?.channelThumbnailWithLinkRenderer?.thumbnail?.thumbnails || [];
        out.push({
          id,
          title,
          channel: readYtText(v.ownerText || v.longBylineText || v.shortBylineText).trim() || fallbackChannel || 'YouTube',
          channelId: YT_CHANNEL_ID_RE.test(channelIdRaw) ? channelIdRaw : (fallbackChannelId || undefined),
          channelAvatar: avatarArr.length ? safeYtImageUrl(avatarArr[0]?.url) : undefined,
          duration: readYtText(v.lengthText).trim() || '',
          views: readYtText(v.shortViewCountText || v.viewCountText).trim() || '',
          publishedText: readYtText(v.publishedTimeText).trim() || '',
          thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
        });
      }
    }
    return;
  }

  if (node.compactVideoRenderer && typeof node.compactVideoRenderer === 'object') {
    const v = node.compactVideoRenderer;
    const id = typeof v.videoId === 'string' ? v.videoId.trim() : '';
    if (YT_VIDEO_ID_RE.test(id) && !seen.has(id)) {
      const title = readYtText(v.title).trim();
      if (title) {
        seen.add(id);
        const ownerRuns = v.longBylineText?.runs || v.shortBylineText?.runs || [];
        const channelIdRaw = ownerRuns?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '';
        out.push({
          id,
          title,
          channel: readYtText(v.longBylineText || v.shortBylineText).trim() || fallbackChannel || 'YouTube',
          channelId: YT_CHANNEL_ID_RE.test(channelIdRaw) ? channelIdRaw : (fallbackChannelId || undefined),
          duration: readYtText(v.lengthText).trim() || '',
          views: readYtText(v.shortViewCountText || v.viewCountText).trim() || '',
          publishedText: readYtText(v.publishedTimeText).trim() || '',
          thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`
        });
      }
    }
    return;
  }

  if (node.lockupViewModel && typeof node.lockupViewModel === 'object') {
    const parsed = parseLockupViewModel(node.lockupViewModel, fallbackChannel, fallbackChannelId);
    if (parsed && !seen.has(parsed.id)) {
      seen.add(parsed.id);
      out.push(parsed);
    }
    return;
  }

  if (Array.isArray(node)) {
    for (const item of node) {
      collectYouTubeVideos(item, out, seen, limit, fallbackChannel, fallbackChannelId);
      if (out.length >= limit) return;
    }
    return;
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectYouTubeVideos(val, out, seen, limit, fallbackChannel, fallbackChannelId);
      if (out.length >= limit) return;
    }
  }
}

function collectYouTubeShorts(node: any, out: YouTubeSearchItem[], seen: Set<string>, limit = 20) {
  if (!node || typeof node !== 'object' || out.length >= limit) return;
  if (node.shortsLockupViewModel && typeof node.shortsLockupViewModel === 'object') {
    const sh = node.shortsLockupViewModel;
    const id = String(sh?.onTap?.innertubeCommand?.reelWatchEndpoint?.videoId || '').trim();
    if (YT_VIDEO_ID_RE.test(id) && !seen.has(id)) {
      seen.add(id);
      const primary = readYtText(sh?.overlayMetadata?.primaryText).trim();
      const secondary = readYtText(sh?.overlayMetadata?.secondaryText).trim();
      const acc = String(sh?.accessibilityText || '').trim();
      const title = primary || acc.split(',')[0]?.trim() || 'YouTube Short';
      out.push({
        id,
        title,
        channel: 'YouTube Shorts',
        duration: 'SHORT',
        views: secondary || '',
        publishedText: '',
        thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        isShort: true
      });
    }
    return;
  }
  if (Array.isArray(node)) {
    for (const item of node) {
      collectYouTubeShorts(item, out, seen, limit);
      if (out.length >= limit) return;
    }
    return;
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectYouTubeShorts(val, out, seen, limit);
      if (out.length >= limit) return;
    }
  }
}

app.get('/api/youtube/suggest', rateLimit(120, 60_000), async (req, res) => {
  const q = String(req.query?.q || '').trim().slice(0, 100);
  if (!q) return res.json({ suggestions: [] });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&q=${encodeURIComponent(q)}`;
    const response = await fetch(url, { signal: controller.signal, headers: YT_FETCH_HEADERS });
    if (!response.ok) return res.json({ suggestions: [] });
    const data = await response.json() as any;
    const suggestions = Array.isArray(data?.[1])
      ? data[1].filter((s: unknown) => typeof s === 'string').slice(0, 8)
      : [];
    return res.json({ suggestions });
  } catch {
    return res.json({ suggestions: [] });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/youtube/search', rateLimit(60, 60_000), async (req, res) => {
  const q = String(req.query?.q || '').trim().slice(0, 140);
  if (!q) {
    return res.status(400).json({ error: 'Search query is required.' });
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en&gl=US`;
    const response = await fetch(targetUrl, { signal: controller.signal, headers: YT_FETCH_HEADERS });
    if (!response.ok) {
      return res.status(502).json({ error: `YouTube returned HTTP ${response.status}.`, videos: [] });
    }
    const html = await response.text();
    const initialData = extractYtInitialData(html);
    if (!initialData) {
      return res.status(502).json({ error: 'Could not parse live YouTube results right now. Try pasting a YouTube video link.', videos: [] });
    }
    const videos: YouTubeSearchItem[] = [];
    collectYouTubeVideos(initialData, videos, new Set<string>(), 28);
    return res.json({ query: q, videos });
  } catch (err: any) {
    const msg = err?.name === 'AbortError'
      ? 'YouTube search timed out. Try again or paste a direct video link.'
      : 'Unable to reach YouTube search right now. Try pasting a direct video link.';
    return res.status(502).json({ error: msg, videos: [] });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/youtube/shorts', rateLimit(40, 60_000), async (req, res) => {
  const q = String(req.query?.q || 'shorts viral').trim().slice(0, 100) || 'shorts viral';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const targetUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en&gl=US`;
    const response = await fetch(targetUrl, { signal: controller.signal, headers: YT_FETCH_HEADERS });
    if (!response.ok) {
      return res.status(502).json({ error: `YouTube returned HTTP ${response.status}.`, shorts: [] });
    }
    const html = await response.text();
    const initialData = extractYtInitialData(html);
    const shorts: YouTubeSearchItem[] = [];
    if (initialData) collectYouTubeShorts(initialData, shorts, new Set<string>(), 20);
    return res.json({ query: q, shorts });
  } catch {
    return res.status(502).json({ error: 'Unable to load Shorts right now.', shorts: [] });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/youtube/watch', rateLimit(60, 60_000), async (req, res) => {
  const videoId = String(req.query?.v || '').trim();
  if (!YT_VIDEO_ID_RE.test(videoId)) {
    return res.status(400).json({ error: 'Valid YouTube video ID is required.' });
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const watchUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}&hl=en&gl=US`;
    const response = await fetch(watchUrl, { signal: controller.signal, headers: YT_FETCH_HEADERS });
    if (!response.ok) {
      return res.status(502).json({ error: `YouTube returned HTTP ${response.status}.` });
    }
    const html = await response.text();
    const initialData = extractYtInitialData(html);
    const playerData = extractYtPlayerResponse(html);
    const vd = playerData?.videoDetails || {};

    const twoCol = initialData?.contents?.twoColumnWatchNextResults;
    const contents: any[] = twoCol?.results?.results?.contents || [];
    const primary = contents.find((c) => c?.videoPrimaryInfoRenderer)?.videoPrimaryInfoRenderer;
    const secondary = contents.find((c) => c?.videoSecondaryInfoRenderer)?.videoSecondaryInfoRenderer;
    const owner = secondary?.owner?.videoOwnerRenderer;

    const topButtons: any[] = primary?.videoActions?.menuRenderer?.topLevelButtons || [];
    let likes = '';
    for (const btn of topButtons) {
      const vmTitle =
        btn?.segmentedLikeDislikeButtonViewModel?.likeButtonViewModel?.likeButtonViewModel?.toggleButtonViewModel?.toggleButtonViewModel?.defaultButtonViewModel?.buttonViewModel?.title;
      if (typeof vmTitle === 'string' && vmTitle.trim()) {
        likes = vmTitle.trim();
        break;
      }
      const legacy = readYtText(btn?.segmentedLikeDislikeButtonRenderer?.likeButton?.toggleButtonRenderer?.defaultText);
      if (legacy) {
        likes = legacy.trim();
        break;
      }
    }

    const ownerAvatarArr: any[] = owner?.thumbnail?.thumbnails || [];
    const channelId = String(vd?.channelId || owner?.title?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.browseId || '').trim();
    const related: YouTubeSearchItem[] = [];
    const secResults = twoCol?.secondaryResults?.secondaryResults;
    if (secResults) collectYouTubeVideos(secResults, related, new Set<string>([videoId]), 20);

    // Fetch real YouTube comments via InnerTube next endpoint when continuation token is present
    const comments: YouTubeCommentItem[] = [];
    const apiKey = (html.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1] || '';
    const clientVer = (html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/) || [])[1] || '2.20250101.00.00';
    const commentSec = contents.find((c) => c?.itemSectionRenderer?.sectionIdentifier === 'comment-item-section');
    const contToken = commentSec?.itemSectionRenderer?.contents?.[0]?.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token || '';

    if (apiKey && contToken) {
      try {
        const cCtrl = new AbortController();
        const cTimer = setTimeout(() => cCtrl.abort(), 4500);
        try {
          const cResp = await fetch(`https://www.youtube.com/youtubei/v1/next?key=${encodeURIComponent(apiKey)}`, {
            method: 'POST',
            signal: cCtrl.signal,
            headers: { ...YT_FETCH_HEADERS, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              context: { client: { hl: 'en', gl: 'US', clientName: 'WEB', clientVersion: clientVer } },
              continuation: contToken
            })
          });
          if (cResp.ok) {
            const cData = await cResp.json() as any;
            const muts: any[] = cData?.frameworkUpdates?.entityBatchUpdate?.mutations || [];
            for (const m of muts) {
              const p = m?.payload?.commentEntityPayload;
              if (!p) continue;
              const text = String(p?.properties?.content?.content || '').trim();
              if (!text) continue;
              comments.push({
                id: String(p?.properties?.commentId || comments.length),
                author: String(p?.author?.displayName || 'YouTube User'),
                avatar: safeYtImageUrl(p?.author?.avatarThumbnailUrl),
                text: text.slice(0, 1200),
                likes: String(p?.toolbar?.likeCountNotliked || '').trim(),
                published: String(p?.properties?.publishedTime || '').trim()
              });
              if (comments.length >= 20) break;
            }
          }
        } finally {
          clearTimeout(cTimer);
        }
      } catch {
        // Comments are best-effort; never fail watch page if YouTube omits them
      }
    }

    return res.json({
      video: {
        id: videoId,
        title: String(vd?.title || readYtText(primary?.title) || 'YouTube Video').slice(0, 240),
        channel: String(vd?.author || readYtText(owner?.title) || 'YouTube').slice(0, 120),
        channelId: YT_CHANNEL_ID_RE.test(channelId) ? channelId : '',
        channelAvatar: ownerAvatarArr.length ? safeYtImageUrl(ownerAvatarArr[ownerAvatarArr.length - 1]?.url || ownerAvatarArr[0]?.url) : '',
        subscriberCount: readYtText(owner?.subscriberCountText).trim(),
        views: vd?.viewCount ? formatCompactCount(String(vd.viewCount)) : readYtText(primary?.viewCount?.videoViewCountRenderer?.shortViewCount).trim(),
        exactViews: vd?.viewCount ? `${Number(vd.viewCount).toLocaleString()} views` : '',
        likes,
        publishedText: readYtText(primary?.dateText).trim(),
        duration: vd?.lengthSeconds ? formatDurationSeconds(String(vd.lengthSeconds)) : '',
        description: String(vd?.shortDescription || '').slice(0, 8000),
        isLive: Boolean(vd?.isLiveContent),
        thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
      },
      related,
      comments
    });
  } catch (err: any) {
    return res.status(502).json({
      error: err?.name === 'AbortError' ? 'Timed out loading video details.' : 'Unable to load video details right now.'
    });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/youtube/channel', rateLimit(40, 60_000), async (req, res) => {
  const id = String(req.query?.id || '').trim();
  let channelUrl = '';
  if (YT_CHANNEL_ID_RE.test(id)) {
    channelUrl = `https://www.youtube.com/channel/${encodeURIComponent(id)}/videos?hl=en&gl=US`;
  } else if (YT_HANDLE_RE.test(id)) {
    channelUrl = `https://www.youtube.com/${encodeURIComponent(id)}/videos?hl=en&gl=US`;
  } else {
    return res.status(400).json({ error: 'Valid YouTube channel ID or @handle is required.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(channelUrl, { signal: controller.signal, headers: YT_FETCH_HEADERS });
    if (!response.ok) {
      return res.status(502).json({ error: `YouTube returned HTTP ${response.status}.` });
    }
    const html = await response.text();
    const initialData = extractYtInitialData(html);
    if (!initialData) {
      return res.status(502).json({ error: 'Unable to parse channel data right now.' });
    }
    const meta = initialData?.metadata?.channelMetadataRenderer || {};
    const headerVm = initialData?.header?.pageHeaderRenderer?.content?.pageHeaderViewModel;
    const rows: any[] = headerVm?.metadata?.contentMetadataViewModel?.metadataRows || [];
    let handle = '';
    let subscribers = '';
    for (const row of rows) {
      for (const part of row?.metadataParts || []) {
        const txt = readYtText(part?.text).trim();
        if (txt.startsWith('@') && !handle) handle = txt;
        else if (/subscriber/i.test(txt) && !subscribers) subscribers = txt;
        else if (!subscribers && /^\d[\d.,]*[KMB]?$/i.test(txt)) subscribers = `${txt} subscribers`;
      }
    }
    const resolvedId = YT_CHANNEL_ID_RE.test(String(meta?.externalId || '')) ? String(meta.externalId) : (YT_CHANNEL_ID_RE.test(id) ? id : '');
    const channelName = String(meta?.title || headerVm?.title?.dynamicTextViewModel?.text?.content || 'YouTube Channel').slice(0, 120);
    const avatarArr: any[] = meta?.avatar?.thumbnails || [];
    const videos: YouTubeSearchItem[] = [];
    collectYouTubeVideos(initialData?.contents, videos, new Set<string>(), 24, channelName, resolvedId);

    return res.json({
      channel: {
        id: resolvedId,
        name: channelName,
        handle: handle || (YT_HANDLE_RE.test(id) ? id : ''),
        subscribers,
        avatar: avatarArr.length ? safeYtImageUrl(avatarArr[avatarArr.length - 1]?.url || avatarArr[0]?.url) : '',
        description: String(meta?.description || '').slice(0, 2000),
        url: resolvedId ? `https://www.youtube.com/channel/${resolvedId}` : `https://www.youtube.com/${handle || id}`
      },
      videos
    });
  } catch {
    return res.status(502).json({ error: 'Unable to load channel right now.' });
  } finally {
    clearTimeout(timeout);
  }
});

app.get('/api/youtube/oembed', rateLimit(60, 60_000), async (req, res) => {
  const videoId = String(req.query?.v || '').trim();
  const listId = String(req.query?.list || '').trim();
  let canonicalUrl = '';
  if (videoId && YT_VIDEO_ID_RE.test(videoId)) {
    canonicalUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  } else if (listId && YT_LIST_ID_RE.test(listId)) {
    canonicalUrl = `https://www.youtube.com/playlist?list=${encodeURIComponent(listId)}`;
  } else {
    return res.status(400).json({ error: 'Valid YouTube video ID or playlist ID is required.' });
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`;
    const response = await fetch(oembedUrl, { signal: controller.signal });
    if (!response.ok) {
      return res.status(404).json({ error: 'Video details unavailable.' });
    }
    const data = await response.json() as any;
    return res.json({
      id: videoId || '',
      listId: listId || '',
      title: String(data?.title || 'YouTube Video').slice(0, 200),
      channel: String(data?.author_name || 'YouTube').slice(0, 120),
      thumbnail: videoId && YT_VIDEO_ID_RE.test(videoId)
        ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
        : safeYtImageUrl(data?.thumbnail_url)
    });
  } catch {
    return res.status(502).json({ error: 'Could not load video metadata.' });
  } finally {
    clearTimeout(timeout);
  }
});

// ============================================================================
// Health Endpoint & Vite / Production Static Mounting
// ============================================================================

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    hasGeminiKey: !!process.env.GEMINI_API_KEY?.trim(),
    hasGeminiAppKey: !!process.env.GEMINI_APP_API_KEY?.trim(),
    hasOpenRouterKey: !!process.env.OPENROUTER_API_KEY?.trim(),
    hasMapTilerKey: !!process.env.MAPTILER_KEY?.trim(),
    hasWebPush: !!VAPID_CONFIG,
    os: 'MashOS v1.8.0'
  });
});

// ============================================================================
// Wireless Discovery, Pairing & Relay WebSocket Server (/ws/wireless)
// ============================================================================

interface WirelessPeerSession {
  peerId: string;
  devicePeerId?: string;
  uid: string;
  userId?: string;
  displayName?: string;
  deviceName: string;
  platform: string;
  discoverable: boolean;
  ws: WebSocket;
  pairedWith: Set<string>;
  lastSeen: number;
  isAlive: boolean;
}

const wirelessPeers = new Map<string, WirelessPeerSession>();
const pendingPairRequests = new Map<string, { fromPeerId: string; toPeerId: string; code: string; createdAt: number }>();

function safeWsSend(ws: WebSocket, payload: unknown) {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(payload));
    } catch { /* ignore closed socket */ }
  }
}

function broadcastWirelessPeers() {
  const all = Array.from(wirelessPeers.values());
  for (const receiver of all) {
    const visiblePeers = all
      .filter((p) => p.peerId !== receiver.peerId && (p.discoverable || receiver.pairedWith.has(p.peerId)))
      .map((p) => ({
        peerId: p.peerId,
        devicePeerId: p.devicePeerId || null,
        userId: p.userId || null,
        displayName: p.displayName || null,
        deviceName: p.deviceName,
        platform: p.platform,
        discoverable: p.discoverable,
        paired: receiver.pairedWith.has(p.peerId),
        isSameAccount: p.uid === receiver.uid
      }));
    safeWsSend(receiver.ws, {
      type: 'peers_list',
      selfPeerId: receiver.peerId,
      peers: visiblePeers
    });
  }
}

function pairMapKey(a: string, b: string): string {
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

function cleanupClosedWirelessPeer(session: WirelessPeerSession) {
  if (!wirelessPeers.has(session.peerId)) return;
  wirelessPeers.delete(session.peerId);
  for (const peerIdOther of session.pairedWith) {
    const other = wirelessPeers.get(peerIdOther);
    if (other) {
      other.pairedWith.delete(session.peerId);
      safeWsSend(other.ws, { type: 'peer_disconnected', peerId: session.peerId, deviceName: session.deviceName });
    }
  }
  for (const [k, reqItem] of pendingPairRequests.entries()) {
    if (reqItem.fromPeerId === session.peerId || reqItem.toPeerId === session.peerId) {
      pendingPairRequests.delete(k);
    }
  }
  broadcastWirelessPeers();
}

async function startServer() {
  const isDev = process.env.NODE_ENV === 'development';
  const hasDist = fs.existsSync(path.resolve(process.cwd(), 'dist', 'index.html'));

  app.get('/sitemap.xml', (_req, res) => {
    const sitemapPath = path.resolve(process.cwd(), 'public', 'sitemap.xml');
    if (fs.existsSync(sitemapPath)) {
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.sendFile(sitemapPath);
    } else {
      res.status(404).send('Sitemap not found');
    }
  });

  // Global API error handler: handles malformed JSON cleanly and never exposes stack traces
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);
    if (err instanceof SyntaxError && (err as any).status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Invalid JSON request payload.' });
    }
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ error: 'Request payload is too large.' });
    }
    logSecurityEvent({
      event: 'server_error',
      ip: normalizeClientIp(req.ip || req.socket.remoteAddress),
      method: req.method,
      path: req.originalUrl || req.path,
      detail: err?.message || 'Unhandled server error'
    });
    return res.status(500).json({ error: 'Internal server error.' });
  });

  app.get('/robots.txt', (_req, res) => {
    const robotsPath = path.resolve(process.cwd(), 'public', 'robots.txt');
    if (fs.existsSync(robotsPath)) {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.sendFile(robotsPath);
    } else {
      res.status(404).send('Robots.txt not found');
    }
  });

  const staticTextMetaFiles: Array<{ route: string; relPath: string; contentType: string }> = [
    { route: '/llms.txt', relPath: 'llms.txt', contentType: 'text/plain; charset=utf-8' },
    { route: '/humans.txt', relPath: 'humans.txt', contentType: 'text/plain; charset=utf-8' },
    { route: '/ai.txt', relPath: 'ai.txt', contentType: 'text/plain; charset=utf-8' },
    { route: '/.well-known/security.txt', relPath: path.join('.well-known', 'security.txt'), contentType: 'text/plain; charset=utf-8' },
    { route: '/manifest.json', relPath: 'manifest.json', contentType: 'application/manifest+json; charset=utf-8' },
  ];
  for (const metaFile of staticTextMetaFiles) {
    app.get(metaFile.route, (_req, res) => {
      const targetPath = path.resolve(process.cwd(), 'public', metaFile.relPath);
      if (fs.existsSync(targetPath)) {
        res.setHeader('Content-Type', metaFile.contentType);
        res.sendFile(targetPath);
      } else {
        res.status(404).send('Not found');
      }
    });
  }

  if (!isDev && hasDist) {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath, { dotfiles: 'ignore' }));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const httpServer = http.createServer(app);
  const wirelessWss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });

  wirelessWss.on('connection', (ws, req: http.IncomingMessage & { authUid?: string }) => {
    const uid = req.authUid || '';
    if (!uid || wirelessPeers.size >= 500) {
      ws.close(1008, 'Unauthorized or capacity reached');
      return;
    }

    const peerId = `peer_${crypto.randomUUID().slice(0, 12)}`;
    const session: WirelessPeerSession = {
      peerId,
      uid,
      deviceName: 'MashOS Device',
      platform: 'Web Desktop',
      discoverable: true,
      ws,
      pairedWith: new Set<string>(),
      lastSeen: Date.now(),
      isAlive: true
    };
    wirelessPeers.set(peerId, session);
    safeWsSend(ws, { type: 'welcome', peerId });
    broadcastWirelessPeers();

    ws.on('pong', () => {
      session.isAlive = true;
      session.lastSeen = Date.now();
    });

    let msgWindowStart = Date.now();
    let msgWindowCount = 0;

    ws.on('message', (raw) => {
      const nowMs = Date.now();
      if (nowMs - msgWindowStart > 10_000) {
        msgWindowStart = nowMs;
        msgWindowCount = 0;
      }
      msgWindowCount += 1;
      if (msgWindowCount > 120) {
        logSecurityEvent({
          event: 'ws_rate_limited',
          uid,
          path: '/ws/wireless',
          detail: 'Exceeded 120 messages per 10s'
        });
        safeWsSend(ws, { type: 'transfer_error', error: 'Rate limit exceeded. Slow down messages.' });
        return;
      }
      let msg: any;
      try {
        msg = JSON.parse(raw.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      const wsVerdict = inspectWsPacket(msg);
      if (!wsVerdict.allowed) {
        logSecurityEvent({
          event: 'firewall_blocked',
          uid,
          path: '/ws/wireless',
          detail: wsVerdict.reason || 'Blocked unsafe WebSocket frame',
          meta: { ruleId: wsVerdict.ruleId || 'KFW-WS' }
        });
        safeWsSend(ws, { type: 'transfer_error', error: 'Blocked by MashOS kernel firewall.' });
        return;
      }
      session.lastSeen = nowMs;
      session.isAlive = true;

      if (msg.type === 'announce') {
        const name = String(msg.deviceName || 'MashOS Device').replace(/[\r\n\t]/g, ' ').trim().slice(0, 64);
        const platform = String(msg.platform || 'Web Desktop').replace(/[\r\n\t]/g, ' ').trim().slice(0, 40);
        const displayName = typeof msg.displayName === 'string'
          ? msg.displayName.replace(/[\r\n\t]/g, ' ').trim().slice(0, 80)
          : '';
        const userId = typeof msg.userId === 'string'
          ? msg.userId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32)
          : '';
        const devicePeerId = typeof msg.devicePeerId === 'string' && /^[a-zA-Z0-9_-]{4,128}$/.test(msg.devicePeerId)
          ? msg.devicePeerId
          : undefined;
        session.deviceName = name || 'MashOS Device';
        session.platform = platform || 'Web Desktop';
        if (displayName) session.displayName = displayName;
        if (userId) session.userId = userId;
        if (devicePeerId) session.devicePeerId = devicePeerId;
        session.discoverable = msg.discoverable !== false;
        broadcastWirelessPeers();
        return;
      }

      if (msg.type === 'ping') {
        safeWsSend(ws, { type: 'pong', ts: Date.now() });
        return;
      }

      if (msg.type === 'pair_request') {
        const targetId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
        const target = wirelessPeers.get(targetId);
        if (!target || target.peerId === session.peerId || !target.discoverable) {
          safeWsSend(ws, { type: 'pair_error', targetPeerId: targetId, error: 'Target device is unavailable or not discoverable' });
          return;
        }
        if (pendingPairRequests.size >= 200) {
          const oldest = pendingPairRequests.keys().next().value;
          if (oldest) pendingPairRequests.delete(oldest);
        }
        const code = String(crypto.randomInt(100000, 999999));
        const key = pairMapKey(session.peerId, target.peerId);
        pendingPairRequests.set(key, {
          fromPeerId: session.peerId,
          toPeerId: target.peerId,
          code,
          createdAt: Date.now()
        });
        safeWsSend(ws, {
          type: 'pair_pending',
          targetPeerId: target.peerId,
          targetDeviceName: target.deviceName,
          code
        });
        safeWsSend(target.ws, {
          type: 'pair_request',
          fromPeerId: session.peerId,
          fromDeviceName: session.deviceName,
          fromDisplayName: session.displayName || null,
          fromPlatform: session.platform,
          isSameAccount: session.uid === target.uid,
          code
        });
        return;
      }

      if (msg.type === 'pair_response') {
        const targetId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
        const target = wirelessPeers.get(targetId);
        const key = pairMapKey(session.peerId, targetId);
        const pending = pendingPairRequests.get(key);
        if (!pending || pending.toPeerId !== session.peerId || !target) {
          return;
        }
        pendingPairRequests.delete(key);
        const accepted = !!msg.accepted && String(msg.code || '') === pending.code;
        if (accepted) {
          session.pairedWith.add(target.peerId);
          target.pairedWith.add(session.peerId);
          safeWsSend(session.ws, { type: 'pair_established', peerId: target.peerId, deviceName: target.deviceName });
          safeWsSend(target.ws, { type: 'pair_established', peerId: session.peerId, deviceName: session.deviceName });
          broadcastWirelessPeers();
        } else {
          safeWsSend(target.ws, { type: 'pair_rejected', peerId: session.peerId, deviceName: session.deviceName });
        }
        return;
      }

      if (msg.type === 'disconnect_peer') {
        const targetId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
        session.pairedWith.delete(targetId);
        const target = wirelessPeers.get(targetId);
        if (target) {
          target.pairedWith.delete(session.peerId);
          safeWsSend(target.ws, { type: 'peer_disconnected', peerId: session.peerId, deviceName: session.deviceName });
        }
        safeWsSend(session.ws, { type: 'peer_disconnected', peerId: targetId });
        broadcastWirelessPeers();
        return;
      }

      // Strictly enforce mutual pairing before relaying WebRTC signaling or file transfer frames
      if (
        msg.type === 'rtc_signal' ||
        msg.type === 'file_meta' ||
        msg.type === 'file_chunk' ||
        msg.type === 'file_ack' ||
        msg.type === 'file_abort'
      ) {
        const targetId = typeof msg.targetPeerId === 'string' ? msg.targetPeerId : '';
        const target = wirelessPeers.get(targetId);
        if (!target || !session.pairedWith.has(targetId) || !target.pairedWith.has(session.peerId)) {
          safeWsSend(ws, { type: 'transfer_error', targetPeerId: targetId, error: 'Pairing consent required before exchanging data' });
          return;
        }
        safeWsSend(target.ws, {
          ...msg,
          fromPeerId: session.peerId,
          fromDeviceName: session.deviceName
        });
      }
    });

    ws.on('close', () => {
      cleanupClosedWirelessPeer(session);
    });
  });

  const atlasVoiceWss = new WebSocketServer({ noServer: true, maxPayload: 1024 * 1024 });
  const activeVoiceSessionsByUid = new Map<string, number>();

  atlasVoiceWss.on('connection', async (clientWs, req: http.IncomingMessage & { authUid?: string }) => {
    const uid = req.authUid || '';
    if (!uid) {
      clientWs.close(1008, 'Unauthorized');
      return;
    }
    const activeCount = activeVoiceSessionsByUid.get(uid) || 0;
    if (activeCount >= 4) {
      logSecurityEvent({
        event: 'ws_rate_limited',
        uid,
        path: '/ws/atlas-live',
        detail: 'Exceeded concurrent live voice session limit (4)'
      });
      clientWs.close(1008, 'Too many concurrent live voice sessions');
      return;
    }
    activeVoiceSessionsByUid.set(uid, activeCount + 1);
    let slotReleased = false;
    const releaseVoiceSlot = () => {
      if (slotReleased) return;
      slotReleased = true;
      const cur = activeVoiceSessionsByUid.get(uid) || 0;
      if (cur <= 1) activeVoiceSessionsByUid.delete(uid);
      else activeVoiceSessionsByUid.set(uid, cur - 1);
    };

    const apiKey = process.env.GEMINI_API_KEY?.trim();
    if (!apiKey) {
      clientWs.send(JSON.stringify({
        type: 'error',
        error: 'GEMINI_API_KEY is not configured on server. Configure it in Settings > Secrets to enable Atlas Live Voice Mode.'
      }));
      clientWs.close(1011, 'Missing API Key');
      return;
    }

    let session: any = null;
    let isClosed = false;
    let pendingContext: any = null;
    let sentClientError = false;

    const safeClientSend = (payload: Record<string, any>) => {
      if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
      try {
        clientWs.send(JSON.stringify(payload));
      } catch { /* ignore */ }
    };

    const sendClientErrorOnce = (errMsg: string) => {
      if (sentClientError) return;
      sentClientError = true;
      safeClientSend({ type: 'error', error: errMsg });
    };

    const closeUpstreamSession = () => {
      if (session) {
        try {
          session.close();
        } catch { /* ignore */ }
        session = null;
      }
    };

    const pushDesktopContextToSession = (ctx: any) => {
      if (!session || isClosed || !ctx) return;
      try {
        if (typeof session.sendContextUpdate === 'function') {
          const serialized = JSON.stringify(ctx);
          const bounded = serialized.length > 12_000 ? `${serialized.slice(0, 12_000)}...` : serialized;
          session.sendContextUpdate({
            systemInstruction: `${buildAtlasVoiceSystemInstruction(uid)}\n\n[Live MashOS Desktop Context]: ${bounded}`
          });
        }
      } catch (ctxErr: any) {
        console.warn('[ATLAS LIVE] sendContextUpdate warning:', ctxErr?.message || ctxErr);
      }
    };

    clientWs.on('close', () => {
      isClosed = true;
      releaseVoiceSlot();
      closeUpstreamSession();
    });

    clientWs.on('error', () => {
      isClosed = true;
      releaseVoiceSlot();
      closeUpstreamSession();
    });

    let liveWindowStart = Date.now();
    let liveWindowCount = 0;

    clientWs.on('message', async (data) => {
      if (isClosed) return;
      const nowMs = Date.now();
      if (nowMs - liveWindowStart > 10_000) {
        liveWindowStart = nowMs;
        liveWindowCount = 0;
      }
      liveWindowCount += 1;
      if (liveWindowCount > 600) {
        logSecurityEvent({
          event: 'ws_rate_limited',
          uid,
          path: '/ws/atlas-live',
          detail: 'Exceeded 600 frames per 10s'
        });
        sendClientErrorOnce('Voice stream rate limit exceeded. Reconnecting may help.');
        if (clientWs.readyState === WebSocket.OPEN) {
          try { clientWs.close(1008, 'Rate limit exceeded'); } catch { /* ignore */ }
        }
        return;
      }
      let msg: any;
      try {
        msg = JSON.parse(data.toString('utf8'));
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      const wsVerdict = inspectWsPacket(msg);
      if (!wsVerdict.allowed) {
        logSecurityEvent({
          event: 'firewall_blocked',
          uid,
          path: '/ws/atlas-live',
          detail: wsVerdict.reason || 'Blocked unsafe voice WebSocket frame',
          meta: { ruleId: wsVerdict.ruleId || 'KFW-WS' }
        });
        sendClientErrorOnce('Blocked unsafe frame by kernel firewall.');
        return;
      }

      if (!session) {
        if (msg.type === 'context' && msg.context) {
          pendingContext = msg.context;
        }
        return;
      }

      try {
        if (msg.type === 'audio' && typeof msg.audio === 'string' && msg.audio.length > 0 && msg.audio.length < 200_000) {
          session.sendRealtimeInput({
            audio: { data: msg.audio, mimeType: 'audio/pcm;rate=16000' }
          });
        } else if (msg.type === 'screen_frame' && typeof msg.image === 'string' && msg.image.length > 0 && msg.image.length < 900_000) {
          session.sendRealtimeInput({
            video: { data: msg.image, mimeType: 'image/jpeg' }
          });
        } else if (msg.type === 'tool_response' && msg.callId && msg.name) {
          const responseObj = (msg.response && typeof msg.response === 'object' && !Array.isArray(msg.response))
            ? msg.response
            : { result: msg.response ?? { status: 'success' } };
          session.sendToolResponse({
            functionResponses: [{
              id: String(msg.callId),
              name: String(msg.name),
              response: responseObj
            }]
          });
        } else if (msg.type === 'context' && msg.context) {
          pushDesktopContextToSession(msg.context);
        }
      } catch (sendErr: any) {
        console.warn('[ATLAS LIVE] session send error:', sendErr?.message || sendErr);
      }
    });

    const liveCandidateModels = ['gemini-4-live'];
    let connectedModel = 'gemini-4-live';
    let lastLiveErr: any = null;

    try {
      for (const candModel of liveCandidateModels) {
        if (isClosed || clientWs.readyState !== WebSocket.OPEN) break;
        try {
          session = await liveAi.live.connect({
            model: candModel,
            config: {
              responseModalities: [Modality.AUDIO],
              speechConfig: {
                voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } }
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: buildAtlasVoiceSystemInstruction(uid),
              tools: [{ functionDeclarations: ATLAS_LIVE_TOOL_DECLARATIONS }]
            },
            callbacks: {
              onmessage: (message: LiveServerMessage) => {
                if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;

                if (message.serverContent?.interrupted) {
                  safeClientSend({ type: 'interrupted' });
                }

                const userTranscript =
                  message.serverContent?.inputTranscription?.text ||
                  message.serverContent?.interimInputTranscription?.text;
                if (userTranscript) {
                  safeClientSend({ type: 'text', source: 'user', text: userTranscript });
                }

                const modelTranscript = message.serverContent?.outputTranscription?.text;
                if (modelTranscript) {
                  safeClientSend({ type: 'text', source: 'model', text: modelTranscript });
                }

                for (const part of message.serverContent?.modelTurn?.parts ?? []) {
                  if (part.inlineData?.data) {
                    safeClientSend({ type: 'audio', audio: part.inlineData.data });
                  }
                  if (part.text) {
                    safeClientSend({ type: 'text', source: 'model', text: part.text });
                  }
                }

                if (message.serverContent?.turnComplete) {
                  safeClientSend({ type: 'turn_complete' });
                }

                if (message.toolCall?.functionCalls) {
                  for (const call of message.toolCall.functionCalls) {
                    safeClientSend({
                      type: 'tool_call',
                      callId: call.id,
                      name: call.name,
                      args: call.args || {}
                    });
                  }
                }
              },
              onerror: (errEvent: any) => {
                if (isClosed) return;
                const errMsg = errEvent?.message || errEvent?.error?.message || 'Gemini Live session error';
                console.error('[ATLAS LIVE] Upstream Gemini error:', errMsg);
                sendClientErrorOnce(errMsg);
              },
              onclose: (closeEvent: any) => {
                const code = closeEvent?.code;
                const reason = closeEvent?.reason || '';
                if (!isClosed && code && code !== 1000) {
                  console.warn(`[ATLAS LIVE] Upstream closed unexpectedly (${code}): ${reason}`);
                  sendClientErrorOnce(reason || `Live voice session closed (code ${code})`);
                }
                isClosed = true;
                session = null;
                if (clientWs.readyState === WebSocket.OPEN) {
                  try {
                    clientWs.close(1000, reason || 'Live session ended');
                  } catch { /* ignore */ }
                }
              }
            }
          });

          if (isClosed || clientWs.readyState !== WebSocket.OPEN) {
            closeUpstreamSession();
            return;
          }

          connectedModel = candModel;
          break;
        } catch (candErr: any) {
          lastLiveErr = candErr;
          console.warn(`[ATLAS LIVE] Connect attempt failed for ${candModel}:`, candErr?.message || candErr);
        }
      }

      if (!session) {
        if (isClosed || clientWs.readyState !== WebSocket.OPEN) return;
        throw lastLiveErr || new Error('Failed to establish Gemini Live session');
      }

      if (isClosed || clientWs.readyState !== WebSocket.OPEN) {
        closeUpstreamSession();
        return;
      }

      safeClientSend({ type: 'connected', voice: 'Zephyr', model: connectedModel });
      if (pendingContext) {
        pushDesktopContextToSession(pendingContext);
        pendingContext = null;
      }
    } catch (err: any) {
      if (isClosed) return;
      console.error('[ATLAS LIVE] Failed to connect to Gemini Live session:', err);
      sendClientErrorOnce(err?.message || 'Failed to establish Gemini Live session');
      if (clientWs.readyState === WebSocket.OPEN) {
        try {
          clientWs.close(1011, 'Live connection failed');
        } catch { /* ignore */ }
      }
    }
  });

  setInterval(() => {
    const now = Date.now();
    for (const [k, reqItem] of pendingPairRequests.entries()) {
      if (now - reqItem.createdAt > 120_000) pendingPairRequests.delete(k);
    }
    for (const peer of Array.from(wirelessPeers.values())) {
      if (!peer.isAlive || peer.ws.readyState !== WebSocket.OPEN) {
        try { peer.ws.terminate(); } catch { /* ignore */ }
        cleanupClosedWirelessPeer(peer);
        continue;
      }
      peer.isAlive = false;
      try { peer.ws.ping(); } catch { /* ignore */ }
    }
  }, 30_000);

  httpServer.on('upgrade', async (req, socket, head) => {
    try {
      const forwardedHostRaw = req.headers['x-forwarded-host'];
      const forwardedHost = Array.isArray(forwardedHostRaw)
        ? forwardedHostRaw[0]
        : (typeof forwardedHostRaw === 'string' ? forwardedHostRaw.split(',')[0].trim() : '');
      const rawHost = String(req.headers.host || 'localhost');
      const effectiveHost = forwardedHost || rawHost;

      const reqUrl = new URL(req.url || '/', `http://${effectiveHost || 'localhost'}`);
      if (reqUrl.pathname !== '/ws/wireless' && reqUrl.pathname !== '/ws/atlas-live') {
        return;
      }

      const secFetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
      if (secFetchSite === 'cross-site') {
        logSecurityEvent({
          event: 'ws_rejected',
          path: reqUrl.pathname,
          detail: 'Rejected cross-site Sec-Fetch-Site WebSocket upgrade'
        });
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      const origin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
      if (
        origin &&
        !isAllowedOriginValue(effectiveHost, origin) &&
        !isAllowedOriginValue(rawHost, origin)
      ) {
        logSecurityEvent({
          event: 'ws_rejected',
          path: reqUrl.pathname,
          detail: 'Rejected WebSocket upgrade with untrusted Origin'
        });
        socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
        socket.destroy();
        return;
      }

      let authUid: string | null = null;
      const queryToken = reqUrl.searchParams.get('token')?.trim() || '';
      if (queryToken) {
        try {
          const decoded = await verifyFirebaseIdToken(queryToken);
          authUid = decoded.uid;
        } catch {
          authUid = null;
        }
      }

      if (!authUid) {
        const cookies = parseCookies(req.headers.cookie);
        const session = verifySignedProxySession(cookies[PROXY_SESSION_COOKIE]);
        if (session) authUid = session.uid;
      }

      if (!authUid) {
        logSecurityEvent({
          event: 'ws_rejected',
          path: reqUrl.pathname,
          detail: 'Rejected unauthenticated WebSocket upgrade'
        });
        socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
        socket.destroy();
        return;
      }

      if (reqUrl.pathname === '/ws/wireless') {
        wirelessWss.handleUpgrade(req, socket, head, (ws) => {
          (req as any).authUid = authUid;
          wirelessWss.emit('connection', ws, req);
        });
      } else if (reqUrl.pathname === '/ws/atlas-live') {
        atlasVoiceWss.handleUpgrade(req, socket, head, (ws) => {
          (req as any).authUid = authUid;
          atlasVoiceWss.emit('connection', ws, req);
        });
      } else {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  httpServer.listen(Number(PORT), '0.0.0.0', () => {
    console.log(`MashOS server running on http://0.0.0.0:${PORT}`);
  });

  const handleShutdown = () => {
    httpServer.close(() => process.exit(0));
  };
  process.once('SIGINT', handleShutdown);
  process.once('SIGTERM', handleShutdown);
}

startServer();
