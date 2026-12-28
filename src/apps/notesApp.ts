import { filesystem } from '../core/filesystem.ts';
import { osPrompt } from '../core/osDialog.ts';
import { userCloudSync } from '../core/userCloudSync.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML } from '../core/utils.ts';

export const notesApp: AppDefinition = {
  id: 'notes',
  name: 'Notes',
  icon: 'file-text',
  width: '560px',
  height: '420px',
  render() {
    const activeFile = (window as any)._activeOpenFile;
    const initialName = activeFile ? activeFile.name : 'Untitled.txt';
    const savedDraft = userCloudSync.getAppState<{ content?: string }>('notes_draft', { content: '' })?.content || '';
    const initialContent = activeFile ? activeFile.content : savedDraft;

    return `
      <div class="flex-1 flex flex-col h-full bg-amber-50/40 text-gray-800" id="mash-edit-main">
        <!-- Top Toolbar -->
        <div class="bg-amber-100/70 border-b border-amber-200/60 p-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div class="flex items-center space-x-2">
            <input type="text" id="note-filename-input" value="${escapeHTML(initialName)}"
              class="bg-white/80 border border-amber-200 px-2 py-1 rounded text-xs font-semibold text-gray-800 outline-none focus:ring-1 focus:ring-amber-500 w-36 sm:w-48" />
            <span id="note-stats" class="text-gray-500 text-[11px]">0 words | 0 chars</span>
          </div>

          <div class="flex items-center space-x-1.5">
            <button onclick="window.MashEditCtrl.newFile()" class="px-2 py-1 bg-white hover:bg-amber-50 border border-amber-200 rounded text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="file-plus" class="w-3 h-3 text-amber-600"></i>
              <span>New</span>
            </button>
            <button onclick="window.MashEditCtrl.openHistory()" title="Version History" class="px-2 py-1 bg-white hover:bg-amber-50 border border-amber-200 rounded text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="history" class="w-3 h-3 text-sky-600"></i>
              <span class="hidden sm:inline">History</span>
            </button>
            <button onclick="window.MashEditCtrl.shareLive()" title="Live Collaboration Share Link" class="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded text-emerald-700 transition cursor-pointer flex items-center space-x-1 font-medium">
              <i data-lucide="users" class="w-3 h-3 text-emerald-600"></i>
              <span class="hidden sm:inline">Share</span>
            </button>
            <button onclick="window.MashEditCtrl.saveToMashOS()" class="px-2.5 py-1 bg-amber-600 hover:bg-amber-700 text-white rounded font-medium shadow-xs transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="save" class="w-3 h-3"></i>
              <span>Save</span>
            </button>
            <button onclick="window.MashEditCtrl.saveAs()" class="px-2 py-1 bg-white hover:bg-amber-50 border border-amber-200 rounded text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <span>Save As...</span>
            </button>
            <button onclick="window.MashEditCtrl.downloadPhysical()" title="Download to computer" class="p-1 hover:bg-amber-200/50 rounded text-gray-600 transition cursor-pointer">
              <i data-lucide="download" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>

        <!-- Textarea -->
        <textarea id="note-textarea"
          oninput="window.MashEditCtrl.onInput(this)"
          class="flex-1 p-4 bg-transparent text-gray-800 text-sm font-mono-mash outline-none resize-none leading-relaxed"
          placeholder="Type notes or code here...">${escapeHTML(initialContent)}</textarea>

        <!-- Status footer -->
        <div class="bg-amber-100/40 border-t border-amber-200/40 px-3 py-1 text-[11px] text-gray-500 flex justify-between">
          <span id="note-save-status">Cloud Synced to Home/Documents</span>
          <span>UTF-8 • Plaintext / Code</span>
        </div>
      </div>
    `;
  },
  onMount() {
    const mountedFile = (window as any)._activeOpenFile || null;
    (window as any).MashEditCtrl = {
      _mountedFile: mountedFile,
      debounceTimer: null,

      onInput(el: HTMLTextAreaElement) {
        this.updateStats(el);
        const status = document.getElementById('note-save-status');
        if (status) status.innerText = "Unsaved changes...";

        userCloudSync.setAppState('notes_draft', { content: el.value });

        const collab = (window as any).CollabMgr;
        const shareId = collab?.getActiveShareId?.('notes');
        if (shareId) {
          const nameInput = document.getElementById('note-filename-input') as HTMLInputElement | null;
          collab.pushLiveEdit(shareId, (nameInput?.value || 'Note').replace(/\.[^/.]+$/, ''), el.value);
        }

        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          this.saveToMashOS(true);
        }, 3000);
      },

      openHistory() {
        const nameInput = document.getElementById('note-filename-input') as HTMLInputElement | null;
        let filename = (nameInput?.value.trim() || 'Note.txt').replace(/[\\/:*?"<>|]/g, '');
        if (!filename.includes('.')) filename += '.txt';
        void (window as any).VersionHistory?.openForFile(`Home/Documents/${filename}`, (content: string) => {
          const ta = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
          if (ta) ta.value = content;
          this.updateStats(ta || undefined);
        });
      },

      shareLive() {
        const collab = (window as any).CollabMgr;
        collab?.openShareModal?.(
          'notes',
          () => ((document.getElementById('note-filename-input') as HTMLInputElement | null)?.value?.trim() || 'Note').replace(/\.[^/.]+$/, ''),
          () => (document.getElementById('note-textarea') as HTMLTextAreaElement | null)?.value || '',
          (rec: any) => {
            collab.connectLive(rec.shareId, 'notes', (remote: any) => {
              const nameEl = document.getElementById('note-filename-input') as HTMLInputElement | null;
              const areaEl = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
              const statusEl = document.getElementById('note-save-status');
              if (nameEl && document.activeElement !== nameEl) nameEl.value = `${remote.title}.txt`;
              if (areaEl && document.activeElement !== areaEl) areaEl.value = remote.content;
              if (statusEl) statusEl.innerText = `Synced from ${remote.lastEditedByName || 'collaborator'}`;
            });
          }
        );
      },

      updateStats(el?: HTMLTextAreaElement) {
        const textarea = el || (document.getElementById('note-textarea') as HTMLTextAreaElement | null);
        const statsEl = document.getElementById('note-stats');
        if (!textarea || !statsEl) return;
        const txt = textarea.value.trim();
        const words = txt ? txt.split(/\s+/).length : 0;
        statsEl.innerText = `${words} words | ${textarea.value.length} chars`;
      },

      loadNote(filename: string, content: string, path?: string) {
        const nameInput = document.getElementById('note-filename-input') as HTMLInputElement | null;
        const textarea = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
        const status = document.getElementById('note-save-status');
        if (nameInput) nameInput.value = filename;
        if (textarea) textarea.value = content;
        if (status) status.innerText = path ? `Loaded ${path}` : `Loaded ${filename}`;
        this.updateStats(textarea || undefined);
        userCloudSync.setAppState('notes_draft', { content });
      },

      newFile() {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
        (window as any)._activeOpenFile = null;
        const nameInput = document.getElementById('note-filename-input') as HTMLInputElement | null;
        const textarea = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
        const status = document.getElementById('note-save-status');
        if (nameInput) nameInput.value = 'New Note.txt';
        if (textarea) textarea.value = '';
        if (status) status.innerText = 'New Note';
        userCloudSync.setAppState('notes_draft', { content: '' });
        this.updateStats();
      },

      saveToMashOS(isAuto = false) {
        const nameInput = document.getElementById('note-filename-input') as HTMLInputElement | null;
        const textarea = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
        const status = document.getElementById('note-save-status');
        if (!textarea) return;

        const activeFile = (window as any)._activeOpenFile;
        // If it is an automatic typing debounce and the user hasn't explicitly opened/saved a real file, do not create an unsolicited file on disk
        if (isAuto && !activeFile) {
          userCloudSync.setAppState('notes_draft', { content: textarea.value });
          if (status) status.innerText = "Draft Cloud Synced";
          return;
        }

        let filename = (nameInput?.value.trim() || (activeFile ? activeFile.name : 'Note.txt')).replace(/[\\/:*?"<>|]/g, '');
        if (!filename.includes('.')) filename += '.txt';

        const content = textarea.value;
        filesystem.saveFile('Home/Documents', filename, content, 'text/plain');

        if (status) status.innerText = `Saved to Home/Documents/${filename}`;
        (window as any).MashFilesUI?.refresh();
      },

      async saveAs() {
        const nameInput = document.getElementById('note-filename-input') as HTMLInputElement | null;
        const textarea = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
        if (!textarea) return;

        const folder = await osPrompt({
          title: 'Save Note As',
          message: 'Save to folder (e.g. Home/Documents, Home/Desktop, Home/Projects):',
          defaultValue: 'Home/Documents'
        });
        if (!folder || !folder.trim()) return;

        let filename = await osPrompt({
          title: 'Save Note As',
          message: 'Enter file name:',
          defaultValue: nameInput?.value || 'Note.txt'
        });
        if (!filename || !filename.trim()) return;
        filename = filename.trim();
        if (!filename.includes('.')) filename += '.txt';

        filesystem.saveFile(folder.trim(), filename, textarea.value, 'text/plain');
        (window as any).MashFilesUI?.refresh();
      },

      downloadPhysical() {
        const nameInput = document.getElementById('note-filename-input') as HTMLInputElement | null;
        const textarea = document.getElementById('note-textarea') as HTMLTextAreaElement | null;
        if (!textarea) return;

        const filename = (nameInput?.value.trim() || 'Note.txt');
        filesystem.saveToDownloads(filename, textarea.value, 'text/plain', true);
      }
    };

    window.MashEditCtrl.updateStats();
  },
  onClose() {
    const ctrl = (window as any).MashEditCtrl;
    if (ctrl?.debounceTimer) {
      clearTimeout(ctrl.debounceTimer);
      ctrl.debounceTimer = null;
      ctrl.saveToMashOS?.(true);
    }
    if (ctrl?._mountedFile && (window as any)._activeOpenFile === ctrl._mountedFile) {
      (window as any)._activeOpenFile = null;
    }
  }
};
