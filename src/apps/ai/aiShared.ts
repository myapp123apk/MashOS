import { getFirebaseIdToken } from '../../core/firebase.ts';
import { escapeHTML, isSafeHttpUrl } from '../../core/utils.ts';

export type AIAppId = 'gemini' | 'grok' | 'deepseek' | 'metaai';

export interface AIModelOption {
  id: string;
  name: string;
  contextLength?: number;
  description?: string;
}

export interface AIMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  model?: string;
  createdAt: number;
  attachment?: { name: string; size: number };
  error?: boolean;
}

export interface AIChat {
  id: string;
  title: string;
  pinned?: boolean;
  messages: AIMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface AIMemory {
  id: string;
  text: string;
  createdAt: number;
}

export interface AISettings {
  model: string;
  systemPrompt: string;
  temperature: number;
  maxTokens: number;
  theme: 'dark' | 'light';
  memoryEnabled: boolean;
}

export interface AIAppSkin {
  id: AIAppId;
  name: string;
  providerLabel: string;
  apiRoute?: 'openrouter' | 'gemini';
  modelSourceLabel?: string;
  icon: string;
  brandSvg: string;
  defaultTheme: 'dark' | 'light';
  defaultModel: string;
  fallbackModels: AIModelOption[];
  greeting: string;
  greetingSub: string;
  inputPlaceholder: string;
  disclaimer: string;
  canvasLabel: string;
  memoryLabel: string;
  reasoningLabel: string;
  promptStarters: Array<{ title: string; prompt: string }>;
  composerModeChips: Array<{ id: string; label: string; icon: string; action: 'canvas' | 'memory' | 'reasoning_hint' }>;
  desktopBgClass: string;
  windowWidth: string;
  windowHeight: string;
}

export interface ModelsResponse {
  configured: boolean;
  app: AIAppId;
  provider: string;
  prefix: string;
  defaultModel: string;
  models: AIModelOption[];
}

export interface StreamHandlers {
  onDelta: (text: string) => void;
  onReasoning: (text: string) => void;
  onDone: () => void;
  onError: (err: Error & { code?: string; status?: number }) => void;
}

export function uid(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function buildAuthHeaders(extra?: Record<string, string>): Promise<Record<string, string>> {
  const headers: Record<string, string> = { ...(extra || {}) };
  try {
    const token = await getFirebaseIdToken();
    if (token) headers['Authorization'] = `Bearer ${token}`;
  } catch { /* fallback to session cookie if present */ }
  return headers;
}

export async function fetchProviderModels(
  appId: AIAppId,
  apiRoute: 'openrouter' | 'gemini' = 'openrouter'
): Promise<ModelsResponse> {
  const url =
    apiRoute === 'gemini'
      ? '/api/gemini-app/models'
      : `/api/openrouter/models?app=${encodeURIComponent(appId)}`;
  const res = await fetch(url, {
    credentials: 'include'
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : `Failed to load models (${res.status})`);
  }
  return data as ModelsResponse;
}

export async function streamOpenRouterChat(
  payload: {
    app: AIAppId;
    model: string;
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    systemPrompt?: string;
    memories?: string[];
    canvasMode?: boolean;
    temperature?: number;
    maxTokens?: number;
  },
  signal: AbortSignal,
  handlers: StreamHandlers,
  apiRoute: 'openrouter' | 'gemini' = 'openrouter'
): Promise<void> {
  try {
    const headers = await buildAuthHeaders({
      'Content-Type': 'application/json',
      Accept: 'text/event-stream'
    });
    const endpoint =
      apiRoute === 'gemini'
        ? '/api/gemini-app/chat'
        : '/api/openrouter/chat';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      credentials: 'include',
      body: JSON.stringify(payload),
      signal
    });

    if (!res.ok) {
      const errJson = await res.json().catch(() => ({}));
      const err = new Error(
        typeof errJson?.error === 'string' ? errJson.error : `Request failed (${res.status})`
      ) as Error & { code?: string; status?: number };
      err.status = res.status;
      if (typeof errJson?.code === 'string') err.code = errJson.code;
      handlers.onError(err);
      return;
    }

    if (!res.body) {
      handlers.onError(new Error('Empty streaming response from server.'));
      return;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() || '';

      for (const block of blocks) {
        const trimmed = block.trim();
        if (!trimmed || trimmed.startsWith(':')) continue;
        let dataStr = '';
        for (const line of trimmed.split('\n')) {
          if (line.startsWith('data:')) {
            dataStr += line.slice(5).trim();
          }
        }
        if (!dataStr) continue;
        let parsed: any;
        try {
          parsed = JSON.parse(dataStr);
        } catch {
          continue;
        }
        if (parsed?.error) {
          handlers.onError(new Error(String(parsed.error)));
          return;
        }
        if (typeof parsed?.reasoning === 'string' && parsed.reasoning) {
          handlers.onReasoning(parsed.reasoning);
        }
        if (typeof parsed?.delta === 'string' && parsed.delta) {
          handlers.onDelta(parsed.delta);
        }
        if (parsed?.done) {
          handlers.onDone();
          return;
        }
      }
    }

    if (!signal.aborted) handlers.onDone();
  } catch (err: any) {
    if (signal.aborted || err?.name === 'AbortError') {
      handlers.onDone();
      return;
    }
    handlers.onError(err instanceof Error ? err : new Error('Streaming failed.'));
  }
}

