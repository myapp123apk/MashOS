import type { Express, NextFunction, Request, Response } from 'express';
import { logSecurityEvent } from './securityAudit.ts';

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

interface RegisterOpenRouterDeps {
  requireFirebaseAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => unknown;
  rateLimit: (maxReqs: number, windowMs: number) => (req: Request, res: Response, next: NextFunction) => unknown;
  aiQuotaGuard?: (req: AuthenticatedRequest, res: Response, next: NextFunction) => unknown;
}

export type AIAppId = 'chatgpt' | 'gemini' | 'claude' | 'grok' | 'deepseek' | 'metaai';

interface ProviderSpec {
  id: AIAppId;
  appName: string;
  displayName: string;
  prefix: string;
  defaultModel: string;
  fallbackModels: Array<{ id: string; name: string; contextLength?: number; description?: string }>;
}

const PROVIDER_SPECS: Record<AIAppId, ProviderSpec> = {
  chatgpt: {
    id: 'chatgpt',
    appName: 'ChatGPT',
    displayName: 'OpenAI',
    prefix: 'openai/',
    defaultModel: 'openai/gpt-4.1',
    fallbackModels: [
      { id: 'openai/gpt-4.1', name: 'GPT-4.1', contextLength: 1047576, description: 'Flagship GPT model for coding and reasoning' },
      { id: 'openai/gpt-4.1-mini', name: 'GPT-4.1 mini', contextLength: 1047576, description: 'Fast, balanced everyday GPT model' },
      { id: 'openai/gpt-4.1-nano', name: 'GPT-4.1 nano', contextLength: 1047576, description: 'Ultra-fast lightweight GPT model' },
      { id: 'openai/gpt-4o', name: 'GPT-4o', contextLength: 128000, description: 'Versatile multimodal GPT model' },
      { id: 'openai/o4-mini', name: 'o4-mini', contextLength: 200000, description: 'Fast reasoning model for math and code' }
    ]
  },
  gemini: {
    id: 'gemini',
    appName: 'Gemini',
    displayName: 'Google',
    prefix: 'google/',
    defaultModel: 'google/gemini-2.5-flash',
    fallbackModels: [
      { id: 'google/gemini-2.5-flash', name: 'Gemini 2.5 Flash', contextLength: 1048576, description: 'Fast next-gen Gemini model with large context' },
      { id: 'google/gemini-2.5-pro', name: 'Gemini 2.5 Pro', contextLength: 1048576, description: 'Deep reasoning and complex coding' },
      { id: 'google/gemini-2.0-flash-001', name: 'Gemini 2.0 Flash', contextLength: 1048576, description: 'Low-latency general-purpose Gemini model' }
    ]
  },
  claude: {
    id: 'claude',
    appName: 'Claude',
    displayName: 'Anthropic',
    prefix: 'anthropic/',
    defaultModel: 'anthropic/claude-sonnet-4.5',
    fallbackModels: [
      { id: 'anthropic/claude-sonnet-4.5', name: 'Claude Sonnet 4.5', contextLength: 200000, description: 'Balanced intelligence for writing and code' },
      { id: 'anthropic/claude-haiku-4.5', name: 'Claude Haiku 4.5', contextLength: 200000, description: 'Fast, responsive Claude model' },
      { id: 'anthropic/claude-opus-4', name: 'Claude Opus 4', contextLength: 200000, description: 'High-capability model for complex work' },
      { id: 'anthropic/claude-3.5-sonnet', name: 'Claude 3.5 Sonnet', contextLength: 200000, description: 'Reliable coding and analysis model' }
    ]
  },
  grok: {
    id: 'grok',
    appName: 'Grok',
    displayName: 'xAI',
    prefix: 'x-ai/',
    defaultModel: 'x-ai/grok-3',
    fallbackModels: [
      { id: 'x-ai/grok-3', name: 'Grok 3', contextLength: 131072, description: 'Flagship xAI Grok model' },
      { id: 'x-ai/grok-3-mini', name: 'Grok 3 Mini', contextLength: 131072, description: 'Lightweight reasoning Grok model' },
      { id: 'x-ai/grok-code-fast-1', name: 'Grok Code Fast 1', contextLength: 131072, description: 'Fast coding-focused Grok model' },
      { id: 'x-ai/grok-2-1212', name: 'Grok 2', contextLength: 131072, description: 'Classic Grok 2 chat model' }
    ]
  },
  deepseek: {
    id: 'deepseek',
    appName: 'DeepSeek',
    displayName: 'DeepSeek',
    prefix: 'deepseek/',
    defaultModel: 'deepseek/deepseek-chat',
    fallbackModels: [
      { id: 'deepseek/deepseek-chat', name: 'DeepSeek V3', contextLength: 128000, description: 'Fast flagship DeepSeek chat model' },
      { id: 'deepseek/deepseek-r1', name: 'DeepSeek R1', contextLength: 128000, description: 'DeepThink step-by-step reasoning model' },
      { id: 'deepseek/deepseek-chat-v3-0324', name: 'DeepSeek V3 (0324)', contextLength: 128000, description: 'Strong coding and instruction following' }
    ]
  },
  metaai: {
    id: 'metaai',
    appName: 'Meta AI',
    displayName: 'Meta',
    prefix: 'meta/',
    defaultModel: 'meta/muse-spark-1.3',
    fallbackModels: [
      { id: 'meta/muse-spark-1.3', name: 'Muse Spark 1.3', contextLength: 131072, description: 'Multimodal Muse model for reasoning and coding' },
      { id: 'meta/muse-wonder', name: 'Muse Wonder', contextLength: 131072, description: 'Frontier Muse reasoning model for complex tasks' },
      { id: 'meta/muse-ember-1.1', name: 'Muse Ember 1.1', contextLength: 131072, description: 'Fast lightweight Muse model for quick replies' },
      { id: 'meta/muse-glimmer-30b', name: 'Muse Glimmer 30B', contextLength: 131072, description: 'Open-weight multimodal Muse model' },
      { id: 'meta/muse-spark-open', name: 'Muse Spark Open', contextLength: 131072, description: 'Open Muse Spark variant for chat and code' }
    ]
  }
};

