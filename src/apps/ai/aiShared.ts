import { getFirebaseIdToken } from '../../core/firebase.ts';
import { getLanguageDef, getPrimaryExtension, normalizeLanguageId } from '../../core/languageRegistry.ts';
import { executeLocalSql, parseCsvRows } from '../../core/languageTools.ts';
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

export const INTERACTIVE_PREVIEW_SANDBOX =
  'allow-scripts allow-forms allow-modals allow-pointer-lock allow-downloads allow-popups';

export function isMashScriptLanguage(lang: string): boolean {
  const clean = (lang || '').toLowerCase();
  return clean === 'mashscript' || clean === 'msh';
}

export function isPythonLanguage(lang: string): boolean {
  const clean = (lang || '').toLowerCase();
  return clean === 'python' || clean === 'py' || clean === 'python3' || clean === 'py3';
}

export function canPreviewLanguage(lang: string): boolean {
  const id = normalizeLanguageId(lang);
  const mode = getLanguageDef(id).executionMode;
  return mode !== 'syntax-only';
}

export function getExtensionForLanguage(lang: string): string {
  return getPrimaryExtension(lang);
}

const PREVIEW_ERROR_SHIM = `<script>
(function(){
  function showErr(msg){
    var el = document.getElementById('__mash_preview_err__');
    if(!el){
      el = document.createElement('div');
      el.id = '__mash_preview_err__';
      el.style.cssText = 'position:fixed;left:10px;right:10px;bottom:10px;z-index:999999;background:#450a0a;color:#fecaca;border:1px solid #ef4444;border-radius:10px;padding:8px 12px;font:12px/1.4 ui-monospace,monospace;white-space:pre-wrap;box-shadow:0 8px 24px rgba(0,0,0,.45)';
      var btn = document.createElement('button');
      btn.textContent = '×';
      btn.style.cssText = 'float:right;background:none;border:0;color:#fecaca;font-size:15px;cursor:pointer;line-height:1;margin-left:8px';
      btn.onclick = function(){ el.remove(); };
      el.appendChild(btn);
      var span = document.createElement('span');
      span.id = '__mash_preview_err_txt__';
      el.appendChild(span);
      (document.body || document.documentElement).appendChild(el);
    }
    var txt = document.getElementById('__mash_preview_err_txt__');
    if(txt) txt.textContent = msg;
  }
  window.addEventListener('error', function(e){
    showErr((e && e.message) ? e.message : 'Runtime error');
  });
  window.addEventListener('unhandledrejection', function(e){
    var r = e && e.reason;
    showErr('Promise rejected: ' + ((r && r.message) ? r.message : String(r)));
  });
})();
<\/script>`;

