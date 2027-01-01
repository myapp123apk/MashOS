// Real-Time Kernel Network Packet & Payload Firewall Middleware
// Inspects incoming HTTP requests (paths, queries, headers, JSON bodies) and WebSocket frames
// to block path traversal, null-byte/CRLF smuggling, dotfile probes, prototype pollution,
// and unauthorized payload injections without interfering with normal user code/chat content.

import type { NextFunction, Request, Response } from 'express';
import { logSecurityEvent } from './securityAudit.ts';

export interface KernelFirewallVerdict {
  allowed: boolean;
  ruleId?: string;
  reason?: string;
}

const MAX_URL_LENGTH = 4096;
const MAX_QUERY_KEYS = 60;
const MAX_OBJECT_DEPTH = 12;

const SENSITIVE_PROBE_PATH_RE =
  /^\/(?:\.env(?:[./]|$)|\.git(?:\/|$)|\.svn(?:\/|$)|\.hg(?:\/|$)|\.htaccess$|\.htpasswd$|\.mash_session_secret$|\.mash_vapid_keys\.json$|etc\/passwd$|proc\/self|wp-admin(?:\/|$)|wp-login\.php$|phpmyadmin(?:\/|$)|cgi-bin(?:\/|$))/i;

const PATH_TRAVERSAL_RE = /(?:^|[/\\])\.\.(?:[/\\]|$)|%2e%2e|%252e%252e/i;
const NULL_BYTE_RE = /\0|%00|%2500/i;
const CRLF_RE = /[\r\n]|%0d|%0a|%250d|%250a/i;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const ACTIVE_SCRIPT_INJECTION_RE =
  /<\s*script\b|(?:javascript|vbscript)\s*:|data\s*:\s*text\/html|\bon(?:error|load|click|focus|mouseover|animationstart)\s*=/i;

