// MashOS Desktop Manager & Widget System
// Handles desktop icon positioning, drag-and-drop, desktop right-click menu, file creation, sorting, and dynamic wallpaper customization

import { filesystem } from './filesystem.ts';
import { notifications } from './notifications.ts';
import { settings } from './settings.ts';
import { escapeHTML, isSafeImageUrl, refreshIcons } from './utils.ts';
import { desktopWidgetManager } from './widgetManager.ts';
import { osConfirm, osPrompt } from './osDialog.ts';
import { CLOUD_DESKTOP_EVENT, userCloudSync } from './userCloudSync.ts';
import { DESKTOP_GRID } from './desktopGrid.ts';
import type { VNode } from './types.ts';

export interface WallpaperPreset {
  id: string;
  name: string;
  category: string;
  thumbUrl: string;
  fullUrl: string;
}

export const DEFAULT_SYSTEM_SHORTCUT_IDS = [
  'market',
  'files',
  'maps',
  'chat',
  'mail',
  'docs',
  'virtualos',
  'marvelcardforge',
  'chatgpt',
  'gemini',
  'claude',
  'grok',
  'deepseek',
  'metaai'
] as const;

export const DEFAULT_APP_BG_MAP: Record<string, string> = {
  market: 'bg-sky-600/90',
  files: 'bg-amber-600/85',
  maps: 'bg-emerald-600/85',
  chat: 'bg-amber-500/90',
  mail: 'bg-blue-600/90',
  docs: 'bg-sky-600/85',
  spreadsheets: 'bg-emerald-600/90',
  slides: 'bg-rose-600/90',
  notes: 'bg-amber-500/90',
  journal: 'bg-violet-600/90',
  codeeditor: 'bg-cyan-600/90',
  imageeditor: 'bg-pink-600/90',
  converter: 'bg-teal-600/90',
  board: 'bg-orange-600/90',
  terminal: 'bg-slate-800/95',
  taskmanager: 'bg-rose-600/90',
  calculator: 'bg-slate-700/90',
  clock: 'bg-blue-600/90',
  calendar: 'bg-indigo-600/90',
  focustimer: 'bg-red-600/90',
  paint: 'bg-fuchsia-600/90',
  stickynotes: 'bg-yellow-500/90',
  browser: 'bg-sky-500/90',
  atlas: 'bg-gradient-to-tr from-indigo-500 via-purple-500 to-pink-500',
  settings: 'bg-slate-600/90',
  virtualos: 'bg-indigo-600/90',
  marvelcardforge: 'bg-emerald-700/90',
  chess: 'bg-stone-700/90',
  racer: 'bg-red-600/90',
  pingpong: 'bg-teal-600/90',
  carrom: 'bg-amber-700/90',
  minesweeper: 'bg-slate-700/90',
  solitaire: 'bg-emerald-700/90',
  snake: 'bg-green-600/90',
  vault: 'bg-slate-800/95',
  voicememos: 'bg-rose-600/90',
  automate: 'bg-sky-600/90',
  wireless: 'bg-cyan-600/90',
  develop: 'bg-amber-600/90',
  contacts: 'bg-indigo-600/90',
  diagnostics: 'bg-cyan-700/90',
  archivemanager: 'bg-amber-700/90',
  about: 'bg-blue-600/90',
  widgets_store: 'bg-violet-600/90',
  camera: 'bg-emerald-600/90',
  mashscript: 'bg-teal-600/90',
  mashscriptlearn: 'bg-emerald-600/90',
  chatgpt: 'bg-emerald-700/95',
  gemini: 'bg-gradient-to-tr from-blue-600 via-indigo-500 to-purple-500',
  claude: 'bg-orange-700/95',
  grok: 'bg-neutral-900/95',
  deepseek: 'bg-blue-700/95',
  metaai: 'bg-gradient-to-tr from-blue-600 via-sky-500 to-purple-600'
};

const ICON_GALLERY_CHOICES = [
  // Core & OS
  'app-window', 'layout-grid', 'folder', 'folder-open', 'file-text', 'terminal', 'code', 'code-2',
  'globe', 'compass', 'shopping-bag', 'store', 'map', 'map-pin', 'navigation', 'crosshair',
  'settings', 'sliders-horizontal', 'wrench', 'hammer', 'power', 'refresh-cw', 'download', 'upload',
  // Communication & Social
  'message-square', 'message-circle', 'mail', 'send', 'at-sign', 'bell', 'megaphone', 'users',
  'user', 'user-plus', 'share-2', 'link', 'external-link', 'paperclip', 'bookmark', 'tag', 'flag',
  // Time & Productivity
  'calendar', 'calendar-days', 'clock', 'clock-3', 'timer', 'hourglass', 'list-todo', 'check-square',
  'clipboard-list', 'kanban', 'notebook-pen', 'book-open', 'library', 'graduation-cap', 'briefcase', 'building-2',
  // Math, Finance & Data
  'calculator', 'sigma', 'percent', 'scale', 'ruler', 'qr-code', 'scan-line', 'hash',
  'wallet', 'credit-card', 'banknote', 'coins', 'piggy-bank', 'trending-up', 'bar-chart-3', 'pie-chart', 'activity',
  // Creative & Media
  'palette', 'brush', 'pen-tool', 'pencil', 'eraser', 'image', 'camera', 'video', 'film',
  'music', 'music-2', 'disc', 'headphones', 'mic', 'volume-2', 'radio', 'tv', 'sparkles', 'wand-2',
  // Tech, Hardware & Cloud
  'cpu', 'hard-drive', 'memory-stick', 'database', 'server', 'cloud', 'wifi', 'bluetooth',
  'battery-charging', 'monitor', 'laptop', 'smartphone', 'tablet', 'watch', 'printer', 'keyboard', 'mouse', 'usb', 'plug',
  // Security & Science
  'shield', 'shield-check', 'lock', 'key', 'fingerprint', 'eye', 'bug', 'bot', 'brain', 'lightbulb',
  'orbit', 'atom', 'dna', 'flask-conical', 'microscope', 'telescope', 'stethoscope', 'pill',
  // Games, Rewards & Lifestyle
  'gamepad-2', 'dice-5', 'puzzle', 'crown', 'trophy', 'medal', 'award', 'target', 'rocket', 'zap',
  'star', 'heart', 'flame', 'smile', 'ghost', 'coffee', 'utensils', 'pizza', 'apple',
  // Nature, Weather & Travel
  'sun', 'moon', 'cloud-sun', 'snowflake', 'wind', 'umbrella', 'leaf', 'trees', 'flower-2', 'mountain',
  'waves', 'anchor', 'plane', 'car', 'bike', 'train', 'ship', 'truck', 'dumbbell', 'footprints', 'home', 'layers', 'box', 'package'
];

const BG_PRESET_CHOICES: Array<{ id: string; label: string; value: string; hexPreview: string }> = [
  { id: 'blue', label: 'Cobalt Blue', value: 'bg-blue-600/90', hexPreview: '#2563eb' },
  { id: 'sky', label: 'Sky Cyan', value: 'bg-sky-600/90', hexPreview: '#0284c7' },
  { id: 'indigo', label: 'Royal Indigo', value: 'bg-indigo-600/90', hexPreview: '#4f46e5' },
  { id: 'violet', label: 'Violet Dusk', value: 'bg-violet-600/90', hexPreview: '#7c3aed' },
  { id: 'pink', label: 'Rose Berry', value: 'bg-pink-600/90', hexPreview: '#db2777' },
  { id: 'crimson', label: 'Crimson', value: 'bg-rose-600/90', hexPreview: '#e11d48' },
  { id: 'orange', label: 'Sunset', value: 'bg-orange-600/90', hexPreview: '#ea580c' },
  { id: 'amber', label: 'Amber Gold', value: 'bg-amber-500/90', hexPreview: '#f59e0b' },
  { id: 'emerald', label: 'Emerald', value: 'bg-emerald-600/90', hexPreview: '#059669' },
  { id: 'teal', label: 'Jade Teal', value: 'bg-teal-600/90', hexPreview: '#0d9488' },
  { id: 'slate', label: 'Obsidian', value: 'bg-slate-800/95', hexPreview: '#1e293b' },
  { id: 'aurora', label: 'Aurora', value: 'bg-gradient-to-tr from-indigo-500 via-purple-500 to-pink-500', hexPreview: '#8b5cf6' }
];

export class DesktopManager {
  private iconPositions: Record<string, { x: number; y: number }> = {};
  private lastDragEndTime = 0;
  private layoutListenersBound = false;
  public sortMode: 'name' | 'date' | 'type' = 'name';
  public sortOrder: 'asc' | 'desc' = 'asc';

  public wallpaperCategory = 'all';

  public readonly wallpaperPresets: WallpaperPreset[] = [
    // --- Abstract & 3D ---
    {
      id: 'violet-abstract',
      name: 'Liquid Violet',
      category: 'Abstract & 3D',
      thumbUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'win11-bloom',
      name: 'Windows 11 Bloom',
      category: 'Abstract & 3D',
      thumbUrl: '/assets/aistudio/image_dc6b9faf.png',
      fullUrl: '/assets/aistudio/image_dc6b9faf.png'
    },
    {
      id: 'macos-sunburst',
      name: 'macOS Sonoma Waves',
      category: 'Abstract & 3D',
      thumbUrl: '/assets/aistudio/enhanced_b4934eff-8825-43a3-98f6-fbc0399a2f9e-image_2026-12-09_175508090_f4e13aec.png',
      fullUrl: '/assets/aistudio/enhanced_b4934eff-8825-43a3-98f6-fbc0399a2f9e-image_2026-12-09_175508090_f4e13aec.png'
    },
    {
      id: 'rainbow-silk',
      name: 'Gradient Silk',
      category: 'Abstract & 3D',
      thumbUrl: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1579546929518-9e396f3cc809?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'iridescent-shapes',
      name: 'Iridescent Chrome',
      category: 'Abstract & 3D',
      thumbUrl: 'https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1634017839464-5c339ebe3cb4?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'obsidian-flow',
      name: 'Dark Obsidian Waves',
      category: 'Abstract & 3D',
      thumbUrl: 'https://images.unsplash.com/photo-1550684848-fac1c5b4e853?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1550684848-fac1c5b4e853?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'fluid-acrylic',
      name: 'Fluid Holographic',
      category: 'Abstract & 3D',
      thumbUrl: 'https://images.unsplash.com/photo-1541701494587-cb58502866ab?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1541701494587-cb58502866ab?q=80&w=2560&auto=format&fit=crop'
    },

    // --- Nature & Landscapes ---
    {
      id: 'sunset-coast',
      name: 'Pacific Sunset',
      category: 'Nature & Landscapes',
      thumbUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1507525428034-b723cf961d3e?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'aurora-borealis',
      name: 'Aurora Borealis',
      category: 'Nature & Landscapes',
      thumbUrl: 'https://images.unsplash.com/photo-1531366936337-7c912a4589a7?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1531366936337-7c912a4589a7?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'alpine-lake',
      name: 'Alpine Lake Reflection',
      category: 'Nature & Landscapes',
      thumbUrl: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1506744038136-46273834b3fb?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'misty-forest',
      name: 'Nordic Pine Mist',
      category: 'Nature & Landscapes',
      thumbUrl: 'https://images.unsplash.com/photo-1448375240586-882707db888b?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1448375240586-882707db888b?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'golden-dunes',
      name: 'Sahara Golden Dunes',
      category: 'Nature & Landscapes',
      thumbUrl: 'https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1509316975850-ff9c5deb0cd9?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'yosemite-valley',
      name: 'Yosemite Valley Mist',
      category: 'Nature & Landscapes',
      thumbUrl: 'https://images.unsplash.com/photo-1426604966848-d7adac402bff?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1426604966848-d7adac402bff?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'kyoto-sakura',
      name: 'Kyoto Temple Sakura',
      category: 'Nature & Landscapes',
      thumbUrl: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1493976040374-85c8e12f0c0e?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'mount-fuji',
      name: 'Mount Fuji Sunrise',
      category: 'Nature & Landscapes',
      thumbUrl: 'https://images.unsplash.com/photo-1490806843957-31f4c9a91c65?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1490806843957-31f4c9a91c65?q=80&w=2560&auto=format&fit=crop'
    },

    // --- Space & Cosmos ---
    {
      id: 'cosmic-nebula',
      name: 'Deep Cosmic Nebula',
      category: 'Space & Cosmos',
      thumbUrl: 'https://images.unsplash.com/photo-1506703719100-a0f3a48c0f86?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1506703719100-a0f3a48c0f86?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'earth-orbit',
      name: 'Earth Night Lights',
      category: 'Space & Cosmos',
      thumbUrl: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1451187580459-43490279c0fa?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'milky-way',
      name: 'Milky Way Mountain Peak',
      category: 'Space & Cosmos',
      thumbUrl: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'solar-eclipse',
      name: 'Solar Eclipse Corona',
      category: 'Space & Cosmos',
      thumbUrl: 'https://images.unsplash.com/photo-1532693322450-2cb5c511067d?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1532693322450-2cb5c511067d?q=80&w=2560&auto=format&fit=crop'
    },

    // --- Cyberpunk & City ---
    {
      id: 'cyberpunk-city',
      name: 'Cyberpunk Skyline',
      category: 'Cyberpunk & City',
      thumbUrl: 'https://images.unsplash.com/photo-1519501025264-65ba15a82390?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1519501025264-65ba15a82390?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'tokyo-rain',
      name: 'Tokyo Neon Rain',
      category: 'Cyberpunk & City',
      thumbUrl: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'hongkong-neon',
      name: 'Metropolis Glow',
      category: 'Cyberpunk & City',
      thumbUrl: 'https://images.unsplash.com/photo-1514565131-fce0801e5785?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1514565131-fce0801e5785?q=80&w=2560&auto=format&fit=crop'
    },

    // --- Minimal & Clean ---
    {
      id: 'architectural-light',
      name: 'Architectural Shadows',
      category: 'Minimal & Clean',
      thumbUrl: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1513694203232-719a280e022f?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'minimal-geometry',
      name: 'Concrete Geometry',
      category: 'Minimal & Clean',
      thumbUrl: 'https://images.unsplash.com/photo-1508739773434-c26b3d09e071?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1508739773434-c26b3d09e071?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'clean-horizon',
      name: 'Minimalist Pastel Mist',
      category: 'Minimal & Clean',
      thumbUrl: 'https://images.unsplash.com/photo-1558591710-4b4a1ae0f04d?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1558591710-4b4a1ae0f04d?q=80&w=2560&auto=format&fit=crop'
    },
    {
      id: 'dark-circuits',
      name: 'Obsidian Tech Circuit',
      category: 'Minimal & Clean',
      thumbUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=400&auto=format&fit=crop',
      fullUrl: 'https://images.unsplash.com/photo-1518770660439-4636190af475?q=80&w=2560&auto=format&fit=crop'
    }
  ];

