/**
 * Safe HTML Escaping, URL Validation, and Expression Utilities
 */
import { isVmSandboxMode } from './vmSandbox.ts';

const vmIsolatedMemoryStore = new Map<string, string>();

const HTML_ENTITY_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

export function escapeHTML(str: unknown): string {
  return String(str ?? '').replace(/[&<>"']/g, ch => HTML_ENTITY_MAP[ch] || ch);
}

export const MAX_USER_STORAGE_BYTES = 5 * 1024 * 1024 * 1024; // 5 GB per user
export const MAX_USER_STORAGE_LABEL = '5 GB';
export const STORAGE_WARNING_BYTES = Math.round(4.5 * 1024 * 1024 * 1024); // 4.5 GB warning threshold (90%)
export const STORAGE_WARNING_LABEL = '4.5 GB';

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Measures the real byte size of stored file content:
 * - For base64 data URIs (images, audio, video, PDFs), computes decoded binary bytes (not inflated base64 text length).
 * - For text/code/markup, computes exact UTF-8 byte length.
 */
export function measureContentBytes(content: unknown): number {
  if (typeof content !== 'string' || content.length === 0) return 0;
  if (content.startsWith('data:')) {
    const commaIdx = content.indexOf(',');
    if (commaIdx > 0) {
      const meta = content.slice(5, commaIdx);
      const payload = content.slice(commaIdx + 1);
      if (/;base64$/i.test(meta) || /;base64(?:;|$)/i.test(meta)) {
        const clean = payload.replace(/\s+/g, '');
        if (!clean.length) return 0;
        const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
        return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
      }
      try {
        const decoded = decodeURIComponent(payload);
        return typeof TextEncoder !== 'undefined'
          ? new TextEncoder().encode(decoded).byteLength
          : new Blob([decoded]).size;
      } catch {
        // Fall through to raw UTF-8 length
      }
    }
  }
  return typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(content).byteLength
    : new Blob([content]).size;
}

/**
 * Checks if URL uses strictly http:// or https://
 */
export function isSafeHttpUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

/**
 * Validates URLs used for avatars, wallpapers, or chat media.
 * Allows http(s):// and raster/webp data:image/* URLs (blocks SVG/HTML/javascript:).
 */
export function isSafeImageUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (/^data:image\/(png|jpe?g|gif|webp|bmp|avif|x-icon|vnd\.microsoft\.icon)(?:;[a-z0-9._-]+=[a-z0-9._-]+)*;base64,[a-zA-Z0-9+/=\s]+$/i.test(trimmed)) {
    return true;
  }
  if (/^\/assets\/[a-zA-Z0-9_.\-/]+\.(png|jpe?g|webp|gif|bmp|avif|ico)$/i.test(trimmed) && !trimmed.includes('..')) {
    return true;
  }
  return isSafeHttpUrl(trimmed);
}

export function sanitizeLinkUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (isSafeHttpUrl(trimmed)) return trimmed;
  return '#';
}

/**
 * Sanitizes rich-text HTML documents (Docs & live collaboration) to block active script execution,
 * embedded frames/objects, inline event handlers, and dangerous URL/style schemes.
 */
export function sanitizeRichHtml(raw: string): string {
  if (!raw || typeof DOMParser === 'undefined') return '';
  const doc = new DOMParser().parseFromString(raw, 'text/html');
  doc
    .querySelectorAll('script, iframe, frame, frameset, object, embed, applet, link, meta, base, style, svg, math, form, input, button, textarea, select, option, template')
    .forEach((el) => el.remove());

  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const rawVal = attr.value || '';
      const compactVal = rawVal.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();

      if (name.startsWith('on') || name === 'srcdoc' || name === 'srcset') {
        el.removeAttribute(attr.name);
        continue;
      }
      if (
        name === 'href' ||
        name === 'src' ||
        name === 'action' ||
        name === 'formaction' ||
        name === 'xlink:href' ||
        name === 'poster' ||
        name === 'background'
      ) {
        if (name === 'src' || name === 'poster') {
          if (!isSafeImageUrl(rawVal) && !isSafeHttpUrl(rawVal)) {
            el.removeAttribute(attr.name);
          }
        } else if (
          compactVal.startsWith('javascript:') ||
          compactVal.startsWith('vbscript:') ||
          compactVal.startsWith('data:') ||
          (!isSafeHttpUrl(rawVal) && !rawVal.trim().startsWith('#'))
        ) {
          el.removeAttribute(attr.name);
        }
        continue;
      }
      if (name === 'style') {
        if (/expression\s*\(|javascript:|vbscript:|url\s*\(|@import|behavior\s*:/i.test(compactVal)) {
          el.removeAttribute(attr.name);
        }
      }
    }
    if (el.tagName === 'A' && el.hasAttribute('href')) {
      el.setAttribute('rel', 'noopener noreferrer');
    }
  });
  return doc.body.innerHTML;
}

/**
 * Recursive-descent arithmetic expression evaluator (+, -, *, /, %, ^, parentheses).
 * Replaces unsafe dynamic eval/Function usage across calculator, spotlight, clock, shell, and spreadsheets.
 */
