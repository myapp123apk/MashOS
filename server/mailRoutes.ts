// MashOS Mail — Secure Server-Side Gmail API v1 Proxy & MIME Engine
// All routes require verified MashOS Firebase authentication + caller's in-memory OAuth access token.
// Zero OAuth secrets, zero refresh tokens, and zero token persistence on disk or in Firestore.

import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import crypto from 'crypto';
import { logSecurityEvent } from './securityAudit.ts';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';
const GOOGLE_USERINFO_URL = 'https://www.googleapis.com/oauth2/v3/userinfo';

const MAX_ATTACHMENTS = 8;
const MAX_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB decoded
const MAX_METADATA_BATCH = 20;
const MAX_LIST_RESULTS = 50;
const MAX_BATCH_IDS = 100;

// Bounded short-TTL server cache keyed ONLY by one-way SHA-256 prefix of token (never stores raw tokens)
const PROFILE_TTL_MS = 300_000;
const LABELS_TTL_MS = 30_000;
const LIST_TTL_MS = 20_000;
const MSG_META_TTL_MS = 60_000;
const THREAD_TTL_MS = 60_000;
const MAX_CACHE_ENTRIES = 1200;

interface CacheEntry<T = any> {
  value: T;
  expiresAt: number;
  tokenHash: string;
}

const mailMemoryCache = new Map<string, CacheEntry>();

function hashTokenNamespace(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex').slice(0, 24);
}

function getCached<T>(key: string): T | null {
  const entry = mailMemoryCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    mailMemoryCache.delete(key);
    return null;
  }
  // Refresh LRU order cleanly
  mailMemoryCache.delete(key);
  mailMemoryCache.set(key, entry);
  return entry.value as T;
}

function setCached<T>(key: string, tokenHash: string, value: T, ttlMs: number) {
  if (mailMemoryCache.size >= MAX_CACHE_ENTRIES) {
    const now = Date.now();
    for (const [k, v] of mailMemoryCache.entries()) {
      if (v.expiresAt <= now) mailMemoryCache.delete(k);
    }
    while (mailMemoryCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = mailMemoryCache.keys().next().value;
      if (!oldest) break;
      mailMemoryCache.delete(oldest);
    }
  }
  mailMemoryCache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
    tokenHash
  });
}

function invalidateTokenNamespace(tokenHash: string, opts?: { keepProfile?: boolean; keepLabels?: boolean }) {
  for (const [k, v] of mailMemoryCache.entries()) {
    if (v.tokenHash !== tokenHash) continue;
    if (opts?.keepProfile && k.startsWith(`profile:${tokenHash}`)) continue;
    if (opts?.keepLabels && k.startsWith(`labels:${tokenHash}`)) continue;
    mailMemoryCache.delete(k);
  }
}

export interface MailRouteDeps {
  requireFirebaseAuth: (req: Request & { authUid?: string }, res: Response, next: NextFunction) => unknown;
  rateLimit: (maxRequests: number, windowMs: number) => (req: Request, res: Response, next: NextFunction) => unknown;
}

interface AttachmentUpload {
  filename: string;
  mimeType: string;
  dataBase64: string;
}

interface DecodedAttachment {
  attachmentId: string;
  partId: string;
  filename: string;
  mimeType: string;
  size: number;
  contentId?: string;
  inline?: boolean;
}

class GmailHttpError extends Error {
  public status: number;
  public code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function isValidGmailId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_\-]{1,256}$/.test(id);
}

function isValidGmailAttachmentId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_\-=]{1,2048}$/.test(id);
}

function extractGmailAccessToken(req: Request): string | null {
  const raw = req.headers['x-gmail-access-token'];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (trimmed.length < 20 || trimmed.length > 4096) return null;
  if (/[\r\n\s]/.test(trimmed)) return null;
  return trimmed;
}

function requireGmailToken(req: Request, res: Response): string | null {
  const token = extractGmailAccessToken(req);
  if (!token) {
    res.status(401).json({ error: 'Gmail connection required. Please sign in with Google to continue.', code: 'GMAIL_TOKEN_MISSING' });
    return null;
  }
  return token;
}

