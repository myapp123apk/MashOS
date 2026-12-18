// MashOS Global Keyboard Shortcut Manager
// Maps common keys to app launches (e.g. Ctrl+N for Notes, Ctrl+T for Terminal),
// window management, quadrant snapping, and provides an interactive 'Shortcuts' helper modal.

import { escapeHTML, refreshIcons } from './utils.ts';
import { isScreenLockedOrLogin } from './auth.ts';

export interface ShortcutDefinition {
  id: string;
  category: 'apps' | 'window' | 'system';
  keys: string[]; // e.g. ['Ctrl', 'N']
  keyLabel: string; // e.g. "Ctrl + N"
  description: string;
  action: () => void;
  matches: (e: KeyboardEvent) => boolean;
}

export class ShortcutManager {
  private shortcuts: ShortcutDefinition[] = [];
  private isModalOpen: boolean = false;

  constructor() {
    this.initDefaultShortcuts();
    this.bindGlobalListener();
  }

  private initDefaultShortcuts() {
    const isMac = typeof navigator !== 'undefined' && /Mac|iPod|iPhone|iPad/.test(navigator.platform);
    const mod = isMac ? 'Cmd' : 'Ctrl';

    // 1. App Launchers
    this.register({
      id: 'app-notes',
      category: 'apps',
      keys: [mod, 'N'],
      keyLabel: `${mod} + N`,
      description: 'Launch Notes',
      action: () => (window as any).MashCore?.apps?.open('notes'),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'n' || e.code === 'KeyN')
    });