export interface CodeBlock {
  lang: string;
  code: string;
}

export function extractLatestCodeBlock(text: string): CodeBlock | null {
  const regex = /```([a-zA-Z0-9_+#.-]*)\n([\s\S]*?)```/g;
  let last: CodeBlock | null = null;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(text || '')) !== null) {
    const lang = (m[1] || 'text').toLowerCase();
    const code = m[2].replace(/\n$/, '');
    if (code.trim().length > 0) {
      last = { lang, code };
    }
  }
  return last;
}

export function canPreviewLanguage(lang: string): boolean {
  return ['html', 'htm', 'svg', 'xml'].includes((lang || '').toLowerCase());
}

export function getExtensionForLanguage(lang: string): string {
  const map: Record<string, string> = {
    html: 'html',
    htm: 'html',
    css: 'css',
    javascript: 'js',
    js: 'js',
    jsx: 'jsx',
    typescript: 'ts',
    ts: 'ts',
    tsx: 'tsx',
    python: 'py',
    py: 'py',
    json: 'json',
    svg: 'svg',
    markdown: 'md',
    md: 'md',
    sql: 'sql',
    bash: 'sh',
    sh: 'sh',
    rust: 'rs',
    go: 'go',
    java: 'java',
    cpp: 'cpp',
    c: 'c'
  };
  return map[(lang || '').toLowerCase()] || 'txt';
}

