// MashOS Live Collaboration & Share Links Manager
// Real-time Firestore onSnapshot sync for Docs, Notes, and Board via shareable links (?share=<id>)
import { collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, where, type Unsubscribe } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { notifications } from './notifications.ts';
import { escapeHTML, refreshIcons, sanitizeRichHtml } from './utils.ts';
import { appChangeTracker } from './appChangeTracker.ts';

export type SharedDocKind = 'docs' | 'notes' | 'board';
export type SharedPermission = 'view' | 'edit';

export interface SharedDocRecord {
  shareId: string;
  ownerUid: string;
  ownerName?: string;
  kind: SharedDocKind;
  title: string;
  content: string;
  permission: SharedPermission;
  lastEditedByUid?: string;
  lastEditedByName?: string;
  createdAt: number;
  updatedAt: number;
}

class CollabManager {
  private activeUnsub: Unsubscribe | null = null;
  private activeShareId: string | null = null;
  private activeKind: SharedDocKind | null = null;
  private pushTimers = new Map<string, any>();
  private lastRemoteUpdatedAt = 0;

  public getActiveShareId(kind?: SharedDocKind): string | null {
    if (kind && this.activeKind !== kind) return null;
    return this.activeShareId;
  }

  public getDisplayName(): string {
    const user = auth?.currentUser;
    return (user?.displayName || user?.email?.split('@')[0] || 'Collaborator').slice(0, 100);
  }

