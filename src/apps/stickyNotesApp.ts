// MashOS Desktop Sticky Notes Application
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from '../core/firebase.ts';
import { filesystem } from '../core/filesystem.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { appChangeTracker } from '../core/appChangeTracker.ts';

export interface StickyNote {
  id: string;
  title: string;
  content: string;
  color: 'yellow' | 'green' | 'blue' | 'pink' | 'purple';
  updatedAt: number;
}

function defaultStickyNotes(): StickyNote[] {
  return [
    {
      id: 'note-1',
      title: 'Project Ideas',
      content: '• Build interactive terminal scripts\n• Organize desktop documents\n• Test multi-tasking workspace',
      color: 'yellow',
      updatedAt: Date.now()
    },
    {
      id: 'note-2',
      title: 'Shortcuts Reminder',
      content: 'Alt + Left: Snap Left\nAlt + Right: Snap Right\nCtrl + Space: Spotlight',
      color: 'blue',
      updatedAt: Date.now()
    },
    {
      id: 'note-3',
      title: 'Meeting Notes',
      content: 'Review OS v1.8.0 features with team at 4:00 PM.',
      color: 'green',
      updatedAt: Date.now()
    }
  ];
}

const stickyNotesByUser = new Map<string, StickyNote[]>();
const stickyDeletedByUser = new Map<string, Set<string>>();

export function getSyncedStickyNotes(): StickyNote[] {
  const key = filesystem.getUserKey();
  if (!stickyNotesByUser.has(key)) {
    stickyNotesByUser.set(key, defaultStickyNotes());
  }
  return [...(stickyNotesByUser.get(key) || [])];
}

export async function syncStickyNotesCloudNow(): Promise<StickyNote[]> {
  const userKey = filesystem.getUserKey();
  if (!stickyNotesByUser.has(userKey)) {
    stickyNotesByUser.set(userKey, defaultStickyNotes());
  }
  const uid = auth?.currentUser?.uid;
  if (!db || !uid) return getSyncedStickyNotes();
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'app_stickynotes', 'main'));
    const delSet = stickyDeletedByUser.get(userKey) || new Set<string>();
    const current = getSyncedStickyNotes();
    if (snap.exists()) {
      const data = snap.data();
      if (Array.isArray(data.deletedIds)) {
        data.deletedIds.forEach((id: string) => delSet.add(id));
        stickyDeletedByUser.set(userKey, delSet);
      }
      if (Array.isArray(data.notes)) {
        const existingMap = new Map<string, StickyNote>(
          current.filter((n: StickyNote) => !delSet.has(n.id)).map((n: StickyNote) => [n.id, n])
        );
        for (const rn of data.notes as StickyNote[]) {
          if (rn && !delSet.has(rn.id)) {
            const loc = existingMap.get(rn.id);
            if (!loc || (rn.updatedAt || 0) > (loc.updatedAt || 0)) {
              existingMap.set(rn.id, rn);
            }
          }
        }
        stickyNotesByUser.set(userKey, Array.from(existingMap.values()));
      }
    }
  } catch { /* ignore */ }
  return getSyncedStickyNotes();
}

export async function persistStickyNotesCloudNow(notes: StickyNote[], deletedIds?: string[]): Promise<void> {
  const userKey = filesystem.getUserKey();
  const delSet = stickyDeletedByUser.get(userKey) || new Set<string>();
  if (deletedIds) deletedIds.forEach(id => delSet.add(id));
  stickyDeletedByUser.set(userKey, delSet);
  const clean = notes.filter(n => !delSet.has(n.id));
  stickyNotesByUser.set(userKey, clean);
  const uid = auth?.currentUser?.uid;
  if (db && uid) {
    try {
      await setDoc(doc(db, 'users', uid, 'app_stickynotes', 'main'), {
        ownerUid: uid,
        notes: clean.slice(0, 300),
        deletedIds: Array.from(delSet).slice(-300),
        updatedAt: Date.now()
      }, { merge: true });
    } catch { /* ignore */ }
  }
  if ((window as any).MashStickyCtrl) {
    (window as any).MashStickyCtrl.notes = [...clean];
    (window as any).MashStickyCtrl.render?.();
  }
}