    this.register({
      id: 'app-terminal',
      category: 'apps',
      keys: [mod, 'T'],
      keyLabel: `${mod} + T`,
      description: 'Launch Unix Shell Terminal',
      action: () => (window as any).MashCore?.apps?.open('terminal'),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 't' || e.code === 'KeyT')
    });

    this.register({
      id: 'app-files',
      category: 'apps',
      keys: [mod, 'E'],
      keyLabel: `${mod} + E`,
      description: 'Open Files Explorer',
      action: () => (window as any).MashCore?.apps?.open('files'),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'e' || e.code === 'KeyE')
    });

    this.register({
      id: 'app-browser',
      category: 'apps',
      keys: [mod, 'B'],
      keyLabel: `${mod} + B`,
      description: 'Launch Cloud Web Browser',
      action: () => (window as any).MashCore?.apps?.open('browser'),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'b' || e.code === 'KeyB')
    });

    this.register({
      id: 'app-code',
      category: 'apps',
      keys: [mod, 'K'],
      keyLabel: `${mod} + K`,
      description: 'Open Code Studio Editor',
      action: () => (window as any).MashCore?.apps?.open('codeeditor'),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'k' || e.code === 'KeyK')
    });

    this.register({
      id: 'app-docs',
      category: 'apps',
      keys: [mod, 'D'],
      keyLabel: `${mod} + D`,
      description: 'Open Documents Studio',
      action: () => (window as any).MashCore?.apps?.open('docs'),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'd' || e.code === 'KeyD')
    });

    this.register({
      id: 'app-spreadsheets',
      category: 'apps',
      keys: [mod, 'S'],
      keyLabel: `${mod} + S`,
      description: 'Open Spreadsheets (Formula Editor)',
      action: () => (window as any).MashCore?.apps?.open('spreadsheets'),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 's' || e.code === 'KeyS')
    });

    this.register({
      id: 'app-maps',
      category: 'apps',
      keys: [mod, 'Shift', 'G'],
      keyLabel: `${mod} + Shift + G`,
      description: 'Open Maps (MapTiler Navigation & Places)',
      action: () => (window as any).MashCore?.apps?.open('maps'),
      matches: (e) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'g' || e.code === 'KeyG')
    });

    this.register({
      id: 'app-chat',
      category: 'apps',
      keys: [mod, 'Shift', 'M'],
      keyLabel: `${mod} + Shift + M`,
      description: 'Open Chat (Real-Time Messaging)',
      action: () => (window as any).MashCore?.apps?.open('chat'),
      matches: (e) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'm' || e.code === 'KeyM')
    });

    this.register({
      id: 'app-calc',
      category: 'apps',
      keys: [mod, 'Shift', 'C'],
      keyLabel: `${mod} + Shift + C`,
      description: 'Open System Calculator',
      action: () => (window as any).MashCore?.apps?.open('calculator'),
      matches: (e) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'c' || e.code === 'KeyC')
    });

    this.register({
      id: 'app-settings',
      category: 'apps',
      keys: [mod, ','],
      keyLabel: `${mod} + ,`,
      description: 'Open System Settings',
      action: () => (window as any).MashCore?.apps?.open('settings'),
      matches: (e) => (e.ctrlKey || e.metaKey) && (e.key === ',' || e.code === 'Comma')
    });

    this.register({
      id: 'app-taskmanager',
      category: 'apps',
      keys: [mod, 'Shift', 'Esc'],
      keyLabel: `${mod} + Shift + Esc`,
      description: 'Launch Task Manager & Monitor',
      action: () => (window as any).MashCore?.apps?.open('taskmanager'),
      matches: (e) => (e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === 'Escape' || e.code === 'Escape')
    });

    this.register({
      id: 'app-screenshot',
      category: 'apps',
      keys: [mod, 'Shift', 'S'],
      keyLabel: `${mod} + Shift + S`,
      description: 'Capture Screen / Area',
      action: () => (window as any).MashCore?.apps?.open('screenshot'),
      matches: (e) => (e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && (e.key.toLowerCase() === 's' || e.code === 'KeyS')
    });

    this.register({
      id: 'app-media',
      category: 'apps',
      keys: [mod, 'M'],
      keyLabel: `${mod} + M`,
      description: 'Open Media Player (Audio & Video)',
      action: () => (window as any).MashCore?.apps?.open('mediaplayer'),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'm' || e.code === 'KeyM')
    });

    // 2. Window Management & Quadrant Snapping
    this.register({
      id: 'win-snap-left',
      category: 'window',
      keys: ['Alt', 'Left'],
      keyLabel: 'Alt + ←',
      description: 'Snap Active Window to Left Half',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) (window as any).MashCore?.wm?.snapLeft(active.id);
      },
      matches: (e) => e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === 'ArrowLeft'
    });

    this.register({
      id: 'win-snap-right',
      category: 'window',
      keys: ['Alt', 'Right'],
      keyLabel: 'Alt + →',
      description: 'Snap Active Window to Right Half',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) (window as any).MashCore?.wm?.snapRight(active.id);
      },
      matches: (e) => e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === 'ArrowRight'
    });

    this.register({
      id: 'win-snap-top-left',
      category: 'window',
      keys: ['Alt', '1'],
      keyLabel: 'Alt + 1',
      description: 'Snap Active Window to Top-Left Quadrant ◰',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) (window as any).MashCore?.wm?.snapTopLeft(active.id);
      },
      matches: (e) => e.altKey && !e.ctrlKey && !e.metaKey && e.key === '1'
    });

    this.register({
      id: 'win-snap-top-right',
      category: 'window',
      keys: ['Alt', '2'],
      keyLabel: 'Alt + 2',
      description: 'Snap Active Window to Top-Right Quadrant ◳',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) (window as any).MashCore?.wm?.snapTopRight(active.id);
      },
      matches: (e) => e.altKey && !e.ctrlKey && !e.metaKey && e.key === '2'
    });

    this.register({
      id: 'win-snap-bottom-left',
      category: 'window',
      keys: ['Alt', '3'],
      keyLabel: 'Alt + 3',
      description: 'Snap Active Window to Bottom-Left Quadrant ◱',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) (window as any).MashCore?.wm?.snapBottomLeft(active.id);
      },
      matches: (e) => e.altKey && !e.ctrlKey && !e.metaKey && e.key === '3'
    });

    this.register({
      id: 'win-snap-bottom-right',
      category: 'window',
      keys: ['Alt', '4'],
      keyLabel: 'Alt + 4',
      description: 'Snap Active Window to Bottom-Right Quadrant ◲',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) (window as any).MashCore?.wm?.snapBottomRight(active.id);
      },
      matches: (e) => e.altKey && !e.ctrlKey && !e.metaKey && e.key === '4'
    });

    this.register({
      id: 'win-maximize',
      category: 'window',
      keys: ['Alt', 'Up'],
      keyLabel: 'Alt + ↑',
      description: 'Maximize / Restore Active Window',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) (window as any).MashCore?.wm?.maximize(active.id);
      },
      matches: (e) => e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowUp'
    });

    this.register({
      id: 'win-minimize',
      category: 'window',
      keys: ['Alt', 'Down'],
      keyLabel: 'Alt + ↓',
      description: 'Minimize Active Window',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) {
          if (active.isMaximized) (window as any).MashCore?.wm?.maximize(active.id);
          else (window as any).MashCore?.wm?.minimize(active.id);
        }
      },
      matches: (e) => e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowDown'
    });

    this.register({
      id: 'win-close',
      category: 'window',
      keys: ['Alt', 'W'],
      keyLabel: 'Alt + W',
      description: 'Close Active Window',
      action: () => {
        const active = (window as any).MashCore?.wm?.getFocusedWindow();
        if (active) (window as any).MashCore?.wm?.close(active.id);
      },
      matches: (e) => e.altKey && !e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key.toLowerCase() === 'w' || e.code === 'KeyW')
    });

    this.register({
      id: 'win-close-all-tabs',
      category: 'window',
      keys: ['Alt', 'Shift', 'W'],
      keyLabel: 'Alt + Shift + W',
      description: 'Close All Browser Tabs & Open Windows',
      action: () => {
        (window as any).MashBrowserCtrl?.closeAllTabs?.();
        const wm = (window as any).MashCore?.wm;
        if (wm && Array.isArray(wm.windows)) {
          wm.windows.slice().forEach((w: any) => wm.close(w.id));
        }
      },
      matches: (e) => e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key.toLowerCase() === 'w' || e.code === 'KeyW')
    });

    // 3. System & Native Navigation Gestures
    this.register({
      id: 'sys-ws-prev',
      category: 'system',
      keys: ['Ctrl', 'Alt', 'Left'],
      keyLabel: 'Ctrl + Alt + ←',
      description: 'Switch to Previous Virtual Desktop',
      action: () => (window as any).MashGestureMgr?.stepWorkspace(-1),
      matches: (e) => e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey && e.key === 'ArrowLeft'
    });

    this.register({
      id: 'sys-ws-next',
      category: 'system',
      keys: ['Ctrl', 'Alt', 'Right'],
      keyLabel: 'Ctrl + Alt + →',
      description: 'Switch to Next Virtual Desktop',
      action: () => (window as any).MashGestureMgr?.stepWorkspace(1),
      matches: (e) => e.ctrlKey && e.altKey && !e.metaKey && !e.shiftKey && e.key === 'ArrowRight'
    });

    this.register({
      id: 'sys-overview',
      category: 'system',
      keys: ['Ctrl', 'Alt', 'Up'],
      keyLabel: 'Ctrl + Alt + ↑ / F3',
      description: 'Toggle Task View / Mission Control',
      action: () => (window as any).MashCore?.wm?.toggleOverview(),
      matches: (e) => (e.ctrlKey && e.altKey && !e.metaKey && e.key === 'ArrowUp') || (!e.ctrlKey && !e.altKey && !e.metaKey && e.key === 'F3')
    });

    this.register({
      id: 'sys-show-desktop',
      category: 'system',
      keys: ['Ctrl', 'Alt', 'Down'],
      keyLabel: 'Ctrl + Alt + ↓',
      description: 'Show Desktop / Restore Windows',
      action: () => (window as any).MashCore?.wm?.toggleShowDesktop(),
      matches: (e) => e.ctrlKey && e.altKey && !e.metaKey && e.key === 'ArrowDown'
    });

    this.register({
      id: 'sys-spotlight',
      category: 'system',
      keys: [mod, 'Space'],
      keyLabel: `${mod} + Space`,
      description: 'Open Spotlight Universal Search',
      action: () => (window as any).MashUI?.openCommandPalette(),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.altKey && (e.code === 'Space' || e.key === ' ')
    });

    this.register({
      id: 'sys-sleep',
      category: 'system',
      keys: ['Alt', 'Shift', 'S'],
      keyLabel: 'Alt + Shift + S',
      description: 'Sleep Mode (Turn Screen Black)',
      action: () => (window as any).MashLauncherTheme?.sleepScreen(),
      matches: (e) => e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key.toLowerCase() === 's' || e.code === 'KeyS')
    });

    this.register({
      id: 'sys-lock',
      category: 'system',
      keys: [mod, 'L'],
      keyLabel: `${mod} + L`,
      description: 'Lock Session & Show Lock Screen',
      action: () => (window as any).LockScreenMgr?.lock(true),
      matches: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key.toLowerCase() === 'l' || e.code === 'KeyL')
    });

    this.register({
      id: 'sys-shortcuts-modal',
      category: 'system',
      keys: [mod, '/'],
      keyLabel: `${mod} + /`,
      description: 'Show Keyboard Shortcuts Helper Guide',
      action: () => this.toggleModal(),
      matches: (e) => ((e.ctrlKey || e.metaKey) && e.key === '/') || e.key === 'F1'
    });
  }

  public register(def: ShortcutDefinition) {
    this.shortcuts = this.shortcuts.filter(s => s.id !== def.id);
    this.shortcuts.push(def);
  }

  public getShortcuts(): ShortcutDefinition[] {
    return this.shortcuts;
  }

  private bindGlobalListener() {
    // 1. Right-click interceptor: completely block right-clicks on lock screen or login screen
    const blockContextMenu = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (isScreenLockedOrLogin() || target?.closest('#lock-screen, #auth-screen, #startup-screen, #shutdown-screen')) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return false;
      }
    };
    window.addEventListener('contextmenu', blockContextMenu, true);
    document.addEventListener('contextmenu', blockContextMenu, true);

    // 2. Keyboard shortcuts interceptor with CAPTURE phase to preempt all shortcuts
    window.addEventListener('keydown', (e: KeyboardEvent) => {
      // The right click and shortcuts shouldn't work on the lock screen or login page
      if (isScreenLockedOrLogin()) {
        const target = e.target as HTMLElement | null;
        const isInput = target && (
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable
        );

        if (isInput) {
          // In login/signup inputs: strictly block all shortcuts (Ctrl, Alt, Meta, F-keys)
          if (e.ctrlKey || e.metaKey || e.altKey || e.key.startsWith('F')) {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            return;
          }
          // Allow normal typing, backspace, delete, tab, enter
          return;
        }

        // Outside inputs on lock screen or login page:
        // Check if on lock screen: allow Space, Enter, or ArrowUp for unlocking
        const lock = document.getElementById('lock-screen');
        const isLockScreenVisible = lock && !lock.classList.contains('hidden') && lock.style.display !== 'none';
        if (isLockScreenVisible && (e.code === 'Space' || e.key === ' ' || e.key === 'ArrowUp' || e.key === 'Enter')) {
          return;
        }

        // All other shortcuts, modifier keys, hotkeys, function keys are blocked
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isInput = target && (
        target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.isContentEditable
      );

      // Never block basic copy/paste/select/undo/save inside text fields
      if (isInput && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey) {
        if (['c', 'v', 'x', 'a', 'z', 'y', 's'].includes(e.key.toLowerCase())) {
          return;
        }
      }

      // Check shortcuts
      for (const s of this.shortcuts) {
        if (s.matches(e)) {
          e.preventDefault();
          e.stopPropagation();
          s.action();
          return;
        }
      }
    }, true);
  }

  // --- Shortcuts Helper Modal ---
  public toggleModal() {
    if (this.isModalOpen) {
      this.closeModal();
    } else {
      this.openModal();
    }
  }

  public openModal() {
    let modal = document.getElementById('mash-shortcuts-helper-modal');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'mash-shortcuts-helper-modal';
      modal.className = 'fixed inset-0 z-[4500] bg-black/60 backdrop-blur-md flex items-center justify-center p-4 select-none animate-pop';
      document.body.appendChild(modal);
    }

    modal.innerHTML = `
      <div class="w-full max-w-2xl glass-dark text-white rounded-3xl p-6 shadow-2xl border border-white/20 flex flex-col max-h-[85vh] space-y-4">
        <!-- Header -->
        <div class="flex items-center justify-between pb-3 border-b border-white/10 shrink-0">
          <div class="flex items-center space-x-3">
            <div class="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-500 to-indigo-600 flex items-center justify-center text-white shadow-md">
              <i data-lucide="keyboard" class="w-5 h-5"></i>
            </div>
            <div>
              <h3 class="font-extrabold text-base text-white tracking-tight">MashOS Keyboard Shortcuts</h3>
              <p class="text-xs text-gray-400">Quick productivity keys for app launching and window quadrant management</p>
            </div>
          </div>
          <button onclick="window.ShortcutMgr.closeModal()"
            class="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 text-gray-400 hover:text-white flex items-center justify-center transition cursor-pointer text-sm font-bold">
            &times;
          </button>
        </div>

        <!-- Search / Filter -->
        <div class="relative shrink-0">
          <i data-lucide="search" class="w-4 h-4 text-gray-400 absolute left-3.5 top-3 pointer-events-none"></i>
          <input type="text" id="shortcuts-modal-search"
            oninput="window.ShortcutMgr.filterModal(this.value)"
            placeholder="Search shortcuts by key or app name (e.g. Notes, Terminal, Quadrant, Alt)..."
            class="w-full pl-10 pr-4 py-2 bg-white/10 hover:bg-white/15 focus:bg-white/20 border border-white/15 focus:border-blue-400 rounded-2xl text-xs text-white outline-none transition" />
        </div>

        <!-- Content Categories -->
        <div class="flex-1 overflow-y-auto pr-1 space-y-5" id="shortcuts-modal-list">
          ${this.renderShortcutsHtml()}
        </div>

        <!-- Footer / Interactive Tester -->
        <div class="pt-3 border-t border-white/10 flex items-center justify-between text-xs text-gray-400 shrink-0">
          <div class="flex items-center space-x-2">
            <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            <span>Press <kbd class="px-1.5 py-0.5 rounded bg-white/20 text-white font-mono text-[10px]">Ctrl</kbd> + <kbd class="px-1.5 py-0.5 rounded bg-white/20 text-white font-mono text-[10px]">/</kbd> anywhere to reopen</span>
          </div>
          <button onclick="window.ShortcutMgr.closeModal()"
            class="px-4 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer">
            Done
          </button>
        </div>
      </div>
    `;

    modal.classList.remove('hidden');
    this.isModalOpen = true;

    const input = document.getElementById('shortcuts-modal-search') as HTMLInputElement | null;
    input?.focus();

    refreshIcons(modal);
  }

  public closeModal() {
    const modal = document.getElementById('mash-shortcuts-helper-modal');
    if (modal) modal.classList.add('hidden');
    this.isModalOpen = false;
  }

  public filterModal(query: string) {
    const list = document.getElementById('shortcuts-modal-list');
    if (!list) return;
    list.innerHTML = this.renderShortcutsHtml(query);
    refreshIcons(list);
  }

  public renderShortcutsHtml(query: string = ''): string {
    const q = query.toLowerCase().trim();
    const categories: Array<{ id: 'apps' | 'window' | 'system'; title: string; icon: string }> = [
      { id: 'apps', title: 'Application Launchers', icon: 'rocket' },
      { id: 'window', title: 'Window Snapping & Quadrants', icon: 'layout' },
      { id: 'system', title: 'System & Navigation', icon: 'command' }
    ];

    let html = '';

    for (const cat of categories) {
      const items = this.shortcuts.filter(s => {
        if (s.category !== cat.id) return false;
        if (!q) return true;
        return (
          s.description.toLowerCase().includes(q) ||
          s.keyLabel.toLowerCase().includes(q) ||
          s.keys.some(k => k.toLowerCase().includes(q))
        );
      });

      if (items.length > 0) {
        html += `
          <div>
            <div class="flex items-center space-x-2 text-xs font-bold text-blue-400 uppercase tracking-wider mb-2">
              <i data-lucide="${cat.icon}" class="w-3.5 h-3.5"></i>
              <span>${cat.title}</span>
            </div>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
              ${items.map(s => `
                <div class="flex items-center justify-between p-2.5 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 transition">
                  <span class="text-xs text-gray-200">${escapeHTML(s.description)}</span>
                  <div class="flex items-center space-x-1 shrink-0 ml-2">
                    ${s.keys.map(k => `
                      <kbd class="px-2 py-1 bg-white/15 border border-white/20 rounded-lg text-[11px] font-mono font-bold text-white shadow-xs">
                        ${escapeHTML(k)}
                      </kbd>
                    `).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          </div>
        `;
      }
    }

    if (!html) {
      return `
        <div class="p-8 text-center text-gray-400">
          <p class="text-xs">No shortcuts match your search: "<strong>${escapeHTML(query)}</strong>"</p>
        </div>
      `;
    }

    return html;
  }
}

export const shortcutManager = new ShortcutManager();
(window as any).ShortcutMgr = shortcutManager;