const OPENROUTER_API_BASE = 'https://openrouter.ai/api/v1';
const MODELS_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_MESSAGES = 60;
const MAX_MESSAGE_CHARS = 32_000;
const MAX_TOTAL_CHARS = 140_000;
const MAX_SYSTEM_CHARS = 8_000;
const MAX_MEMORIES = 40;
const MAX_MEMORY_CHARS = 400;

interface CachedModel {
  id: string;
  name: string;
  contextLength?: number;
  description?: string;
}

let modelsCache: { items: CachedModel[]; expiresAt: number } | null = null;

function getOpenRouterApiKey(): string {
  return (process.env.OPENROUTER_API_KEY || '').trim();
}

function isValidAppId(val: unknown): val is AIAppId {
  return typeof val === 'string' && Object.prototype.hasOwnProperty.call(PROVIDER_SPECS, val);
}

function cleanDisplayName(rawName: string, fallbackId: string): string {
  const cleaned = (rawName || fallbackId).replace(/^[A-Za-z0-9.\- ]+:\s*/, '').trim();
  return (cleaned || fallbackId).slice(0, 80);
}

async function fetchAllOpenRouterModels(): Promise<CachedModel[]> {
  if (modelsCache && modelsCache.expiresAt > Date.now()) {
    return modelsCache.items;
  }

  const headers: Record<string, string> = { Accept: 'application/json' };
  const apiKey = getOpenRouterApiKey();
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const resp = await fetch(`${OPENROUTER_API_BASE}/models`, {
    headers,
    signal: AbortSignal.timeout(8000)
  });
  if (!resp.ok) {
    throw new Error(`OpenRouter models request failed (${resp.status})`);
  }

  const json = (await resp.json()) as { data?: Array<Record<string, any>> };
  const list = Array.isArray(json?.data) ? json.data : [];
  const items: CachedModel[] = list
    .filter(m => typeof m?.id === 'string' && m.id.includes('/'))
    .map(m => ({
      id: String(m.id),
      name: cleanDisplayName(String(m.name || m.id), String(m.id)),
      contextLength: typeof m.context_length === 'number' ? m.context_length : undefined,
      description: typeof m.description === 'string' ? m.description.slice(0, 180) : undefined
    }));

  if (items.length > 0) {
    modelsCache = { items, expiresAt: Date.now() + MODELS_CACHE_TTL_MS };
  }
  return items;
}