export function addSyncedStickyNote(input: { title?: string; content?: string; color?: StickyNote['color'] }): StickyNote {
  const notes = getSyncedStickyNotes();
  const note: StickyNote = {
    id: `note-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    title: (input.title || 'Voice Sticky Note').trim(),
    content: input.content || '',
    color: input.color || 'yellow',
    updatedAt: Date.now()
  };
  notes.unshift(note);
  appChangeTracker.recordStickyNoteCreated(note.id);
  void persistStickyNotesCloudNow(notes);
  return note;
}

export async function removeSyncedStickyNotesByIds(ids: string[]): Promise<void> {
  if (!Array.isArray(ids) || ids.length === 0) return;
  const idSet = new Set(ids);
  const current = getSyncedStickyNotes();
  const next = current.filter((n) => !idSet.has(n.id));
  if (next.length === current.length) return;
  await persistStickyNotesCloudNow(next, ids);
}

if (typeof window !== 'undefined') {
  window.addEventListener('mashos_before_logout', () => {
    stickyNotesByUser.clear();
    stickyDeletedByUser.clear();
  });
}

export const stickyNotesApp: AppDefinition = {
  id: 'stickynotes',
  name: 'Sticky Notes',
  icon: 'sticky-note',
  width: '640px',
  height: '460px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-900 text-slate-100 font-sans text-xs select-none" id="mash-sticky-root">
        <!-- Top Toolbar -->
        <div class="h-10 bg-slate-950 border-b border-slate-800 px-3 flex items-center justify-between">
          <div class="flex items-center space-x-2">
            <button onclick="window.MashStickyCtrl.addNote()"
              class="px-3 py-1 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl flex items-center space-x-1.5 transition cursor-pointer font-bold shadow-xs">
              <i data-lucide="plus" class="w-3.5 h-3.5"></i>
              <span>New Note</span>
            </button>
            <span class="text-xs text-slate-400" id="sticky-count-label">3 notes</span>
          </div>

          <div class="flex items-center space-x-2 text-[10px] text-slate-500">
            <span>Auto-saved to MashOS Cloud</span>
          </div>
        </div>

        <!-- Notes Grid -->
        <div class="flex-1 p-4 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3.5" id="sticky-notes-grid">
          <!-- Populated by JS -->
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashStickyCtrl = {
      notes: [] as StickyNote[],

      init() {
        this.load();
        this.render();
        void this.syncCloud();
      },

      load() {
        this.notes = getSyncedStickyNotes();
      },

      save(deletedId?: string) {
        const userKey = filesystem.getUserKey();
        const delSet = stickyDeletedByUser.get(userKey) || new Set<string>();
        if (deletedId) delSet.add(deletedId);
        stickyDeletedByUser.set(userKey, delSet);
        stickyNotesByUser.set(userKey, [...this.notes]);
        void this.syncCloud();
      },

      async syncCloud() {
        const userKey = filesystem.getUserKey();
        const uid = auth?.currentUser?.uid;
        if (!db || !uid) return;
        try {
          const docRef = doc(db, 'users', uid, 'app_stickynotes', 'main');
          const snap = await getDoc(docRef);
          const delSet = stickyDeletedByUser.get(userKey) || new Set<string>();
          if (snap.exists()) {
            const data = snap.data();
            if (Array.isArray(data.deletedIds)) {
              data.deletedIds.forEach((id: string) => delSet.add(id));
              stickyDeletedByUser.set(userKey, delSet);
            }
            if (Array.isArray(data.notes)) {
              const existingMap = new Map<string, StickyNote>(
                this.notes.filter((n: StickyNote) => !delSet.has(n.id)).map((n: StickyNote) => [n.id, n] as [string, StickyNote])
              );
              let changed = existingMap.size !== this.notes.length;
              for (const rn of data.notes) {
                if (rn && !delSet.has(rn.id)) {
                  const loc = existingMap.get(rn.id);
                  if (!loc || (rn.updatedAt || 0) > (loc.updatedAt || 0)) {
                    existingMap.set(rn.id, rn);
                    changed = true;
                  }
                }
              }
              if (changed) {
                this.notes = Array.from(existingMap.values());
                stickyNotesByUser.set(userKey, [...this.notes]);
                this.render();
              }
            }
          }
          await setDoc(docRef, {
            ownerUid: uid,
            notes: this.notes.filter((n: StickyNote) => !delSet.has(n.id)).slice(0, 300),
            deletedIds: Array.from(delSet).slice(-300),
            updatedAt: Date.now()
          }, { merge: true });
        } catch { /* ignore */ }
      },

      addNote() {
        const colors: Array<StickyNote['color']> = ['yellow', 'green', 'blue', 'pink', 'purple'];
        const chosenColor = colors[this.notes.length % colors.length];
        const newNote: StickyNote = {
          id: `note-${Date.now()}`,
          title: 'Quick Note',
          content: '',
          color: chosenColor,
          updatedAt: Date.now()
        };
        this.notes.unshift(newNote);
        this.save();
        this.render();
      },

      deleteNote(id: string) {
        this.notes = this.notes.filter((n: StickyNote) => n.id !== id);
        this.save(id);
        this.render();
      },

      updateNote(id: string, field: 'title' | 'content' | 'color', val: string) {
        const note = this.notes.find((n: StickyNote) => n.id === id);
        if (!note) return;
        (note as any)[field] = val;
        note.updatedAt = Date.now();
        this.save();
      },

      render() {
        const container = document.getElementById('sticky-notes-grid');
        const countLabel = document.getElementById('sticky-count-label');
        if (!container) return;

        if (countLabel) countLabel.innerText = `${this.notes.length} notes`;

        const colorClasses: Record<string, { bg: string; text: string; border: string }> = {
          yellow: { bg: 'bg-amber-100 text-amber-950', text: 'text-amber-900', border: 'border-amber-200' },
          green: { bg: 'bg-emerald-100 text-emerald-950', text: 'text-emerald-900', border: 'border-emerald-200' },
          blue: { bg: 'bg-sky-100 text-sky-950', text: 'text-sky-900', border: 'border-sky-200' },
          pink: { bg: 'bg-pink-100 text-pink-950', text: 'text-pink-900', border: 'border-pink-200' },
          purple: { bg: 'bg-purple-100 text-purple-950', text: 'text-purple-900', border: 'border-purple-200' }
        };

        container.innerHTML = this.notes.map((note: StickyNote) => {
          const c = colorClasses[note.color] || colorClasses.yellow;
          return `
            <div class="${c.bg} p-3.5 rounded-2xl shadow-md border ${c.border} flex flex-col h-48 transition group">
              <!-- Header -->
              <div class="flex items-center justify-between pb-1.5 border-b border-black/10 mb-2">
                <input type="text" value="${escapeHTML(note.title)}"
                  data-note-id="${escapeHTML(note.id)}"
                  oninput="window.MashStickyCtrl.updateNote(this.dataset.noteId, 'title', this.value)"
                  class="font-bold text-xs bg-transparent outline-none flex-1 truncate" />
                <button data-note-id="${escapeHTML(note.id)}" onclick="window.MashStickyCtrl.deleteNote(this.dataset.noteId)"
                  class="opacity-40 group-hover:opacity-100 text-black/60 hover:text-rose-600 transition cursor-pointer p-0.5 rounded">
                  ✕
                </button>
              </div>

              <!-- Content Area -->
              <textarea
                data-note-id="${escapeHTML(note.id)}"
                oninput="window.MashStickyCtrl.updateNote(this.dataset.noteId, 'content', this.value)"
                class="flex-1 bg-transparent resize-none outline-none text-[11px] leading-relaxed font-sans">${escapeHTML(note.content)}</textarea>

              <!-- Color Dot Selector -->
              <div class="pt-2 border-t border-black/10 flex items-center justify-between text-[9px] text-black/40">
                <div class="flex items-center space-x-1.5">
                  ${['yellow', 'green', 'blue', 'pink', 'purple'].map(col => `
                    <button data-note-id="${escapeHTML(note.id)}" data-color="${escapeHTML(col)}"
                      onclick="window.MashStickyCtrl.updateNote(this.dataset.noteId, 'color', this.dataset.color); window.MashStickyCtrl.render();"
                      class="w-3 h-3 rounded-full cursor-pointer transition hover:scale-125 ${col === note.color ? 'ring-2 ring-black/30' : ''}"
                      style="background-color: ${col === 'yellow' ? '#fef08a' : col === 'green' ? '#a7f3d0' : col === 'blue' ? '#bae6fd' : col === 'pink' ? '#fbcfe8' : '#e9d5ff'};">
                    </button>
                  `).join('')}
                </div>
                <span>${new Date(note.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            </div>
          `;
        }).join('');

        refreshIcons(container);
      }
    };

    (window as any).MashStickyNotesCtrl = (window as any).MashStickyCtrl;
    (window as any).MashStickyCtrl.init();
    refreshIcons(document.getElementById('mash-sticky-root'));
  }
};
