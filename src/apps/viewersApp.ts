import { filesystem } from '../core/filesystem.ts';
import { compileMashScript } from '../core/mashScriptEngine.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isSafeHttpUrl, isSafeImageUrl } from '../core/utils.ts';

function isSafeMediaUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (/^data:(audio|video)\/[a-z0-9.+-]+;base64,[a-z0-9+/=]+$/i.test(trimmed)) return true;
  if (/^blob:/i.test(trimmed)) return true;
  return isSafeHttpUrl(trimmed);
}

function isSafePdfUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (/^data:application\/pdf;base64,[a-z0-9+/=]+$/i.test(trimmed)) return true;
  if (/^blob:/i.test(trimmed)) return true;
  return isSafeHttpUrl(trimmed);
}

export const imageViewerApp: AppDefinition = {
  id: 'imageviewer',
  name: 'Image Viewer',
  icon: 'image',
  width: '640px',
  height: '480px',
  render() {
    const file = (window as any)._activeOpenFile || {
      name: 'Sample Image',
      content: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?q=80&w=1200&auto=format&fit=crop'
    };

    let rawSrc = String(file.content || '');
    if (file.mime && file.mime.startsWith('image/svg+xml') && !rawSrc.startsWith('data:')) {
      rawSrc = `data:image/svg+xml;utf8,${encodeURIComponent(rawSrc)}`;
    }
    const imgSrc = (rawSrc.startsWith('data:image/svg+xml;') || rawSrc.startsWith('blob:') || isSafeImageUrl(rawSrc))
      ? rawSrc
      : '';

    return `
      <div class="flex flex-col h-full bg-gray-950 text-white select-none">
        <div class="h-9 px-3 bg-gray-900 border-b border-gray-800 flex items-center justify-between text-xs">
          <span class="truncate max-w-[200px] text-gray-300">${escapeHTML(file.name)}</span>
          <div class="flex items-center space-x-2">
            <button onclick="window.ImageViewerCtrl.zoomOut()" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Zoom Out"><i data-lucide="zoom-out" class="w-4 h-4"></i></button>
            <span id="img-zoom-level" class="text-[11px] text-gray-400 w-10 text-center">100%</span>
            <button onclick="window.ImageViewerCtrl.zoomIn()" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Zoom In"><i data-lucide="zoom-in" class="w-4 h-4"></i></button>
            <button onclick="window.ImageViewerCtrl.resetZoom()" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Reset Zoom"><i data-lucide="maximize-2" class="w-4 h-4"></i></button>
          </div>
        </div>
        <div class="flex-1 overflow-auto flex items-center justify-center p-4" id="img-viewer-container">
          <img id="img-viewer-el" src="${escapeHTML(imgSrc)}" alt="${escapeHTML(file.name)}"
            class="max-w-full max-h-full object-contain transition-transform duration-150 rounded shadow-lg"
            style="transform: scale(1);" />
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).ImageViewerCtrl = {
      zoom: 1,
      zoomIn() {
        this.zoom = Math.min(3, this.zoom + 0.25);
        this.update();
      },
      zoomOut() {
        this.zoom = Math.max(0.25, this.zoom - 0.25);
        this.update();
      },
      resetZoom() {
        this.zoom = 1;
        this.update();
      },
      update() {
        const el = document.getElementById('img-viewer-el');
        const lvl = document.getElementById('img-zoom-level');
        if (el) el.style.transform = `scale(${this.zoom})`;
        if (lvl) lvl.innerText = `${Math.round(this.zoom * 100)}%`;
      }
    };
  }
};

export const audioPlayerApp: AppDefinition = {
  id: 'audioplayer',
  name: 'Audio Player',
  icon: 'music',
  width: '420px',
  height: '240px',
  render() {
    const file = (window as any)._activeOpenFile || {
      name: 'Audio Track.mp3',
      content: ''
    };

    const rawAudio = String(file.content || '');
    const safeAudio = isSafeMediaUrl(rawAudio) ? rawAudio : '';

    return `
      <div class="flex flex-col h-full bg-gradient-to-br from-indigo-950 to-gray-950 text-white p-6 justify-center items-center select-none">
        <div class="w-16 h-16 rounded-full bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center mb-3 shadow-lg">
          <i data-lucide="music" class="w-8 h-8 text-indigo-400"></i>
        </div>
        <h4 class="font-bold text-sm truncate max-w-xs text-center mb-4">${escapeHTML(file.name)}</h4>
        <audio controls class="w-full max-w-sm rounded-lg" src="${escapeHTML(safeAudio)}">
          Your browser does not support audio playback.
        </audio>
      </div>
    `;
  }
};

export const videoPlayerApp: AppDefinition = {
  id: 'videoplayer',
  name: 'Video Player',
  icon: 'video',
  width: '680px',
  height: '440px',
  render() {
    const file = (window as any)._activeOpenFile || {
      name: 'Video Clip.mp4',
      content: ''
    };
    const rawVideo = String(file.content || '');
    const safeVideo = isSafeMediaUrl(rawVideo) ? rawVideo : '';

    return `
      <div class="flex flex-col h-full bg-black text-white select-none">
        <div class="h-8 px-3 bg-gray-900 flex items-center justify-between text-xs">
          <span class="truncate text-gray-300">${escapeHTML(file.name)}</span>
        </div>
        <div class="flex-1 flex items-center justify-center overflow-hidden">
          <video controls class="w-full h-full object-contain" src="${escapeHTML(safeVideo)}">
            Your browser does not support video playback.
          </video>
        </div>
      </div>
    `;
  }
};

export const pdfViewerApp: AppDefinition = {
  id: 'pdfviewer',
  name: 'PDF Viewer',
  icon: 'file-text',
  width: '720px',
  height: '520px',
  render() {
    const file = (window as any)._activeOpenFile || {
      name: 'Document.pdf',
      content: ''
    };
    const rawPdf = String(file.content || '');
    const safePdf = isSafePdfUrl(rawPdf) ? rawPdf : 'about:blank';

    return `
      <div class="flex flex-col h-full bg-gray-100 text-gray-800">
        <div class="h-9 px-3 bg-gray-200 border-b flex items-center justify-between text-xs">
          <span class="font-semibold truncate">${escapeHTML(file.name)}</span>
          <button id="pdf-download-btn" type="button"
            class="px-2 py-1 bg-blue-600 text-white rounded text-xs hover:bg-blue-700 transition cursor-pointer">
            Download Copy
          </button>
        </div>
        <div class="flex-1 w-full h-full">
          <iframe src="${escapeHTML(safePdf)}" class="w-full h-full border-none"></iframe>
        </div>
      </div>
    `;
  },
  onMount() {
    const file = (window as any)._activeOpenFile;
    document.getElementById('pdf-download-btn')?.addEventListener('click', async () => {
      if (!file) return;
      const content = file.content || (file.path ? await filesystem.ensureFileContent(file.path) : '');
      filesystem.saveToDownloads(file.name || 'Document.pdf', content, 'application/pdf', true);
    });
  }
};

export const textViewerApp: AppDefinition = {
  id: 'textviewer',
  name: 'Code & Document Viewer',
  icon: 'file-code',
  width: '680px',
  height: '460px',
  render() {
    const file = (window as any)._activeOpenFile || {
      name: 'Code File',
      content: '// No content',
      mime: 'text/plain'
    };

    const isHtml = file.name.endsWith('.html');
    const isMd = file.name.endsWith('.md');
    const isJson = file.name.endsWith('.json');
    const isMsh = file.name.toLowerCase().endsWith('.msh');

    let formattedContent = file.content || '';
    if (isJson) {
      try {
        formattedContent = JSON.stringify(JSON.parse(file.content), null, 2);
      } catch { /* keep as is */ }
    }

    const mshCompiled = isMsh ? compileMashScript(String(file.content || '')) : null;

    return `
      <div class="flex flex-col h-full bg-gray-900 text-gray-100 font-mono-mash text-xs">
        <div class="h-9 px-3 bg-gray-800 border-b border-gray-700 flex items-center justify-between gap-2">
          <div class="flex items-center space-x-2 truncate min-w-0">
            <i data-lucide="${isMd ? 'file-text' : 'file-code'}" class="w-4 h-4 text-blue-400 shrink-0"></i>
            <span class="font-semibold text-white truncate">${escapeHTML(file.name)}</span>
          </div>
          <div class="flex items-center space-x-1.5 shrink-0">
            ${isMsh ? `
              <div class="flex items-center gap-0.5 p-0.5 rounded bg-gray-900 border border-gray-700">
                <button id="msh-tv-btn-source" type="button" onclick="window.TextViewerCtrl.setMshView('source')" class="px-2 py-0.5 rounded bg-emerald-600/30 text-emerald-300 text-[10px] font-medium cursor-pointer whitespace-nowrap">Source</button>
                <button id="msh-tv-btn-compiled" type="button" onclick="window.TextViewerCtrl.setMshView('compiled')" class="px-2 py-0.5 rounded text-gray-400 hover:text-white text-[10px] cursor-pointer whitespace-nowrap">Compiled Code</button>
                <button id="msh-tv-btn-ast" type="button" onclick="window.TextViewerCtrl.setMshView('ast')" class="px-2 py-0.5 rounded text-gray-400 hover:text-white text-[10px] cursor-pointer whitespace-nowrap">AST JSON</button>
              </div>
              <button type="button" onclick="window.TextViewerCtrl.runMsh()" class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded text-[11px] font-semibold transition cursor-pointer whitespace-nowrap">
                Run App
              </button>
            ` : ''}
            ${isHtml ? `
              <button onclick="window.TextViewerCtrl.togglePreview()" class="px-2.5 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 transition text-[11px] cursor-pointer">
                Toggle Safe Preview
              </button>
            ` : ''}
            ${isMd ? `
              <button onclick="window.TextViewerCtrl.toggleMarkdownPreview()" class="px-2.5 py-1 bg-purple-600 text-white rounded hover:bg-purple-700 transition text-[11px] cursor-pointer">
                Toggle Markdown Preview
              </button>
            ` : ''}
            ${isMsh ? `
              <button type="button" onclick="window.TextViewerCtrl.editInStudio()" class="px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded text-[11px] transition cursor-pointer whitespace-nowrap">
                Edit in Studio
              </button>
            ` : `
              <button onclick="window.MashCore.apps.open('notes')" class="px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded text-[11px] transition cursor-pointer">
                Edit in Notes
              </button>
            `}
          </div>
        </div>

        ${isMsh && mshCompiled ? `
          <div class="px-3 py-1.5 bg-gray-950/70 border-b border-gray-800 text-[10px] text-gray-400 font-mono tabular-nums flex items-center justify-between gap-2">
            <span>MashScript · ${mshCompiled.summary.commands} commands · ${mshCompiled.summary.elements} elements · ${mshCompiled.summary.variables.length} vars · ${mshCompiled.summary.events} events</span>
            <span>${mshCompiled.summary.errors} errors · ${mshCompiled.summary.warnings} warnings</span>
          </div>
        ` : ''}

        <div class="flex-1 flex overflow-hidden relative">
          <!-- Source Code View -->
          <pre id="text-viewer-source" class="flex-1 p-4 overflow-auto whitespace-pre-wrap leading-relaxed select-text text-emerald-300 font-mono-mash">${escapeHTML(formattedContent)}</pre>
          ${isMsh && mshCompiled ? `
            <!-- Compiled MashScript Output View -->
            <div id="text-viewer-msh-compiled" class="hidden flex-1 overflow-auto p-4 select-text bg-[#070b12] space-y-3">
              ${mshCompiled.parse.diagnostics.length > 0 ? `
                <div class="space-y-1 pb-2 border-b border-white/10">
                  ${mshCompiled.parse.diagnostics.map((d) => `
                    <div class="px-2.5 py-1.5 rounded border text-[11px] ${
                      d.level === 'error' ? 'bg-rose-950/30 border-rose-500/30 text-rose-200' : 'bg-amber-950/25 border-amber-500/30 text-amber-200'
                    }">Line ${d.line}: ${escapeHTML(d.message)}${d.hint ? ` (${escapeHTML(d.hint)})` : ''}</div>
                  `).join('')}
                </div>
              ` : ''}
              <pre class="whitespace-pre-wrap leading-relaxed text-sky-200 font-mono-mash">${escapeHTML(mshCompiled.pseudoCode)}</pre>
            </div>
            <!-- Compiled AST JSON View -->
            <pre id="text-viewer-msh-ast" class="hidden flex-1 p-4 overflow-auto whitespace-pre leading-relaxed select-text text-amber-200 bg-[#070b12] font-mono-mash">${escapeHTML(mshCompiled.astJson)}</pre>
          ` : ''}
          <!-- Markdown Rendered Preview (hidden by default) -->
          <div id="text-viewer-md" class="hidden flex-1 p-6 overflow-auto bg-white text-gray-800 font-sans leading-relaxed text-sm select-text"></div>
          <!-- HTML Safe Preview Iframe (hidden by default) -->
          <iframe id="text-viewer-frame" sandbox="allow-scripts" class="hidden flex-1 w-full h-full bg-white"></iframe>
        </div>
      </div>
    `;
  },
  onMount() {
    const file = (window as any)._activeOpenFile;
    (window as any).TextViewerCtrl = {
      isPreview: false,
      isMdPreview: false,
      mshView: 'source' as 'source' | 'compiled' | 'ast',
      setMshView(mode: 'source' | 'compiled' | 'ast') {
        this.mshView = mode;
        const srcEl = document.getElementById('text-viewer-source');
        const compEl = document.getElementById('text-viewer-msh-compiled');
        const astEl = document.getElementById('text-viewer-msh-ast');
        srcEl?.classList.toggle('hidden', mode !== 'source');
        compEl?.classList.toggle('hidden', mode !== 'compiled');
        astEl?.classList.toggle('hidden', mode !== 'ast');

        const setBtn = (id: string, active: boolean) => {
          const btn = document.getElementById(id);
          if (!btn) return;
          btn.className = active
            ? 'px-2 py-0.5 rounded bg-emerald-600/30 text-emerald-300 text-[10px] font-medium cursor-pointer whitespace-nowrap'
            : 'px-2 py-0.5 rounded text-gray-400 hover:text-white text-[10px] cursor-pointer whitespace-nowrap';
        };
        setBtn('msh-tv-btn-source', mode === 'source');
        setBtn('msh-tv-btn-compiled', mode === 'compiled');
        setBtn('msh-tv-btn-ast', mode === 'ast');
      },
      runMsh() {
        if (!file) return;
        (window as any).MashScriptRuntime?.launch?.(String(file.content || ''), {
          filePath: file.path,
          fileName: file.name
        });
      },
      editInStudio() {
        if (!file?.path) {
          (window as any).MashCore?.apps?.open('codeeditor');
          return;
        }
        (window as any).MashCodePending = { path: file.path, test: false };
        (window as any).MashCore?.apps?.open('codeeditor');
        setTimeout(() => (window as any).MashCodeCtrl?.openFile?.(file.path), 80);
      },
      togglePreview() {
        this.isPreview = !this.isPreview;
        const srcEl = document.getElementById('text-viewer-source');
        const frameEl = document.getElementById('text-viewer-frame') as HTMLIFrameElement | null;
        if (srcEl && frameEl && file) {
          srcEl.classList.toggle('hidden', this.isPreview);
          frameEl.classList.toggle('hidden', !this.isPreview);
          if (this.isPreview) {
            frameEl.srcdoc = file.content;
          }
        }
      },
      toggleMarkdownPreview() {
        this.isMdPreview = !this.isMdPreview;
        const srcEl = document.getElementById('text-viewer-source');
        const mdEl = document.getElementById('text-viewer-md');
        if (srcEl && mdEl && file) {
          srcEl.classList.toggle('hidden', this.isMdPreview);
          mdEl.classList.toggle('hidden', !this.isMdPreview);
          if (this.isMdPreview) {
            // Basic markdown converter
            let html = escapeHTML(file.content);
            html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gi, '<pre class="bg-gray-900 text-emerald-400 p-3 rounded-lg overflow-x-auto my-2"><code>$2</code></pre>');
            html = html.replace(/`([^`]+)`/g, '<code class="bg-gray-100 text-amber-700 px-1 py-0.5 rounded text-xs">$1</code>');
            html = html.replace(/^### (.*$)/gim, '<h4 class="font-bold text-base text-gray-800 mt-3 mb-1">$1</h4>');
            html = html.replace(/^## (.*$)/gim, '<h3 class="font-bold text-lg text-gray-900 mt-4 mb-1">$1</h3>');
            html = html.replace(/^# (.*$)/gim, '<h2 class="font-extrabold text-2xl text-gray-900 mt-4 mb-2 pb-1 border-b">$1</h2>');
            html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
            html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
            html = html.replace(/^\s*[-*]\s+(.*)$/gim, '<li class="ml-4 list-disc">$1</li>');
            html = html.replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>');
            mdEl.innerHTML = html;
          }
        }
      }
    };
  }
};

