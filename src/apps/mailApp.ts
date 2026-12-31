// MashOS Mail — Professional Gmail Client Application
// Zero AI branding, zero mock data, zero stored OAuth tokens.
// HTML email bodies render strictly inside sandboxed iframes (sandbox="", referrerpolicy="no-referrer").

import { MASHOS_MAIL_CHANGED_EVENT, mailService } from '../core/mail/mailService.ts';
import type {
  MailAttachmentUpload,
  MailComposePayload,
  MailFolderId,
  MailMessageDetail,
  MailMessageSummary
} from '../core/mail/types.ts';
import { filesystem } from '../core/filesystem.ts';
import { osAlert, osConfirm, osPrompt } from '../core/osDialog.ts';
import type { AppDefinition, VNode } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

const MAX_ATTACHMENTS = 8;
const MAX_TOTAL_ATTACHMENT_BYTES = 10 * 1024 * 1024; // 10 MB

interface ComposeState {
  open: boolean;
  mode: 'new' | 'reply' | 'replyAll' | 'forward' | 'draft';
  draftId?: string;
  to: string;
  cc: string;
  bcc: string;
  showCcBcc: boolean;
  subject: string;
  htmlBody: string;
  threadId?: string;
  inReplyTo?: string;
  references?: string;
  attachments: MailAttachmentUpload[];
  dirty: boolean;
  sending: boolean;
  savingDraft: boolean;
  error: string | null;
}

const FOLDER_META: Array<{ id: MailFolderId; label: string; icon: string }> = [
  { id: 'inbox', label: 'Inbox', icon: 'inbox' },
  { id: 'starred', label: 'Starred', icon: 'star' },
  { id: 'sent', label: 'Sent', icon: 'send' },
  { id: 'drafts', label: 'Drafts', icon: 'file-edit' },
  { id: 'archive', label: 'Archive', icon: 'archive' },
  { id: 'spam', label: 'Spam', icon: 'shield-alert' },
  { id: 'trash', label: 'Trash', icon: 'trash-2' },
  { id: 'all', label: 'All Mail', icon: 'mails' }
];

const AVATAR_COLORS = [
  'bg-blue-600',
  'bg-emerald-600',
  'bg-indigo-600',
  'bg-amber-600',
  'bg-rose-600',
  'bg-cyan-600',
  'bg-teal-600',
  'bg-slate-600'
];

function getAvatarColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function getInitials(nameOrEmail: string): string {
  const clean = (nameOrEmail || '?').replace(/<.*?>/g, '').trim();
  const parts = clean.split(/[\s.@_-]+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function formatListDate(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '';
  const d = new Date(ms);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) {
    return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }
  if (d.getFullYear() === now.getFullYear()) {
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  }
  return d.toLocaleDateString([], { year: '2-digit', month: 'numeric', day: 'numeric' });
}

function formatFullDate(ms: number, headerFallback?: string): string {
  if (ms && Number.isFinite(ms)) {
    return new Date(ms).toLocaleString([], {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
  }
  return headerFallback || '';
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function formatRelativeSync(ms: number): string {
  if (!ms) return 'Not synced yet';
  const diffSec = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (diffSec < 10) return 'Just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function htmlToPlainText(html: string): string {
  if (!html) return '';
  const prepared = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n');
  if (typeof DOMParser !== 'undefined') {
    const doc = new DOMParser().parseFromString(prepared, 'text/html');
    doc.querySelectorAll('script, style, noscript, template').forEach((el) => el.remove());
    return (doc.body?.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  }
  return prepared.replace(/<[^>]*>/g, '').replace(/\n{3,}/g, '\n\n').trim();
}

function plainTextToHtml(text: string): string {
  return escapeHTML(text || '').replace(/\r?\n/g, '<br>');
}

function encodeUtf8ToBase64(text: string): { base64: string; byteLength: number } {
  const bytes = new TextEncoder().encode(text || '');
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return { base64: btoa(binary), byteLength: bytes.byteLength };
}

function estimateBase64Bytes(b64: string): number {
  const clean = b64.replace(/\s+/g, '');
  if (!clean) return 0;
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  return Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
}

function sanitizeEditableHtml(raw: string): string {
  if (!raw) return '';
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(raw, 'text/html');
    const allowedTags = new Set([
      'a', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'br', 'p', 'div',
      'span', 'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'h1', 'h2', 'h3', 'h4', 'hr'
    ]);
    const walk = (node: Node) => {
      const children = Array.from(node.childNodes);
      for (const child of children) {
        if (child.nodeType === Node.ELEMENT_NODE) {
          const el = child as HTMLElement;
          const tag = el.tagName.toLowerCase();
          if (['script', 'style', 'iframe', 'object', 'embed', 'svg', 'math', 'form', 'input', 'button', 'textarea', 'select'].includes(tag)) {
            el.remove();
            continue;
          }
          if (!allowedTags.has(tag)) {
            walk(el);
            const parent = el.parentNode;
            if (parent) {
              while (el.firstChild) parent.insertBefore(el.firstChild, el);
              el.remove();
            }
            continue;
          }
          for (const attr of Array.from(el.attributes)) {
            const name = attr.name.toLowerCase();
            if (tag === 'a' && name === 'href') {
              const val = attr.value.trim();
              if (!/^https?:\/\//i.test(val) && !/^mailto:/i.test(val)) {
                el.removeAttribute(attr.name);
              }
            } else if (tag === 'blockquote' && name === 'style') {
              // preserve subtle quote styling only
              el.setAttribute('style', 'margin:8px 0 0;padding-left:10px;border-left:2px solid #cbd5e1;color:#475569;');
            } else {
              el.removeAttribute(attr.name);
            }
          }
          walk(el);
        }
      }
    };
    walk(doc.body);
    return doc.body.innerHTML;
  } catch {
    return plainTextToHtml(htmlToPlainText(raw));
  }
}

function buildSafeEmailSrcdoc(html: string): string {
  const safeFallbackStyle = `
    <style>
      :root { color-scheme: light; }
      html, body {
        margin: 0;
        padding: 16px 20px;
        background: #ffffff;
        color: #111827;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-size: 14px;
        line-height: 1.55;
        word-break: break-word;
        overflow-wrap: anywhere;
      }
      img { max-width: 100%; height: auto; }
      pre, code { white-space: pre-wrap; word-break: break-word; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      table { max-width: 100% !important; border-collapse: collapse; }
      blockquote { margin: 12px 0; padding-left: 12px; border-left: 3px solid #cbd5e1; color: #475569; }
      a { color: #2563eb; }
    </style>
  `;
  const cspMeta = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data: cid:; style-src 'unsafe-inline' https:; font-src https: data:;">`;
  if (/<html[\s>]/i.test(html)) {
    return html.replace(/<head([^>]*)>/i, `<head$1>${cspMeta}${safeFallbackStyle}`);
  }
  return `<!DOCTYPE html><html><head><meta charset="utf-8">${cspMeta}${safeFallbackStyle}</head><body>${html}</body></html>`;
}

function extractEmailList(raw: string): string[] {
  if (!raw) return [];
  const matches = raw.match(/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g);
  return matches ? Array.from(new Set(matches.map((m) => m.toLowerCase()))) : [];
}

function normalizeReplySubject(subject: string, prefix: 'Re' | 'Fwd'): string {
  const s = (subject || '').trim();
  const re = new RegExp(`^${prefix}:\\s*`, 'i');
  if (re.test(s)) return s;
  return `${prefix}: ${s || '(no subject)'}`;
}

function googleGsiButtonHtml(label: string, onClickExpr: string, disabled = false): string {
  return `
    <button type="button" onclick="${onClickExpr}" ${disabled ? 'disabled' : ''}
      class="inline-flex items-center justify-center gap-3 h-10 px-5 rounded-full bg-white text-[#1f1f1f] border border-[#747775]/40 hover:bg-[#f8f9fa] active:bg-[#e8eaed] font-medium text-sm shadow-sm transition cursor-pointer disabled:opacity-60 disabled:cursor-wait select-none">
      <svg version="1.1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" class="w-[18px] h-[18px] shrink-0" aria-hidden="true">
        <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"></path>
        <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"></path>
        <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"></path>
        <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"></path>
      </svg>
      <span>${escapeHTML(label)}</span>
    </button>
  `;
}

const SVG_STAR_OUTLINE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
const SVG_STAR_FILLED = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3.5 h-3.5 pointer-events-none"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>`;
const SVG_PAPERCLIP = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" class="w-3 h-3 text-slate-400 shrink-0 pointer-events-none"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>`;

class MashMailController {
  private root: HTMLElement | null = null;
  private mounted = false;
  private accountMenuOpen = false;
  private labelMenuOpen = false;
  private attachMenuOpen = false;
  private mashPickerOpen = false;
  private mashPickerPath = 'Home/Desktop';
  private mashPickerSelected = new Set<string>();
  private mashPickerBusy = false;
  private mashPickerError: string | null = null;
  private plainTextMode = false;
  private expandedMessageIds = new Set<string>();
  private searchDraft = '';
  private listener: (() => void) | null = null;
  private docClickListener: ((e: MouseEvent) => void) | null = null;
  private compose: ComposeState = this.createEmptyCompose();
  private bodySrcdocCache = new Map<string, string>();
  private renderedIframeSrcdoc = new Map<string, string>();
  private workspaceMode: 'none' | 'welcome' | 'workspace' = 'none';
  private outsideCloseBound = false;
  private slotSigs = {
    welcome: '',
    headerActions: '',
    searchClear: '',
    banners: '',
    sidebar: '',
    listHeader: '',
    bulkBar: '',
    listRows: '',
    reader: ''
  };
  private lastPrefetchedId = '';

  private createEmptyCompose(): ComposeState {
    return {
      open: false,
      mode: 'new',
      to: '',
      cc: '',
      bcc: '',
      showCcBcc: false,
      subject: '',
      htmlBody: '',
      attachments: [],
      dirty: false,
      sending: false,
      savingDraft: false,
      error: null
    };
  }

  public mount() {
    this.root = document.getElementById('mash-mail-root');
    if (!this.root) return;
    this.mounted = true;
    mailService.init();
    this.searchDraft = mailService.searchQuery;

    if (!this.listener) {
      this.listener = () => {
        if (!this.mounted) return;
        this.render();
      };
      window.addEventListener(MASHOS_MAIL_CHANGED_EVENT, this.listener);
    }

    if (!this.outsideCloseBound) {
      this.outsideCloseBound = true;
      this.docClickListener = (e: MouseEvent) => {
        const target = e.target as HTMLElement | null;
        if (!target) return;
        if (this.accountMenuOpen && !target.closest('#mash-mail-account-wrap')) {
          this.accountMenuOpen = false;
          this.updateAccountMenuSlot();
        }
        if (this.labelMenuOpen && !target.closest('#mash-mail-label-wrap')) {
          this.labelMenuOpen = false;
          this.updateLabelMenuSlot();
        }
        if (this.attachMenuOpen && !target.closest('#mash-mail-attach-wrap')) {
          this.attachMenuOpen = false;
          this.updateAttachMenuSlot();
        }
      };
      document.addEventListener('click', this.docClickListener);
    }

    this.ensureSlots();
    this.render();
    this.renderComposer();
    this.renderPicker();

    const active = mailService.getActiveAccount();
    if (active?.connectedInSession && mailService.messages.length === 0 && !mailService.loadingList && !mailService.syncing) {
      void mailService.refreshMailbox(false);
    }
  }

  public unmount() {
    this.mounted = false;
    this.root = null;
    this.workspaceMode = 'none';
    this.renderedIframeSrcdoc.clear();
    this.resetSlotSigs();
    if (this.listener) {
      window.removeEventListener(MASHOS_MAIL_CHANGED_EVENT, this.listener);
      this.listener = null;
    }
    if (this.docClickListener) {
      document.removeEventListener('click', this.docClickListener);
      this.docClickListener = null;
      this.outsideCloseBound = false;
    }
    this.accountMenuOpen = false;
    this.labelMenuOpen = false;
    this.attachMenuOpen = false;
    this.mashPickerOpen = false;
  }

  private ensureSlots() {
    if (!this.root) return;
    if (!this.root.querySelector('#mash-mail-workspace-slot')) {
      this.root.innerHTML =
        `<div id="mash-mail-workspace-slot" class="h-full w-full overflow-hidden"></div>` +
        `<div id="mash-mail-composer-slot"></div>` +
        `<div id="mash-mail-picker-slot"></div>`;
    }
  }

  private syncComposerFromDom() {
    if (!this.compose.open) return;
    const toEl = document.getElementById('mail-compose-to') as HTMLInputElement | null;
    const ccEl = document.getElementById('mail-compose-cc') as HTMLInputElement | null;
    const bccEl = document.getElementById('mail-compose-bcc') as HTMLInputElement | null;
    const subEl = document.getElementById('mail-compose-subject') as HTMLInputElement | null;
    const editorEl = document.getElementById('mail-compose-editor') as HTMLElement | null;
    if (toEl) this.compose.to = toEl.value;
    if (ccEl) this.compose.cc = ccEl.value;
    if (bccEl) this.compose.bcc = bccEl.value;
    if (subEl) this.compose.subject = subEl.value;
    if (editorEl) this.compose.htmlBody = editorEl.innerHTML;
  }

  private updateAccountMenuSlot() {
    const slot = document.getElementById('mash-mail-account-menu-slot');
    if (!slot) return;
    slot.innerHTML = this.accountMenuOpen ? this.renderAccountMenu() : '';
    if (this.accountMenuOpen) refreshIcons(slot);
  }

  private updateLabelMenuSlot() {
    const slot = document.getElementById('mash-mail-label-menu-slot');
    if (!slot) return;
    slot.innerHTML = this.labelMenuOpen ? this.renderLabelMenuDropdown() : '';
    if (this.labelMenuOpen) refreshIcons(slot);
  }

  private updateAttachMenuSlot() {
    const slot = document.getElementById('mash-mail-attach-menu-slot');
    if (!slot) return;
    slot.innerHTML = this.attachMenuOpen ? this.renderAttachMenuDropdown() : '';
    if (this.attachMenuOpen) refreshIcons(slot);
  }

  private renderComposer() {
    if (!this.root) return;
    this.ensureSlots();
    const slot = this.root.querySelector('#mash-mail-composer-slot') as HTMLElement | null;
    if (!slot) return;
    slot.innerHTML = this.renderComposerModal();
    if (this.compose.open) {
      refreshIcons(slot);
    }
  }

  private renderPicker() {
    if (!this.root) return;
    this.ensureSlots();
    const slot = this.root.querySelector('#mash-mail-picker-slot') as HTMLElement | null;
    if (!slot) return;
    slot.innerHTML = this.renderMashFilePickerModal();
    if (this.mashPickerOpen) {
      refreshIcons(slot);
    }
  }

  private resetSlotSigs() {
    this.slotSigs = {
      welcome: '',
      headerActions: '',
      searchClear: '',
      banners: '',
      sidebar: '',
      listHeader: '',
      bulkBar: '',
      listRows: '',
      reader: ''
    };
  }

  private render() {
    if (!this.root) return;
    this.ensureSlots();

    const workspaceSlot = this.root.querySelector('#mash-mail-workspace-slot') as HTMLElement | null;
    if (!workspaceSlot) return;

    const activeAccount = mailService.getActiveAccount();
    if (!activeAccount) {
      const welcomeSig = `${mailService.isOAuthConfigured()}|${mailService.connecting}|${mailService.error || ''}`;
      if (this.workspaceMode !== 'welcome' || this.slotSigs.welcome !== welcomeSig) {
        this.workspaceMode = 'welcome';
        this.resetSlotSigs();
        this.slotSigs.welcome = welcomeSig;
        this.renderedIframeSrcdoc.clear();
        this.bodySrcdocCache.clear();
        workspaceSlot.innerHTML = this.renderWelcomeView();
        refreshIcons(workspaceSlot);
      }
      if (this.compose.open) {
        this.compose = this.createEmptyCompose();
        this.renderComposer();
      }
      if (this.mashPickerOpen) {
        this.mashPickerOpen = false;
        this.renderPicker();
      }
      return;
    }

    if (this.workspaceMode !== 'workspace' || !workspaceSlot.querySelector('#mail-list-rows-slot')) {
      this.workspaceMode = 'workspace';
      this.resetSlotSigs();
      this.renderedIframeSrcdoc.clear();
      this.bodySrcdocCache.clear();
      workspaceSlot.innerHTML = this.renderWorkspaceShell();
      const searchInput = document.getElementById('mash-mail-search-input') as HTMLInputElement | null;
      if (searchInput) searchInput.value = this.searchDraft;
      refreshIcons(workspaceSlot);
    }

    this.updateSearchClearSlot();
    this.updateHeaderActionsSlot();
    this.updateBannersSlot();
    this.updateSidebarSlot();
    this.updateListHeaderSlot();
    this.updateBulkBarSlot();
    this.updateListRowsSlot();
    this.updateReaderSlot();
  }

  private renderWorkspaceShell(): string {
    return `
      <div class="h-full w-full flex flex-col bg-slate-950 text-slate-100 select-none overflow-hidden text-xs">
        <header class="h-13 shrink-0 px-3 flex items-center gap-2.5 border-b border-white/10 bg-slate-900/90">
          <button type="button" onclick="window.MashMailCtrl.openComposeNew()"
            class="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-medium text-xs shadow-sm transition cursor-pointer shrink-0">
            <i data-lucide="pen-square" class="w-3.5 h-3.5"></i>
            <span>Compose</span>
          </button>

          <form onsubmit="window.MashMailCtrl.submitSearch(event)" class="flex-1 max-w-xl flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/5 border border-white/10 focus-within:border-blue-500/70 transition">
            <i data-lucide="search" class="w-3.5 h-3.5 text-slate-400 shrink-0"></i>
            <input id="mash-mail-search-input" type="text" value="${escapeHTML(this.searchDraft)}"
              oninput="window.MashMailCtrl.onSearchInput(this.value)"
              placeholder="Search mail (e.g. from:alice has:attachment is:unread)"
              class="flex-1 bg-transparent text-xs text-white placeholder-slate-400 outline-none min-w-0" autocomplete="off" />
            <span id="mail-search-clear-slot"></span>
          </form>

          <div id="mail-header-actions-slot" class="flex items-center gap-1.5 shrink-0"></div>
        </header>

        <div id="mail-banners-slot"></div>

        <div class="flex-1 min-h-0 flex overflow-hidden">
          <aside id="mail-sidebar-slot" class="w-48 shrink-0 border-r border-white/10 bg-slate-900/50 flex flex-col overflow-y-auto p-2 gap-4"></aside>

          <section class="w-[340px] lg:w-[370px] shrink-0 border-r border-white/10 flex flex-col min-h-0 bg-slate-950/60">
            <div id="mail-list-header-slot" class="h-10 shrink-0 px-3 border-b border-white/10 flex items-center justify-between gap-2 bg-slate-900/40"></div>
            <div id="mail-bulk-bar-slot"></div>
            <div id="mail-list-rows-slot" class="flex-1 overflow-y-auto divide-y divide-white/5"></div>
          </section>

          <main id="mail-reader-slot" class="flex-1 min-w-0 flex flex-col min-h-0 bg-slate-950 overflow-hidden"></main>
        </div>
      </div>
    `;
  }

  private updateSearchClearSlot() {
    const slot = document.getElementById('mail-search-clear-slot');
    if (!slot) return;
    const hasSearch = Boolean(this.searchDraft || mailService.searchQuery);
    const sig = hasSearch ? '1' : '0';
    if (this.slotSigs.searchClear === sig) return;
    this.slotSigs.searchClear = sig;
    slot.innerHTML = hasSearch
      ? `<button type="button" onclick="window.MashMailCtrl.clearSearch()" title="Clear search" class="w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer">✕</button>`
      : '';
  }

  private updateHeaderActionsSlot() {
    const active = mailService.getActiveAccount();
    const slot = document.getElementById('mail-header-actions-slot');
    if (!slot || !active) return;
    const syncLabel = formatRelativeSync(mailService.lastSyncedAt);
    const sig = `${active.id}|${active.email}|${active.displayName}|${active.connectedInSession}|${mailService.syncing}|${mailService.pollingEnabled}|${syncLabel}|${this.accountMenuOpen}`;
    if (this.slotSigs.headerActions === sig) return;
    this.slotSigs.headerActions = sig;
    slot.innerHTML = this.renderHeaderActionsHtml(syncLabel);
    refreshIcons(slot);
  }

  private updateBannersSlot() {
    const active = mailService.getActiveAccount();
    const slot = document.getElementById('mail-banners-slot');
    if (!slot || !active) return;
    const sig = `${active.id}|${mailService.needsReconnect}|${mailService.connecting}|${mailService.error || ''}|${mailService.syncNotice || ''}`;
    if (this.slotSigs.banners === sig) return;
    this.slotSigs.banners = sig;
    slot.innerHTML = this.renderBannersHtml();
    if (sig !== `${active.id}|false|false||`) {
      refreshIcons(slot);
    }
  }

  private updateSidebarSlot() {
    const slot = document.getElementById('mail-sidebar-slot');
    if (!slot) return;
    const unreadInbox = mailService.getInboxUnreadCount();
    const userLabels = mailService.labels.filter((l) => l.type === 'user').sort((a, b) => a.name.localeCompare(b.name));
    const sig = `${mailService.currentFolder}|${unreadInbox}|${mailService.draftCount}|${userLabels.map((l) => `${l.id}:${l.name}`).join(',')}`;
    if (this.slotSigs.sidebar === sig) return;
    this.slotSigs.sidebar = sig;
    slot.innerHTML = this.renderSidebarHtml(unreadInbox, userLabels);
    refreshIcons(slot);
  }

  private updateListHeaderSlot() {
    const slot = document.getElementById('mail-list-header-slot');
    if (!slot) return;
    const title = this.getCurrentFolderTitle();
    const allSelected = mailService.messages.length > 0 && mailService.selectedIds.size === mailService.messages.length;
    const sig = `${title}|${mailService.searchQuery}|${mailService.messages.length}|${allSelected}`;
    if (this.slotSigs.listHeader === sig) return;
    this.slotSigs.listHeader = sig;
    slot.innerHTML = `
      <div class="flex items-center gap-2 min-w-0">
        <input type="checkbox" ${allSelected ? 'checked' : ''}
          onchange="window.MashMailCtrl.toggleSelectAll()"
          aria-label="Select all messages"
          class="w-3.5 h-3.5 rounded accent-blue-600 cursor-pointer" />
        <span class="font-semibold text-white truncate">${escapeHTML(title)}</span>
        ${mailService.searchQuery ? `<span class="text-[10px] text-blue-300 truncate">· search</span>` : ''}
      </div>
      <span class="text-[11px] text-slate-400 tabular-nums shrink-0">${mailService.messages.length}</span>
    `;
  }

  private updateBulkBarSlot() {
    const slot = document.getElementById('mail-bulk-bar-slot');
    if (!slot) return;
    const count = mailService.selectedIds.size;
    const sig = String(count);
    if (this.slotSigs.bulkBar === sig) return;
    this.slotSigs.bulkBar = sig;
    slot.innerHTML = count > 0 ? this.renderBulkActionBar() : '';
    if (count > 0) refreshIcons(slot);
  }

  private updateListRowsSlot() {
    const slot = document.getElementById('mail-list-rows-slot');
    if (!slot) return;
    // Key excludes selectedMessageId and selectedIds so selecting/checking updates DOM in place in <0.2ms
    const rowsSig = mailService.messages.length === 0
      ? `empty:${mailService.needsReconnect}:${mailService.loadingList}:${mailService.currentFolder}:${mailService.searchQuery}`
      : `${mailService.messages.map((m) => `${m.id}:${m.isUnread ? 1 : 0}:${m.isStarred ? 1 : 0}:${m.hasAttachments ? 1 : 0}:${m.isDraft ? 1 : 0}`).join('|')}|${mailService.nextPageToken || ''}|${mailService.loadingMore}`;

    if (this.slotSigs.listRows !== rowsSig) {
      this.slotSigs.listRows = rowsSig;
      const prevScroll = slot.scrollTop;
      slot.innerHTML = this.renderMessageListContent();
      slot.scrollTop = prevScroll;
      if (mailService.messages.length === 0) {
        refreshIcons(slot);
      }
      return;
    }

    // Fast in-place patch for active selection & checkboxes without rebuilding rows
    const selectedId = mailService.selectedMessageId;
    const selectedSet = mailService.selectedIds;
    const unreadMap = new Map<string, boolean>();
    for (const m of mailService.messages) unreadMap.set(m.id, m.isUnread);

    slot.querySelectorAll<HTMLElement>('[data-mail-row]').forEach((rowEl) => {
      const id = rowEl.dataset.mailRow || '';
      const isSelected = id === selectedId;
      const isUnread = unreadMap.get(id) ?? false;
      rowEl.classList.toggle('bg-blue-600/15', isSelected);
      rowEl.classList.toggle('border-blue-500', isSelected);
      rowEl.classList.toggle('bg-white/[0.04]', !isSelected && isUnread);
      rowEl.classList.toggle('border-blue-400', !isSelected && isUnread);
      rowEl.classList.toggle('border-transparent', !isSelected && !isUnread);
      const cb = rowEl.querySelector<HTMLInputElement>('input[type="checkbox"]');
      if (cb) cb.checked = selectedSet.has(id);
    });
  }

  private updateReaderSlot() {
    const slot = document.getElementById('mail-reader-slot');
    if (!slot) return;
    const thread = mailService.selectedThread;
    const threadSig = thread
      ? `${thread.id}:${thread.messages.map((m) => `${m.id}:${m.isStarred ? 1 : 0}:${m.isUnread ? 1 : 0}:${m.labelIds.join(',')}`).join(';')}`
      : 'none';
    const sig = `${mailService.loadingThread}|${threadSig}|${mailService.selectedDraftId || ''}|${this.plainTextMode}|${Array.from(this.expandedMessageIds).sort().join(',')}|${mailService.labels.length}|${this.labelMenuOpen}`;
    if (this.slotSigs.reader === sig) return;
    this.slotSigs.reader = sig;

    const preservedIframes = new Map<string, HTMLIFrameElement>();
    slot.querySelectorAll('iframe[id^="mail-iframe-"]').forEach((node) => {
      const iframe = node as HTMLIFrameElement;
      if (iframe.id && this.renderedIframeSrcdoc.has(iframe.id)) {
        preservedIframes.set(iframe.id, iframe);
      }
    });

    this.bodySrcdocCache.clear();
    slot.innerHTML = this.renderReaderPane();

    const nextRendered = new Map<string, string>();
    this.bodySrcdocCache.forEach((srcdoc, id) => {
      const placeholder = slot.querySelector(`#${id}`) as HTMLIFrameElement | null;
      if (!placeholder) return;
      const prevIframe = preservedIframes.get(id);
      if (prevIframe && this.renderedIframeSrcdoc.get(id) === srcdoc) {
        prevIframe.className = placeholder.className;
        placeholder.replaceWith(prevIframe);
        nextRendered.set(id, srcdoc);
      } else {
        placeholder.srcdoc = srcdoc;
        nextRendered.set(id, srcdoc);
      }
    });
    this.renderedIframeSrcdoc = nextRendered;
    refreshIcons(slot);
  }

  private renderWelcomeView(): string {
    const oauthReady = mailService.isOAuthConfigured();

    return `
      <div class="h-full w-full flex flex-col items-center justify-center bg-slate-950 text-slate-100 p-6 overflow-y-auto select-none">
        <div class="w-full max-w-md space-y-6">
          <div class="flex flex-col items-center text-center space-y-3">
            <div class="w-14 h-14 rounded-2xl bg-blue-600 flex items-center justify-center shadow-lg">
              <i data-lucide="mail" class="w-7 h-7 text-white"></i>
            </div>
            <div>
              <h1 class="text-2xl font-semibold tracking-tight text-white">Mail</h1>
              <p class="text-sm text-slate-400 mt-1 max-w-sm">
                Sign in with your Gmail account to read, send, and organize email.
              </p>
            </div>
          </div>

          ${mailService.error ? `
            <div class="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-200 text-xs flex items-start gap-2.5">
              <i data-lucide="alert-circle" class="w-4 h-4 shrink-0 mt-0.5 text-rose-400"></i>
              <div class="flex-1">${escapeHTML(mailService.error)}</div>
              <button type="button" onclick="window.MashMailCtrl.clearError()" class="text-rose-300 hover:text-white cursor-pointer">✕</button>
            </div>
          ` : ''}

          <div class="rounded-2xl bg-slate-900/80 border border-white/10 p-6 shadow-xl">
            <div class="flex flex-col items-center gap-3 text-center">
              ${oauthReady
                ? googleGsiButtonHtml(
                    mailService.connecting ? 'Connecting...' : 'Sign in with Google',
                    'window.MashMailCtrl.connectGmail()',
                    mailService.connecting
                  )
                : `<div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs">Google sign-in is currently unavailable.</div>`
              }
              <p class="text-[11px] text-slate-400 max-w-xs leading-relaxed">
                Mail never asks for your Gmail password.
              </p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderHeaderActionsHtml(syncLabel: string): string {
    const active = mailService.getActiveAccount()!;
    return `
      <button type="button" onclick="window.MashMailCtrl.refresh()" title="Sync inbox (${escapeHTML(syncLabel)})"
        class="h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-1.5 text-slate-200 transition cursor-pointer">
        <i data-lucide="refresh-cw" class="w-3.5 h-3.5 ${mailService.syncing ? 'animate-spin text-blue-400' : ''}"></i>
        <span class="hidden md:inline text-[11px] text-slate-300 tabular-nums">${escapeHTML(syncLabel)}</span>
      </button>

      <button type="button" onclick="window.MashMailCtrl.togglePolling()"
        title="${mailService.pollingEnabled ? 'Background sync every 60s (On)' : 'Background sync paused (Off)'}"
        class="h-8 w-8 rounded-lg border flex items-center justify-center transition cursor-pointer ${
          mailService.pollingEnabled
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/20'
            : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
        }">
        <i data-lucide="${mailService.pollingEnabled ? 'bell' : 'bell-off'}" class="w-3.5 h-3.5"></i>
      </button>

      <div id="mash-mail-account-wrap" class="relative">
        <button type="button" onclick="window.MashMailCtrl.toggleAccountMenu()"
          class="h-8 pl-1.5 pr-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 flex items-center gap-2 transition cursor-pointer max-w-[210px]">
          <div class="w-5 h-5 rounded-full ${getAvatarColor(active.email)} flex items-center justify-center text-[10px] font-semibold text-white shrink-0 relative">
            ${escapeHTML(getInitials(active.displayName || active.email))}
            <span class="absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border border-slate-900 ${active.connectedInSession ? 'bg-emerald-400' : 'bg-amber-400'}"></span>
          </div>
          <span class="truncate text-[11px] font-medium text-slate-200">${escapeHTML(active.email)}</span>
          <i data-lucide="chevron-down" class="w-3 h-3 text-slate-400 shrink-0"></i>
        </button>

        <div id="mash-mail-account-menu-slot">${this.accountMenuOpen ? this.renderAccountMenu() : ''}</div>
      </div>
    `;
  }

  private renderBannersHtml(): string {
    const active = mailService.getActiveAccount()!;
    const isRestoring = mailService.hydrating || mailService.restoringSession;
    return `
      ${isRestoring && !active.connectedInSession ? `
        <div class="shrink-0 px-4 py-2 bg-sky-500/10 border-b border-sky-500/25 flex items-center gap-2 text-sky-200">
          <i data-lucide="loader-2" class="w-4 h-4 text-sky-400 animate-spin shrink-0"></i>
          <span class="truncate">Restoring encrypted Google session for <strong>${escapeHTML(active.email)}</strong>…</span>
        </div>
      ` : ''}

      ${mailService.needsReconnect && !isRestoring ? `
        <div class="shrink-0 px-4 py-2 bg-amber-500/10 border-b border-amber-500/30 flex items-center justify-between gap-3 text-amber-100">
          <div class="flex items-center gap-2 min-w-0">
            <i data-lucide="alert-triangle" class="w-4 h-4 text-amber-400 shrink-0"></i>
            <span class="truncate">Session for <strong>${escapeHTML(active.email)}</strong> needs authorization to sync and send mail.</span>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" onclick="window.MashMailCtrl.reconnect()"
              class="px-3 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-[11px] transition cursor-pointer">
              ${mailService.connecting ? 'Reconnecting...' : 'Reconnect Gmail'}
            </button>
            <button type="button" data-acc-id="${escapeHTML(active.id)}" onclick="window.MashMailCtrl.disconnect(this.dataset.accId)"
              class="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-amber-100 text-[11px] transition cursor-pointer">
              Remove
            </button>
          </div>
        </div>
      ` : ''}

      ${mailService.error && !mailService.needsReconnect ? `
        <div class="shrink-0 px-4 py-2 bg-rose-500/10 border-b border-rose-500/30 flex items-center justify-between gap-3 text-rose-200">
          <div class="flex items-center gap-2 min-w-0">
            <i data-lucide="alert-circle" class="w-4 h-4 text-rose-400 shrink-0"></i>
            <span class="truncate">${escapeHTML(mailService.error)}</span>
          </div>
          <button type="button" onclick="window.MashMailCtrl.clearError()" class="text-rose-300 hover:text-white cursor-pointer shrink-0">✕</button>
        </div>
      ` : ''}

      ${mailService.syncNotice && !mailService.error ? `
        <div class="shrink-0 px-4 py-1.5 bg-blue-500/10 border-b border-blue-500/20 flex items-center justify-between gap-3 text-blue-200 text-[11px]">
          <div class="flex items-center gap-2 min-w-0">
            <i data-lucide="info" class="w-3.5 h-3.5 text-blue-400 shrink-0"></i>
            <span class="truncate">${escapeHTML(mailService.syncNotice)}</span>
          </div>
          <button type="button" onclick="window.MashMailCtrl.clearError()" class="text-blue-300 hover:text-white cursor-pointer shrink-0">✕</button>
        </div>
      ` : ''}
    `;
  }

  private renderSidebarHtml(unreadInbox: number, userLabels: Array<{ id: string; name: string }>): string {
    return `
      <nav class="space-y-0.5">
        ${FOLDER_META.map((f) => {
          const isActive = mailService.currentFolder === f.id;
          const badge =
            f.id === 'inbox' && unreadInbox > 0
              ? unreadInbox
              : f.id === 'drafts' && mailService.draftCount > 0
                ? mailService.draftCount
                : 0;
          return `
            <button type="button" onclick="window.MashMailCtrl.selectFolder('${f.id}')"
              class="w-full h-8 px-2.5 rounded-lg flex items-center justify-between gap-2 transition cursor-pointer ${
                isActive
                  ? 'bg-blue-600/20 text-blue-200 font-semibold border border-blue-500/30'
                  : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
              }">
              <span class="flex items-center gap-2 min-w-0">
                <i data-lucide="${f.icon}" class="w-3.5 h-3.5 shrink-0 ${isActive ? 'text-blue-400' : 'text-slate-400'}"></i>
                <span class="truncate">${f.label}</span>
              </span>
              ${badge > 0 ? `<span class="text-[10px] font-semibold tabular-nums ${isActive ? 'text-blue-200' : 'text-slate-400'}">${badge > 99 ? '99+' : badge}</span>` : ''}
            </button>
          `;
        }).join('')}
      </nav>

      <div class="space-y-1">
        <div class="px-2 flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          <span>Labels</span>
          <button type="button" onclick="window.MashMailCtrl.promptCreateLabel()" title="Create new label"
            class="w-5 h-5 rounded hover:bg-white/10 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer">
            <i data-lucide="plus" class="w-3 h-3"></i>
          </button>
        </div>
        ${userLabels.length === 0
          ? `<div class="px-2 py-1 text-[11px] text-slate-500">No custom labels</div>`
          : userLabels.map((l) => {
              const folderId: MailFolderId = `label:${l.id}`;
              const isActive = mailService.currentFolder === folderId;
              return `
                <div class="group flex items-center gap-1 rounded-lg px-2 h-7 ${
                  isActive ? 'bg-blue-600/20 text-blue-200 font-semibold' : 'text-slate-300 hover:bg-white/5 hover:text-white'
                }">
                  <button type="button" data-folder-id="${escapeHTML(folderId)}" onclick="window.MashMailCtrl.selectFolder(this.dataset.folderId)"
                    class="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer">
                    <i data-lucide="tag" class="w-3 h-3 shrink-0 text-slate-400"></i>
                    <span class="truncate text-[11px]">${escapeHTML(l.name)}</span>
                  </button>
                  <button type="button" data-label-id="${escapeHTML(l.id)}" onclick="window.MashMailCtrl.confirmDeleteLabel(this.dataset.labelId)"
                    title="Delete label"
                    class="opacity-0 group-hover:opacity-100 w-5 h-5 rounded hover:bg-rose-500/20 flex items-center justify-center text-slate-400 hover:text-rose-300 cursor-pointer transition">
                    <i data-lucide="x" class="w-3 h-3"></i>
                  </button>
                </div>
              `;
            }).join('')
        }
      </div>
    `;
  }

  private renderAccountMenu(): string {
    const active = mailService.getActiveAccount();
    return `
      <div class="absolute right-0 top-10 w-72 rounded-xl bg-slate-900 border border-white/15 shadow-2xl p-2 z-50 space-y-1.5">
        <div class="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Accounts</div>
        ${mailService.accounts.map((acc) => {
          const isCur = acc.id === active?.id;
          return `
            <div class="flex items-center gap-2 px-2 py-1.5 rounded-lg ${isCur ? 'bg-blue-600/15 border border-blue-500/30' : 'hover:bg-white/5'}">
              <button type="button" data-acc-id="${escapeHTML(acc.id)}" onclick="window.MashMailCtrl.switchAccount(this.dataset.accId)" class="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer">
                <div class="w-7 h-7 rounded-full ${getAvatarColor(acc.email)} flex items-center justify-center text-[11px] font-semibold text-white shrink-0 relative">
                  ${escapeHTML(getInitials(acc.displayName || acc.email))}
                  <span class="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-slate-900 ${acc.connectedInSession ? 'bg-emerald-400' : 'bg-amber-400'}"></span>
                </div>
                <div class="min-w-0">
                  <div class="text-xs font-medium text-white truncate">${escapeHTML(acc.displayName)}</div>
                  <div class="text-[10px] text-slate-400 truncate">${escapeHTML(acc.email)}</div>
                </div>
              </button>
              <button type="button" data-acc-id="${escapeHTML(acc.id)}" onclick="window.MashMailCtrl.disconnect(this.dataset.accId)" title="Disconnect account"
                class="w-6 h-6 rounded hover:bg-rose-500/20 flex items-center justify-center text-slate-400 hover:text-rose-300 cursor-pointer shrink-0">
                <i data-lucide="log-out" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          `;
        }).join('')}

        <div class="border-t border-white/10 pt-1.5 space-y-0.5">
          <button type="button" onclick="window.MashMailCtrl.connectGmail()"
            class="w-full h-8 px-2.5 rounded-lg hover:bg-white/10 flex items-center gap-2 text-slate-200 cursor-pointer">
            <i data-lucide="user-plus" class="w-3.5 h-3.5 text-blue-400"></i>
            <span>Add Gmail account</span>
          </button>
          ${active && !active.connectedInSession ? `
            <button type="button" onclick="window.MashMailCtrl.reconnect()"
              class="w-full h-8 px-2.5 rounded-lg hover:bg-amber-500/15 flex items-center gap-2 text-amber-200 cursor-pointer">
              <i data-lucide="refresh-cw" class="w-3.5 h-3.5 text-amber-400"></i>
              <span>Reconnect ${escapeHTML(active.email)}</span>
            </button>
          ` : ''}
          <button type="button" onclick="window.MashMailCtrl.editSignature()"
            class="w-full h-8 px-2.5 rounded-lg hover:bg-white/10 flex items-center gap-2 text-slate-200 cursor-pointer">
            <i data-lucide="file-signature" class="w-3.5 h-3.5 text-slate-400"></i>
            <span>Edit email signature</span>
          </button>
        </div>
      </div>
    `;
  }

  private renderBulkActionBar(): string {
    return `
      <div class="shrink-0 px-2.5 py-1.5 bg-blue-600/15 border-b border-blue-500/30 flex items-center justify-between gap-1 text-[11px]">
        <span class="font-medium text-blue-200 tabular-nums">${mailService.selectedIds.size} selected</span>
        <div class="flex items-center gap-1">
          <button type="button" onclick="window.MashMailCtrl.batchAction('read')" title="Mark read"
            class="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"><i data-lucide="mail-open" class="w-3.5 h-3.5"></i></button>
          <button type="button" onclick="window.MashMailCtrl.batchAction('unread')" title="Mark unread"
            class="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"><i data-lucide="mail" class="w-3.5 h-3.5"></i></button>
          <button type="button" onclick="window.MashMailCtrl.batchAction('star')" title="Star"
            class="p-1 rounded hover:bg-white/10 text-amber-300 cursor-pointer"><i data-lucide="star" class="w-3.5 h-3.5"></i></button>
          <button type="button" onclick="window.MashMailCtrl.batchAction('archive')" title="Archive"
            class="p-1 rounded hover:bg-white/10 text-slate-200 cursor-pointer"><i data-lucide="archive" class="w-3.5 h-3.5"></i></button>
          <button type="button" onclick="window.MashMailCtrl.batchAction('spam')" title="Report spam"
            class="p-1 rounded hover:bg-white/10 text-amber-300 cursor-pointer"><i data-lucide="shield-alert" class="w-3.5 h-3.5"></i></button>
          <button type="button" onclick="window.MashMailCtrl.batchAction('trash')" title="Move to trash"
            class="p-1 rounded hover:bg-rose-500/20 text-rose-300 cursor-pointer"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
          <button type="button" onclick="window.MashMailCtrl.clearSelection()" title="Clear selection"
            class="px-1.5 py-0.5 rounded hover:bg-white/10 text-slate-300 cursor-pointer">✕</button>
        </div>
      </div>
    `;
  }

  private renderMessageListContent(): string {
    if (mailService.needsReconnect && mailService.messages.length === 0) {
      return `
        <div class="p-8 text-center text-slate-400 space-y-3">
          <i data-lucide="lock" class="w-7 h-7 mx-auto text-slate-500"></i>
          <div class="text-xs font-medium text-slate-300">Reconnect to load messages</div>
          <div class="text-[11px] text-slate-500">Your Gmail session expired or has not been authorized in this browser tab yet.</div>
          <button type="button" onclick="window.MashMailCtrl.reconnect()"
            class="mt-2 px-3.5 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium cursor-pointer">
            Reconnect Gmail
          </button>
        </div>
      `;
    }

    if (mailService.loadingList && mailService.messages.length === 0) {
      return Array.from({ length: 7 }).map(() => `
        <div class="p-3 space-y-2 animate-pulse">
          <div class="flex items-center justify-between gap-3">
            <div class="h-3 w-28 rounded bg-white/10"></div>
            <div class="h-2.5 w-12 rounded bg-white/10"></div>
          </div>
          <div class="h-3 w-3/4 rounded bg-white/10"></div>
          <div class="h-2.5 w-full rounded bg-white/5"></div>
        </div>
      `).join('');
    }

    if (mailService.messages.length === 0) {
      const folderLabel = this.getCurrentFolderTitle();
      return `
        <div class="p-10 text-center text-slate-400 space-y-2">
          <i data-lucide="inbox" class="w-8 h-8 mx-auto text-slate-600"></i>
          <div class="text-xs font-medium text-slate-300">
            ${mailService.searchQuery ? 'No matching messages' : `No messages in ${escapeHTML(folderLabel)}`}
          </div>
          <div class="text-[11px] text-slate-500">
            ${mailService.searchQuery ? 'Try adjusting your search query.' : 'Messages from Gmail will appear here.'}
          </div>
        </div>
      `;
    }

    const rows = mailService.messages.map((m) => {
      const isSelected = mailService.selectedMessageId === m.id;
      const isChecked = mailService.selectedIds.has(m.id);
      const senderLabel = m.isDraft ? 'Draft' : m.fromName || m.fromEmail || 'Unknown';
      const escapedId = escapeHTML(m.id);
      return `
        <div data-mail-row="${escapedId}"
          onmouseenter="window.MashMailCtrl.prefetchMessage(this.dataset.mailRow)"
          onclick="window.MashMailCtrl.openMessage(this.dataset.mailRow)"
          class="group px-3 py-2.5 flex items-start gap-2.5 cursor-pointer transition border-l-2 ${
            isSelected
              ? 'bg-blue-600/15 border-blue-500'
              : m.isUnread
                ? 'bg-white/[0.04] hover:bg-white/[0.07] border-blue-400'
                : 'hover:bg-white/[0.04] border-transparent'
          }">
          <div class="pt-0.5 flex flex-col items-center gap-2 shrink-0" onclick="event.stopPropagation()">
            <input type="checkbox" ${isChecked ? 'checked' : ''}
              onchange="window.MashMailCtrl.toggleSelect('${escapedId}')"
              aria-label="Select message"
              class="w-3.5 h-3.5 rounded accent-blue-600 cursor-pointer" />
            <button type="button" onclick="window.MashMailCtrl.toggleStar('${escapedId}', ${m.isStarred ? 'true' : 'false'})"
              title="${m.isStarred ? 'Unstar' : 'Star'}"
              class="cursor-pointer ${m.isStarred ? 'text-amber-400' : 'text-slate-600 hover:text-amber-300'}">
              ${m.isStarred ? SVG_STAR_FILLED : SVG_STAR_OUTLINE}
            </button>
          </div>
          <div class="flex-1 min-w-0 space-y-0.5">
            <div class="flex items-center justify-between gap-2">
              <span class="truncate text-xs ${m.isDraft ? 'text-rose-300 font-medium' : m.isUnread ? 'text-white font-semibold' : 'text-slate-300'}">
                ${escapeHTML(senderLabel)}
              </span>
              <span class="text-[10px] shrink-0 tabular-nums ${m.isUnread ? 'text-blue-300 font-semibold' : 'text-slate-500'}">
                ${escapeHTML(formatListDate(m.internalDate))}
              </span>
            </div>
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="truncate text-xs ${m.isUnread ? 'text-slate-100 font-medium' : 'text-slate-300'}">
                ${escapeHTML(m.subject || '(no subject)')}
              </span>
              ${m.hasAttachments ? SVG_PAPERCLIP : ''}
            </div>
            <div class="truncate text-[11px] text-slate-500">${escapeHTML(m.snippet || '')}</div>
          </div>
        </div>
      `;
    }).join('');

    const loadMoreBtn = mailService.nextPageToken ? `
      <div class="p-3 text-center">
        <button type="button" onclick="window.MashMailCtrl.loadMore()" ${mailService.loadingMore ? 'disabled' : ''}
          class="h-8 px-4 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-[11px] font-medium cursor-pointer disabled:opacity-50">
          ${mailService.loadingMore ? 'Loading...' : 'Load more messages'}
        </button>
      </div>
    ` : '';

    return rows + loadMoreBtn;
  }

  private renderReaderPane(): string {
    if (mailService.loadingThread) {
      return `
        <div class="flex-1 p-6 space-y-4 animate-pulse">
          <div class="h-6 w-2/3 rounded bg-white/10"></div>
          <div class="h-4 w-1/3 rounded bg-white/10"></div>
          <div class="h-48 w-full rounded-xl bg-white/5"></div>
        </div>
      `;
    }

    const thread = mailService.selectedThread;
    if (!thread || thread.messages.length === 0) {
      return `
        <div class="flex-1 flex flex-col items-center justify-center text-slate-500 p-8 text-center space-y-2">
          <i data-lucide="mail-open" class="w-10 h-10 text-slate-700"></i>
          <div class="text-sm font-medium text-slate-400">Select a message to read</div>
          <div class="text-xs text-slate-600">Use search, folders, or labels on the left to navigate your mailbox.</div>
        </div>
      `;
    }

    const latest = thread.messages[thread.messages.length - 1];
    const inTrash = latest.labelIds.includes('TRASH');
    const inSpam = latest.labelIds.includes('SPAM');
    const isDraft = latest.isDraft && Boolean(mailService.selectedDraftId);
    const userLabels = mailService.labels.filter((l) => l.type === 'user');
    const activeLabels = latest.labelIds
      .map((id) => mailService.labels.find((l) => l.id === id))
      .filter((l): l is NonNullable<typeof l> => Boolean(l && l.type === 'user'));

    return `
      <!-- Reader Toolbar -->
      <div class="h-10 shrink-0 px-3 border-b border-white/10 bg-slate-900/40 flex items-center justify-between gap-2">
        <div class="flex items-center gap-1 overflow-x-auto">
          ${isDraft ? `
            <button type="button" onclick="window.MashMailCtrl.openDraftInComposer('${escapeHTML(mailService.selectedDraftId!)}')"
              class="h-7 px-2.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-medium flex items-center gap-1.5 cursor-pointer shrink-0">
              <i data-lucide="edit-3" class="w-3.5 h-3.5"></i><span>Edit Draft</span>
            </button>
            <button type="button" onclick="window.MashMailCtrl.confirmDeleteDraft('${escapeHTML(mailService.selectedDraftId!)}')"
              class="h-7 px-2.5 rounded-lg bg-white/5 hover:bg-rose-500/20 text-rose-300 text-[11px] flex items-center gap-1.5 cursor-pointer shrink-0">
              <i data-lucide="trash-2" class="w-3.5 h-3.5"></i><span>Delete Draft</span>
            </button>
          ` : `
            <button type="button" onclick="window.MashMailCtrl.reply('reply')" title="Reply"
              class="h-7 px-2 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer shrink-0">
              <i data-lucide="reply" class="w-3.5 h-3.5"></i><span class="hidden xl:inline text-[11px]">Reply</span>
            </button>
            <button type="button" onclick="window.MashMailCtrl.reply('replyAll')" title="Reply All"
              class="h-7 px-2 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer shrink-0">
              <i data-lucide="reply-all" class="w-3.5 h-3.5"></i><span class="hidden xl:inline text-[11px]">All</span>
            </button>
            <button type="button" onclick="window.MashMailCtrl.reply('forward')" title="Forward"
              class="h-7 px-2 rounded-lg hover:bg-white/10 text-slate-200 flex items-center gap-1 cursor-pointer shrink-0">
              <i data-lucide="forward" class="w-3.5 h-3.5"></i><span class="hidden xl:inline text-[11px]">Forward</span>
            </button>
            <span class="h-4 w-px bg-white/10 mx-1"></span>
            <button type="button" onclick="window.MashMailCtrl.toggleStar('${escapeHTML(latest.id)}', ${latest.isStarred ? 'true' : 'false'})" title="${latest.isStarred ? 'Unstar' : 'Star'}"
              class="h-7 w-7 rounded-lg hover:bg-white/10 flex items-center justify-center cursor-pointer shrink-0 ${latest.isStarred ? 'text-amber-400' : 'text-slate-300'}">
              <i data-lucide="star" class="w-3.5 h-3.5 ${latest.isStarred ? 'fill-current' : ''}"></i>
            </button>
            <button type="button" onclick="window.MashMailCtrl.toggleRead('${escapeHTML(latest.id)}', ${latest.isUnread ? 'true' : 'false'})" title="${latest.isUnread ? 'Mark read' : 'Mark unread'}"
              class="h-7 w-7 rounded-lg hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer shrink-0">
              <i data-lucide="${latest.isUnread ? 'mail-open' : 'mail'}" class="w-3.5 h-3.5"></i>
            </button>
            ${inSpam ? `
              <button type="button" onclick="window.MashMailCtrl.moveToInbox('${escapeHTML(latest.id)}')" title="Not spam"
                class="h-7 px-2 rounded-lg hover:bg-white/10 text-emerald-300 flex items-center gap-1 text-[11px] cursor-pointer shrink-0">
                <i data-lucide="shield-check" class="w-3.5 h-3.5"></i><span>Not Spam</span>
              </button>
            ` : `
              <button type="button" onclick="window.MashMailCtrl.archive('${escapeHTML(latest.id)}')" title="Archive"
                class="h-7 w-7 rounded-lg hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer shrink-0">
                <i data-lucide="archive" class="w-3.5 h-3.5"></i>
              </button>
              <button type="button" onclick="window.MashMailCtrl.confirmSpam('${escapeHTML(latest.id)}')" title="Report spam"
                class="h-7 w-7 rounded-lg hover:bg-white/10 text-amber-300 flex items-center justify-center cursor-pointer shrink-0">
                <i data-lucide="shield-alert" class="w-3.5 h-3.5"></i>
              </button>
            `}
            ${inTrash ? `
              <button type="button" onclick="window.MashMailCtrl.untrash('${escapeHTML(latest.id)}')" title="Restore from Trash"
                class="h-7 px-2 rounded-lg hover:bg-white/10 text-emerald-300 flex items-center gap-1 text-[11px] cursor-pointer shrink-0">
                <i data-lucide="undo-2" class="w-3.5 h-3.5"></i><span>Restore</span>
              </button>
            ` : `
              <button type="button" onclick="window.MashMailCtrl.confirmTrash('${escapeHTML(latest.id)}')" title="Move to Trash"
                class="h-7 w-7 rounded-lg hover:bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer shrink-0">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            `}

            <!-- Labels Dropdown -->
            <div id="mash-mail-label-wrap" class="relative">
              <button type="button" onclick="window.MashMailCtrl.toggleLabelMenu()" title="Apply labels"
                class="h-7 w-7 rounded-lg hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer shrink-0">
                <i data-lucide="tag" class="w-3.5 h-3.5"></i>
              </button>
              <div id="mash-mail-label-menu-slot">${this.labelMenuOpen ? this.renderLabelMenuDropdown() : ''}</div>
            </div>
          `}
        </div>

        <div class="flex items-center gap-1 shrink-0">
          <button type="button" onclick="window.MashMailCtrl.togglePlainText()"
            class="h-7 px-2 rounded-lg bg-white/5 hover:bg-white/10 text-[11px] text-slate-300 cursor-pointer">
            ${this.plainTextMode ? 'HTML' : 'Plain text'}
          </button>
          <button type="button" onclick="window.MashMailCtrl.printThread()" title="Print"
            class="h-7 w-7 rounded-lg hover:bg-white/10 text-slate-300 flex items-center justify-center cursor-pointer">
            <i data-lucide="printer" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      </div>

      <!-- Reader Content -->
      <div class="flex-1 overflow-y-auto p-5 space-y-4 select-text">
        <div class="space-y-2">
          <h2 class="text-lg font-semibold text-white leading-snug break-words">
            ${escapeHTML(latest.subject || '(no subject)')}
          </h2>
          ${activeLabels.length > 0 ? `
            <div class="flex flex-wrap gap-1.5">
              ${activeLabels.map((l) => `
                <span class="px-2 py-0.5 rounded bg-white/10 text-[10px] font-medium text-slate-200">${escapeHTML(l.name)}</span>
              `).join('')}
            </div>
          ` : ''}
        </div>

        <div class="space-y-3">
          ${thread.messages.map((msg, idx) => {
            const isLatest = idx === thread.messages.length - 1;
            const isExpanded = isLatest || this.expandedMessageIds.has(msg.id);
            return this.renderSingleMessageCard(msg, isExpanded, thread.messages.length > 1);
          }).join('')}
        </div>
      </div>
    `;
  }

  private renderLabelMenuDropdown(): string {
    const thread = mailService.selectedThread;
    if (!thread || thread.messages.length === 0) return '';
    const latest = thread.messages[thread.messages.length - 1];
    const userLabels = mailService.labels.filter((l) => l.type === 'user');
    return `
      <div class="absolute left-0 top-8 w-48 rounded-xl bg-slate-900 border border-white/15 shadow-2xl p-1.5 z-40 space-y-0.5">
        <div class="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">Labels</div>
        ${userLabels.length === 0
          ? `<div class="px-2 py-1.5 text-[11px] text-slate-500">No custom labels yet</div>`
          : userLabels.map((l) => {
              const checked = latest.labelIds.includes(l.id);
              return `
                <button type="button" data-msg-id="${escapeHTML(latest.id)}" data-label-id="${escapeHTML(l.id)}" data-add="${checked ? 'false' : 'true'}" onclick="window.MashMailCtrl.toggleMessageLabel(this.dataset.msgId, this.dataset.labelId, this.dataset.add === 'true')"
                  class="w-full px-2 py-1 rounded-lg hover:bg-white/10 flex items-center justify-between text-[11px] text-slate-200 cursor-pointer">
                  <span class="truncate">${escapeHTML(l.name)}</span>
                  ${checked ? `<i data-lucide="check" class="w-3.5 h-3.5 text-blue-400 shrink-0"></i>` : ''}
                </button>
              `;
            }).join('')
        }
        <button type="button" onclick="window.MashMailCtrl.promptCreateLabel()"
          class="w-full mt-1 pt-1 border-t border-white/10 px-2 py-1.5 rounded-lg hover:bg-white/10 flex items-center gap-1.5 text-[11px] text-blue-300 cursor-pointer">
          <i data-lucide="plus" class="w-3 h-3"></i><span>New label</span>
        </button>
      </div>
    `;
  }

  private renderSingleMessageCard(msg: MailMessageDetail, expanded: boolean, inThread: boolean): string {
    const iframeId = `mail-iframe-${msg.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;
    const hasHtml = Boolean(msg.htmlBody && msg.htmlBody.trim());
    const showHtml = hasHtml && !this.plainTextMode;

    if (showHtml && expanded) {
      this.bodySrcdocCache.set(iframeId, buildSafeEmailSrcdoc(msg.htmlBody));
    }

    if (!expanded) {
      return `
        <div data-msg-id="${escapeHTML(msg.id)}" onclick="window.MashMailCtrl.toggleExpandMessage(this.dataset.msgId)"
          class="rounded-xl bg-slate-900/70 border border-white/10 px-4 py-3 flex items-center justify-between gap-3 cursor-pointer hover:bg-slate-900 transition">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-8 h-8 rounded-full ${getAvatarColor(msg.fromEmail || msg.from)} flex items-center justify-center text-xs font-semibold text-white shrink-0">
              ${escapeHTML(getInitials(msg.fromName || msg.fromEmail))}
            </div>
            <div class="min-w-0">
              <div class="text-xs font-semibold text-white truncate">${escapeHTML(msg.fromName || msg.fromEmail)}</div>
              <div class="text-[11px] text-slate-400 truncate">${escapeHTML(msg.snippet || '')}</div>
            </div>
          </div>
          <span class="text-[11px] text-slate-500 shrink-0 tabular-nums">${escapeHTML(formatListDate(msg.internalDate))}</span>
        </div>
      `;
    }

    return `
      <article class="rounded-xl bg-slate-900/70 border border-white/10 overflow-hidden">
        <div class="px-4 py-3 border-b border-white/10 flex items-start justify-between gap-3 ${inThread ? 'cursor-pointer' : ''}"
          ${inThread ? `data-msg-id="${escapeHTML(msg.id)}" onclick="window.MashMailCtrl.toggleExpandMessage(this.dataset.msgId)"` : ''}>
          <div class="flex items-start gap-3 min-w-0">
            <div class="w-9 h-9 rounded-full ${getAvatarColor(msg.fromEmail || msg.from)} flex items-center justify-center text-xs font-semibold text-white shrink-0 mt-0.5">
              ${escapeHTML(getInitials(msg.fromName || msg.fromEmail))}
            </div>
            <div class="min-w-0 space-y-0.5">
              <div class="flex flex-wrap items-baseline gap-x-2">
                <span class="text-xs font-semibold text-white">${escapeHTML(msg.fromName || msg.fromEmail || 'Unknown')}</span>
                ${msg.fromEmail ? `<span class="text-[11px] text-slate-400">&lt;${escapeHTML(msg.fromEmail)}&gt;</span>` : ''}
              </div>
              <div class="text-[11px] text-slate-400 truncate">To: ${escapeHTML(msg.to || '(unspecified)')}</div>
              ${msg.cc ? `<div class="text-[11px] text-slate-500 truncate">Cc: ${escapeHTML(msg.cc)}</div>` : ''}
            </div>
          </div>
          <div class="text-[11px] text-slate-400 shrink-0 text-right tabular-nums">
            ${escapeHTML(formatFullDate(msg.internalDate, msg.dateHeader))}
          </div>
        </div>

        ${msg.attachments.length > 0 ? `
          <div class="px-4 py-2.5 bg-slate-900/90 border-b border-white/10 flex flex-wrap items-center gap-2">
            ${msg.attachments.map((att) => `
              <button type="button"
                data-msg-id="${escapeHTML(msg.id)}"
                data-att-id="${escapeHTML(att.attachmentId)}"
                onclick="window.MashMailCtrl.saveAttachmentToDownloads(this.dataset.msgId, this.dataset.attId)"
                title="Save to MashOS Downloads folder"
                class="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-blue-500/20 border border-white/10 text-slate-200 text-[11px] transition cursor-pointer max-w-[280px]">
                <i data-lucide="folder-down" class="w-3.5 h-3.5 text-blue-400 shrink-0"></i>
                <span class="truncate">${escapeHTML(att.filename)}</span>
                <span class="text-[10px] text-slate-400 shrink-0 tabular-nums">${escapeHTML(formatBytes(att.size))}</span>
              </button>
            `).join('')}
            ${msg.attachments.length > 1 ? `
              <button type="button"
                data-msg-id="${escapeHTML(msg.id)}"
                onclick="window.MashMailCtrl.saveAllAttachmentsToDownloads(this.dataset.msgId)"
                class="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-blue-600/25 hover:bg-blue-600/40 border border-blue-400/30 text-blue-200 text-[11px] font-medium transition cursor-pointer ml-auto">
                <i data-lucide="folder-down" class="w-3.5 h-3.5"></i>
                <span>Save all to Downloads</span>
              </button>
            ` : ''}
          </div>
        ` : ''}

        <div class="bg-white">
          ${showHtml
            ? `<iframe id="${iframeId}" sandbox="" referrerpolicy="no-referrer" title="Email content"
                class="w-full min-h-[340px] h-[48vh] border-0 bg-white block"></iframe>`
            : `<pre class="p-5 m-0 text-[13px] leading-relaxed text-slate-900 whitespace-pre-wrap break-words font-sans">${escapeHTML(
                msg.textBody || htmlToPlainText(msg.htmlBody) || msg.snippet || '(empty message)'
              )}</pre>`
          }
        </div>
      </article>
    `;
  }

  private renderComposerModal(): string {
    if (!this.compose.open) return '';
    const active = mailService.getActiveAccount();
    const totalAttSize = this.compose.attachments.reduce((s, a) => s + a.size, 0);

    return `
      <div id="mash-mail-composer" class="absolute inset-0 z-[60] bg-black/60 flex items-center justify-center p-3 overflow-hidden select-none">
        <div role="dialog" aria-modal="true" class="w-full max-w-2xl h-[540px] max-h-full bg-slate-900 border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-xs">
          <!-- Header -->
          <div class="h-10 px-4 bg-slate-800/90 border-b border-white/10 flex items-center justify-between shrink-0">
            <span class="font-semibold text-white">
              ${this.compose.mode === 'reply' ? 'Reply' : this.compose.mode === 'replyAll' ? 'Reply All' : this.compose.mode === 'forward' ? 'Forward' : this.compose.mode === 'draft' ? 'Edit Draft' : 'New Message'}
            </span>
            <button type="button" onclick="window.MashMailCtrl.discardComposer()"
              class="w-6 h-6 rounded-full hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer">✕</button>
          </div>

          ${this.compose.error ? `
            <div class="px-4 py-2 bg-rose-500/15 border-b border-rose-500/30 text-rose-200 text-[11px] flex items-center gap-2 shrink-0">
              <i data-lucide="alert-circle" class="w-3.5 h-3.5 shrink-0 text-rose-400"></i>
              <span>${escapeHTML(this.compose.error)}</span>
            </div>
          ` : ''}

          <!-- Headers -->
          <div class="px-4 divide-y divide-white/10 shrink-0">
            <div class="h-9 flex items-center gap-2 text-[11px]">
              <span class="w-12 text-slate-400 shrink-0">From</span>
              <span class="text-slate-200 truncate font-medium">${escapeHTML(active?.email || '')}</span>
            </div>
            <div class="h-9 flex items-center gap-2">
              <label for="mail-compose-to" class="w-12 text-slate-400 shrink-0">To</label>
              <input id="mail-compose-to" type="text" value="${escapeHTML(this.compose.to)}"
                oninput="window.MashMailCtrl.markComposeDirty()"
                placeholder="recipient@example.com"
                class="flex-1 bg-transparent text-white placeholder-slate-500 outline-none text-xs" />
              ${!this.compose.showCcBcc ? `
                <button type="button" onclick="window.MashMailCtrl.showCcBcc()"
                  class="text-[11px] text-blue-400 hover:text-blue-300 cursor-pointer shrink-0">Cc / Bcc</button>
              ` : ''}
            </div>
            ${this.compose.showCcBcc ? `
              <div class="h-9 flex items-center gap-2">
                <label for="mail-compose-cc" class="w-12 text-slate-400 shrink-0">Cc</label>
                <input id="mail-compose-cc" type="text" value="${escapeHTML(this.compose.cc)}"
                  oninput="window.MashMailCtrl.markComposeDirty()"
                  placeholder="cc@example.com"
                  class="flex-1 bg-transparent text-white placeholder-slate-500 outline-none text-xs" />
              </div>
              <div class="h-9 flex items-center gap-2">
                <label for="mail-compose-bcc" class="w-12 text-slate-400 shrink-0">Bcc</label>
                <input id="mail-compose-bcc" type="text" value="${escapeHTML(this.compose.bcc)}"
                  oninput="window.MashMailCtrl.markComposeDirty()"
                  placeholder="bcc@example.com"
                  class="flex-1 bg-transparent text-white placeholder-slate-500 outline-none text-xs" />
              </div>
            ` : ''}
            <div class="h-9 flex items-center gap-2">
              <label for="mail-compose-subject" class="w-12 text-slate-400 shrink-0">Subject</label>
              <input id="mail-compose-subject" type="text" value="${escapeHTML(this.compose.subject)}"
                oninput="window.MashMailCtrl.markComposeDirty()"
                placeholder="Subject"
                class="flex-1 bg-transparent text-white placeholder-slate-500 outline-none text-xs" />
            </div>
          </div>

          <!-- Formatting Toolbar -->
          <div class="px-3 py-1.5 bg-slate-800/60 border-y border-white/10 flex items-center gap-1 shrink-0">
            <button type="button" onmousedown="event.preventDefault()" onclick="window.MashMailCtrl.format('bold')" title="Bold"
              class="w-7 h-7 rounded hover:bg-white/10 text-slate-200 font-bold cursor-pointer">B</button>
            <button type="button" onmousedown="event.preventDefault()" onclick="window.MashMailCtrl.format('italic')" title="Italic"
              class="w-7 h-7 rounded hover:bg-white/10 text-slate-200 italic cursor-pointer">I</button>
            <button type="button" onmousedown="event.preventDefault()" onclick="window.MashMailCtrl.format('underline')" title="Underline"
              class="w-7 h-7 rounded hover:bg-white/10 text-slate-200 underline cursor-pointer">U</button>
            <span class="h-4 w-px bg-white/10 mx-1"></span>
            <button type="button" onmousedown="event.preventDefault()" onclick="window.MashMailCtrl.format('insertUnorderedList')" title="Bulleted list"
              class="w-7 h-7 rounded hover:bg-white/10 text-slate-200 flex items-center justify-center cursor-pointer"><i data-lucide="list" class="w-3.5 h-3.5"></i></button>
            <button type="button" onmousedown="event.preventDefault()" onclick="window.MashMailCtrl.format('insertOrderedList')" title="Numbered list"
              class="w-7 h-7 rounded hover:bg-white/10 text-slate-200 flex items-center justify-center cursor-pointer"><i data-lucide="list-ordered" class="w-3.5 h-3.5"></i></button>
            <button type="button" onmousedown="event.preventDefault()" onclick="window.MashMailCtrl.insertLink()" title="Insert link"
              class="w-7 h-7 rounded hover:bg-white/10 text-slate-200 flex items-center justify-center cursor-pointer"><i data-lucide="link" class="w-3.5 h-3.5"></i></button>
            <button type="button" onmousedown="event.preventDefault()" onclick="window.MashMailCtrl.format('removeFormat')" title="Clear formatting"
              class="w-7 h-7 rounded hover:bg-white/10 text-slate-200 flex items-center justify-center cursor-pointer"><i data-lucide="remove-formatting" class="w-3.5 h-3.5"></i></button>
          </div>

          <!-- Rich Text Editor -->
          <div id="mail-compose-editor" contenteditable="true"
            oninput="window.MashMailCtrl.markComposeDirty()"
            class="flex-1 min-h-[100px] overflow-y-auto p-4 bg-white text-slate-900 text-[13px] leading-relaxed outline-none select-text">${sanitizeEditableHtml(this.compose.htmlBody)}</div>

          <!-- Attachments -->
          ${this.compose.attachments.length > 0 ? `
            <div class="px-4 py-2 bg-slate-900 border-t border-white/10 flex flex-wrap gap-1.5 items-center shrink-0">
              ${this.compose.attachments.map((att, idx) => `
                <span class="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white/10 text-slate-200 text-[11px] max-w-[220px]">
                  <i data-lucide="paperclip" class="w-3 h-3 text-blue-400 shrink-0"></i>
                  <span class="truncate">${escapeHTML(att.filename)}</span>
                  <span class="text-[10px] text-slate-400 shrink-0">${escapeHTML(formatBytes(att.size))}</span>
                  <button type="button" onclick="window.MashMailCtrl.removeAttachment(${idx})" class="text-slate-400 hover:text-white cursor-pointer">✕</button>
                </span>
              `).join('')}
              <span class="text-[10px] text-slate-500 ml-auto tabular-nums">${escapeHTML(formatBytes(totalAttSize))} / 10 MB</span>
            </div>
          ` : ''}

          <!-- Footer Actions -->
          <div class="relative z-10 px-4 py-2.5 bg-slate-800 border-t border-white/10 flex items-center justify-between gap-2 shrink-0">
            <div class="flex items-center gap-2">
              <button id="mail-compose-send-btn" type="button"
                onclick="event.stopPropagation(); window.MashMailCtrl.sendCompose()" ${this.compose.sending ? 'disabled' : ''}
                class="relative z-10 pointer-events-auto h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 active:bg-blue-700 text-white font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60">
                <i data-lucide="send" class="w-3.5 h-3.5"></i>
                <span>${this.compose.sending ? 'Sending...' : 'Send'}</span>
              </button>
              <div id="mash-mail-attach-wrap" class="relative z-20">
                <button type="button" onclick="event.stopPropagation(); window.MashMailCtrl.toggleAttachMenu()"
                  class="pointer-events-auto h-8 px-2.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 flex items-center gap-1.5 cursor-pointer">
                  <i data-lucide="paperclip" class="w-3.5 h-3.5"></i>
                  <span>Attach</span>
                  <i data-lucide="chevron-up" class="w-3 h-3 text-slate-400"></i>
                </button>
                <div id="mash-mail-attach-menu-slot">${this.attachMenuOpen ? this.renderAttachMenuDropdown() : ''}</div>
                <input id="mail-native-file-input" type="file" multiple class="hidden" onchange="window.MashMailCtrl.handleAttachFiles(this.files); this.value='';" />
              </div>
              <button type="button" onclick="event.stopPropagation(); window.MashMailCtrl.saveDraft()" ${this.compose.savingDraft ? 'disabled' : ''}
                class="pointer-events-auto h-8 px-3 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 cursor-pointer disabled:opacity-60">
                ${this.compose.savingDraft ? 'Saving...' : 'Save Draft'}
              </button>
            </div>
            <div class="flex items-center gap-1.5">
              ${this.compose.draftId ? `
                <button type="button" onclick="event.stopPropagation(); window.MashMailCtrl.confirmDeleteDraft('${escapeHTML(this.compose.draftId)}')" title="Delete draft"
                  class="pointer-events-auto h-8 w-8 rounded-lg hover:bg-rose-500/20 text-rose-300 flex items-center justify-center cursor-pointer">
                  <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                </button>
              ` : ''}
              <button type="button" onclick="event.stopPropagation(); window.MashMailCtrl.discardComposer()"
                class="pointer-events-auto h-8 px-2.5 rounded-lg hover:bg-white/10 text-slate-400 hover:text-white cursor-pointer">
                Discard
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private renderAttachMenuDropdown(): string {
    return `
      <div class="absolute left-0 bottom-10 w-56 rounded-xl bg-slate-900 border border-white/15 shadow-2xl p-1.5 z-50 space-y-0.5">
        <button type="button" onclick="event.stopPropagation(); window.MashMailCtrl.openMashFilePicker()"
          class="w-full h-9 px-2.5 rounded-lg hover:bg-white/10 flex items-center gap-2.5 text-left text-slate-100 cursor-pointer">
          <i data-lucide="folder-open" class="w-4 h-4 text-amber-400 shrink-0"></i>
          <div class="min-w-0">
            <div class="text-[11px] font-medium leading-tight">MashOS Desktop &amp; Files</div>
            <div class="text-[10px] text-slate-400 leading-tight">Browse your MashOS folders</div>
          </div>
        </button>
        <button type="button" onclick="event.stopPropagation(); window.MashMailCtrl.triggerDeviceFilePicker()"
          class="w-full h-9 px-2.5 rounded-lg hover:bg-white/10 flex items-center gap-2.5 text-left text-slate-100 cursor-pointer">
          <i data-lucide="monitor-up" class="w-4 h-4 text-blue-400 shrink-0"></i>
          <div class="min-w-0">
            <div class="text-[11px] font-medium leading-tight">From this computer</div>
            <div class="text-[10px] text-slate-400 leading-tight">Open your main desktop files</div>
          </div>
        </button>
      </div>
    `;
  }

  private renderMashFilePickerModal(): string {
    if (!this.mashPickerOpen) return '';
    const quickLocations = [
      { label: 'Desktop', path: 'Home/Desktop', icon: 'monitor' },
      { label: 'Documents', path: 'Home/Documents', icon: 'file-text' },
      { label: 'Downloads', path: 'Home/Downloads', icon: 'download' },
      { label: 'Pictures', path: 'Home/Pictures', icon: 'image' },
      { label: 'Home', path: 'Home', icon: 'home' }
    ];

    const currentNode = filesystem.getNode(this.mashPickerPath);
    const entries: Array<{ name: string; fullPath: string; node: VNode }> =
      currentNode && currentNode.type === 'dir'
        ? Object.entries(currentNode.children || {})
            .filter(([, node]) => node && !node.trashed)
            .map(([name, node]) => ({
              name,
              fullPath: `${this.mashPickerPath.replace(/\/$/, '')}/${name}`,
              node
            }))
            .sort((a, b) => {
              if (a.node.type !== b.node.type) return a.node.type === 'dir' ? -1 : 1;
              return a.name.localeCompare(b.name);
            })
        : [];

    const parts = this.mashPickerPath.split('/').filter(Boolean);
    const parentPath = parts.length > 1 ? parts.slice(0, -1).join('/') : '';

    return `
      <div id="mash-mail-vfs-picker" class="absolute inset-0 z-[70] bg-black/65 flex items-center justify-center p-3 overflow-hidden select-none"
        onclick="if(event.target === this) window.MashMailCtrl.closeMashFilePicker()">
        <div role="dialog" aria-modal="true" class="w-full max-w-2xl h-[460px] max-h-full bg-slate-900 border border-white/15 rounded-2xl shadow-2xl flex flex-col overflow-hidden text-xs">
          <div class="h-11 px-4 bg-slate-800/90 border-b border-white/10 flex items-center justify-between shrink-0">
            <div class="flex items-center gap-2 font-semibold text-white">
              <i data-lucide="folder-open" class="w-4 h-4 text-amber-400"></i>
              <span>Attach from MashOS Files</span>
            </div>
            <button type="button" onclick="window.MashMailCtrl.closeMashFilePicker()"
              class="w-6 h-6 rounded-full hover:bg-white/10 text-slate-300 hover:text-white flex items-center justify-center cursor-pointer">✕</button>
          </div>

          <div class="flex-1 min-h-0 flex overflow-hidden">
            <aside class="w-36 shrink-0 border-r border-white/10 bg-slate-950/40 p-2 space-y-0.5 overflow-y-auto">
              ${quickLocations.map((loc) => {
                const active = this.mashPickerPath === loc.path;
                return `
                  <button type="button" data-picker-path="${escapeHTML(loc.path)}"
                    onclick="window.MashMailCtrl.navigateMashPicker(this.dataset.pickerPath)"
                    class="w-full h-8 px-2 rounded-lg flex items-center gap-2 transition cursor-pointer ${
                      active ? 'bg-blue-600/20 text-blue-200 font-semibold border border-blue-500/30' : 'text-slate-300 hover:bg-white/5 hover:text-white border border-transparent'
                    }">
                    <i data-lucide="${loc.icon}" class="w-3.5 h-3.5 shrink-0 ${active ? 'text-blue-400' : 'text-slate-400'}"></i>
                    <span class="truncate">${escapeHTML(loc.label)}</span>
                  </button>
                `;
              }).join('')}
            </aside>

            <div class="flex-1 min-w-0 flex flex-col min-h-0">
              <div class="h-9 px-3 border-b border-white/10 flex items-center gap-2 bg-slate-900/60 shrink-0">
                <button type="button" ${parentPath ? '' : 'disabled'} data-picker-path="${escapeHTML(parentPath)}"
                  onclick="if(this.dataset.pickerPath) window.MashMailCtrl.navigateMashPicker(this.dataset.pickerPath)"
                  title="Go up"
                  class="w-6 h-6 rounded hover:bg-white/10 flex items-center justify-center text-slate-300 disabled:opacity-30 cursor-pointer">
                  <i data-lucide="arrow-up" class="w-3.5 h-3.5"></i>
                </button>
                <div class="text-[11px] text-slate-300 truncate font-medium">${escapeHTML(parts.join(' / '))}</div>
              </div>

              ${this.mashPickerError ? `
                <div class="px-3 py-2 bg-rose-500/15 border-b border-rose-500/30 text-rose-200 text-[11px] shrink-0">
                  ${escapeHTML(this.mashPickerError)}
                </div>
              ` : ''}

              <div class="flex-1 overflow-y-auto divide-y divide-white/5">
                ${entries.length === 0
                  ? `<div class="h-full flex flex-col items-center justify-center text-slate-500 p-6 text-center space-y-1.5">
                      <i data-lucide="folder" class="w-7 h-7 text-slate-700"></i>
                      <div class="text-xs text-slate-400">This folder is empty</div>
                    </div>`
                  : entries.map((entry) => {
                      const isDir = entry.node.type === 'dir';
                      const checked = !isDir && this.mashPickerSelected.has(entry.fullPath);
                      const sizeBytes = entry.node.type === 'file' ? filesystem.getFileSize(entry.node) : 0;
                      return isDir
                        ? `
                          <button type="button" data-picker-path="${escapeHTML(entry.fullPath)}"
                            onclick="window.MashMailCtrl.navigateMashPicker(this.dataset.pickerPath)"
                            class="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-white/5 text-left transition cursor-pointer">
                            <div class="flex items-center gap-2.5 min-w-0">
                              <i data-lucide="folder" class="w-4 h-4 text-amber-400 shrink-0"></i>
                              <span class="truncate text-slate-100 font-medium">${escapeHTML(entry.name)}</span>
                            </div>
                            <span class="text-[10px] text-slate-500 shrink-0">Folder</span>
                          </button>
                        `
                        : `
                          <button type="button" data-picker-file="${escapeHTML(entry.fullPath)}"
                            onclick="window.MashMailCtrl.toggleMashPickerFile(this.dataset.pickerFile)"
                            class="w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition cursor-pointer ${
                              checked ? 'bg-blue-600/15' : 'hover:bg-white/5'
                            }">
                            <div class="flex items-center gap-2.5 min-w-0">
                              <input type="checkbox" ${checked ? 'checked' : ''} tabindex="-1" class="w-3.5 h-3.5 rounded accent-blue-600 pointer-events-none shrink-0" />
                              <i data-lucide="file" class="w-4 h-4 text-sky-400 shrink-0"></i>
                              <span class="truncate text-slate-100">${escapeHTML(entry.name)}</span>
                            </div>
                            <span class="text-[10px] text-slate-400 shrink-0 tabular-nums">${escapeHTML(formatBytes(sizeBytes))}</span>
                          </button>
                        `;
                    }).join('')
                }
              </div>
            </div>
          </div>

          <div class="h-12 px-4 bg-slate-800/80 border-t border-white/10 flex items-center justify-between gap-3 shrink-0">
            <div class="text-[11px] text-slate-400 tabular-nums">
              ${this.mashPickerSelected.size > 0
                ? `${this.mashPickerSelected.size} selected`
                : 'Select files to attach (max 8 files, 10 MB total)'}
            </div>
            <div class="flex items-center gap-2">
              <button type="button" onclick="window.MashMailCtrl.closeMashFilePicker()"
                class="h-8 px-3 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 cursor-pointer">
                Cancel
              </button>
              <button type="button" onclick="window.MashMailCtrl.attachSelectedMashFiles()"
                ${this.mashPickerSelected.size === 0 || this.mashPickerBusy ? 'disabled' : ''}
                class="h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold cursor-pointer disabled:opacity-50">
                ${this.mashPickerBusy ? 'Attaching...' : 'Attach Selected'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  private getCurrentFolderTitle(): string {
    const f = mailService.currentFolder;
    if (f.startsWith('label:')) {
      const id = f.slice(6);
      return mailService.labels.find((l) => l.id === id)?.name || 'Label';
    }
    return FOLDER_META.find((item) => item.id === f)?.label || 'Mail';
  }

  // --- Public UI Handlers ---

  public clearError() {
    mailService.clearError();
  }

  public async connectGmail() {
    this.accountMenuOpen = false;
    await mailService.connectGmailAccount();
  }

  public async reconnect() {
    this.accountMenuOpen = false;
    await mailService.reconnectActiveAccount();
  }

  public async disconnect(accountId: string) {
    this.accountMenuOpen = false;
    const acc = mailService.accounts.find((a) => a.id === accountId);
    if (!acc) return;
    const ok = await osConfirm({
      title: 'Disconnect Gmail Account',
      message: `Remove ${acc.email} from Mail? This disconnects the account from your MashOS profile.`,
      confirmText: 'Disconnect',
      danger: true
    });
    if (!ok) return;
    await mailService.disconnectAccount(accountId);
  }

  public async switchAccount(accountId: string) {
    this.accountMenuOpen = false;
    this.plainTextMode = false;
    this.expandedMessageIds.clear();
    await mailService.switchAccount(accountId);
  }

  public toggleAccountMenu() {
    this.accountMenuOpen = !this.accountMenuOpen;
    if (this.labelMenuOpen) {
      this.labelMenuOpen = false;
      this.updateLabelMenuSlot();
    }
    this.updateAccountMenuSlot();
  }

  public toggleLabelMenu() {
    this.labelMenuOpen = !this.labelMenuOpen;
    if (this.accountMenuOpen) {
      this.accountMenuOpen = false;
      this.updateAccountMenuSlot();
    }
    this.updateLabelMenuSlot();
  }

  public togglePolling() {
    mailService.setPollingEnabled(!mailService.pollingEnabled);
  }

  public async refresh() {
    await mailService.refreshMailbox(false);
  }

  public onSearchInput(val: string) {
    this.searchDraft = val;
    this.updateSearchClearSlot();
  }

  public async submitSearch(e: Event) {
    e.preventDefault();
    await mailService.setSearch(this.searchDraft);
  }

  public async clearSearch() {
    this.searchDraft = '';
    const input = document.getElementById('mash-mail-search-input') as HTMLInputElement | null;
    if (input) input.value = '';
    this.updateSearchClearSlot();
    await mailService.setSearch('');
  }

  public async selectFolder(folder: MailFolderId) {
    this.plainTextMode = false;
    this.expandedMessageIds.clear();
    this.labelMenuOpen = false;
    await mailService.setFolder(folder);
  }

  public async loadMore() {
    await mailService.loadMore();
  }

  public toggleSelect(id: string) {
    mailService.toggleSelectId(id);
  }

  public toggleSelectAll() {
    mailService.toggleSelectAll();
  }

  public clearSelection() {
    mailService.clearSelection();
  }

  public async batchAction(action: 'read' | 'unread' | 'star' | 'archive' | 'spam' | 'trash') {
    const count = mailService.selectedIds.size;
    if (count === 0) return;
    if (action === 'trash' || action === 'spam') {
      const ok = await osConfirm({
        title: action === 'trash' ? 'Move to Trash' : 'Report Spam',
        message: action === 'trash'
          ? `Move ${count} selected message${count === 1 ? '' : 's'} to Trash?`
          : `Report ${count} selected message${count === 1 ? '' : 's'} as spam?`,
        confirmText: action === 'trash' ? 'Move to Trash' : 'Report Spam',
        danger: action === 'trash'
      });
      if (!ok) return;
    }
    await mailService.batchAction(action);
  }

  public prefetchMessage(messageId?: string) {
    if (!messageId || messageId === this.lastPrefetchedId) return;
    this.lastPrefetchedId = messageId;
    const summary = mailService.messages.find((m) => m.id === messageId);
    if (summary) {
      void mailService.prefetchThread(summary);
    }
  }

  public async openMessage(messageId: string) {
    const summary: MailMessageSummary | undefined = mailService.messages.find((m) => m.id === messageId);
    if (!summary) return;
    this.expandedMessageIds.clear();
    this.labelMenuOpen = false;
    await mailService.openThread(summary);
  }

  public toggleExpandMessage(id: string) {
    if (this.expandedMessageIds.has(id)) this.expandedMessageIds.delete(id);
    else this.expandedMessageIds.add(id);
    this.updateReaderSlot();
  }

  public async toggleStar(id: string, currentlyStarred: boolean) {
    await mailService.toggleStar(id, currentlyStarred);
  }

  public async toggleRead(id: string, currentlyUnread: boolean) {
    await mailService.toggleRead(id, currentlyUnread);
  }

  public async archive(id: string) {
    await mailService.archiveMessage(id);
  }

  public async moveToInbox(id: string) {
    await mailService.moveToInbox(id);
  }

  public async confirmSpam(id: string) {
    const ok = await osConfirm({
      title: 'Report Spam',
      message: 'Move this message to Spam and remove it from your Inbox?',
      confirmText: 'Report Spam'
    });
    if (!ok) return;
    await mailService.reportSpam(id);
  }

  public async confirmTrash(id: string) {
    const ok = await osConfirm({
      title: 'Move to Trash',
      message: 'Move this message to Trash?',
      confirmText: 'Move to Trash',
      danger: true
    });
    if (!ok) return;
    await mailService.trashMessage(id);
  }

  public async untrash(id: string) {
    await mailService.untrashMessage(id);
  }

  public async toggleMessageLabel(messageId: string, labelId: string, add: boolean) {
    this.labelMenuOpen = false;
    await mailService.applyLabel(messageId, labelId, add);
  }

  public async promptCreateLabel() {
    this.labelMenuOpen = false;
    const name = await osPrompt({
      title: 'Create Label',
      message: 'Enter a name for the new Gmail label:',
      placeholder: 'e.g. Receipts, Travel, School',
      confirmText: 'Create'
    });
    if (!name || !name.trim()) return;
    await mailService.createLabel(name.trim());
  }

  public async confirmDeleteLabel(labelId: string) {
    const labelName = mailService.labels.find((l) => l.id === labelId)?.name || 'this label';
    const ok = await osConfirm({
      title: 'Delete Label',
      message: `Delete label "${labelName}"? Messages inside it will not be deleted.`,
      confirmText: 'Delete',
      danger: true
    });
    if (!ok) return;
    await mailService.deleteLabel(labelId);
  }

  public togglePlainText() {
    this.plainTextMode = !this.plainTextMode;
    this.updateReaderSlot();
  }

  public printThread() {
    const thread = mailService.selectedThread;
    if (!thread || thread.messages.length === 0) return;
    const latest = thread.messages[thread.messages.length - 1];
    const html = `
      <html>
        <head>
          <meta charset="utf-8">
          <title>${escapeHTML(latest.subject || 'Mail')}</title>
          <style>
            body { font-family: Arial, sans-serif; color: #111; padding: 24px; }
            .msg { border-top: 1px solid #ccc; padding-top: 16px; margin-top: 16px; }
            .meta { color: #444; font-size: 12px; margin-bottom: 12px; }
          </style>
        </head>
        <body>
          <h2>${escapeHTML(latest.subject || '(no subject)')}</h2>
          ${thread.messages.map((m) => `
            <div class="msg">
              <div class="meta">
                <strong>From:</strong> ${escapeHTML(m.from)}<br>
                <strong>To:</strong> ${escapeHTML(m.to)}<br>
                <strong>Date:</strong> ${escapeHTML(formatFullDate(m.internalDate, m.dateHeader))}
              </div>
              <div>${plainTextToHtml(m.textBody || htmlToPlainText(m.htmlBody) || m.snippet || '')}</div>
            </div>
          `).join('')}
        </body>
      </html>
    `;
    const frame = document.createElement('iframe');
    frame.style.position = 'fixed';
    frame.style.right = '0';
    frame.style.bottom = '0';
    frame.style.width = '0';
    frame.style.height = '0';
    frame.style.border = '0';
    frame.setAttribute('sandbox', 'allow-modals');
    frame.onload = () => {
      try {
        frame.contentWindow?.print();
      } catch { /* ignore */ }
      setTimeout(() => frame.remove(), 2000);
    };
    frame.srcdoc = html;
    document.body.appendChild(frame);
  }

  public async downloadAttachment(messageId: string, attachmentId: string) {
    const msg = mailService.selectedThread?.messages.find((m) => m.id === messageId);
    const att = msg?.attachments.find((a) => a.attachmentId === attachmentId);
    if (!att) return;
    await mailService.downloadAttachment(messageId, att);
  }

  public async saveAttachmentToDownloads(messageId: string, attachmentId: string) {
    const msg = mailService.selectedThread?.messages.find((m) => m.id === messageId);
    const att = msg?.attachments.find((a) => a.attachmentId === attachmentId);
    if (!att) return;
    await mailService.saveAttachmentToDownloads(messageId, att);
  }

  public async saveAllAttachmentsToDownloads(messageId: string) {
    const msg = mailService.selectedThread?.messages.find((m) => m.id === messageId);
    if (!msg?.attachments.length) return;
    await mailService.saveAllAttachmentsToDownloads(messageId, msg.attachments);
  }

  public async editSignature() {
    this.accountMenuOpen = false;
    const active = mailService.getActiveAccount();
    if (!active) return;
    const next = await osPrompt({
      title: 'Email Signature',
      message: `Signature appended to new messages sent from ${active.email}:`,
      defaultValue: mailService.getActiveSignature(),
      placeholder: 'Best regards,\nYour Name',
      confirmText: 'Save'
    });
    if (next === null) return;
    mailService.setSignature(active.id, next);
  }

  // --- Composer ---

  public openComposeNew() {
    if (mailService.needsReconnect) {
      void this.reconnect();
      return;
    }
    const sig = mailService.getActiveSignature();
    this.compose = {
      ...this.createEmptyCompose(),
      open: true,
      mode: 'new',
      htmlBody: sig ? `<br><br>--<br>${plainTextToHtml(sig)}` : ''
    };
    this.attachMenuOpen = false;
    this.mashPickerOpen = false;
    this.renderComposer();
  }

  public reply(mode: 'reply' | 'replyAll' | 'forward') {
    const thread = mailService.selectedThread;
    if (!thread || thread.messages.length === 0) return;
    const target = thread.messages[thread.messages.length - 1];
    const activeEmail = (mailService.getActiveAccount()?.email || '').toLowerCase();
    const sig = mailService.getActiveSignature();
    const sigHtml = sig ? `<br><br>--<br>${plainTextToHtml(sig)}` : '';
    const quotedPlain = (target.textBody || htmlToPlainText(target.htmlBody) || target.snippet || '').trim();
    const dateStr = formatFullDate(target.internalDate, target.dateHeader);

    if (mode === 'forward') {
      const fwdHeader = `<br><br>---------- Forwarded message ---------<br>From: ${escapeHTML(target.from)}<br>Date: ${escapeHTML(dateStr)}<br>Subject: ${escapeHTML(target.subject)}<br>To: ${escapeHTML(target.to)}<br><br>${plainTextToHtml(quotedPlain)}`;
      this.compose = {
        ...this.createEmptyCompose(),
        open: true,
        mode: 'forward',
        subject: normalizeReplySubject(target.subject, 'Fwd'),
        htmlBody: `${sigHtml}${fwdHeader}`
      };
      this.attachMenuOpen = false;
      this.mashPickerOpen = false;
      this.renderComposer();
      return;
    }

    const replyTarget = target.replyTo || target.fromEmail || target.from;
    const toList = extractEmailList(replyTarget);
    let ccList: string[] = [];
    if (mode === 'replyAll') {
      const combined = [...extractEmailList(target.to), ...extractEmailList(target.cc)];
      ccList = combined.filter((e) => e !== activeEmail && !toList.includes(e));
    }
    const references = [target.references, target.messageIdHeader].filter(Boolean).join(' ').trim();
    const quoteBlock = `<br><br>${sigHtml}<blockquote style="margin:8px 0 0;padding-left:10px;border-left:2px solid #cbd5e1;color:#475569;">On ${escapeHTML(dateStr)}, ${escapeHTML(target.fromName || target.fromEmail)} wrote:<br>${plainTextToHtml(quotedPlain)}</blockquote>`;

    this.compose = {
      ...this.createEmptyCompose(),
      open: true,
      mode,
      to: toList.join(', '),
      cc: ccList.join(', '),
      showCcBcc: ccList.length > 0,
      subject: normalizeReplySubject(target.subject, 'Re'),
      threadId: thread.id,
      inReplyTo: target.messageIdHeader || undefined,
      references: references || undefined,
      htmlBody: quoteBlock
    };
    this.attachMenuOpen = false;
    this.mashPickerOpen = false;
    this.renderComposer();
  }

  public async openDraftInComposer(draftId: string) {
    try {
      const draft = await mailService.getDraft(draftId);
      this.compose = {
        ...this.createEmptyCompose(),
        open: true,
        mode: 'draft',
        draftId,
        to: draft.to || '',
        cc: draft.cc || '',
        bcc: draft.bcc || '',
        showCcBcc: Boolean(draft.cc || draft.bcc),
        subject: draft.subject || '',
        threadId: draft.threadId || undefined,
        htmlBody: sanitizeEditableHtml(draft.htmlBody || plainTextToHtml(draft.textBody || ''))
      };
      this.attachMenuOpen = false;
      this.mashPickerOpen = false;
      this.renderComposer();
    } catch (err: any) {
      await osAlert({ title: 'Could not open draft', message: err?.message || 'Unable to load draft.' });
    }
  }

  public showCcBcc() {
    this.syncComposerFromDom();
    this.compose.showCcBcc = true;
    this.renderComposer();
  }

  public markComposeDirty() {
    this.compose.dirty = true;
    this.compose.error = null;
  }

  public format(cmd: string) {
    const editor = document.getElementById('mail-compose-editor');
    if (!editor) return;
    editor.focus();
    try {
      document.execCommand(cmd, false);
      this.compose.dirty = true;
    } catch { /* ignore */ }
  }

  public async insertLink() {
    const url = await osPrompt({
      title: 'Insert Link',
      message: 'Enter a web URL (https://...) or email address (mailto:...):',
      placeholder: 'https://example.com',
      confirmText: 'Insert'
    });
    if (!url || !url.trim()) return;
    const trimmed = url.trim();
    if (!/^https?:\/\//i.test(trimmed) && !/^mailto:/i.test(trimmed)) {
      await osAlert({ title: 'Invalid Link', message: 'Links must start with https://, http://, or mailto:.' });
      return;
    }
    const editor = document.getElementById('mail-compose-editor');
    if (!editor) return;
    editor.focus();
    try {
      document.execCommand('createLink', false, trimmed);
      this.compose.dirty = true;
    } catch { /* ignore */ }
  }

  public async handleAttachFiles(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    this.syncComposerFromDom();

    const files = Array.from(fileList);
    if (this.compose.attachments.length + files.length > MAX_ATTACHMENTS) {
      this.compose.error = `You can attach up to ${MAX_ATTACHMENTS} files per email.`;
      this.renderComposer();
      return;
    }

    let runningTotal = this.compose.attachments.reduce((s, a) => s + a.size, 0);
    const additions: MailAttachmentUpload[] = [];

    for (const file of files) {
      if (runningTotal + file.size > MAX_TOTAL_ATTACHMENT_BYTES) {
        this.compose.error = 'Total attachment size cannot exceed 10 MB.';
        this.renderComposer();
        return;
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
      additions.push({
        filename: file.name,
        mimeType: file.type || 'application/octet-stream',
        size: file.size,
        dataBase64: base64
      });
      runningTotal += file.size;
    }

    this.compose.attachments = [...this.compose.attachments, ...additions];
    this.compose.dirty = true;
    this.compose.error = null;
    this.renderComposer();
  }

  public toggleAttachMenu() {
    this.attachMenuOpen = !this.attachMenuOpen;
    this.updateAttachMenuSlot();
  }

  public triggerDeviceFilePicker() {
    const input = document.getElementById('mail-native-file-input') as HTMLInputElement | null;
    // Open native file dialog synchronously while user activation is active
    input?.click();
    this.attachMenuOpen = false;
    this.updateAttachMenuSlot();
  }

  public openMashFilePicker() {
    this.syncComposerFromDom();
    this.attachMenuOpen = false;
    this.updateAttachMenuSlot();
    this.mashPickerOpen = true;
    this.mashPickerPath = filesystem.getNode('Home/Desktop') ? 'Home/Desktop' : 'Home';
    this.mashPickerSelected.clear();
    this.mashPickerError = null;
    this.mashPickerBusy = false;
    this.renderPicker();
  }

  public closeMashFilePicker() {
    this.mashPickerOpen = false;
    this.mashPickerSelected.clear();
    this.mashPickerError = null;
    this.mashPickerBusy = false;
    this.renderPicker();
  }

  public navigateMashPicker(path: string) {
    if (!path || !filesystem.getNode(path)) return;
    this.mashPickerPath = path;
    this.mashPickerError = null;
    this.renderPicker();
  }

  public toggleMashPickerFile(fullPath: string) {
    if (this.mashPickerSelected.has(fullPath)) {
      this.mashPickerSelected.delete(fullPath);
    } else {
      this.mashPickerSelected.add(fullPath);
    }
    this.mashPickerError = null;
    this.renderPicker();
  }

  public async attachSelectedMashFiles() {
    if (this.mashPickerBusy || this.mashPickerSelected.size === 0) return;
    this.syncComposerFromDom();

    const paths = Array.from(this.mashPickerSelected);
    if (this.compose.attachments.length + paths.length > MAX_ATTACHMENTS) {
      this.mashPickerError = `You can attach up to ${MAX_ATTACHMENTS} files per email.`;
      this.renderPicker();
      return;
    }

    this.mashPickerBusy = true;
    this.mashPickerError = null;
    this.renderPicker();

    try {
      let runningTotal = this.compose.attachments.reduce((s, a) => s + a.size, 0);
      const additions: MailAttachmentUpload[] = [];

      for (const fullPath of paths) {
        const node = filesystem.getNode(fullPath);
        if (!node || node.type !== 'file') continue;
        const rawContent = await filesystem.ensureFileContent(fullPath);
        const filename = node.name || fullPath.split('/').pop() || 'attachment';

        let mimeType = node.mime || 'application/octet-stream';
        let dataBase64 = '';
        let size = 0;

        if (rawContent.startsWith('data:') && rawContent.includes(';base64,')) {
          const commaIdx = rawContent.indexOf(',');
          const header = rawContent.slice(5, commaIdx);
          const mimePart = header.split(';')[0];
          if (mimePart) mimeType = mimePart;
          dataBase64 = rawContent.slice(commaIdx + 1);
          size = estimateBase64Bytes(dataBase64);
        } else {
          const encoded = encodeUtf8ToBase64(rawContent);
          dataBase64 = encoded.base64;
          size = encoded.byteLength;
          if (!node.mime) mimeType = 'text/plain; charset=utf-8';
        }

        if (runningTotal + size > MAX_TOTAL_ATTACHMENT_BYTES) {
          this.mashPickerBusy = false;
          this.mashPickerError = 'Total attachment size cannot exceed 10 MB.';
          this.renderPicker();
          return;
        }

        additions.push({ filename, mimeType, size, dataBase64 });
        runningTotal += size;
      }

      this.compose.attachments = [...this.compose.attachments, ...additions];
      this.compose.dirty = true;
      this.compose.error = null;
      this.mashPickerOpen = false;
      this.mashPickerSelected.clear();
      this.mashPickerBusy = false;
      this.renderPicker();
      this.renderComposer();
    } catch (err: any) {
      this.mashPickerBusy = false;
      this.mashPickerError = err?.message || 'Unable to load the selected file.';
      this.renderPicker();
    }
  }

  public removeAttachment(idx: number) {
    this.syncComposerFromDom();
    this.compose.attachments = this.compose.attachments.filter((_, i) => i !== idx);
    this.compose.dirty = true;
    this.renderComposer();
  }

  private buildComposePayload(): MailComposePayload {
    this.syncComposerFromDom();
    const htmlBody = this.compose.htmlBody || '';
    const textBody = htmlToPlainText(htmlBody);
    return {
      draftId: this.compose.draftId,
      to: this.compose.to.trim(),
      cc: this.compose.cc.trim() || undefined,
      bcc: this.compose.bcc.trim() || undefined,
      subject: this.compose.subject.trim(),
      htmlBody,
      textBody,
      threadId: this.compose.threadId,
      inReplyTo: this.compose.inReplyTo,
      references: this.compose.references,
      attachments: this.compose.attachments.length > 0 ? this.compose.attachments : undefined
    };
  }

  public async sendCompose() {
    if (this.compose.sending) return;
    const payload = this.buildComposePayload();
    if (!payload.to) {
      this.compose.error = 'Please enter at least one recipient in the To field.';
      this.renderComposer();
      return;
    }

    this.attachMenuOpen = false;
    this.compose.sending = true;
    this.compose.error = null;
    this.renderComposer();

    try {
      await mailService.sendMessage(payload);
      this.compose = this.createEmptyCompose();
      this.mashPickerOpen = false;
      this.renderComposer();
      this.renderPicker();
    } catch (err: any) {
      this.compose.sending = false;
      this.compose.error = err?.message || 'Failed to send email.';
      this.renderComposer();
    }
  }

  public async saveDraft() {
    if (this.compose.savingDraft) return;
    const payload = this.buildComposePayload();
    this.attachMenuOpen = false;
    this.compose.savingDraft = true;
    this.compose.error = null;
    this.renderComposer();

    try {
      const saved = await mailService.saveDraft(payload);
      this.compose.draftId = saved.draftId;
      this.compose.mode = 'draft';
      this.compose.dirty = false;
      this.compose.savingDraft = false;
      this.renderComposer();
    } catch (err: any) {
      this.compose.savingDraft = false;
      this.compose.error = err?.message || 'Failed to save draft.';
      this.renderComposer();
    }
  }

  public async confirmDeleteDraft(draftId: string) {
    const ok = await osConfirm({
      title: 'Delete Draft',
      message: 'Permanently delete this draft?',
      confirmText: 'Delete',
      danger: true
    });
    if (!ok) return;
    await mailService.deleteDraft(draftId);
    if (this.compose.open && this.compose.draftId === draftId) {
      this.compose = this.createEmptyCompose();
      this.attachMenuOpen = false;
      this.mashPickerOpen = false;
      this.renderComposer();
      this.renderPicker();
    }
  }

  public async discardComposer() {
    this.syncComposerFromDom();
    if (this.compose.dirty && (this.compose.to || this.compose.subject || htmlToPlainText(this.compose.htmlBody))) {
      const ok = await osConfirm({
        title: 'Discard Draft',
        message: 'Discard your unsaved changes?',
        confirmText: 'Discard',
        danger: true
      });
      if (!ok) return;
    }
    this.compose = this.createEmptyCompose();
    this.attachMenuOpen = false;
    this.mashPickerOpen = false;
    this.renderComposer();
    this.renderPicker();
  }
}

const mailController = new MashMailController();
if (typeof window !== 'undefined') {
  (window as any).MashMailCtrl = mailController;
}

export const mailApp: AppDefinition = {
  id: 'mail',
  name: 'Mail',
  icon: 'mail',
  width: '1120px',
  height: '700px',
  render: () => `<div id="mash-mail-root" class="relative h-full w-full overflow-hidden bg-slate-950"></div>`,
  onMount: () => {
    mailController.mount();
  },
  onClose: () => {
    mailController.unmount();
  }
};
