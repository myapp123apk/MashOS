// MashOS Window Manager & Compositor
import type { AppDefinition, WindowSnapMode, WindowState } from './types.ts';
import { processManager } from './processManager.ts';
import { settings } from './settings.ts';
import { soundSystem } from './soundSystem.ts';
import { workspaceLayouts } from './workspaceLayouts.ts';
import { osPrompt } from './osDialog.ts';
import { escapeHTML, refreshIcons } from './utils.ts';

interface WorkAreaBounds {
  top: string;
  left: string;
  width: string;
  height: string;
  topNum: number;
  leftNum: number;
  widthNum: number;
  heightNum: number;
}

interface RectBounds {
  top: number;
  left: number;
  width: number;
  height: number;
}

export class WindowManager {
  public windows: WindowState[] = [];
  public activeZIndex: number = 100;
  public currentWorkspace: number = 1;
  private stateEmitTimer: any = null;

  private overviewOpen: boolean = false;
  private isRestoringState: boolean = false;
  private minimizeTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private closeTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private smoothTransitionTimers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor() {
    window.addEventListener('resize', () => this.handleWindowResize());
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.overviewOpen) {
        this.closeOverview();
        return;
      }
      this.handleGlobalShortcuts(e);
    });
    document.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('.win-quadrant-menu-wrap')) {
        document.querySelectorAll('.win-quadrant-popover').forEach(el => el.classList.remove('!block'));
      }
      if (e.isTrusted && target) {
        const clickable = target.closest('button, [role="button"], .desktop-icon') as HTMLElement | null;
        if (
          clickable &&
          !clickable.hasAttribute('disabled') &&
          !clickable.closest('.window-controls-container') &&
          !clickable.closest('[data-sfx-skip]')
        ) {
          soundSystem.playClickSound();
        }
      }
    }, true);
  }

  public renderWindowControls(appId: string): string {
    const safeId = escapeHTML(appId);
    if (settings.windowControlStyle === 'windows11') {
      return `
        <div class="window-controls-container win11-controls flex items-center space-x-0.5 border border-gray-300/40 rounded-lg overflow-hidden bg-gray-100/60 shadow-xs ml-2">
          <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.minimize(this.dataset.winId)" title="Minimize" class="w-7 h-6 hover:bg-gray-200/90 transition cursor-pointer flex items-center justify-center text-gray-700 hover:text-gray-950 font-mono text-xs">
            <span>−</span>
          </button>
          <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.maximize(this.dataset.winId)" title="Maximize" class="w-7 h-6 hover:bg-gray-200/90 transition cursor-pointer flex items-center justify-center text-gray-700 hover:text-gray-950 text-[10px]">
            <span>▢</span>
          </button>
          <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.close(this.dataset.winId)" title="Close" class="w-7 h-6 hover:bg-red-600 hover:text-white transition cursor-pointer flex items-center justify-center text-gray-700 text-xs font-bold">
            <span>✕</span>
          </button>
        </div>
      `;
    }

    // Default: macOS Style 🔴🟡🟢
    return `
      <div class="window-controls-container macos-controls flex items-center space-x-2 mr-2">
        <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.close(this.dataset.winId)" title="Close" class="w-3 h-3 rounded-full bg-red-500 hover:bg-red-600 transition cursor-pointer flex items-center justify-center group shadow-xs">
          <span class="opacity-0 group-hover:opacity-100 text-[8px] text-red-950 font-bold leading-none">×</span>
        </button>
        <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.minimize(this.dataset.winId)" title="Minimize" class="w-3 h-3 rounded-full bg-yellow-500 hover:bg-yellow-600 transition cursor-pointer flex items-center justify-center group shadow-xs">
          <span class="opacity-0 group-hover:opacity-100 text-[8px] text-yellow-950 font-bold leading-none">−</span>
        </button>
        <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.maximize(this.dataset.winId)" title="Maximize" class="w-3 h-3 rounded-full bg-green-500 hover:bg-green-600 transition cursor-pointer flex items-center justify-center group shadow-xs">
          <span class="opacity-0 group-hover:opacity-100 text-[7px] text-green-950 font-bold leading-none">+</span>
        </button>
      </div>
    `;
  }

  public renderHeaderHTML(app: { id: string; name: string; icon: string }): string {
    const isWin11 = settings.windowControlStyle === 'windows11';
    const safeId = escapeHTML(app.id);
    const mode = (window as any).MashLauncherTheme?.currentMode || 'default';
    const titleName = app.id === 'virtualos'
      ? (mode === 'macos' ? 'Parallels Desktop' : mode === 'win11' ? 'Virtual Box' : 'VirtualOS')
      : app.name;
    return `
      ${!isWin11 ? this.renderWindowControls(app.id) : ''}
      <span class="text-xs font-semibold text-gray-700 flex items-center space-x-1.5 truncate max-w-[200px] sm:max-w-xs ${isWin11 ? 'flex-1' : ''}">
        <i data-lucide="${escapeHTML(app.icon)}" class="w-3.5 h-3.5"></i>
        <span>${escapeHTML(titleName)}</span>
        <span class="text-[9px] bg-black/10 px-1 py-0.2 rounded text-gray-600 font-mono hidden sm:inline" title="Workspace Desktop">WS ${this.currentWorkspace}</span>
      </span>
      <div class="flex items-center space-x-1 text-gray-500 text-[10px] shrink-0">
        <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.snapLeft(this.dataset.winId)" title="Snap Left (Alt+Left)" class="max-[440px]:hidden inline-flex hover:text-gray-900 px-1 py-0.5 rounded hover:bg-black/5 cursor-pointer">◧</button>
        <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.snapRight(this.dataset.winId)" title="Snap Right (Alt+Right)" class="max-[440px]:hidden inline-flex hover:text-gray-900 px-1 py-0.5 rounded hover:bg-black/5 cursor-pointer">◨</button>
        <div class="win-quadrant-menu-wrap relative group max-[440px]:hidden inline-block">
          <button type="button" onclick="event.stopPropagation(); const m = this.nextElementSibling; const willOpen = !m?.classList.contains('!block'); document.querySelectorAll('.win-quadrant-popover').forEach(el => el.classList.remove('!block')); if (willOpen) m?.classList.add('!block');" title="Screen Quadrants (Alt+1..4)" class="hover:text-gray-900 px-1 py-0.5 rounded hover:bg-black/5 cursor-pointer font-bold">⊞</button>
          <div class="win-quadrant-popover hidden group-hover:block absolute right-0 top-full pt-1 z-50">
            <div class="grid grid-cols-2 gap-1 p-1.5 bg-gray-900/95 text-white rounded-xl shadow-2xl backdrop-blur-md text-[10px] w-32 border border-white/20 animate-pop">
              <button data-win-id="${safeId}" onclick="event.stopPropagation(); this.closest('.win-quadrant-popover')?.classList.remove('!block'); window.MashCore.wm.snapTopLeft(this.dataset.winId)" class="p-1 hover:bg-white/20 rounded flex items-center justify-center space-x-1 transition cursor-pointer" title="Top-Left Quadrant (Alt+1)">
                <span>◰</span><span class="font-mono">TL</span>
              </button>
              <button data-win-id="${safeId}" onclick="event.stopPropagation(); this.closest('.win-quadrant-popover')?.classList.remove('!block'); window.MashCore.wm.snapTopRight(this.dataset.winId)" class="p-1 hover:bg-white/20 rounded flex items-center justify-center space-x-1 transition cursor-pointer" title="Top-Right Quadrant (Alt+2)">
                <span>◳</span><span class="font-mono">TR</span>
              </button>
              <button data-win-id="${safeId}" onclick="event.stopPropagation(); this.closest('.win-quadrant-popover')?.classList.remove('!block'); window.MashCore.wm.snapBottomLeft(this.dataset.winId)" class="p-1 hover:bg-white/20 rounded flex items-center justify-center space-x-1 transition cursor-pointer" title="Bottom-Left Quadrant (Alt+3)">
                <span>◱</span><span class="font-mono">BL</span>
              </button>
              <button data-win-id="${safeId}" onclick="event.stopPropagation(); this.closest('.win-quadrant-popover')?.classList.remove('!block'); window.MashCore.wm.snapBottomRight(this.dataset.winId)" class="p-1 hover:bg-white/20 rounded flex items-center justify-center space-x-1 transition cursor-pointer" title="Bottom-Right Quadrant (Alt+4)">
                <span>◲</span><span class="font-mono">BR</span>
              </button>
            </div>
          </div>
        </div>
        <button data-win-id="${safeId}" onclick="event.stopPropagation(); window.MashCore.wm.cycleWorkspace(this.dataset.winId)" title="Move to Next Workspace (Ctrl+Alt+M)" class="hidden sm:inline hover:text-gray-900 px-1 py-0.5 rounded hover:bg-black/5 cursor-pointer">⇥</button>
        ${isWin11 ? this.renderWindowControls(app.id) : ''}
      </div>
    `;
  }

  public refreshAllWindowControls() {
    this.windows.forEach(w => {
      const header = w.el.querySelector('.window-header');
      if (header) {
        header.innerHTML = this.renderHeaderHTML({ id: w.id, name: w.name, icon: w.icon });
        refreshIcons(header);
      }
    });
  }

  public reloadWindow(app: AppDefinition) {
    const existing = this.windows.find(w => w.id === app.id);
    if (!existing || existing.el.dataset.closing === '1') {
      this.createWindow(app);
      return;
    }
    if (existing.workspaceId !== this.currentWorkspace) {
      this.switchWorkspace(existing.workspaceId);
    }
    if (app.onReload) {
      try {
        app.onReload(existing.el);
      } catch (e) {
        console.warn('App reload error:', e);
      }
      this.focus(app.id);
      return;
    }
    if (app.onClose) {
      try { app.onClose(); } catch { /* ignore */ }
    }
    const bodyEl = existing.el.querySelector(`#win-body-${app.id}`) as HTMLElement | null;
    if (bodyEl) {
      bodyEl.innerHTML = app.render();
      refreshIcons(bodyEl);
    }
    if (app.onMount) {
      try { app.onMount(existing.el); } catch (e) { console.warn('App remount error:', e); }
    }
    this.focus(app.id);
  }

  public createWindow(app: AppDefinition, options?: { reload?: boolean }) {
    const existing = this.windows.find(w => w.id === app.id);
    if (existing) {
      if (options?.reload) {
        this.reloadWindow(app);
        return;
      }
      if (existing.workspaceId !== this.currentWorkspace) {
        this.switchWorkspace(existing.workspaceId);
      }
      this.focus(app.id);
      return;
    }

    const isMobile = window.innerWidth <= 640;
    const wa = this.getWorkArea();
    const winEl = document.createElement('div');
    winEl.id = `win-${app.id}`;
    winEl.className = `draggable-window glass rounded-xl window-shadow flex flex-col overflow-hidden border border-white/40 win-spring-entering`;

    let initialSnapMode: WindowSnapMode = null;
    if (isMobile) {
      this.applyRectBounds(winEl, this.getSnapBounds('maximized', wa));
      initialSnapMode = 'maximized';
    } else {
      const rawW = parseInt(app.width || '680', 10) || 680;
      const rawH = parseInt(app.height || '460', 10) || 460;
      const clampedW = Math.min(rawW, wa.widthNum);
      const clampedH = Math.min(rawH, wa.heightNum);
      const offset = (this.windows.length * 24) % 144;
      const maxLeft = wa.leftNum + Math.max(0, wa.widthNum - clampedW);
      const maxTop = wa.topNum + Math.max(0, wa.heightNum - clampedH);
      const initLeft = Math.max(wa.leftNum, Math.min(maxLeft, wa.leftNum + 36 + offset));
      const initTop = Math.max(wa.topNum, Math.min(maxTop, wa.topNum + 18 + offset));

      this.applyRectBounds(winEl, {
        top: initTop,
        left: initLeft,
        width: clampedW,
        height: clampedH
      });
    }

    winEl.style.zIndex = `${++this.activeZIndex}`;
    winEl.onmousedown = () => this.focus(app.id);

    winEl.innerHTML = `
      <div class="window-header relative z-30 h-9 shrink-0 bg-gray-200/50 backdrop-blur-md px-3 flex items-center justify-between border-b border-gray-300/50 cursor-move select-none" data-app-id="${escapeHTML(app.id)}">
        ${this.renderHeaderHTML(app)}
      </div>
      <div class="flex-1 min-w-0 min-h-0 overflow-hidden relative flex flex-col bg-white/50" id="win-body-${escapeHTML(app.id)}">
        ${app.render()}
      </div>
      <!-- Multi-edge native resize handles -->
      <div class="window-resizer window-resizer-e absolute top-9 bottom-3 right-0 w-1.5 cursor-e-resize z-10" data-resize-dir="e"></div>
      <div class="window-resizer window-resizer-s absolute bottom-0 left-3 right-3 h-1.5 cursor-s-resize z-10" data-resize-dir="s"></div>
      <div class="window-resizer window-resizer-w absolute top-9 bottom-3 left-0 w-1.5 cursor-w-resize z-10" data-resize-dir="w"></div>
      <div class="window-resizer window-resizer-sw absolute bottom-0 left-0 w-3 h-3 cursor-sw-resize z-20" data-resize-dir="sw"></div>
      <div class="window-resizer window-resizer-se absolute bottom-0 right-0 w-3.5 h-3.5 cursor-se-resize flex items-end justify-end p-0.5 opacity-40 hover:opacity-100 z-20" data-resize-dir="se">
        <svg viewBox="0 0 6 6" class="w-2 h-2 text-gray-600 fill-current"><polygon points="6,0 6,6 0,6"/></svg>
      </div>
    `;

    const container = document.getElementById('windows-container');
    if (container) {
      container.appendChild(winEl);
      if (!this.isRestoringState) {
        void winEl.offsetWidth;
        requestAnimationFrame(() => {
          winEl.classList.remove('win-spring-entering');
        });
      } else {
        winEl.classList.remove('win-spring-entering');
      }
    } else {
      winEl.classList.remove('win-spring-entering');
    }

    refreshIcons(winEl);

    const winState: WindowState = {
      id: app.id,
      name: app.name,
      icon: app.icon,
      el: winEl,
      isMaximized: isMobile,
      snapMode: initialSnapMode,
      workspaceId: this.currentWorkspace
    };

    this.windows.push(winState);
    this.makeDraggable(winEl, app.id);
    this.makeResizable(winEl, app.id);
    this.updateWorkspaceIndicators();
    this.updateTaskbar();

    (window as any).MashLauncherTheme?.updateActiveApp?.(app.name);
    (window as any).MashLauncherTheme?.onWindowsChanged?.();

    // Register active process in OS process manager
    processManager.registerProcess(app.id, app.name, winEl.id);

    if (app.onMount) {
      try { app.onMount(winEl); } catch (e) { console.warn("App mount error:", e); }
    }

    window.dispatchEvent(new CustomEvent('mashos_app_launched', { detail: { appId: app.id, name: app.name } }));
    if (!this.isRestoringState) {
      soundSystem.playOpenSound();
    }
    this.scheduleStateChanged();
  }

  public close(id: string) {
    const win = this.windows.find(w => w.id === id);
    if (!win || win.el.dataset.closing === '1') return;

    const pendingMin = this.minimizeTimers.get(id);
    if (pendingMin) {
      clearTimeout(pendingMin);
      this.minimizeTimers.delete(id);
    }
    const pendingSmooth = this.smoothTransitionTimers.get(id);
    if (pendingSmooth) {
      clearTimeout(pendingSmooth);
      this.smoothTransitionTimers.delete(id);
    }

    win.el.dataset.closing = '1';

    const app = (window as any).MashCore?.apps?.registry[id];
    if (app && app.onClose) {
      try { app.onClose(); } catch { /* ignore */ }
    }

    // Unregister process immediately
    processManager.unregisterByWindowId(win.el.id);

    this.windows = this.windows.filter(w => w.id !== id);
    this.updateWorkspaceIndicators();
    this.updateTaskbar();

    soundSystem.playCloseSound();

    const nextActive = this.getFocusedWindow();
    (window as any).MashLauncherTheme?.updateActiveApp?.(nextActive ? nextActive.name : 'Finder');
    (window as any).MashLauncherTheme?.onWindowsChanged?.();
    this.scheduleStateChanged();

    win.el.classList.remove('win-spring-entering', 'win-spring-minimizing');
    win.el.classList.add('win-spring-closing');
    const closeTimer = setTimeout(() => {
      win.el.remove();
      this.closeTimers.delete(id);
    }, 195);
    this.closeTimers.set(id, closeTimer);
  }

  public minimize(id: string) {
    const win = this.windows.find(w => w.id === id);
    if (!win || win.el.dataset.closing === '1') return;

    const alreadyHidden = win.el.classList.contains('hidden') || win.el.dataset.minimizing === '1';
    if (alreadyHidden) return;

    const pendingMin = this.minimizeTimers.get(id);
    if (pendingMin) {
      clearTimeout(pendingMin);
      this.minimizeTimers.delete(id);
    }

    win.el.dataset.minimizing = '1';
    win.el.style.transition = '';
    win.el.style.transform = '';
    win.el.classList.remove('win-spring-entering');
    win.el.classList.add('win-spring-minimizing');

    this.updateTaskbar();
    if (!this.isRestoringState) {
      soundSystem.playMinimizeSound();
    }

    const nextActive = this.getFocusedWindow();
    (window as any).MashLauncherTheme?.updateActiveApp?.(nextActive ? nextActive.name : 'Finder');
    (window as any).MashLauncherTheme?.onWindowsChanged?.();
    this.scheduleStateChanged();

    const timer = setTimeout(() => {
      win.el.classList.add('hidden');
      win.el.classList.remove('win-spring-minimizing');
      delete win.el.dataset.minimizing;
      this.minimizeTimers.delete(id);
    }, 215);
    this.minimizeTimers.set(id, timer);
  }

  private applySmoothTransition(el: HTMLElement) {
    const winId = el.id.replace(/^win-/, '');
    const prevTimer = this.smoothTransitionTimers.get(winId);
    if (prevTimer) {
      clearTimeout(prevTimer);
      this.smoothTransitionTimers.delete(winId);
    }
    el.classList.remove('dragging');
    el.style.transition =
      'top 0.34s cubic-bezier(0.34, 1.56, 0.64, 1), left 0.34s cubic-bezier(0.34, 1.56, 0.64, 1), width 0.34s cubic-bezier(0.34, 1.56, 0.64, 1), height 0.34s cubic-bezier(0.34, 1.56, 0.64, 1), transform 0.34s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.25s ease';
    el.style.transform = 'scale(0.985)';
    el.classList.add('window-snapped');
    void el.offsetWidth;
    requestAnimationFrame(() => {
      if (el.dataset.closing !== '1' && el.dataset.minimizing !== '1') {
        el.style.transform = 'scale(1)';
      }
    });
    const timer = setTimeout(() => {
      el.classList.remove('window-snapped');
      el.style.transition = '';
      el.style.transform = '';
      this.smoothTransitionTimers.delete(winId);
    }, 360);
    this.smoothTransitionTimers.set(winId, timer);
  }

  private applyRectBounds(el: HTMLElement, rect: RectBounds) {
    el.style.top = `${Math.round(rect.top)}px`;
    el.style.left = `${Math.round(rect.left)}px`;
    el.style.width = `${Math.round(rect.width)}px`;
    el.style.height = `${Math.round(rect.height)}px`;
  }

  public getWorkArea(): WorkAreaBounds {
    const vw = Math.max(240, window.innerWidth);
    const vh = Math.max(200, window.innerHeight);
    const isWin11 = document.body.classList.contains('launcher-win11');
    const isMacOS = document.body.classList.contains('launcher-macos');

    const osVisible = !document.getElementById('os-container')?.classList.contains('hidden');
    const headerRect = osVisible ? document.querySelector('header')?.getBoundingClientRect() : null;
    const asideEl = osVisible ? document.querySelector('aside') : null;
    const asideVisible = asideEl && getComputedStyle(asideEl).display !== 'none';
    const asideRect = asideVisible ? asideEl.getBoundingClientRect() : null;

    let topNum = 0;
    let leftNum = 0;
    let widthNum = vw;
    let heightNum = vh;

    if (isWin11) {
      const taskbarTop =
        headerRect && headerRect.height > 0 && headerRect.top > vh / 2
          ? Math.floor(headerRect.top)
          : vh - 48;
      topNum = 0;
      leftNum = 0;
      widthNum = vw;
      heightNum = Math.max(120, taskbarTop);
    } else if (isMacOS) {
      topNum =
        headerRect && headerRect.height > 0 && headerRect.top < vh / 2
          ? Math.ceil(headerRect.bottom)
          : 28;
      const dockReserve =
        asideRect && asideRect.width > 0 && asideRect.height > 0 && asideRect.top > vh / 2
          ? Math.max(84, Math.ceil(vh - asideRect.top) + 4)
          : 84;
      leftNum = 0;
      widthNum = vw;
      heightNum = Math.max(120, vh - topNum - dockReserve);
    } else {
      // Default MashOS: top bar + floating left dock
      topNum =
        headerRect && headerRect.height > 0 && headerRect.top < vh / 2
          ? Math.ceil(headerRect.bottom)
          : 44;
      leftNum =
        asideRect && asideRect.width > 0 && asideRect.left < vw / 2
          ? Math.ceil(asideRect.right) + 4
          : 80;
      widthNum = Math.max(120, vw - leftNum);
      heightNum = Math.max(120, vh - topNum);
    }

    // Strict viewport clamp invariants: leftNum + widthNum <= vw && topNum + heightNum <= vh
    leftNum = Math.max(0, Math.min(vw - 120, Math.round(leftNum)));
    topNum = Math.max(0, Math.min(vh - 120, Math.round(topNum)));
    widthNum = Math.max(120, Math.min(vw - leftNum, Math.floor(widthNum)));
    heightNum = Math.max(120, Math.min(vh - topNum, Math.floor(heightNum)));

    return {
      top: `${topNum}px`,
      left: `${leftNum}px`,
      width: `${widthNum}px`,
      height: `${heightNum}px`,
      topNum,
      leftNum,
      widthNum,
      heightNum
    };
  }

  public getSnapBounds(mode: Exclude<WindowSnapMode, null>, wa: WorkAreaBounds = this.getWorkArea()): RectBounds {
    const halfW = Math.floor(wa.widthNum / 2);
    const rightW = wa.widthNum - halfW;
    const halfH = Math.floor(wa.heightNum / 2);
    const bottomH = wa.heightNum - halfH;

    switch (mode) {
      case 'maximized':
        return { top: wa.topNum, left: wa.leftNum, width: wa.widthNum, height: wa.heightNum };
      case 'left':
        return { top: wa.topNum, left: wa.leftNum, width: halfW, height: wa.heightNum };
      case 'right':
        return { top: wa.topNum, left: wa.leftNum + halfW, width: rightW, height: wa.heightNum };
      case 'top-left':
        return { top: wa.topNum, left: wa.leftNum, width: halfW, height: halfH };
      case 'top-right':
        return { top: wa.topNum, left: wa.leftNum + halfW, width: rightW, height: halfH };
      case 'bottom-left':
        return { top: wa.topNum + halfH, left: wa.leftNum, width: halfW, height: bottomH };
      case 'bottom-right':
        return { top: wa.topNum + halfH, left: wa.leftNum + halfW, width: rightW, height: bottomH };
    }
  }

  private clampFloatingRect(rect: RectBounds, wa: WorkAreaBounds = this.getWorkArea()): RectBounds {
    const width = Math.max(Math.min(300, wa.widthNum), Math.min(Math.round(rect.width), wa.widthNum));
    const height = Math.max(Math.min(220, wa.heightNum), Math.min(Math.round(rect.height), wa.heightNum));
    const maxLeft = wa.leftNum + Math.max(0, wa.widthNum - width);
    const maxTop = wa.topNum + Math.max(0, wa.heightNum - height);
    const left = Math.max(wa.leftNum, Math.min(maxLeft, Math.round(rect.left)));
    const top = Math.max(wa.topNum, Math.min(maxTop, Math.round(rect.top)));
    return { top, left, width, height };
  }

  private applySnap(id: string, mode: Exclude<WindowSnapMode, null>, smooth: boolean = true) {
    const win = this.windows.find(w => w.id === id);
    if (!win) return;

    this.saveWindowBounds(win);
    if (smooth) this.applySmoothTransition(win.el);

    const wa = this.getWorkArea();
    const bounds = this.getSnapBounds(mode, wa);
    this.applyRectBounds(win.el, bounds);

    win.snapMode = mode;
    win.isMaximized = mode === 'maximized';
    this.focus(id);
    if (smooth && !this.isRestoringState) {
      soundSystem.playClickSound();
    }
    this.scheduleStateChanged();
  }

  public maximize(id: string) {
    const win = this.windows.find(w => w.id === id);
    if (!win) return;

    if (win.isMaximized) {
      this.applySmoothTransition(win.el);
      const wa = this.getWorkArea();
      const restored = this.clampFloatingRect({
        top: parseInt(win.prevTop || `${wa.topNum + 18}`, 10) || wa.topNum + 18,
        left: parseInt(win.prevLeft || `${wa.leftNum + 36}`, 10) || wa.leftNum + 36,
        width: parseInt(win.prevWidth || '680', 10) || 680,
        height: parseInt(win.prevHeight || '460', 10) || 460
      }, wa);
      this.applyRectBounds(win.el, restored);
      win.isMaximized = false;
      win.snapMode = null;
      this.focus(id);
      if (!this.isRestoringState) soundSystem.playClickSound();
      this.scheduleStateChanged();
      return;
    }

    this.applySnap(id, 'maximized');
  }

  public snapLeft(id: string) {
    this.applySnap(id, 'left');
  }

  public snapRight(id: string) {
    this.applySnap(id, 'right');
  }

  public snapTopLeft(id: string) {
    this.applySnap(id, 'top-left');
  }

  public snapTopRight(id: string) {
    this.applySnap(id, 'top-right');
  }

  public snapBottomLeft(id: string) {
    this.applySnap(id, 'bottom-left');
  }

  public snapBottomRight(id: string) {
    this.applySnap(id, 'bottom-right');
  }

  private saveWindowBounds(win: WindowState) {
    if (!win.isMaximized && !win.snapMode) {
      win.prevTop = win.el.style.top;
      win.prevLeft = win.el.style.left;
      win.prevWidth = win.el.style.width;
      win.prevHeight = win.el.style.height;
    }
  }

  public focus(id: string) {
    const win = this.windows.find(w => w.id === id);
    if (!win || win.el.dataset.closing === '1') return;

    const pendingMin = this.minimizeTimers.get(id);
    if (pendingMin) {
      clearTimeout(pendingMin);
      this.minimizeTimers.delete(id);
    }

    const wasHiddenOrMinimizing =
      win.el.classList.contains('hidden') ||
      win.el.classList.contains('win-spring-minimizing') ||
      win.el.dataset.minimizing === '1';

    delete win.el.dataset.minimizing;

    if (win.workspaceId !== this.currentWorkspace) {
      this.switchWorkspace(win.workspaceId);
    }

    if (wasHiddenOrMinimizing && !this.isRestoringState) {
      win.el.classList.add('win-spring-minimizing');
      win.el.classList.remove('hidden');
      void win.el.offsetWidth;
      requestAnimationFrame(() => {
        win.el.classList.remove('win-spring-minimizing');
      });
    } else {
      win.el.classList.remove('hidden', 'win-spring-minimizing');
    }

    win.el.style.zIndex = `${++this.activeZIndex}`;
    this.updateTaskbar();
    if (wasHiddenOrMinimizing && !this.isRestoringState) {
      soundSystem.playRestoreSound();
    }

    (window as any).MashLauncherTheme?.updateActiveApp?.(win.name);
    (window as any).MashLauncherTheme?.onWindowsChanged?.();
  }

  public getFocusedWindow(): WindowState | undefined {
    return [...this.windows]
      .filter(
        w =>
          w.workspaceId === this.currentWorkspace &&
          !w.el.classList.contains('hidden') &&
          !w.el.classList.contains('win-spring-minimizing') &&
          w.el.dataset.minimizing !== '1' &&
          w.el.dataset.closing !== '1'
      )
      .sort((a, b) => parseInt(b.el.style.zIndex || '0', 10) - parseInt(a.el.style.zIndex || '0', 10))[0];
  }

  // Virtual Workspaces (1 to 4)
  public switchWorkspace(num: number) {
    if (num < 1 || num > 4) return;
    this.currentWorkspace = num;

    // Filter windows by workspace
    this.windows.forEach(w => {
      if (w.workspaceId === num) {
        w.el.classList.remove('hidden');
      } else {
        w.el.classList.add('hidden');
      }
    });

    this.updateWorkspaceIndicators();
    this.updateTaskbar();
    this.scheduleStateChanged();
  }

  private scheduleStateChanged() {
    if (this.stateEmitTimer) clearTimeout(this.stateEmitTimer);
    this.stateEmitTimer = setTimeout(() => {
      window.dispatchEvent(new CustomEvent('mashos_window_state_changed', { detail: this.exportState() }));
    }, 350);
  }

  public exportState() {
    return {
      currentWorkspace: this.currentWorkspace,
      openWindows: this.windows.map((w) => ({
        id: w.id,
        workspaceId: w.workspaceId,
        top: w.el.style.top || '60px',
        left: w.el.style.left || '120px',
        width: w.el.style.width || '680px',
        height: w.el.style.height || '460px',
        isMaximized: !!w.isMaximized,
        snapMode: w.snapMode || null,
        minimized: w.el.classList.contains('hidden')
      }))
    };
  }

  public restoreState(state: {
    currentWorkspace?: number;
    openWindows?: Array<{
      id: string;
      workspaceId?: number;
      top?: string;
      left?: string;
      width?: string;
      height?: string;
      isMaximized?: boolean;
      snapMode?: WindowSnapMode;
      minimized?: boolean;
    }>;
  }) {
    if (!state || !Array.isArray(state.openWindows)) return;
    const registry = (window as any).MashCore?.apps?.registry || {};
    const wa = this.getWorkArea();
    this.isRestoringState = true;
    try {
      for (const item of state.openWindows) {
        if (!item?.id || !registry[item.id]) continue;
        if (!this.windows.some((w) => w.id === item.id)) {
          (window as any).MashCore?.apps?.open(item.id);
        }
        const win = this.windows.find((w) => w.id === item.id);
        if (!win) continue;
        if (item.workspaceId && item.workspaceId >= 1 && item.workspaceId <= 4) {
          win.workspaceId = item.workspaceId;
        }
        const snapMode: WindowSnapMode = item.snapMode || (item.isMaximized ? 'maximized' : null);
        if (snapMode) {
          this.applySnap(win.id, snapMode, false);
        } else {
          const clamped = this.clampFloatingRect({
            top: parseInt(item.top || `${wa.topNum + 18}`, 10) || wa.topNum + 18,
            left: parseInt(item.left || `${wa.leftNum + 36}`, 10) || wa.leftNum + 36,
            width: parseInt(item.width || '680', 10) || 680,
            height: parseInt(item.height || '460', 10) || 460
          }, wa);
          this.applyRectBounds(win.el, clamped);
          win.isMaximized = false;
          win.snapMode = null;
        }
        if (item.minimized) {
          win.el.classList.add('hidden');
        }
      }
      if (state.currentWorkspace && state.currentWorkspace >= 1 && state.currentWorkspace <= 4) {
        this.switchWorkspace(state.currentWorkspace);
      }
    } finally {
      this.isRestoringState = false;
    }
  }

  public cycleWorkspace(id: string) {
    const win = this.windows.find(w => w.id === id);
    if (!win) return;
    const nextWS = (win.workspaceId % 4) + 1;
    this.moveWindowToWorkspace(id, nextWS);
  }

  public moveWindowToWorkspace(id: string, targetWS: number) {
    const win = this.windows.find(w => w.id === id);
    if (!win) return;
    win.workspaceId = targetWS;

    if (targetWS !== this.currentWorkspace) {
      win.el.classList.add('hidden');
    }

    const wsBadge = win.el.querySelector('.window-header span.font-mono');
    if (wsBadge) {
      wsBadge.textContent = `WS ${targetWS}`;
    }

    this.updateWorkspaceIndicators();
    this.updateTaskbar();
    this.scheduleStateChanged();
  }

  public closeAll() {
    const list = [...this.windows];
    for (const win of list) {
      this.close(win.id);
    }
  }

  public minimizeAll() {
    const targets = this.windows.filter(
      w =>
        w.workspaceId === this.currentWorkspace &&
        !w.el.classList.contains('hidden') &&
        w.el.dataset.minimizing !== '1'
    );
    targets.forEach(w => this.minimize(w.id));
  }

  public restoreAll() {
    const targets = this.windows.filter(
      w =>
        w.workspaceId === this.currentWorkspace &&
        (w.el.classList.contains('hidden') || w.el.dataset.minimizing === '1')
    );
    targets.forEach(w => this.focus(w.id));
  }

  public hasVisibleWindowsInCurrentWorkspace(): boolean {
    return this.windows.some(
      w =>
        w.workspaceId === this.currentWorkspace &&
        !w.el.classList.contains('hidden') &&
        w.el.dataset.minimizing !== '1'
    );
  }

  public hasAnyWindowsInCurrentWorkspace(): boolean {
    return this.windows.some(w => w.workspaceId === this.currentWorkspace);
  }

  public toggleShowDesktop() {
    if (this.overviewOpen) this.closeOverview();
    if (this.hasVisibleWindowsInCurrentWorkspace()) {
      this.minimizeAll();
    } else if (this.hasAnyWindowsInCurrentWorkspace()) {
      this.restoreAll();
    }
  }

  public isOverviewOpen(): boolean {
    return this.overviewOpen;
  }

  public toggleOverview() {
    if (this.overviewOpen) {
      this.closeOverview();
    } else {
      this.openOverview();
    }
  }

  public openOverview() {
    this.overviewOpen = true;
    let overlay = document.getElementById('mash-native-overview');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'mash-native-overview';
      overlay.className = 'fixed inset-0 z-[2600] bg-slate-950/75 backdrop-blur-xl text-white flex flex-col p-5 sm:p-8 select-none animate-pop';
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay || (e.target as HTMLElement)?.id === 'mash-overview-grid-wrap') {
          this.closeOverview();
        }
      });
      document.body.appendChild(overlay);
    }

    this.renderOverviewContent(overlay);
    overlay.classList.remove('hidden');
  }

  public closeOverview() {
    this.overviewOpen = false;
    const overlay = document.getElementById('mash-native-overview');
    if (overlay) overlay.classList.add('hidden');
  }

  private renderOverviewContent(overlay: HTMLElement) {
    const currentWsWindows = this.windows.filter(w => w.workspaceId === this.currentWorkspace);
    const savedPresets = workspaceLayouts.listPresets();
    const wsTabs = [1, 2, 3, 4].map(ws => {
      const count = this.windows.filter(w => w.workspaceId === ws).length;
      const active = ws === this.currentWorkspace;
      const wsName = workspaceLayouts.getName(ws);
      return `
        <button type="button" data-ov-ws="${ws}"
          class="ov-ws-btn px-3.5 py-2 rounded-xl border text-xs font-medium transition cursor-pointer flex items-center gap-2 ${
            active
              ? 'bg-blue-600/90 border-blue-400 text-white shadow-lg'
              : 'bg-white/10 hover:bg-white/15 border-white/15 text-slate-200'
          }">
          <span>${ws}: ${escapeHTML(wsName)}</span>
          <span class="px-1.5 py-0.5 rounded-md text-[10px] font-mono ${active ? 'bg-white/20' : 'bg-black/30 text-slate-300'}">${count}</span>
        </button>
      `;
    }).join('');

    const cardsHtml = currentWsWindows.length === 0
      ? `
        <div class="m-auto text-center space-y-2 py-12">
          <div class="w-12 h-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center mx-auto">
            <i data-lucide="layout-grid" class="w-6 h-6 text-slate-300"></i>
          </div>
          <div class="text-sm font-semibold text-white">No open windows on Desktop ${this.currentWorkspace}</div>
          <p class="text-xs text-slate-400">Open an app or switch desktops above using Ctrl + Alt + ← / →</p>
        </div>
      `
      : `
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 w-full max-w-5xl mx-auto">
          ${currentWsWindows.map(w => {
            const isHidden = w.el.classList.contains('hidden');
            return `
              <div data-ov-win="${escapeHTML(w.id)}"
                class="ov-win-card group rounded-2xl border border-white/15 bg-slate-900/80 hover:bg-slate-800/90 hover:border-blue-400/60 p-4 transition cursor-pointer shadow-xl flex flex-col justify-between gap-3">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2.5 min-w-0">
                    <div class="w-9 h-9 rounded-xl bg-blue-500/20 border border-blue-400/30 flex items-center justify-center shrink-0">
                      <i data-lucide="${escapeHTML(w.icon)}" class="w-4 h-4 text-blue-300"></i>
                    </div>
                    <div class="min-w-0">
                      <div class="text-sm font-semibold text-white truncate">${escapeHTML(w.name)}</div>
                      <div class="text-[11px] text-slate-400">${isHidden ? 'Minimized' : w.isMaximized ? 'Maximized' : 'Active Window'}</div>
                    </div>
                  </div>
                  <button type="button" data-ov-close="${escapeHTML(w.id)}" title="Close window"
                    class="ov-close-btn w-7 h-7 rounded-lg bg-white/5 hover:bg-rose-500/80 text-slate-300 hover:text-white flex items-center justify-center transition cursor-pointer shrink-0">
                    ×
                  </button>
                </div>
                <div class="flex items-center justify-between pt-2 border-t border-white/10 text-[11px] text-slate-400">
                  <span>Desktop ${w.workspaceId}</span>
                  <span class="text-blue-300 opacity-0 group-hover:opacity-100 transition">Click to focus →</span>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      `;

    overlay.innerHTML = `
      <div class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-white/10 max-w-5xl w-full mx-auto">
        <div>
          <h2 class="text-base font-bold text-white tracking-tight">Task View &amp; Workspaces</h2>
          <p class="text-[11px] text-slate-400">Named desktops, Snap Layouts &amp; cloud-saved window arrangements</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          ${wsTabs}
          <button type="button" id="ov-close-overlay" class="ml-2 px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs text-white cursor-pointer">Done</button>
        </div>
      </div>

      <!-- Snap Layouts & Saved Presets Bar -->
      <div class="max-w-5xl w-full mx-auto pt-4 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-1.5">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 mr-1">Snap Layout:</span>
          <button type="button" data-snap-preset="split-50" class="ov-snap-btn px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-sky-600/70 border border-white/10 text-[11px] cursor-pointer transition">50 / 50</button>
          <button type="button" data-snap-preset="focus-70-30" class="ov-snap-btn px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-sky-600/70 border border-white/10 text-[11px] cursor-pointer transition">70 / 30</button>
          <button type="button" data-snap-preset="triple-col" class="ov-snap-btn px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-sky-600/70 border border-white/10 text-[11px] cursor-pointer transition">3 Columns</button>
          <button type="button" data-snap-preset="grid-2x2" class="ov-snap-btn px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-sky-600/70 border border-white/10 text-[11px] cursor-pointer transition">2×2 Grid</button>
          <button type="button" data-snap-preset="top-bottom" class="ov-snap-btn px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-sky-600/70 border border-white/10 text-[11px] cursor-pointer transition">Top / Bottom</button>
        </div>
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" id="ov-rename-ws" class="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/10 text-[11px] cursor-pointer">Rename</button>
          <button type="button" id="ov-save-layout" class="px-3 py-1.5 rounded-xl bg-emerald-600/85 hover:bg-emerald-500 text-[11px] font-semibold cursor-pointer">Save Layout</button>
        </div>
      </div>

      ${savedPresets.length > 0 ? `
        <div class="max-w-5xl w-full mx-auto pt-3 flex flex-wrap items-center gap-2">
          <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400">Saved:</span>
          ${savedPresets.map((p) => `
            <div class="flex items-center rounded-xl bg-white/10 border border-white/15 overflow-hidden text-[11px]">
              <button type="button" data-ov-restore="${escapeHTML(p.id)}" class="ov-restore-btn px-2.5 py-1 hover:bg-sky-600/60 cursor-pointer">${escapeHTML(p.name)} (${p.windows.length})</button>
              <button type="button" data-ov-del-preset="${escapeHTML(p.id)}" class="ov-del-preset-btn px-1.5 py-1 hover:bg-rose-600/70 text-slate-300 hover:text-white cursor-pointer">×</button>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div id="mash-overview-grid-wrap" class="flex-1 overflow-y-auto py-6 flex items-start">
        ${cardsHtml}
      </div>
    `;

    refreshIcons(overlay);

    overlay.querySelector('#ov-close-overlay')?.addEventListener('click', () => this.closeOverview());
    overlay.querySelector('#ov-save-layout')?.addEventListener('click', () => {
      workspaceLayouts.saveCurrentLayout(undefined, this.currentWorkspace);
      this.renderOverviewContent(overlay);
    });
    overlay.querySelector('#ov-rename-ws')?.addEventListener('click', async () => {
      const next = await osPrompt({
        title: `Rename Desktop ${this.currentWorkspace}`,
        message: 'Enter a custom workspace name:',
        defaultValue: workspaceLayouts.getName(this.currentWorkspace)
      });
      if (next && next.trim()) {
        workspaceLayouts.setName(this.currentWorkspace, next.trim());
        this.renderOverviewContent(overlay);
      }
    });
    overlay.querySelectorAll('.ov-snap-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = (btn as HTMLElement).dataset.snapPreset as any;
        this.closeOverview();
        workspaceLayouts.applySnapPreset(preset);
      });
    });
    overlay.querySelectorAll('.ov-restore-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.ovRestore || '';
        this.closeOverview();
        workspaceLayouts.restorePreset(id);
      });
    });
    overlay.querySelectorAll('.ov-del-preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = (btn as HTMLElement).dataset.ovDelPreset || '';
        workspaceLayouts.deletePreset(id);
        this.renderOverviewContent(overlay);
      });
    });
    overlay.querySelectorAll('.ov-ws-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const ws = Number((btn as HTMLElement).dataset.ovWs || '1');
        this.switchWorkspace(ws);
        this.renderOverviewContent(overlay);
      });
    });
    overlay.querySelectorAll('.ov-close-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const winId = (btn as HTMLElement).dataset.ovClose || '';
        if (winId) {
          this.close(winId);
          this.renderOverviewContent(overlay);
        }
      });
    });
    overlay.querySelectorAll('.ov-win-card').forEach(card => {
      card.addEventListener('click', () => {
        const winId = (card as HTMLElement).dataset.ovWin || '';
        if (winId) {
          this.closeOverview();
          this.focus(winId);
        }
      });
    });
  }

  public tileWindows(mode: 'grid' | 'horizontal' | 'vertical' = 'grid') {
    const visible = this.windows.filter(w => !w.el.classList.contains('hidden') && w.workspaceId === this.currentWorkspace);
    if (visible.length === 0) return;

    const wa = this.getWorkArea();
    const startLeft = wa.leftNum;
    const startTop = wa.topNum;
    const availWidth = wa.widthNum;
    const availHeight = wa.heightNum;

    if (mode === 'vertical' || visible.length === 1) {
      const baseW = Math.floor(availWidth / visible.length);
      visible.forEach((win, idx) => {
        this.saveWindowBounds(win);
        win.isMaximized = visible.length === 1;
        win.snapMode = visible.length === 1 ? 'maximized' : null;
        const left = startLeft + idx * baseW;
        const width = idx === visible.length - 1 ? availWidth - idx * baseW : baseW;
        win.el.style.transition = 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)';
        this.applyRectBounds(win.el, { top: startTop, left, width, height: availHeight });
        setTimeout(() => { win.el.style.transition = ''; }, 250);
      });
      return;
    }

    if (mode === 'horizontal') {
      const baseH = Math.floor(availHeight / visible.length);
      visible.forEach((win, idx) => {
        this.saveWindowBounds(win);
        win.isMaximized = false;
        win.snapMode = null;
        const top = startTop + idx * baseH;
        const height = idx === visible.length - 1 ? availHeight - idx * baseH : baseH;
        win.el.style.transition = 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)';
        this.applyRectBounds(win.el, { top, left: startLeft, width: availWidth, height });
        setTimeout(() => { win.el.style.transition = ''; }, 250);
      });
      return;
    }

    // Grid layout
    if (visible.length === 2) {
      this.applySnap(visible[0].id, 'left');
      this.applySnap(visible[1].id, 'right');
      return;
    }

    if (visible.length === 3) {
      this.applySnap(visible[0].id, 'left');
      this.applySnap(visible[1].id, 'top-right');
      this.applySnap(visible[2].id, 'bottom-right');
      return;
    }

    const cols = Math.ceil(Math.sqrt(visible.length));
    const rows = Math.ceil(visible.length / cols);
    const colW = Math.floor(availWidth / cols);
    const rowH = Math.floor(availHeight / rows);

    visible.forEach((win, idx) => {
      const c = idx % cols;
      const r = Math.floor(idx / cols);
      this.saveWindowBounds(win);
      win.isMaximized = false;
      win.snapMode = null;
      const width = c === cols - 1 ? availWidth - c * colW : colW;
      const height = r === rows - 1 ? availHeight - r * rowH : rowH;
      win.el.style.transition = 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)';
      this.applyRectBounds(win.el, {
        top: startTop + r * rowH,
        left: startLeft + c * colW,
        width,
        height
      });
      setTimeout(() => { win.el.style.transition = ''; }, 250);
    });
  }

  public cascadeWindows() {
    const visible = this.windows.filter(w => !w.el.classList.contains('hidden') && w.workspaceId === this.currentWorkspace);
    if (visible.length === 0) return;

    const wa = this.getWorkArea();
    const baseTop = wa.topNum + 10;
    const baseLeft = wa.leftNum + 10;
    const offset = 32;
    const width = Math.max(Math.min(300, wa.widthNum), Math.min(720, wa.widthNum - 40));
    const height = Math.max(Math.min(220, wa.heightNum), Math.min(500, wa.heightNum - 40));

    visible.forEach((win, idx) => {
      this.saveWindowBounds(win);
      win.isMaximized = false;
      win.snapMode = null;
      win.el.style.transition = 'all 0.2s cubic-bezier(0.16, 1, 0.3, 1)';
      const clamped = this.clampFloatingRect({
        top: baseTop + (idx * offset) % Math.max(32, wa.heightNum - height),
        left: baseLeft + (idx * offset) % Math.max(32, wa.widthNum - width),
        width,
        height
      }, wa);
      this.applyRectBounds(win.el, clamped);
      win.el.style.zIndex = `${++this.activeZIndex}`;
      setTimeout(() => { win.el.style.transition = ''; }, 250);
    });
  }

  public updateWorkspaceIndicators() {
    const container = document.getElementById('workspace-selector');
    if (!container) return;

    container.innerHTML = [1, 2, 3, 4].map(num => {
      const count = this.windows.filter(w => w.workspaceId === num).length;
      const isActive = num === this.currentWorkspace;
      const wsName = workspaceLayouts.getName(num);
      return `
        <button onclick="window.MashCore.wm.switchWorkspace(${num})"
          title="${escapeHTML(wsName)} (Desktop ${num})${count > 0 ? ` • ${count} open` : ''}"
          class="relative px-2 py-0.5 rounded text-[11px] font-mono transition cursor-pointer flex items-center space-x-1 ${
            isActive
              ? 'bg-blue-600 text-white font-bold shadow-xs'
              : 'text-gray-300 hover:text-white hover:bg-white/10'
          }">
          <span>${num}</span>
          ${count > 0 ? `<span class="w-1.5 h-1.5 rounded-full ${isActive ? 'bg-white' : 'bg-sky-400'}"></span>` : ''}
        </button>
      `;
    }).join('');
    window.dispatchEvent(new CustomEvent('mashos_wm_changed'));
  }

  private handleGlobalShortcuts(e: KeyboardEvent) {
    if (typeof (window as any).isScreenLockedOrLogin === 'function' && (window as any).isScreenLockedOrLogin()) {
      return;
    }

    // Ctrl + Alt + 1..4 for Virtual Workspace switching
    // (Alt+Left/Right/Up/Down & Alt+1..4 window snaps are handled by ShortcutManager)
    if (e.ctrlKey && e.altKey && !e.metaKey) {
      if (['1', '2', '3', '4'].includes(e.key)) {
        e.preventDefault();
        this.switchWorkspace(parseInt(e.key, 10));
      }
    }
  }

  private detectDragSnapZone(clientX: number, clientY: number, wa: WorkAreaBounds): WindowSnapMode {
    const leftEdge = Math.max(28, wa.leftNum + 18);
    const rightEdge = Math.min(window.innerWidth - 28, wa.leftNum + wa.widthNum - 18);
    const topEdge = wa.topNum + 14;
    const cornerLeft = Math.max(40, wa.leftNum + 42);
    const cornerRight = Math.min(window.innerWidth - 40, wa.leftNum + wa.widthNum - 42);
    const cornerTopLimit = wa.topNum + Math.min(76, Math.floor(wa.heightNum * 0.22));
    const cornerBottomLimit = wa.topNum + wa.heightNum - Math.min(76, Math.floor(wa.heightNum * 0.22));

    if (clientX < cornerLeft && clientY < cornerTopLimit) return 'top-left';
    if (clientX > cornerRight && clientY < cornerTopLimit) return 'top-right';
    if (clientX < cornerLeft && clientY > cornerBottomLimit) return 'bottom-left';
    if (clientX > cornerRight && clientY > cornerBottomLimit) return 'bottom-right';
    if (clientX < leftEdge) return 'left';
    if (clientX > rightEdge) return 'right';
    if (clientY <= topEdge) return 'maximized';
    return null;
  }

  private makeDraggable(winEl: HTMLElement, id: string) {
    const header = winEl.querySelector('.window-header') as HTMLElement;
    if (!header) return;

    let startX = 0, startY = 0, originLeft = 0, originTop = 0, dragging = false;
    let lastTapTime = 0;
    let unsnappedOnDrag = false;
    const snapPreview = document.getElementById('snap-preview');

    header.onpointerdown = (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      e.preventDefault();
      this.focus(id);
      dragging = true;
      unsnappedOnDrag = false;
      header.setPointerCapture?.(e.pointerId);
      winEl.classList.add('dragging');
      document.body.classList.add('is-dragging-window');
      startX = e.clientX;
      startY = e.clientY;
      originLeft = winEl.offsetLeft;
      originTop = winEl.offsetTop;
    };

    header.onpointermove = (e) => {
      if (!dragging) return;
      const dist = Math.hypot(e.clientX - startX, e.clientY - startY);
      const winState = this.windows.find(w => w.id === id);
      const wa = this.getWorkArea();

      // Native OS gesture: dragging a maximized or snapped window restores its floating size under the cursor
      if (winState && (winState.isMaximized || winState.snapMode) && !unsnappedOnDrag && dist > 6) {
        unsnappedOnDrag = true;
        const targetW = Math.min(parseInt(winState.prevWidth || '680', 10) || 680, wa.widthNum);
        const targetH = Math.min(parseInt(winState.prevHeight || '460', 10) || 460, wa.heightNum);
        const ratio = Math.min(0.85, Math.max(0.15, (startX - winEl.offsetLeft) / Math.max(1, winEl.offsetWidth)));

        winEl.style.width = `${targetW}px`;
        winEl.style.height = `${targetH}px`;
        winState.isMaximized = false;
        winState.snapMode = null;

        originLeft = Math.max(wa.leftNum - targetW + 120, Math.min(wa.leftNum + wa.widthNum - 120, Math.round(e.clientX - targetW * ratio)));
        originTop = Math.max(wa.topNum, Math.min(wa.topNum + wa.heightNum - 36, Math.round(e.clientY - 18)));
        startX = e.clientX;
        startY = e.clientY;
      }

      let newTop = originTop + (e.clientY - startY);
      let newLeft = originLeft + (e.clientX - startX);

      const maxTop = Math.max(wa.topNum, wa.topNum + wa.heightNum - 36);
      const minLeft = wa.leftNum - winEl.offsetWidth + 120;
      const maxLeft = Math.max(wa.leftNum, wa.leftNum + wa.widthNum - 120);
      newTop = Math.max(wa.topNum, Math.min(maxTop, newTop));
      newLeft = Math.max(minLeft, Math.min(maxLeft, newLeft));

      winEl.style.top = `${Math.round(newTop)}px`;
      winEl.style.left = `${Math.round(newLeft)}px`;

      // Edge and 4-quadrant corner snapping previews using exact work area bounds
      if (snapPreview && dist > 6) {
        const zone = this.detectDragSnapZone(e.clientX, e.clientY, wa);
        if (zone) {
          this.applyRectBounds(snapPreview, this.getSnapBounds(zone, wa));
          snapPreview.classList.remove('hidden');
        } else {
          snapPreview.classList.add('hidden');
        }
      }
    };

    const stopDrag = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      header.releasePointerCapture?.(e.pointerId);
      winEl.classList.remove('dragging');
      document.body.classList.remove('is-dragging-window');

      const distanceMoved = Math.hypot(e.clientX - startX, e.clientY - startY);
      const isButtonTarget = !!(e.target as HTMLElement)?.closest('button');
      const hadPreview = !!(snapPreview && !snapPreview.classList.contains('hidden'));
      if (snapPreview) snapPreview.classList.add('hidden');

      // Native OS titlebar gesture: double-click / double-tap titlebar to Maximize or Restore
      if (distanceMoved < 6 && !isButtonTarget && !unsnappedOnDrag) {
        const now = Date.now();
        if (now - lastTapTime <= 320) {
          lastTapTime = 0;
          this.maximize(id);
        } else {
          lastTapTime = now;
        }
        return;
      }

      if (hadPreview) {
        const wa = this.getWorkArea();
        const zone = this.detectDragSnapZone(e.clientX, e.clientY, wa);
        if (zone) {
          this.applySnap(id, zone);
          return;
        }
      }
      this.scheduleStateChanged();
    };

    header.onpointerup = stopDrag;
    header.onpointercancel = stopDrag;
  }

  private makeResizable(winEl: HTMLElement, id: string) {
    const resizers = winEl.querySelectorAll('.window-resizer');
    if (resizers.length === 0) return;

    resizers.forEach((node) => {
      const resizer = node as HTMLElement;
      const dir = resizer.dataset.resizeDir || 'se';
      let startX = 0, startY = 0, startW = 0, startH = 0, startLeft = 0, startTop = 0, resizing = false;

      resizer.onpointerdown = (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.focus(id);
        resizing = true;
        resizer.setPointerCapture?.(e.pointerId);
        winEl.classList.add('dragging');
        document.body.classList.add('is-resizing-window');
        startX = e.clientX;
        startY = e.clientY;
        startW = winEl.offsetWidth;
        startH = winEl.offsetHeight;
        startLeft = winEl.offsetLeft;
        startTop = winEl.offsetTop;
      };

      resizer.onpointermove = (e) => {
        if (!resizing) return;
        const wa = this.getWorkArea();
        const minW = Math.min(300, wa.widthNum);
        const minH = Math.min(220, wa.heightNum);
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;

        if (dir === 'e' || dir === 'se') {
          const maxRightW = Math.max(minW, wa.leftNum + wa.widthNum - startLeft);
          winEl.style.width = `${Math.min(maxRightW, Math.max(minW, Math.round(startW + dx)))}px`;
        }
        if (dir === 's' || dir === 'se' || dir === 'sw') {
          const maxBottomH = Math.max(minH, wa.topNum + wa.heightNum - startTop);
          winEl.style.height = `${Math.min(maxBottomH, Math.max(minH, Math.round(startH + dy)))}px`;
        }
        if (dir === 'w' || dir === 'sw') {
          const maxExpandLeft = startLeft + startW - wa.leftNum;
          const nextW = Math.min(maxExpandLeft, Math.max(minW, Math.round(startW - dx)));
          const nextLeft = Math.max(wa.leftNum, startLeft + startW - nextW);
          winEl.style.width = `${nextW}px`;
          winEl.style.left = `${nextLeft}px`;
        }
        const winState = this.windows.find(w => w.id === id);
        if (winState) {
          winState.isMaximized = false;
          winState.snapMode = null;
        }
      };

      const stopResize = (e: PointerEvent) => {
        if (!resizing) return;
        resizing = false;
        resizer.releasePointerCapture?.(e.pointerId);
        winEl.classList.remove('dragging');
        document.body.classList.remove('is-resizing-window');
        this.scheduleStateChanged();
      };

      resizer.onpointerup = stopResize;
      resizer.onpointercancel = stopResize;
    });
  }

  public updateTaskbar() {
    const container = document.getElementById('taskbar-running-apps');
    if (!container) return;

    // Filter to current workspace windows
    const currentWSWindows = this.windows.filter(w => w.workspaceId === this.currentWorkspace);
    const focusedWin = this.getFocusedWindow();

    container.innerHTML = currentWSWindows.map(w => {
      const isHidden =
        w.el.classList.contains('hidden') ||
        w.el.classList.contains('win-spring-minimizing') ||
        w.el.dataset.minimizing === '1';
      const isFocused = !isHidden && focusedWin?.id === w.id;
      const pillClass = isHidden
        ? 'bg-white/5 border border-transparent opacity-65 text-slate-300'
        : isFocused
        ? 'bg-blue-600/35 border border-blue-400/50 text-white shadow-sm font-semibold'
        : 'bg-white/15 border border-white/10 text-slate-100 font-medium';
      return `
        <button data-win-id="${escapeHTML(w.id)}" onclick="window.MashCore.wm.focus(this.dataset.winId)"
          title="${escapeHTML(w.name)}${isHidden ? ' (Minimized)' : isFocused ? ' (Active)' : ''}"
          class="px-2.5 py-1 ${pillClass} hover:bg-white/25 rounded-lg text-xs flex items-center space-x-1.5 transition cursor-pointer shrink-0">
          <i data-lucide="${escapeHTML(w.icon)}" class="w-3.5 h-3.5 ${isFocused ? 'text-sky-300' : 'text-blue-400'}"></i>
          <span class="truncate max-w-[95px]">${escapeHTML(w.name)}</span>
          ${!isHidden ? `<span class="w-1.5 h-1.5 rounded-full ${isFocused ? 'bg-sky-300' : 'bg-white/60'}"></span>` : ''}
        </button>
      `;
    }).join('');

    refreshIcons(container);
  }

  public recomputeWorkAreaLayouts() {
    const wa = this.getWorkArea();
    const isMobile = window.innerWidth <= 640;

    this.windows.forEach(w => {
      if (w.snapMode) {
        this.applyRectBounds(w.el, this.getSnapBounds(w.snapMode, wa));
        w.isMaximized = w.snapMode === 'maximized';
      } else if (w.isMaximized || isMobile) {
        this.applyRectBounds(w.el, this.getSnapBounds('maximized', wa));
        w.isMaximized = true;
        w.snapMode = 'maximized';
      } else {
        const clamped = this.clampFloatingRect({
          top: parseInt(w.el.style.top || `${wa.topNum + 18}`, 10) || wa.topNum + 18,
          left: parseInt(w.el.style.left || `${wa.leftNum + 36}`, 10) || wa.leftNum + 36,
          width: parseInt(w.el.style.width || '680', 10) || 680,
          height: parseInt(w.el.style.height || '460', 10) || 460
        }, wa);
        this.applyRectBounds(w.el, clamped);
      }
    });
  }

  private handleWindowResize() {
    this.recomputeWorkAreaLayouts();
  }
}

export const windowManager = new WindowManager();
(window as any).windowManager = windowManager;
