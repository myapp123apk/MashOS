import type { Express, NextFunction, Request, Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import { logSecurityEvent } from './securityAudit.ts';

interface AuthenticatedRequest extends Request {
  authUid?: string;
}

interface RegisterGeminiAppDeps {
  requireFirebaseAuth: (req: AuthenticatedRequest, res: Response, next: NextFunction) => unknown;
  rateLimit: (maxReqs: number, windowMs: number) => (req: Request, res: Response, next: NextFunction) => unknown;
  aiQuotaGuard?: (req: AuthenticatedRequest, res: Response, next: NextFunction) => unknown;
}

export interface GeminiAppModelOption {
  id: string;
  name: string;
  contextLength?: number;
  description?: string;
}

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const GEMINI_APP_MODELS: GeminiAppModelOption[] = [
  { id: 'gemini-3.5-flash-lite', name: 'Gemini 3.5 Flash Lite', contextLength: 1000000, description: 'Ultra-fast lightweight Gemini model' },
  { id: 'gemini-helium', name: 'Gemini Helium', contextLength: 1000000, description: 'Fast flagship Gemini Flash / Helium model' },
  { id: 'gemini-4-hydrogen', name: 'Gemini 4 Hydrogen', contextLength: 1000000, description: 'Balanced reasoning and coding Gemini model' }
];
const ALLOWED_MODEL_IDS = new Set(GEMINI_APP_MODELS.map((m) => m.id));

const MAX_MESSAGES = 60;
const MAX_MESSAGE_CHARS = 32_000;
const MAX_TOTAL_CHARS = 140_000;
const MAX_SYSTEM_CHARS = 8_000;
const MAX_MEMORIES = 40;
const MAX_MEMORY_CHARS = 400;

function getGeminiAppApiKey(): string {
  // Strictly isolated to the standalone Gemini app — does NOT reuse Atlas AI's GEMINI_API_KEY
  return (process.env.GEMINI_APP_API_KEY || '').trim();
}

let cachedGeminiAppClient: { apiKey: string; client: GoogleGenAI } | null = null;

function createDedicatedGeminiClient(apiKey: string): GoogleGenAI {
  if (cachedGeminiAppClient && cachedGeminiAppClient.apiKey === apiKey) {
    return cachedGeminiAppClient.client;
  }
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build'
      }
    }
  });
  cachedGeminiAppClient = { apiKey, client };
  return client;
}

function sanitizeChatMessages(raw: unknown): Array<{ role: 'user' | 'assistant'; content: string }> {
  if (!Array.isArray(raw)) return [];
  const out: Array<{ role: 'user' | 'assistant'; content: string }> = [];
  let totalChars = 0;

  const slice = raw.slice(-MAX_MESSAGES);
  for (const item of slice) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as any).role;
    const content = (item as any).content;
    if (role !== 'user' && role !== 'assistant') continue;
    if (typeof content !== 'string') continue;
    const trimmed = content.slice(0, MAX_MESSAGE_CHARS).trim();
    if (!trimmed) continue;
    if (totalChars + trimmed.length > MAX_TOTAL_CHARS) break;
    totalChars += trimmed.length;
    out.push({ role, content: trimmed });
  }
  return out;
}

function buildSystemInstruction(
  model: string,
  customInstructions: string,
  memories: string[],
  canvasMode: boolean
): string {
  const parts: string[] = [
    `You are Gemini (powered directly by "${model}") inside MashOS.`,
    'Respond clearly, helpfully, and accurately using clean Markdown when appropriate.',
    'Important boundary: You are a standalone chat workspace with NO access to or control over the user\'s desktop, windows, files, apps, settings, mouse, or keyboard. Never claim to perform OS actions and never emit [ACTION:...] tags. If the user asks to control the desktop, direct them to ATLAS AI or ATLAS Voice.'
  ];
  if (canvasMode) {
    parts.push(
      'Canvas Mode is enabled: when generating code or documents, output the complete runnable result inside a single fenced code block with the correct language tag (e.g., ```html, ```ts, ```python).'
    );
  }
  if (memories.length > 0) {
    parts.push(`User Memory (reference naturally when relevant):\n- ${memories.join('\n- ')}`);
  }
  if (customInstructions) {
    parts.push(`Custom Instructions:\n${customInstructions}`);
  }
  return parts.join('\n\n');
}

function buildConversationInput(messages: Array<{ role: 'user' | 'assistant'; content: string }>): string {
  if (messages.length === 1) {
    return messages[0].content;
  }
  return messages
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');
}

