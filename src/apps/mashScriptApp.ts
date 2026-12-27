// MashScript (.msh) Native Window Runtime & App Launcher for MashOS
import { filesystem } from '../core/filesystem.ts';
import {
  MASHSCRIPT_TEMPLATES,
  mountMashScriptInto,
  parseMashScript,
  type MashScriptLogEntry,
  type MashScriptSession
} from '../core/mashScriptEngine.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

const activeSessions = new Map<string, MashScriptSession>();

export interface MashScriptLaunchOptions {
  title?: string;
  filePath?: string;
  fileName?: string;
  author?: string;
  onLog?: (entry: MashScriptLogEntry) => void;
}

const activeLifecycleCleanups = new Map<string, () => void>();

function mountWithWindowControls(
  canvasEl: HTMLElement,
  winEl: HTMLElement,
  winId: string,
  source: string,
  onLog?: (entry: MashScriptLogEntry) => void
) {
  const wm = (window as any).MashCore?.wm;

  const prevCleanup = activeLifecycleCleanups.get(winId);
  if (prevCleanup) { prevCleanup(); activeLifecycleCleanups.delete(winId); }
  const prev = activeSessions.get(winId);
  if (prev) { prev.dispose(); activeSessions.delete(winId); }

  const updateTitleBar = (newTitle: string) => {
    const titleSpan = winEl.querySelector('.window-header span span');
    if (titleSpan) titleSpan.textContent = newTitle;
  };

  const updateWindowSize = (w: number, h: number) => {
    winEl.style.minWidth = '0px';
    winEl.style.minHeight = '0px';
    winEl.style.width = `${Math.max(260, Math.min(1280, w))}px`;
    winEl.style.height = `${Math.max(180, Math.min(900, h))}px`;
  };

  const updateWindowPosition = (x: number, y: number) => {
    winEl.style.left = `${Math.max(0, x)}px`;
    winEl.style.top = `${Math.max(0, y)}px`;
  };

  const updateIcon = (iconName: string) => {
    const iconEl = winEl.querySelector('.window-header i[data-lucide]');
    if (iconEl && iconName) {
      iconEl.setAttribute('data-lucide', iconName.toLowerCase().replace(/[^a-z0-9-]/g, ''));
      refreshIcons(winEl);
    }
  };

  const centerWindow = () => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const rect = winEl.getBoundingClientRect();
    winEl.style.left = `${Math.max(0, Math.round((vw - rect.width) / 2))}px`;
    winEl.style.top = `${Math.max(24, Math.round((vh - rect.height) / 2))}px`;
  };

  const setFullscreen = (fs: boolean) => {
    if (fs) {
      if (!winEl.dataset.mshPrevRect) {
        winEl.dataset.mshPrevRect = JSON.stringify({
          left: winEl.style.left,
          top: winEl.style.top,
          width: winEl.style.width,
          height: winEl.style.height
        });
      }
      winEl.style.left = '0px';
      winEl.style.top = '0px';
      winEl.style.width = '100vw';
      winEl.style.height = '100vh';
    } else if (winEl.dataset.mshPrevRect) {
      try {
        const prevRect = JSON.parse(winEl.dataset.mshPrevRect);
        winEl.style.left = prevRect.left || '';
        winEl.style.top = prevRect.top || '';
        winEl.style.width = prevRect.width || '';
        winEl.style.height = prevRect.height || '';
      } catch { /* ignore */ }
      delete winEl.dataset.mshPrevRect;
    }
  };

  const remount = () => {
    mountWithWindowControls(canvasEl, winEl, winId, source, onLog);
  };

  const { session } = mountMashScriptInto(canvasEl, source, {
    onLog,
    onTitleChange: updateTitleBar,
    onSizeChange: updateWindowSize,
    onPositionChange: updateWindowPosition,
    onIconChange: updateIcon,
    onBackgroundChange: (bg) => {
      winEl.style.backgroundColor = bg;
      canvasEl.style.backgroundColor = bg;
    },
    onOpacityChange: (op) => { winEl.style.opacity = String(op); },
    onResizableChange: (resizable) => {
      winEl.querySelectorAll('.resizer, .window-resizer, [class*="resize"]').forEach((r) => {
        (r as HTMLElement).style.display = resizable ? '' : 'none';
      });
    },
    onDraggableChange: (draggable) => {
      const hdr = winEl.querySelector('.window-header') as HTMLElement | null;
      if (hdr) hdr.style.pointerEvents = draggable ? '' : 'none';
    },
    onFullscreenChange: setFullscreen,
    onMinimize: () => { wm?.minimize?.(winId); },
    onMaximize: () => { wm?.maximize?.(winId); },
    onRestore: () => {
      setFullscreen(false);
      winEl.style.display = '';
      wm?.focus?.(winId);
    },
    onCloseWindow: () => { wm?.close?.(winId); },
    onFocus: () => { wm?.focus?.(winId); },
    onCenter: centerWindow,
    onRestart: remount
  });

  activeSessions.set(winId, session);

  const onVis = () => {
    if (document.hidden) {
      session.triggerLifecycle('pause');
      session.triggerLifecycle('background');
    } else {
      session.triggerLifecycle('resume');
    }
  };
  const onFocusWin = () => session.triggerLifecycle('focus');
  document.addEventListener('visibilitychange', onVis);
  winEl.addEventListener('mousedown', onFocusWin);

  activeLifecycleCleanups.set(winId, () => {
    document.removeEventListener('visibilitychange', onVis);
    winEl.removeEventListener('mousedown', onFocusWin);
  });
}