  public buildShareUrl(shareId: string): string {
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?share=${encodeURIComponent(shareId)}`;
  }

  public async createShare(kind: SharedDocKind, title: string, content: string, permission: SharedPermission = 'edit'): Promise<SharedDocRecord | null> {
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) {
      notifications.add('Live Collaboration', 'Please sign in to create a shareable live link.', 'warning');
      return null;
    }

    const rand = crypto.getRandomValues(new Uint8Array(12));
    const shareId = `sh_${Array.from(rand, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    const now = Date.now();
    const rec: SharedDocRecord = {
      shareId,
      ownerUid: uid,
      ownerName: this.getDisplayName(),
      kind,
      title: (title || 'Untitled').slice(0, 200),
      content: String(content || '').slice(0, 490000),
      permission,
      lastEditedByUid: uid,
      lastEditedByName: this.getDisplayName(),
      createdAt: now,
      updatedAt: now
    };

    const docPath = `shared_docs/${shareId}`;
    try {
      await setDoc(doc(db, 'shared_docs', shareId), rec);
      const ownerAppId = appChangeTracker.getActiveApp() || (kind === 'docs' || kind === 'board' ? kind : '');
      if (ownerAppId) {
        appChangeTracker.recordShareCreated(ownerAppId, shareId);
      }
      notifications.add('Share Link Ready', `Created live ${kind} link (${permission} access).`, 'success');
      return rec;
    } catch (err: any) {
      try { handleFirestoreError(err, OperationType.CREATE, docPath); } catch { /* ignore */ }
      notifications.add('Share Failed', 'Could not publish shared document.', 'error');
      return null;
    }
  }

  public async listMyShares(kind?: SharedDocKind): Promise<SharedDocRecord[]> {
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return [];
    try {
      const q = query(collection(db, 'shared_docs'), where('ownerUid', '==', uid));
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => d.data() as SharedDocRecord)
        .filter((d) => !kind || d.kind === kind)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    } catch {
      return [];
    }
  }

  public async revokeShare(shareId: string) {
    if (!db || !auth?.currentUser?.uid) return;
    await deleteDoc(doc(db, 'shared_docs', shareId)).catch(() => {});
    if (this.activeShareId === shareId) this.disconnect();
    notifications.add('Share Revoked', 'Share link has been deleted.', 'info');
  }

  public connectLive(
    shareId: string,
    kind: SharedDocKind,
    onRemoteUpdate: (rec: SharedDocRecord) => void
  ) {
    this.disconnect();
    if (!db || !auth?.currentUser?.uid) return;

    this.activeShareId = shareId;
    this.activeKind = kind;
    this.lastRemoteUpdatedAt = 0;

    const docRef = doc(db, 'shared_docs', shareId);
    this.activeUnsub = onSnapshot(
      docRef,
      (snap) => {
        if (!snap.exists()) {
          notifications.add('Live Session Ended', 'This shared document was removed by its owner.', 'warning');
          this.disconnect();
          return;
        }
        const data = snap.data() as SharedDocRecord;
        if (data.updatedAt <= this.lastRemoteUpdatedAt) return;
        this.lastRemoteUpdatedAt = data.updatedAt;
        // Skip echoing back our own very recent push
        if (data.lastEditedByUid === auth?.currentUser?.uid && Date.now() - data.updatedAt < 1200) {
          return;
        }
        onRemoteUpdate(data);
      },
      (err) => {
        try { handleFirestoreError(err, OperationType.GET, `shared_docs/${shareId}`); } catch { /* ignore */ }
      }
    );
  }

  public pushLiveEdit(shareId: string, title: string, content: string) {
    const uid = auth?.currentUser?.uid;
    if (!db || !uid || !shareId) return;
    const prev = this.pushTimers.get(shareId);
    if (prev) clearTimeout(prev);

    const t = setTimeout(async () => {
      this.pushTimers.delete(shareId);
      const now = Date.now();
      this.lastRemoteUpdatedAt = now;
      try {
        await updateDoc(doc(db!, 'shared_docs', shareId), {
          title: (title || 'Untitled').slice(0, 200),
          content: String(content || '').slice(0, 490000),
          lastEditedByUid: uid,
          lastEditedByName: this.getDisplayName(),
          updatedAt: now
        });
      } catch (err: any) {
        if (String(err?.message || '').toLowerCase().includes('permission')) {
          try { handleFirestoreError(err, OperationType.UPDATE, `shared_docs/${shareId}`); } catch { /* ignore */ }
        }
      }
    }, 350);
    this.pushTimers.set(shareId, t);
  }

  public disconnect() {
    if (this.activeUnsub) {
      this.activeUnsub();
      this.activeUnsub = null;
    }
    this.activeShareId = null;
    this.activeKind = null;
  }

  public async checkUrlShareParam() {
    try {
      const params = new URLSearchParams(window.location.search);
      const shareId = params.get('share');
      if (!shareId || !db) return;
      if (!auth?.currentUser?.uid) {
        notifications.add('Shared Link Detected', 'Sign in to open the live shared document.', 'info');
        return;
      }
      const snap = await getDoc(doc(db, 'shared_docs', shareId));
      if (!snap.exists()) {
        notifications.add('Share Link Invalid', 'This shared document was not found.', 'warning');
        return;
      }
      const rec = snap.data() as SharedDocRecord;
      this.openSharedRecord(rec);
    } catch { /* ignore */ }
  }

  public openSharedRecord(rec: SharedDocRecord) {
    const core = (window as any).MashCore;
    if (rec.kind === 'docs') {
      (window as any)._activeOpenFile = { name: `${rec.title}.mdoc`, content: rec.content };
      core?.apps?.open('docs');
      setTimeout(() => {
        const titleEl = document.getElementById('doc-title-input') as HTMLInputElement | null;
        const editorEl = document.getElementById('doc-editor');
        const statusEl = document.getElementById('doc-save-status');
        if (titleEl) titleEl.value = rec.title;
        if (editorEl) editorEl.innerHTML = sanitizeRichHtml(rec.content);
        if (statusEl) statusEl.innerText = `Live • ${rec.permission === 'edit' ? 'Editing' : 'View Only'}`;
        this.connectLive(rec.shareId, 'docs', (remote) => {
          if (titleEl && document.activeElement !== titleEl) titleEl.value = remote.title;
          if (editorEl && document.activeElement !== editorEl) editorEl.innerHTML = sanitizeRichHtml(remote.content);
          if (statusEl) statusEl.innerText = `Synced from ${remote.lastEditedByName || 'collaborator'}`;
        });
      }, 150);
    } else if (rec.kind === 'notes') {
      (window as any)._activeOpenFile = { name: `${rec.title}.txt`, content: rec.content };
      core?.apps?.open('notes');
      setTimeout(() => {
        const nameEl = document.getElementById('note-filename-input') as HTMLInputElement | null;
        const areaEl = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
        const statusEl = document.getElementById('note-save-status');
        if (nameEl) nameEl.value = `${rec.title}.txt`;
        if (areaEl) areaEl.value = rec.content;
        if (statusEl) statusEl.innerText = `Live • ${rec.permission === 'edit' ? 'Editing' : 'View Only'}`;
        this.connectLive(rec.shareId, 'notes', (remote) => {
          if (nameEl && document.activeElement !== nameEl) nameEl.value = `${remote.title}.txt`;
          if (areaEl && document.activeElement !== areaEl) areaEl.value = remote.content;
          if (statusEl) statusEl.innerText = `Synced from ${remote.lastEditedByName || 'collaborator'}`;
        });
      }, 150);
    } else {
      core?.apps?.open('board');
      notifications.add('Shared Board', `Opened board link "${rec.title}".`, 'info');
    }
  }

  public async openShareModal(kind: SharedDocKind, getTitle: () => string, getContent: () => string, onConnected?: (rec: SharedDocRecord) => void) {
    this.ensureModal();
    const modal = document.getElementById('mash-collab-modal')!;
    modal.classList.remove('hidden');

    const myShares = await this.listMyShares(kind);
    const activeId = this.getActiveShareId(kind);

    modal.innerHTML = `
      <div class="w-full max-w-lg glass-dark text-white rounded-3xl border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[82vh] animate-pop">
        <div class="px-5 py-3.5 border-b border-white/10 bg-white/5 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <i data-lucide="users" class="w-4 h-4 text-sky-400"></i>
            <div>
              <h3 class="text-sm font-bold">Live Collaboration &amp; Share</h3>
              <p class="text-[10px] text-slate-400">Real-time sync via unguessable Firestore share link</p>
            </div>
          </div>
          <button id="cm-close" class="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">✕</button>
        </div>

        <div class="p-4 space-y-3 border-b border-white/10">
          <div class="flex items-center gap-2">
            <select id="cm-perm" class="h-9 px-3 rounded-xl bg-slate-900 border border-white/15 text-xs outline-none">
              <option value="edit">Anyone with link can edit</option>
              <option value="view">Anyone with link can view</option>
            </select>
            <button id="cm-create-btn" class="flex-1 h-9 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-bold cursor-pointer">
              Create Live Share Link
            </button>
          </div>
          <div id="cm-new-link-box" class="hidden p-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center gap-2">
            <input id="cm-new-link-input" readonly class="flex-1 bg-transparent text-[11px] font-mono text-emerald-200 outline-none" />
            <button id="cm-copy-new-btn" class="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold cursor-pointer">Copy</button>
          </div>
        </div>

        <div class="flex-1 overflow-y-auto p-4 space-y-2">
          <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Your Shared ${escapeHTML(kind)} (${myShares.length})</div>
          ${myShares.length === 0
            ? `<div class="py-6 text-center text-xs text-slate-400">No active share links yet.</div>`
            : myShares.map((s) => `
              <div class="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="text-xs font-semibold text-white truncate">${escapeHTML(s.title)} ${s.shareId === activeId ? '<span class="text-emerald-400 font-mono text-[10px]">• LIVE</span>' : ''}</div>
                  <div class="text-[10px] text-slate-400 font-mono">${escapeHTML(s.permission.toUpperCase())} • ${escapeHTML(s.shareId.slice(0, 12))}…</div>
                </div>
                <div class="flex items-center gap-1 shrink-0">
                  <button data-cm-copy="${escapeHTML(this.buildShareUrl(s.shareId))}" class="cm-copy-btn px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">Copy Link</button>
                  <button data-cm-revoke="${escapeHTML(s.shareId)}" class="cm-revoke-btn px-2 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/40 text-rose-200 text-[10px] cursor-pointer">Revoke</button>
                </div>
              </div>
            `).join('')
          }
        </div>
      </div>
    `;
    refreshIcons(modal);

    modal.querySelector('#cm-close')?.addEventListener('click', () => modal.classList.add('hidden'));
    modal.querySelector('#cm-create-btn')?.addEventListener('click', async () => {
      const perm = ((modal.querySelector('#cm-perm') as HTMLSelectElement)?.value || 'edit') as SharedPermission;
      const rec = await this.createShare(kind, getTitle(), getContent(), perm);
      if (!rec) return;
      const url = this.buildShareUrl(rec.shareId);
      const box = modal.querySelector('#cm-new-link-box');
      const inp = modal.querySelector('#cm-new-link-input') as HTMLInputElement | null;
      if (inp) inp.value = url;
      box?.classList.remove('hidden');
      try { await navigator.clipboard?.writeText(url); } catch { /* ignore */ }
      if (onConnected) onConnected(rec);
    });
    modal.querySelector('#cm-copy-new-btn')?.addEventListener('click', () => {
      const inp = modal.querySelector('#cm-new-link-input') as HTMLInputElement | null;
      if (inp?.value) {
        void navigator.clipboard?.writeText(inp.value);
        notifications.add('Copied', 'Live collaboration link copied to clipboard.', 'success');
      }
    });
    modal.querySelectorAll('.cm-copy-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const u = (btn as HTMLElement).dataset.cmCopy || '';
        if (u) {
          void navigator.clipboard?.writeText(u);
          notifications.add('Copied', 'Share link copied.', 'success');
        }
      });
    });
    modal.querySelectorAll('.cm-revoke-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = (btn as HTMLElement).dataset.cmRevoke || '';
        if (!id) return;
        await this.revokeShare(id);
        void this.openShareModal(kind, getTitle, getContent, onConnected);
      });
    });
  }

  private ensureModal() {
    if (document.getElementById('mash-collab-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'mash-collab-modal';
    modal.className = 'hidden fixed inset-0 z-[4350] bg-black/65 backdrop-blur-md flex items-center justify-center p-4';
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
    document.body.appendChild(modal);
  }
}

export const collabManager = new CollabManager();