export function registerGeminiAppRoutes(app: Express, deps: RegisterGeminiAppDeps): void {
  const { requireFirebaseAuth, rateLimit, aiQuotaGuard } = deps;
  const quotaMiddleware = aiQuotaGuard || ((_req: AuthenticatedRequest, _res: Response, next: NextFunction) => next());

  app.get('/api/gemini-app/config', (_req, res) => {
    res.json({
      configured: Boolean(getGeminiAppApiKey()),
      provider: 'Google Gemini',
      defaultModel: DEFAULT_MODEL
    });
  });

  app.get('/api/gemini-app/models', rateLimit(60, 60_000), (_req, res) => {
    res.json({
      configured: Boolean(getGeminiAppApiKey()),
      app: 'gemini',
      provider: 'Google',
      prefix: '',
      defaultModel: DEFAULT_MODEL,
      models: GEMINI_APP_MODELS
    });
  });

  app.post('/api/gemini-app/chat', rateLimit(40, 60_000), requireFirebaseAuth, quotaMiddleware, async (req: AuthenticatedRequest, res) => {
    const apiKey = getGeminiAppApiKey();
    if (!apiKey) {
      return res.status(503).json({
        code: 'NOT_CONFIGURED',
        error: 'Dedicated Gemini app API key is not configured on the server. Add GEMINI_APP_API_KEY in Settings > Secrets.'
      });
    }

    const requestedModel = typeof req.body?.model === 'string' ? req.body.model.trim() : DEFAULT_MODEL;
    const model = requestedModel || DEFAULT_MODEL;
    if (!ALLOWED_MODEL_IDS.has(model)) {
      logSecurityEvent({
        event: 'ai_policy_blocked',
        uid: req.authUid,
        ip: req.ip,
        method: req.method,
        path: '/api/gemini-app/chat',
        detail: 'Rejected disallowed Gemini app model identifier'
      });
      return res.status(400).json({ error: 'Selected model is not available in the Gemini app.' });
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
    const systemInstruction = buildSystemInstruction(model, customInstructions, memories, canvasMode);
    const input = buildConversationInput(messages);

    let clientClosed = false;
    req.on('close', () => {
      if (!res.writableEnded) clientClosed = true;
    });

    try {
      const ai = createDedicatedGeminiClient(apiKey);
      const generationConfig =
        model === 'gemini-helium'
          ? { thinking_level: 'minimal' as const }
          : model === 'gemini-4-hydrogen'
            ? { thinking_level: 'low' as const }
            : undefined;
      const stream = await ai.interactions.create({
        model,
        input,
        system_instruction: systemInstruction,
        ...(generationConfig ? { generation_config: generationConfig } : {}),
        stream: true,
        store: false
      });

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.flushHeaders?.();

      let emittedAny = false;
      for await (const event of stream as AsyncIterable<any>) {
        if (clientClosed) break;
        if (event?.event_type === 'step.delta' && event?.delta?.type === 'text' && event.delta.text) {
          emittedAny = true;
          res.write(`data: ${JSON.stringify({ delta: String(event.delta.text) })}\n\n`);
        }
      }

      if (!clientClosed && !res.writableEnded) {
        if (!emittedAny) {
          res.write(`data: ${JSON.stringify({ error: 'Empty response from Gemini API.', done: true })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
        }
        res.end();
      }
    } catch (err: any) {
      if (clientClosed) return;
      const status = Number(err?.status || err?.code);
      const rawMsg = String(err?.message || '');
      let userMsg = 'Unable to generate response from Gemini API. Please try again.';
      let httpStatus = 502;
      if (status === 401 || status === 403 || /PERMISSION_DENIED|API_KEY_INVALID/i.test(rawMsg)) {
        httpStatus = 403;
        userMsg = 'Gemini API key error. Please check GEMINI_APP_API_KEY in Settings > Secrets.';
      } else if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(rawMsg)) {
        httpStatus = 429;
        userMsg = 'Gemini API quota exceeded (429). Wait a moment and retry, or check billing for GEMINI_APP_API_KEY in Settings > Secrets.';
      } else if (status === 404 || /NOT_FOUND/i.test(rawMsg)) {
        httpStatus = 404;
        userMsg = `Model "${model}" was not found for this Gemini API key.`;
      }
      logSecurityEvent({
        event: 'server_error',
        uid: req.authUid,
        ip: req.ip,
        method: req.method,
        path: '/api/gemini-app/chat',
        detail: `Gemini app upstream error (${httpStatus})`
      });
      if (!res.headersSent) {
        return res.status(httpStatus).json({ error: userMsg });
      }
      res.write(`data: ${JSON.stringify({ error: userMsg, done: true })}\n\n`);
      res.end();
    }
  });
}