  constructor() {
    this.loadDesktopStateFromCloudCache();
  }

  private loadDesktopStateFromCloudCache() {
    const state = userCloudSync.getDesktopState();
    this.iconPositions = { ...(state.iconPositions || {}) };
    const savedSort = state.sortMode;
    if (savedSort === 'name' || savedSort === 'date' || savedSort === 'type') {
      this.sortMode = savedSort;
    } else {
      this.sortMode = 'name';
    }
  }

  public getCustomLabels(): Record<string, string> {
    return { ...(userCloudSync.getDesktopState().customLabels || {}) };
  }

  public getCustomIcons(): Record<string, { icon?: string; bg?: string }> {
    return { ...(userCloudSync.getDesktopState().customIcons || {}) };
  }

  public getPinnedDesktopApps(): string[] {
    return [...(userCloudSync.getDesktopState().pinnedDesktopApps || [])];
  }

  public getHiddenDesktopShortcuts(): string[] {
    return [...(userCloudSync.getDesktopState().hiddenDesktopShortcuts || [])];
  }

  public getHiddenStartApps(): string[] {
    return [...(userCloudSync.getDesktopState().hiddenStartApps || [])];
  }

  public getAppAppearance(appId: string, fallbackIcon = 'app-window', fallbackBg?: string): {
    icon: string;
    bgClass: string;
    bgStyle: string;
    rawBg: string;
  } {
    const custom = this.getCustomIcons()[appId];
    const icon = custom?.icon || fallbackIcon || 'app-window';
    const rawBg = custom?.bg || fallbackBg || DEFAULT_APP_BG_MAP[appId] || 'bg-blue-600/90';
    if (rawBg.startsWith('#')) {
      return { icon, bgClass: '', bgStyle: `background-color: ${rawBg};`, rawBg };
    }
    if (rawBg.startsWith('linear-gradient(')) {
      return { icon, bgClass: '', bgStyle: `background-image: ${rawBg};`, rawBg };
    }
    return { icon, bgClass: rawBg, bgStyle: '', rawBg };
  }

  public isAppOnDesktop(appId: string): boolean {
    const core = (window as any).MashCore;
    if (!core?.apps?.registry?.[appId]) return false;
    const hidden = this.getHiddenDesktopShortcuts();
    if (hidden.includes(appId)) return false;
    const pinned = this.getPinnedDesktopApps();
    return (DEFAULT_SYSTEM_SHORTCUT_IDS as readonly string[]).includes(appId) || pinned.includes(appId);
  }

  public addAppToDesktop(appId: string) {
    const core = (window as any).MashCore;
    const appDef = core?.apps?.registry?.[appId];
    if (!appDef) return;

    const hidden = this.getHiddenDesktopShortcuts().filter((id) => id !== appId);
    const pinned = this.getPinnedDesktopApps();
    if (!(DEFAULT_SYSTEM_SHORTCUT_IDS as readonly string[]).includes(appId) && !pinned.includes(appId)) {
      pinned.push(appId);
    }

    userCloudSync.updateDesktopState({
      pinnedDesktopApps: pinned,
      hiddenDesktopShortcuts: hidden
    });

    (window as any).MashUI?.renderDesktopShortcuts?.();
    const displayName = this.getCustomLabels()[appId] || appDef.name || appId;
    notifications.add('Added to Desktop', `"${displayName}" shortcut is now on your Desktop.`, 'success', { appId });
  }

  private refreshAppIconsEverywhere() {
    (window as any).MashUI?.renderDesktopShortcuts?.();
    (window as any).MashUI?.renderStartMenu?.();
    (window as any).MashUI?.renderDock?.();
    const launcherTheme = (window as any).MashLauncherTheme;
    if (launcherTheme?.currentMode === 'win11') {
      launcherTheme.renderWin11StartMenu?.();
    } else if (launcherTheme?.currentMode === 'macos') {
      launcherTheme.renderMacOSDock?.();
      launcherTheme.populateLaunchpadApps?.();
    }
    const spotlightModal = document.getElementById('spotlight-modal');
    if (spotlightModal && !spotlightModal.classList.contains('hidden')) {
      const input = document.getElementById('spotlight-input') as HTMLInputElement | null;
      (window as any).Spotlight?.query?.(input?.value || '');
    }
  }

  public init() {
    this.loadDesktopStateFromCloudCache();
    this.setupDesktopContextMenu();
    this.bindDesktopLayoutListeners();
    this.renderDesktopWidgets();
    this.ensureModalsExist();
  }

