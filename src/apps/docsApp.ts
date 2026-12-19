import { filesystem } from '../core/filesystem.ts';
import { appChangeTracker } from '../core/appChangeTracker.ts';
import { osPrompt } from '../core/osDialog.ts';
import { userCloudSync } from '../core/userCloudSync.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isSafeHttpUrl, refreshIcons } from '../core/utils.ts';

function sanitizeDocHtml(raw: string): string {
  const doc = new DOMParser().parseFromString(raw || '', 'text/html');
  doc.querySelectorAll('script, iframe, object, embed, link[rel="import"], base').forEach((el) => el.remove());
  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const val = (attr.value || '').trim().toLowerCase();
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name);
      } else if (
        (name === 'href' || name === 'src' || name === 'action' || name === 'formaction' || name === 'xlink:href') &&
        (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html'))
      ) {
        el.removeAttribute(attr.name);
      }
    }
  });
  return doc.body.innerHTML;
}

export const docsApp: AppDefinition = {
  id: 'docs',
  name: 'Docs',
  icon: 'file-text',
  width: '820px',
  height: '560px',
  render() {
    const activeFile = (window as any)._activeOpenFile;
    const saved = userCloudSync.getAppState<{ title?: string; html?: string }>('docs_draft', {});
    const initialTitle = activeFile ? activeFile.name.replace(/\.[^/.]+$/, "") : (saved.title || "Untitled Document");
    const draftHtml = saved.html || `
      <h1>Untitled Document</h1>
      <p>Start writing your document here in <strong>Docs</strong>...</p>
    `;
    const initialContent = sanitizeDocHtml(activeFile ? activeFile.content : draftHtml);

    return `
      <div class="flex flex-col h-full bg-slate-100 text-gray-800" id="mash-docs-main">
        <!-- Top Menu & Title Bar -->
        <div class="bg-white border-b px-4 py-2 flex items-center justify-between shadow-xs">
          <div class="flex items-center space-x-3">
            <div class="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <i data-lucide="file-text" class="w-4 h-4"></i>
            </div>
            <div>
              <input type="text" id="doc-title-input" value="${escapeHTML(initialTitle)}"
                oninput="window.MashDocsCtrl.onContentChange()"
                class="font-bold text-sm text-gray-900 border-b border-transparent hover:border-gray-300 focus:border-blue-500 outline-none px-1 rounded transition" />
              <div class="flex items-center space-x-2 text-[11px] text-gray-500 mt-0.5 px-1">
                <span id="doc-save-status">Cloud Synced</span>
                <span>•</span>
                <span id="doc-stats">0 words | 0 chars</span>
              </div>
            </div>
          </div>

          <!-- Action buttons -->
          <div class="flex items-center space-x-2 text-xs">
            <button onclick="window.MashDocsCtrl.newDoc()" class="px-2.5 py-1 bg-white hover:bg-gray-100 border rounded-lg text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="file-plus" class="w-3.5 h-3.5 text-blue-500"></i>
              <span>New</span>
            </button>
            <button onclick="window.MashDocsCtrl.openHistory()" title="Version History" class="px-2 py-1 bg-white hover:bg-gray-100 border rounded-lg text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="history" class="w-3.5 h-3.5 text-sky-600"></i>
              <span class="hidden sm:inline">History</span>
            </button>
            <button onclick="window.MashDocsCtrl.shareLive()" title="Live Collaboration Share Link" class="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg text-emerald-700 transition cursor-pointer flex items-center space-x-1 font-medium">
              <i data-lucide="users" class="w-3.5 h-3.5 text-emerald-600"></i>
              <span class="hidden sm:inline">Share</span>
            </button>
            <button onclick="window.MashDocsCtrl.save()" class="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium shadow-xs transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="save" class="w-3.5 h-3.5"></i>
              <span>Save</span>
            </button>
            <div class="relative group">
              <button class="px-2.5 py-1 bg-white hover:bg-gray-100 border rounded-lg text-gray-700 transition cursor-pointer flex items-center space-x-1">
                <span>Export</span>
                <i data-lucide="chevron-down" class="w-3 h-3"></i>
              </button>
              <div class="absolute right-0 top-full mt-1 w-36 bg-white border rounded-xl shadow-xl py-1 hidden group-hover:block z-50">
                <button onclick="window.MashDocsCtrl.exportAs('html')" class="w-full text-left px-3 py-1.5 hover:bg-gray-100 text-xs">HTML Document</button>
                <button onclick="window.MashDocsCtrl.exportAs('txt')" class="w-full text-left px-3 py-1.5 hover:bg-gray-100 text-xs">Plain Text</button>
                <button onclick="window.MashDocsCtrl.printDoc()" class="w-full text-left px-3 py-1.5 hover:bg-gray-100 text-xs">Print / PDF</button>
              </div>
            </div>
          </div>
        </div>

        <!-- Rich Text Formatting Toolbar -->
        <div class="bg-gray-50 border-b px-4 py-1.5 flex flex-wrap items-center gap-1 text-gray-700 select-none shadow-xs text-xs">
          <!-- Undo / Redo -->
          <button onclick="document.execCommand('undo')" title="Undo (Ctrl+Z)" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="undo" class="w-3.5 h-3.5"></i></button>
          <button onclick="document.execCommand('redo')" title="Redo (Ctrl+Y)" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="redo" class="w-3.5 h-3.5"></i></button>
          <div class="h-4 w-[1px] bg-gray-300 mx-1"></div>

          <!-- Headings -->
          <select onchange="window.MashDocsCtrl.formatBlock(this.value); this.selectedIndex=0;" class="bg-white border rounded px-2 py-1 text-xs outline-none">
            <option value="">Normal Text</option>
            <option value="h1">Heading 1</option>
            <option value="h2">Heading 2</option>
            <option value="h3">Heading 3</option>
            <option value="blockquote">Quote</option>
          </select>
          <div class="h-4 w-[1px] bg-gray-300 mx-1"></div>

          <!-- Formatting options -->
          <button onclick="document.execCommand('bold')" title="Bold" class="p-1.5 rounded hover:bg-gray-200 font-bold cursor-pointer">B</button>
          <button onclick="document.execCommand('italic')" title="Italic" class="p-1.5 rounded hover:bg-gray-200 italic cursor-pointer">I</button>
          <button onclick="document.execCommand('underline')" title="Underline" class="p-1.5 rounded hover:bg-gray-200 underline cursor-pointer">U</button>
          <button onclick="document.execCommand('strikeThrough')" title="Strikethrough" class="p-1.5 rounded hover:bg-gray-200 line-through cursor-pointer">S</button>
          <div class="h-4 w-[1px] bg-gray-300 mx-1"></div>

          <!-- Alignment -->
          <button onclick="document.execCommand('justifyLeft')" title="Align Left" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="align-left" class="w-3.5 h-3.5"></i></button>
          <button onclick="document.execCommand('justifyCenter')" title="Align Center" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="align-center" class="w-3.5 h-3.5"></i></button>
          <button onclick="document.execCommand('justifyRight')" title="Align Right" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="align-right" class="w-3.5 h-3.5"></i></button>
          <button onclick="document.execCommand('justifyFull')" title="Justify" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="align-justify" class="w-3.5 h-3.5"></i></button>
          <div class="h-4 w-[1px] bg-gray-300 mx-1"></div>

          <!-- Lists -->
          <button onclick="document.execCommand('insertUnorderedList')" title="Bullet List" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="list" class="w-3.5 h-3.5"></i></button>
          <button onclick="document.execCommand('insertOrderedList')" title="Numbered List" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="list-ordered" class="w-3.5 h-3.5"></i></button>
          <button onclick="window.MashDocsCtrl.insertLink()" title="Insert Link" class="p-1.5 rounded hover:bg-gray-200 cursor-pointer"><i data-lucide="link" class="w-3.5 h-3.5"></i></button>
        </div>

        <!-- Document Sheet Area -->
        <div class="flex-1 overflow-y-auto p-4 sm:p-8 flex justify-center bg-slate-200/60">
          <div id="doc-editor" contenteditable="true"
            oninput="window.MashDocsCtrl.onContentChange()"
            class="w-full max-w-2xl min-h-[600px] bg-white rounded-xl shadow-lg p-8 sm:p-12 text-gray-800 text-sm outline-none leading-relaxed prose prose-sm focus:ring-2 focus:ring-blue-400 transition">
            ${initialContent}
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashDocsCtrl = {
      debounceTimer: null,
      onContentChange() {
        this.updateStats();
        const status = document.getElementById('doc-save-status');
        if (status) status.innerText = "Unsaved changes...";

        // Live collaboration push if connected
        const collab = (window as any).CollabMgr;
        const shareId = collab?.getActiveShareId?.('docs');
        if (shareId) {
          const titleInput = document.getElementById('doc-title-input') as HTMLInputElement | null;
          const editor = document.getElementById('doc-editor');
          if (editor) {
            collab.pushLiveEdit(shareId, titleInput?.value || 'Untitled Document', editor.innerHTML);
          }
        }

        // Debounced autosave
        clearTimeout(this.debounceTimer);
        this.debounceTimer = setTimeout(() => {
          this.save(true);
        }, 3000);
      },

      openHistory() {
        const titleInput = document.getElementById('doc-title-input') as HTMLInputElement | null;
        const title = (titleInput?.value.trim() || 'Untitled Document').replace(/[\\/:*?"<>|]/g, '');
        const path = `Home/Documents/${title}.mdoc`;
        void (window as any).VersionHistory?.openForFile(path, (content: string) => {
          const editor = document.getElementById('doc-editor');
          if (editor) editor.innerHTML = sanitizeDocHtml(content);
          this.updateStats();
        });
      },

      shareLive() {
        const collab = (window as any).CollabMgr;
        collab?.openShareModal?.(
          'docs',
          () => (document.getElementById('doc-title-input') as HTMLInputElement | null)?.value?.trim() || 'Untitled Document',
          () => document.getElementById('doc-editor')?.innerHTML || '',
          (rec: any) => {
            collab.connectLive(rec.shareId, 'docs', (remote: any) => {
              const titleEl = document.getElementById('doc-title-input') as HTMLInputElement | null;
              const editorEl = document.getElementById('doc-editor');
              const statusEl = document.getElementById('doc-save-status');
              if (titleEl && document.activeElement !== titleEl) titleEl.value = remote.title;
              if (editorEl && document.activeElement !== editorEl) editorEl.innerHTML = sanitizeDocHtml(remote.content);
              if (statusEl) statusEl.innerText = `Synced from ${remote.lastEditedByName || 'collaborator'}`;
            });
          }
        );
      },

      updateStats() {
        const editor = document.getElementById('doc-editor');
        const statsEl = document.getElementById('doc-stats');
        if (!editor || !statsEl) return;
        const text = editor.innerText.trim();
        const words = text ? text.split(/\s+/).length : 0;
        statsEl.innerText = `${words} words | ${text.length} chars`;
      },

      formatBlock(tag: string) {
        if (!tag) document.execCommand('formatBlock', false, 'p');
        else document.execCommand('formatBlock', false, tag);
      },

      async insertLink() {
        const url = await osPrompt({
          title: 'Insert Link',
          message: 'Enter link URL (http:// or https://):',
          defaultValue: 'https://',
          inputType: 'url'
        });
        if (!url) return;
        const trimmed = url.trim();
        if (!isSafeHttpUrl(trimmed)) {
          (window as any).MashCore?.notifications?.add('Invalid URL', 'Only http:// and https:// links are allowed.', 'warning');
          return;
        }
        document.execCommand('createLink', false, trimmed);
      },

      save(isAuto = false) {
        const titleInput = document.getElementById('doc-title-input') as HTMLInputElement | null;
        const editor = document.getElementById('doc-editor');
        const status = document.getElementById('doc-save-status');
        if (!editor) return;

        const activeFile = (window as any)._activeOpenFile;
        // If it is an automatic typing debounce and the user hasn't explicitly saved/opened a real file, do not create an unsolicited file on disk
        if (isAuto && !activeFile) {
          userCloudSync.setAppState('docs_draft', {
            title: titleInput?.value || 'Untitled Document',
            html: editor.innerHTML
          });
          if (status) status.innerText = "Draft Cloud Synced";
          return;
        }

        const title = (titleInput?.value.trim() || (activeFile ? activeFile.name.replace(/\.[^/.]+$/, "") : "Untitled Document")).replace(/[\\/:*?"<>|]/g, '');
        const filename = `${title}.mdoc`;
        const content = editor.innerHTML;

        // Save to Home/Documents in virtual cloud filesystem
        appChangeTracker.runWithApp('docs', () => {
          filesystem.saveFile('Home/Documents', filename, content, 'application/json');
        });

        if (status) status.innerText = "Cloud Synced";
        (window as any).MashFilesUI?.refresh();
      },

      newDoc() {
        clearTimeout(this.debounceTimer);
        this.debounceTimer = null;
        (window as any)._activeOpenFile = null;
        const titleInput = document.getElementById('doc-title-input') as HTMLInputElement | null;
        const editor = document.getElementById('doc-editor');
        const status = document.getElementById('doc-save-status');
        if (titleInput) titleInput.value = "Untitled Document";
        if (editor) editor.innerHTML = "<h1>Untitled Document</h1><p>Start writing here...</p>";
        if (status) status.innerText = "New Document";
        userCloudSync.setAppState('docs_draft', {
          title: "Untitled Document",
          html: "<h1>Untitled Document</h1><p>Start writing here...</p>"
        });
        this.updateStats();
      },

      exportAs(type: 'html' | 'txt') {
        const titleInput = document.getElementById('doc-title-input') as HTMLInputElement | null;
        const editor = document.getElementById('doc-editor');
        if (!editor) return;

        const title = titleInput?.value.trim() || "Document";
        if (type === 'html') {
          const cleanBody = sanitizeDocHtml(editor.innerHTML);
          const htmlContent = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHTML(title)}</title><style>body{font-family:system-ui,sans-serif;max-width:800px;margin:2rem auto;padding:1rem;line-height:1.6;color:#333;}</style></head><body>${cleanBody}</body></html>`;
          appChangeTracker.runWithApp('docs', () => {
            filesystem.saveToDownloads(`${title}.html`, htmlContent, 'text/html', true);
          });
        } else {
          appChangeTracker.runWithApp('docs', () => {
            filesystem.saveToDownloads(`${title}.txt`, editor.innerText, 'text/plain', true);
          });
        }
      },

      printDoc() {
        const editor = document.getElementById('doc-editor');
        if (!editor) return;
        const cleanBody = sanitizeDocHtml(editor.innerHTML);
        const iframe = document.createElement('iframe');
        iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
        iframe.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Print Document</title><style>body{font-family:system-ui,sans-serif;padding:2rem;line-height:1.6;}</style></head><body>${cleanBody}</body></html>`;
        const cleanup = () => {
          setTimeout(() => { try { iframe.remove(); } catch {} }, 1000);
        };
        iframe.onload = () => {
          try {
            iframe.contentWindow?.addEventListener('afterprint', cleanup, { once: true });
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } catch {
            cleanup();
          }
          cleanup();
        };
        document.body.appendChild(iframe);
      }
    };

    window.MashDocsCtrl.updateStats();
    refreshIcons(document.getElementById('mash-docs-main'));
  },
  onClose() {
    const ctrl = (window as any).MashDocsCtrl;
    if (ctrl?.debounceTimer) {
      clearTimeout(ctrl.debounceTimer);
      ctrl.debounceTimer = null;
      ctrl.save?.(true);
    }
    (window as any)._activeOpenFile = null;
  }
};
