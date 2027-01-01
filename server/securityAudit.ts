// Structured Backend Security Audit Logger (no UI dashboard, no secrets/PII stored)
// Writes redacted JSON records to stdout (Cloud Logging compatible) and keeps a bounded ring buffer.

export type SecurityEventType =
  | 'auth_failure'
  | 'session_created'
  | 'session_revoked'
  | 'csrf_blocked'
  | 'authz_denied'
  | 'rate_limited'
  | 'ai_quota_exceeded'
  | 'ai_policy_blocked'
  | 'ssrf_blocked'
  | 'firewall_blocked'
  | 'ws_rejected'
  | 'ws_rate_limited'
  | 'server_error';

export type SecuritySeverity = 'info' | 'warn' | 'error';

export interface SecurityAuditEvent {
  ts: string;
  event: SecurityEventType;
  severity: SecuritySeverity;
  uid?: string;
  ip?: string;
  method?: string;
  path?: string;
  detail?: string;
  meta?: Record<string, string | number | boolean | null>;
}

const MAX_BUFFER_EVENTS = 500;
const SENSITIVE_KEY_RE = /(pass(word)?|token|auth(orization)?|cookie|secret|api[-_]?key|credential|email|session|bearer|gmail)/i;

const auditBuffer: SecurityAuditEvent[] = [];

function cleanString(value: unknown, maxLen = 180): string {
  return String(value ?? '')
    .replace(/[\r\n\t\0]+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function redactMeta(raw: Record<string, unknown> | undefined): Record<string, string | number | boolean | null> | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const out: Record<string, string | number | boolean | null> = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw)) {
    if (count >= 12) break;
    const safeKey = cleanString(k, 48);
    if (!safeKey) continue;
    if (SENSITIVE_KEY_RE.test(safeKey)) {
      out[safeKey] = '[REDACTED]';
    } else if (typeof v === 'number' && Number.isFinite(v)) {
      out[safeKey] = v;
    } else if (typeof v === 'boolean' || v === null) {
      out[safeKey] = v;
    } else {
      out[safeKey] = cleanString(v, 140);
    }
    count += 1;
  }
  return count > 0 ? out : undefined;
}

export function logSecurityEvent(input: {
  event: SecurityEventType;
  severity?: SecuritySeverity;
  uid?: string;
  ip?: string;
  method?: string;
  path?: string;
  detail?: string;
  meta?: Record<string, unknown>;
}): void {
  const severity: SecuritySeverity =
    input.severity ||
    (input.event === 'server_error'
      ? 'error'
      : input.event === 'session_created' || input.event === 'session_revoked'
        ? 'info'
        : 'warn');

  const record: SecurityAuditEvent = {
    ts: new Date().toISOString(),
    event: input.event,
    severity,
    ...(input.uid ? { uid: cleanString(input.uid, 128) } : {}),
    ...(input.ip ? { ip: cleanString(input.ip, 64) } : {}),
    ...(input.method ? { method: cleanString(input.method, 12).toUpperCase() } : {}),
    ...(input.path ? { path: cleanString(input.path, 160) } : {}),
    ...(input.detail ? { detail: cleanString(input.detail, 220) } : {}),
    ...(input.meta ? { meta: redactMeta(input.meta) } : {})
  };

  if (auditBuffer.length >= MAX_BUFFER_EVENTS) {
    auditBuffer.shift();
  }
  auditBuffer.push(record);

  // Structured JSON log for backend / Cloud Run logging without leaking secrets or PII
  const line = JSON.stringify({ scope: 'mashos.security', ...record });
  if (severity === 'error') {
    console.error(line);
  } else if (severity === 'warn') {
    console.warn(line);
  } else {
    console.info(line);
  }
}

export function getRecentSecurityEventsCount(): number {
  return auditBuffer.length;
}
