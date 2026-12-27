import type { NextFunction, Request, Response } from 'express';

const PERMISSIONS_POLICY = [
  'camera=(self)',
  'microphone=(self)',
  'geolocation=(self)',
  'fullscreen=(self "https://minecraftdarsh.edgeone.app" "https://tinyurl.com" "https://ai.studio" "https://aistudio.google.com")',
  'clipboard-read=(self)',
  'clipboard-write=(self)',
  'autoplay=(self "https://minecraftdarsh.edgeone.app" "https://tinyurl.com" "https://ai.studio" "https://aistudio.google.com")',
  'gamepad=(self "https://minecraftdarsh.edgeone.app" "https://tinyurl.com" "https://ai.studio" "https://aistudio.google.com")',
  'display-capture=()',
  'payment=()',
  'usb=()',
  'serial=()',
  'hid=()',
  'bluetooth=()',
  'midi=()',
  'magnetometer=()',
  'gyroscope=()',
  'accelerometer=()',
  'ambient-light-sensor=()',
  'xr-spatial-tracking=()',
  'browsing-topics=()'
].join(', ');

const SHARED_CSP_DIRECTIVES = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "form-action 'self' https://accounts.google.com",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob: https://unpkg.com https://cdn.jsdelivr.net https://accounts.google.com https://apis.google.com https://maps.googleapis.com https://www.gstatic.com https://cse.google.com",
  "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com https://accounts.google.com",
  "font-src 'self' data: blob: https://fonts.gstatic.com https://cdn.jsdelivr.net",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "worker-src 'self' blob:",
  "child-src 'self' blob: data:",
  "manifest-src 'self'",
  [
    "connect-src 'self' ws: wss:",
    'https://*.googleapis.com',
    'https://*.firebaseio.com',
    'wss://*.firebaseio.com',
    'https://*.firebaseapp.com',
    'https://*.firebasestorage.app',
    'https://*.firebase.google.com',
    'https://*.cloudfunctions.net',
    'https://accounts.google.com',
    'https://oauth2.googleapis.com',
    'https://openrouter.ai',
    'https://*.wikipedia.org',
    'https://*.wikimedia.org',
    'https://api.open-meteo.com',
    'https://nominatim.openstreetmap.org',
    'https://ipapi.co',
    'https://ipwho.is',
    'https://api.github.com',
    'https://unpkg.com',
    'https://cdn.jsdelivr.net',
    'https://images.unsplash.com',
    'https://*.tile.openstreetmap.org',
    'https://*.basemaps.cartocdn.com'
  ].join(' '),
  "frame-src 'self' blob: data: https://minecraftdarsh.edgeone.app https://tinyurl.com https://ai.studio https://aistudio.google.com https://accounts.google.com https://*.firebaseapp.com https://*.scf.usercontent.goog https://*.googleusercontent.com"
];

const CSP_NO_FRAMING = [...SHARED_CSP_DIRECTIVES, "frame-ancestors 'none'"].join('; ');
const CSP_SAME_ORIGIN_FRAME = [...SHARED_CSP_DIRECTIVES, "frame-ancestors 'self'"].join('; ');

function isHttpsRequest(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  return forwardedProto === 'https';
}

function isLocalhostRequest(req: Request): boolean {
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const hostname = rawHost.split(':')[0].toLowerCase();
  return !hostname || hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

/**
 * MashOS internal-only same-origin iframe endpoints:
 * - VirtualOS guest desktop sandbox (`/?vmSandbox=1`)
 * - ATLAS Side Tab web view (`/api/atlas/proxy`)
 * Every other route strictly forbids all framing (`frame-ancestors 'none'` + `X-Frame-Options: DENY`).
 */
function isInternalSameOriginFrameRoute(req: Request): boolean {
  if (req.path === '/api/atlas/proxy') return true;
  if (req.path === '/' && String(req.query?.vmSandbox || '') === '1') return true;
  return false;
}

function isSensitiveApiRoute(req: Request): boolean {
  const p = req.path || '';
  return (
    p.startsWith('/api/auth') ||
    p.startsWith('/api/mail') ||
    p.startsWith('/api/openrouter') ||
    p.startsWith('/api/atlas') ||
    p.startsWith('/api/push')
  );
}

export function securityHeadersMiddleware(req: Request, res: Response, next: NextFunction): void {
  const allowSelfFrame = isInternalSameOriginFrameRoute(req);

  res.setHeader('Content-Security-Policy', allowSelfFrame ? CSP_SAME_ORIGIN_FRAME : CSP_NO_FRAMING);
  res.setHeader('X-Frame-Options', allowSelfFrame ? 'SAMEORIGIN' : 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', PERMISSIONS_POLICY);
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  res.setHeader('X-DNS-Prefetch-Control', 'off');

  if (isSensitiveApiRoute(req)) {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Pragma', 'no-cache');
  }

  if (isHttpsRequest(req) && !isLocalhostRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  next();
}