export function buildSandboxedPreviewDoc(code: string, lang: string): string {
  const cleanLang = (lang || '').toLowerCase();
  if (cleanLang === 'svg') {
    return `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:#fff;font-family:system-ui,sans-serif}</style></head><body>${code}</body></html>`;
  }
  if (/<!doctype|<html/i.test(code)) {
    return code;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:16px;font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#111;background:#fff}</style></head><body>${code}</body></html>`;
}

/**
 * Escapes all raw HTML first, then formats Markdown safely (fenced code blocks,
 * inline code, headings, bold/italic, links strictly checked for http/https, lists, quotes).
 */
export function renderSafeMarkdown(
  rawText: string,
  appId: AIAppId,
  msgId: string,
  canvasLabel: string
): { html: string; blocks: CodeBlock[] } {
  const blocks: CodeBlock[] = [];
  const placeholders: string[] = [];

  // Pull out fenced code blocks (including unclosed trailing block during streaming)
  const textWithTokens = (rawText || '').replace(
    /```([a-zA-Z0-9_+#.-]*)\n?([\s\S]*?)(```|$)/g,
    (_full, rawLang, rawCode) => {
      const lang = (String(rawLang || 'code').trim() || 'code').toLowerCase();
      const code = String(rawCode || '').replace(/\n$/, '');
      const idx = blocks.length;
      blocks.push({ lang, code });
      const token = `\u0000CODEBLOCK_${idx}\u0000`;
      placeholders.push(
        `<div class="mai-code-card">` +
          `<div class="mai-code-head">` +
            `<span class="mai-code-lang">${escapeHTML(lang)}</span>` +
            `<div class="mai-code-actions">` +
              `<button type="button" class="mai-code-btn" data-ai-action="copy-code" data-msg-id="${escapeHTML(msgId)}" data-block-idx="${idx}">Copy</button>` +
              `<button type="button" class="mai-code-btn mai-code-btn-accent" data-ai-action="open-canvas" data-msg-id="${escapeHTML(msgId)}" data-block-idx="${idx}">${escapeHTML(canvasLabel)}</button>` +
            `</div>` +
          `</div>` +
          `<pre class="mai-code-pre"><code>${escapeHTML(code)}</code></pre>` +
        `</div>`
      );
      return token;
    }
  );

  // Format inline markdown safely on escaped text
  const formatInline = (src: string): string => {
    let s = escapeHTML(src);
    // Inline code
    s = s.replace(/`([^`\n]+)`/g, '<code class="mai-inline-code">$1</code>');
    // Markdown links with strict http/https scheme validation
    s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_m, label, url) => {
      const unescapedUrl = url.replace(/&amp;/g, '&');
      if (!isSafeHttpUrl(unescapedUrl)) return label;
      return `<a href="${escapeHTML(unescapedUrl)}" target="_blank" rel="noopener noreferrer" class="mai-link">${label}</a>`;
    });
    // Bold & italic
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
    return s;
  };

  const lines = textWithTokens.split('\n');
  const out: string[] = [];
  let inUl = false;
  let inOl = false;

  const closeLists = () => {
    if (inUl) { out.push('</ul>'); inUl = false; }
    if (inOl) { out.push('</ol>'); inOl = false; }
  };

  for (const rawLine of lines) {
    const tokenMatch = rawLine.trim().match(/^\u0000CODEBLOCK_(\d+)\u0000$/);
    if (tokenMatch) {
      closeLists();
      out.push(placeholders[Number(tokenMatch[1])] || '');
      continue;
    }

    const line = rawLine;
    if (!line.trim()) {
      closeLists();
      continue;
    }

    // Also handle code block token embedded inside a line
    if (line.includes('\u0000CODEBLOCK_')) {
      closeLists();
      const parts = line.split(/(\u0000CODEBLOCK_\d+\u0000)/g);
      for (const p of parts) {
        const tm = p.match(/^\u0000CODEBLOCK_(\d+)\u0000$/);
        if (tm) out.push(placeholders[Number(tm[1])] || '');
        else if (p.trim()) out.push(`<p>${formatInline(p)}</p>`);
      }
      continue;
    }

    const hMatch = line.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      closeLists();
      const lvl = Math.min(4, hMatch[1].length);
      out.push(`<h${lvl}>${formatInline(hMatch[2])}</h${lvl}>`);
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      closeLists();
      out.push('<hr class="mai-hr" />');
      continue;
    }

    const quoteMatch = line.match(/^>\s?(.*)$/);
    if (quoteMatch) {
      closeLists();
      out.push(`<blockquote>${formatInline(quoteMatch[1])}</blockquote>`);
      continue;
    }

    const ulMatch = line.match(/^\s*[-*]\s+(.+)$/);
    if (ulMatch) {
      if (inOl) { out.push('</ol>'); inOl = false; }
      if (!inUl) { out.push('<ul>'); inUl = true; }
      out.push(`<li>${formatInline(ulMatch[1])}</li>`);
      continue;
    }

    const olMatch = line.match(/^\s*\d+\.\s+(.+)$/);
    if (olMatch) {
      if (inUl) { out.push('</ul>'); inUl = false; }
      if (!inOl) { out.push('<ol>'); inOl = true; }
      out.push(`<li>${formatInline(olMatch[1])}</li>`);
      continue;
    }

    closeLists();
    out.push(`<p>${formatInline(line)}</p>`);
  }
  closeLists();

  // Unused param retained for clear per-app scoping if needed
  void appId;
  return { html: out.join(''), blocks };
}

export function groupChatsByDate(chats: AIChat[]): Array<{ label: string; items: AIChat[] }> {
  const pinned = chats.filter(c => c.pinned).sort((a, b) => b.updatedAt - a.updatedAt);
  const rest = chats.filter(c => !c.pinned).sort((a, b) => b.updatedAt - a.updatedAt);

  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startYesterday = startToday - 86_400_000;
  const startWeek = startToday - 7 * 86_400_000;

  const today: AIChat[] = [];
  const yesterday: AIChat[] = [];
  const week: AIChat[] = [];
  const earlier: AIChat[] = [];

  for (const c of rest) {
    if (c.updatedAt >= startToday) today.push(c);
    else if (c.updatedAt >= startYesterday) yesterday.push(c);
    else if (c.updatedAt >= startWeek) week.push(c);
    else earlier.push(c);
  }

  const groups: Array<{ label: string; items: AIChat[] }> = [];
  if (pinned.length) groups.push({ label: 'Pinned', items: pinned });
  if (today.length) groups.push({ label: 'Today', items: today });
  if (yesterday.length) groups.push({ label: 'Yesterday', items: yesterday });
  if (week.length) groups.push({ label: 'Previous 7 Days', items: week });
  if (earlier.length) groups.push({ label: 'Earlier', items: earlier });
  return groups;
}