const COMMAND_INJECTION_RE =
  /\$\([^)]{1,120}\)|`[^`]{1,120}`|(?:;|&&|\|\|)\s*(?:rm|cat|curl|wget|nc|bash|sh|chmod|chown|python3?|node)\b/i;

// Endpoints where users legitimately submit free-form prose, code, emails, or rich documents.
// On these routes, we still enforce global URL/traversal/CRLF/prototype-pollution/null-byte rules,
// while skipping script-keyword matching inside JSON body text so coding help and docs keep working.
const FREE_TEXT_BODY_PREFIXES = [
  '/api/atlas/chat',
  '/api/atlas/stream',
  '/api/openrouter/',
  '/api/gemini-app/',
  '/api/mail/send',
  '/api/mail/drafts'
];

// Structured routes where active HTML/script or shell metacharacters are never legitimate input.
const STRICT_BODY_PREFIXES = [
  '/api/auth/',
  '/api/maps/',
  '/api/push/',
  '/api/wireless/'
];

function safeDecode(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function normalizeIp(raw: string | undefined): string {
  return String(raw || 'unknown').replace(/^::ffff:/, '').slice(0, 64);
}

function hasUnsafeObjectPayload(
  value: unknown,
  opts: { checkScript: boolean; checkCmd: boolean; depth?: number; skipKeys?: Set<string> }
): KernelFirewallVerdict {
  const depth = opts.depth ?? 0;
  if (depth > MAX_OBJECT_DEPTH) {
    return { allowed: false, ruleId: 'KFW-NET-006', reason: 'Payload nesting depth exceeded safe limit.' };
  }
  if (typeof value === 'string') {
    if (NULL_BYTE_RE.test(value)) {
      return { allowed: false, ruleId: 'KFW-NET-002', reason: 'Null-byte injection detected in payload.' };
    }
    if (opts.checkScript && ACTIVE_SCRIPT_INJECTION_RE.test(value)) {
      return { allowed: false, ruleId: 'KFW-NET-007', reason: 'Unauthorized script payload detected.' };
    }
    if (opts.checkCmd && COMMAND_INJECTION_RE.test(value)) {
      return { allowed: false, ruleId: 'KFW-NET-008', reason: 'Unauthorized command payload detected.' };
    }
    return { allowed: true };
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length && i < 200; i++) {
      const verdict = hasUnsafeObjectPayload(value[i], { ...opts, depth: depth + 1 });
      if (!verdict.allowed) return verdict;
    }
    return { allowed: true };
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    for (let i = 0; i < entries.length && i < 200; i++) {
      const [k, v] = entries[i];
      if (DANGEROUS_KEYS.has(k)) {
        return { allowed: false, ruleId: 'KFW-NET-006', reason: `Blocked prototype-pollution key "${k}".` };
      }
      if (opts.skipKeys?.has(k)) continue;
      const keyCheck = hasUnsafeObjectPayload(k, { checkScript: opts.checkScript, checkCmd: opts.checkCmd, depth: depth + 1 });
      if (!keyCheck.allowed) return keyCheck;
      const valCheck = hasUnsafeObjectPayload(v, { ...opts, depth: depth + 1 });
      if (!valCheck.allowed) return valCheck;
    }
  }
  return { allowed: true };
}

function isFreeTextBodyRoute(reqPath: string): boolean {
  return FREE_TEXT_BODY_PREFIXES.some((prefix) => reqPath.startsWith(prefix));
}

function isStrictBodyRoute(reqPath: string): boolean {
  return STRICT_BODY_PREFIXES.some((prefix) => reqPath.startsWith(prefix));
}

function blockRequest(req: Request, res: Response, ruleId: string, reason: string): void {
  logSecurityEvent({
    event: 'firewall_blocked',
    severity: 'warn',
    ip: normalizeIp(req.ip || req.socket.remoteAddress),
    method: req.method,
    path: req.originalUrl || req.path,
    detail: reason,
    meta: { ruleId }
  });
  res.status(403).json({ error: 'Request blocked by MashOS kernel firewall.', ruleId });
}

/**
 * Early packet guard — runs before static serving & body parsing to stop malformed paths,
 * traversal attempts, null bytes, CRLF header smuggling, and dotfile probes immediately.
 */
export function kernelPathFirewallMiddleware(req: Request, res: Response, next: NextFunction): void {
  const rawUrl = String(req.originalUrl || req.url || '');
  if (rawUrl.length > MAX_URL_LENGTH) {
    return blockRequest(req, res, 'KFW-NET-001', 'Request URL exceeded maximum allowed length.');
  }

  if (NULL_BYTE_RE.test(rawUrl)) {
    return blockRequest(req, res, 'KFW-NET-002', 'Null-byte sequence detected in request URL.');
  }

  const reqPath = String(req.path || '');
  const decodedPath = safeDecode(safeDecode(reqPath));
  if (PATH_TRAVERSAL_RE.test(rawUrl.split('?')[0] || '') || PATH_TRAVERSAL_RE.test(decodedPath)) {
    return blockRequest(req, res, 'KFW-NET-003', 'Path traversal sequence detected in request path.');
  }

  if (SENSITIVE_PROBE_PATH_RE.test(reqPath) || SENSITIVE_PROBE_PATH_RE.test(decodedPath)) {
    return blockRequest(req, res, 'KFW-NET-004', 'Probe for sensitive system file or admin path blocked.');
  }

  const headerChecks = [req.headers.host, req.headers.origin, req.headers.referer, req.headers['x-forwarded-host']];
  for (const h of headerChecks) {
    if (typeof h === 'string' && (CRLF_RE.test(h) || NULL_BYTE_RE.test(h))) {
      return blockRequest(req, res, 'KFW-NET-005', 'Control characters detected in routing header.');
    }
  }

  if (req.query && typeof req.query === 'object') {
    const queryKeys = Object.keys(req.query);
    if (queryKeys.length > MAX_QUERY_KEYS) {
      return blockRequest(req, res, 'KFW-NET-001', 'Excessive query parameter count blocked.');
    }
    const skipKeys = new Set(['q', 'query', 'url']);
    const qVerdict = hasUnsafeObjectPayload(req.query, {
      checkScript: reqPath.startsWith('/api/'),
      checkCmd: false,
      skipKeys: reqPath.startsWith('/api/atlas/') ? skipKeys : undefined
    });
    if (!qVerdict.allowed) {
      return blockRequest(req, res, qVerdict.ruleId || 'KFW-NET-006', qVerdict.reason || 'Unsafe query parameter blocked.');
    }
  }

  return next();
}

/**
 * Payload body inspector — runs after JSON body parsing on /api routes to block prototype
 * pollution, null bytes, and injection payloads on structured routes.
 */
export function kernelBodyFirewallMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (!req.body || typeof req.body !== 'object') return next();
  const reqPath = String((req.originalUrl || req.path || '').split('?')[0] || '');
  const freeText = isFreeTextBodyRoute(reqPath);
  const strict = !freeText && isStrictBodyRoute(reqPath);
  const verdict = hasUnsafeObjectPayload(req.body, {
    checkScript: strict,
    checkCmd: strict
  });
  if (!verdict.allowed) {
    return blockRequest(req, res, verdict.ruleId || 'KFW-NET-006', verdict.reason || 'Unsafe request payload blocked.');
  }
  return next();
}

/**
 * Inspects decoded WebSocket JSON frames before routing.
 */
export function inspectWsPacket(msg: unknown): KernelFirewallVerdict {
  if (!msg || typeof msg !== 'object') {
    return { allowed: false, ruleId: 'KFW-WS-001', reason: 'Malformed WebSocket frame.' };
  }
  const verdict = hasUnsafeObjectPayload(msg, {
    checkScript: false,
    checkCmd: false
  });
  if (!verdict.allowed) {
    return { allowed: false, ruleId: verdict.ruleId || 'KFW-WS-002', reason: verdict.reason };
  }
  return { allowed: true };
}
