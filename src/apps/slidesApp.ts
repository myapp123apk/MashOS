import { filesystem } from '../core/filesystem.ts';
import { appChangeTracker } from '../core/appChangeTracker.ts';
import { osAlert } from '../core/osDialog.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isScreenLockedOrAuth } from '../core/utils.ts';

interface Slide {
  id: string;
  title: string;
  body: string;
  bgColor: string;
  notes: string;
}

function safeHexColor(val: unknown): string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim()) ? val.trim() : '#ffffff';
}

export const slidesApp: AppDefinition = {
  id: 'slides',
  name: 'Slides',
  icon: 'presentation',
  width: '840px',
  height: '560px',
  render() {
    const activeFile = (window as any)._activeOpenFile;
    const initialTitle = activeFile ? activeFile.name.replace(/\.[^/.]+$/, "") : "Untitled Presentation";

    return `
      <div class="flex flex-col h-full bg-slate-100 text-gray-800" id="mash-slides-main">
        <!-- Top Toolbar -->
        <div class="bg-white border-b px-4 py-2 flex items-center justify-between shadow-xs">
          <div class="flex items-center space-x-3">
            <div class="w-8 h-8 rounded-lg bg-amber-500 text-white flex items-center justify-center shadow-xs">
              <i data-lucide="presentation" class="w-4 h-4"></i>
            </div>
            <div>
              <input type="text" id="slide-title-input" value="${escapeHTML(initialTitle)}"
                class="font-bold text-sm text-gray-900 border-b border-transparent hover:border-gray-300 focus:border-amber-500 outline-none px-1 rounded transition" />
              <div class="text-[11px] text-gray-500 mt-0.5 px-1 flex items-center space-x-2">
                <span id="slide-save-status">Cloud Synced</span>
                <span>•</span>
                <span id="slide-count-status">Slide 1 of 1</span>
              </div>
            </div>
          </div>

          <!-- Actions -->
          <div class="flex items-center space-x-2 text-xs">
            <button onclick="window.MashSlidesCtrl.addSlide()" class="px-2.5 py-1 bg-white hover:bg-gray-100 border rounded-lg text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="plus" class="w-3.5 h-3.5 text-amber-500"></i>
              <span>Add Slide</span>
            </button>
            <button onclick="window.MashSlidesCtrl.startPresentation()" class="px-2.5 py-1 bg-amber-500 hover:bg-amber-600 text-white rounded-lg font-medium transition cursor-pointer flex items-center space-x-1 shadow-xs">
              <i data-lucide="play" class="w-3.5 h-3.5"></i>
              <span>Present</span>
            </button>
            <button onclick="window.MashSlidesCtrl.save()" class="px-3 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium shadow-xs transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="save" class="w-3.5 h-3.5"></i>
              <span>Save</span>
            </button>
            <button onclick="window.MashSlidesCtrl.exportHTML()" class="px-2.5 py-1 bg-white hover:bg-gray-100 border rounded-lg text-gray-700 transition cursor-pointer flex items-center space-x-1">
              <i data-lucide="download" class="w-3.5 h-3.5"></i>
              <span>Export</span>
            </button>
          </div>
        </div>

        <!-- Main Body: Left thumbnails + Center Slide Canvas -->
        <div class="flex-1 flex overflow-hidden">
          <!-- Slide Thumbnails Bar -->
          <div class="w-44 bg-gray-50 border-r overflow-y-auto p-2.5 space-y-2 select-none" id="slide-thumbnails-list">
            <!-- Rendered dynamically -->
          </div>

          <!-- Slide Editor Canvas -->
          <div class="flex-1 flex flex-col bg-slate-200/80 p-4 sm:p-6 overflow-y-auto items-center justify-center">
            <!-- Canvas Slide Card -->
            <div id="slide-canvas" class="w-full max-w-xl aspect-[16/9] bg-white rounded-2xl shadow-xl p-8 flex flex-col justify-center text-center relative border border-gray-300 transition-all">
              <input type="text" id="slide-edit-title" oninput="window.MashSlidesCtrl.onCurrentSlideTitleChange(this.value)"
                class="text-2xl font-bold text-gray-900 text-center border-b border-transparent hover:border-gray-200 focus:border-amber-500 outline-none pb-1 mb-4 bg-transparent" placeholder="Click to add title" />
              <textarea id="slide-edit-body" oninput="window.MashSlidesCtrl.onCurrentSlideBodyChange(this.value)"
                class="text-sm text-gray-700 text-center border border-transparent hover:border-gray-200 focus:border-amber-500 outline-none p-2 rounded-xl bg-transparent resize-none flex-1" placeholder="Click to add text or bullet points..."></textarea>
            </div>

            <!-- Slide Appearance Controls & Speaker Notes -->
            <div class="w-full max-w-xl mt-3 flex items-center justify-between text-xs text-gray-600">
              <div class="flex items-center space-x-2">
                <span>Slide Background:</span>
                <input type="color" id="slide-bg-picker" onchange="window.MashSlidesCtrl.onBgChange(this.value)" class="w-6 h-6 rounded cursor-pointer border border-gray-300" value="#ffffff" />
              </div>
              <button onclick="window.MashSlidesCtrl.duplicateCurrentSlide()" class="hover:text-gray-900 cursor-pointer">Duplicate Slide</button>
              <button onclick="window.MashSlidesCtrl.deleteCurrentSlide()" class="text-red-600 hover:text-red-700 cursor-pointer">Delete Slide</button>
            </div>
          </div>
        </div>

        <!-- Speaker Notes Drawer -->
        <div class="bg-white border-t px-4 py-2 flex items-center space-x-2 text-xs">
          <i data-lucide="message-square" class="w-3.5 h-3.5 text-gray-400"></i>
          <span class="font-semibold text-gray-600 shrink-0">Speaker Notes:</span>
          <input type="text" id="slide-notes-input" oninput="window.MashSlidesCtrl.onNotesChange(this.value)"
            class="flex-1 px-2 py-1 bg-gray-50 border rounded outline-none" placeholder="Private notes for speaker..." />
        </div>

        <!-- Slideshow Fullscreen Overlay -->
        <div id="slideshow-overlay" class="hidden fixed inset-0 z-[1000] bg-black text-white flex flex-col items-center justify-center p-8 select-none">
          <div id="slideshow-content" class="w-full max-w-4xl aspect-[16/9] rounded-2xl p-12 flex flex-col justify-center text-center shadow-2xl">
            <h1 id="slideshow-title" class="text-4xl font-extrabold mb-6"></h1>
            <p id="slideshow-body" class="text-xl whitespace-pre-wrap leading-relaxed opacity-90"></p>
          </div>
          <div class="absolute bottom-6 flex items-center space-x-4 text-xs text-gray-400">
            <span>Press <b>←</b> / <b>→</b> or click to navigate</span>
            <span>•</span>
            <button onclick="window.MashSlidesCtrl.exitPresentation()" class="px-3 py-1 bg-white/20 hover:bg-white/30 rounded text-white cursor-pointer">Exit Presentation (Esc)</button>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashSlidesCtrl = {
      slides: [
        {
          id: 'slide_1',
          title: 'MashOS v1.8.0',
          body: 'A Modern Cloud-Based Web Operating System.\nBuilt with productivity, intelligence, and elegance.',
          bgColor: '#ffffff',
          notes: 'Welcome the audience to MashOS.'
        }
      ] as Slide[],
      currentIndex: 0,
      presIndex: 0,
      presKeyHandler: null as ((e: KeyboardEvent) => void) | null,

      init() {
        const file = (window as any)._activeOpenFile;
        if (file && file.content) {
          try {
            const parsed = JSON.parse(file.content);
            if (Array.isArray(parsed) && parsed.length > 0) {
              this.slides = parsed;
            }
          } catch { /* ignore */ }
        }
        this.renderThumbnails();
        this.loadSlide(0);
      },

      renderThumbnails() {
        const list = document.getElementById('slide-thumbnails-list');
        if (!list) return;

        list.innerHTML = this.slides.map((s: Slide, idx: number) => `
          <div onclick="window.MashSlidesCtrl.loadSlide(${idx})"
            class="p-2.5 rounded-xl border ${idx === this.currentIndex ? 'border-amber-500 bg-amber-50 shadow-sm' : 'border-gray-200 bg-white hover:bg-gray-100'} cursor-pointer transition flex flex-col text-left">
            <div class="flex items-center justify-between text-[10px] text-gray-400 mb-1">
              <span>#${idx + 1}</span>
            </div>
            <div class="w-full aspect-[16/9] rounded border border-gray-200 p-1.5 flex flex-col justify-center text-center overflow-hidden" style="background-color: ${safeHexColor(s.bgColor)}">
              <div class="font-bold text-[9px] text-gray-900 truncate">${escapeHTML(s.title || 'Untitled')}</div>
              <div class="text-[7px] text-gray-500 truncate mt-0.5">${escapeHTML(s.body || '')}</div>
            </div>
          </div>
        `).join('');

        const countEl = document.getElementById('slide-count-status');
        if (countEl) countEl.innerText = `Slide ${this.currentIndex + 1} of ${this.slides.length}`;
      },

      loadSlide(idx: number) {
        if (idx < 0 || idx >= this.slides.length) return;
        this.currentIndex = idx;
        const s = this.slides[idx];

        const titleEl = document.getElementById('slide-edit-title') as HTMLInputElement | null;
        const bodyEl = document.getElementById('slide-edit-body') as HTMLTextAreaElement | null;
        const canvas = document.getElementById('slide-canvas');
        const colorPicker = document.getElementById('slide-bg-picker') as HTMLInputElement | null;
        const notesInput = document.getElementById('slide-notes-input') as HTMLInputElement | null;

        const safeBg = safeHexColor(s.bgColor);
        if (titleEl) titleEl.value = s.title;
        if (bodyEl) bodyEl.value = s.body;
        if (canvas) canvas.style.backgroundColor = safeBg;
        if (colorPicker) colorPicker.value = safeBg;
        if (notesInput) notesInput.value = s.notes || '';

        this.renderThumbnails();
      },

      addSlide() {
        const newSlide: Slide = {
          id: `slide_${Date.now()}`,
          title: 'New Slide Title',
          body: 'Add details and talking points here.',
          bgColor: '#ffffff',
          notes: ''
        };
        this.slides.push(newSlide);
        this.loadSlide(this.slides.length - 1);
      },

      duplicateCurrentSlide() {
        const curr = this.slides[this.currentIndex];
        if (!curr) return;
        const copy: Slide = { ...structuredClone(curr), id: `slide_${Date.now()}` };
        this.slides.splice(this.currentIndex + 1, 0, copy);
        this.loadSlide(this.currentIndex + 1);
      },

      deleteCurrentSlide() {
        if (this.slides.length <= 1) {
          osAlert({ title: 'Slides', message: 'Presentation must have at least one slide.' });
          return;
        }
        this.slides.splice(this.currentIndex, 1);
        this.loadSlide(Math.max(0, this.currentIndex - 1));
      },

      onCurrentSlideTitleChange(val: string) {
        if (this.slides[this.currentIndex]) {
          this.slides[this.currentIndex].title = val;
          this.renderThumbnails();
        }
      },

      onCurrentSlideBodyChange(val: string) {
        if (this.slides[this.currentIndex]) {
          this.slides[this.currentIndex].body = val;
          this.renderThumbnails();
        }
      },

      onBgChange(color: string) {
        if (this.slides[this.currentIndex]) {
          const safeBg = safeHexColor(color);
          this.slides[this.currentIndex].bgColor = safeBg;
          const canvas = document.getElementById('slide-canvas');
          if (canvas) canvas.style.backgroundColor = safeBg;
          this.renderThumbnails();
        }
      },

      onNotesChange(notes: string) {
        if (this.slides[this.currentIndex]) {
          this.slides[this.currentIndex].notes = notes;
        }
      },

      save() {
        const titleInput = document.getElementById('slide-title-input') as HTMLInputElement | null;
        const title = (titleInput?.value.trim() || "Untitled Presentation").replace(/[\\/:*?"<>|]/g, '');
        const filename = `${title}.mslide`;
        const content = JSON.stringify(this.slides);

        appChangeTracker.runWithApp('slides', () => {
          filesystem.saveFile('Home/Documents', filename, content, 'application/json');
        });

        const status = document.getElementById('slide-save-status');
        if (status) status.innerText = "Cloud Synced";
        (window as any).MashFilesUI?.refresh();
      },

      exportHTML() {
        const titleInput = document.getElementById('slide-title-input') as HTMLInputElement | null;
        const title = titleInput?.value.trim() || "Presentation";

        const slidesHtml = this.slides.map((s: Slide, idx: number) => `
          <div class="slide" style="background: ${safeHexColor(s.bgColor)}">
            <h2>${escapeHTML(s.title)}</h2>
            <p>${escapeHTML(s.body).replace(/\n/g, '<br>')}</p>
            <span class="slide-num">${idx + 1}</span>
          </div>
        `).join('');

        const presentationDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHTML(title)}</title>
        <style>
          body{margin:0;font-family:system-ui,sans-serif;background:#0f172a;display:flex;flex-direction:column;align-items:center;padding:2rem;}
          .slide{width:800px;height:450px;border-radius:1rem;margin-bottom:2rem;padding:3rem;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;text-align:center;box-shadow:0 20px 40px rgba(0,0,0,0.4);position:relative;}
          h2{font-size:2rem;margin-bottom:1rem;color:#1e293b;}
          p{font-size:1.2rem;line-height:1.6;color:#475569;}
          .slide-num{position:absolute;bottom:1.5rem;right:2rem;font-size:0.8rem;color:#94a3b8;}
        </style></head><body>${slidesHtml}</body></html>`;

        appChangeTracker.runWithApp('slides', () => {
          filesystem.saveToDownloads(`${title}.html`, presentationDoc, 'text/html', true);
        });
      },

      startPresentation() {
        this.presIndex = this.currentIndex;
        const overlay = document.getElementById('slideshow-overlay');
        if (overlay) overlay.classList.remove('hidden');
        this.updateSlideshowView();

        if (this.presKeyHandler) {
          window.removeEventListener('keydown', this.presKeyHandler);
        }

        const handleKey = (e: KeyboardEvent) => {
          if (isScreenLockedOrAuth()) return;
          const active = document.activeElement as HTMLElement | null;
          if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.tagName === 'SELECT' || active.isContentEditable)) {
            return;
          }
          if (e.key === 'ArrowRight' || e.key === ' ' || e.code === 'Space') {
            e.preventDefault();
            this.presIndex = Math.min(this.slides.length - 1, this.presIndex + 1);
            this.updateSlideshowView();
          } else if (e.key === 'ArrowLeft') {
            e.preventDefault();
            this.presIndex = Math.max(0, this.presIndex - 1);
            this.updateSlideshowView();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            this.exitPresentation();
          }
        };
        this.presKeyHandler = handleKey;
        window.addEventListener('keydown', handleKey);
      },

      updateSlideshowView() {
        const s = this.slides[this.presIndex];
        if (!s) return;
        const contentBox = document.getElementById('slideshow-content');
        const titleEl = document.getElementById('slideshow-title');
        const bodyEl = document.getElementById('slideshow-body');

        if (contentBox) contentBox.style.backgroundColor = safeHexColor(s.bgColor);
        if (titleEl) {
          titleEl.innerText = s.title;
          titleEl.style.color = '#111827';
        }
        if (bodyEl) {
          bodyEl.innerText = s.body;
          bodyEl.style.color = '#374151';
        }
      },

      exitPresentation() {
        const overlay = document.getElementById('slideshow-overlay');
        if (overlay) overlay.classList.add('hidden');
        if (this.presKeyHandler) {
          window.removeEventListener('keydown', this.presKeyHandler);
          this.presKeyHandler = null;
        }
      }
    };

    window.MashSlidesCtrl.init();
  },
  onClose() {
    if ((window as any).MashSlidesCtrl?.exitPresentation) {
      (window as any).MashSlidesCtrl.exitPresentation();
    }
  }
};