function rankModels(models: CachedModel[], spec: ProviderSpec): CachedModel[] {
  const preferredOrder = new Map<string, number>();
  spec.fallbackModels.forEach((m, idx) => preferredOrder.set(m.id, idx));

  return [...models].sort((a, b) => {
    const aPref = preferredOrder.has(a.id) ? preferredOrder.get(a.id)! : 999;
    const bPref = preferredOrder.has(b.id) ? preferredOrder.get(b.id)! : 999;
    if (aPref !== bPref) return aPref - bPref;
    const aFree = a.id.endsWith(':free') ? 1 : 0;
    const bFree = b.id.endsWith(':free') ? 1 : 0;
    if (aFree !== bFree) return bFree - aFree;
    return a.name.localeCompare(b.name);
  });
}

function sanitizeChatMessages(raw: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let totalChars = 0;

  // Keep the most recent bounded slice
  const slice = raw.slice(-MAX_MESSAGES);
  for (const item of slice) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as any).role;
    if (role !== 'user' && role !== 'assistant') continue;
    const rawContent = typeof (item as any).content === 'string' ? (item as any).content : '';
    const content = rawContent.slice(0, MAX_MESSAGE_CHARS).trim();
    if (!content) continue;
    if (totalChars + content.length > MAX_TOTAL_CHARS) break;
    totalChars += content.length;
    out.push({ role, content });
  }
  return out;
}

function buildSystemPrompt(
  spec: ProviderSpec,
  selectedModel: string,
  customInstructions: string,
  memories: string[],
  canvasMode: boolean
): string {
  const parts: string[] = [
    `You are ${spec.appName}, an independent AI workspace inside MashOS powered by ${spec.displayName}'s model family via OpenRouter (active model: ${selectedModel}). Always know and remember your identity: when asked who you are, which AI you are, or what model you are running, clearly state that you are ${spec.appName} powered by ${selectedModel} (${spec.displayName}) via OpenRouter inside MashOS, and do not claim to be an official standalone ${spec.displayName} app. Be accurate, clear, and concise.`
  ];

  if (canvasMode) {
    parts.push(
      'Canvas mode is ON. When generating code, documents, or interactive web UIs (HTML/CSS/JS), place the complete, self-contained runnable output inside a single clearly labeled fenced code block (e.g. ```html, ```typescript, ```python) so the user can open and edit it in Canvas.'
    );
  }

  if (customInstructions) {
    parts.push(`User custom instructions:\n${customInstructions}`);
  }

  if (memories.length > 0) {
    parts.push(
      `Saved user memory (use naturally when relevant; never invent memories):\n${memories.map(m => `- ${m}`).join('\n')}`
    );
  }

  return parts.join('\n\n');
}

