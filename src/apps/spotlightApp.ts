// MashOS Universal Spotlight Search & Command Center
import { filesystem } from '../core/filesystem.ts';
import { openFileInApp } from '../core/fileAssociations.ts';
import { settings } from '../core/settings.ts';
import { desktopManager } from '../core/desktopManager.ts';
import { escapeHTML, evaluateMathExpression, refreshIcons } from '../core/utils.ts';

export interface SpotlightItem {
  id: string;
  appId?: string;
  bgClass?: string;
  bgStyle?: string;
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
            <span>Right-Click App: Desktop / Icon</span>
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

  public open(initialQuery = '') {
    const modal = document.getElementById('spotlight-modal');
    const input = document.getElementById('spotlight-input') as HTMLInputElement | null;
    if (!modal || !input) return;

    modal.classList.remove('hidden');
    input.value = initialQuery;
    input.focus();
    try {
      input.setSelectionRange(initialQuery.length, initialQuery.length);
    } catch { /* ignore */ }
    this.query(initialQuery);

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
      const customLabels = desktopManager.getCustomLabels();
      const apps = Object.values(core.apps.registry) as any[];
      apps.forEach(app => {
        const displayName = customLabels[app.id] || app.name;
        const isMatch = !q ||
          displayName.toLowerCase().includes(q) ||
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
          const appearance = desktopManager.getAppAppearance(app.id, app.icon || 'app-window');
          items.push({
            id: `app-${app.id}`,
            appId: app.id,
            bgClass: appearance.bgClass,
            bgStyle: appearance.bgStyle,
            title: displayName,
            subtitle: app.id === 'about' ? 'By Darsh Mulgaonkar (13 yo, 2026)' : `Application (${app.id})`,
            icon: appearance.icon,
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
      { id: 'act-market', keyword: 'market store play download install apps games', title: 'Open Market App Store', subtitle: 'Install & Manage MashOS Apps and Games', icon: 'shopping-bag', act: () => core?.apps?.open('market') },
      { id: 'act-code', keyword: 'code', appId: 'codeeditor', title: 'Open Code Studio', subtitle: 'Multi-Tab Editor with Markdown', icon: 'code', act: () => core?.apps?.open('codeeditor') },
      { id: 'act-imageeditor', keyword: 'image photo crop filter editor', appId: 'imageeditor', title: 'Open Editor', subtitle: 'Professional Image Editing Studio', icon: 'image-plus', act: () => core?.apps?.open('imageeditor') },
      { id: 'act-converter', keyword: 'convert format png webp json csv', appId: 'converter', title: 'Open Converter', subtitle: 'Universal File Format Converter', icon: 'repeat', act: () => core?.apps?.open('converter') },
      { id: 'act-board', keyword: 'board whiteboard diagram flowchart sticky', appId: 'board', title: 'Open Board', subtitle: 'Infinite Whiteboard & Diagramming Canvas', icon: 'pen-tool', act: () => core?.apps?.open('board') },
      { id: 'act-lock', keyword: 'lock', title: 'Lock Session', subtitle: 'User Security', icon: 'lock', act: () => core?.auth?.logout() },
      { id: 'act-mine', keyword: 'mine', appId: 'minesweeper', title: 'Play Minesweeper', subtitle: 'Classic Bomb Puzzle Game', icon: 'bomb', act: () => core?.apps?.open('minesweeper') },
      { id: 'act-sol', keyword: 'solitaire', appId: 'solitaire', title: 'Play Solitaire', subtitle: 'Klondike Card Game', icon: 'layout-grid', act: () => core?.apps?.open('solitaire') },
      { id: 'act-snk', keyword: 'snake', appId: 'snake', title: 'Play Snake', subtitle: 'Neon Retro Game', icon: 'gamepad-2', act: () => core?.apps?.open('snake') },
      { id: 'act-racer', keyword: 'racer', appId: 'racer', title: 'Speed Racer', subtitle: 'High Speed Racing Game', icon: 'gauge', act: () => core?.apps?.open('racer') },
      { id: 'act-pp', keyword: 'pingpong', appId: 'pingpong', title: 'Ping Pong', subtitle: 'Olympic Table Tennis', icon: 'activity', act: () => core?.apps?.open('pingpong') },
      { id: 'act-bloxbuild', keyword: 'blox build block voxel game', appId: 'bloxbuild', title: 'Blox Build', subtitle: 'Voxel Building Game', icon: 'blocks', act: () => core?.apps?.open('bloxbuild') },
      { id: 'act-chess', keyword: 'chess', appId: 'chess', title: 'Chess Master', subtitle: 'FIDE Tournament AI Chess', icon: 'crown', act: () => core?.apps?.open('chess') },
      { id: 'act-chat', keyword: 'chat', appId: 'chat', title: 'Open Chat', subtitle: 'Real-Time Messaging & Cloud Sync', icon: 'message-square', act: () => core?.apps?.open('chat') },
      { id: 'act-mail', keyword: 'mail email gmail inbox compose send', appId: 'mail', title: 'Open Mail', subtitle: 'Gmail Inbox, Composer & Sync', icon: 'mail', act: () => core?.apps?.open('mail') },
      { id: 'act-maps', keyword: 'maps', title: 'Explore Maps', subtitle: 'MapTiler Navigation, Places & Directions', icon: 'map', act: () => core?.apps?.open('maps') },
      { id: 'act-about', keyword: 'about', title: 'About System', subtitle: 'System Info & Creator Darsh Mulgaonkar', icon: 'info', act: () => core?.apps?.open('about') },
      { id: 'act-widgets', keyword: 'widget', title: 'Desktop Widgets Gallery', subtitle: 'Add Clocks, Weather, Notes to Desktop', icon: 'layout-grid', act: () => (window as any).DesktopWidgetMgr?.openWidgetGallery() },
      { id: 'act-lockscreen', keyword: 'lock', title: 'Lock Screen', subtitle: 'Time, Weather & Session Security', icon: 'lock', act: () => (window as any).LockScreenMgr?.lock(true) },
      { id: 'act-automate', keyword: 'automate routine mode if then', title: 'Open Automate', subtitle: 'Modes & Routines Builder', icon: 'workflow', act: () => core?.apps?.open('automate') },
      { id: 'act-wireless', keyword: 'wireless bluetooth share peer', title: 'Open Wireless', subtitle: 'Nearby Peers, File Sharing & Bluetooth', icon: 'wifi', act: () => core?.apps?.open('wireless') },
      { id: 'act-develop', keyword: 'develop idea suggest contributor', title: 'Open Develop', subtitle: 'Private App Suggestions & Admin Review', icon: 'lightbulb', act: () => core?.apps?.open('develop') },
      { id: 'act-dnd', keyword: 'dnd do not disturb mute notifications', title: 'Toggle Do Not Disturb', subtitle: 'Mute or Unmute Desktop Alerts', icon: 'bell-off', act: () => core?.notifications?.toggleDnd?.() },
      { id: 'act-clipboard', keyword: 'clipboard history paste copy', title: 'Open Clipboard History', subtitle: 'Shortcut: Ctrl+Shift+V', icon: 'clipboard-list', act: () => (window as any).ClipboardMgr?.open() },
      { id: 'act-macros', keyword: 'macro record shortcut automate command', title: 'Open Command Macros', subtitle: 'Record & replay multi-step OS workflows', icon: 'zap', act: () => (window as any).MacroMgr?.openModal() },
      { id: 'act-voicememos', keyword: 'voice memo record mic audio', title: 'Open Voice Memos', subtitle: 'Record & manage audio memos', icon: 'mic', act: () => core?.apps?.open('voicememos') },
      { id: 'act-camera', keyword: 'camera selfie photo video record rear filter snap', title: 'Open Camera', subtitle: 'Capture selfies, record videos & apply filters', icon: 'camera', act: () => core?.apps?.open('camera') },
      { id: 'act-vault', keyword: 'vault password secret encrypt key', title: 'Open Encrypted Vault', subtitle: 'AES-256-GCM password & secrets manager', icon: 'shield-check', act: () => core?.apps?.open('vault') },
      { id: 'act-tile-code-term', keyword: 'tile split code terminal dev', title: 'Tile Code Editor & Terminal', subtitle: '50/50 split workspace', icon: 'columns-2', act: () => (window as any).WorkspaceLayouts?.applySnapPreset('split-50', ['codeeditor', 'terminal']) },
      { id: 'act-tile-docs-notes', keyword: 'tile split docs notes write', title: 'Tile Docs & Notes', subtitle: '50/50 split workspace', icon: 'columns-2', act: () => (window as any).WorkspaceLayouts?.applySnapPreset('split-50', ['docs', 'notes']) },
      { id: 'act-save-layout', keyword: 'save workspace layout desktop', title: 'Save Current Workspace Layout', subtitle: 'Sync open window arrangement to cloud', icon: 'layout-grid', act: () => (window as any).WorkspaceLayouts?.saveCurrentLayout() },
      { id: 'act-taskview', keyword: 'spaces overview task view desktops snap', title: 'Open Workspaces & Snap Layouts', subtitle: 'Task View & named virtual desktops', icon: 'layout-grid', act: () => core?.wm?.toggleOverview() },
      { id: 'act-focus-25', keyword: 'focus timer 25m pomodoro', title: 'Start 25-Min Focus Timer', subtitle: 'Enable DND & open Focus Timer', icon: 'timer', act: () => { core?.notifications?.setDnd(true); core?.apps?.open('focustimer'); } },
      { id: 'act-ws-1', keyword: 'workspace desktop 1 main', title: 'Switch to Desktop 1 (Main)', subtitle: 'Virtual Workspace', icon: 'monitor', act: () => core?.wm?.switchWorkspace(1) },
      { id: 'act-ws-2', keyword: 'workspace desktop 2 work', title: 'Switch to Desktop 2 (Work)', subtitle: 'Virtual Workspace', icon: 'monitor', act: () => core?.wm?.switchWorkspace(2) },
      { id: 'act-ws-3', keyword: 'workspace desktop 3 creative', title: 'Switch to Desktop 3 (Creative)', subtitle: 'Virtual Workspace', icon: 'monitor', act: () => core?.wm?.switchWorkspace(3) },
      { id: 'act-ws-4', keyword: 'workspace desktop 4 focus', title: 'Switch to Desktop 4 (Focus)', subtitle: 'Virtual Workspace', icon: 'monitor', act: () => core?.wm?.switchWorkspace(4) }
    ];

    // Dynamic saved macros in Spotlight
    const macros = (window as any).MacroMgr?.getMacros?.() || [];
    macros.forEach((m: any) => {
      if (!q || m.name.toLowerCase().includes(q) || 'macro'.includes(q)) {
        items.push({
          id: `macro-${m.id}`,
          title: `Run Macro: ${m.name}`,
          subtitle: m.shortcut ? `Shortcut ${m.shortcut} • ${m.steps?.length || 0} steps` : `${m.steps?.length || 0} recorded steps`,
          icon: 'zap',
          type: 'action',
          badge: 'Macro',
          action: () => {
            (window as any).MacroMgr?.runMacro(m.id);
            this.close();
          }
        });
      }
    });

    actions.forEach((a: any) => {
      if (a.appId && !core?.apps?.registry?.[a.appId]) return;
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
      const isApp = item.type === 'app' && Boolean(item.appId);
      const safeAppId = item.appId ? escapeHTML(item.appId) : '';
      const iconBgClass = isApp && !isSelected
        ? `${escapeHTML(item.bgClass || 'bg-white/10')} text-white`
        : (isSelected ? 'bg-white/20 text-white' : 'bg-white/10 text-sky-400');
      const iconBgStyle = isApp && !isSelected && item.bgStyle ? `style="${escapeHTML(item.bgStyle)}"` : '';

      return `
        <div onclick="if(window.DesktopMgr?.wasJustLongPressed()) return; window.Spotlight.executeItem(${idx})"
          ${isApp ? `
            data-spotlight-app-id="${safeAppId}"
            oncontextmenu="event.preventDefault(); event.stopPropagation(); window.DesktopMgr?.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.spotlightAppId, 'spotlight');"
            ontouchstart="window.DesktopMgr?.handleTouchStart(event, 'app', this.dataset.spotlightAppId, 'spotlight')"
            ontouchmove="window.DesktopMgr?.handleTouchMove(event)"
            ontouchend="window.DesktopMgr?.handleTouchEnd()"
            title="Click to open · Right-click for Add to Desktop or Icon options"
          ` : ''}
          ${isSelected ? 'data-spotlight-active="true"' : ''}
          class="p-2.5 rounded-2xl flex items-center justify-between cursor-pointer transition ${
            isSelected ? 'bg-sky-600 text-white shadow-md' : 'hover:bg-white/10 text-gray-200'
          }">
          <div class="flex items-center space-x-3 truncate">
            <div class="w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${iconBgClass}" ${iconBgStyle}>
              <i data-lucide="${escapeHTML(item.icon)}" class="w-4 h-4"></i>
            </div>
            <div class="truncate">
              <div class="text-xs font-semibold truncate">${escapeHTML(item.title)}</div>
              <div class="text-[10px] ${isSelected ? 'text-white/80' : 'text-gray-400'} truncate">${escapeHTML(item.subtitle)}</div>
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
