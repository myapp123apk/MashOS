// MashOS Kernel Script & Outgoing Network Firewall Ruleset
// Inspects script payloads before sandbox execution and validates URLs against dangerous schemes or internal targets.

export interface FirewallVerdict {
  allowed: boolean;
  ruleId?: string;
  reason?: string;
}

interface ScriptRule {
  id: string;
  reason: string;
  languages: ReadonlyArray<'python' | 'mashscript' | 'all'>;
  test: (code: string) => boolean;
}

const MAX_SCRIPT_BYTES = 100_000;

const SCRIPT_FIREWALL_RULES: ReadonlyArray<ScriptRule> = [
  {
    id: 'KFW-SCR-001',
    reason: 'Blocked null-byte injection in script payload.',
    languages: ['all'],
    test: (code) => /\0/.test(code)
  },
  {
    id: 'KFW-SCR-002',
    reason: 'Script payload exceeds the 100 KB kernel safety limit.',
    languages: ['all'],
    test: (code) => code.length > MAX_SCRIPT_BYTES
  },
  {
    id: 'KFW-SCR-003',
    reason: 'Blocked unauthorized browser DOM/storage/cookie bridge access from sandboxed Python.',
    languages: ['python'],
    test: (code) =>
      /\b(?:from\s+js\s+import\s+(?:document|window|localStorage|sessionStorage|indexedDB|cookie)|js\.(?:document|window|localStorage|sessionStorage|indexedDB|parent|top|opener)\b)/i.test(
        code
      )
  },
  {
    id: 'KFW-SCR-004',
    reason: 'Blocked internal/metadata network target inside sandboxed script.',
    languages: ['python'],
    test: (code) =>
      /(?:pyfetch|fetch|urlopen|requests\.(?:get|post|put|delete|head|request))[\s\S]{0,160}(?:169\.254\.169\.254|metadata\.google\.internal|127\.0\.0\.1|localhost|0\.0\.0\.0|\[::1\])/i.test(
        code
      )
  },
  {
    id: 'KFW-SCR-005',
    reason: 'Blocked native foreign-function or host subprocess bridge import.',
    languages: ['python'],
    test: (code) =>
      /\b(?:ctypes\.(?:CDLL|WinDLL|OleDLL|PyDLL)|_posixsubprocess|pty\.spawn)\b/.test(code)
  }
];

/**
 * Inspects a script payload before dispatching it to an isolated client execution worker.
 */
export function inspectScriptPayload(
  code: unknown,
  language: 'python' | 'mashscript' = 'python'
): FirewallVerdict {
  if (typeof code !== 'string') {
    return { allowed: false, ruleId: 'KFW-SCR-000', reason: 'Script payload must be a text string.' };
  }
  for (const rule of SCRIPT_FIREWALL_RULES) {
    if (!rule.languages.includes('all') && !rule.languages.includes(language)) continue;
    if (rule.test(code)) {
      return { allowed: false, ruleId: rule.id, reason: rule.reason };
    }
  }
  return { allowed: true };
}

/**
 * Validates an outgoing URL against unsafe schemes and cloud-metadata/loopback hosts.
 */
export function inspectOutgoingNetworkUrl(rawUrl: string): FirewallVerdict {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return { allowed: false, ruleId: 'KFW-URL-001', reason: 'Empty URL.' };
  if (/[\0\r\n]/.test(trimmed)) {
    return { allowed: false, ruleId: 'KFW-URL-002', reason: 'Control characters are blocked in URLs.' };
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return { allowed: false, ruleId: 'KFW-URL-003', reason: `Protocol ${parsed.protocol} is blocked.` };
    }
    const host = parsed.hostname.toLowerCase().replace(/\.+$/, '');
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host === '::1' ||
      host === '[::1]' ||
      host === '169.254.169.254' ||
      host === 'metadata.google.internal' ||
      host.endsWith('.internal')
    ) {
      return { allowed: false, ruleId: 'KFW-URL-004', reason: 'Blocked restricted internal host.' };
    }
    return { allowed: true };
  } catch {
    return { allowed: false, ruleId: 'KFW-URL-005', reason: 'Malformed URL.' };
  }
}
