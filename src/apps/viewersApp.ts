import { filesystem } from '../core/filesystem.ts';
import { compileMashScript } from '../core/mashScriptEngine.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, formatBytes, isSafeHttpUrl, isSafeImageUrl } from '../core/utils.ts';
import { buildSandboxedPreviewDoc, canPreviewLanguage, INTERACTIVE_PREVIEW_SANDBOX, isPythonLanguage } from './ai/aiShared.ts';
import { mountPythonPreviewPanel, type PythonPreviewHandle } from './ai/pythonPreviewPanel.ts';

interface ViewerFilePayload {
  path?: string;
  name: string;
  content: string;
  mime?: string;
  size?: number;
  ext?: string;
}

function getActiveViewerFile(fallback: ViewerFilePayload): ViewerFilePayload {
  const raw = (window as any)._activeOpenFile;
  if (!raw || typeof raw !== 'object') return fallback;
  return {
    path: typeof raw.path === 'string' ? raw.path : undefined,
    name: typeof raw.name === 'string' && raw.name ? raw.name : fallback.name,
    content: typeof raw.content === 'string' ? raw.content : String(raw.content ?? ''),
    mime: typeof raw.mime === 'string' ? raw.mime : fallback.mime,
    size: typeof raw.size === 'number' ? raw.size : undefined,
    ext: typeof raw.ext === 'string' ? raw.ext : undefined
  };
}

export function isSafeMediaUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (/^data:(audio|video)\/[a-z0-9.+-]+(?:;[^,;]+)*;base64,[a-z0-9+/=\s]+$/i.test(trimmed)) return true;
  if (/^blob:/i.test(trimmed)) return true;
  return isSafeHttpUrl(trimmed);
}

export function isSafePdfUrl(url: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  if (/^data:application\/pdf(?:;[^,;]+)*;base64,[a-z0-9+/=\s]+$/i.test(trimmed)) return true;
  if (/^blob:/i.test(trimmed)) return true;
  return isSafeHttpUrl(trimmed);
}

function sanitizeSvgMarkup(rawSvg: string): string {
  const trimmed = (rawSvg || '').trim();
  if (!trimmed) return '';
  if (typeof DOMParser === 'undefined') {
    return /<svg[\s>]/i.test(trimmed) ? trimmed : '';
  }
  try {
    const doc = new DOMParser().parseFromString(trimmed, 'image/svg+xml');
    if (doc.querySelector('parsererror') || !doc.querySelector('svg')) return '';
    doc.querySelectorAll('script, foreignObject, iframe, object, embed').forEach((el) => el.remove());
    doc.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = (attr.value || '').replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
        if (name.startsWith('on')) {
          el.removeAttribute(attr.name);
        } else if (
          (name === 'href' || name === 'xlink:href' || name === 'src') &&
          (val.startsWith('javascript:') || val.startsWith('vbscript:') || val.startsWith('data:text/html'))
        ) {
          el.removeAttribute(attr.name);
        }
      }
    });
    return new XMLSerializer().serializeToString(doc.documentElement);
  } catch {
    return '';
  }
}

function dataUrlToBlobUrl(dataUrl: string, registry: string[]): string {
  const trimmed = (dataUrl || '').trim();
  if (!trimmed.startsWith('data:')) return trimmed;
  const commaIdx = trimmed.indexOf(',');
  if (commaIdx < 0) return '';
  const meta = trimmed.slice(5, commaIdx);
  const payload = trimmed.slice(commaIdx + 1);
  const mime = (meta.split(';')[0] || 'application/octet-stream').trim().toLowerCase();
  try {
    let bytes: Uint8Array;
    if (/;base64(?:;|$)/i.test(meta)) {
      const clean = payload.replace(/\s+/g, '');
      const bin = atob(clean);
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      const decoded = decodeURIComponent(payload);
      bytes = new TextEncoder().encode(decoded);
    }
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const blob = new Blob([copy.buffer], { type: mime });
    const url = URL.createObjectURL(blob);
    registry.push(url);
    return url;
  } catch {
    return trimmed;
  }
}

