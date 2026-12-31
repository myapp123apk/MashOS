import type { AppDefinition } from '../../core/types.ts';
import { escapeHTML, refreshIcons } from '../../core/utils.ts';
import {
  buildSandboxedPreviewDoc,
  canPreviewLanguage,
  extractLatestCodeBlock,
  fetchProviderModels,
  getExtensionForLanguage,
  groupChatsByDate,
  INTERACTIVE_PREVIEW_SANDBOX,
  isMashScriptLanguage,
  isPythonLanguage,
  renderSafeMarkdown,
  streamOpenRouterChat,
  uid,
  type AIAppSkin,
  type AIChat,
  type AIMemory,
  type AIMessage,
  type AIModelOption,
  type AISettings,
  type CodeBlock
} from './aiShared.ts';
import { mountPythonPreviewPanel, type PythonPreviewHandle } from './pythonPreviewPanel.ts';
import { mountMashScriptInto, type MashScriptSession } from '../../core/mashScriptEngine.ts';

interface AppRuntimeState {
  chats: AIChat[];
  activeChatId: string | null;
  memories: AIMemory[];
  settings: AISettings;
  models: AIModelOption[];
  configured: boolean | null;
  modelsLoaded: boolean;
  sidebarOpen: boolean;
  searchQuery: string;
  canvasMode: boolean;
  canvasOpen: boolean;
  canvasTab: 'code' | 'preview';
  canvasCode: string;
  canvasLang: string;
  canvasTitle: string;
  modal: 'none' | 'settings' | 'memory';
  modelFilter: string;
  streaming: boolean;
  abortController: AbortController | null;
  bannerError: string | null;
  attachment: { name: string; size: number; content: string } | null;
  codeBlockCache: Map<string, CodeBlock[]>;
  expandedReasoning: Set<string>;
}

const MAX_ATTACHMENT_BYTES = 100 * 1024;

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, val: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch { /* ignore quota errors */ }
}

function copyText(text: string): void {
  try {
    void navigator.clipboard?.writeText(text);
  } catch { /* ignore */ }
}

