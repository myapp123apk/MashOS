// MashOS Archive Manager (Real ZIP Engine powered by JSZip)
import JSZip from 'jszip';
import { filesystem } from '../core/filesystem.ts';
import { notifications } from '../core/notifications.ts';
import { osPrompt } from '../core/osDialog.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

export interface ArchiveEntry {
  name: string;
  size: number;
  compressedSize: number;
  date: string;
  isDir: boolean;
  content?: string;
}

export const archiveApp: AppDefinition = {
  id: 'archivemanager',
  name: 'Archive Manager',
  icon: 'archive',
  width: '720px',
  height: '480px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-900 text-slate-100 font-sans text-xs select-none" id="mash-archive-root">
        <!-- Top Toolbar -->
        <div class="h-11 bg-slate-950 border-b border-slate-800 px-3 flex items-center justify-between gap-2 overflow-x-auto">
          <div class="flex items-center space-x-2 shrink-0">
            <button onclick="window.MashArchiveCtrl.newArchivePrompt()"
              class="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl flex items-center space-x-1.5 transition cursor-pointer font-medium shadow-xs">
              <i data-lucide="package-plus" class="w-4 h-4"></i>
              <span>New Archive</span>
            </button>
            <label class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl flex items-center space-x-1.5 transition cursor-pointer">
              <i data-lucide="folder-archive" class="w-4 h-4"></i>
              <span>Open .zip</span>
              <input type="file" accept=".zip,application/zip" hidden onchange="window.MashArchiveCtrl.openZipFiles(this.files); this.value='';" />
            </label>
            <button onclick="window.MashArchiveCtrl.extractAll()"
              class="px-3 py-1.5 bg-emerald-700 hover:bg-emerald-600 text-white rounded-xl flex items-center space-x-1.5 transition cursor-pointer font-medium shadow-xs">
              <i data-lucide="folder-up" class="w-4 h-4"></i>
              <span>Extract All</span>
            </button>
            <button onclick="window.MashArchiveCtrl.downloadZip()"
              class="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl flex items-center space-x-1.5 transition cursor-pointer font-medium shadow-xs">
              <i data-lucide="download" class="w-4 h-4"></i>
              <span>Download .zip</span>
            </button>
          </div>

          <div class="flex items-center space-x-2 shrink-0">
            <span class="text-[10px] text-slate-400 font-mono" id="archive-name-label">MashOS_Package.zip</span>
          </div>
        </div>

        <!-- File Table Header -->
        <div class="px-4 py-2 bg-slate-950/70 border-b border-slate-800 text-[11px] font-semibold text-slate-400 grid grid-cols-12 gap-2">
          <div class="col-span-6">File Name</div>
          <div class="col-span-2 text-right">Original Size</div>
          <div class="col-span-2 text-right">Packed Size</div>
          <div class="col-span-2 text-right">Ratio</div>
        </div>

        <!-- Archive Entries List -->
        <div class="flex-1 overflow-y-auto divide-y divide-slate-800/60 font-mono text-[11px]" id="archive-entries-list">
          <!-- Populated by JS -->
        </div>

        <!-- Status Footer -->
        <div class="h-7 bg-slate-950 border-t border-slate-800 px-4 flex items-center justify-between text-[10px] text-slate-400 font-mono">
          <span id="archive-stats-label">0 items • 0 KB total</span>
          <span class="text-sky-400">PKZIP / DEFLATE (JSZip)</span>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashArchiveCtrl = {
      archiveName: 'MashOS_Desktop_Bundle.zip',
      entries: [] as ArchiveEntry[],
      currentZipBlob: null as Blob | null,

      async init() {
        const activeFile = (window as any)._activeOpenFile;
        if (activeFile && activeFile.name && activeFile.name.toLowerCase().endsWith('.zip') && activeFile.content) {
          this.archiveName = activeFile.name;
          try {
            const raw = String(activeFile.content);
            let loaded: JSZip;
            if (raw.startsWith('data:') && raw.includes(',')) {
              const b64 = raw.slice(raw.indexOf(',') + 1).replace(/\s+/g, '');
              loaded = await JSZip.loadAsync(b64, { base64: true });
            } else {
              loaded = await JSZip.loadAsync(raw);
            }
            const parsed: ArchiveEntry[] = [];
            for (const [name, obj] of Object.entries(loaded.files)) {
              if (obj.dir) continue;
              const text = await obj.async('string');
              const bytes = await obj.async('uint8array');
              parsed.push({
                name,
                size: bytes.byteLength,
                compressedSize: Math.max(1, Math.round(bytes.byteLength * 0.65)),
                date: (obj.date ? obj.date.toISOString() : new Date().toISOString()).slice(0, 10),
                isDir: false,
                content: text
              });
            }
            this.currentZipBlob = await loaded.generateAsync({ type: 'blob', compression: 'DEFLATE' });
            this.entries = parsed;
            this.renderEntries();
            return;
          } catch {
            this.entries = [];
            this.renderEntries();
            return;
          }
        }
        await this.buildFromEntries([
          { name: 'Welcome.txt', size: 0, compressedSize: 0, date: new Date().toISOString().slice(0, 10), isDir: false, content: 'Welcome to MashOS v1.8.0!' },
          { name: 'QuickStart.md', size: 0, compressedSize: 0, date: new Date().toISOString().slice(0, 10), isDir: false, content: '# Quickstart Guide\nUse Terminal and Code Studio.' },
          { name: 'assets/theme_config.json', size: 0, compressedSize: 0, date: new Date().toISOString().slice(0, 10), isDir: false, content: '{"theme":"dark","version":"1.8.0"}' }
        ]);
      },

      async buildFromEntries(rawEntries: ArchiveEntry[]) {
        const zip = new JSZip();
        for (const item of rawEntries) {
          if (!item.isDir && typeof item.content === 'string') {
            zip.file(item.name, item.content, { compression: 'DEFLATE', compressionOptions: { level: 6 } });
          }
        }
        const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
        this.currentZipBlob = blob;

        const loaded = await JSZip.loadAsync(blob);
        const computed: ArchiveEntry[] = [];
        for (const [name, obj] of Object.entries(loaded.files)) {
          if (obj.dir) continue;
          const text = await obj.async('string');
          const origSize = new Blob([text]).size;
          const rawCompressed = await obj.async('uint8array');
          const approxPacked = Math.min(origSize, Math.max(1, Math.round((blob.size / Math.max(1, Object.keys(loaded.files).length)) * (rawCompressed.length > 0 ? 1 : 0.5))));
          computed.push({
            name,
            size: origSize,
            compressedSize: approxPacked,
            date: new Date().toISOString().slice(0, 10),
            isDir: false,
            content: text
          });
        }
        this.entries = computed;
        this.renderEntries();
      },

      renderEntries() {
        const container = document.getElementById('archive-entries-list');
        const statsEl = document.getElementById('archive-stats-label');
        const nameEl = document.getElementById('archive-name-label');
        if (!container) return;

        if (nameEl) nameEl.innerText = this.archiveName;

        let totalOriginal = 0;
        let totalPacked = 0;

        container.innerHTML = this.entries.map((item: ArchiveEntry) => {
          totalOriginal += item.size;
          totalPacked += item.compressedSize;
          const ratio = item.size > 0 ? Math.max(0, Math.round((1 - item.compressedSize / item.size) * 100)) : 0;

          return `
            <div class="px-4 py-2 hover:bg-slate-800/40 grid grid-cols-12 gap-2 items-center transition">
              <div class="col-span-6 flex items-center space-x-2.5 truncate font-sans">
                <i data-lucide="${item.isDir ? 'folder' : 'file-text'}" class="w-4 h-4 text-sky-400 shrink-0"></i>
                <span class="text-slate-200 font-medium truncate" title="${escapeHTML(item.name)}">${escapeHTML(item.name)}</span>
              </div>
              <div class="col-span-2 text-right text-slate-300 tabular-nums">${item.size} B</div>
              <div class="col-span-2 text-right text-emerald-400 tabular-nums">${item.compressedSize} B</div>
              <div class="col-span-2 text-right text-sky-400 tabular-nums">${ratio}%</div>
            </div>
          `;
        }).join('');

        if (statsEl) {
          const packedKb = this.currentZipBlob ? (this.currentZipBlob.size / 1024).toFixed(1) : (totalPacked / 1024).toFixed(1);
          statsEl.innerText = `${this.entries.length} items • ${(totalOriginal / 1024).toFixed(1)} KB original (${packedKb} KB .zip)`;
        }

        refreshIcons(container);
      },

      extractAll() {
        let extractedCount = 0;
        this.entries.forEach((e: ArchiveEntry) => {
          if (!e.isDir && typeof e.content === 'string') {
            const safeName = e.name.replace(/\\/g, '/').split('/').filter(p => p && p !== '.' && p !== '..').pop();
            if (safeName) {
              filesystem.saveFile('Home/Downloads', safeName, e.content);
              extractedCount++;
            }
          }
        });
        (window as any).MashFilesUI?.refresh?.();
      },

      async newArchivePrompt() {
        const name = await osPrompt({
          title: 'Create New ZIP Archive',
          message: 'Enter ZIP archive name:',
          defaultValue: 'Archive_Bundle.zip',
          confirmText: 'Create ZIP'
        });
        if (!name || !name.trim()) return;
        const cleanName = name.trim().replace(/[\\/:*?"<>|]/g, '_');
        this.archiveName = cleanName.endsWith('.zip') ? cleanName : `${cleanName}.zip`;

        const desktopDir = filesystem.getNode('Home/Desktop');
        const newEntries: ArchiveEntry[] = [];

        if (desktopDir && desktopDir.type === 'dir') {
          for (const [n, node] of Object.entries(desktopDir.children || {}) as [string, any][]) {
            if (node.type === 'file') {
              const fileContent = node.isOffloaded
                ? (await filesystem.ensureFileContent(`Home/Desktop/${n}`)) ?? (node.content || '')
                : (node.content || '');
              newEntries.push({
                name: n,
                size: fileContent.length,
                compressedSize: fileContent.length,
                date: new Date().toISOString().slice(0, 10),
                isDir: false,
                content: fileContent
              });
            }
          }
        }

        if (newEntries.length === 0) {
          newEntries.push({
            name: 'archive_readme.txt',
            size: 32,
            compressedSize: 32,
            date: new Date().toISOString().slice(0, 10),
            isDir: false,
            content: 'Packed by MashOS Archive Manager'
          });
        }

        await this.buildFromEntries(newEntries);
        await this.saveArchiveToFS();
      },

      async openZipFiles(files: FileList | null) {
        if (!files || files.length === 0) return;
        const file = files[0];
        try {
          const buf = await file.arrayBuffer();
          const loaded = await JSZip.loadAsync(buf);
          const parsed: ArchiveEntry[] = [];
          for (const [entryPath, obj] of Object.entries(loaded.files)) {
            if (obj.dir) continue;
            const text = await obj.async('string');
            const origSize = new Blob([text]).size;
            parsed.push({
              name: entryPath,
              size: origSize,
              compressedSize: Math.max(1, Math.round((buf.byteLength / Math.max(1, Object.keys(loaded.files).length)))),
              date: new Date(obj.date || Date.now()).toISOString().slice(0, 10),
              isDir: false,
              content: text
            });
          }
          this.archiveName = file.name;
          this.currentZipBlob = new Blob([buf], { type: 'application/zip' });
          this.entries = parsed;
          this.renderEntries();
        } catch (err: any) {
          notifications.add("Archive Error", `Could not read ZIP file: ${err?.message || 'Invalid archive'}`, 'error');
        }
      },

      async compressItem(path: string) {
        const node = filesystem.getNode(path);
        if (!node) return;
        const itemName = path.split('/').pop() || 'item';
        this.archiveName = `${itemName}.zip`;
        const newEntries: ArchiveEntry[] = [];

        if (node.type === 'file') {
          const content = node.isOffloaded
            ? (await filesystem.ensureFileContent(path)) ?? (node.content || '')
            : (node.content || '');
          newEntries.push({
            name: itemName,
            size: content.length,
            compressedSize: content.length,
            date: new Date().toISOString().slice(0, 10),
            isDir: false,
            content
          });
        } else if (node.type === 'dir') {
          for (const [childName, childNode] of Object.entries(node.children || {}) as [string, any][]) {
            if (childNode.type === 'file') {
              const content = childNode.isOffloaded
                ? (await filesystem.ensureFileContent(`${path}/${childName}`)) ?? (childNode.content || '')
                : (childNode.content || '');
              newEntries.push({
                name: `${itemName}/${childName}`,
                size: content.length,
                compressedSize: content.length,
                date: new Date().toISOString().slice(0, 10),
                isDir: false,
                content
              });
            }
          }
        }

        await this.buildFromEntries(newEntries);
        await this.saveArchiveToFS();
      },

      async saveArchiveToFS() {
        try {
          if (!this.currentZipBlob) return;
          const reader = new FileReader();
          const dataUrl: string = await new Promise((resolve, reject) => {
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(this.currentZipBlob);
          });
          filesystem.saveFile('Home/Desktop', this.archiveName, dataUrl, 'application/zip');
          (window as any).MashFilesUI?.refresh?.();
        } catch { /* ignore */ }
      },

      downloadZip() {
        if (!this.currentZipBlob) return;
        const url = URL.createObjectURL(this.currentZipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = this.archiveName || 'archive.zip';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
          document.body.removeChild(a);
          URL.revokeObjectURL(url);
        }, 1000);
      }
    };

    (window as any).MashArchiveCtrl.init();
    refreshIcons(document.getElementById('mash-archive-root'));
  }
};

