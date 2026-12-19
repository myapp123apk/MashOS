// MashOS Automatic File Version History (Files, Docs & Notes)
import { collection, deleteDoc, doc, getDocs, query, setDoc, where } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { notifications } from './notifications.ts';
import { escapeHTML, refreshIcons } from './utils.ts';

export interface FileVersionSnapshot {
  id: string;
  ownerUid: string;
  path: string;
  fileName: string;
  content: string;
  size: number;
  label?: string;
  savedAt: number;
}

const MAX_CONTENT_LEN = 240000;
const MIN_SNAPSHOT_INTERVAL_MS = 12000;
const lastSnapshotAt = new Map<string, number>();
const sessionSnapshots = new Map<string, FileVersionSnapshot[]>();

class VersionHistoryManager {
  public captureSnapshot(path: string, fileName: string, previousContent: string, label = 'Auto-save', force = false) {
    if (!path || !fileName) return;
    if (typeof previousContent !== 'string') return;
    // Skip binary data URLs (audio/image blobs) to keep version docs fast & compact
    if (previousContent.startsWith('data:')) return;
    if (previousContent.length > MAX_CONTENT_LEN) return;

    const now = Date.now();
    const last = lastSnapshotAt.get(path) || 0;
    if (!force && now - last < MIN_SNAPSHOT_INTERVAL_MS) return;
    lastSnapshotAt.set(path, now);

    const uid = auth?.currentUser?.uid || 'guest';
    const id = `ver_${now.toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    const snap: FileVersionSnapshot = {
      id,
      ownerUid: uid,
      path: path.slice(0, 512),
      fileName: fileName.slice(0, 200),
      content: previousContent,
      size: previousContent.length,
      label: label.slice(0, 80),
      savedAt: now
    };

    const existing = sessionSnapshots.get(path) || [];
    sessionSnapshots.set(path, [snap, ...existing].slice(0, 25));

    if (db && auth?.currentUser?.uid) {
      const colPath = `users/${auth.currentUser.uid}/file_versions/${id}`;
      setDoc(doc(db, 'users', auth.currentUser.uid, 'file_versions', id), snap).catch((err: any) => {
        if (String(err?.message || '').toLowerCase().includes('permission')) {
          try { handleFirestoreError(err, OperationType.WRITE, colPath); } catch { /* ignore */ }
        }
      });
    }
  }

  public async listVersions(path: string): Promise<FileVersionSnapshot[]> {
    const uid = auth?.currentUser?.uid;
    const localList = sessionSnapshots.get(path) || [];
    if (!db || !uid) return [...localList].sort((a, b) => b.savedAt - a.savedAt);

    try {
      const q = query(
        collection(db, 'users', uid, 'file_versions'),
        where('ownerUid', '==', uid),
        where('path', '==', path)
      );
      const snap = await getDocs(q);
      const remote = snap.docs.map((d) => d.data() as FileVersionSnapshot);
      const map = new Map<string, FileVersionSnapshot>();
      for (const r of [...remote, ...localList]) {
        if (r && r.id) map.set(r.id, r);
      }
      const merged = Array.from(map.values()).sort((a, b) => b.savedAt - a.savedAt).slice(0, 30);
      sessionSnapshots.set(path, merged);
      return merged;
    } catch {
      return [...localList].sort((a, b) => b.savedAt - a.savedAt);
    }
  }

  public async deleteVersion(path: string, versionId: string) {
    const list = (sessionSnapshots.get(path) || []).filter((v) => v.id !== versionId);
    sessionSnapshots.set(path, list);
    if (db && auth?.currentUser?.uid) {
      await deleteDoc(doc(db, 'users', auth.currentUser.uid, 'file_versions', versionId)).catch(() => {});
    }
  }

  public async openForFile(path: string, onRestore?: (content: string) => void) {
    this.ensureModal();
    const modal = document.getElementById('mash-version-history-modal')!;
    modal.classList.remove('hidden');
    modal.innerHTML = `
      <div class="w-full max-w-2xl glass-dark text-white rounded-3xl border border-white/15 shadow-2xl p-6 text-center text-xs text-slate-300">
        Loading revision history for <span class="font-mono text-sky-300">${escapeHTML(path)}</span>...
      </div>
    `;

    const versions = await this.listVersions(path);
    let selectedIdx = 0;

    const renderBody = () => {
      const selected = versions[selectedIdx] || null;
      modal.innerHTML = `
        <div class="w-full max-w-3xl max-h-[82vh] glass-dark text-white rounded-3xl border border-white/15 shadow-2xl flex flex-col overflow-hidden animate-pop">
          <div class="px-5 py-3.5 border-b border-white/10 bg-white/5 flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <i data-lucide="history" class="w-4 h-4 text-sky-400 shrink-0"></i>
              <div class="min-w-0">
                <h3 class="text-sm font-bold truncate">Version History</h3>
                <p class="text-[10px] font-mono text-slate-400 truncate">${escapeHTML(path)}</p>
              </div>
            </div>
            <button id="vh-close-btn" class="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">✕</button>
          </div>
          ${versions.length === 0
            ? `<div class="p-12 text-center text-xs text-slate-400">No previous revisions saved yet. Snapshots are created automatically when you update a file.</div>`
            : `
              <div class="flex-1 min-h-0 flex flex-col sm:flex-row">
                <div class="sm:w-64 border-b sm:border-b-0 sm:border-r border-white/10 overflow-y-auto p-3 space-y-1.5">
                  ${versions.map((v, i) => `
                    <button data-vh-idx="${i}" class="vh-item w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${i === selectedIdx ? 'bg-sky-500/20 border-sky-400/50 text-white' : 'bg-white/5 hover:bg-white/10 border-white/10 text-slate-300'}">
                      <div class="text-xs font-semibold">${escapeHTML(v.label || 'Snapshot')}</div>
                      <div class="text-[10px] font-mono text-slate-400 mt-0.5">${escapeHTML(new Date(v.savedAt).toLocaleString())}</div>
                      <div class="text-[10px] text-sky-300 mt-0.5">${v.size.toLocaleString()} chars</div>
                    </button>
                  `).join('')}
                </div>
                <div class="flex-1 min-h-0 flex flex-col p-4 gap-3">
                  <pre class="flex-1 min-h-[180px] overflow-auto p-3 rounded-2xl bg-black/50 border border-white/10 text-[11px] font-mono text-slate-200 whitespace-pre-wrap break-words">${escapeHTML(selected?.content || '')}</pre>
                  <div class="flex items-center justify-between gap-2">
                    <button id="vh-delete-btn" class="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-rose-500/30 text-xs text-rose-200 cursor-pointer">Delete Snapshot</button>
                    <button id="vh-restore-btn" class="px-4 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-xs font-bold cursor-pointer">Restore This Version</button>
                  </div>
                </div>
              </div>
            `
          }
        </div>
      `;
      refreshIcons(modal);

      modal.querySelector('#vh-close-btn')?.addEventListener('click', () => modal.classList.add('hidden'));
      modal.querySelectorAll('.vh-item').forEach((btn) => {
        btn.addEventListener('click', () => {
          selectedIdx = Number((btn as HTMLElement).dataset.vhIdx || '0');
          renderBody();
        });
      });
      modal.querySelector('#vh-delete-btn')?.addEventListener('click', async () => {
        if (!selected) return;
        await this.deleteVersion(path, selected.id);
        versions.splice(selectedIdx, 1);
        selectedIdx = Math.max(0, selectedIdx - 1);
        renderBody();
      });
      modal.querySelector('#vh-restore-btn')?.addEventListener('click', () => {
        if (!selected) return;
        const fs = (window as any).filesystem;
        const parts = path.split('/');
        const fileName = parts.pop() || selected.fileName;
        const folder = parts.join('/') || 'Home/Documents';
        const current = fs?.getNode(path);
        if (current && current.type === 'file') {
          this.captureSnapshot(path, fileName, current.content || '', 'Before restore', true);
        }
        fs?.saveFile(folder, fileName, selected.content, current?.mime || 'text/plain');
        if (onRestore) onRestore(selected.content);
        notifications.add('Version Restored', `Restored ${fileName} from ${new Date(selected.savedAt).toLocaleTimeString()}.`, 'success');
        (window as any).MashFilesUI?.refresh?.();
        modal.classList.add('hidden');
      });
    };

    renderBody();
  }

  private ensureModal() {
    if (document.getElementById('mash-version-history-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'mash-version-history-modal';
    modal.className = 'hidden fixed inset-0 z-[4300] bg-black/65 backdrop-blur-md flex items-center justify-center p-4';
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
    document.body.appendChild(modal);
  }
}

export const versionHistory = new VersionHistoryManager();