  private bindDesktopLayoutListeners() {
    if (this.layoutListenersBound || typeof window === 'undefined') return;
    this.layoutListenersBound = true;

    let resizeTimer: any = null;
    const handleRelayout = () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        (window as any).MashUI?.renderDesktopShortcuts?.();
      }, 90);
    };

    window.addEventListener('resize', handleRelayout);
    window.addEventListener('mashos_launcher_changed', handleRelayout);
    window.addEventListener(CLOUD_DESKTOP_EVENT, () => {
      this.loadDesktopStateFromCloudCache();
      this.refreshAppIconsEverywhere();
    });
  }

  private contextListenersBound = false;

  private setupDesktopContextMenu() {
    if (this.contextListenersBound) return;
    this.contextListenersBound = true;

    // Close desktop and item context menus when clicking outside
    document.addEventListener('click', (e) => {
      const target = e.target as Node;
      const menu = document.getElementById('desktop-right-click-menu');
      const submenu = document.getElementById('desktop-right-click-submenu');
      if (menu && !menu.contains(target) && (!submenu || !submenu.contains(target))) {
        this.hideContextMenu();
      }
      const itemMenu = document.getElementById('mash-item-context-menu');
      if (itemMenu && !itemMenu.contains(target)) {
        itemMenu.classList.add('hidden');
      }
    });

    // Close on Escape key
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        this.hideContextMenu();
        this.hideItemContextMenu();
        this.closeWallpaperModal();
        this.closeCreateFileModal();
        this.closeCustomizeIconModal();
      }
    });
  }

  public showDesktopContextMenu(x: number, y: number) {
    // Close other flyouts
    document.getElementById('start-menu')?.classList.add('hidden');
    document.getElementById('notification-panel')?.classList.add('hidden');
    document.getElementById('quick-settings-panel')?.classList.add('hidden');
    document.getElementById('mash-global-context-menu')?.classList.add('hidden');

    let menu = document.getElementById('desktop-right-click-menu');
    if (!menu) {
      menu = document.createElement('div');
      menu.id = 'desktop-right-click-menu';
      menu.className = 'fixed z-[3000] w-64 glass-dark text-white rounded-2xl shadow-2xl border border-white/20 py-2 text-xs select-none backdrop-blur-2xl animate-pop';
      document.body.appendChild(menu);
    }

    let submenu = document.getElementById('desktop-right-click-submenu');
    if (!submenu) {
      submenu = document.createElement('div');
      submenu.id = 'desktop-right-click-submenu';
      submenu.className = 'hidden fixed z-[3001] w-64 glass-dark text-white rounded-2xl shadow-2xl border border-white/20 py-2 text-xs select-none backdrop-blur-2xl animate-pop overflow-y-auto';
      document.body.appendChild(submenu);
    }
    submenu.classList.add('hidden');
    submenu.innerHTML = '';

    const systemWidgetsList = desktopWidgetManager.getAvailableSystemWidgets();
    const isAtlasInstalled = Boolean((window as any).MarketService?.isInstalled?.('atlas'));
    const widgetsStoreInstalled = Boolean((window as any).MarketService?.isInstalled?.('widgets_store'));

    interface ContextMenuBlock {
      kind: 'label' | 'divider' | 'item';
      html: string;
    }

    const blocks: ContextMenuBlock[] = [
      { kind: 'label', html: `<div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Create New</div>` },
      {
        kind: 'item',
        html: `<button onclick="window.DesktopMgr.promptCreateItem('folder'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="folder-plus" class="w-4 h-4 text-amber-400"></i><span>New Folder</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.DesktopMgr.promptCreateItem('txt'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="file-text" class="w-4 h-4 text-sky-400"></i><span>Text Document (.txt)</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.DesktopMgr.promptCreateItem('md'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="file-code" class="w-4 h-4 text-emerald-400"></i><span>Markdown Note (.md)</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.DesktopMgr.promptCreateItem('js'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="code" class="w-4 h-4 text-yellow-400"></i><span>JavaScript File (.js)</span></button>`
      },
      { kind: 'divider', html: `<div class="my-1 border-t border-white/10"></div>` },
      { kind: 'label', html: `<div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Organize Icons</div>` },
      {
        kind: 'item',
        html: `<div class="px-3 py-1 flex items-center justify-between space-x-1">
          <button onclick="window.DesktopMgr.setSort('name'); window.DesktopMgr.hideContextMenu();" class="flex-1 py-1 px-1.5 rounded-lg text-[10px] font-medium text-center transition cursor-pointer ${this.sortMode === 'name' ? 'bg-sky-600 text-white font-bold' : 'bg-white/5 hover:bg-white/15 text-gray-300'}">Name</button>
          <button onclick="window.DesktopMgr.setSort('type'); window.DesktopMgr.hideContextMenu();" class="flex-1 py-1 px-1.5 rounded-lg text-[10px] font-medium text-center transition cursor-pointer ${this.sortMode === 'type' ? 'bg-sky-600 text-white font-bold' : 'bg-white/5 hover:bg-white/15 text-gray-300'}">Type</button>
          <button onclick="window.DesktopMgr.setSort('date'); window.DesktopMgr.hideContextMenu();" class="flex-1 py-1 px-1.5 rounded-lg text-[10px] font-medium text-center transition cursor-pointer ${this.sortMode === 'date' ? 'bg-sky-600 text-white font-bold' : 'bg-white/5 hover:bg-white/15 text-gray-300'}">Date</button>
        </div>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.DesktopMgr.autoArrangeGrid(); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center justify-between transition cursor-pointer"><div class="flex items-center space-x-2.5"><i data-lucide="layout-grid" class="w-4 h-4 text-purple-400"></i><span>Auto-Arrange Grid</span></div><span class="text-[10px] text-emerald-400 font-semibold">Aligned</span></button>`
      },
      { kind: 'divider', html: `<div class="my-1 border-t border-white/10"></div>` },
      { kind: 'label', html: `<div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider flex items-center justify-between"><span>Desktop Widgets</span><span class="text-purple-300 font-mono">${systemWidgetsList.length} System</span></div>` },
      {
        kind: 'item',
        html: `<button onclick="${widgetsStoreInstalled ? "window.MashCore.apps.open('widgets_store')" : "window.MarketService?.openInMarket?.('widgets_store')"}; window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center justify-between transition cursor-pointer text-violet-300 font-medium"><div class="flex items-center space-x-2.5"><i data-lucide="store" class="w-4 h-4 text-violet-400"></i><span>${widgetsStoreInstalled ? 'Open Widgets Store' : 'Get Widgets Store'}</span></div><span class="text-[10px] text-violet-400 font-mono">Store</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.DesktopWidgetMgr.openWidgetGallery(${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center justify-between transition cursor-pointer text-sky-300 font-medium"><div class="flex items-center space-x-2.5"><i data-lucide="plus-square" class="w-4 h-4 text-sky-400"></i><span>Add Desktop Widgets...</span></div><span class="text-[10px] text-sky-400 font-mono">Gallery</span></button>`
      },
      {
        kind: 'item',
        html: `<div class="grid grid-cols-2 gap-1 px-2.5 py-1">
          <button onclick="window.DesktopWidgetMgr.addWidget('analog_clock', ${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1.5 cursor-pointer"><i data-lucide="clock" class="w-3 h-3 text-sky-400 shrink-0"></i><span class="truncate">Analog Clock</span></button>
          <button onclick="window.DesktopWidgetMgr.addWidget('digital_clock', ${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1.5 cursor-pointer"><i data-lucide="clock-3" class="w-3 h-3 text-indigo-400 shrink-0"></i><span class="truncate">Digital Clock</span></button>
          <button onclick="window.DesktopWidgetMgr.addWidget('weather', ${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1.5 cursor-pointer"><i data-lucide="cloud-sun" class="w-3 h-3 text-amber-400 shrink-0"></i><span class="truncate">Live Weather</span></button>
          <button onclick="window.DesktopWidgetMgr.addWidget('sticky_note', ${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1.5 cursor-pointer"><i data-lucide="sticky-note" class="w-3 h-3 text-yellow-400 shrink-0"></i><span class="truncate">Sticky Note</span></button>
          <button onclick="window.DesktopWidgetMgr.addWidget('contact', ${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1.5 cursor-pointer"><i data-lucide="user-plus" class="w-3 h-3 text-emerald-400 shrink-0"></i><span class="truncate">Quick Contact</span></button>
          <button onclick="window.DesktopWidgetMgr.addWidget('calendar', ${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1.5 cursor-pointer"><i data-lucide="calendar" class="w-3 h-3 text-rose-400 shrink-0"></i><span class="truncate">Calendar</span></button>
          <button onclick="window.DesktopWidgetMgr.addWidget('system_status', ${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1.5 cursor-pointer"><i data-lucide="activity" class="w-3 h-3 text-cyan-400 shrink-0"></i><span class="truncate">System Status</span></button>
          ${isAtlasInstalled ? `<button onclick="window.DesktopWidgetMgr.addWidget('atlas_quick_chat', ${Math.round(x)}, ${Math.round(y)}); window.DesktopMgr.hideContextMenu();" class="px-2 py-1.5 bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-400/25 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1.5 cursor-pointer text-indigo-200"><i data-lucide="sparkles" class="w-3 h-3 text-indigo-400 shrink-0"></i><span class="truncate">ATLAS Chat</span></button>` : ''}
        </div>`
      },
      { kind: 'divider', html: `<div class="my-1 border-t border-white/10"></div>` },
      { kind: 'label', html: `<div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Quick Access</div>` },
      {
        kind: 'item',
        html: `<button onclick="window.MashCore.apps.open('terminal'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="terminal" class="w-4 h-4 text-emerald-400"></i><span>Open Terminal Here</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.filesystem.currentPath='Home/Desktop'; window.MashCore.apps.open('files'); window.MashFilesUI.refresh(); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="folder" class="w-4 h-4 text-amber-400"></i><span>Open in File Manager</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.MashCore.apps.open('taskmanager'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="activity" class="w-4 h-4 text-rose-400"></i><span>Task Manager</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.MashCore.apps.open('stickynotes'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="sticky-note" class="w-4 h-4 text-amber-300"></i><span>New Sticky Note</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.MashCore.apps.open('paint'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="palette" class="w-4 h-4 text-pink-400"></i><span>Paint &amp; Sketch Studio</span></button>`
      },
      {
        kind: 'item',
        html: `<button onclick="window.MashCore.apps.open('settings'); window.DesktopMgr.hideContextMenu();" class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer"><i data-lucide="settings" class="w-4 h-4 text-sky-400"></i><span>System Settings</span></button>`
      }
    ];

    const headerHtml = `
      <div class="px-3 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-white/10 flex items-center justify-between mb-1">
        <span>Desktop</span>
        <span class="text-sky-400 font-mono">OS 1.8.0</span>
      </div>
    `;

    // Measure all candidate blocks inside menu first so we split cleanly without overflowing screen
    menu.style.visibility = 'hidden';
    menu.classList.remove('hidden');
    menu.innerHTML = headerHtml + `<div id="desktop-ctx-measure-list">${blocks.map((b, i) => `<div data-ctx-idx="${i}">${b.html}</div>`).join('')}</div>`;
    refreshIcons(menu);

    const headerEl = menu.firstElementChild as HTMLElement | null;
    const headerH = (headerEl?.offsetHeight || 28) + 20;
    const viewportBudgetH = Math.max(210, window.innerHeight - 28);
    // Keep main menu comfortably bounded within screen height so overflowing items go into More flyout
    const maxMainH = Math.min(viewportBudgetH, Math.max(220, Math.floor(window.innerHeight * 0.68)));
    const moreBtnReservedH = 42;

    const measureNodes = Array.from(menu.querySelectorAll<HTMLElement>('[data-ctx-idx]'));
    let usedH = headerH;
    let splitIdx = blocks.length;

    // First check if the entire menu already exceeds maxMainH
    const totalFullH = headerH + measureNodes.reduce((acc, el) => acc + el.offsetHeight, 0);
    if (totalFullH > maxMainH) {
      for (let i = 0; i < measureNodes.length; i++) {
        const nodeH = measureNodes[i].offsetHeight;
        if (usedH + nodeH + moreBtnReservedH > maxMainH && i > 0) {
          splitIdx = i;
          break;
        }
        usedH += nodeH;
      }
    }

    // Avoid leaving a trailing section label or divider alone at the bottom of main menu
    while (splitIdx > 1 && blocks[splitIdx - 1].kind !== 'item') {
      splitIdx--;
    }

    const mainBlocks = blocks.slice(0, splitIdx);
    let overflowBlocks = blocks.slice(splitIdx);
    while (overflowBlocks.length > 0 && overflowBlocks[0].kind === 'divider') {
      overflowBlocks = overflowBlocks.slice(1);
    }

    const hasMore = overflowBlocks.length > 0;
    const moreTriggerHtml = hasMore ? `
      <div class="my-1 border-t border-white/10"></div>
      <button id="desktop-ctx-more-btn" type="button"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center justify-between transition cursor-pointer text-sky-300 font-semibold">
        <div class="flex items-center space-x-2.5">
          <i data-lucide="ellipsis" class="w-4 h-4 text-sky-400"></i>
          <span>More</span>
        </div>
        <i data-lucide="chevron-right" class="w-3.5 h-3.5 text-sky-400"></i>
      </button>
    ` : '';

    menu.innerHTML = headerHtml + mainBlocks.map((b) => b.html).join('') + moreTriggerHtml;
    menu.style.visibility = '';
    refreshIcons(menu);

    const menuWidth = menu.offsetWidth || 256;
    const menuHeight = menu.offsetHeight || 320;

    let posX = x;
    let posY = y;

    if (y + menuHeight > window.innerHeight - 14) {
      posY = Math.max(12, y - menuHeight);
    } else {
      posY = Math.max(12, Math.min(y, window.innerHeight - menuHeight - 14));
    }

    if (x + menuWidth > window.innerWidth - 14) {
      posX = Math.max(12, x - menuWidth);
    } else {
      posX = Math.max(12, Math.min(x, window.innerWidth - menuWidth - 14));
    }

    menu.style.left = `${posX}px`;
    menu.style.top = `${posY}px`;

    if (hasMore) {
      submenu.innerHTML = `
        <div class="px-3 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-white/10 flex items-center justify-between mb-1">
          <span>More Options</span>
          <span class="text-sky-400 font-mono">${overflowBlocks.filter((b) => b.kind === 'item').length}</span>
        </div>
        ${overflowBlocks.map((b) => b.html).join('')}
      `;
      refreshIcons(submenu);

      const moreBtn = document.getElementById('desktop-ctx-more-btn');
      const openSubmenuBesideMain = () => {
        if (!menu || !submenu) return;
        submenu.classList.remove('hidden');
        submenu.style.maxHeight = `${Math.max(160, window.innerHeight - 24)}px`;
        refreshIcons(submenu);

        const mainRect = menu.getBoundingClientRect();
        const btnRect = moreBtn?.getBoundingClientRect() || mainRect;
        const subW = submenu.offsetWidth || 256;
        const subH = Math.min(submenu.offsetHeight || 260, window.innerHeight - 24);

        let subLeft = mainRect.right + 6;
        if (subLeft + subW > window.innerWidth - 12) {
          subLeft = Math.max(12, mainRect.left - subW - 6);
        }
        let subTop = btnRect.top - 8;
        if (subTop + subH > window.innerHeight - 12) {
          subTop = Math.max(12, window.innerHeight - subH - 12);
        }
        subTop = Math.max(12, subTop);

        submenu.style.left = `${Math.round(subLeft)}px`;
        submenu.style.top = `${Math.round(subTop)}px`;
      };

      if (moreBtn) {
        moreBtn.addEventListener('mouseenter', openSubmenuBesideMain);
        moreBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          if (submenu && submenu.classList.contains('hidden')) {
            openSubmenuBesideMain();
          } else if (submenu) {
            submenu.classList.add('hidden');
          }
        });
      }
    }
  }

  public hideContextMenu() {
    const menu = document.getElementById('desktop-right-click-menu');
    if (menu) menu.classList.add('hidden');
    const submenu = document.getElementById('desktop-right-click-submenu');
    if (submenu) submenu.classList.add('hidden');
  }

  // --- ITEM CONTEXT MENU FOR APPS & FILES (LONG-PRESS & RIGHT-CLICK) ---
  public showItemContextMenu(
    x: number,
    y: number,
    type: 'app' | 'file',
    targetIdOrPath: string,
    source: 'desktop' | 'start' | 'dock' | 'spotlight' = 'desktop'
  ) {
    this.hideContextMenu();
    this.hideItemContextMenu();
    if (source !== 'spotlight') {
      document.getElementById('start-menu')?.classList.add('hidden');
    }
    document.getElementById('notification-panel')?.classList.add('hidden');
    document.getElementById('quick-settings-panel')?.classList.add('hidden');
    document.getElementById('files-context-menu')?.classList.add('hidden');

    let menu = document.getElementById('mash-item-context-menu');
    if (!menu) {
      menu = document.createElement('div');
      menu.id = 'mash-item-context-menu';
      menu.className = 'fixed z-[5500] w-64 glass-dark text-white rounded-2xl shadow-2xl border border-white/20 py-2 text-xs select-none backdrop-blur-2xl animate-pop';
      menu.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement | null)?.closest('button[data-item-action]') as HTMLElement | null;
        if (!btn || (btn as HTMLButtonElement).disabled) return;
        const action = btn.dataset.itemAction;
        const target = btn.dataset.itemTarget || '';
        this.hideItemContextMenu();
        if (action === 'open-app') {
          (window as any).Spotlight?.close?.();
          document.getElementById('start-menu')?.classList.add('hidden');
          document.getElementById('win11-start-menu')?.classList.add('hidden');
          (window as any).MashCore?.apps?.open?.(target);
        } else if (action === 'add-to-desktop') this.addAppToDesktop(target);
        else if (action === 'customize-icon') this.openCustomizeIconModal(target);
        else if (action === 'delete-app') this.promptDeleteApp(target);
        else if (action === 'rename-app') this.promptRenameApp(target);
        else if (action === 'open-file') (window as any).MashFilesUI?.handleDoubleClick?.(target);
        else if (action === 'edit-code') this.editCodeFile(target);
        else if (action === 'test-code') this.testCodeFile(target);
        else if (action === 'delete-file') this.promptDeleteFile(target);
        else if (action === 'rename-file') this.promptRenameFile(target);
        else if (action === 'download-file') (window as any).MashFilesUI?.downloadFile?.(target);
      });
      document.body.appendChild(menu);
    }

    const safeTarget = escapeHTML(targetIdOrPath);

    if (type === 'app') {
      const appDef = (window as any).MashCore?.apps?.registry[targetIdOrPath];
      const customLabels = this.getCustomLabels();
      const appName = customLabels[targetIdOrPath] || appDef?.name || targetIdOrPath;
      const onDesktop = this.isAppOnDesktop(targetIdOrPath);

      menu.innerHTML = `
        <div class="px-3.5 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-white/10 flex items-center justify-between mb-1">
          <span class="truncate max-w-[140px] text-white font-semibold">${escapeHTML(appName)}</span>
          <span class="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-sky-500/20 text-sky-400 border border-sky-500/30">APP</span>
        </div>

        <button data-item-action="open-app" data-item-target="${safeTarget}"
          class="w-full text-left px-3.5 py-2 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer font-medium text-sky-400">
          <i data-lucide="play" class="w-4 h-4 fill-current"></i>
          <span>Open</span>
        </button>

        ${source !== 'desktop' ? (
          onDesktop ? `
            <button type="button" disabled
              class="w-full text-left px-3.5 py-2 text-emerald-400/90 flex items-center justify-between cursor-default opacity-80">
              <div class="flex items-center space-x-2.5">
                <i data-lucide="check-circle-2" class="w-4 h-4 text-emerald-400"></i>
                <span>Already on Desktop</span>
              </div>
              <span class="text-[9px] font-mono uppercase">Pinned</span>
            </button>
          ` : `
            <button data-item-action="add-to-desktop" data-item-target="${safeTarget}"
              class="w-full text-left px-3.5 py-2 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer text-emerald-300 font-medium">
              <i data-lucide="pin" class="w-4 h-4 text-emerald-400"></i>
              <span>Add to Desktop</span>
            </button>
          `
        ) : ''}

        <button data-item-action="customize-icon" data-item-target="${safeTarget}"
          class="w-full text-left px-3.5 py-2 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer text-violet-300 font-medium">
          <i data-lucide="palette" class="w-4 h-4 text-violet-400"></i>
          <span>Change Icon &amp; Color...</span>
        </button>

        ${source === 'desktop' ? `
        <button data-item-action="delete-app" data-item-target="${safeTarget}"
          class="w-full text-left px-3.5 py-2 hover:bg-rose-500/20 text-rose-300 flex items-center space-x-2.5 transition cursor-pointer">
          <i data-lucide="trash-2" class="w-4 h-4 text-rose-400"></i>
          <span>Remove from Desktop</span>
        </button>
        ` : ''}

        <button data-item-action="rename-app" data-item-target="${safeTarget}"
          class="w-full text-left px-3.5 py-2 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer text-slate-200">
          <i data-lucide="edit-3" class="w-4 h-4 text-amber-400"></i>
          <span>Rename</span>
        </button>
      `;
    } else {
      const node = filesystem.getNode(targetIdOrPath);
      const fileName = targetIdOrPath.split('/').pop() || 'file';
      const isDir = node && node.type === 'dir';
      const isCode = !isDir && /\.(js|ts|jsx|tsx|py|html|htm|css|json|sh|bash|sql|c|cpp|java|php|rb|rs|go|md|txt)$/i.test(fileName);

      menu.innerHTML = `
        <div class="px-3.5 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-white/10 flex items-center justify-between mb-1">
          <span class="truncate max-w-[140px] text-white font-semibold">${escapeHTML(fileName)}</span>
          <span class="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold ${isCode ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' : 'bg-sky-500/20 text-sky-400 border border-sky-500/30'}">
            ${isDir ? 'FOLDER' : isCode ? 'CODE' : 'FILE'}
          </span>
        </div>

        <button data-item-action="${isCode ? 'edit-code' : 'open-file'}" data-item-target="${safeTarget}"
          class="w-full text-left px-3.5 py-2 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer font-medium text-sky-400">
          <i data-lucide="${isDir ? 'folder-open' : 'file'}" class="w-4 h-4"></i>
          <span>Open</span>
        </button>

        <button data-item-action="delete-file" data-item-target="${safeTarget}"
          class="w-full text-left px-3.5 py-2 hover:bg-rose-500/20 text-rose-300 flex items-center space-x-2.5 transition cursor-pointer">
          <i data-lucide="trash-2" class="w-4 h-4 text-rose-400"></i>
          <span>Delete</span>
        </button>

        <button data-item-action="rename-file" data-item-target="${safeTarget}"
          class="w-full text-left px-3.5 py-2 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer text-slate-200">
          <i data-lucide="edit-3" class="w-4 h-4 text-amber-400"></i>
          <span>Rename</span>
        </button>

        ${isCode ? `
          <div class="my-1 border-t border-white/10"></div>

          <button data-item-action="edit-code" data-item-target="${safeTarget}"
            class="w-full text-left px-3.5 py-2 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer text-sky-300 font-medium">
            <i data-lucide="edit" class="w-4 h-4 text-sky-400"></i>
            <span>Edit</span>
          </button>

          <button data-item-action="test-code" data-item-target="${safeTarget}"
            class="w-full text-left px-3.5 py-2 hover:bg-emerald-500/20 text-emerald-300 flex items-center space-x-2.5 transition cursor-pointer font-bold">
            <i data-lucide="play" class="w-4 h-4 fill-current text-emerald-400"></i>
            <span>Test</span>
          </button>
        ` : ''}

        ${!isDir ? `
          <div class="my-1 border-t border-white/10"></div>
          <button data-item-action="download-file" data-item-target="${safeTarget}"
            class="w-full text-left px-3.5 py-2 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer text-gray-300">
            <i data-lucide="download" class="w-4 h-4"></i>
            <span>Download</span>
          </button>
        ` : ''}
      `;
    }

    menu.classList.remove('hidden');
    refreshIcons(menu);

    const menuWidth = menu.offsetWidth || 240;
    const menuHeight = menu.offsetHeight || 310;

    let posX = x;
    let posY = y;

    // Flip upwards when clicking near bottom of webpage!
    if (y + menuHeight > window.innerHeight - 15) {
      posY = Math.max(10, y - menuHeight);
    } else {
      posY = Math.max(10, Math.min(y, window.innerHeight - menuHeight - 15));
    }

    if (x + menuWidth > window.innerWidth - 15) {
      posX = Math.max(10, x - menuWidth);
    } else {
      posX = Math.max(10, Math.min(x, window.innerWidth - menuWidth - 15));
    }

    menu.style.left = `${posX}px`;
    menu.style.top = `${posY}px`;
  }

  public hideItemContextMenu() {
    const menu = document.getElementById('mash-item-context-menu');
    if (menu) menu.classList.add('hidden');
  }

  public editCodeFile(path: string) {
    (window as any).MashCodePending = { path, test: false };
    (window as any).MashCore?.apps?.open?.('codeeditor');
    if ((window as any).MashCodeCtrl?.openFile) {
      (window as any).MashCodeCtrl.openFile(path);
    }
  }

  public testCodeFile(path: string) {
    (window as any).MashCodePending = { path, test: true };
    (window as any).MashCore?.apps?.open?.('codeeditor');
    setTimeout(() => {
      if ((window as any).MashCodeCtrl?.openAndTest) {
        (window as any).MashCodeCtrl.openAndTest(path);
      }
    }, 120);
  }

  public async promptRenameFile(path: string) {
    const oldName = path.split('/').pop() || '';
    const newName = await osPrompt({
      title: 'Rename File',
      message: 'Enter new file name:',
      defaultValue: oldName
    });
    if (!newName || !newName.trim() || newName.trim() === oldName) return;

    const cleanName = newName.trim();
    const parentPath = path.substring(0, path.lastIndexOf('/')) || 'Home/Desktop';
    const newPath = `${parentPath}/${cleanName}`;

    if (filesystem.getNode(newPath)) {
      notifications.add("Rename Error", "A file with that name already exists", 'error');
      return;
    }

    filesystem.rename(path, cleanName);
    const oldPosKey = `file:${path}`;
    const newPosKey = `file:${newPath}`;
    if (this.iconPositions[oldPosKey]) {
      this.iconPositions[newPosKey] = this.iconPositions[oldPosKey];
      delete this.iconPositions[oldPosKey];
      userCloudSync.updateDesktopState({ iconPositions: { ...this.iconPositions } });
    }
    (window as any).MashUI?.renderDesktopShortcuts?.();
  }

  public async promptDeleteFile(path: string) {
    const fileName = path.split('/').pop() || '';
    const ok = await osConfirm({
      title: 'Delete Item',
      message: `Are you sure you want to delete "${fileName}"?`,
      confirmText: 'Delete',
      danger: true
    });
    if (ok) {
      await filesystem.deleteItemAndSync(path);
      const posKey = `file:${path}`;
      if (this.iconPositions[posKey]) {
        delete this.iconPositions[posKey];
        userCloudSync.updateDesktopState({ iconPositions: { ...this.iconPositions } });
      }
      (window as any).MashUI?.renderDesktopShortcuts?.();
    }
  }

  public async promptRenameApp(id: string) {
    const customApp = (window as any).InstalledAppsMgr?.apps?.find((a: any) => a.id === id);
    if (customApp) {
      const newName = await osPrompt({
        title: 'Rename App',
        message: `Rename App "${customApp.name}":`,
        defaultValue: customApp.name
      });
      if (newName && newName.trim()) {
        (window as any).InstalledAppsMgr?.renameApp(id, newName.trim());
        (window as any).MashUI?.renderDesktopShortcuts?.();
        (window as any).MashUI?.renderStartMenu?.();
      }
    } else {
      const appDef = (window as any).MashCore?.apps?.registry[id];
      const customLabels = this.getCustomLabels();
      const currentName = customLabels[id] || appDef?.name || id;
      const newName = await osPrompt({
        title: 'Rename Shortcut',
        message: `Rename shortcut "${currentName}":`,
        defaultValue: currentName
      });
      if (newName && newName.trim()) {
        customLabels[id] = newName.trim();
        userCloudSync.updateDesktopState({ customLabels });
        (window as any).MashUI?.renderDesktopShortcuts?.();
        (window as any).MashUI?.renderStartMenu?.();
      }
    }
  }

  public async promptDeleteApp(id: string) {
    const customApp = (window as any).InstalledAppsMgr?.apps?.find((a: any) => a.id === id);
    const core = (window as any).MashCore;
    const appDef = core?.apps?.registry?.[id];
    const customLabels = this.getCustomLabels();
    const name = customLabels[id] || customApp?.name || appDef?.name || id;

    const ok = await osConfirm({
      title: 'Remove from Desktop',
      message: `Remove "${name}" from the Desktop? It will remain available in the Start Menu.`,
      confirmText: 'Remove',
      danger: true
    });
    if (!ok) return;

    const hiddenDeskList = this.getHiddenDesktopShortcuts();
    if (!hiddenDeskList.includes(id)) {
      hiddenDeskList.push(id);
    }
    const pinnedList = this.getPinnedDesktopApps().filter((appId) => appId !== id);
    const hiddenStartList = this.getHiddenStartApps().filter((appId) => appId !== id);
    userCloudSync.updateDesktopState({
      pinnedDesktopApps: pinnedList,
      hiddenDesktopShortcuts: hiddenDeskList,
      hiddenStartApps: hiddenStartList
    });

    (window as any).MashUI?.renderDesktopShortcuts?.();
    (window as any).MashUI?.renderStartMenu?.();
  }

  // --- CUSTOMIZE APP ICON & BACKGROUND COLOR MODAL ---
  private customizingAppId: string | null = null;
  private customizingIcon: string = 'app-window';
  private customizingBg: string = 'bg-blue-600/90';

  public openCustomizeIconModal(appId: string) {
    const core = (window as any).MashCore;
    const appDef = core?.apps?.registry?.[appId];
    if (!appDef) return;

    this.ensureModalsExist();
    const appearance = this.getAppAppearance(appId, appDef.icon || 'app-window');
    this.customizingAppId = appId;
    this.customizingIcon = appearance.icon;
    this.customizingBg = appearance.rawBg;

    const modal = document.getElementById('mash-app-icon-modal');
    if (!modal) return;

    const customLabels = this.getCustomLabels();
    const appName = customLabels[appId] || appDef.name || appId;
    const titleEl = document.getElementById('custom-icon-app-title');
    if (titleEl) titleEl.textContent = appName;

    const searchInput = document.getElementById('custom-icon-search') as HTMLInputElement | null;
    if (searchInput) searchInput.value = '';

    const hexPreview = this.customizingBg.startsWith('#')
      ? this.customizingBg
      : (BG_PRESET_CHOICES.find((b) => b.value === this.customizingBg)?.hexPreview || '#2563eb');
    const colorInput = document.getElementById('custom-icon-bg-color') as HTMLInputElement | null;
    if (colorInput) colorInput.value = hexPreview;

    this.renderCustomizeIconGrid('');
    this.renderCustomizeBgGrid();
    this.updateCustomizePreview();

    modal.classList.remove('hidden');
    refreshIcons(modal);
  }

  public closeCustomizeIconModal() {
    document.getElementById('mash-app-icon-modal')?.classList.add('hidden');
    this.customizingAppId = null;
  }

  public filterCustomizeIcons(q: string) {
    this.renderCustomizeIconGrid(q);
  }

  public selectCustomIcon(iconName: string) {
    this.customizingIcon = iconName;
    const searchInput = document.getElementById('custom-icon-search') as HTMLInputElement | null;
    this.renderCustomizeIconGrid(searchInput?.value || '');
    this.updateCustomizePreview();
  }

  public selectCustomBg(bgValue: string) {
    this.customizingBg = bgValue;
    const colorInput = document.getElementById('custom-icon-bg-color') as HTMLInputElement | null;
    if (colorInput && bgValue.startsWith('#')) {
      colorInput.value = bgValue;
    }
    this.renderCustomizeBgGrid();
    this.updateCustomizePreview();
  }

  public saveCustomizeIconModal() {
    if (!this.customizingAppId) return;
    const customIcons = this.getCustomIcons();
    customIcons[this.customizingAppId] = {
      icon: this.customizingIcon,
      bg: this.customizingBg
    };
    userCloudSync.updateDesktopState({ customIcons }, true);
    this.closeCustomizeIconModal();
    this.refreshAppIconsEverywhere();
    notifications.add('App Appearance Updated', 'Custom icon and background color saved.', 'success');
  }

  public resetCustomizeIconModal() {
    if (!this.customizingAppId) return;
    const customIcons = this.getCustomIcons();
    delete customIcons[this.customizingAppId];
    userCloudSync.updateDesktopState({ customIcons }, true);
    this.closeCustomizeIconModal();
    this.refreshAppIconsEverywhere();
    notifications.add('App Appearance Reset', 'Restored default app icon and background.', 'info');
  }

  private renderCustomizeIconGrid(filterRaw: string) {
    const grid = document.getElementById('custom-icon-picker-grid');
    if (!grid) return;
    const q = filterRaw.trim().toLowerCase();
    const icons = q
      ? ICON_GALLERY_CHOICES.filter((i) => i.includes(q))
      : ICON_GALLERY_CHOICES;

    grid.innerHTML = icons.map((iconName) => {
      const selected = this.customizingIcon === iconName;
      return `
        <button type="button" onclick="window.DesktopMgr.selectCustomIcon('${escapeHTML(iconName)}')"
          title="${escapeHTML(iconName)}"
          class="h-10 rounded-xl border flex items-center justify-center transition cursor-pointer ${
            selected
              ? 'bg-sky-600/35 border-sky-400 text-white ring-2 ring-sky-400/50 scale-105'
              : 'bg-white/5 hover:bg-white/15 border-white/10 text-slate-300 hover:text-white'
          }">
          <i data-lucide="${escapeHTML(iconName)}" class="w-4 h-4"></i>
        </button>
      `;
    }).join('') || `<div class="col-span-8 py-4 text-center text-[11px] text-gray-400">No matching icons</div>`;
    refreshIcons(grid);
  }

  private renderCustomizeBgGrid() {
    const grid = document.getElementById('custom-bg-picker-grid');
    if (!grid) return;
    grid.innerHTML = BG_PRESET_CHOICES.map((preset) => {
      const selected = this.customizingBg === preset.value;
      return `
        <button type="button" onclick="window.DesktopMgr.selectCustomBg('${escapeHTML(preset.value)}')"
          title="${escapeHTML(preset.label)}"
          class="h-8 rounded-xl ${preset.value} border-2 transition cursor-pointer flex items-center justify-center ${
            selected ? 'border-white scale-105 ring-2 ring-sky-400/60' : 'border-white/20 hover:scale-105'
          }">
          ${selected ? '<i data-lucide="check" class="w-3.5 h-3.5 text-white"></i>' : ''}
        </button>
      `;
    }).join('');
    refreshIcons(grid);
  }

  private updateCustomizePreview() {
    const box = document.getElementById('custom-icon-preview-box');
    const hexLabel = document.getElementById('custom-icon-bg-label');
    if (!box) return;
    const isCssColor = this.customizingBg.startsWith('#') || this.customizingBg.startsWith('linear-gradient(');
    box.className = `w-16 h-16 rounded-2xl flex items-center justify-center text-white shadow-xl border border-white/25 transition ${isCssColor ? '' : this.customizingBg}`;
    if (this.customizingBg.startsWith('#')) {
      box.style.backgroundColor = this.customizingBg;
      box.style.backgroundImage = '';
    } else if (this.customizingBg.startsWith('linear-gradient(')) {
      box.style.backgroundColor = '';
      box.style.backgroundImage = this.customizingBg;
    } else {
      box.style.backgroundColor = '';
      box.style.backgroundImage = '';
    }
    box.innerHTML = `<i data-lucide="${escapeHTML(this.customizingIcon)}" class="w-8 h-8 text-white"></i>`;
    if (hexLabel) {
      const matched = BG_PRESET_CHOICES.find((b) => b.value === this.customizingBg);
      hexLabel.textContent = matched ? matched.label : this.customizingBg.toUpperCase();
    }
    refreshIcons(box);
  }

  // --- UNIVERSAL TOUCH LONG-PRESS LISTENER ---
  private touchTimer: any = null;
  private touchStartX = 0;
  private touchStartY = 0;
  private isLongPressTriggered = false;
  private lastLongPressTime = 0;

  public handleTouchStart(
    e: TouchEvent,
    type: 'app' | 'file',
    targetId: string,
    source: 'desktop' | 'start' | 'dock' | 'spotlight' = 'desktop'
  ) {
    if (e.touches.length !== 1) return;
    const touch = e.touches[0];
    this.touchStartX = touch.clientX;
    this.touchStartY = touch.clientY;
    this.isLongPressTriggered = false;

    if (this.touchTimer) clearTimeout(this.touchTimer);
    this.touchTimer = setTimeout(() => {
      this.isLongPressTriggered = true;
      this.lastLongPressTime = Date.now();
      if (navigator.vibrate) {
        try { navigator.vibrate(40); } catch {}
      }
      this.showItemContextMenu(this.touchStartX, this.touchStartY, type, targetId, source);
      this.touchTimer = null;
    }, 400);
  }

  public handleTouchMove(e: TouchEvent) {
    if (!this.touchTimer) return;
    const touch = e.touches[0];
    const dist = Math.hypot(touch.clientX - this.touchStartX, touch.clientY - this.touchStartY);
    if (dist > 10) {
      clearTimeout(this.touchTimer);
      this.touchTimer = null;
    }
  }

  public handleTouchEnd() {
    this.cancelTouchTimer();
    // Prevent synthetic click from firing on the element right after long-press releases
    setTimeout(() => {
      this.isLongPressTriggered = false;
    }, 350);
  }

  public cancelTouchTimer() {
    if (this.touchTimer) {
      clearTimeout(this.touchTimer);
      this.touchTimer = null;
    }
  }

  public wasJustLongPressed(): boolean {
    return this.isLongPressTriggered || (Date.now() - this.lastLongPressTime < 450);
  }

  public wasJustDragged(): boolean {
    return Date.now() - this.lastDragEndTime < 350;
  }

  public getIconPosition(key: string): { x: number; y: number } | undefined {
    const pos = this.iconPositions[key];
    if (!pos || typeof pos.x !== 'number' || typeof pos.y !== 'number') return undefined;
    return { x: pos.x, y: pos.y };
  }

  public setIconPosition(key: string, x: number, y: number) {
    this.iconPositions[key] = { x: Math.round(x), y: Math.round(y) };
    userCloudSync.updateDesktopState({ iconPositions: { ...this.iconPositions } });
  }

  public static readonly GRID_COL_STEP = DESKTOP_GRID.COL_STEP;
  public static readonly GRID_ROW_STEP = DESKTOP_GRID.ROW_STEP;
  public static readonly GRID_ORIGIN_X = DESKTOP_GRID.ORIGIN_X;
  public static readonly GRID_ORIGIN_Y = DESKTOP_GRID.ORIGIN_Y;
  public static readonly GRID_BOX_W = DESKTOP_GRID.BOX_W;
  public static readonly GRID_BOX_H = DESKTOP_GRID.BOX_H;

  private getDesktopCanvasMetrics(containerEl?: HTMLElement | null) {
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
    const availW = containerEl && containerEl.clientWidth > 120 ? containerEl.clientWidth : Math.max(300, winW - 112);
    const availH = containerEl && containerEl.clientHeight > 120 ? containerEl.clientHeight : Math.max(240, winH - 100);
    const itemW = DesktopManager.GRID_BOX_W;
    const itemH = DesktopManager.GRID_BOX_H;
    const colsCount = Math.max(1, Math.floor((availW - DesktopManager.GRID_ORIGIN_X + 6) / DesktopManager.GRID_COL_STEP));
    const rowsCount = Math.max(1, Math.floor((availH - DesktopManager.GRID_ORIGIN_Y + 8) / DesktopManager.GRID_ROW_STEP));
    const maxX = Math.max(DesktopManager.GRID_ORIGIN_X, DesktopManager.GRID_ORIGIN_X + (colsCount - 1) * DesktopManager.GRID_COL_STEP);
    const maxY = Math.max(DesktopManager.GRID_ORIGIN_Y, DesktopManager.GRID_ORIGIN_Y + (rowsCount - 1) * DesktopManager.GRID_ROW_STEP);
    return { availW, availH, itemW, itemH, colsCount, rowsCount, maxX, maxY };
  }

  public getWorkspaceGridInfo() {
    const shortcutsEl = document.getElementById('desktop-shortcuts');
    const workspaceEl = document.getElementById('workspace');
    const isMeasured = Boolean(shortcutsEl && shortcutsEl.clientWidth > 120);
    const offsetX = isMeasured && shortcutsEl ? shortcutsEl.offsetLeft : 16;
    const offsetY = isMeasured && shortcutsEl ? shortcutsEl.offsetTop : 16;
    const metrics = this.getDesktopCanvasMetrics(shortcutsEl);

    const occupiedIconCells = new Set<string>();
    const occupiedIconRects: Array<{ key: string; col: number; row: number; x1: number; y1: number; x2: number; y2: number }> = [];
    if (shortcutsEl) {
      const items = shortcutsEl.querySelectorAll<HTMLElement>('[data-desktop-key]');
      items.forEach((el) => {
        const ix = parseFloat(el.style.left) || el.offsetLeft || 0;
        const iy = parseFloat(el.style.top) || el.offsetTop || 0;
        const slot = this.coordsToGridSlot(ix, iy, metrics.colsCount, metrics.rowsCount);
        const key = el.dataset.desktopKey || '';
        occupiedIconCells.add(`${slot.col},${slot.row}`);
        const rx1 = offsetX + DesktopManager.GRID_ORIGIN_X + slot.col * DesktopManager.GRID_COL_STEP;
        const ry1 = offsetY + DesktopManager.GRID_ORIGIN_Y + slot.row * DesktopManager.GRID_ROW_STEP;
        occupiedIconRects.push({
          key,
          col: slot.col,
          row: slot.row,
          x1: rx1,
          y1: ry1,
          x2: rx1 + DesktopManager.GRID_BOX_W,
          y2: ry1 + DesktopManager.GRID_BOX_H
        });
      });
    }

    return {
      offsetX,
      offsetY,
      originX: offsetX + DesktopManager.GRID_ORIGIN_X,
      originY: offsetY + DesktopManager.GRID_ORIGIN_Y,
      colStep: DesktopManager.GRID_COL_STEP,
      rowStep: DesktopManager.GRID_ROW_STEP,
      boxW: DesktopManager.GRID_BOX_W,
      boxH: DesktopManager.GRID_BOX_H,
      colsCount: metrics.colsCount,
      rowsCount: metrics.rowsCount,
      layerW: workspaceEl?.clientWidth || metrics.availW + offsetX * 2,
      layerH: workspaceEl?.clientHeight || metrics.availH + offsetY * 2,
      occupiedIconCells,
      occupiedIconRects
    };
  }

  private coordsToGridSlot(x: number, y: number, colsCount: number, rowsCount: number): { col: number; row: number } {
    const col = Math.max(0, Math.min(colsCount - 1, Math.round((x - DesktopManager.GRID_ORIGIN_X) / DesktopManager.GRID_COL_STEP)));
    const row = Math.max(0, Math.min(rowsCount - 1, Math.round((y - DesktopManager.GRID_ORIGIN_Y) / DesktopManager.GRID_ROW_STEP)));
    return { col, row };
  }

  private gridSlotToCoords(col: number, row: number): { x: number; y: number } {
    return {
      x: DesktopManager.GRID_ORIGIN_X + col * DesktopManager.GRID_COL_STEP,
      y: DesktopManager.GRID_ORIGIN_Y + row * DesktopManager.GRID_ROW_STEP
    };
  }

  private findNearestFreeSlot(
    targetCol: number,
    targetRow: number,
    colsCount: number,
    rowsCount: number,
    occupiedSlots: Set<string>
  ): { col: number; row: number } {
    const exactKey = `${targetCol},${targetRow}`;
    if (!occupiedSlots.has(exactKey)) {
      return { col: targetCol, row: targetRow };
    }

    let bestSlot: { col: number; row: number } | null = null;
    let bestDist = Infinity;

    for (let c = 0; c < colsCount; c++) {
      for (let r = 0; r < rowsCount; r++) {
        if (occupiedSlots.has(`${c},${r}`)) continue;
        const d = (c - targetCol) * (c - targetCol) + (r - targetRow) * (r - targetRow);
        if (d < bestDist) {
          bestDist = d;
          bestSlot = { col: c, row: r };
        }
      }
    }

    return bestSlot || { col: targetCol, row: targetRow };
  }

  public resolveDesktopItemPositions(keys: string[], containerEl?: HTMLElement | null): Record<string, { x: number; y: number }> {
    const { colsCount, rowsCount } = this.getDesktopCanvasMetrics(containerEl);

    const resolved: Record<string, { x: number; y: number }> = {};
    const occupiedSlots = new Set<string>(desktopWidgetManager.getOccupiedWidgetCells?.() || []);

    // 1. Place icons with saved grid positions, strictly snapping to discrete grid boxes (never over widgets)
    for (const key of keys) {
      const saved = this.getIconPosition(key);
      if (saved) {
        const desired = this.coordsToGridSlot(saved.x, saved.y, colsCount, rowsCount);
        const freeSlot = this.findNearestFreeSlot(desired.col, desired.row, colsCount, rowsCount, occupiedSlots);
        occupiedSlots.add(`${freeSlot.col},${freeSlot.row}`);
        resolved[key] = this.gridSlotToCoords(freeSlot.col, freeSlot.row);
      }
    }

    // 2. Assign remaining unpositioned icons strictly to column-major grid boxes
    let col = 0;
    let row = 0;
    for (const key of keys) {
      if (resolved[key]) continue;

      let chosen: { col: number; row: number } | null = null;
      while (col < colsCount) {
        if (!occupiedSlots.has(`${col},${row}`)) {
          chosen = { col, row };
          break;
        }
        row++;
        if (row >= rowsCount) {
          row = 0;
          col++;
        }
      }

      if (!chosen) {
        chosen = this.findNearestFreeSlot(colsCount - 1, rowsCount - 1, colsCount, rowsCount, occupiedSlots);
      }

      occupiedSlots.add(`${chosen.col},${chosen.row}`);
      resolved[key] = this.gridSlotToCoords(chosen.col, chosen.row);
    }

    return resolved;
  }

  public bindDesktopIconDragging(container: HTMLElement) {
    if ((container as any).__desktopDragBound) return;
    (container as any).__desktopDragBound = true;

    container.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      const item = (e.target as HTMLElement | null)?.closest('[data-desktop-key]') as HTMLElement | null;
      if (!item || !container.contains(item)) return;

      const key = item.dataset.desktopKey;
      if (!key) return;

      const pointerId = e.pointerId;
      const startX = e.clientX;
      const startY = e.clientY;
      const origLeft = parseFloat(item.style.left) || item.offsetLeft || 0;
      const origTop = parseFloat(item.style.top) || item.offsetTop || 0;

      const { colsCount, rowsCount } = this.getDesktopCanvasMetrics(container);
      const origSlot = this.coordsToGridSlot(origLeft, origTop, colsCount, rowsCount);
      const origSnapped = this.gridSlotToCoords(origSlot.col, origSlot.row);

      let hasMoved = false;
      let currentLeft = origLeft;
      let currentTop = origTop;
      let previewEl: HTMLElement | null = null;
      let hoveredFolderEl: HTMLElement | null = null;

      const isDraggableFile = key.startsWith('file:');
      const draggedSourcePath = isDraggableFile ? (item.dataset.path || key.slice(5)) : '';

      const clearHoveredFolder = () => {
        if (hoveredFolderEl) {
          hoveredFolderEl.classList.remove('ring-2', 'ring-sky-400', 'bg-white/30', 'scale-105');
          hoveredFolderEl = null;
        }
      };

      const findHoveredFolderTarget = (clientX: number, clientY: number): HTMLElement | null => {
        if (!isDraggableFile || !draggedSourcePath) return null;
        const folderEls = Array.from(
          container.querySelectorAll<HTMLElement>('[data-desktop-key^="file:"][data-is-dir="true"]')
        );
        for (const folderEl of folderEls) {
          if (folderEl === item) continue;
          const targetDirPath = folderEl.dataset.path;
          if (!targetDirPath) continue;
          if (targetDirPath === draggedSourcePath || targetDirPath.startsWith(`${draggedSourcePath}/`)) continue;
          const fRect = folderEl.getBoundingClientRect();
          if (clientX >= fRect.left && clientX <= fRect.right && clientY >= fRect.top && clientY <= fRect.bottom) {
            return folderEl;
          }
        }
        return null;
      };

      const ensurePreviewBox = () => {
        if (previewEl) return previewEl;
        previewEl = document.createElement('div');
        previewEl.id = 'desktop-grid-snap-preview';
        previewEl.className = 'pointer-events-none rounded-2xl border-2 border-white/45 bg-white/15 backdrop-blur-xs shadow-lg z-40 transition-all duration-100';
        previewEl.style.position = 'absolute';
        previewEl.style.width = `${DesktopManager.GRID_BOX_W}px`;
        previewEl.style.height = `${DesktopManager.GRID_BOX_H}px`;
        previewEl.style.left = `${origSnapped.x}px`;
        previewEl.style.top = `${origSnapped.y}px`;
        container.appendChild(previewEl);
        return previewEl;
      };

      const resolveValidIconDropSlot = (desiredCol: number, desiredRow: number): { col: number; row: number; blockedByWidget: boolean } => {
        const widgetCells = desktopWidgetManager.getOccupiedWidgetCells?.() || new Set<string>();
        if (!widgetCells.has(`${desiredCol},${desiredRow}`)) {
          return { col: desiredCol, row: desiredRow, blockedByWidget: false };
        }
        const blocked = new Set<string>(widgetCells);
        const allItems = Array.from(container.querySelectorAll<HTMLElement>('[data-desktop-key]'));
        for (const el of allItems) {
          if (el === item) continue;
          const ex = parseFloat(el.style.left) || el.offsetLeft || 0;
          const ey = parseFloat(el.style.top) || el.offsetTop || 0;
          const eSlot = this.coordsToGridSlot(ex, ey, colsCount, rowsCount);
          blocked.add(`${eSlot.col},${eSlot.row}`);
        }
        const nearest = this.findNearestFreeSlot(desiredCol, desiredRow, colsCount, rowsCount, blocked);
        return { col: nearest.col, row: nearest.row, blockedByWidget: true };
      };

      const onPointerMove = (moveEvt: PointerEvent) => {
        if (moveEvt.pointerId !== pointerId) return;
        const dx = moveEvt.clientX - startX;
        const dy = moveEvt.clientY - startY;

        if (!hasMoved) {
          if (Math.hypot(dx, dy) <= 6) return;
          hasMoved = true;
          this.cancelTouchTimer();
          item.style.transition = 'none';
          item.classList.add('opacity-90', 'scale-105', 'z-50', 'cursor-grabbing');
          ensurePreviewBox();
          try {
            item.setPointerCapture(pointerId);
          } catch { /* ignore */ }
        }

        const rect = container.getBoundingClientRect();
        const itemW = item.offsetWidth || DesktopManager.GRID_BOX_W;
        const itemH = item.offsetHeight || DesktopManager.GRID_BOX_H;
        const maxBoundX = Math.max(0, (rect.width || container.clientWidth || 800) - itemW);
        const maxBoundY = Math.max(0, (rect.height || container.clientHeight || 600) - itemH);

        currentLeft = Math.max(0, Math.min(maxBoundX, origLeft + dx));
        currentTop = Math.max(0, Math.min(maxBoundY, origTop + dy));

        item.style.left = `${Math.round(currentLeft)}px`;
        item.style.top = `${Math.round(currentTop)}px`;

        const folderTarget = findHoveredFolderTarget(moveEvt.clientX, moveEvt.clientY);
        if (folderTarget !== hoveredFolderEl) {
          clearHoveredFolder();
          if (folderTarget) {
            hoveredFolderEl = folderTarget;
            hoveredFolderEl.classList.add('ring-2', 'ring-sky-400', 'bg-white/30', 'scale-105');
          }
        }

        const box = ensurePreviewBox();
        if (hoveredFolderEl) {
          box.classList.add('hidden');
          item.classList.remove('ring-2', 'ring-rose-400/80');
        } else {
          box.classList.remove('hidden');
          const rawSlot = this.coordsToGridSlot(currentLeft, currentTop, colsCount, rowsCount);
          const validSlot = resolveValidIconDropSlot(rawSlot.col, rawSlot.row);
          const snapCoords = this.gridSlotToCoords(validSlot.col, validSlot.row);
          box.style.left = `${snapCoords.x}px`;
          box.style.top = `${snapCoords.y}px`;
          item.classList.toggle('ring-2', validSlot.blockedByWidget);
          item.classList.toggle('ring-rose-400/80', validSlot.blockedByWidget);
        }
      };

      const cleanup = (endEvt: PointerEvent) => {
        if (endEvt.pointerId !== pointerId) return;
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', cleanup);
        window.removeEventListener('pointercancel', cleanup);

        if (previewEl) {
          previewEl.remove();
          previewEl = null;
        }

        const dropFolderEl = hoveredFolderEl || (hasMoved ? findHoveredFolderTarget(endEvt.clientX, endEvt.clientY) : null);
        clearHoveredFolder();

        if (hasMoved) {
          this.lastDragEndTime = Date.now();
          item.classList.remove('opacity-90', 'scale-105', 'z-50', 'cursor-grabbing', 'ring-2', 'ring-rose-400/80');
          item.style.transition = '';
          try {
            if (item.hasPointerCapture?.(pointerId)) {
              item.releasePointerCapture(pointerId);
            }
          } catch { /* ignore */ }

          const targetDirPath = dropFolderEl?.dataset?.path;
          if (isDraggableFile && draggedSourcePath && targetDirPath) {
            const moved = filesystem.move(draggedSourcePath, targetDirPath);
            if (moved) {
              delete this.iconPositions[key];
              userCloudSync.updateDesktopState({ iconPositions: { ...this.iconPositions } });
              (window as any).MashFilesUI?.refresh?.();
              (window as any).MashUI?.renderDesktopShortcuts?.();
              return;
            }
          }

          const rawSlot = this.coordsToGridSlot(currentLeft, currentTop, colsCount, rowsCount);
          const resolvedSlot = resolveValidIconDropSlot(rawSlot.col, rawSlot.row);
          const snapPos = this.gridSlotToCoords(resolvedSlot.col, resolvedSlot.row);

          // If another icon occupies this non-widget grid box, swap it into the dragged icon's previous grid box
          const widgetCells = desktopWidgetManager.getOccupiedWidgetCells?.() || new Set<string>();
          if (!resolvedSlot.blockedByWidget && !widgetCells.has(`${origSlot.col},${origSlot.row}`)) {
            const allItems = Array.from(container.querySelectorAll<HTMLElement>('[data-desktop-key]'));
            const occupant = allItems.find((el) => {
              if (el === item) return false;
              const ex = parseFloat(el.style.left) || el.offsetLeft || 0;
              const ey = parseFloat(el.style.top) || el.offsetTop || 0;
              const eSlot = this.coordsToGridSlot(ex, ey, colsCount, rowsCount);
              return eSlot.col === resolvedSlot.col && eSlot.row === resolvedSlot.row;
            });

            if (occupant && occupant.dataset.desktopKey) {
              occupant.style.left = `${origSnapped.x}px`;
              occupant.style.top = `${origSnapped.y}px`;
              this.iconPositions[occupant.dataset.desktopKey] = { x: origSnapped.x, y: origSnapped.y };
            }
          }

          item.style.left = `${snapPos.x}px`;
          item.style.top = `${snapPos.y}px`;
          this.setIconPosition(key, snapPos.x, snapPos.y);
        }
      };

      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', cleanup);
      window.addEventListener('pointercancel', cleanup);
    });
  }

  // --- Quick Create Feature ---
  public promptCreateItem(type: 'folder' | 'txt' | 'md' | 'js') {
    const modal = document.getElementById('desktop-create-file-modal');
    const input = document.getElementById('desktop-create-input') as HTMLInputElement | null;
    const titleEl = document.getElementById('desktop-create-title');
    const iconEl = document.getElementById('desktop-create-icon');
    const typeLabel = document.getElementById('desktop-create-type-label');

    if (!modal || !input) return;

    let defaultName = 'New Folder';
    let icon = 'folder-plus';
    let label = 'Directory';

    if (type === 'txt') {
      defaultName = 'Notes.txt';
      icon = 'file-text';
      label = 'Text Document';
    } else if (type === 'md') {
      defaultName = 'Readme.md';
      icon = 'file-code';
      label = 'Markdown Document';
    } else if (type === 'js') {
      defaultName = 'script.js';
      icon = 'code';
      label = 'JavaScript File';
    }

    if (titleEl) titleEl.innerText = `Create ${label}`;
    if (typeLabel) typeLabel.innerText = `Location: Home/Desktop/`;
    if (iconEl) iconEl.innerHTML = `<i data-lucide="${icon}" class="w-5 h-5 text-sky-400"></i>`;

    input.value = defaultName;
    (input as any)._itemType = type;
    modal.classList.remove('hidden');
    input.focus();
    input.select();

    refreshIcons(modal);
  }

  public submitCreateItem() {
    const modal = document.getElementById('desktop-create-file-modal');
    const input = document.getElementById('desktop-create-input') as HTMLInputElement | null;
    if (!modal || !input) return;

    const name = input.value.trim();
    const type = (input as any)._itemType || 'txt';
    if (!name) return;

    if (type === 'folder') {
      const ok = filesystem.createFolder(`Home/Desktop/${name}`);
      if (!ok) {
        notifications.add("Creation Failed", `Folder ${name} already exists`, 'error');
      }
    } else {
      let starterContent = '';
      let mime = 'text/plain';
      if (type === 'md') {
        starterContent = `# ${name.replace(/\.md$/i, '')}\n\nCreated on ${new Date().toLocaleDateString()}.\n`;
        mime = 'text/markdown';
      } else if (type === 'js') {
        starterContent = `// ${name}\nconsole.log("Hello from MashOS!");\n`;
        mime = 'application/javascript';
      } else {
        starterContent = `MashOS Document\nCreated: ${new Date().toLocaleString()}\n`;
      }

      const ok = filesystem.createFile(`Home/Desktop/${name}`, starterContent, mime);
      if (!ok) {
        notifications.add("Creation Failed", `File ${name} already exists`, 'error');
      }
    }

    modal.classList.add('hidden');
    (window as any).MashUI?.renderDesktopShortcuts();
  }

  public closeCreateFileModal() {
    document.getElementById('desktop-create-file-modal')?.classList.add('hidden');
  }

  // --- Organize Icons Feature ---
  public setSort(mode: 'name' | 'date' | 'type') {
    if (this.sortMode === mode) {
      this.sortOrder = this.sortOrder === 'asc' ? 'desc' : 'asc';
    } else {
      this.sortMode = mode;
      this.sortOrder = 'asc';
    }
    userCloudSync.updateDesktopState({ sortMode: this.sortMode });
    (window as any).MashUI?.renderDesktopShortcuts();
  }

  public autoArrangeGrid() {
    this.sortMode = 'name';
    this.sortOrder = 'asc';
    this.iconPositions = {};
    userCloudSync.updateDesktopState({ sortMode: 'name', iconPositions: {} });
    (window as any).MashUI?.renderDesktopShortcuts();
  }

  public changeIconSize(size: 'small' | 'medium' | 'large') {
    settings.applyIconSize(size);
    (window as any).MashUI?.renderDesktopShortcuts();
  }

  public sortDesktopItems(items: Array<{ name: string; node: VNode; fullPath: string }>): Array<{ name: string; node: VNode; fullPath: string }> {
    const list = [...items];
    const order = this.sortOrder === 'asc' ? 1 : -1;

    list.sort((a, b) => {
      if (this.sortMode === 'type') {
        // Folders first, then by extension
        if (a.node.type !== b.node.type) {
          return a.node.type === 'dir' ? -1 : 1;
        }
        const extA = a.name.split('.').pop() || '';
        const extB = b.name.split('.').pop() || '';
        return extA.localeCompare(extB) * order;
      } else if (this.sortMode === 'date') {
        const timeA = a.node.modified || a.node.created || 0;
        const timeB = b.node.modified || b.node.created || 0;
        return (timeA - timeB) * order;
      } else {
        return a.name.localeCompare(b.name) * order;
      }
    });

    return list;
  }

  // --- Dynamic Wallpaper Customization ---
  public openWallpaperModal() {
    const modal = document.getElementById('desktop-wallpaper-modal');
    if (!modal) return;
    this.renderWallpaperPresetGrid();
    modal.classList.remove('hidden');
    refreshIcons(modal);
  }

  public closeWallpaperModal() {
    document.getElementById('desktop-wallpaper-modal')?.classList.add('hidden');
  }

  public setWallpaperCategory(cat: string) {
    this.wallpaperCategory = cat;
    this.renderWallpaperPresetGrid();
  }

  public renderWallpaperCategoryChips() {
    const chipsEl = document.getElementById('wallpaper-category-chips');
    if (!chipsEl) return;

    const categories = [
      { id: 'all', label: `All (${this.wallpaperPresets.length})` },
      { id: 'Abstract & 3D', label: 'Abstract & 3D' },
      { id: 'Nature & Landscapes', label: 'Nature & Landscapes' },
      { id: 'Space & Cosmos', label: 'Space & Cosmos' },
      { id: 'Cyberpunk & City', label: 'Cyberpunk & City' },
      { id: 'Minimal & Clean', label: 'Minimal & Clean' }
    ];

    chipsEl.innerHTML = categories.map(c => `
      <button data-cat="${escapeHTML(c.id)}" onclick="window.DesktopMgr.setWallpaperCategory(this.dataset.cat)"
        class="px-2.5 py-1 rounded-xl text-[11px] font-medium transition cursor-pointer shrink-0 ${
          this.wallpaperCategory === c.id
            ? 'bg-sky-500 text-slate-950 font-bold shadow-xs'
            : 'bg-white/10 hover:bg-white/20 text-gray-300'
        }">
        ${escapeHTML(c.label)}
      </button>
    `).join('');
  }

  public renderWallpaperPresetGrid() {
    this.renderWallpaperCategoryChips();
    const grid = document.getElementById('wallpaper-preset-grid');
    if (!grid) return;

    const currentUrl = settings.wallpaper;
    const filteredPresets = this.wallpaperCategory === 'all'
      ? this.wallpaperPresets
      : this.wallpaperPresets.filter(p => p.category === this.wallpaperCategory);

    grid.innerHTML = filteredPresets.map(preset => {
      const isSelected = currentUrl === preset.fullUrl;
      return `
        <div data-preset-id="${escapeHTML(preset.id)}" onclick="window.DesktopMgr.applyPresetWallpaper(this.dataset.presetId)"
          class="relative rounded-2xl overflow-hidden cursor-pointer group border-2 transition shadow-md ${
            isSelected ? 'border-sky-400 ring-2 ring-sky-400/50' : 'border-white/10 hover:border-white/30'
          }">
          <div class="h-28 w-full bg-slate-800 overflow-hidden">
            <img src="${escapeHTML(preset.thumbUrl)}" alt="${escapeHTML(preset.name)}" class="w-full h-full object-cover transition duration-300 group-hover:scale-105" loading="lazy" />
          </div>
          <div class="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-transparent flex flex-col justify-end p-2.5">
            <div class="text-xs font-bold text-white leading-tight truncate">${escapeHTML(preset.name)}</div>
            <div class="text-[10px] text-gray-300 truncate">${escapeHTML(preset.category)}</div>
          </div>
          ${isSelected ? `
            <div class="absolute top-2 right-2 w-5 h-5 rounded-full bg-sky-500 text-slate-950 flex items-center justify-center shadow-lg font-bold text-xs">
              ✓
            </div>
          ` : ''}
        </div>
      `;
    }).join('');
  }

  public applyPresetWallpaper(presetId: string) {
    const found = this.wallpaperPresets.find(p => p.id === presetId);
    if (!found) return;
    settings.applyWallpaper(found.fullUrl);
    this.renderWallpaperPresetGrid();
  }

  public applyCustomWallpaperInput() {
    const input = document.getElementById('custom-wallpaper-url-input') as HTMLInputElement | null;
    if (!input) return;
    const url = input.value.trim();
    if (!url) return;
    if (!isSafeImageUrl(url)) {
      notifications.add("Invalid Image URL", "Please enter a valid http(s) or raster image URL.", 'error');
      return;
    }

    // Test image loading
    const img = new Image();
    img.onload = () => {
      settings.applyWallpaper(url);
      input.value = '';
      this.closeWallpaperModal();
    };
    img.onerror = () => {
      notifications.add("Invalid Image URL", "Could not load image from provided link", 'error');
    };
    img.src = url;
  }

  public cycleRandomWallpaper() {
    const current = settings.wallpaper;
    const others = this.wallpaperPresets.filter(p => p.fullUrl !== current);
    const chosen = others[Math.floor(Math.random() * others.length)] || this.wallpaperPresets[0];
    settings.applyWallpaper(chosen.fullUrl);
  }

  // --- Modal Injection ---
  private ensureModalsExist() {
    // 1. Wallpaper Modal
    if (!document.getElementById('desktop-wallpaper-modal')) {
      const modal = document.createElement('div');
      modal.id = 'desktop-wallpaper-modal';
      modal.className = 'hidden fixed inset-0 z-[4000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4';
      modal.innerHTML = `
        <div class="w-full max-w-3xl max-h-[85vh] flex flex-col glass-dark text-white rounded-3xl shadow-2xl border border-white/20 p-5 space-y-3.5 animate-pop select-none">
          <div class="flex items-center justify-between border-b border-white/10 pb-3 shrink-0">
            <div class="flex items-center space-x-2.5">
              <div class="w-8 h-8 rounded-xl bg-pink-500/20 text-pink-400 flex items-center justify-center">
                <i data-lucide="image" class="w-4 h-4"></i>
              </div>
              <div>
                <h3 class="font-bold text-sm">Personalize Wallpaper</h3>
                <p class="text-[11px] text-gray-400">Choose from ${this.wallpaperPresets.length} curated HD presets or enter a custom link</p>
              </div>
            </div>
            <button onclick="window.DesktopMgr.closeWallpaperModal()" class="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-300 hover:text-white transition cursor-pointer">
              ✕
            </button>
          </div>

          <!-- Category Filter Tabs -->
          <div class="flex items-center gap-1.5 overflow-x-auto pb-1 shrink-0" id="wallpaper-category-chips"></div>

          <!-- Presets Grid Container -->
          <div class="flex-1 overflow-y-auto max-h-[50vh] pr-1">
            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3" id="wallpaper-preset-grid"></div>
          </div>

          <!-- Custom URL Section -->
          <div class="pt-3 border-t border-white/10 space-y-1.5 shrink-0">
            <label class="text-xs font-semibold text-gray-300 block">Use Custom Web Wallpaper</label>
            <div class="flex items-center space-x-2">
              <input type="url" id="custom-wallpaper-url-input" placeholder="Paste image address (https://...)"
                class="flex-1 h-9 px-3 text-xs bg-white/10 border border-white/15 rounded-xl text-white placeholder-gray-400 outline-none focus:border-sky-400" />
              <button onclick="window.DesktopMgr.applyCustomWallpaperInput()"
                class="h-9 px-4 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer">
                Apply
              </button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    // 2. Create File Modal
    if (!document.getElementById('desktop-create-file-modal')) {
      const modal = document.createElement('div');
      modal.id = 'desktop-create-file-modal';
      modal.className = 'hidden fixed inset-0 z-[4000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4';
      modal.innerHTML = `
        <div class="w-full max-w-sm glass-dark text-white rounded-3xl shadow-2xl border border-white/20 p-5 space-y-4 animate-pop select-none">
          <div class="flex items-center space-x-3 border-b border-white/10 pb-3">
            <div class="w-9 h-9 rounded-xl bg-sky-500/20 flex items-center justify-center shrink-0" id="desktop-create-icon">
              <i data-lucide="file-plus" class="w-5 h-5 text-sky-400"></i>
            </div>
            <div>
              <h3 class="font-bold text-sm" id="desktop-create-title">Create Item</h3>
              <p class="text-[10px] text-gray-400" id="desktop-create-type-label">Location: Home/Desktop/</p>
            </div>
          </div>

          <form onsubmit="event.preventDefault(); window.DesktopMgr.submitCreateItem();" class="space-y-3">
            <div>
              <label class="text-xs text-gray-300 block mb-1">Item Name</label>
              <input type="text" id="desktop-create-input" required
                class="w-full h-9 px-3 text-xs bg-white/10 border border-white/15 rounded-xl text-white outline-none focus:border-sky-400" />
            </div>
            <div class="flex items-center justify-end space-x-2 pt-1">
              <button type="button" onclick="window.DesktopMgr.closeCreateFileModal()"
                class="px-3.5 py-1.5 rounded-xl text-xs text-gray-400 hover:text-white hover:bg-white/10 transition cursor-pointer">
                Cancel
              </button>
              <button type="submit"
                class="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer">
                Create
              </button>
            </div>
          </form>
        </div>
      `;
      document.body.appendChild(modal);
    }

    // 3. Customize App Icon & Background Color Modal
    if (!document.getElementById('mash-app-icon-modal')) {
      const modal = document.createElement('div');
      modal.id = 'mash-app-icon-modal';
      modal.className = 'hidden fixed inset-0 z-[5600] bg-black/65 backdrop-blur-sm flex items-center justify-center p-4';
      modal.addEventListener('click', (e) => {
        if (e.target === modal) this.closeCustomizeIconModal();
      });
      modal.innerHTML = `
        <div class="w-full max-w-md glass-dark text-white rounded-3xl shadow-2xl border border-white/20 p-5 space-y-4 animate-pop select-none">
          <div class="flex items-center justify-between border-b border-white/10 pb-3">
            <div class="flex items-center space-x-2.5 min-w-0">
              <div class="w-8 h-8 rounded-xl bg-violet-500/20 text-violet-300 flex items-center justify-center shrink-0">
                <i data-lucide="palette" class="w-4 h-4"></i>
              </div>
              <div class="min-w-0">
                <h3 class="font-bold text-sm truncate">Customize App Icon</h3>
                <p class="text-[11px] text-gray-400 truncate" id="custom-icon-app-title">Application</p>
              </div>
            </div>
            <button type="button" onclick="window.DesktopMgr.closeCustomizeIconModal()"
              class="w-7 h-7 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-300 hover:text-white transition cursor-pointer">
              ✕
            </button>
          </div>

          <!-- Live Preview -->
          <div class="p-3.5 rounded-2xl bg-white/5 border border-white/10 flex items-center space-x-4">
            <div id="custom-icon-preview-box" class="w-16 h-16 rounded-2xl bg-blue-600/90 flex items-center justify-center text-white shadow-xl border border-white/25"></div>
            <div class="min-w-0 flex-1 space-y-1">
              <div class="text-xs font-semibold text-white">Live Shortcut Preview</div>
              <div class="text-[11px] text-gray-400">Applies across Desktop, Start Menu, Dock, and Spotlight</div>
              <div class="text-[10px] font-mono text-sky-300 truncate" id="custom-icon-bg-label">Cobalt Blue</div>
            </div>
          </div>

          <!-- Icon Picker -->
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <label class="text-xs font-semibold text-gray-200">Choose Icon <span class="text-[10px] text-gray-400 font-normal">(${ICON_GALLERY_CHOICES.length} icons)</span></label>
              <input type="text" id="custom-icon-search" placeholder="Search icons (music, code, shield...)"
                oninput="window.DesktopMgr.filterCustomizeIcons(this.value)"
                class="w-48 h-7 px-2.5 text-[11px] bg-white/10 border border-white/15 rounded-lg text-white placeholder-gray-400 outline-none focus:border-sky-400" />
            </div>
            <div id="custom-icon-picker-grid" class="grid grid-cols-8 gap-1.5 max-h-48 overflow-y-auto pr-1"></div>
          </div>

          <!-- Background Color Picker -->
          <div class="space-y-2">
            <div class="flex items-center justify-between gap-2">
              <label class="text-xs font-semibold text-gray-200">Icon Background Color</label>
              <label class="flex items-center space-x-1.5 px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 border border-white/15 cursor-pointer text-[11px] font-medium text-gray-200">
                <input type="color" id="custom-icon-bg-color" value="#2563eb"
                  oninput="window.DesktopMgr.selectCustomBg(this.value)"
                  class="w-4 h-4 rounded cursor-pointer border-0 bg-transparent p-0" />
                <span>Custom Color</span>
              </label>
            </div>
            <div id="custom-bg-picker-grid" class="grid grid-cols-6 gap-2"></div>
          </div>

          <!-- Footer Actions -->
          <div class="pt-2 border-t border-white/10 flex items-center justify-between gap-2">
            <button type="button" onclick="window.DesktopMgr.resetCustomizeIconModal()"
              class="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-[11px] font-semibold text-gray-300 transition cursor-pointer">
              Reset Default
            </button>
            <div class="flex items-center space-x-2">
              <button type="button" onclick="window.DesktopMgr.closeCustomizeIconModal()"
                class="px-3.5 py-1.5 rounded-xl text-xs text-gray-300 hover:text-white hover:bg-white/10 transition cursor-pointer">
                Cancel
              </button>
              <button type="button" onclick="window.DesktopMgr.saveCustomizeIconModal()"
                class="px-4 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-semibold shadow-xs transition cursor-pointer">
                Save
              </button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }
  }

  // --- Widgets ---
  public renderDesktopWidgets() {
    desktopWidgetManager.init();
  }
}

export const desktopManager = new DesktopManager();
(window as any).DesktopMgr = desktopManager;