export function buildSandboxedPreviewDoc(code: string, lang: string): string {
  const cleanLang = (lang || '').toLowerCase();
  const safeScriptClose = (src: string) => src.replace(/<\/script/gi, '<\\/script');

  if (cleanLang === 'svg' || cleanLang === 'xml') {
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:#0f172a;font-family:system-ui,sans-serif;overflow:hidden}.stage{width:100%;height:100%;display:flex;align-items:center;justify-content:center;cursor:grab;user-select:none}.stage:active{cursor:grabbing}.stage>svg{max-width:92%;max-height:92%;transition:transform .08s ease;filter:drop-shadow(0 8px 24px rgba(0,0,0,.35))}.hud{position:fixed;right:10px;bottom:10px;display:flex;gap:4px;background:rgba(15,23,42,.85);border:1px solid rgba(148,163,184,.25);border-radius:8px;padding:4px}.hud button{background:#1e293b;color:#e2e8f0;border:0;border-radius:6px;padding:4px 8px;font:600 11px system-ui,sans-serif;cursor:pointer}.hud button:hover{background:#334155}</style>${PREVIEW_ERROR_SHIM}</head><body><div class="stage" id="stage">${code}</div><div class="hud"><button id="zi" type="button">+</button><button id="zo" type="button">−</button><button id="rst" type="button">Reset</button></div><script>(function(){var s=document.querySelector('#stage>svg');if(!s)return;var z=1,x=0,y=0,d=false,lx=0,ly=0;function a(){s.style.transform='translate('+x+'px,'+y+'px) scale('+z+')';}document.getElementById('zi').onclick=function(){z=Math.min(5,z+.25);a();};document.getElementById('zo').onclick=function(){z=Math.max(.25,z-.25);a();};document.getElementById('rst').onclick=function(){z=1;x=0;y=0;a();};var st=document.getElementById('stage');st.onwheel=function(e){e.preventDefault();z=Math.max(.25,Math.min(5,z+(e.deltaY<0?.15:-.15)));a();};st.onpointerdown=function(e){if(e.target.closest('button,a,input'))return;d=true;lx=e.clientX-x;ly=e.clientY-y;};window.onpointermove=function(e){if(!d)return;x=e.clientX-lx;y=e.clientY-ly;a();};window.onpointerup=function(){d=false;};})();<\/script></body></html>`;
  }

  if (cleanLang === 'css') {
    const safeCss = code.replace(/<\/style/gi, '<\\/style');
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:24px;font-family:system-ui,-apple-system,sans-serif;background:#f8fafc;color:#0f172a;line-height:1.5}.preview-grid{display:grid;gap:14px;max-width:680px;margin:0 auto}.preview-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center}button,.btn{cursor:pointer}input,textarea,select{font:inherit}</style><style>${safeCss}</style>${PREVIEW_ERROR_SHIM}</head><body><div class="preview-grid"><header><h1>Interactive CSS Preview</h1><p>Interact with elements below to test hover, focus, active, and form states.</p></header><div class="card"><h2>Sample Card</h2><p>This container lets you preview borders, shadows, spacing, and typography live.</p><div class="preview-row"><button type="button" class="btn primary">Primary Action</button><button type="button" class="btn secondary">Secondary</button><a href="#demo" onclick="event.preventDefault()">Sample Link</a></div></div><form class="preview-row" onsubmit="event.preventDefault();this.querySelector('output').textContent='Submitted: '+(this.querySelector('input').value||'empty');"><input type="text" placeholder="Type to test focus state..." /><button type="submit">Submit</button><output style="font-size:12px;color:#475569"></output></form></div></body></html>`;
  }

  if (cleanLang === 'jsx' || cleanLang === 'tsx') {
    const cleaned = safeScriptClose(
      code
        .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
        .replace(/export\s+default\s+function\s+([A-Za-z0-9_]+)/g, 'function $1; window.__MashDefault = $1; function __noop_$1')
        .replace(/export\s+default\s+([A-Za-z0-9_]+)\s*;?/g, 'window.__MashDefault = $1;')
    );
    const fixedCleaned = safeScriptClose(
      code
        .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
        .replace(/export\s+default\s+function\s+([A-Za-z0-9_]+)/g, 'function $1')
        .replace(/export\s+default\s+/g, 'const __MashExport = ')
        .replace(/export\s+(const|let|var|function|class)\s+/g, '$1 ')
    );
    void cleaned;
    const matchFn = code.match(/export\s+default\s+function\s+([A-Za-z0-9_]+)/) || code.match(/(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\s*(?:=|\()/);
    const guessedName = matchFn ? matchFn[1] : '';
    const preset = cleanLang === 'tsx' ? 'react,typescript' : 'react';
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="https://cdn.jsdelivr.net/npm/react@18/umd/react.production.min.js"><\/script><script src="https://cdn.jsdelivr.net/npm/react-dom@18/umd/react-dom.production.min.js"><\/script><script src="https://cdn.jsdelivr.net/npm/@babel/standalone/babel.min.js"><\/script><style>html,body{margin:0;padding:16px;font-family:system-ui,-apple-system,sans-serif;background:#fff;color:#0f172a;line-height:1.5}</style>${PREVIEW_ERROR_SHIM}</head><body><div id="root"></div><script type="text/babel" data-presets="${preset}">const { useState, useEffect, useRef, useMemo, useCallback, useReducer, createContext, useContext } = React;\n${fixedCleaned}\n(function(){var C=typeof __MashExport!=='undefined'?__MashExport:${guessedName ? `(typeof ${guessedName}!=='undefined'?${guessedName}:null)` : 'null'};var r=document.getElementById('root');if(C&&r){ReactDOM.createRoot(r).render(typeof C==='function'?React.createElement(C):C);}else if(r&&!r.innerHTML){r.innerHTML='<p style="color:#64748b;font-size:13px">Export a React component to preview it interactively.</p>';}})();<\/script></body></html>`;
  }

  if (['typescript', 'ts', 'mts', 'cts'].includes(cleanLang)) {
    const safeTs = safeScriptClose(
      code
        .replace(/^\s*import\s+[^;]+;\s*$/gm, '')
        .replace(/export\s+(default\s+)?(const|let|var|function|class|interface|type|enum)\s+/g, '$2 ')
        .replace(/export\s+default\s+/g, 'const __MashTsDefault = ')
    );
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><script src="https://cdn.jsdelivr.net/npm/@babel/standalone/babel.min.js"><\/script><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:#0b1120;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif}.bar{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#111827;border-bottom:1px solid #1e293b;font-size:12px}.badge{background:#1d4ed8;color:#dbeafe;padding:2px 7px;border-radius:999px;font-size:10px;font-weight:700;margin-left:6px}.bar button{background:#2563eb;color:#fff;border:0;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer}.bar button.sec{background:#1f2937;color:#cbd5e1;margin-left:6px}#app{padding:14px;background:#fff;color:#0f172a;min-height:90px;border-bottom:1px solid #1e293b}#console{flex:1;padding:10px 12px;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow:auto;white-space:pre-wrap}.log{color:#e2e8f0}.warn{color:#fde047}.err{color:#fca5a5}.info{color:#7dd3fc}</style>${PREVIEW_ERROR_SHIM}</head><body><div class="bar"><span>TypeScript Playground<span class="badge">Babel TS</span></span><div><button id="run-btn" type="button">Run</button><button id="clr-btn" class="sec" type="button">Clear</button></div></div><div id="app"></div><div id="console"></div><script>(function(){var out=document.getElementById('console');var app=document.getElementById('app');function fmt(a){if(typeof a==='object'&&a!==null){try{return JSON.stringify(a,null,2);}catch(e){return String(a);}}return String(a);}function write(cls,args){var d=document.createElement('div');d.className=cls;d.textContent=Array.prototype.slice.call(args).map(fmt).join(' ');out.appendChild(d);out.scrollTop=out.scrollHeight;}console.log=function(){write('log',arguments);};console.info=function(){write('info',arguments);};console.warn=function(){write('warn',arguments);};console.error=function(){write('err',arguments);};window.__mashTsSource=${JSON.stringify(safeTs)};function run(){out.innerHTML='';app.innerHTML='';try{if(!window.Babel){write('warn',['Babel transpiler failed to load from CDN. Check network connectivity.']);return;}var compiled=window.Babel.transform(window.__mashTsSource,{presets:['typescript'],filename:'playground.ts'}).code;new Function(compiled)();}catch(e){write('err',[e&&e.stack?e.stack:String(e)]);}}document.getElementById('run-btn').onclick=run;document.getElementById('clr-btn').onclick=function(){out.innerHTML='';};run();})();<\/script></body></html>`;
  }

  if (['javascript', 'js', 'mjs', 'cjs'].includes(cleanLang)) {
    const safeJs = safeScriptClose(code);
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;flex-direction:column;background:#0b1120;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif}.bar{display:flex;align-items:center;justify-content:space-between;padding:8px 12px;background:#111827;border-bottom:1px solid #1e293b;font-size:12px}.bar button{background:#2563eb;color:#fff;border:0;border-radius:6px;padding:4px 10px;font-size:11px;font-weight:600;cursor:pointer}.bar button.sec{background:#1f2937;color:#cbd5e1;margin-left:6px}#app{padding:14px;background:#fff;color:#0f172a;min-height:120px;border-bottom:1px solid #1e293b}#console{flex:1;padding:10px 12px;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;overflow:auto;white-space:pre-wrap}.log{color:#e2e8f0}.warn{color:#fde047}.err{color:#fca5a5}.info{color:#7dd3fc}</style>${PREVIEW_ERROR_SHIM}</head><body><div class="bar"><span>Interactive ${cleanLang.toUpperCase()} Playground</span><div><button id="run-btn" type="button">Run</button><button id="clr-btn" class="sec" type="button">Clear</button></div></div><div id="app"></div><div id="console"></div><script>(function(){var out=document.getElementById('console');var app=document.getElementById('app');function fmt(a){if(typeof a==='object'&&a!==null){try{return JSON.stringify(a,null,2);}catch(e){return String(a);}}return String(a);}function write(cls,args){var d=document.createElement('div');d.className=cls;d.textContent=Array.prototype.slice.call(args).map(fmt).join(' ');out.appendChild(d);out.scrollTop=out.scrollHeight;}console.log=function(){write('log',arguments);};console.info=function(){write('info',arguments);};console.warn=function(){write('warn',arguments);};console.error=function(){write('err',arguments);};function run(){out.innerHTML='';app.innerHTML='';try{(function(){${safeJs}\n})();}catch(e){write('err',[e&&e.stack?e.stack:String(e)]);}}document.getElementById('run-btn').onclick=run;document.getElementById('clr-btn').onclick=function(){out.innerHTML='';};run();})();<\/script></body></html>`;
  }

  if (cleanLang === 'json' || cleanLang === 'jsonc') {
    const encoded = safeScriptClose(JSON.stringify(code));
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:#0b1120;color:#e2e8f0;font:12px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}.bar{display:flex;align-items:center;gap:8px;padding:8px 12px;background:#111827;border-bottom:1px solid #1e293b;position:sticky;top:0}.badge{padding:2px 8px;border-radius:999px;font-size:10px;font-weight:700}.ok{background:#065f46;color:#a7f3d0}.err{background:#7f1d1d;color:#fecaca}input{flex:1;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:6px;padding:4px 8px;font:11px system-ui,sans-serif;outline:none}pre{margin:0;padding:12px;overflow:auto;white-space:pre-wrap;word-break:break-word}.node{margin-left:14px;border-left:1px solid #1e293b;padding-left:8px}.k{color:#7dd3fc}.s{color:#86efac}.n{color:#fcd34d}.b{color:#f472b6}.null{color:#94a3b8}summary{cursor:pointer;list-style:none}summary::-webkit-details-marker{display:none}summary::before{content:'▾ ';color:#64748b}details:not([open])>summary::before{content:'▸ '}.tree{padding:12px}</style></head><body><div class="bar"><span id="badge" class="badge">JSON</span><input id="q" placeholder="Filter keys or values..." /></div><div id="root" class="tree"></div><script>(function(){var raw=${encoded};var badge=document.getElementById('badge');var root=document.getElementById('root');var data;try{data=JSON.parse(raw);badge.textContent='VALID JSON';badge.className='badge ok';}catch(e){badge.textContent='INVALID JSON';badge.className='badge err';var pre=document.createElement('pre');pre.style.color='#fca5a5';pre.textContent=e.message;root.appendChild(pre);return;}function render(val,key,filter){var isObj=val&&typeof val==='object';var txt=key!==null?String(key):'';if(!isObj){var row=document.createElement('div');var s=JSON.stringify(val);if(filter&&(txt+' '+s).toLowerCase().indexOf(filter)===-1)return null;if(key!==null){var ks=document.createElement('span');ks.className='k';ks.textContent=JSON.stringify(key)+': ';row.appendChild(ks);}var vs=document.createElement('span');vs.className=val===null?'null':typeof val==='string'?'s':typeof val==='number'?'n':'b';vs.textContent=s;row.appendChild(vs);return row;}var entries=Array.isArray(val)?val.map(function(v,i){return[String(i),v];}):Object.keys(val).map(function(k){return[k,val[k]];});var det=document.createElement('details');det.open=true;var sum=document.createElement('summary');if(key!==null){var k2=document.createElement('span');k2.className='k';k2.textContent=JSON.stringify(key)+': ';sum.appendChild(k2);}sum.appendChild(document.createTextNode(Array.isArray(val)?'Array('+entries.length+')':'Object('+entries.length+')'));det.appendChild(sum);var wrap=document.createElement('div');wrap.className='node';var kept=0;entries.forEach(function(e){var child=render(e[1],e[0],filter);if(child){wrap.appendChild(child);kept++;}});if(filter&&kept===0&&txt.toLowerCase().indexOf(filter)===-1)return null;det.appendChild(wrap);return det;}function draw(){root.innerHTML='';var f=document.getElementById('q').value.trim().toLowerCase();var n=render(data,null,f);if(n)root.appendChild(n);else root.textContent='No matching keys or values.';}document.getElementById('q').oninput=draw;draw();})();<\/script></body></html>`;
  }

  if (cleanLang === 'csv' || cleanLang === 'tsv') {
    const delim = cleanLang === 'tsv' ? '\t' : ',';
    const parsed = parseCsvRows(code, delim);
    const payload = safeScriptClose(JSON.stringify(parsed));
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;background:#0b1120;color:#e2e8f0;font:12px system-ui,-apple-system,sans-serif}.bar{display:flex;align-items:center;gap:8px;padding:8px 12px;background:#111827;border-bottom:1px solid #1e293b;position:sticky;top:0}input{flex:1;background:#0f172a;color:#e2e8f0;border:1px solid #334155;border-radius:6px;padding:4px 8px;font-size:12px;outline:none}.meta{font-size:11px;color:#94a3b8;white-space:nowrap}.wrap{overflow:auto}table{width:100%;border-collapse:collapse}th,td{padding:7px 10px;border-bottom:1px solid #1e293b;text-align:left;white-space:nowrap}th{background:#0f172a;color:#7dd3fc;font-weight:600;cursor:pointer;position:sticky;top:0}tr:hover td{background:#111827}</style></head><body><div class="bar"><input id="q" placeholder="Filter rows..." /><span id="meta" class="meta"></span></div><div class="wrap"><table><thead id="hd"></thead><tbody id="bd"></tbody></table></div><script>(function(){var d=${payload};var sortCol=-1,asc=true;function draw(){var q=document.getElementById('q').value.trim().toLowerCase();var rows=d.rows.filter(function(r){return !q||r.some(function(c){return String(c).toLowerCase().indexOf(q)!==-1;});});if(sortCol>=0){rows=rows.slice().sort(function(a,b){var av=a[sortCol]||'',bv=b[sortCol]||'';var na=Number(av),nb=Number(bv);if(!isNaN(na)&&!isNaN(nb)&&av!==''&&bv!=='')return asc?na-nb:nb-na;return asc?String(av).localeCompare(String(bv)):String(bv).localeCompare(String(av));});}document.getElementById('meta').textContent=rows.length+' / '+d.rows.length+' rows';var hd=document.getElementById('hd');hd.innerHTML='';var htr=document.createElement('tr');d.headers.forEach(function(h,idx){var th=document.createElement('th');th.textContent=h+(sortCol===idx?(asc?' ▲':' ▼'):'');th.onclick=function(){if(sortCol===idx)asc=!asc;else{sortCol=idx;asc=true;}draw();};htr.appendChild(th);});hd.appendChild(htr);var bd=document.getElementById('bd');bd.innerHTML='';rows.forEach(function(r){var tr=document.createElement('tr');d.headers.forEach(function(_,i){var td=document.createElement('td');td.textContent=r[i]!==undefined?r[i]:'';tr.appendChild(td);});bd.appendChild(tr);});}document.getElementById('q').oninput=draw;draw();})();<\/script></body></html>`;
  }

  if (cleanLang === 'sql') {
    const exec = executeLocalSql(code);
    const blocks = exec.results
      .map((r) => {
        const badgeClass = r.error ? 'err' : r.kind === 'QUERY' ? 'qry' : 'ok';
        let body = `<div class="msg ${r.error ? 'errtxt' : ''}">${escapeHTML(r.message)}</div>`;
        if (r.columns && r.rows) {
          const head = r.columns.map((c) => `<th>${escapeHTML(c)}</th>`).join('');
          const rows = r.rows
            .map(
              (row) =>
                `<tr>${r.columns!
                  .map((c) => `<td>${escapeHTML(row[c] === null ? 'NULL' : String(row[c]))}</td>`)
                  .join('')}</tr>`
            )
            .join('');
          body += `<div class="tw"><table><thead><tr>${head}</tr></thead><tbody>${rows || `<tr><td colspan="${r.columns.length}" class="empty">0 rows</td></tr>`}</tbody></table></div>`;
        }
        return `<div class="card"><div class="head"><span class="badge ${badgeClass}">${escapeHTML(r.kind)}</span><code>${escapeHTML(r.statement)}</code></div>${body}</div>`;
      })
      .join('');
    const tblList = Object.entries(exec.tables)
      .map(([n, info]) => `<span class="chip">${escapeHTML(n)} (${info.rowCount} rows)</span>`)
      .join('');
    return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:0;padding:12px;background:#0b1120;color:#e2e8f0;font:12px/1.45 system-ui,-apple-system,sans-serif}.top{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid #1e293b}.chip{background:#1e293b;color:#7dd3fc;padding:2px 8px;border-radius:999px;font:11px ui-monospace,monospace}.card{background:#0f172a;border:1px solid #1e293b;border-radius:10px;padding:10px;margin-bottom:10px}.head{display:flex;gap:8px;align-items:flex-start;margin-bottom:6px}.head code{font:11px ui-monospace,monospace;color:#cbd5e1;white-space:pre-wrap;word-break:break-word}.badge{padding:2px 6px;border-radius:5px;font-size:10px;font-weight:700;shrink:0}.ok{background:#065f46;color:#a7f3d0}.qry{background:#1d4ed8;color:#dbeafe}.err{background:#7f1d1d;color:#fecaca}.msg{font-size:11px;color:#94a3b8;margin-bottom:6px}.errtxt{color:#fca5a5}.tw{overflow:auto}table{width:100%;border-collapse:collapse;font:11px ui-monospace,monospace}th,td{padding:5px 8px;border:1px solid #1e293b;text-align:left}th{background:#111827;color:#7dd3fc}.empty{color:#64748b;font-style:italic}</style></head><body><div class="top"><strong>Local In-Memory SQL Results</strong>${tblList || '<span style="color:#64748b;font-size:11px">No tables created yet.</span>'}</div>${blocks || '<p style="color:#64748b">Add SQL statements to run locally.</p>'}</body></html>`;
  }

  if (['yaml', 'yml', 'toml', 'ini', 'env', 'dotenv', 'conf'].includes(cleanLang)) {
    const formattedLines = (code || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => {
        const esc = escapeHTML(line);
        const tr = line.trim();
        if (!tr) return '<div class="ln">&nbsp;</div>';
        if (tr.startsWith('#') || tr.startsWith(';')) return `<div class="ln cm">${esc}</div>`;
        if (tr.startsWith('[') && tr.endsWith(']')) return `<div class="ln sec">${esc}</div>`;
        const kv = line.match(/^(\s*)([A-Za-z0-9_.-]+)(\s*[:=]\s*)(.*)$/);
        if (kv) {
          return `<div class="ln">${escapeHTML(kv[1])}<span class="k">${escapeHTML(kv[2])}</span><span class="op">${escapeHTML(kv[3])}</span><span class="v">${escapeHTML(kv[4])}</span></div>`;
        }
        return `<div class="ln">${esc}</div>`;
      })
      .join('');
    return `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:12px;background:#0b1120;color:#e2e8f0;font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace}.title{font:700 11px system-ui,sans-serif;color:#94a3b8;text-transform:uppercase;letter-spacing:.05em;margin-bottom:8px;padding-bottom:6px;border-bottom:1px solid #1e293b}.ln{white-space:pre-wrap;word-break:break-word}.cm{color:#64748b;font-style:italic}.sec{color:#fbbf24;font-weight:700;margin-top:6px}.k{color:#7dd3fc}.op{color:#64748b}.v{color:#86efac}</style></head><body><div class="title">${escapeHTML(cleanLang.toUpperCase())} Structured View</div>${formattedLines}</body></html>`;
  }

  if (cleanLang === 'markdown' || cleanLang === 'md' || cleanLang === 'mdx') {
    const rendered = renderSafeMarkdown(code, 'gemini', 'preview', 'Copy').html;
    return `<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;padding:20px;background:#0f172a;color:#e2e8f0;font:13px/1.6 system-ui,-apple-system,sans-serif}h1,h2,h3{color:#f8fafc;margin:1em 0 .4em}pre{background:#020617;border:1px solid #1e293b;border-radius:8px;padding:10px;overflow:auto;font:12px ui-monospace,monospace}code{background:#1e293b;color:#fcd34d;padding:1px 5px;border-radius:4px;font:12px ui-monospace,monospace}.mai-code-head{display:flex;justify-content:space-between;font-size:11px;color:#94a3b8;margin-bottom:4px}.mai-code-actions{display:none}blockquote{border-left:3px solid #38bdf8;margin:8px 0;padding-left:12px;color:#94a3b8}a{color:#38bdf8}</style></head><body>${rendered}</body></html>`;
  }

  if (/<!doctype|<html/i.test(code)) {
    if (/<\/head>/i.test(code)) {
      return code.replace(/<\/head>/i, `${PREVIEW_ERROR_SHIM}</head>`);
    }
    return `${PREVIEW_ERROR_SHIM}${code}`;
  }
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:16px;font-family:system-ui,-apple-system,sans-serif;line-height:1.5;color:#111;background:#fff}</style>${PREVIEW_ERROR_SHIM}</head><body>${code}</body></html>`;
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