export function evaluateMathExpression(rawExpr: string): number {
  const expr = (rawExpr || '').replace(/\s+/g, '');
  if (!expr) throw new Error('Empty expression');
  if (!/^[0-9+\-*/().%^]+$/.test(expr)) {
    throw new Error('Invalid characters in arithmetic expression');
  }

  let pos = 0;

  const parseExpression = (): number => {
    let val = parseTerm();
    while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
      const op = expr[pos++];
      const right = parseTerm();
      val = op === '+' ? val + right : val - right;
    }
    return val;
  };

  const parseTerm = (): number => {
    let val = parsePower();
    while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/' || expr[pos] === '%')) {
      const op = expr[pos++];
      const right = parsePower();
      if ((op === '/' || op === '%') && right === 0) {
        throw new Error('Division by zero');
      }
      if (op === '*') val *= right;
      else if (op === '/') val /= right;
      else val %= right;
    }
    return val;
  };

  const parsePower = (): number => {
    const base = parseUnary();
    if (pos < expr.length && expr[pos] === '^') {
      pos++;
      const exp = parsePower(); // right-associative
      return Math.pow(base, exp);
    }
    return base;
  };

  const parseUnary = (): number => {
    if (expr[pos] === '+') {
      pos++;
      return parseUnary();
    }
    if (expr[pos] === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  };

  const parsePrimary = (): number => {
    if (expr[pos] === '(') {
      pos++;
      const val = parseExpression();
      if (expr[pos] !== ')') throw new Error('Mismatched parentheses');
      pos++;
      return val;
    }

    const start = pos;
    let sawDot = false;
    while (pos < expr.length && ((expr[pos] >= '0' && expr[pos] <= '9') || (expr[pos] === '.' && !sawDot))) {
      if (expr[pos] === '.') sawDot = true;
      pos++;
    }
    if (start === pos) {
      throw new Error(`Unexpected token at index ${pos}`);
    }
    const numStr = expr.slice(start, pos);
    const num = Number(numStr);
    if (!Number.isFinite(num)) throw new Error('Invalid number');
    return num;
  };

  const result = parseExpression();
  if (pos !== expr.length) {
    throw new Error(`Unexpected trailing character at index ${pos}`);
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is not a finite number');
  }
  return result;
}

/**
 * Checks if MashOS is currently displaying the Lock Screen, Login Page (auth-screen), or Startup splash
 */
export function isScreenLockedOrAuth(): boolean {
  if (typeof document === 'undefined') return false;
  const lockEl = document.getElementById('lock-screen');
  if (lockEl && !lockEl.classList.contains('hidden') && lockEl.style.display !== 'none') {
    return true;
  }
  const authEl = document.getElementById('auth-screen');
  if (authEl && !authEl.classList.contains('hidden') && authEl.style.display !== 'none') {
    return true;
  }
  const startupEl = document.getElementById('startup-screen');
  if (startupEl && !startupEl.classList.contains('hidden') && startupEl.style.display !== 'none') {
    return true;
  }
  return false;
}

/**
 * Renders Lucide icons, scoped to a subtree when supported by the loaded Lucide UMD bundle.
 */
export function refreshIcons(root?: Element | null): void {
  const lucide = (window as any).lucide;
  if (!lucide || typeof lucide.createIcons !== 'function') return;
  try {
    if (root && lucide.icons) {
      lucide.createIcons({ icons: lucide.icons, root });
    } else {
      lucide.createIcons();
    }
  } catch {
    try {
      lucide.createIcons();
    } catch { /* ignore */ }
  }
}

export function safeGetItem(key: string): string | null {
  if (isVmSandboxMode()) {
    return vmIsolatedMemoryStore.has(key) ? vmIsolatedMemoryStore.get(key)! : null;
  }
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function reclaimBloatedCacheSpace(preserveKey?: string): boolean {
  if (isVmSandboxMode()) return false;
  try {
    if (typeof localStorage === 'undefined') return false;
    let freed = false;
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k !== preserveKey) keys.push(k);
    }

    // First compact oversized cloud app cache entries (>80KB) into metadata-only entries
    for (const k of keys) {
      if (!k.startsWith('mashos_cloud_app_')) continue;
      const val = localStorage.getItem(k);
      if (!val || val.length < 80_000) continue;
      try {
        const list = JSON.parse(val);
        if (Array.isArray(list)) {
          const compacted = list.map((rec: any) => {
            if (!rec || typeof rec !== 'object') return rec;
            const serialized = JSON.stringify(rec.data ?? null);
            if (serialized && serialized.length > 40_000) {
              return {
                ...rec,
                data: {
                  _offloaded: true,
                  _storagePath: rec.storagePath || rec.data?._storagePath || '',
                  _cachedTrimmed: true
                }
              };
            }
            return rec;
          });
          localStorage.setItem(k, JSON.stringify(compacted));
          freed = true;
        }
      } catch {
        localStorage.removeItem(k);
        freed = true;
      }
    }
    return freed;
  } catch {
    return false;
  }
}

export function safeSetItem(key: string, value: string): boolean {
  if (isVmSandboxMode()) {
    vmIsolatedMemoryStore.set(key, String(value));
    return true;
  }
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(key, value);
    return true;
  } catch {
    if (reclaimBloatedCacheSpace(key)) {
      try {
        localStorage.setItem(key, value);
        return true;
      } catch {
        return false;
      }
    }
    return false;
  }
}

export function safeRemoveItem(key: string): void {
  if (isVmSandboxMode()) {
    vmIsolatedMemoryStore.delete(key);
    return;
  }
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.removeItem(key);
  } catch { /* ignore */ }
}

export function safeGetJson<T>(key: string, fallback: T): T {
  const raw = safeGetItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeSetJson(key: string, value: unknown): boolean {
  try {
    return safeSetItem(key, JSON.stringify(value));
  } catch {
    return false;
  }
}