export function registerOpenRouterRoutes(app: Express, deps: RegisterOpenRouterDeps): void {
  const { requireFirebaseAuth, rateLimit, aiQuotaGuard } = deps;
  const quotaMiddleware = aiQuotaGuard || ((_req: AuthenticatedRequest, _res: Response, next: NextFunction) => next());

  app.get('/api/openrouter/config', (_req, res) => {
    res.json({
      configured: Boolean(getOpenRouterApiKey()),
      apps: Object.values(PROVIDER_SPECS).map(s => ({
        id: s.id,
        provider: s.displayName,
        prefix: s.prefix,
        defaultModel: s.defaultModel
      }))
    });
  });

  app.get('/api/openrouter/models', rateLimit(60, 60_000), async (req, res) => {
    const appId = req.query.app;
    if (!isValidAppId(appId)) {
      return res.status(400).json({ error: 'Invalid app identifier.' });
    }
    const spec = PROVIDER_SPECS[appId];
    const configured = Boolean(getOpenRouterApiKey());

    try {
      const allModels = await fetchAllOpenRouterModels();
      const filtered = allModels.filter(m => {
        if (!m.id.startsWith(spec.prefix)) return false;
        // Skip image/embedding/audio-only endpoints when obvious
        if (/embed|whisper|tts|moderation|dall-e|imagen|audio-preview/i.test(m.id)) return false;
        return true;
      });
      const ranked = rankModels(filtered, spec);
      const finalModels = ranked.length > 0 ? ranked.slice(0, 45) : spec.fallbackModels;
      const defaultModel = finalModels.some(m => m.id === spec.defaultModel)
        ? spec.defaultModel
        : finalModels[0].id;

      return res.json({
        configured,
        app: spec.id,
        provider: spec.displayName,
        prefix: spec.prefix,
        defaultModel,
        models: finalModels
      });
    } catch {
      return res.json({
        configured,
        app: spec.id,
        provider: spec.displayName,
        prefix: spec.prefix,
        defaultModel: spec.defaultModel,
        models: spec.fallbackModels,
        fallback: true
      });
    }
  });

  app.post('/api/openrouter/chat', rateLimit(40, 60_000), requireFirebaseAuth, quotaMiddleware, async (req: AuthenticatedRequest, res) => {
    const apiKey = getOpenRouterApiKey();
    if (!apiKey) {
      return res.status(503).json({
        code: 'NOT_CONFIGURED',
        error: 'OpenRouter API key is not configured on the server. Set OPENROUTER_API_KEY in your environment variables.'
      });
    }

    const appId = req.body?.app;
    if (!isValidAppId(appId)) {
      logSecurityEvent({
        event: 'ai_policy_blocked',
        uid: req.authUid,
        ip: req.ip,
        method: req.method,
        path: '/api/openrouter/chat',
        detail: 'Invalid AI application identifier'
      });
      return res.status(400).json({ error: 'Invalid AI application identifier.' });
    }
    const spec = PROVIDER_SPECS[appId];

    // Enforce strict provider prefix per independent application
    const requestedModel = typeof req.body?.model === 'string' ? req.body.model.trim() : spec.defaultModel;
    const model = requestedModel || spec.defaultModel;
    if (!model.startsWith(spec.prefix) || !/^[a-z0-9._:/-]+$/i.test(model)) {
      logSecurityEvent({
        event: 'ai_policy_blocked',
        uid: req.authUid,
        ip: req.ip,
        method: req.method,
        path: '/api/openrouter/chat',
        detail: 'Rejected model outside provider prefix',
        meta: { app: spec.id }
      });
      return res.status(400).json({
        error: `Selected model must belong to the ${spec.displayName} (${spec.prefix}*) provider.`
      });
    }

    const messages = sanitizeChatMessages(req.body?.messages);
    if (messages.length === 0) {
      return res.status(400).json({ error: 'At least one message is required.' });
    }

    const customInstructions = typeof req.body?.systemPrompt === 'string'
      ? req.body.systemPrompt.slice(0, MAX_SYSTEM_CHARS).trim()
      : '';

    const memories = Array.isArray(req.body?.memories)
      ? req.body.memories
          .filter((m: unknown): m is string => typeof m === 'string')
          .map((m: string) => m.slice(0, MAX_MEMORY_CHARS).trim())
          .filter(Boolean)
          .slice(0, MAX_MEMORIES)
      : [];

    const canvasMode = Boolean(req.body?.canvasMode);

    const rawTemp = Number(req.body?.temperature);
    const temperature = Number.isFinite(rawTemp) ? Math.max(0, Math.min(2, rawTemp)) : 0.7;

    const rawMaxTokens = Number(req.body?.maxTokens);
    const maxTokens = Number.isFinite(rawMaxTokens) && rawMaxTokens > 0
      ? Math.max(128, Math.min(16384, Math.round(rawMaxTokens)))
      : 4096;

    const systemContent = buildSystemPrompt(spec, model, customInstructions, memories, canvasMode);
    const payloadMessages = [{ role: 'system', content: systemContent }, ...messages];

    const abortController = new AbortController();
    req.on('close', () => {
      if (!res.writableEnded) {
        abortController.abort();
      }
    });

    const referer = typeof req.headers.origin === 'string' && /^https?:\/\//i.test(req.headers.origin)
      ? req.headers.origin
      : 'http://localhost:3000';

    try {
      const upstream = await fetch(`${OPENROUTER_API_BASE}/chat/completions`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': referer,
          'X-Title': `MashOS ${spec.displayName} Studio`
        },
        body: JSON.stringify({
          model,
          messages: payloadMessages,
          stream: true,
          temperature,
          max_tokens: maxTokens
        }),
        signal: abortController.signal
      });

      if (!upstream.ok || !upstream.body) {
        const errBody = await upstream.json().catch(() => ({}));
        const msg =
          typeof (errBody as any)?.error?.message === 'string'
            ? (errBody as any).error.message.slice(0, 260)
            : `OpenRouter returned HTTP ${upstream.status}.`;
        return res.status(upstream.status >= 400 && upstream.status < 600 ? upstream.status : 502).json({
          error: msg
        });
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      const sendChunk = (data: Record<string, unknown>) => {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify(data)}\n\n`);
        }
      };

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n');
        buffer = lines.pop() || '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line || line.startsWith(':')) continue;
          if (!line.startsWith('data:')) continue;
          const jsonStr = line.slice(5).trim();
          if (jsonStr === '[DONE]') {
            sendChunk({ done: true });
            res.end();
            return;
          }

          let parsed: any;
          try {
            parsed = JSON.parse(jsonStr);
          } catch {
            continue;
          }

          if (parsed?.error?.message) {
            sendChunk({ error: String(parsed.error.message).slice(0, 260) });
            res.end();
            return;
          }

          const choice = parsed?.choices?.[0];
          const delta = choice?.delta;
          const textDelta = typeof delta?.content === 'string' ? delta.content : '';
          const reasoningDelta =
            typeof delta?.reasoning === 'string'
              ? delta.reasoning
              : typeof delta?.reasoning_content === 'string'
                ? delta.reasoning_content
                : '';

          if (textDelta || reasoningDelta) {
            sendChunk({
              ...(textDelta ? { delta: textDelta } : {}),
              ...(reasoningDelta ? { reasoning: reasoningDelta } : {})
            });
          }
        }
      }

      sendChunk({ done: true });
      if (!res.writableEnded) res.end();
    } catch (err: any) {
      if (abortController.signal.aborted || err?.name === 'AbortError') {
        if (!res.writableEnded) res.end();
        return;
      }
      if (res.headersSent) {
        if (!res.writableEnded) {
          res.write(`data: ${JSON.stringify({ error: 'Stream interrupted. Please try again.' })}\n\n`);
          res.end();
        }
        return;
      }
      logSecurityEvent({
        event: 'server_error',
        uid: req.authUid,
        path: '/api/openrouter/chat',
        detail: typeof err?.message === 'string' ? err.message : 'OpenRouter request failed'
      });
      return res.status(502).json({
        error: 'Failed to reach OpenRouter. Please try again shortly.'
      });
    }
  });
}