export function launchMashScriptWindow(source: string, options: MashScriptLaunchOptions = {}) {
  const wm = (window as any).MashCore?.wm;
  if (!wm) return;

  const parsed = parseMashScript(source);
  const winId = `msh_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const winTitle = options.title || parsed.title || options.fileName || 'MashScript App';
  const winW = `${Math.max(280, Math.min(1100, parsed.width || 460))}px`;
  const winH = `${Math.max(220, Math.min(820, parsed.height || 340))}px`;

  const appDef: AppDefinition = {
    id: winId,
    name: winTitle,
    icon: 'terminal-square',
    width: winW,
    height: winH,
    render() {
      const safeWinId = escapeHTML(winId);
      return `<div id="msh-canvas-${safeWinId}" class="w-full h-full bg-slate-950 text-slate-100 overflow-hidden"></div>`;
    },
    onMount(winEl: HTMLElement) {
      const canvasEl = winEl.querySelector(`#msh-canvas-${winId}`) as HTMLElement | null;
      if (!canvasEl) return;
      mountWithWindowControls(canvasEl, winEl, winId, source, options.onLog);
    },
    onClose() {
      const cleanup = activeLifecycleCleanups.get(winId);
      if (cleanup) { cleanup(); activeLifecycleCleanups.delete(winId); }
      const sess = activeSessions.get(winId);
      if (sess) { sess.dispose(); activeSessions.delete(winId); }
    }
  };

  wm.createWindow(appDef);
  return winId;
}