function sanitizeHeaderValue(value: unknown, maxLen = 998): string {
  return String(value ?? '')
    .replace(/[\r\n\0]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function encodeHeaderUtf8(value: string): string {
  const clean = sanitizeHeaderValue(value);
  if (!clean) return '';
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  const b64 = Buffer.from(clean, 'utf8').toString('base64');
  return `=?UTF-8?B?${b64}?=`;
}

function sanitizeFilename(name: unknown): string {
  const raw = String(name ?? 'attachment')
    .replace(/[\r\n\0/\\]+/g, '_')
    .replace(/["<>:|?*]+/g, '_')
    .trim()
    .slice(0, 180);
  return raw || 'attachment';
}

function sanitizeMimeType(mime: unknown): string {
  const clean = String(mime ?? 'application/octet-stream')
    .replace(/[\r\n\0;]+/g, '')
    .trim()
    .toLowerCase();
  if (!/^[a-z0-9][a-z0-9!#$&^_.+\-]*\/[a-z0-9][a-z0-9!#$&^_.+\-]*$/.test(clean)) {
    return 'application/octet-stream';
  }
  return clean;
}

function validateRecipientList(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const cleaned = sanitizeHeaderValue(raw, 2000);
  if (!cleaned) return '';
  const parts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length > 50) {
    throw new GmailHttpError(400, 'Too many recipients (maximum 50 per field).');
  }
  const emailRegex = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
  const formatted: string[] = [];
  for (const part of parts) {
    const angleMatch = part.match(/^([^<>]*)<([^<>]+)>$/);
    if (angleMatch) {
      const display = angleMatch[1].trim().replace(/^["']|["']$/g, '');
      const addr = angleMatch[2].trim();
      if (!emailRegex.test(addr)) {
        throw new GmailHttpError(400, `Invalid email address: ${addr}`);
      }
      formatted.push(display ? `"${sanitizeHeaderValue(display, 120).replace(/"/g, '\\"')}" <${addr}>` : addr);
    } else {
      if (!emailRegex.test(part)) {
        throw new GmailHttpError(400, `Invalid email address: ${part}`);
      }
      formatted.push(part);
    }
  }
  return formatted.join(', ');
}

function base64UrlDecodeToBuffer(input: string | undefined): Buffer {
  if (!input) return Buffer.alloc(0);
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64');
}

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function foldBase64(b64: string): string {
  return b64.replace(/.{1,76}/g, '$&\r\n').trimEnd();
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseAddressDisplay(headerVal: string): { name: string; email: string } {
  const raw = sanitizeHeaderValue(headerVal, 400);
  if (!raw) return { name: '', email: '' };
  const angleMatch = raw.match(/^(.*?)<([^<>]+)>/);
  if (angleMatch) {
    const email = angleMatch[2].trim();
    const name = angleMatch[1].trim().replace(/^["']|["']$/g, '') || email;
    return { name, email };
  }
  return { name: raw, email: raw };
}

function getHeader(headers: Array<{ name?: string; value?: string }> | undefined, name: string): string {
  if (!Array.isArray(headers)) return '';
  const target = name.toLowerCase();
  const found = headers.find((h) => String(h?.name || '').toLowerCase() === target);
  return typeof found?.value === 'string' ? found.value : '';
}

function payloadHasAttachment(part: any): boolean {
  if (!part || typeof part !== 'object') return false;
  const filename = typeof part.filename === 'string' ? part.filename.trim() : '';
  if (filename) {
    const headers = Array.isArray(part.headers) ? part.headers : [];
    const disp = getHeader(headers, 'Content-Disposition').toLowerCase();
    const cid = getHeader(headers, 'Content-ID');
    if (!(disp.includes('inline') && cid)) {
      return true;
    }
  }
  if (Array.isArray(part.parts)) {
    for (const child of part.parts) {
      if (payloadHasAttachment(child)) return true;
    }
  }
  return false;
}

function extractBodyAndAttachments(payload: any): {
  textBody: string;
  htmlBody: string;
  attachments: DecodedAttachment[];
} {
  let textBody = '';
  let htmlBody = '';
  const attachments: DecodedAttachment[] = [];

  const walk = (part: any) => {
    if (!part || typeof part !== 'object') return;
    const mime = String(part.mimeType || '').toLowerCase();
    const filename = typeof part.filename === 'string' ? part.filename.trim() : '';
    const body = part.body || {};
    const headers = Array.isArray(part.headers) ? part.headers : [];
    const disposition = getHeader(headers, 'Content-Disposition').toLowerCase();
    const contentId = getHeader(headers, 'Content-ID').replace(/^<|>$/g, '');

    if (filename && (body.attachmentId || body.data)) {
      attachments.push({
        attachmentId: String(body.attachmentId || ''),
        partId: String(part.partId || ''),
        filename: sanitizeFilename(filename),
        mimeType: sanitizeMimeType(mime),
        size: Number(body.size || 0),
        contentId: contentId || undefined,
        inline: disposition.includes('inline') && Boolean(contentId)
      });
      return;
    }

    if (mime === 'text/plain' && typeof body.data === 'string' && !textBody) {
      textBody = base64UrlDecodeToBuffer(body.data).toString('utf8');
    } else if (mime === 'text/html' && typeof body.data === 'string' && !htmlBody) {
      htmlBody = base64UrlDecodeToBuffer(body.data).toString('utf8');
    }

    if (Array.isArray(part.parts)) {
      for (const child of part.parts) {
        walk(child);
      }
    }
  };

  walk(payload);

  if (!textBody && htmlBody) {
    textBody = stripHtmlTags(htmlBody);
  }

  return { textBody, htmlBody, attachments };
}

function buildMessageSummary(msg: any) {
  const headers = msg?.payload?.headers || [];
  const fromRaw = getHeader(headers, 'From');
  const fromParsed = parseAddressDisplay(fromRaw);
  const labelIds: string[] = Array.isArray(msg?.labelIds) ? msg.labelIds : [];
  const hasAttachmentHeader = payloadHasAttachment(msg?.payload);

  return {
    id: String(msg.id || ''),
    threadId: String(msg.threadId || ''),
    historyId: String(msg.historyId || ''),
    snippet: String(msg.snippet || ''),
    internalDate: Number(msg.internalDate || 0),
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    isDraft: labelIds.includes('DRAFT'),
    isImportant: labelIds.includes('IMPORTANT'),
    from: fromRaw,
    fromName: fromParsed.name,
    fromEmail: fromParsed.email,
    to: getHeader(headers, 'To'),
    cc: getHeader(headers, 'Cc'),
    subject: getHeader(headers, 'Subject') || '(no subject)',
    dateHeader: getHeader(headers, 'Date'),
    messageIdHeader: getHeader(headers, 'Message-ID'),
    hasAttachments: hasAttachmentHeader,
    sizeEstimate: Number(msg.sizeEstimate || 0)
  };
}

function buildMessageDetail(msg: any) {
  const headers = msg?.payload?.headers || [];
  const fromRaw = getHeader(headers, 'From');
  const fromParsed = parseAddressDisplay(fromRaw);
  const labelIds: string[] = Array.isArray(msg?.labelIds) ? msg.labelIds : [];
  const { textBody, htmlBody, attachments } = extractBodyAndAttachments(msg?.payload);
  const hasAttachmentHeader =
    attachments.some((a) => !a.inline) || payloadHasAttachment(msg?.payload);

  return {
    id: String(msg.id || ''),
    threadId: String(msg.threadId || ''),
    historyId: String(msg.historyId || ''),
    snippet: String(msg.snippet || ''),
    internalDate: Number(msg.internalDate || 0),
    labelIds,
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
    isDraft: labelIds.includes('DRAFT'),
    isImportant: labelIds.includes('IMPORTANT'),
    from: fromRaw,
    fromName: fromParsed.name,
    fromEmail: fromParsed.email,
    to: getHeader(headers, 'To'),
    cc: getHeader(headers, 'Cc'),
    subject: getHeader(headers, 'Subject') || '(no subject)',
    dateHeader: getHeader(headers, 'Date'),
    messageIdHeader: getHeader(headers, 'Message-ID'),
    hasAttachments: hasAttachmentHeader,
    sizeEstimate: Number(msg.sizeEstimate || 0),
    bcc: getHeader(headers, 'Bcc'),
    replyTo: getHeader(headers, 'Reply-To'),
    inReplyTo: getHeader(headers, 'In-Reply-To'),
    references: getHeader(headers, 'References'),
    listUnsubscribe: getHeader(headers, 'List-Unsubscribe'),
    textBody,
    htmlBody,
    attachments
  };
}

function validateAndParseAttachments(rawAttachments: unknown): AttachmentUpload[] {
  if (!Array.isArray(rawAttachments) || rawAttachments.length === 0) return [];
  if (rawAttachments.length > MAX_ATTACHMENTS) {
    throw new GmailHttpError(400, `Maximum ${MAX_ATTACHMENTS} attachments allowed per message.`);
  }
  let totalBytes = 0;
  const parsed: AttachmentUpload[] = [];
  for (const item of rawAttachments) {
    if (!item || typeof item !== 'object') {
      throw new GmailHttpError(400, 'Invalid attachment payload.');
    }
    const filename = sanitizeFilename((item as any).filename);
    const mimeType = sanitizeMimeType((item as any).mimeType);
    const rawData = typeof (item as any).dataBase64 === 'string' ? (item as any).dataBase64.trim() : '';
    const b64 = rawData.includes(',') ? rawData.split(',').pop()!.trim() : rawData;
    if (!b64) {
      throw new GmailHttpError(400, `Attachment "${filename}" is empty.`);
    }
    const cleanB64 = b64.replace(/\s+/g, '');
    const decodedBytes = Math.floor((cleanB64.length * 3) / 4);
    totalBytes += decodedBytes;
    if (totalBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      throw new GmailHttpError(400, 'Total attachment size exceeds the 10 MB limit.');
    }
    parsed.push({ filename, mimeType, dataBase64: cleanB64 });
  }
  return parsed;
}

function buildMimeRaw(opts: {
  from: string;
  to: string;
  cc?: string;
  bcc?: string;
  subject: string;
  textBody: string;
  htmlBody?: string;
  inReplyTo?: string;
  references?: string;
  attachments?: AttachmentUpload[];
}): string {
  const boundaryAlt = `mashos_alt_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
  const boundaryMix = `mashos_mix_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}`;
  const headers: string[] = [];

  if (opts.from) headers.push(`From: ${sanitizeHeaderValue(opts.from, 300)}`);
  if (opts.to) headers.push(`To: ${opts.to}`);
  if (opts.cc) headers.push(`Cc: ${opts.cc}`);
  if (opts.bcc) headers.push(`Bcc: ${opts.bcc}`);
  headers.push(`Subject: ${encodeHeaderUtf8(opts.subject || '')}`);
  headers.push(`Date: ${new Date().toUTCString()}`);
  headers.push('MIME-Version: 1.0');

  if (opts.inReplyTo) {
    headers.push(`In-Reply-To: ${sanitizeHeaderValue(opts.inReplyTo, 512)}`);
  }
  if (opts.references) {
    headers.push(`References: ${sanitizeHeaderValue(opts.references, 1900)}`);
  }

  const plainText = opts.textBody || (opts.htmlBody ? stripHtmlTags(opts.htmlBody) : '');
  const htmlContent = opts.htmlBody || '';
  const hasAttachments = Array.isArray(opts.attachments) && opts.attachments.length > 0;

  const altPart = htmlContent
    ? [
        `Content-Type: multipart/alternative; boundary="${boundaryAlt}"`,
        '',
        `--${boundaryAlt}`,
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        foldBase64(Buffer.from(plainText, 'utf8').toString('base64')),
        '',
        `--${boundaryAlt}`,
        'Content-Type: text/html; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        foldBase64(Buffer.from(htmlContent, 'utf8').toString('base64')),
        '',
        `--${boundaryAlt}--`
      ].join('\r\n')
    : [
        'Content-Type: text/plain; charset="UTF-8"',
        'Content-Transfer-Encoding: base64',
        '',
        foldBase64(Buffer.from(plainText, 'utf8').toString('base64'))
      ].join('\r\n');

  let fullMime = '';
  if (hasAttachments) {
    const parts: string[] = [
      ...headers,
      `Content-Type: multipart/mixed; boundary="${boundaryMix}"`,
      '',
      `--${boundaryMix}`,
      altPart
    ];
    for (const att of opts.attachments!) {
      const safeName = sanitizeFilename(att.filename).replace(/"/g, "'");
      parts.push(
        '',
        `--${boundaryMix}`,
        `Content-Type: ${att.mimeType}; name="${safeName}"`,
        `Content-Disposition: attachment; filename="${safeName}"`,
        'Content-Transfer-Encoding: base64',
        '',
        foldBase64(att.dataBase64)
      );
    }
    parts.push('', `--${boundaryMix}--`, '');
    fullMime = parts.join('\r\n');
  } else {
    fullMime = [...headers, altPart, ''].join('\r\n');
  }

  return base64UrlEncode(fullMime);
}

async function gmailFetch(token: string, path: string, init: RequestInit = {}): Promise<any> {
  if (path.startsWith('http') && path !== GOOGLE_USERINFO_URL) {
    throw new GmailHttpError(400, 'Disallowed upstream mail endpoint.');
  }
  const url = path.startsWith('http') ? path : `${GMAIL_API_BASE}${path}`;
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'Accept-Encoding': 'gzip',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {})
    }
  });

  if (resp.status === 204) return null;
  let data: any = null;
  const text = await resp.text();
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { raw: text };
    }
  }

  if (!resp.ok) {
    const message =
      data?.error?.message ||
      data?.error_description ||
      `Gmail API error (${resp.status})`;
    const reason = data?.error?.errors?.[0]?.reason || data?.error?.status || undefined;
    throw new GmailHttpError(resp.status, message, reason);
  }
  return data;
}

async function getSenderAddressCached(token: string, tokenHash: string): Promise<string> {
  const cacheKey = `sender:${tokenHash}`;
  const cached = getCached<string>(cacheKey);
  if (cached) return cached;
  const profile = await gmailFetch(token, '/profile');
  const email = String(profile?.emailAddress || '').trim();
  if (email) {
    setCached(cacheKey, tokenHash, email, PROFILE_TTL_MS);
  }
  return email;
}

async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let nextIdx = 0;
  const worker = async () => {
    while (nextIdx < items.length) {
      const current = nextIdx++;
      results[current] = await fn(items[current]);
    }
  };
  const workers = Array.from({ length: Math.min(limit, Math.max(1, items.length)) }, () => worker());
  await Promise.all(workers);
  return results;
}

function handleMailError(res: Response, err: unknown) {
  if (err instanceof GmailHttpError) {
    return res.status(err.status).json({
      error: err.message,
      code: err.code || (err.status === 401 ? 'GMAIL_TOKEN_EXPIRED' : 'GMAIL_API_ERROR')
    });
  }
  logSecurityEvent({
    event: 'server_error',
    path: '/api/mail',
    detail: err instanceof Error ? err.message : 'Unexpected mail server error'
  });
  return res.status(500).json({ error: 'An unexpected mail server error occurred.', code: 'MAIL_INTERNAL_ERROR' });
}

function buildFolderQuery(folder: string, searchQ: string): { labelIds?: string[]; q?: string } {
  const f = folder.toLowerCase().trim();
  const extra = sanitizeHeaderValue(searchQ, 500);
  const combine = (base: string) => (extra ? `(${base}) ${extra}` : base);

  switch (f) {
    case 'inbox':
      return extra ? { q: combine('in:inbox') } : { labelIds: ['INBOX'] };
    case 'starred':
      return extra ? { q: combine('is:starred') } : { labelIds: ['STARRED'] };
    case 'sent':
      return extra ? { q: combine('in:sent') } : { labelIds: ['SENT'] };
    case 'drafts':
      return extra ? { q: combine('in:drafts') } : { labelIds: ['DRAFT'] };
    case 'spam':
      return extra ? { q: combine('in:spam') } : { labelIds: ['SPAM'] };
    case 'trash':
      return extra ? { q: combine('in:trash') } : { labelIds: ['TRASH'] };
    case 'archive':
      return { q: combine('-in:inbox -in:sent -in:drafts -in:spam -in:trash') };
    case 'all':
      return extra ? { q: extra } : { q: '-in:spam -in:trash' };
    default:
      if (f.startsWith('label:')) {
        const labelId = folder.slice(6).trim();
        if (isValidGmailId(labelId)) {
          return extra ? { labelIds: [labelId], q: extra } : { labelIds: [labelId] };
        }
      }
      return extra ? { q: extra } : { labelIds: ['INBOX'] };
  }
}

export function registerMailRoutes(app: Express, deps: MailRouteDeps) {
  const { requireFirebaseAuth, rateLimit } = deps;
  const largeMailJson = express.json({ limit: '16mb' });

  // Honest runtime capabilities report
  app.get('/api/mail/capabilities', requireFirebaseAuth, (_req, res) => {
    res.json({
      providers: [
        {
          id: 'gmail',
          name: 'Gmail',
          status: 'available',
          supportsOAuth: true,
          supportsHistorySync: true,
          supportsAttachments: true,
          supportsRichText: true
        },
        {
          id: 'outlook',
          name: 'Outlook / Microsoft 365',
          status: 'planned',
          supportsOAuth: false,
          supportsHistorySync: false,
          supportsAttachments: false,
          supportsRichText: false
        },
        {
          id: 'yahoo',
          name: 'Yahoo Mail',
          status: 'planned',
          supportsOAuth: false,
          supportsHistorySync: false,
          supportsAttachments: false,
          supportsRichText: false
        }
      ],
      limits: {
        maxAttachments: MAX_ATTACHMENTS,
        maxTotalAttachmentBytes: MAX_TOTAL_ATTACHMENT_BYTES,
        maxListResults: MAX_LIST_RESULTS
      },
      serverFeatures: {
        serverRefreshTokens: false,
        pubsubWatchPush: false,
        backgroundHistoryPolling: true,
        reason: 'Preview uses client-side Google OAuth tokens held in memory (no server redirect secret or Pub/Sub topic deployed).'
      }
    });
  });

  // Profile (short-TTL cached by hashed token namespace)
  app.get('/api/mail/profile', rateLimit(60, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const bypassCache = req.query.refresh === '1';
    const cacheKey = `profile:${tokenHash}`;
    if (!bypassCache) {
      const cached = getCached(cacheKey);
      if (cached) return res.json(cached);
    }
    try {
      const [profile, userInfo] = await Promise.all([
        gmailFetch(token, '/profile'),
        gmailFetch(token, GOOGLE_USERINFO_URL).catch(() => null)
      ]);
      const result = {
        email: String(profile?.emailAddress || userInfo?.email || ''),
        displayName: String(userInfo?.name || profile?.emailAddress || ''),
        picture: typeof userInfo?.picture === 'string' ? userInfo.picture : '',
        messagesTotal: Number(profile?.messagesTotal || 0),
        threadsTotal: Number(profile?.threadsTotal || 0),
        historyId: String(profile?.historyId || '')
      };
      if (result.email) {
        setCached(`sender:${tokenHash}`, tokenHash, result.email, PROFILE_TTL_MS);
      }
      setCached(cacheKey, tokenHash, result, PROFILE_TTL_MS);
      res.json(result);
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Labels & unread counts — fast path: 1 list call + hydrate only INBOX & DRAFT counts (not 50 individual calls!)
  app.get('/api/mail/labels', rateLimit(90, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const bypassCache = req.query.refresh === '1';
    const cacheKey = `labels:${tokenHash}`;
    if (!bypassCache) {
      const cached = getCached(cacheKey);
      if (cached) return res.json(cached);
    }
    try {
      const listResp = await gmailFetch(token, '/labels');
      const rawLabels: any[] = Array.isArray(listResp?.labels) ? listResp.labels : [];
      const userLabels = rawLabels.filter((l) => l.type === 'user').slice(0, 40);
      const countLabelIds = new Set(['INBOX', 'DRAFT', 'SPAM', 'TRASH']);

      const hydratedMap = new Map<string, any>();
      const labelsToHydrate = rawLabels.filter((l) => countLabelIds.has(l.id));
      await Promise.all(
        labelsToHydrate.map(async (lbl) => {
          try {
            const d = await gmailFetch(
              token,
              `/labels/${encodeURIComponent(lbl.id)}?fields=id,name,type,messagesTotal,messagesUnread,threadsTotal,threadsUnread`
            );
            hydratedMap.set(String(lbl.id), d);
          } catch { /* fallback below */ }
        })
      );

      const detailed = rawLabels
        .filter((l) => ['INBOX', 'STARRED', 'SENT', 'DRAFT', 'SPAM', 'TRASH', 'UNREAD', 'IMPORTANT'].includes(l.id) || l.type === 'user')
        .slice(0, 50)
        .map((lbl) => {
          const d = hydratedMap.get(String(lbl.id));
          return {
            id: String(d?.id || lbl.id),
            name: String(d?.name || lbl.name),
            type: (d?.type || lbl.type) === 'user' ? 'user' : 'system',
            messagesTotal: Number(d?.messagesTotal || 0),
            messagesUnread: Number(d?.messagesUnread || 0),
            threadsTotal: Number(d?.threadsTotal || 0),
            threadsUnread: Number(d?.threadsUnread || 0),
            color: lbl.color || undefined
          };
        });

      const payload = {
        labels: detailed,
        hasUserLabels: userLabels.length > 0
      };
      setCached(cacheKey, tokenHash, payload, LABELS_TTL_MS);
      res.json(payload);
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Create custom label
  app.post('/api/mail/labels', rateLimit(30, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    try {
      const name = sanitizeHeaderValue(req.body?.name, 64);
      if (!name) return res.status(400).json({ error: 'Label name is required.' });
      const created = await gmailFetch(token, '/labels', {
        method: 'POST',
        body: JSON.stringify({
          name,
          labelListVisibility: 'labelShow',
          messageListVisibility: 'show'
        })
      });
      mailMemoryCache.delete(`labels:${tokenHash}`);
      res.status(201).json({
        id: String(created.id),
        name: String(created.name),
        type: 'user',
        messagesTotal: 0,
        messagesUnread: 0
      });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Delete custom label
  app.delete('/api/mail/labels/:id', rateLimit(30, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid label ID.' });
    try {
      await gmailFetch(token, `/labels/${encodeURIComponent(id)}`, { method: 'DELETE' });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.json({ ok: true, id });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // List messages (cached + partial fields + high-concurrency metadata hydration)
  app.get('/api/mail/messages', rateLimit(180, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    try {
      const folder = String(req.query.folder || 'inbox');
      const searchQ = String(req.query.q || '');
      const pageToken = typeof req.query.pageToken === 'string' ? req.query.pageToken.trim() : '';
      const maxResults = Math.max(1, Math.min(MAX_LIST_RESULTS, Number(req.query.maxResults || 25) || 25));
      const bypassCache = req.query.refresh === '1';

      const listCacheKey = `list:${tokenHash}:${folder}:${searchQ}:${pageToken}:${maxResults}`;
      if (!bypassCache) {
        const cachedList = getCached(listCacheKey);
        if (cachedList) return res.json(cachedList);
      }

      const params = new URLSearchParams();
      params.set('maxResults', String(maxResults));
      params.set('fields', 'messages(id,threadId),nextPageToken,resultSizeEstimate');
      if (folder.toLowerCase() === 'spam' || folder.toLowerCase() === 'trash') {
        params.set('includeSpamTrash', 'true');
      }

      const fq = buildFolderQuery(folder, searchQ);
      if (fq.labelIds) {
        for (const lid of fq.labelIds) params.append('labelIds', lid);
      }
      if (fq.q) params.set('q', fq.q);
      if (pageToken) params.set('pageToken', pageToken);

      const listResp = await gmailFetch(token, `/messages?${params.toString()}`);
      const refs: Array<{ id: string; threadId: string }> = Array.isArray(listResp?.messages) ? listResp.messages : [];

      const messages = await mapWithConcurrency(refs, MAX_METADATA_BATCH, async (ref) => {
        const msgKey = `msgmeta:${tokenHash}:${ref.id}`;
        if (!bypassCache) {
          const cachedMeta = getCached(msgKey);
          if (cachedMeta) return cachedMeta;
        }
        try {
          const msg = await gmailFetch(
            token,
            `/messages/${encodeURIComponent(ref.id)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Cc&metadataHeaders=Subject&metadataHeaders=Date&metadataHeaders=Message-ID&fields=id,threadId,historyId,snippet,internalDate,labelIds,sizeEstimate,payload(headers,filename,parts(filename,headers))`
          );
          const summary = buildMessageSummary(msg);
          setCached(msgKey, tokenHash, summary, MSG_META_TTL_MS);
          return summary;
        } catch {
          return null;
        }
      });

      const payload = {
        messages: messages.filter(Boolean),
        nextPageToken: typeof listResp?.nextPageToken === 'string' ? listResp.nextPageToken : null,
        resultSizeEstimate: Number(listResp?.resultSizeEstimate || 0)
      };
      setCached(listCacheKey, tokenHash, payload, LIST_TTL_MS);
      res.json(payload);
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Get single full message
  app.get('/api/mail/messages/:id', rateLimit(180, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid message ID.' });
    const cacheKey = `msgfull:${tokenHash}:${id}`;
    if (req.query.refresh !== '1') {
      const cached = getCached(cacheKey);
      if (cached) return res.json(cached);
    }
    try {
      const msg = await gmailFetch(token, `/messages/${encodeURIComponent(id)}?format=full`);
      const detail = buildMessageDetail(msg);
      setCached(cacheKey, tokenHash, detail, THREAD_TTL_MS);
      res.json(detail);
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Get full conversation thread (cached briefly for instant thread reopen/navigation)
  app.get('/api/mail/threads/:threadId', rateLimit(180, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const threadId = req.params.threadId;
    if (!isValidGmailId(threadId)) return res.status(400).json({ error: 'Invalid thread ID.' });
    const cacheKey = `thread:${tokenHash}:${threadId}`;
    if (req.query.refresh !== '1') {
      const cached = getCached(cacheKey);
      if (cached) return res.json(cached);
    }
    try {
      const thread = await gmailFetch(token, `/threads/${encodeURIComponent(threadId)}?format=full`);
      const messages = Array.isArray(thread?.messages)
        ? thread.messages.map((m: any) => buildMessageDetail(m)).sort((a: any, b: any) => a.internalDate - b.internalDate)
        : [];
      const payload = {
        id: String(thread?.id || threadId),
        historyId: String(thread?.historyId || ''),
        messages
      };
      setCached(cacheKey, tokenHash, payload, THREAD_TTL_MS);
      res.json(payload);
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Download attachment safely
  app.get('/api/mail/messages/:id/attachments/:attachmentId', rateLimit(60, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const { id, attachmentId } = req.params;
    if (!isValidGmailId(id) || !isValidGmailAttachmentId(attachmentId)) {
      return res.status(400).json({ error: 'Invalid message or attachment ID.' });
    }
    try {
      const filename = sanitizeFilename(req.query.filename);
      const rawMime = sanitizeMimeType(req.query.mimeType);
      const safeDownloadMime = /(html|xml|svg|javascript|ecmascript)/i.test(rawMime)
        ? 'application/octet-stream'
        : rawMime;
      const att = await gmailFetch(
        token,
        `/messages/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`
      );
      const buf = base64UrlDecodeToBuffer(att?.data);
      res.setHeader('Content-Type', safeDownloadMime);
      res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/"/g, "'")}"`);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'no-store');
      return res.send(buf);
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Modify labels on a single message
  app.post('/api/mail/messages/:id/modify', rateLimit(180, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid message ID.' });
    try {
      const addLabelIds = Array.isArray(req.body?.addLabelIds)
        ? req.body.addLabelIds.filter((l: unknown) => isValidGmailId(l)).slice(0, 20)
        : [];
      const removeLabelIds = Array.isArray(req.body?.removeLabelIds)
        ? req.body.removeLabelIds.filter((l: unknown) => isValidGmailId(l)).slice(0, 20)
        : [];
      const updated = await gmailFetch(token, `/messages/${encodeURIComponent(id)}/modify`, {
        method: 'POST',
        body: JSON.stringify({ addLabelIds, removeLabelIds })
      });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.json({ id: String(updated?.id || id), labelIds: Array.isArray(updated?.labelIds) ? updated.labelIds : [] });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Batch modify messages
  app.post('/api/mail/messages/batch-modify', rateLimit(120, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    try {
      const ids = Array.isArray(req.body?.ids)
        ? req.body.ids.filter((id: unknown) => isValidGmailId(id)).slice(0, MAX_BATCH_IDS)
        : [];
      if (ids.length === 0) return res.status(400).json({ error: 'No valid message IDs provided.' });
      const addLabelIds = Array.isArray(req.body?.addLabelIds)
        ? req.body.addLabelIds.filter((l: unknown) => isValidGmailId(l)).slice(0, 20)
        : [];
      const removeLabelIds = Array.isArray(req.body?.removeLabelIds)
        ? req.body.removeLabelIds.filter((l: unknown) => isValidGmailId(l)).slice(0, 20)
        : [];
      await gmailFetch(token, '/messages/batchModify', {
        method: 'POST',
        body: JSON.stringify({ ids, addLabelIds, removeLabelIds })
      });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.json({ ok: true, count: ids.length });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Move to Trash / Restore from Trash
  app.post('/api/mail/messages/:id/trash', rateLimit(60, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid message ID.' });
    try {
      const updated = await gmailFetch(token, `/messages/${encodeURIComponent(id)}/trash`, { method: 'POST' });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.json({ ok: true, id: String(updated?.id || id), labelIds: updated?.labelIds || [] });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  app.post('/api/mail/messages/:id/untrash', rateLimit(60, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid message ID.' });
    try {
      const updated = await gmailFetch(token, `/messages/${encodeURIComponent(id)}/untrash`, { method: 'POST' });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.json({ ok: true, id: String(updated?.id || id), labelIds: updated?.labelIds || [] });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Send real email using authenticated Gmail account as sender
  app.post('/api/mail/send', largeMailJson, rateLimit(30, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    try {
      const to = validateRecipientList(req.body?.to);
      const cc = validateRecipientList(req.body?.cc);
      const bcc = validateRecipientList(req.body?.bcc);
      if (!to && !cc && !bcc) {
        return res.status(400).json({ error: 'At least one recipient (To, Cc, or Bcc) is required.' });
      }
      const subject = sanitizeHeaderValue(req.body?.subject, 500);
      const textBody = typeof req.body?.textBody === 'string' ? req.body.textBody : '';
      const htmlBody = typeof req.body?.htmlBody === 'string' ? req.body.htmlBody : '';
      const threadId = isValidGmailId(req.body?.threadId) ? req.body.threadId : undefined;
      const inReplyTo = typeof req.body?.inReplyTo === 'string' ? sanitizeHeaderValue(req.body.inReplyTo, 512) : undefined;
      const references = typeof req.body?.references === 'string' ? sanitizeHeaderValue(req.body.references, 1900) : undefined;
      const attachments = validateAndParseAttachments(req.body?.attachments);

      // Cached sender identity lookup saves an extra /profile RTT on repeat sends
      const senderEmail = await getSenderAddressCached(token, tokenHash);
      const senderName = typeof req.body?.senderName === 'string'
        ? sanitizeHeaderValue(req.body.senderName, 100).replace(/"/g, '')
        : '';
      const fromHeader = senderEmail ? (senderName ? `"${senderName}" <${senderEmail}>` : senderEmail) : '';

      const raw = buildMimeRaw({
        from: fromHeader,
        to,
        cc,
        bcc,
        subject,
        textBody,
        htmlBody,
        inReplyTo,
        references,
        attachments
      });

      const body: Record<string, any> = { raw };
      if (threadId) body.threadId = threadId;

      const sent = await gmailFetch(token, '/messages/send', {
        method: 'POST',
        body: JSON.stringify(body)
      });

      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.status(201).json({
        ok: true,
        id: String(sent?.id || ''),
        threadId: String(sent?.threadId || ''),
        from: senderEmail,
        labelIds: Array.isArray(sent?.labelIds) ? sent.labelIds : ['SENT']
      });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Drafts CRUD
  app.get('/api/mail/drafts', rateLimit(90, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const bypassCache = req.query.refresh === '1';
    const cacheKey = `drafts:${tokenHash}`;
    if (!bypassCache) {
      const cached = getCached(cacheKey);
      if (cached) return res.json(cached);
    }
    try {
      const listResp = await gmailFetch(token, '/drafts?maxResults=40&fields=drafts(id)');
      const refs: Array<{ id: string }> = Array.isArray(listResp?.drafts) ? listResp.drafts : [];
      const drafts = await mapWithConcurrency(refs, MAX_METADATA_BATCH, async (ref) => {
        try {
          const d = await gmailFetch(
            token,
            `/drafts/${encodeURIComponent(ref.id)}?format=metadata&fields=id,message(id,threadId,historyId,snippet,internalDate,labelIds,sizeEstimate,payload(headers,filename,parts(filename,headers)))`
          );
          return {
            draftId: String(d.id || ref.id),
            ...buildMessageSummary(d.message || {})
          };
        } catch {
          return null;
        }
      });
      const payload = { drafts: drafts.filter(Boolean) };
      setCached(cacheKey, tokenHash, payload, LIST_TTL_MS);
      res.json(payload);
    } catch (err) {
      handleMailError(res, err);
    }
  });

  app.get('/api/mail/drafts/:id', rateLimit(90, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid draft ID.' });
    try {
      const d = await gmailFetch(token, `/drafts/${encodeURIComponent(id)}?format=full`);
      res.json({
        draftId: String(d.id || id),
        ...buildMessageDetail(d.message || {})
      });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  app.post('/api/mail/drafts', largeMailJson, rateLimit(40, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    try {
      const to = validateRecipientList(req.body?.to);
      const cc = validateRecipientList(req.body?.cc);
      const bcc = validateRecipientList(req.body?.bcc);
      const subject = sanitizeHeaderValue(req.body?.subject, 500);
      const textBody = typeof req.body?.textBody === 'string' ? req.body.textBody : '';
      const htmlBody = typeof req.body?.htmlBody === 'string' ? req.body.htmlBody : '';
      const threadId = isValidGmailId(req.body?.threadId) ? req.body.threadId : undefined;
      const attachments = validateAndParseAttachments(req.body?.attachments);

      const fromHeader = await getSenderAddressCached(token, tokenHash);
      const raw = buildMimeRaw({ from: fromHeader, to, cc, bcc, subject, textBody, htmlBody, attachments });

      const message: Record<string, any> = { raw };
      if (threadId) message.threadId = threadId;

      const created = await gmailFetch(token, '/drafts', {
        method: 'POST',
        body: JSON.stringify({ message })
      });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.status(201).json({
        ok: true,
        draftId: String(created?.id || ''),
        messageId: String(created?.message?.id || ''),
        threadId: String(created?.message?.threadId || '')
      });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  app.put('/api/mail/drafts/:id', largeMailJson, rateLimit(40, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid draft ID.' });
    try {
      const to = validateRecipientList(req.body?.to);
      const cc = validateRecipientList(req.body?.cc);
      const bcc = validateRecipientList(req.body?.bcc);
      const subject = sanitizeHeaderValue(req.body?.subject, 500);
      const textBody = typeof req.body?.textBody === 'string' ? req.body.textBody : '';
      const htmlBody = typeof req.body?.htmlBody === 'string' ? req.body.htmlBody : '';
      const threadId = isValidGmailId(req.body?.threadId) ? req.body.threadId : undefined;
      const attachments = validateAndParseAttachments(req.body?.attachments);

      const fromHeader = await getSenderAddressCached(token, tokenHash);
      const raw = buildMimeRaw({ from: fromHeader, to, cc, bcc, subject, textBody, htmlBody, attachments });

      const message: Record<string, any> = { raw };
      if (threadId) message.threadId = threadId;

      const updated = await gmailFetch(token, `/drafts/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify({ id, message })
      });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.json({
        ok: true,
        draftId: String(updated?.id || id),
        messageId: String(updated?.message?.id || ''),
        threadId: String(updated?.message?.threadId || '')
      });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  app.delete('/api/mail/drafts/:id', rateLimit(40, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid draft ID.' });
    try {
      await gmailFetch(token, `/drafts/${encodeURIComponent(id)}`, { method: 'DELETE' });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.json({ ok: true, id });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  app.post('/api/mail/drafts/:id/send', rateLimit(30, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    const id = req.params.id;
    if (!isValidGmailId(id)) return res.status(400).json({ error: 'Invalid draft ID.' });
    try {
      const sent = await gmailFetch(token, '/drafts/send', {
        method: 'POST',
        body: JSON.stringify({ id })
      });
      invalidateTokenNamespace(tokenHash, { keepProfile: true });
      res.json({ ok: true, id: String(sent?.id || ''), threadId: String(sent?.threadId || '') });
    } catch (err) {
      handleMailError(res, err);
    }
  });

  // Incremental mailbox sync via Gmail History API (with automatic expiration recovery)
  app.post('/api/mail/sync', rateLimit(90, 60_000), requireFirebaseAuth, async (req, res) => {
    const token = requireGmailToken(req, res);
    if (!token) return;
    const tokenHash = hashTokenNamespace(token);
    try {
      const rawStartId = typeof req.body?.startHistoryId === 'string' ? req.body.startHistoryId.trim() : '';
      const startHistoryId = /^\d{1,30}$/.test(rawStartId) ? rawStartId : '';

      // If no baseline historyId exists yet, perform initial sync anchor
      if (!startHistoryId) {
        const [profile, inboxResp] = await Promise.all([
          gmailFetch(token, '/profile?fields=emailAddress,historyId'),
          gmailFetch(token, '/messages?labelIds=INBOX&maxResults=15&fields=messages(id)')
        ]);
        if (profile?.emailAddress) {
          setCached(`sender:${tokenHash}`, tokenHash, String(profile.emailAddress).trim(), PROFILE_TTL_MS);
        }
        const refs: Array<{ id: string }> = Array.isArray(inboxResp?.messages) ? inboxResp.messages : [];
        return res.json({
          mode: 'initial',
          resetRequired: false,
          historyId: String(profile?.historyId || ''),
          addedMessageIds: refs.map((r) => String(r.id)),
          newMessages: [],
          changed: false
        });
      }

      try {
        const params = new URLSearchParams();
        params.set('startHistoryId', startHistoryId);
        params.set('maxResults', '50');
        params.append('historyTypes', 'messageAdded');
        params.append('historyTypes', 'labelAdded');
        params.append('historyTypes', 'labelRemoved');

        const hist = await gmailFetch(token, `/history?${params.toString()}`);
        const records: any[] = Array.isArray(hist?.history) ? hist.history : [];
        const addedSet = new Set<string>();
        const changed = records.length > 0;

        if (changed) {
          invalidateTokenNamespace(tokenHash, { keepProfile: true });
        }

        for (const rec of records) {
          if (Array.isArray(rec?.messagesAdded)) {
            for (const entry of rec.messagesAdded) {
              const msg = entry?.message;
              const labels: string[] = Array.isArray(msg?.labelIds) ? msg.labelIds : [];
              if (msg?.id && labels.includes('INBOX') && !labels.includes('SENT')) {
                addedSet.add(String(msg.id));
              }
            }
          }
        }

        const addedIds = Array.from(addedSet).slice(0, 10);
        const newMessages = await mapWithConcurrency(addedIds, 8, async (msgId) => {
          try {
            const msg = await gmailFetch(
              token,
              `/messages/${encodeURIComponent(msgId)}?format=metadata&metadataHeaders=From&metadataHeaders=To&metadataHeaders=Subject&metadataHeaders=Date&fields=id,threadId,historyId,snippet,internalDate,labelIds,sizeEstimate,payload(headers,filename,parts(filename,headers))`
            );
            return buildMessageSummary(msg);
          } catch {
            return null;
          }
        });

        return res.json({
          mode: 'incremental',
          resetRequired: false,
          historyId: String(hist?.historyId || startHistoryId),
          addedMessageIds: addedIds,
          newMessages: newMessages.filter(Boolean),
          changed
        });
      } catch (err: any) {
        // Gmail returns 404 when startHistoryId has expired — recover automatically
        if (err instanceof GmailHttpError && err.status === 404) {
          invalidateTokenNamespace(tokenHash, { keepProfile: true });
          const [profile, inboxResp] = await Promise.all([
            gmailFetch(token, '/profile?fields=emailAddress,historyId'),
            gmailFetch(token, '/messages?labelIds=INBOX&maxResults=15&fields=messages(id)')
          ]);
          const refs: Array<{ id: string }> = Array.isArray(inboxResp?.messages) ? inboxResp.messages : [];
          return res.json({
            mode: 'recovery',
            resetRequired: true,
            historyId: String(profile?.historyId || ''),
            addedMessageIds: refs.map((r) => String(r.id)),
            newMessages: [],
            changed: true
          });
        }
        throw err;
      }
    } catch (err) {
      handleMailError(res, err);
    }
  });
}