export function createAIApp(skin: AIAppSkin): AppDefinition {
  const chatsKey = `mash_ai_${skin.id}_chats_v1`;
  const memKey = `mash_ai_${skin.id}_memories_v1`;
  const settingsKey = `mash_ai_${skin.id}_settings_v1`;
  const rootId = `mai-root-${skin.id}`;
  const ctrlName = `MashAICtrl_${skin.id}`;

  const defaultSettings: AISettings = {
    model: skin.defaultModel,
    systemPrompt: '',
    temperature: 0.7,
    maxTokens: 4096,
    theme: skin.defaultTheme,
    memoryEnabled: true
  };

  const savedSettings = loadJson<Partial<AISettings>>(settingsKey, {});
  const initialChats = loadJson<AIChat[]>(chatsKey, []);

  const state: AppRuntimeState = {
    chats: Array.isArray(initialChats) ? initialChats : [],
    activeChatId: initialChats[0]?.id || null,
    memories: loadJson<AIMemory[]>(memKey, []),
    settings: { ...defaultSettings, ...savedSettings },
    models: skin.fallbackModels,
    configured: null,
    modelsLoaded: false,
    sidebarOpen: true,
    searchQuery: '',
    canvasMode: false,
    canvasOpen: false,
    canvasTab: 'code',
    canvasCode: '',
    canvasLang: 'html',
    canvasTitle: 'untitled.html',
    modal: 'none',
    modelFilter: '',
    streaming: false,
    abortController: null,
    bannerError: null,
    attachment: null,
    codeBlockCache: new Map(),
    expandedReasoning: new Set()
  };

  const persistChats = () => saveJson(chatsKey, state.chats);
  const persistMemories = () => saveJson(memKey, state.memories);
  const persistSettings = () => saveJson(settingsKey, state.settings);

  const getActiveChat = (): AIChat | null =>
    state.chats.find(c => c.id === state.activeChatId) || null;

  const ensureActiveChat = (): AIChat => {
    let chat = getActiveChat();
    if (!chat) {
      chat = {
        id: uid(skin.id),
        title: 'New chat',
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      state.chats.unshift(chat);
      state.activeChatId = chat.id;
      persistChats();
    }
    return chat;
  };

  const getModelDisplayName = (modelId: string): string => {
    const found = state.models.find(m => m.id === modelId);
    if (found) return found.name;
    const parts = modelId.split('/');
    return parts[parts.length - 1] || modelId;
  };

  const el = (suffix: string) => document.getElementById(`mai-${skin.id}-${suffix}`);

  const renderSidebarHtml = (): string => {
    const q = state.searchQuery.trim().toLowerCase();
    const filtered = q
      ? state.chats.filter(
          c =>
            c.title.toLowerCase().includes(q) ||
            c.messages.some(m => m.content.toLowerCase().includes(q))
        )
      : state.chats;
    const groups = groupChatsByDate(filtered);

    return `
      <aside class="mai-sidebar${state.sidebarOpen ? '' : ' is-collapsed'}">
        <div class="mai-sidebar-top">
          <button type="button" class="mai-brand-btn" onclick="window.${ctrlName}.newChat()">
            <span class="mai-brand-mark">${skin.brandSvg}</span>
            <span class="mai-brand-name">${escapeHTML(skin.name)}</span>
          </button>
          <button type="button" class="mai-icon-btn" title="Hide sidebar" onclick="window.${ctrlName}.toggleSidebar()">
            <i data-lucide="panel-left-close" class="w-4 h-4"></i>
          </button>
        </div>

        <button type="button" class="mai-new-chat-btn" onclick="window.${ctrlName}.newChat()">
          <i data-lucide="square-pen" class="w-4 h-4"></i>
          <span>New chat</span>
        </button>

        <div class="mai-side-search">
          <i data-lucide="search" class="w-3.5 h-3.5"></i>
          <input
            id="mai-${skin.id}-chat-search"
            type="text"
            placeholder="Search chats..."
            value="${escapeHTML(state.searchQuery)}"
            oninput="window.${ctrlName}.setSearch(this.value)"
          />
        </div>

        <div class="mai-chat-list">
          ${groups.length === 0
            ? `<div class="mai-empty-side">${q ? 'No matching chats' : 'Start a conversation'}</div>`
            : groups
                .map(
                  g => `
                    <div class="mai-chat-group">
                      <div class="mai-group-label">${escapeHTML(g.label)}</div>
                      ${g.items
                        .map(
                          c => `
                            <div class="mai-chat-item${c.id === state.activeChatId ? ' is-active' : ''}" data-chat-id="${escapeHTML(c.id)}" onclick="window.${ctrlName}.selectChat(this.dataset.chatId)">
                              <span class="mai-chat-item-title">${c.pinned ? '📌 ' : ''}${escapeHTML(c.title)}</span>
                              <div class="mai-chat-item-actions" onclick="event.stopPropagation()">
                                <button type="button" title="${c.pinned ? 'Unpin' : 'Pin'}" data-chat-id="${escapeHTML(c.id)}" onclick="window.${ctrlName}.togglePin(this.dataset.chatId)">
                                  <i data-lucide="pin" class="w-3 h-3"></i>
                                </button>
                                <button type="button" title="Delete" data-chat-id="${escapeHTML(c.id)}" onclick="window.${ctrlName}.deleteChat(this.dataset.chatId)">
                                  <i data-lucide="trash-2" class="w-3 h-3"></i>
                                </button>
                              </div>
                            </div>
                          `
                        )
                        .join('')}
                    </div>
                  `
                )
                .join('')}
        </div>

        <div class="mai-sidebar-foot">
          <button type="button" class="mai-foot-btn" onclick="window.${ctrlName}.openModal('memory')">
            <i data-lucide="brain" class="w-4 h-4"></i>
            <span>${escapeHTML(skin.memoryLabel)}</span>
            ${state.memories.length ? `<span class="mai-count">${state.memories.length}</span>` : ''}
          </button>
          <button type="button" class="mai-foot-btn" onclick="window.${ctrlName}.openModal('settings')">
            <i data-lucide="settings" class="w-4 h-4"></i>
            <span>Settings</span>
          </button>
          <div class="mai-disclaimer">${escapeHTML(skin.disclaimer)}</div>
        </div>
      </aside>
    `;
  };

  const renderMessageHtml = (msg: AIMessage, isLastAssistant: boolean): string => {
    if (msg.role === 'user') {
      return `
        <div class="mai-msg mai-msg-user" data-msg-id="${escapeHTML(msg.id)}">
          <div class="mai-user-bubble">${msg.attachment ? `<div class="mai-attach-tag"><i data-lucide="file-text" class="w-3.5 h-3.5"></i> ${escapeHTML(msg.attachment.name)}</div>` : ''}<div class="mai-user-text">${escapeHTML(msg.content)}</div></div>
          <div class="mai-msg-tools is-user">
            <button type="button" title="Copy" data-msg-id="${escapeHTML(msg.id)}" onclick="window.${ctrlName}.copyMessage(this.dataset.msgId)"><i data-lucide="copy" class="w-3.5 h-3.5"></i></button>
            <button type="button" title="Edit & resend" data-msg-id="${escapeHTML(msg.id)}" onclick="window.${ctrlName}.editMessage(this.dataset.msgId)"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>
            <button type="button" title="Save to ${escapeHTML(skin.memoryLabel)}" data-msg-id="${escapeHTML(msg.id)}" onclick="window.${ctrlName}.saveFromMessage(this.dataset.msgId)"><i data-lucide="bookmark-plus" class="w-3.5 h-3.5"></i></button>
          </div>
        </div>
      `;
    }

    const rendered = renderSafeMarkdown(msg.content, skin.id, msg.id, skin.canvasLabel);
    state.codeBlockCache.set(msg.id, rendered.blocks);
    const showReasoningOpen = state.expandedReasoning.has(msg.id);

    return `
      <div class="mai-msg mai-msg-assistant${msg.error ? ' is-error' : ''}" data-msg-id="${escapeHTML(msg.id)}">
        <div class="mai-assistant-avatar">${skin.brandSvg}</div>
        <div class="mai-assistant-body">
          ${msg.reasoning ? `
            <details class="mai-reasoning"${showReasoningOpen ? ' open' : ''} data-msg-id="${escapeHTML(msg.id)}" ontoggle="window.${ctrlName}.onReasoningToggle(this.dataset.msgId, this.open)">
              <summary>${escapeHTML(skin.reasoningLabel)}</summary>
              <div class="mai-reasoning-body">${escapeHTML(msg.reasoning)}</div>
            </details>
          ` : ''}
          <div class="mai-prose">${rendered.html || (state.streaming && isLastAssistant ? '<span class="mai-cursor"></span>' : '')}</div>
          ${!(state.streaming && isLastAssistant) ? `
            <div class="mai-msg-tools">
              <button type="button" title="Copy" data-msg-id="${escapeHTML(msg.id)}" onclick="window.${ctrlName}.copyMessage(this.dataset.msgId)"><i data-lucide="copy" class="w-3.5 h-3.5"></i></button>
              <button type="button" title="Regenerate" data-msg-id="${escapeHTML(msg.id)}" onclick="window.${ctrlName}.regenerate(this.dataset.msgId)"><i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i></button>
              <button type="button" title="Open in ${escapeHTML(skin.canvasLabel)}" data-msg-id="${escapeHTML(msg.id)}" onclick="window.${ctrlName}.openMessageInCanvas(this.dataset.msgId)"><i data-lucide="panel-right-open" class="w-3.5 h-3.5"></i></button>
              ${msg.model ? `<span class="mai-msg-model">${escapeHTML(getModelDisplayName(msg.model))}</span>` : ''}
            </div>
          ` : ''}
        </div>
      </div>
    `;
  };

  const renderMessagesAreaHtml = (): string => {
    const chat = getActiveChat();
    if (!chat || chat.messages.length === 0) {
      return `
        <div class="mai-welcome">
          <div class="mai-welcome-mark">${skin.brandSvg}</div>
          <h1 class="mai-welcome-title">${escapeHTML(skin.greeting)}</h1>
          <p class="mai-welcome-sub">${escapeHTML(skin.greetingSub)}</p>
          <div class="mai-starters">
            ${skin.promptStarters
              .map(
                s => `
                  <button type="button" class="mai-starter" data-prompt="${escapeHTML(s.prompt)}" onclick="window.${ctrlName}.useStarter(this.dataset.prompt)">
                    <strong>${escapeHTML(s.title)}</strong>
                    <span>${escapeHTML(s.prompt)}</span>
                  </button>
                `
              )
              .join('')}
          </div>
        </div>
      `;
    }

    const lastIdx = chat.messages.length - 1;
    return `
      <div class="mai-thread">
        ${chat.messages.map((m, i) => renderMessageHtml(m, i === lastIdx && m.role === 'assistant')).join('')}
      </div>
    `;
  };

  const renderCanvasHtml = (): string => {
    if (!state.canvasOpen) return '';
    const previewable = canPreviewLanguage(state.canvasLang);
    return `
      <section class="mai-canvas-pane">
        <div class="mai-canvas-head">
          <div class="mai-canvas-title-wrap">
            <i data-lucide="code-2" class="w-4 h-4"></i>
            <span class="mai-canvas-title">${escapeHTML(state.canvasTitle || skin.canvasLabel)}</span>
            <span class="mai-canvas-lang">${escapeHTML(state.canvasLang)}</span>
          </div>
          <div class="mai-canvas-tabs">
            <button type="button" class="mai-canvas-tab${state.canvasTab === 'code' ? ' is-active' : ''}" onclick="window.${ctrlName}.setCanvasTab('code')">Code</button>
            <button type="button" class="mai-canvas-tab${state.canvasTab === 'preview' ? ' is-active' : ''}"${previewable ? '' : ' disabled title="Preview available for HTML, SVG, CSS, JS, JSX, TSX, Python, and MashScript"'} onclick="window.${ctrlName}.setCanvasTab('preview')">Preview</button>
          </div>
          <div class="mai-canvas-btns">
            ${state.canvasTab === 'preview' && previewable
              ? `<button type="button" class="mai-icon-btn" title="Reload interactive preview" onclick="window.${ctrlName}.reloadCanvasPreview()"><i data-lucide="refresh-cw" class="w-4 h-4"></i></button>`
              : ''}
            <button type="button" class="mai-icon-btn" title="Copy code" onclick="window.${ctrlName}.copyCanvas()"><i data-lucide="copy" class="w-4 h-4"></i></button>
            <button type="button" class="mai-icon-btn" title="Download file" onclick="window.${ctrlName}.downloadCanvas()"><i data-lucide="download" class="w-4 h-4"></i></button>
            <button type="button" class="mai-icon-btn" title="Close ${escapeHTML(skin.canvasLabel)}" onclick="window.${ctrlName}.closeCanvas()"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
        </div>

        <div class="mai-canvas-body">
          ${state.canvasTab === 'preview' && previewable
            ? (isMashScriptLanguage(state.canvasLang)
                ? `<div id="mai-${skin.id}-mash-preview" class="mai-preview-frame" style="background:#0b1120;overflow:auto;"></div>`
                : isPythonLanguage(state.canvasLang)
                  ? `<div id="mai-${skin.id}-python-preview" class="mai-preview-frame" style="background:#020617;overflow:hidden;"></div>`
                  : `<iframe id="mai-${skin.id}-preview-frame" class="mai-preview-frame" sandbox="${INTERACTIVE_PREVIEW_SANDBOX}" allow="fullscreen; pointer-lock" title="${escapeHTML(skin.canvasLabel)} interactive preview"></iframe>`)
            : `<textarea id="mai-${skin.id}-canvas-editor" class="mai-canvas-editor" spellcheck="false" oninput="window.${ctrlName}.updateCanvasCode(this.value)">${escapeHTML(state.canvasCode)}</textarea>`}
        </div>

        <div class="mai-canvas-foot">
          <button type="button" class="mai-quick-chip" onclick="window.${ctrlName}.reviseCanvas('Add clear comments and clean up the structure.')">Add comments</button>
          <button type="button" class="mai-quick-chip" onclick="window.${ctrlName}.reviseCanvas('Review this code for bugs or edge cases and fix them.')">Fix bugs</button>
          <button type="button" class="mai-quick-chip" onclick="window.${ctrlName}.reviseCanvas('Polish the visual design and make it responsive.')">Polish UI</button>
          <button type="button" class="mai-quick-chip" onclick="window.${ctrlName}.reviseCanvas('Optimize performance and readability.')">Optimize</button>
        </div>
      </section>
    `;
  };

  const renderModalHtml = (): string => {
    if (state.modal === 'memory') {
      return `
        <div class="mai-modal-backdrop" onclick="if(event.target===this) window.${ctrlName}.closeModal()">
          <div class="mai-modal">
            <div class="mai-modal-head">
              <h3><i data-lucide="brain" class="w-4 h-4"></i> ${escapeHTML(skin.name)} ${escapeHTML(skin.memoryLabel)}</h3>
              <button type="button" class="mai-icon-btn" onclick="window.${ctrlName}.closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button>
            </div>
            <div class="mai-modal-body">
              <div class="mai-toggle-row">
                <div>
                  <strong>Use ${escapeHTML(skin.memoryLabel)} in conversations</strong>
                  <small>Stored locally and isolated exclusively to ${escapeHTML(skin.name)}.</small>
                </div>
                <input type="checkbox"${state.settings.memoryEnabled ? ' checked' : ''} onchange="window.${ctrlName}.setMemoryEnabled(this.checked)" />
              </div>
              <form class="mai-mem-form" onsubmit="event.preventDefault(); const i = document.getElementById('mai-${skin.id}-mem-input'); if (i) { window.${ctrlName}.addMemory(i.value); i.value=''; }">
                <input id="mai-${skin.id}-mem-input" type="text" placeholder="Add something ${escapeHTML(skin.name)} should remember..." />
                <button type="submit" class="mai-primary-btn">Add</button>
              </form>
              <div class="mai-mem-list">
                ${state.memories.length === 0
                  ? `<div class="mai-empty-side">No saved items yet. Add preferences or type “Remember that …” in chat.</div>`
                  : state.memories
                      .map(
                        m => `
                          <div class="mai-mem-item">
                            <span>${escapeHTML(m.text)}</span>
                            <button type="button" class="mai-icon-btn" title="Delete memory" data-mem-id="${escapeHTML(m.id)}" onclick="window.${ctrlName}.deleteMemory(this.dataset.memId)">
                              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                            </button>
                          </div>
                        `
                      )
                      .join('')}
              </div>
            </div>
            <div class="mai-modal-foot">
              ${state.memories.length ? `<button type="button" class="mai-ghost-btn is-danger" onclick="window.${ctrlName}.clearMemories()">Clear all</button>` : '<span></span>'}
              <button type="button" class="mai-primary-btn" onclick="window.${ctrlName}.closeModal()">Done</button>
            </div>
          </div>
        </div>
      `;
    }

    if (state.modal === 'settings') {
      const filter = state.modelFilter.trim().toLowerCase();
      const visibleModels = filter
        ? state.models.filter(m => m.name.toLowerCase().includes(filter) || m.id.toLowerCase().includes(filter))
        : state.models;

      return `
        <div class="mai-modal-backdrop" onclick="if(event.target===this) window.${ctrlName}.closeModal()">
          <div class="mai-modal mai-modal-lg">
            <div class="mai-modal-head">
              <h3><i data-lucide="settings" class="w-4 h-4"></i> ${escapeHTML(skin.name)} Settings</h3>
              <button type="button" class="mai-icon-btn" onclick="window.${ctrlName}.closeModal()"><i data-lucide="x" class="w-4 h-4"></i></button>
            </div>
            <div class="mai-modal-body">
              <div class="mai-field">
                <label>${escapeHTML(skin.modelSourceLabel || `${skin.providerLabel} Model (via OpenRouter)`)}</label>
                <input type="text" placeholder="Filter ${escapeHTML(skin.providerLabel)} models..." value="${escapeHTML(state.modelFilter)}" oninput="window.${ctrlName}.setModelFilter(this.value)" />
                <div class="mai-model-grid">
                  ${visibleModels
                    .map(
                      m => `
                        <button type="button" class="mai-model-opt${m.id === state.settings.model ? ' is-selected' : ''}" onclick="window.${ctrlName}.selectModel('${escapeHTML(m.id)}')">
                          <strong>${escapeHTML(m.name)}</strong>
                          <small>${escapeHTML(m.id)}</small>
                          ${m.contextLength ? `<span class="mai-ctx">${Math.round(m.contextLength / 1000)}k ctx</span>` : ''}
                        </button>
                      `
                    )
                    .join('')}
                </div>
              </div>

              <div class="mai-field">
                <label>Custom Instructions</label>
                <textarea rows="3" placeholder="Optional instructions sent only in ${escapeHTML(skin.name)}..." oninput="window.${ctrlName}.setSystemPrompt(this.value)">${escapeHTML(state.settings.systemPrompt)}</textarea>
              </div>

              <div class="mai-field-row">
                <div class="mai-field">
                  <label>Temperature: <strong id="mai-${skin.id}-temp-val">${state.settings.temperature.toFixed(1)}</strong></label>
                  <input type="range" min="0" max="1.5" step="0.1" value="${state.settings.temperature}" oninput="document.getElementById('mai-${skin.id}-temp-val').textContent=Number(this.value).toFixed(1); window.${ctrlName}.setTemperature(Number(this.value))" />
                </div>
                <div class="mai-field">
                  <label>Max Output Tokens</label>
                  <select onchange="window.${ctrlName}.setMaxTokens(Number(this.value))">
                    ${[1024, 2048, 4096, 8192, 16384]
                      .map(n => `<option value="${n}"${state.settings.maxTokens === n ? ' selected' : ''}>${n.toLocaleString()}</option>`)
                      .join('')}
                  </select>
                </div>
              </div>

              <div class="mai-toggle-row">
                <div>
                  <strong>Appearance</strong>
                  <small>Switch ${escapeHTML(skin.name)} between dark and light styling.</small>
                </div>
                <button type="button" class="mai-ghost-btn" onclick="window.${ctrlName}.toggleTheme()">
                  ${state.settings.theme === 'dark' ? 'Switch to Light' : 'Switch to Dark'}
                </button>
              </div>
            </div>
            <div class="mai-modal-foot">
              <div class="mai-foot-left">
                <button type="button" class="mai-ghost-btn" onclick="window.${ctrlName}.exportChats()">Export JSON</button>
                <button type="button" class="mai-ghost-btn is-danger" onclick="window.${ctrlName}.clearAllChats()">Clear chats</button>
              </div>
              <button type="button" class="mai-primary-btn" onclick="window.${ctrlName}.closeModal()">Done</button>
            </div>
          </div>
        </div>
      `;
    }

    return '';
  };

  let activeMashSession: MashScriptSession | null = null;
  let activePythonPreview: PythonPreviewHandle | null = null;
  const disposeActiveMashPreview = () => {
    if (activeMashSession) {
      try { activeMashSession.dispose(); } catch { /* ignore */ }
      activeMashSession = null;
    }
  };
  const disposeActivePythonPreview = () => {
    if (activePythonPreview) {
      try { activePythonPreview.dispose(); } catch { /* ignore */ }
      activePythonPreview = null;
    }
  };

  const syncPreviewIframe = () => {
    if (!state.canvasOpen || state.canvasTab !== 'preview' || !canPreviewLanguage(state.canvasLang)) {
      disposeActiveMashPreview();
      disposeActivePythonPreview();
      return;
    }
    if (isMashScriptLanguage(state.canvasLang)) {
      disposeActivePythonPreview();
      const host = el('mash-preview');
      if (!host) return;
      disposeActiveMashPreview();
      host.innerHTML = '';
      const { session } = mountMashScriptInto(host, state.canvasCode);
      activeMashSession = session;
      return;
    }
    if (isPythonLanguage(state.canvasLang)) {
      disposeActiveMashPreview();
      const host = el('python-preview');
      if (!host) return;
      disposeActivePythonPreview();
      activePythonPreview = mountPythonPreviewPanel(host, () => state.canvasCode, {
        title: state.canvasTitle || 'Python 3.12 Sandbox',
        autoWarmup: true
      });
      return;
    }
    disposeActiveMashPreview();
    disposeActivePythonPreview();
    const frame = el('preview-frame') as HTMLIFrameElement | null;
    if (frame) {
      frame.srcdoc = buildSandboxedPreviewDoc(state.canvasCode, state.canvasLang);
    }
  };

  const bindCodeCardEvents = (container: HTMLElement | null) => {
    if (!container) return;
    container.querySelectorAll('[data-ai-action="copy-code"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const msgId = btn.getAttribute('data-msg-id') || '';
        const idx = Number(btn.getAttribute('data-block-idx') || '0');
        const block = state.codeBlockCache.get(msgId)?.[idx];
        if (block) {
          copyText(block.code);
          const orig = btn.textContent;
          btn.textContent = 'Copied!';
          setTimeout(() => { btn.textContent = orig; }, 1200);
        }
      });
    });
    container.querySelectorAll('[data-ai-action="open-canvas"]').forEach(btn => {
      btn.addEventListener('click', () => {
        const msgId = btn.getAttribute('data-msg-id') || '';
        const idx = Number(btn.getAttribute('data-block-idx') || '0');
        const block = state.codeBlockCache.get(msgId)?.[idx];
        if (block) {
          ctrl.openCanvas(block.code, block.lang, `snippet.${getExtensionForLanguage(block.lang)}`);
        }
      });
    });
  };

  const renderAll = (keepScroll = false) => {
    const root = document.getElementById(rootId);
    if (!root) return;

    const prevScrollEl = el('messages');
    const prevTop = prevScrollEl?.scrollTop || 0;
    const wasNearBottom = prevScrollEl
      ? prevScrollEl.scrollHeight - prevScrollEl.scrollTop - prevScrollEl.clientHeight < 120
      : true;

    root.setAttribute('data-theme', state.settings.theme);

    const statusWarning =
      state.configured === false
        ? (skin.apiRoute === 'gemini'
          ? `<div class="mai-banner is-warn"><i data-lucide="key-round" class="w-4 h-4"></i><span>Add <code>GEMINI_APP_API_KEY</code> in <strong>Settings &gt; Secrets</strong> to enable live responses exclusively for the Gemini app.</span></div>`
          : `<div class="mai-banner is-warn"><i data-lucide="key-round" class="w-4 h-4"></i><span>Add <code>OPENROUTER_API_KEY</code> to your server environment to enable live streaming responses.</span></div>`)
        : state.bannerError
          ? `<div class="mai-banner is-err"><i data-lucide="alert-circle" class="w-4 h-4"></i><span>${escapeHTML(state.bannerError)}</span><button type="button" onclick="window.${ctrlName}.dismissBanner()">×</button></div>`
          : '';

    root.innerHTML = `
      ${renderSidebarHtml()}
      <div class="mai-main-area${state.canvasOpen ? ' has-canvas' : ''}">
        <div class="mai-chat-pane">
          <header class="mai-topbar">
            <div class="mai-topbar-left">
              ${!state.sidebarOpen ? `
                <button type="button" class="mai-icon-btn" title="Show sidebar" onclick="window.${ctrlName}.toggleSidebar()">
                  <i data-lucide="panel-left" class="w-4 h-4"></i>
                </button>
              ` : ''}
              <select class="mai-model-pill" aria-label="Select model" onchange="window.${ctrlName}.selectModel(this.value)">
                ${state.models
                  .map(m => `<option value="${escapeHTML(m.id)}"${m.id === state.settings.model ? ' selected' : ''}>${escapeHTML(m.name)}</option>`)
                  .join('')}
              </select>
            </div>
            <div class="mai-topbar-right">
              <button type="button" class="mai-top-btn${state.canvasOpen ? ' is-active' : ''}" onclick="window.${ctrlName}.toggleCanvas()">
                <i data-lucide="code-2" class="w-3.5 h-3.5"></i>
                <span>${escapeHTML(skin.canvasLabel)}</span>
              </button>
              <button type="button" class="mai-icon-btn" title="Toggle theme" onclick="window.${ctrlName}.toggleTheme()">
                <i data-lucide="${state.settings.theme === 'dark' ? 'sun' : 'moon'}" class="w-4 h-4"></i>
              </button>
              <button type="button" class="mai-icon-btn" title="${escapeHTML(skin.name)} settings" onclick="window.${ctrlName}.openModal('settings')">
                <i data-lucide="sliders-horizontal" class="w-4 h-4"></i>
              </button>
            </div>
          </header>

          ${statusWarning}

          <div id="mai-${skin.id}-messages" class="mai-messages">${renderMessagesAreaHtml()}</div>

          <div class="mai-composer-wrap">
            ${state.attachment ? `
              <div class="mai-attach-preview">
                <i data-lucide="file-text" class="w-3.5 h-3.5"></i>
                <span>${escapeHTML(state.attachment.name)}</span>
                <button type="button" onclick="window.${ctrlName}.clearAttachment()">×</button>
              </div>
            ` : ''}
            <div class="mai-composer">
              <textarea
                id="mai-${skin.id}-input"
                class="mai-composer-input"
                rows="1"
                placeholder="${escapeHTML(skin.inputPlaceholder)}"
                onkeydown="window.${ctrlName}.handleKeydown(event)"
                oninput="this.style.height='auto'; this.style.height=Math.min(180, this.scrollHeight)+'px';"
              ></textarea>
              <div class="mai-composer-bar">
                <div class="mai-composer-tools">
                  <label class="mai-chip-btn" title="Attach text or code file">
                    <i data-lucide="paperclip" class="w-3.5 h-3.5"></i>
                    <input type="file" hidden accept=".txt,.md,.json,.js,.ts,.jsx,.tsx,.py,.html,.css,.csv,.sql,.xml,.yaml,.yml" onchange="window.${ctrlName}.handleFile(this)" />
                  </label>
                  ${skin.composerModeChips
                    .map(chip => {
                      const active =
                        (chip.action === 'canvas' && state.canvasMode) ||
                        (chip.action === 'memory' && state.settings.memoryEnabled);
                      return `<button type="button" class="mai-chip-btn${active ? ' is-active' : ''}" onclick="window.${ctrlName}.handleModeChip('${chip.action}')">
                        <i data-lucide="${escapeHTML(chip.icon)}" class="w-3.5 h-3.5"></i>
                        <span>${escapeHTML(chip.label)}</span>
                      </button>`;
                    })
                    .join('')}
                </div>
                <div class="mai-composer-send">
                  ${state.streaming
                    ? `<button type="button" class="mai-send-btn is-stop" title="Stop generating" onclick="window.${ctrlName}.stop()"><i data-lucide="square" class="w-3.5 h-3.5"></i></button>`
                    : `<button type="button" class="mai-send-btn" title="Send message" onclick="window.${ctrlName}.send()"><i data-lucide="arrow-up" class="w-4 h-4"></i></button>`}
                </div>
              </div>
            </div>
            <div class="mai-subfoot">${escapeHTML(skin.disclaimer)} · Check important responses.</div>
          </div>
        </div>
        ${renderCanvasHtml()}
      </div>
      ${renderModalHtml()}
    `;

    bindCodeCardEvents(el('messages'));
    refreshIcons(root);
    syncPreviewIframe();

    const msgBox = el('messages');
    if (msgBox) {
      if (keepScroll && !wasNearBottom) msgBox.scrollTop = prevTop;
      else msgBox.scrollTop = msgBox.scrollHeight;
    }
  };

  // Fast incremental DOM update during streaming so typing feels silky smooth
  const updateStreamingMessageDom = (msg: AIMessage) => {
    const msgBox = el('messages');
    if (!msgBox) return;
    const node = msgBox.querySelector(`[data-msg-id="${CSS.escape(msg.id)}"]`);
    if (!node) {
      renderAll(true);
      return;
    }
    const body = node.querySelector('.mai-assistant-body');
    if (!body) return;

    const rendered = renderSafeMarkdown(msg.content, skin.id, msg.id, skin.canvasLabel);
    state.codeBlockCache.set(msg.id, rendered.blocks);

    const reasoningHtml = msg.reasoning
      ? `<details class="mai-reasoning" open ontoggle="window.${ctrlName}.onReasoningToggle('${escapeHTML(msg.id)}', this.open)"><summary>${escapeHTML(skin.reasoningLabel)}</summary><div class="mai-reasoning-body">${escapeHTML(msg.reasoning)}</div></details>`
      : '';
    body.innerHTML = `${reasoningHtml}<div class="mai-prose">${rendered.html}<span class="mai-cursor"></span></div>`;
    bindCodeCardEvents(body as HTMLElement);

    // Live-update Canvas while streaming if Canvas mode is active and a code block is present
    if (state.canvasMode) {
      const latest = extractLatestCodeBlock(msg.content);
      if (latest) {
        state.canvasOpen = true;
        state.canvasLang = latest.lang;
        state.canvasCode = latest.code;
        state.canvasTitle = `output.${getExtensionForLanguage(latest.lang)}`;
        const editor = el('canvas-editor') as HTMLTextAreaElement | null;
        if (editor) editor.value = latest.code;
      }
    }

    const nearBottom = msgBox.scrollHeight - msgBox.scrollTop - msgBox.clientHeight < 140;
    if (nearBottom) msgBox.scrollTop = msgBox.scrollHeight;
  };

  const runCompletion = async (chat: AIChat, assistantMsg: AIMessage) => {
    if (state.abortController) state.abortController.abort();
    const abort = new AbortController();
    state.abortController = abort;
    state.streaming = true;
    state.bannerError = null;
    assistantMsg.model = state.settings.model;
    renderAll();

    const apiMessages = chat.messages
      .filter(m => m.id !== assistantMsg.id && m.content.trim().length > 0 && !m.error)
      .map(m => ({ role: m.role, content: m.content }));

    const memories = state.settings.memoryEnabled ? state.memories.map(m => m.text) : [];

    await streamOpenRouterChat(
      {
        app: skin.id,
        model: state.settings.model,
        messages: apiMessages,
        systemPrompt: state.settings.systemPrompt,
        memories,
        canvasMode: state.canvasMode || state.canvasOpen,
        temperature: state.settings.temperature,
        maxTokens: state.settings.maxTokens
      },
      abort.signal,
      {
        onDelta: chunk => {
          assistantMsg.content += chunk;
          updateStreamingMessageDom(assistantMsg);
        },
        onReasoning: chunk => {
          assistantMsg.reasoning = (assistantMsg.reasoning || '') + chunk;
          state.expandedReasoning.add(assistantMsg.id);
          updateStreamingMessageDom(assistantMsg);
        },
        onDone: () => {
          state.streaming = false;
          state.abortController = null;
          chat.updatedAt = Date.now();

          if (state.canvasMode) {
            const latest = extractLatestCodeBlock(assistantMsg.content);
            if (latest) {
              state.canvasOpen = true;
              state.canvasLang = latest.lang;
              state.canvasCode = latest.code;
              state.canvasTitle = `output.${getExtensionForLanguage(latest.lang)}`;
              if (canPreviewLanguage(latest.lang)) state.canvasTab = 'preview';
            }
          }

          persistChats();
          renderAll(true);
        },
        onError: err => {
          state.streaming = false;
          state.abortController = null;
          if (err.code === 'NOT_CONFIGURED' || err.status === 503) {
            state.configured = false;
          }
          assistantMsg.error = true;
          assistantMsg.content = err.message || 'Unable to generate response.';
          state.bannerError = err.message || 'Request failed.';
          persistChats();
          renderAll(true);
        }
      },
      skin.apiRoute || 'openrouter'
    );
  };

  const loadModels = async () => {
    try {
      const resp = await fetchProviderModels(skin.id, skin.apiRoute || 'openrouter');
      state.configured = resp.configured;
      if (Array.isArray(resp.models) && resp.models.length > 0) {
        state.models = resp.models;
        if (!state.models.some(m => m.id === state.settings.model)) {
          state.settings.model = resp.defaultModel || resp.models[0].id;
          persistSettings();
        }
      }
      state.modelsLoaded = true;
      renderAll(true);
    } catch {
      state.modelsLoaded = true;
    }
  };

  const ctrl = {
    newChat() {
      this.stop();
      const chat: AIChat = {
        id: uid(skin.id),
        title: 'New chat',
        messages: [],
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      state.chats.unshift(chat);
      state.activeChatId = chat.id;
      state.bannerError = null;
      state.attachment = null;
      persistChats();
      renderAll();
      el('input')?.focus();
    },

    selectChat(chatId: string) {
      this.stop();
      state.activeChatId = chatId;
      state.bannerError = null;
      renderAll();
    },

    togglePin(chatId: string) {
      const chat = state.chats.find(c => c.id === chatId);
      if (!chat) return;
      chat.pinned = !chat.pinned;
      persistChats();
      renderAll(true);
    },

    deleteChat(chatId: string) {
      state.chats = state.chats.filter(c => c.id !== chatId);
      if (state.activeChatId === chatId) {
        state.activeChatId = state.chats[0]?.id || null;
      }
      persistChats();
      renderAll();
    },

    clearAllChats() {
      this.stop();
      state.chats = [];
      state.activeChatId = null;
      state.modal = 'none';
      persistChats();
      renderAll();
    },

    setSearch(q: string) {
      state.searchQuery = q;
      const root = document.getElementById(rootId);
      const side = root?.querySelector('.mai-sidebar');
      if (side) {
        side.outerHTML = renderSidebarHtml();
        const input = el('chat-search') as HTMLInputElement | null;
        if (input) {
          input.focus();
          input.setSelectionRange(q.length, q.length);
        }
        refreshIcons(root?.querySelector('.mai-sidebar') as HTMLElement | null);
      }
    },

    toggleSidebar() {
      state.sidebarOpen = !state.sidebarOpen;
      renderAll(true);
    },

    useStarter(prompt: string) {
      const input = el('input') as HTMLTextAreaElement | null;
      if (input) input.value = prompt;
      void this.send();
    },

    handleKeydown(e: KeyboardEvent) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void this.send();
      }
    },

    handleModeChip(action: 'canvas' | 'memory' | 'reasoning_hint') {
      if (action === 'canvas') {
        state.canvasMode = !state.canvasMode;
        if (state.canvasMode && !state.canvasOpen) {
          state.canvasOpen = true;
        }
        renderAll(true);
      } else if (action === 'memory') {
        this.openModal('memory');
      } else if (action === 'reasoning_hint') {
        const reasoningModel = state.models.find(m => /r1|reason|o4|o3|o1|think|pro/i.test(m.id));
        if (reasoningModel) {
          this.selectModel(reasoningModel.id);
        }
      }
    },

    handleFile(input: HTMLInputElement) {
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > MAX_ATTACHMENT_BYTES) {
        state.bannerError = 'Attached file exceeds 100 KB limit.';
        input.value = '';
        renderAll(true);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        state.attachment = {
          name: file.name,
          size: file.size,
          content: String(reader.result || '').slice(0, 24_000)
        };
        renderAll(true);
      };
      reader.readAsText(file);
      input.value = '';
    },

    clearAttachment() {
      state.attachment = null;
      renderAll(true);
    },

    async send(overrideText?: string) {
      if (state.streaming) return;
      const input = el('input') as HTMLTextAreaElement | null;
      const rawText = (overrideText ?? input?.value ?? '').trim();
      if (!rawText && !state.attachment) return;

      // Auto-capture simple "remember that ..." facts into this app's isolated memory
      const rememberMatch = rawText.match(/^remember(?:\s+that)?\s+(.+)/i);
      if (rememberMatch && rememberMatch[1] && state.settings.memoryEnabled) {
        const fact = rememberMatch[1].trim().slice(0, 300);
        if (fact && !state.memories.some(m => m.text.toLowerCase() === fact.toLowerCase())) {
          state.memories.unshift({ id: uid('mem'), text: fact, createdAt: Date.now() });
          state.memories = state.memories.slice(0, 40);
          persistMemories();
        }
      }

      const chat = ensureActiveChat();
      let finalContent = rawText;
      const attMeta = state.attachment ? { name: state.attachment.name, size: state.attachment.size } : undefined;
      if (state.attachment) {
        finalContent = `${rawText ? `${rawText}\n\n` : ''}Attached file (${state.attachment.name}):\n\`\`\`\n${state.attachment.content}\n\`\`\``;
      }

      const userMsg: AIMessage = {
        id: uid('msg'),
        role: 'user',
        content: finalContent,
        attachment: attMeta,
        createdAt: Date.now()
      };
      const assistantMsg: AIMessage = {
        id: uid('msg'),
        role: 'assistant',
        content: '',
        model: state.settings.model,
        createdAt: Date.now()
      };

      if (chat.messages.length === 0) {
        chat.title = (rawText || attMeta?.name || 'New chat').slice(0, 44);
      }
      chat.messages.push(userMsg, assistantMsg);
      chat.updatedAt = Date.now();
      state.attachment = null;
      if (input) input.value = '';
      persistChats();

      await runCompletion(chat, assistantMsg);
    },

    stop() {
      if (state.abortController) {
        state.abortController.abort();
        state.abortController = null;
      }
      state.streaming = false;
    },

    regenerate(msgId: string) {
      if (state.streaming) return;
      const chat = getActiveChat();
      if (!chat) return;
      const idx = chat.messages.findIndex(m => m.id === msgId);
      if (idx === -1) return;
      chat.messages = chat.messages.slice(0, idx);
      const assistantMsg: AIMessage = {
        id: uid('msg'),
        role: 'assistant',
        content: '',
        model: state.settings.model,
        createdAt: Date.now()
      };
      chat.messages.push(assistantMsg);
      persistChats();
      void runCompletion(chat, assistantMsg);
    },

    editMessage(msgId: string) {
      if (state.streaming) return;
      const chat = getActiveChat();
      if (!chat) return;
      const idx = chat.messages.findIndex(m => m.id === msgId);
      if (idx === -1) return;
      const msg = chat.messages[idx];
      chat.messages = chat.messages.slice(0, idx);
      persistChats();
      renderAll();
      const input = el('input') as HTMLTextAreaElement | null;
      if (input) {
        input.value = msg.content;
        input.focus();
      }
    },

    copyMessage(msgId: string) {
      const msg = getActiveChat()?.messages.find(m => m.id === msgId);
      if (msg) copyText(msg.content);
    },

    saveFromMessage(msgId: string) {
      const msg = getActiveChat()?.messages.find(m => m.id === msgId);
      if (!msg) return;
      const text = msg.content.trim().slice(0, 300);
      if (!text) return;
      state.memories.unshift({ id: uid('mem'), text, createdAt: Date.now() });
      state.memories = state.memories.slice(0, 40);
      persistMemories();
      this.openModal('memory');
    },

    onReasoningToggle(msgId: string, open: boolean) {
      if (open) state.expandedReasoning.add(msgId);
      else state.expandedReasoning.delete(msgId);
    },

    // Canvas / Artifacts
    toggleCanvas() {
      state.canvasOpen = !state.canvasOpen;
      state.canvasMode = state.canvasOpen;
      renderAll(true);
    },

    openCanvas(code: string, lang: string, title?: string) {
      state.canvasOpen = true;
      state.canvasMode = true;
      state.canvasCode = code;
      state.canvasLang = lang || 'text';
      state.canvasTitle = title || `canvas.${getExtensionForLanguage(lang)}`;
      state.canvasTab = canPreviewLanguage(state.canvasLang) ? 'preview' : 'code';
      renderAll(true);
    },

    openMessageInCanvas(msgId: string) {
      const msg = getActiveChat()?.messages.find(m => m.id === msgId);
      if (!msg) return;
      const block = extractLatestCodeBlock(msg.content);
      if (block) {
        this.openCanvas(block.code, block.lang, `artifact.${getExtensionForLanguage(block.lang)}`);
      } else {
        this.openCanvas(msg.content, 'markdown', 'draft.md');
      }
    },

    closeCanvas() {
      disposeActiveMashPreview();
      disposeActivePythonPreview();
      state.canvasOpen = false;
      state.canvasMode = false;
      renderAll(true);
    },

    reloadCanvasPreview() {
      if (isPythonLanguage(state.canvasLang) && activePythonPreview) {
        void activePythonPreview.run('auto');
        return;
      }
      syncPreviewIframe();
    },

    setCanvasTab(tab: 'code' | 'preview') {
      if (tab === 'preview' && !canPreviewLanguage(state.canvasLang)) return;
      state.canvasTab = tab;
      renderAll(true);
    },

    updateCanvasCode(val: string) {
      state.canvasCode = val;
    },

    copyCanvas() {
      copyText(state.canvasCode);
    },

    downloadCanvas() {
      const blob = new Blob([state.canvasCode], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = state.canvasTitle || `code.${getExtensionForLanguage(state.canvasLang)}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    reviseCanvas(instruction: string) {
      if (!state.canvasCode.trim()) return;
      const prompt = `${instruction}\n\nHere is the current ${state.canvasLang} code:\n\`\`\`${state.canvasLang}\n${state.canvasCode}\n\`\`\``;
      state.canvasMode = true;
      void this.send(prompt);
    },

    // Memory & Settings modals
    openModal(modal: 'settings' | 'memory') {
      state.modal = modal;
      renderAll(true);
    },

    closeModal() {
      state.modal = 'none';
      renderAll(true);
    },

    addMemory(text: string) {
      const clean = text.trim().slice(0, 300);
      if (!clean) return;
      state.memories.unshift({ id: uid('mem'), text: clean, createdAt: Date.now() });
      state.memories = state.memories.slice(0, 40);
      persistMemories();
      renderAll(true);
    },

    deleteMemory(memId: string) {
      state.memories = state.memories.filter(m => m.id !== memId);
      persistMemories();
      renderAll(true);
    },

    clearMemories() {
      state.memories = [];
      persistMemories();
      renderAll(true);
    },

    setMemoryEnabled(enabled: boolean) {
      state.settings.memoryEnabled = enabled;
      persistSettings();
    },

    setModelFilter(val: string) {
      state.modelFilter = val;
      const modal = document.querySelector(`#${rootId} .mai-modal-backdrop`);
      if (modal) {
        modal.outerHTML = renderModalHtml();
        const input = document.querySelector(`#${rootId} .mai-modal input[type="text"]`) as HTMLInputElement | null;
        if (input) {
          input.focus();
          input.setSelectionRange(val.length, val.length);
        }
        refreshIcons(document.querySelector(`#${rootId} .mai-modal`) as HTMLElement | null);
      }
    },

    selectModel(modelId: string) {
      state.settings.model = modelId;
      persistSettings();
      renderAll(true);
    },

    setSystemPrompt(val: string) {
      state.settings.systemPrompt = val;
      persistSettings();
    },

    setTemperature(val: number) {
      state.settings.temperature = Math.max(0, Math.min(2, val));
      persistSettings();
    },

    setMaxTokens(val: number) {
      state.settings.maxTokens = val;
      persistSettings();
    },

    toggleTheme() {
      state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
      persistSettings();
      renderAll(true);
    },

    exportChats() {
      const blob = new Blob(
        [JSON.stringify({ app: skin.id, exportedAt: new Date().toISOString(), chats: state.chats, memories: state.memories }, null, 2)],
        { type: 'application/json' }
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${skin.id}-chats.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },

    dismissBanner() {
      state.bannerError = null;
      renderAll(true);
    }
  };

  return {
    id: skin.id,
    name: skin.name,
    icon: skin.icon,
    width: skin.windowWidth,
    height: skin.windowHeight,

    render() {
      return `<div id="${rootId}" class="mai-root" data-skin="${skin.id}" data-theme="${state.settings.theme}"></div>`;
    },

    onMount() {
      (window as any)[ctrlName] = ctrl;
      renderAll();
      if (!state.modelsLoaded) {
        void loadModels();
      }
    },

    onClose() {
      disposeActiveMashPreview();
      disposeActivePythonPreview();
      ctrl.stop();
    }
  };
}