const blobTracker: Record<string, string[]> = {
  imageviewer: [],
  audioplayer: [],
  videoplayer: [],
  pdfviewer: []
};

function revokeViewerBlobs(viewerId: string) {
  const list = blobTracker[viewerId];
  if (!list || list.length === 0) return;
  while (list.length) {
    const url = list.pop();
    if (url) {
      try { URL.revokeObjectURL(url); } catch { /* ignore */ }
    }
  }
}

export const imageViewerApp: AppDefinition = {
  id: 'imageviewer',
  name: 'Image Viewer',
  icon: 'image',
  width: '640px',
  height: '480px',
  render() {
    revokeViewerBlobs('imageviewer');
    const file = getActiveViewerFile({ name: 'Image', content: '', mime: 'image/png' });
    const lowerName = file.name.toLowerCase();
    const isSvg = lowerName.endsWith('.svg') || Boolean(file.mime?.toLowerCase().startsWith('image/svg+xml'));

    let imgSrc = '';
    const rawSrc = String(file.content || '').trim();
    if (rawSrc) {
      if (isSvg) {
        if (/^data:image\/svg\+xml;base64,[a-zA-Z0-9+/=\s]+$/i.test(rawSrc)) {
          try {
            const b64 = rawSrc.split(',')[1].replace(/\s+/g, '');
            const cleanSvg = sanitizeSvgMarkup(atob(b64));
            if (cleanSvg) {
              const url = URL.createObjectURL(new Blob([cleanSvg], { type: 'image/svg+xml' }));
              blobTracker.imageviewer.push(url);
              imgSrc = url;
            }
          } catch { /* invalid base64 svg */ }
        } else if (rawSrc.startsWith('blob:') || isSafeHttpUrl(rawSrc)) {
          imgSrc = rawSrc;
        } else {
          const cleanSvg = sanitizeSvgMarkup(rawSrc.startsWith('data:image/svg+xml')
            ? decodeURIComponent(rawSrc.slice(rawSrc.indexOf(',') + 1))
            : rawSrc);
          if (cleanSvg) {
            const url = URL.createObjectURL(new Blob([cleanSvg], { type: 'image/svg+xml' }));
            blobTracker.imageviewer.push(url);
            imgSrc = url;
          }
        }
      } else if (rawSrc.startsWith('blob:') || isSafeImageUrl(rawSrc)) {
        imgSrc = rawSrc;
      }
    }

    return `
      <div class="flex flex-col h-full min-h-0 bg-gray-950 text-white select-none" id="img-viewer-root">
        <div class="h-9 shrink-0 px-3 bg-gray-900 border-b border-gray-800 flex items-center justify-between gap-2 text-xs">
          <span class="truncate max-w-[240px] text-gray-200 font-medium">${escapeHTML(file.name)}</span>
          <div class="flex items-center space-x-1.5 shrink-0">
            <button onclick="window.ImageViewerCtrl.zoomOut()" type="button" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Zoom Out"><i data-lucide="zoom-out" class="w-4 h-4"></i></button>
            <span id="img-zoom-level" class="text-[11px] text-gray-400 w-11 text-center font-mono tabular-nums">100%</span>
            <button onclick="window.ImageViewerCtrl.zoomIn()" type="button" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Zoom In"><i data-lucide="zoom-in" class="w-4 h-4"></i></button>
            <button onclick="window.ImageViewerCtrl.resetZoom()" type="button" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Reset Zoom"><i data-lucide="maximize-2" class="w-4 h-4"></i></button>
            <button id="img-download-btn" type="button" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Download Image"><i data-lucide="download" class="w-4 h-4"></i></button>
          </div>
        </div>
        <div class="flex-1 min-h-0 overflow-auto flex items-center justify-center p-4 relative" id="img-viewer-container">
          ${imgSrc ? `
            <img id="img-viewer-el" src="${escapeHTML(imgSrc)}" alt="${escapeHTML(file.name)}"
              referrerpolicy="no-referrer"
              class="max-w-full max-h-full object-contain transition-transform duration-150 rounded shadow-lg"
              style="transform: scale(1);" />
          ` : ''}
          <div id="img-viewer-empty" class="${imgSrc ? 'hidden' : 'flex'} flex-col items-center justify-center gap-2 text-center text-gray-400 p-6">
            <i data-lucide="image-off" class="w-9 h-9 text-gray-600"></i>
            <div class="text-xs font-medium text-gray-300">${rawSrc ? 'Unable to render image file.' : 'This image file has no image data.'}</div>
            <div class="text-[11px] text-gray-500">${escapeHTML(file.name)}</div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    const file = getActiveViewerFile({ name: 'Image', content: '', mime: 'image/png' });
    const imgEl = document.getElementById('img-viewer-el') as HTMLImageElement | null;
    const emptyEl = document.getElementById('img-viewer-empty');

    if (imgEl && emptyEl) {
      imgEl.addEventListener('error', () => {
        imgEl.classList.add('hidden');
        emptyEl.classList.remove('hidden');
        emptyEl.classList.add('flex');
      });
    }

    document.getElementById('img-download-btn')?.addEventListener('click', async () => {
      const content = file.content || (file.path ? await filesystem.ensureFileContent(file.path) : '');
      filesystem.saveToDownloads(file.name || 'image.png', content, file.mime || 'image/png', true);
    });

    (window as any).ImageViewerCtrl = {
      zoom: 1,
      zoomIn() {
        this.zoom = Math.min(4, Math.round((this.zoom + 0.25) * 100) / 100);
        this.update();
      },
      zoomOut() {
        this.zoom = Math.max(0.25, Math.round((this.zoom - 0.25) * 100) / 100);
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
  },
  onClose() {
    revokeViewerBlobs('imageviewer');
  }
};

export const audioPlayerApp: AppDefinition = {
  id: 'audioplayer',
  name: 'Audio Player',
  icon: 'music',
  width: '440px',
  height: '260px',
  render() {
    revokeViewerBlobs('audioplayer');
    const file = getActiveViewerFile({ name: 'Audio Track', content: '', mime: 'audio/mpeg' });
    const rawAudio = String(file.content || '').trim();
    const safeAudio = isSafeMediaUrl(rawAudio)
      ? (rawAudio.startsWith('data:') ? dataUrlToBlobUrl(rawAudio, blobTracker.audioplayer) : rawAudio)
      : '';

    return `
      <div class="flex flex-col h-full min-h-0 bg-gradient-to-br from-indigo-950 to-gray-950 text-white p-6 justify-center items-center select-none">
        <div class="w-14 h-14 rounded-full bg-indigo-600/30 border border-indigo-400/40 flex items-center justify-center mb-3 shadow-lg shrink-0">
          <i data-lucide="music" class="w-7 h-7 text-indigo-400"></i>
        </div>
        <h4 class="font-bold text-sm truncate max-w-xs text-center mb-4">${escapeHTML(file.name)}</h4>
        ${safeAudio ? `
          <audio id="audio-viewer-el" controls class="w-full max-w-sm rounded-lg" src="${escapeHTML(safeAudio)}">
            Your browser does not support audio playback.
          </audio>
          <div id="audio-viewer-error" class="hidden mt-3 text-[11px] text-rose-300 text-center">
            Unable to decode this audio stream in your browser.
          </div>
        ` : `
          <div class="text-xs text-slate-300 bg-white/5 border border-white/10 rounded-lg px-4 py-2.5 text-center">
            No valid audio source found for this file.
          </div>
        `}
      </div>
    `;
  },
  onMount() {
    const audioEl = document.getElementById('audio-viewer-el') as HTMLAudioElement | null;
    const errEl = document.getElementById('audio-viewer-error');
    if (audioEl && errEl) {
      audioEl.addEventListener('error', () => {
        errEl.classList.remove('hidden');
      });
    }
  },
  onClose() {
    const audioEl = document.getElementById('audio-viewer-el') as HTMLAudioElement | null;
    if (audioEl) {
      try { audioEl.pause(); audioEl.removeAttribute('src'); audioEl.load(); } catch { /* ignore */ }
    }
    revokeViewerBlobs('audioplayer');
  }
};

export const videoPlayerApp: AppDefinition = {
  id: 'videoplayer',
  name: 'Video Player',
  icon: 'video',
  width: '680px',
  height: '440px',
  render() {
    revokeViewerBlobs('videoplayer');
    const file = getActiveViewerFile({ name: 'Video Clip', content: '', mime: 'video/mp4' });
    const rawVideo = String(file.content || '').trim();
    const safeVideo = isSafeMediaUrl(rawVideo)
      ? (rawVideo.startsWith('data:') ? dataUrlToBlobUrl(rawVideo, blobTracker.videoplayer) : rawVideo)
      : '';

    return `
      <div class="flex flex-col h-full min-h-0 bg-black text-white select-none">
        <div class="h-8 shrink-0 px-3 bg-gray-900 border-b border-gray-800 flex items-center justify-between text-xs">
          <span class="truncate text-gray-200 font-medium">${escapeHTML(file.name)}</span>
          <button id="video-download-btn" type="button" class="text-[11px] text-slate-300 hover:text-white px-2 py-0.5 rounded hover:bg-white/10 cursor-pointer">
            Download
          </button>
        </div>
        <div class="flex-1 min-h-0 flex items-center justify-center overflow-hidden p-1 relative">
          ${safeVideo ? `
            <video id="video-viewer-el" controls class="w-full h-full object-contain" src="${escapeHTML(safeVideo)}">
              Your browser does not support video playback.
            </video>
            <div id="video-viewer-error" class="hidden absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/90 text-rose-300 text-xs p-6 text-center">
              <i data-lucide="video-off" class="w-8 h-8 text-rose-400"></i>
              <span>Unable to play this video format in your browser. Use Download to save locally.</span>
            </div>
          ` : `
            <div class="flex flex-col items-center justify-center gap-2 text-slate-400 text-xs p-6 text-center">
              <i data-lucide="video-off" class="w-8 h-8 text-slate-600"></i>
              <span>No valid video stream available for this file.</span>
            </div>
          `}
        </div>
      </div>
    `;
  },
  onMount() {
    const file = getActiveViewerFile({ name: 'Video Clip', content: '', mime: 'video/mp4' });
    const videoEl = document.getElementById('video-viewer-el') as HTMLVideoElement | null;
    const errEl = document.getElementById('video-viewer-error');
    if (videoEl && errEl) {
      videoEl.addEventListener('error', () => {
        errEl.classList.remove('hidden');
        errEl.classList.add('flex');
      });
    }
    document.getElementById('video-download-btn')?.addEventListener('click', async () => {
      const content = file.content || (file.path ? await filesystem.ensureFileContent(file.path) : '');
      filesystem.saveToDownloads(file.name || 'video.mp4', content, file.mime || 'video/mp4', true);
    });
  },
  onClose() {
    const videoEl = document.getElementById('video-viewer-el') as HTMLVideoElement | null;
    if (videoEl) {
      try { videoEl.pause(); videoEl.removeAttribute('src'); videoEl.load(); } catch { /* ignore */ }
    }
    revokeViewerBlobs('videoplayer');
  }
};

export const pdfViewerApp: AppDefinition = {
  id: 'pdfviewer',
  name: 'PDF Viewer',
  icon: 'file-text',
  width: '720px',
  height: '520px',
  render() {
    revokeViewerBlobs('pdfviewer');
    const file = getActiveViewerFile({ name: 'Document.pdf', content: '', mime: 'application/pdf' });
    const rawPdf = String(file.content || '').trim();
    const valid = isSafePdfUrl(rawPdf);
    const displayUrl = valid
      ? (rawPdf.startsWith('data:') ? dataUrlToBlobUrl(rawPdf, blobTracker.pdfviewer) : rawPdf)
      : '';

    return `
      <div class="flex flex-col h-full min-h-0 bg-gray-100 text-gray-800">
        <div class="h-9 shrink-0 px-3 bg-gray-200 border-b border-gray-300 flex items-center justify-between gap-2 text-xs">
          <span class="font-semibold truncate text-gray-900">${escapeHTML(file.name)}</span>
          <button id="pdf-download-btn" type="button"
            class="px-2.5 py-1 bg-blue-600 text-white rounded text-xs font-medium hover:bg-blue-700 transition cursor-pointer shrink-0">
            Download Copy
          </button>
        </div>
        <div class="flex-1 min-h-0 w-full relative">
          ${displayUrl ? `
            <iframe id="pdf-viewer-frame" src="${escapeHTML(displayUrl)}" title="${escapeHTML(file.name)}" class="w-full h-full border-none bg-white"></iframe>
          ` : `
            <div class="w-full h-full flex flex-col items-center justify-center gap-2 bg-slate-50 text-gray-600 p-6 text-center">
              <i data-lucide="file-warning" class="w-9 h-9 text-amber-500"></i>
              <div class="text-sm font-semibold text-gray-800">Unable to preview PDF</div>
              <div class="text-xs text-gray-500 max-w-sm">
                ${rawPdf ? 'This file does not contain a valid PDF stream.' : 'This PDF file appears to be empty.'}
              </div>
            </div>
          `}
        </div>
      </div>
    `;
  },
  onMount() {
    const file = getActiveViewerFile({ name: 'Document.pdf', content: '', mime: 'application/pdf' });
    document.getElementById('pdf-download-btn')?.addEventListener('click', async () => {
      const content = file.content || (file.path ? await filesystem.ensureFileContent(file.path) : '');
      if (content.startsWith('blob:') || isSafeHttpUrl(content)) {
        try {
          const resp = await fetch(content);
          const blob = await resp.blob();
          const a = document.createElement('a');
          const url = URL.createObjectURL(blob);
          a.href = url;
          a.download = file.name || 'Document.pdf';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          return;
        } catch { /* fall through */ }
      }
      filesystem.saveToDownloads(file.name || 'Document.pdf', content, 'application/pdf', true);
    });
  },
  onClose() {
    const frameEl = document.getElementById('pdf-viewer-frame') as HTMLIFrameElement | null;
    if (frameEl) frameEl.src = 'about:blank';
    revokeViewerBlobs('pdfviewer');
  }
};

function renderSafeMarkdown(rawMd: string): string {
  const codeBlocks: string[] = [];
  let html = escapeHTML(rawMd || '');
  html = html.replace(/```([a-z0-9_-]*)\n([\s\S]*?)```/gi, (_m, _lang, body) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre class="bg-gray-900 text-emerald-300 p-3 rounded-lg overflow-x-auto my-2 font-mono text-xs leading-relaxed whitespace-pre"><code>${body}</code></pre>`);
    return `\u0000CODEBLOCK_${idx}\u0000`;
  });
  html = html.replace(/`([^`\n]+)`/g, '<code class="bg-gray-100 text-amber-700 px-1 py-0.5 rounded text-xs font-mono">$1</code>');
  html = html.replace(/^### (.*$)/gim, '<h4 class="font-bold text-base text-gray-800 mt-3 mb-1">$1</h4>');
  html = html.replace(/^## (.*$)/gim, '<h3 class="font-bold text-lg text-gray-900 mt-4 mb-1">$1</h3>');
  html = html.replace(/^# (.*$)/gim, '<h2 class="font-extrabold text-2xl text-gray-900 mt-4 mb-2 pb-1 border-b">$1</h2>');
  html = html.replace(/^&gt; (.*$)/gim, '<blockquote class="border-l-2 border-blue-500 pl-3 italic text-gray-600 my-2">$1</blockquote>');
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  html = html.replace(/^\s*[-*]\s+(.*)$/gim, '<li class="ml-4 list-disc">$1</li>');
  html = html.replace(/\n\n/g, '<br><br>').replace(/\n/g, '<br>');
  html = html.replace(/\u0000CODEBLOCK_(\d+)\u0000/g, (_m, idxStr) => codeBlocks[Number(idxStr)] || '');
  return html;
}

export const textViewerApp: AppDefinition = {
  id: 'textviewer',
  name: 'Code & Document Viewer',
  icon: 'file-code',
  width: '680px',
  height: '460px',
  render() {
    const file = getActiveViewerFile({ name: 'Code File', content: '', mime: 'text/plain' });
    const lowerName = file.name.toLowerCase();
    const mimeLow = (file.mime || '').toLowerCase();
    const ext = lowerName.includes('.') ? lowerName.split('.').pop() || '' : '';
    const isMsh = lowerName.endsWith('.msh');
    const isPy = isPythonLanguage(ext) || mimeLow.includes('python');
    const isHtml = lowerName.endsWith('.html') || lowerName.endsWith('.htm') || mimeLow === 'text/html';
    const isInteractivePreview = isHtml || (!isMsh && !isPy && canPreviewLanguage(ext));
    const isMd = lowerName.endsWith('.md') || lowerName.endsWith('.markdown') || mimeLow === 'text/markdown';
    const isJson = lowerName.endsWith('.json') || mimeLow === 'application/json';

    let formattedContent = String(file.content ?? '');
    if (isJson && formattedContent.trim()) {
      try {
        formattedContent = JSON.stringify(JSON.parse(formattedContent), null, 2);
      } catch { /* keep as raw string */ }
    }

    const mshCompiled = isMsh ? compileMashScript(formattedContent) : null;

    return `
      <div class="flex flex-col h-full min-h-0 bg-gray-900 text-gray-100 font-mono-mash text-xs">
        <div class="h-9 shrink-0 px-3 bg-gray-800 border-b border-gray-700 flex items-center justify-between gap-2">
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
            ${isPy ? `
              <button id="text-viewer-py-btn" type="button" onclick="window.TextViewerCtrl.togglePythonPreview()" class="px-2.5 py-1 bg-emerald-600 text-white rounded hover:bg-emerald-500 transition text-[11px] font-semibold cursor-pointer whitespace-nowrap">
                Run &amp; Test Python
              </button>
            ` : ''}
            ${isInteractivePreview ? `
              <button id="text-viewer-html-btn" type="button" onclick="window.TextViewerCtrl.togglePreview()" class="px-2.5 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 transition text-[11px] cursor-pointer whitespace-nowrap">
                Interactive Preview
              </button>
            ` : ''}
            ${isMd ? `
              <button id="text-viewer-md-btn" type="button" onclick="window.TextViewerCtrl.toggleMarkdownPreview()" class="px-2.5 py-1 bg-purple-600 text-white rounded hover:bg-purple-700 transition text-[11px] cursor-pointer">
                Preview Markdown
              </button>
            ` : ''}
            ${isMsh ? `
              <button type="button" onclick="window.TextViewerCtrl.editInStudio()" class="px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded text-[11px] transition cursor-pointer whitespace-nowrap">
                Edit in Studio
              </button>
            ` : `
              <button type="button" onclick="window.TextViewerCtrl.editInNotes()" class="px-2 py-1 bg-gray-700 hover:bg-gray-600 rounded text-[11px] transition cursor-pointer">
                Edit in Notes
              </button>
            `}
          </div>
        </div>

        ${isMsh && mshCompiled ? `
          <div class="px-3 py-1.5 shrink-0 bg-gray-950/70 border-b border-gray-800 text-[10px] text-gray-400 font-mono tabular-nums flex items-center justify-between gap-2">
            <span>MashScript · ${mshCompiled.summary.commands} commands · ${mshCompiled.summary.elements} elements · ${mshCompiled.summary.variables.length} vars · ${mshCompiled.summary.events} events</span>
            <span>${mshCompiled.summary.errors} errors · ${mshCompiled.summary.warnings} warnings</span>
          </div>
        ` : ''}

        <div class="flex-1 min-h-0 flex overflow-hidden relative">
          <!-- Source Code View -->
          <pre id="text-viewer-source" class="flex-1 p-4 overflow-auto whitespace-pre-wrap leading-relaxed select-text text-emerald-300 font-mono-mash">${formattedContent ? escapeHTML(formattedContent) : '<span class="text-slate-500 italic">(Empty file)</span>'}</pre>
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
          <iframe id="text-viewer-frame" sandbox="${INTERACTIVE_PREVIEW_SANDBOX}" allow="fullscreen; pointer-lock" class="hidden flex-1 w-full h-full bg-white border-none"></iframe>
          <!-- Python Interactive Sandbox Preview (hidden by default) -->
          <div id="text-viewer-python" class="hidden flex-1 min-h-0 w-full h-full bg-slate-950 overflow-hidden"></div>
        </div>
      </div>
    `;
  },
  onMount() {
    const file = getActiveViewerFile({ name: 'Code File', content: '', mime: 'text/plain' });
    (window as any).TextViewerCtrl = {
      isPreview: false,
      isPyPreview: false,
      isMdPreview: false,
      pythonHandle: null as PythonPreviewHandle | null,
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
        (window as any).MashScriptRuntime?.launch?.(String(file.content || ''), {
          filePath: file.path,
          fileName: file.name
        });
      },
      editInStudio() {
        if (!file.path) {
          (window as any).MashCore?.apps?.open('codeeditor');
          return;
        }
        (window as any).MashCodePending = { path: file.path, test: false };
        (window as any).MashCore?.apps?.open('codeeditor');
        setTimeout(() => (window as any).MashCodeCtrl?.openFile?.(file.path), 80);
      },
      editInNotes() {
        (window as any)._activeOpenFile = { ...file };
        (window as any).MashCore?.apps?.open('notes', { reload: true });
      },
      togglePythonPreview() {
        this.isPyPreview = !this.isPyPreview;
        const srcEl = document.getElementById('text-viewer-source');
        const pyEl = document.getElementById('text-viewer-python');
        const btn = document.getElementById('text-viewer-py-btn');
        if (srcEl && pyEl) {
          srcEl.classList.toggle('hidden', this.isPyPreview);
          pyEl.classList.toggle('hidden', !this.isPyPreview);
          if (this.isPyPreview) {
            if (this.pythonHandle) {
              this.pythonHandle.dispose();
              this.pythonHandle = null;
            }
            this.pythonHandle = mountPythonPreviewPanel(pyEl, () => String(file.content || ''), {
              title: `${file.name} · Python 3.12`,
              autoWarmup: true
            });
          } else if (this.pythonHandle) {
            this.pythonHandle.dispose();
            this.pythonHandle = null;
          }
          if (btn) btn.innerText = this.isPyPreview ? 'View Source' : 'Run & Test Python';
        }
      },
      togglePreview() {
        this.isPreview = !this.isPreview;
        const srcEl = document.getElementById('text-viewer-source');
        const frameEl = document.getElementById('text-viewer-frame') as HTMLIFrameElement | null;
        const btn = document.getElementById('text-viewer-html-btn');
        if (srcEl && frameEl) {
          srcEl.classList.toggle('hidden', this.isPreview);
          frameEl.classList.toggle('hidden', !this.isPreview);
          if (this.isPreview) {
            const lower = String(file.name || '').toLowerCase();
            const lang = lower.includes('.') ? lower.split('.').pop() || 'html' : 'html';
            frameEl.srcdoc = buildSandboxedPreviewDoc(String(file.content || ''), lang);
          }
          if (btn) btn.innerText = this.isPreview ? 'View Source' : 'Interactive Preview';
        }
      },
      toggleMarkdownPreview() {
        this.isMdPreview = !this.isMdPreview;
        const srcEl = document.getElementById('text-viewer-source');
        const mdEl = document.getElementById('text-viewer-md');
        const btn = document.getElementById('text-viewer-md-btn');
        if (srcEl && mdEl) {
          srcEl.classList.toggle('hidden', this.isMdPreview);
          mdEl.classList.toggle('hidden', !this.isMdPreview);
          if (this.isMdPreview) {
            mdEl.innerHTML = renderSafeMarkdown(file.content || '');
          }
          if (btn) btn.innerText = this.isMdPreview ? 'View Source' : 'Preview Markdown';
        }
      }
    };
  },
  onClose() {
    const ctrl = (window as any).TextViewerCtrl;
    if (ctrl?.pythonHandle) {
      ctrl.pythonHandle.dispose();
      ctrl.pythonHandle = null;
    }
  }
};

export const unknownViewerApp: AppDefinition = {
  id: 'unknownviewer',
  name: 'File Inspector',
  icon: 'file-question',
  width: '520px',
  height: '400px',
  render() {
    const file = getActiveViewerFile({
      name: 'Unknown File',
      content: '',
      mime: 'application/octet-stream',
      size: 0
    });

    const ext = file.name.includes('.') ? (file.name.split('.').pop() || 'unknown') : 'unknown';
    const size = typeof file.size === 'number' && file.size > 0
      ? formatBytes(file.size)
      : (file.content ? formatBytes(file.content.length) : 'Empty');

    return `
      <div class="flex flex-col h-full min-h-0 bg-slate-50 text-gray-800 p-6 items-center justify-center select-none">
        <div class="w-16 h-16 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mb-4 shadow-md shrink-0">
          <i data-lucide="file-question" class="w-8 h-8"></i>
        </div>
        <h3 class="font-bold text-base text-gray-900 truncate max-w-sm text-center mb-1">${escapeHTML(file.name)}</h3>
        <p class="text-xs text-gray-500 mb-6 text-center">No default interactive viewer is registered for <b>.${escapeHTML(ext)}</b> files.</p>

        <div class="w-full max-w-sm bg-white rounded-xl border border-gray-200 p-4 space-y-2 text-xs shadow-xs mb-6">
          <div class="flex justify-between gap-2"><span class="text-gray-500">File Type:</span><span class="font-medium text-gray-800 truncate">${escapeHTML(file.mime || 'application/octet-stream')}</span></div>
          <div class="flex justify-between gap-2"><span class="text-gray-500">File Size:</span><span class="font-medium text-gray-800 tabular-nums">${escapeHTML(size)}</span></div>
          <div class="flex justify-between gap-2"><span class="text-gray-500">Format:</span><span class="font-mono text-gray-800">.${escapeHTML(ext)}</span></div>
        </div>

        <div class="flex space-x-3 text-xs">
          <button id="unknown-download-btn" type="button"
            class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold rounded-xl shadow-xs transition flex items-center space-x-1.5 cursor-pointer">
            <i data-lucide="download" class="w-4 h-4"></i>
            <span>Download File</span>
          </button>
          <button id="unknown-open-text-btn" type="button"
            class="px-4 py-2 bg-white hover:bg-gray-100 border text-gray-700 font-semibold rounded-xl shadow-xs transition flex items-center space-x-1.5 cursor-pointer">
            <i data-lucide="file-code" class="w-4 h-4"></i>
            <span>Try Opening as Text</span>
          </button>
        </div>
      </div>
    `;
  },
  onMount() {
    const file = getActiveViewerFile({ name: 'file', content: '', mime: 'application/octet-stream' });
    document.getElementById('unknown-download-btn')?.addEventListener('click', async () => {
      const content = file.content || (file.path ? await filesystem.ensureFileContent(file.path) : '');
      filesystem.saveToDownloads(file.name || 'file', content, file.mime || 'application/octet-stream', true);
    });
    document.getElementById('unknown-open-text-btn')?.addEventListener('click', () => {
      (window as any)._activeOpenFile = { ...file };
      (window as any).MashCore?.apps?.open('textviewer', { reload: true });
    });
  }
};