export const unknownViewerApp: AppDefinition = {
  id: 'unknownviewer',
  name: 'File Inspector',
  icon: 'file-question',
  width: '520px',
  height: '380px',
  render() {
    const file = (window as any)._activeOpenFile || {
      name: 'Unknown File',
      content: '',
      mime: 'application/octet-stream',
      size: 0
    };

    const ext = file.name.split('.').pop() || 'unknown';
    const size = file.size ? `${(file.size / 1024).toFixed(1)} KB` : 'Unknown size';

    return `
      <div class="flex flex-col h-full bg-slate-50 text-gray-800 p-6 items-center justify-center select-none">
        <div class="w-16 h-16 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mb-4 shadow-md">
          <i data-lucide="file-question" class="w-8 h-8"></i>
        </div>
        <h3 class="font-bold text-base text-gray-900 truncate max-w-sm text-center mb-1">${escapeHTML(file.name)}</h3>
        <p class="text-xs text-gray-500 mb-6">No default interactive viewer is registered for <b>.${escapeHTML(ext)}</b> files.</p>

        <div class="w-full max-w-sm bg-white rounded-xl border border-gray-200 p-4 space-y-2 text-xs shadow-xs mb-6">
          <div class="flex justify-between"><span class="text-gray-500">File Type:</span><span class="font-medium text-gray-800">${escapeHTML(file.mime || 'application/octet-stream')}</span></div>
          <div class="flex justify-between"><span class="text-gray-500">File Size:</span><span class="font-medium text-gray-800">${size}</span></div>
          <div class="flex justify-between"><span class="text-gray-500">Format:</span><span class="font-mono text-gray-800">.${escapeHTML(ext)}</span></div>
        </div>

        <div class="flex space-x-3 text-xs">
          <button id="unknown-download-btn" type="button"
            class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-xs transition flex items-center space-x-1.5 cursor-pointer">
            <i data-lucide="download" class="w-4 h-4"></i>
            <span>Download File</span>
          </button>
          <button onclick="window.MashCore.apps.open('textviewer')"
            class="px-4 py-2 bg-white hover:bg-gray-100 border text-gray-700 font-semibold rounded-xl shadow-xs transition flex items-center space-x-1.5 cursor-pointer">
            <i data-lucide="file-code" class="w-4 h-4"></i>
            <span>Try Opening as Text</span>
          </button>
        </div>
      </div>
    `;
  },
  onMount() {
    const file = (window as any)._activeOpenFile;
    document.getElementById('unknown-download-btn')?.addEventListener('click', async () => {
      if (!file) return;
      const content = file.content || (file.path ? await filesystem.ensureFileContent(file.path) : '');
      filesystem.saveToDownloads(file.name || 'file', content, file.mime || 'application/octet-stream', true);
    });
  }
};