export const mashScriptApp: AppDefinition = {
  id: 'mashscript',
  name: 'MashScript Runner',
  icon: 'terminal-square',
  width: '620px',
  height: '460px',
  render() {
    return `
      <div id="msh-runner-home" class="flex flex-col h-full bg-slate-950 text-slate-100 select-none overflow-hidden">
        <div class="px-5 py-4 border-b border-white/10 bg-slate-900/70 flex items-center justify-between gap-3">
          <div>
            <h1 class="text-base font-semibold text-white tracking-tight">MashScript Runner</h1>
            <p class="text-xs text-slate-400">Open any .msh file or launch a starter app in its own window</p>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <button type="button" id="msh-open-learn-btn"
              class="px-3 py-2 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-emerald-300 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0">
              Learn MashScript
            </button>
            <button type="button" id="msh-open-studio-btn"
              class="px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0">
              Open in Code Studio
            </button>
          </div>
        </div>
        <div id="msh-runner-body" class="flex-1 overflow-y-auto p-5 space-y-5"></div>
      </div>
    `;
  },
  onMount(winEl: HTMLElement) {
    // If launched via double-clicking a .msh file in Files app, run it cleanly without a toolbar!
    const pending = (window as any)._activeOpenFile;
    if (pending && typeof pending.name === 'string' && pending.name.toLowerCase().endsWith('.msh')) {
      (window as any)._activeOpenFile = null;
      const homeEl = winEl.querySelector('#msh-runner-home') as HTMLElement | null;
      const bodyEl = winEl.querySelector('#msh-runner-body') as HTMLElement | null;
      const header = winEl.querySelector('#msh-runner-home > div:first-child') as HTMLElement | null;
      if (header) header.remove();
      if (homeEl) homeEl.className = 'w-full h-full bg-slate-950 text-slate-100 overflow-hidden';
      if (bodyEl) {
        bodyEl.className = 'w-full h-full overflow-hidden';
        const parsed = parseMashScript(pending.content || '');
        winEl.style.width = `${Math.max(280, Math.min(1100, parsed.width || 460))}px`;
        winEl.style.height = `${Math.max(220, Math.min(820, parsed.height || 340))}px`;
        mountWithWindowControls(bodyEl, winEl, 'mashscript', pending.content || '');
      }
      return;
    }

    const bodyEl = winEl.querySelector('#msh-runner-body') as HTMLElement | null;
    if (!bodyEl) return;

    const findMshFiles = (): Array<{ path: string; name: string }> => {
      const found: Array<{ path: string; name: string }> = [];
      const scan = (node: any, currentPath: string) => {
        if (!node || node.type !== 'dir' || !node.children) return;
        for (const [name, child] of Object.entries(node.children)) {
          const full = `${currentPath}/${name}`;
          if ((child as any).type === 'file' && name.toLowerCase().endsWith('.msh')) {
            found.push({ path: full, name });
          } else if ((child as any).type === 'dir') {
            scan(child, full);
          }
        }
      };
      scan(filesystem.getNode('Home'), 'Home');
      return found;
    };

    const mshFiles = findMshFiles();
    const templates = Object.entries(MASHSCRIPT_TEMPLATES);

    bodyEl.innerHTML = `
      <div class="space-y-2.5">
        <div class="text-xs font-semibold text-slate-300">Starter Apps</div>
        <div class="grid grid-cols-1 sm:grid-cols-3 gap-3">
          ${templates.map(([key, tpl]) => `
            <div class="p-4 rounded-xl border border-white/10 bg-slate-900/60 flex flex-col justify-between gap-3">
              <div>
                <div class="text-sm font-semibold text-white">${escapeHTML(tpl.title)}</div>
                <div class="text-[11px] text-slate-400 font-mono mt-0.5">${escapeHTML(tpl.name)}</div>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" data-run-tpl="${escapeHTML(key)}"
                  class="flex-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap">
                  Run
                </button>
                <button type="button" data-edit-tpl="${escapeHTML(key)}"
                  class="px-3 py-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-slate-200 text-xs cursor-pointer whitespace-nowrap">
                  Edit
                </button>
              </div>
            </div>
          `).join('')}
        </div>
      </div>

      <div class="space-y-2.5">
        <div class="text-xs font-semibold text-slate-300">Your .msh Files</div>
        ${mshFiles.length === 0 ? `
          <div class="p-5 rounded-xl border border-white/10 bg-slate-900/40 text-xs text-slate-400">
            No .msh files saved yet. Open Code Studio and click <strong class="text-sky-300">+ .msh</strong> to create your first app.
          </div>
        ` : `
          <div class="divide-y divide-white/10 border border-white/10 rounded-xl bg-slate-900/50">
            ${mshFiles.map((f) => `
              <div class="px-4 py-2.5 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <div class="text-xs font-medium text-white truncate">${escapeHTML(f.name)}</div>
                  <div class="text-[11px] text-slate-400 font-mono truncate">${escapeHTML(f.path)}</div>
                </div>
                <div class="flex items-center gap-2 shrink-0">
                  <button type="button" data-run-file="${escapeHTML(f.path)}" data-run-name="${escapeHTML(f.name)}"
                    class="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer">
                    Run
                  </button>
                  <button type="button" data-edit-file="${escapeHTML(f.path)}"
                    class="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-xs text-slate-200 cursor-pointer">
                    Edit
                  </button>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;

    winEl.querySelector('#msh-open-learn-btn')?.addEventListener('click', () => {
      (window as any).MashCore?.apps?.open('mashscriptlearn');
    });

    winEl.querySelector('#msh-open-studio-btn')?.addEventListener('click', () => {
      (window as any).MashCore?.apps?.open('codeeditor');
      setTimeout(() => (window as any).MashCodeCtrl?.newMashScriptFile?.(), 80);
    });

    bodyEl.querySelectorAll('[data-run-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = (btn as HTMLElement).dataset.runTpl || 'hello';
        const tpl = MASHSCRIPT_TEMPLATES[key];
        if (tpl) launchMashScriptWindow(tpl.code, { title: tpl.title, fileName: tpl.name });
      });
    });

    bodyEl.querySelectorAll('[data-edit-tpl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = (btn as HTMLElement).dataset.editTpl || 'hello';
        const tpl = MASHSCRIPT_TEMPLATES[key];
        if (!tpl) return;
        (window as any).MashCore?.apps?.open('codeeditor');
        setTimeout(() => {
          (window as any).MashCodeCtrl?.addTab?.(tpl.name, '', tpl.code, 'mashscript');
        }, 80);
      });
    });

    bodyEl.querySelectorAll('[data-run-file]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const path = (btn as HTMLElement).dataset.runFile || '';
        const name = (btn as HTMLElement).dataset.runName || 'app.msh';
        const content = await filesystem.ensureFileContent(path);
        launchMashScriptWindow(content || '', { filePath: path, fileName: name });
      });
    });

    bodyEl.querySelectorAll('[data-edit-file]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const path = (btn as HTMLElement).dataset.editFile || '';
        (window as any).MashCodePending = { path, test: false };
        (window as any).MashCore?.apps?.open('codeeditor');
        setTimeout(() => (window as any).MashCodeCtrl?.openFile?.(path), 80);
      });
    });

    refreshIcons(winEl);
  },
  onClose() {
    const cleanup = activeLifecycleCleanups.get('mashscript');
    if (cleanup) {
      cleanup();
      activeLifecycleCleanups.delete('mashscript');
    }
    const sess = activeSessions.get('mashscript');
    if (sess) {
      sess.dispose();
      activeSessions.delete('mashscript');
    }
  }
};
