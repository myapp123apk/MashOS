// MashOS System Clipboard History & Cross-App File Drop Bridge
import { userCloudSync, CLOUD_APP_STATE_EVENT } from './userCloudSync.ts';
import { filesystem } from './filesystem.ts';
import { notifications } from './notifications.ts';
import { escapeHTML, isSafeImageUrl, refreshIcons } from './utils.ts';

export interface ClipboardItem {
  id: string;
  kind: 'text' | 'code' | 'image';
  content: string;
  preview: string;
  pinned?: boolean;
  source?: string;
  timestamp: number;
}

const MAX_ITEMS = 40;
const MAX_ITEM_LENGTH = 24000;

class ClipboardManager {
  private items: ClipboardItem[] = [];
  private bound = false;
  private isOpen = false;
  private lastFocusedInput: HTMLInputElement | HTMLTextAreaElement | HTMLElement | null = null;
  private searchQuery = '';

  public init() {
    this.loadFromCloud();
    if (typeof window === 'undefined' || this.bound) return;
    this.bound = true;

    window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
      const appId = (ev as CustomEvent)?.detail?.appId;
      if (!appId || appId === 'clipboard_history') {
        this.loadFromCloud();
        if (this.isOpen) this.renderPopover();
      }
    });

    // Track last editable element so clicking a history item pastes cleanly into it
    document.addEventListener('focusin', (e) => {
      const el = e.target as HTMLElement | null;
      if (!el) return;
      if (el.closest('#mash-clipboard-popover')) return;
      if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable) {
        this.lastFocusedInput = el;
      }
    });

    // Capture copies and cuts automatically across the OS
    const captureSelection = (e: ClipboardEvent, source: string) => {
      try {
        const target = e.target as HTMLElement | null;
        if (target?.closest('#vault-app-root')) return; // never log vault secrets into clipboard history
        const dtText = e.clipboardData?.getData('text/plain');
        let text = dtText || window.getSelection()?.toString() || '';
        if (!text && target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
          const inp = target as HTMLInputElement | HTMLTextAreaElement;
          if (inp.type === 'password') return;
          const start = inp.selectionStart ?? 0;
          const end = inp.selectionEnd ?? 0;
          if (end > start) text = inp.value.slice(start, end);
        }
        if (text && text.trim()) {
          this.add(text, undefined, source);
        }
      } catch { /* ignore */ }
    };

    document.addEventListener('copy', (e) => captureSelection(e, 'copy'));
    document.addEventListener('cut', (e) => captureSelection(e, 'cut'));

    // Ctrl+Shift+V or Alt+V opens Clipboard History
    window.addEventListener('keydown', (e) => {
      if (typeof (window as any).isScreenLockedOrLogin === 'function' && (window as any).isScreenLockedOrLogin()) return;
      if ((e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'v') || (e.altKey && e.key.toLowerCase() === 'v')) {
        e.preventDefault();
        this.toggle();
      } else if (e.key === 'Escape' && this.isOpen) {
        this.close();
      }
    });

    // Close on outside click
    document.addEventListener('click', (e) => {
      if (!this.isOpen) return;
      const t = e.target as HTMLElement | null;
      if (!t?.closest('#mash-clipboard-popover') && !t?.closest('#tray-clipboard-btn')) {
        this.close();
      }
    });

    this.installCrossAppDropBridge();
  }

  private loadFromCloud() {
    const raw = userCloudSync.getAppState<{ items?: ClipboardItem[] }>('clipboard_history', {});
    this.items = Array.isArray(raw?.items) ? raw.items.slice(0, MAX_ITEMS) : [];
  }

  private persist() {
    userCloudSync.setAppState('clipboard_history', { items: this.items.slice(0, MAX_ITEMS) });
  }

  private detectKind(content: string): 'text' | 'code' | 'image' {
    if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(content.trim())) return 'image';
    if (/(function\s+\w+|const\s+\w+\s*=|import\s+.+from|<\/?[a-z]+[\s>]|=>\s*\{|\{\s*"[^"]+"\s*:)/i.test(content)) {
      return 'code';
    }
    return 'text';
  }

  public add(rawContent: string, explicitKind?: 'text' | 'code' | 'image', source = 'manual') {
    const content = rawContent.length > MAX_ITEM_LENGTH ? rawContent.slice(0, MAX_ITEM_LENGTH) : rawContent;
    if (!content.trim()) return;
    const kind = explicitKind || this.detectKind(content);
    // Do not store huge base64 images directly in synced state
    if (kind === 'image' && content.length > 18000) return;

    const existingIdx = this.items.findIndex((i) => i.content === content);
    if (existingIdx >= 0) {
      const existing = this.items[existingIdx];
      existing.timestamp = Date.now();
      this.items.splice(existingIdx, 1);
      this.items.unshift(existing);
    } else {
      this.items.unshift({
        id: `clip_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        kind,
        content,
        preview: kind === 'image' ? 'Image snapshot' : content.replace(/\s+/g, ' ').trim().slice(0, 140),
        pinned: false,
        source,
        timestamp: Date.now()
      });
    }

    // Preserve pinned items while enforcing MAX_ITEMS
    const pinned = this.items.filter((i) => i.pinned);
    const unpinned = this.items.filter((i) => !i.pinned).slice(0, Math.max(0, MAX_ITEMS - pinned.length));
    this.items = [...pinned, ...unpinned].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.timestamp - a.timestamp);
    this.persist();
    if (this.isOpen) this.renderPopover();
  }

  public getItems(): ClipboardItem[] {
    return [...this.items];
  }

  public togglePin(id: string) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    item.pinned = !item.pinned;
    this.items.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.timestamp - a.timestamp);
    this.persist();
    this.renderPopover();
  }

  public remove(id: string) {
    this.items = this.items.filter((i) => i.id !== id);
    this.persist();
    this.renderPopover();
  }

  public clearUnpinned() {
    this.items = this.items.filter((i) => i.pinned);
    this.persist();
    this.renderPopover();
  }

  public async pasteItem(id: string) {
    const item = this.items.find((i) => i.id === id);
    if (!item) return;
    try {
      await navigator.clipboard?.writeText(item.content);
    } catch { /* fallback still pastes directly */ }

    const target = this.lastFocusedInput;
    if (target && document.body.contains(target)) {
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
        const inp = target as HTMLInputElement | HTMLTextAreaElement;
        const start = inp.selectionStart ?? inp.value.length;
        const end = inp.selectionEnd ?? inp.value.length;
        inp.value = inp.value.slice(0, start) + item.content + inp.value.slice(end);
        inp.selectionStart = inp.selectionEnd = start + item.content.length;
        inp.focus();
        inp.dispatchEvent(new Event('input', { bubbles: true }));
      } else if (target.isContentEditable) {
        target.focus();
        document.execCommand('insertText', false, item.content);
        target.dispatchEvent(new Event('input', { bubbles: true }));
      }
      this.close();
      return;
    }

    notifications.add('Clipboard', 'Copied to clipboard.', 'success');
    this.close();
  }

  public async captureFromSystemClipboard() {
    try {
      const text = await navigator.clipboard?.readText();
      if (text && text.trim()) {
        this.add(text, undefined, 'clipboard');
        notifications.add('Clipboard', 'Captured current clipboard item.', 'success');
      } else {
        notifications.add('Clipboard', 'System clipboard is empty.', 'info');
      }
    } catch {
      notifications.add('Clipboard', 'Browser blocked clipboard read. Press Ctrl+C inside MashOS to capture.', 'warning');
    }
  }

  public toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  public open() {
    this.ensurePopover();
    const el = document.getElementById('mash-clipboard-popover');
    if (!el) return;
    this.isOpen = true;
    this.searchQuery = '';
    el.classList.remove('hidden');
    this.renderPopover();
    const inp = el.querySelector('#clip-search-input') as HTMLInputElement | null;
    setTimeout(() => inp?.focus(), 40);
  }

  public close() {
    this.isOpen = false;
    document.getElementById('mash-clipboard-popover')?.classList.add('hidden');
  }

  public setSearch(q: string) {
    this.searchQuery = q.toLowerCase();
    this.renderListOnly();
  }

  private ensurePopover() {
    if (document.getElementById('mash-clipboard-popover')) return;
    const pop = document.createElement('div');
    pop.id = 'mash-clipboard-popover';
    pop.className = 'hidden fixed top-14 right-3 z-[3200] w-80 sm:w-96 max-h-[75vh] glass-dark text-white rounded-2xl border border-white/15 shadow-2xl flex flex-col overflow-hidden animate-pop backdrop-blur-2xl';
    document.body.appendChild(pop);
  }

  private renderListOnly() {
    const listEl = document.getElementById('clip-items-list');
    if (!listEl) return;
    const filtered = this.items.filter((i) =>
      !this.searchQuery || i.content.toLowerCase().includes(this.searchQuery) || i.preview.toLowerCase().includes(this.searchQuery)
    );

    if (filtered.length === 0) {
      listEl.innerHTML = `
        <div class="py-10 text-center text-xs text-slate-400">
          ${this.searchQuery ? 'No clipboard matches.' : 'Nothing copied yet. Copy text or code anywhere in MashOS.'}
        </div>
      `;
      return;
    }

    listEl.innerHTML = filtered.map((item) => {
      const icon = item.kind === 'image' ? 'image' : item.kind === 'code' ? 'code-2' : 'align-left';
      const rel = new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      const safeItemId = escapeHTML(item.id);
      const safeImg = item.kind === 'image' && isSafeImageUrl(item.content) ? item.content : '';
      return `
        <div class="group p-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 transition flex items-start gap-2.5">
          <button type="button" data-clip-id="${safeItemId}" onclick="window.ClipboardMgr.pasteItem(this.dataset.clipId)" class="flex-1 text-left min-w-0 cursor-pointer">
            <div class="flex items-center gap-1.5 text-[10px] text-slate-400 mb-1">
              <i data-lucide="${icon}" class="w-3 h-3 text-sky-400 shrink-0"></i>
              <span class="uppercase font-mono">${escapeHTML(item.kind)}</span>
              <span>•</span>
              <span>${escapeHTML(rel)}</span>
              ${item.pinned ? '<span class="text-amber-400 font-semibold">Pinned</span>' : ''}
            </div>
            ${item.kind === 'image'
              ? (safeImg
                ? `<img src="${escapeHTML(safeImg)}" class="max-h-16 rounded-lg border border-white/10" alt="Clipboard image" />`
                : `<div class="text-xs text-rose-300 italic">Blocked unsafe image</div>`)
              : `<div class="text-xs text-slate-100 line-clamp-2 break-words ${item.kind === 'code' ? 'font-mono text-[11px] text-emerald-200' : ''}">${escapeHTML(item.preview)}</div>`
            }
          </button>
          <div class="flex flex-col gap-1 shrink-0">
            <button type="button" title="${item.pinned ? 'Unpin' : 'Pin'}" data-clip-id="${safeItemId}" onclick="window.ClipboardMgr.togglePin(this.dataset.clipId)"
              class="p-1 rounded-lg hover:bg-white/15 cursor-pointer ${item.pinned ? 'text-amber-400' : 'text-slate-400'}">
              <i data-lucide="pin" class="w-3 h-3"></i>
            </button>
            <button type="button" title="Delete" data-clip-id="${safeItemId}" onclick="window.ClipboardMgr.remove(this.dataset.clipId)"
              class="p-1 rounded-lg hover:bg-rose-500/25 text-slate-400 hover:text-rose-300 cursor-pointer">
              <i data-lucide="trash-2" class="w-3 h-3"></i>
            </button>
          </div>
        </div>
      `;
    }).join('');
    refreshIcons(listEl);
  }

  private renderPopover() {
    const pop = document.getElementById('mash-clipboard-popover');
    if (!pop) return;
    pop.innerHTML = `
      <div class="px-3.5 py-2.5 border-b border-white/10 flex items-center justify-between gap-2 bg-white/5">
        <div class="flex items-center gap-2">
          <i data-lucide="clipboard-list" class="w-4 h-4 text-sky-400"></i>
          <span class="text-xs font-bold tracking-tight">Clipboard History</span>
          <span class="text-[10px] font-mono text-slate-400">Ctrl+Shift+V</span>
        </div>
        <div class="flex items-center gap-1">
          <button type="button" onclick="window.ClipboardMgr.captureFromSystemClipboard()" title="Paste from OS clipboard"
            class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">Capture</button>
          <button type="button" onclick="window.ClipboardMgr.clearUnpinned()" title="Clear unpinned"
            class="px-2 py-1 rounded-lg bg-white/10 hover:bg-rose-500/30 text-[10px] cursor-pointer">Clear</button>
        </div>
      </div>
      <div class="p-2.5 border-b border-white/10">
        <input id="clip-search-input" type="text" placeholder="Filter history..." value="${escapeHTML(this.searchQuery)}"
          oninput="window.ClipboardMgr.setSearch(this.value)"
          class="w-full h-8 px-3 rounded-xl bg-white/10 border border-white/10 text-xs text-white placeholder-slate-400 outline-none focus:border-sky-400" />
      </div>
      <div id="clip-items-list" class="flex-1 overflow-y-auto p-2.5 space-y-2"></div>
    `;
    this.renderListOnly();
    refreshIcons(pop);
  }

  // Universal Cross-App Drag-and-Drop Bridge (Files -> Notes, Docs, Paint, Chat)
  private installCrossAppDropBridge() {
    let activeDropTarget: HTMLElement | null = null;

    const findAppDropContainer = (el: HTMLElement | null): { appId: string; el: HTMLElement } | null => {
      if (!el) return null;
      const noteEl = el.closest('#mash-edit-main') as HTMLElement | null;
      if (noteEl) return { appId: 'notes', el: noteEl };
      const docEl = el.closest('#mash-docs-main') as HTMLElement | null;
      if (docEl) return { appId: 'docs', el: docEl };
      const paintEl = el.closest('#win-body-paint') as HTMLElement | null;
      if (paintEl) return { appId: 'paint', el: paintEl };
      const chatEl = el.closest('#win-body-chat') as HTMLElement | null;
      if (chatEl) return { appId: 'chat', el: chatEl };
      return null;
    };

    const getDraggedPath = (dt: DataTransfer | null): string | null => {
      if (!dt) return null;
      const mashPath = dt.getData('application/x-mashos-path') || dt.getData('text/mashos-path');
      if (mashPath) return mashPath;
      const draggedGlobal = (window as any).__mashosDraggedFilePath;
      if (typeof draggedGlobal === 'string' && draggedGlobal.startsWith('Home')) return draggedGlobal;
      const plain = dt.getData('text/plain');
      if (plain && plain.startsWith('Home/')) return plain;
      return null;
    };

    document.addEventListener('dragover', (e) => {
      const target = findAppDropContainer(e.target as HTMLElement | null);
      if (!target) return;
      const hasFile = e.dataTransfer?.types?.includes('application/x-mashos-path')
        || e.dataTransfer?.types?.includes('text/plain')
        || !!(window as any).__mashosDraggedFilePath;
      if (!hasFile) return;

      e.preventDefault();
      if (activeDropTarget && activeDropTarget !== target.el) {
        activeDropTarget.style.outline = '';
      }
      target.el.style.outline = '2px dashed #38bdf8';
      target.el.style.outlineOffset = '-4px';
      activeDropTarget = target.el;
    });

    document.addEventListener('dragleave', (e) => {
      if (!activeDropTarget) return;
      if (!activeDropTarget.contains(e.relatedTarget as Node | null)) {
        activeDropTarget.style.outline = '';
        activeDropTarget = null;
      }
    });

    document.addEventListener('drop', (e) => {
      if (activeDropTarget) {
        activeDropTarget.style.outline = '';
        activeDropTarget = null;
      }
      const target = findAppDropContainer(e.target as HTMLElement | null);
      if (!target) return;
      const filePath = getDraggedPath(e.dataTransfer);
      if (!filePath) return;

      const node = filesystem.getNode(filePath);
      if (!node || node.type !== 'file') return;

      e.preventDefault();
      e.stopPropagation();

      if (target.appId === 'notes') {
        const ctrl = (window as any).MashEditCtrl;
        if (ctrl?.loadNote) {
          ctrl.loadNote(node.name, node.content || '', filePath);
          notifications.add('Cross-App Drop', `Opened ${node.name} in Notes.`, 'success');
        }
      } else if (target.appId === 'docs') {
        const editor = document.getElementById('doc-editor');
        const titleInput = document.getElementById('doc-title-input') as HTMLInputElement | null;
        if (editor) {
          if (/\.(png|jpg|jpeg|webp|gif|bmp|avif)$/i.test(node.name) && node.content && isSafeImageUrl(node.content)) {
            const p = document.createElement('p');
            const img = document.createElement('img');
            img.src = node.content;
            img.alt = node.name;
            img.style.maxWidth = '100%';
            img.style.borderRadius = '8px';
            p.appendChild(img);
            editor.appendChild(p);
          } else {
            const safeText = escapeHTML(node.content || '').replace(/\n/g, '<br/>');
            editor.insertAdjacentHTML('beforeend', `<p>${safeText}</p>`);
          }
          if (titleInput && !titleInput.value.trim()) titleInput.value = node.name.replace(/\.[^/.]+$/, '');
          (window as any).MashDocsCtrl?.onContentChange?.();
          notifications.add('Cross-App Drop', `Inserted ${node.name} into Docs.`, 'success');
        }
      } else if (target.appId === 'paint') {
        if (/\.(png|jpg|jpeg|webp|gif|bmp|avif)$/i.test(node.name) && node.content && isSafeImageUrl(node.content)) {
          const canvas = target.el.querySelector('canvas') as HTMLCanvasElement | null;
          if (canvas) {
            const ctx = canvas.getContext('2d');
            const img = new Image();
            img.onload = () => {
              ctx?.drawImage(img, 0, 0, Math.min(canvas.width, img.width), Math.min(canvas.height, img.height));
              notifications.add('Cross-App Drop', `Placed ${node.name} onto Paint canvas.`, 'success');
            };
            img.src = node.content;
          }
        }
      } else if (target.appId === 'chat') {
        const chatInput = target.el.querySelector('input[type="text"], textarea') as HTMLInputElement | HTMLTextAreaElement | null;
        if (chatInput) {
          const snippet = node.content?.startsWith('data:') ? `[Shared file: ${node.name}]` : `📄 ${node.name}:\n${(node.content || '').slice(0, 600)}`;
          chatInput.value = chatInput.value ? `${chatInput.value}\n${snippet}` : snippet;
          chatInput.focus();
          chatInput.dispatchEvent(new Event('input', { bubbles: true }));
          notifications.add('Cross-App Drop', `Drafted ${node.name} in Chat.`, 'success');
        }
      }
    });
  }
}

export const clipboardManager = new ClipboardManager();
