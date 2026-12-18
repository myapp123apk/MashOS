// MashOS Universal Spotlight Search & Command Center
import { filesystem } from '../core/filesystem.ts';
import { openFileInApp } from '../core/fileAssociations.ts';
import { settings } from '../core/settings.ts';
import { escapeHTML, evaluateMathExpression, refreshIcons } from '../core/utils.ts';

export interface SpotlightItem {
  id: string;
  title: string;
  subtitle: string;
  icon: string;
  type: 'app' | 'file' | 'calc' | 'action' | 'process';
  action: () => void;
  badge?: string;
}

export class SpotlightSearch {
  private activeIndex: number = 0;
  private currentItems: SpotlightItem[] = [];

  public init() {
    this.ensureModal();
    this.bindShortcuts();
  }

  private ensureModal() {
    if (document.getElementById('spotlight-modal')) return;

    const modal = document.createElement('div');
    modal.id = 'spotlight-modal';
    modal.className = 'hidden fixed inset-0 z-[5000] bg-black/60 backdrop-blur-md flex items-start justify-center pt-24 p-4 select-none';
    modal.innerHTML = `
      <div class="w-full max-w-xl glass-dark text-white rounded-3xl shadow-2xl border border-white/20 overflow-hidden animate-pop flex flex-col">
        <!-- Input Row -->
        <div class="p-3.5 border-b border-white/10 flex items-center space-x-3 bg-white/5">
          <i data-lucide="search" class="w-5 h-5 text-sky-400 shrink-0"></i>
          <input type="text" id="spotlight-input" placeholder="Search apps, files, calculate (e.g. 24*60), or type 'dark'..."
            class="bg-transparent flex-1 text-sm text-white placeholder-gray-400 outline-none"
            autocomplete="off" spellcheck="false" />
          <button onclick="window.Spotlight.close()" class="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] text-gray-300 transition cursor-pointer">
            ESC
          </button>
        </div>

        <!-- Results List -->
        <div id="spotlight-results" class="max-h-96 overflow-y-auto p-2 space-y-1"></div>

        <!-- Footer Help -->
        <div class="h-8 bg-black/40 border-t border-white/10 px-4 flex items-center justify-between text-[10px] text-gray-400 font-mono">
          <div class="flex items-center space-x-3">
            <span>↑↓ Navigate</span>
            <span>↵ Open</span>
            <span>ESC Close</span>
          </div>
          <span class="text-sky-400">Universal Spotlight</span>
        </div>
      </div>
    `;
    document.body.appendChild(modal);

    const input = document.getElementById('spotlight-input') as HTMLInputElement | null;
    if (input) {
      input.addEventListener('input', () => this.query(input.value));
      input.addEventListener('keydown', (e) => this.handleKeyDown(e));
    }

    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.close();
    });
  }

  private bindShortcuts() {
    window.addEventListener('keydown', (e) => {
      if (typeof (window as any).isScreenLockedOrLogin === 'function' && (window as any).isScreenLockedOrLogin()) {
        return;
      }
      // Ctrl+K or Cmd+K or Ctrl+Space
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.code === 'Space')) {
        e.preventDefault();
        this.open();
      }
    });
  }

  public open() {
    const modal = document.getElementById('spotlight-modal');
    const input = document.getElementById('spotlight-input') as HTMLInputElement | null;
    if (!modal || !input) return;

    modal.classList.remove('hidden');
    input.value = '';
    input.focus();
    this.query('');

    refreshIcons(modal);
  }

  public close() {
    document.getElementById('spotlight-modal')?.classList.add('hidden');
  }

  public query(raw: string) {
    const q = raw.trim().toLowerCase();
    const items: SpotlightItem[] = [];

    // 1. Math calculation detection
    if (/^[0-9+\-*/().\s^%]+$/.test(q) && /[+\-*/^%]/.test(q)) {
      try {
        const res = evaluateMathExpression(q);
        if (typeof res === 'number' && Number.isFinite(res)) {
          items.push({
            id: 'calc-result',
            title: `= ${res.toLocaleString()}`,
            subtitle: `Math Calculation Result for "${raw}"`,
            icon: 'calculator',
            type: 'calc',
            badge: 'Calculate',
            action: () => {
              navigator.clipboard?.writeText(res.toString());
              this.close();
            }
          });
        }
      } catch { /* ignore math parsing error */ }
    }

    // 2. Apps Search
    const core = (window as any).MashCore;
    if (core && core.apps && core.apps.registry) {
      const apps = Object.values(core.apps.registry) as any[];
      apps.forEach(app => {
        const isMatch = !q ||
          app.name.toLowerCase().includes(q) ||
          app.id.toLowerCase().includes(q) ||
          (app.id === 'about' && (
            'darsh mulgaonkar'.includes(q) ||
            'darsh'.includes(q) ||
            'creator'.includes(q) ||
            'developer'.includes(q) ||
            'author'.includes(q)
          ));

        if (isMatch) {
          items.push({
            id: `app-${app.id}`,
            title: app.name,
            subtitle: app.id === 'about' ? 'By Darsh Mulgaonkar (13 yo, 2026)' : `Application (${app.id})`,
            icon: app.icon || 'app-window',
            type: 'app',
            badge: 'App',
            action: () => {
              core.apps.open(app.id);
              this.close();
            }
          });
        }
      });
    }

    // 3. System Actions
    const actions = [
      { id: 'act-dark', keyword: 'dark', title: 'Switch to Dark Theme', subtitle: 'System Appearance', icon: 'moon', act: () => settings.applyTheme('dark') },
      { id: 'act-light', keyword: 'light', title: 'Switch to Light Theme', subtitle: 'System Appearance', icon: 'sun', act: () => settings.applyTheme('light') },
      { id: 'act-matrix', keyword: 'matrix', title: 'Switch to Matrix Theme', subtitle: 'System Appearance', icon: 'terminal', act: () => settings.applyTheme('matrix') },
      { id: 'act-cyber', keyword: 'cyber', title: 'Switch to Cyberpunk Theme', subtitle: 'System Appearance', icon: 'sparkles', act: () => settings.applyTheme('cyber') },
      { id: 'act-wall', keyword: 'wallpaper', title: 'Personalize Wallpaper Gallery', subtitle: 'Desktop Appearance', icon: 'image', act: () => (window as any).DesktopMgr?.openWallpaperModal() },
      { id: 'act-task', keyword: 'task', title: 'Open Task Manager', subtitle: 'System Resource Monitor', icon: 'activity', act: () => core?.apps?.open('taskmanager') },
      { id: 'act-term', keyword: 'terminal', title: 'Launch Bash Terminal', subtitle: 'Unix Shell Environment', icon: 'terminal', act: () => core?.apps?.open('terminal') },
      { id: 'act-code', keyword: 'code', title: 'Open Code Studio', subtitle: 'Multi-Tab Editor with Markdown', icon: 'code', act: () => core?.apps?.open('codeeditor') },
      { id: 'act-imageeditor', keyword: 'image photo crop filter editor', title: 'Open Editor', subtitle: 'Professional Image Editing Studio', icon: 'image-plus', act: () => core?.apps?.open('imageeditor') },
      { id: 'act-converter', keyword: 'convert format png webp json csv', title: 'Open Converter', subtitle: 'Universal File Format Converter', icon: 'repeat', act: () => core?.apps?.open('converter') },
      { id: 'act-board', keyword: 'board whiteboard diagram flowchart sticky', title: 'Open Board', subtitle: 'Infinite Whiteboard & Diagramming Canvas', icon: 'pen-tool', act: () => core?.apps?.open('board') },
      { id: 'act-lock', keyword: 'lock', title: 'Lock Session', subtitle: 'User Security', icon: 'lock', act: () => core?.auth?.logout() },
      { id: 'act-shot', keyword: 'screenshot', title: 'Capture Screen / Area', subtitle: 'Screenshot Studio', icon: 'camera', act: () => core?.apps?.open('screenshot') },
      { id: 'act-mine', keyword: 'mine', title: 'Play Minesweeper', subtitle: 'Classic Bomb Puzzle Game', icon: 'bomb', act: () => core?.apps?.open('minesweeper') },
      { id: 'act-sol', keyword: 'solitaire', title: 'Play Solitaire', subtitle: 'Klondike Card Game', icon: 'layout-grid', act: () => core?.apps?.open('solitaire') },
      { id: 'act-snk', keyword: 'snake', title: 'Play Snake', subtitle: 'Neon Retro Game', icon: 'gamepad-2', act: () => core?.apps?.open('snake') },
      { id: 'act-racer', keyword: 'racer', title: '3D Speed Racer', subtitle: '3D High Speed Racing Game', icon: 'gauge', act: () => core?.apps?.open('racer') },
      { id: 'act-pp', keyword: 'pingpong', title: '3D Ping Pong', subtitle: 'Olympic 3D Table Tennis', icon: 'activity', act: () => core?.apps?.open('pingpong') },
      { id: 'act-chess', keyword: 'chess', title: 'Chess Master', subtitle: 'FIDE Tournament AI Chess', icon: 'crown', act: () => core?.apps?.open('chess') },
      { id: 'act-chat', keyword: 'chat', title: 'Open Chat', subtitle: 'Real-Time Messaging & Cloud Sync', icon: 'message-square', act: () => core?.apps?.open('chat') },
      { id: 'act-maps', keyword: 'maps', title: 'Explore Maps', subtitle: 'MapTiler Navigation, Places & Directions', icon: 'map', act: () => core?.apps?.open('maps') },
      { id: 'act-about', keyword: 'about', title: 'About System', subtitle: 'System Info & Creator Darsh Mulgaonkar', icon: 'info', act: () => core?.apps?.open('about') },
      { id: 'act-widgets', keyword: 'widget', title: 'Desktop Widgets Gallery', subtitle: 'Add Clocks, Weather, Notes to Desktop', icon: 'layout-grid', act: () => (window as any).DesktopWidgetMgr?.openWidgetGallery() },
      { id: 'act-lockscreen', keyword: 'lock', title: 'Lock Screen', subtitle: 'Time, Weather & Session Security', icon: 'lock', act: () => (window as any).LockScreenMgr?.lock(true) },
      { id: 'act-automate', keyword: 'automate routine mode if then', title: 'Open Automate', subtitle: 'Modes & Routines Builder', icon: 'workflow', act: () => core?.apps?.open('automate') },
      { id: 'act-wireless', keyword: 'wireless bluetooth share peer', title: 'Open Wireless', subtitle: 'Nearby Peers, File Sharing & Bluetooth', icon: 'wifi', act: () => core?.apps?.open('wireless') },
      { id: 'act-develop', keyword: 'develop idea suggest contributor', title: 'Open Develop', subtitle: 'Private App Suggestions & Admin Review', icon: 'lightbulb', act: () => core?.apps?.open('develop') },
      { id: 'act-dnd', keyword: 'dnd do not disturb mute notifications', title: 'Toggle Do Not Disturb', subtitle: 'Mute or Unmute Desktop Alerts', icon: 'bell-off', act: () => core?.notifications?.toggleDnd?.() }
    ];

    actions.forEach(a => {
      if (q && (a.title.toLowerCase().includes(q) || a.keyword.includes(q))) {
        items.push({
          id: a.id,
          title: a.title,
          subtitle: a.subtitle,
          icon: a.icon,
          type: 'action',
          badge: 'Action',
          action: () => {
            a.act();
            this.close();
          }
        });
      }
    });

    // 4. Files Search
    if (q) {
      const foundFiles = filesystem.searchRecursive(q, 'Home');
      foundFiles.slice(0, 6).forEach((f: any) => {
        items.push({
          id: `file-${f.path}`,
          title: f.node.name,
          subtitle: f.path,
          icon: f.node.type === 'dir' ? 'folder' : 'file-text',
          type: 'file',
          badge: f.node.type === 'dir' ? 'Folder' : 'File',
          action: () => {
            if (f.node.type === 'dir') {
              filesystem.currentPath = f.path;
              core.apps.open('files');
            } else {
              void openFileInApp(f.path, f.node.isOffloaded ? undefined : f.node.content);
            }
            this.close();
          }
        });
      });
    }

    this.currentItems = items;
    this.activeIndex = 0;
    this.renderResults();
  }

  private renderResults() {
    const container = document.getElementById('spotlight-results');
    if (!container) return;

    if (this.currentItems.length === 0) {
      container.innerHTML = `
        <div class="p-8 text-center text-xs text-gray-400">
          No apps, files, or actions matching your query.
        </div>
      `;
      return;
    }

    container.innerHTML = this.currentItems.map((item, idx) => {
      const isSelected = idx === this.activeIndex;
      return `
        <div onclick="window.Spotlight.executeItem(${idx})"
          class="p-2.5 rounded-2xl flex items-center justify-between cursor-pointer transition ${
            isSelected ? 'bg-sky-600 text-white shadow-md' : 'hover:bg-white/10 text-gray-200'
          }">
          <div class="flex items-center space-x-3 truncate">
            <div class="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              isSelected ? 'bg-white/20 text-white' : 'bg-white/10 text-sky-400'
            }">
              <i data-lucide="${escapeHTML(item.icon)}" class="w-4 h-4"></i>
            </div>
            <div class="truncate">
              <div class="text-xs font-semibold truncate">${escapeHTML(item.title)}</div>
              <div class="text-[10px] ${isSelected ? 'text-sky-100' : 'text-gray-400'} truncate">${escapeHTML(item.subtitle)}</div>
            </div>
          </div>
          ${item.badge ? `
            <span class="text-[10px] font-mono px-2 py-0.5 rounded-md shrink-0 ${
              isSelected ? 'bg-white/20 text-white' : 'bg-white/5 text-gray-400'
            }">
              ${escapeHTML(item.badge)}
            </span>
          ` : ''}
        </div>
      `;
    }).join('');

    refreshIcons(container);

    // Scroll active item into view
    const activeEl = container.children[this.activeIndex] as HTMLElement | undefined;
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }

  private handleKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (this.currentItems.length > 0) {
        this.activeIndex = (this.activeIndex + 1) % this.currentItems.length;
        this.renderResults();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (this.currentItems.length > 0) {
        this.activeIndex = (this.activeIndex - 1 + this.currentItems.length) % this.currentItems.length;
        this.renderResults();
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      this.executeItem(this.activeIndex);
    } else if (e.key === 'Escape') {
      this.close();
    }
  }

  public executeItem(idx: number) {
    const item = this.currentItems[idx];
    if (item && item.action) {
      item.action();
    }
  }
}

export const spotlightSearch = new SpotlightSearch();
(window as any).Spotlight = spotlightSearch;
