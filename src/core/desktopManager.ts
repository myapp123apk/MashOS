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

  public getHiddenDesktopShortcuts(): string[] {
    return [...(userCloudSync.getDesktopState().hiddenDesktopShortcuts || [])];
  }

  public getHiddenStartApps(): string[] {
    return [...(userCloudSync.getDesktopState().hiddenStartApps || [])];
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
      (window as any).MashUI?.renderDesktopShortcuts?.();
      (window as any).MashUI?.renderStartMenu?.();
    });
  }

  private contextListenersBound = false;

  private setupDesktopContextMenu() {
    if (this.contextListenersBound) return;
    this.contextListenersBound = true;

    // Close desktop and item context menus when clicking outside
    document.addEventListener('click', (e) => {
      const menu = document.getElementById('desktop-right-click-menu');
      if (menu && !menu.contains(e.target as Node)) {
        menu.classList.add('hidden');
      }
      const itemMenu = document.getElementById('mash-item-context-menu');
      if (itemMenu && !itemMenu.contains(e.target as Node)) {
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

    const currentIconSize = settings.iconSize;

    menu.innerHTML = `
      <!-- Header -->
      <div class="px-3 py-1.5 text-[10px] font-bold text-gray-400 uppercase tracking-wider border-b border-white/10 flex items-center justify-between mb-1">
        <span>Desktop</span>
        <span class="text-sky-400 font-mono">OS 1.8.0</span>
      </div>

      <!-- Quick Create Section -->
      <div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Create New</div>
      <button onclick="window.DesktopMgr.promptCreateItem('folder'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="folder-plus" class="w-4 h-4 text-amber-400"></i>
        <span>New Folder</span>
      </button>
      <button onclick="window.DesktopMgr.promptCreateItem('txt'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="file-text" class="w-4 h-4 text-sky-400"></i>
        <span>Text Document (.txt)</span>
      </button>
      <button onclick="window.DesktopMgr.promptCreateItem('md'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="file-code" class="w-4 h-4 text-emerald-400"></i>
        <span>Markdown Note (.md)</span>
      </button>
      <button onclick="window.DesktopMgr.promptCreateItem('js'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="code" class="w-4 h-4 text-yellow-400"></i>
        <span>JavaScript File (.js)</span>
      </button>

      <!-- Organize & View Section -->
      <div class="my-1 border-t border-white/10"></div>
      <div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Organize Icons</div>

      <div class="px-3 py-1 flex items-center justify-between space-x-1">
        <button onclick="window.DesktopMgr.setSort('name'); window.DesktopMgr.hideContextMenu();"
          class="flex-1 py-1 px-1.5 rounded-lg text-[10px] font-medium text-center transition cursor-pointer ${this.sortMode === 'name' ? 'bg-sky-600 text-white font-bold' : 'bg-white/5 hover:bg-white/15 text-gray-300'}">
          Name
        </button>
        <button onclick="window.DesktopMgr.setSort('type'); window.DesktopMgr.hideContextMenu();"
          class="flex-1 py-1 px-1.5 rounded-lg text-[10px] font-medium text-center transition cursor-pointer ${this.sortMode === 'type' ? 'bg-sky-600 text-white font-bold' : 'bg-white/5 hover:bg-white/15 text-gray-300'}">
          Type
        </button>
        <button onclick="window.DesktopMgr.setSort('date'); window.DesktopMgr.hideContextMenu();"
          class="flex-1 py-1 px-1.5 rounded-lg text-[10px] font-medium text-center transition cursor-pointer ${this.sortMode === 'date' ? 'bg-sky-600 text-white font-bold' : 'bg-white/5 hover:bg-white/15 text-gray-300'}">
          Date
        </button>
      </div>

      <button onclick="window.DesktopMgr.autoArrangeGrid(); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center justify-between transition cursor-pointer">
        <div class="flex items-center space-x-2.5">
          <i data-lucide="layout-grid" class="w-4 h-4 text-purple-400"></i>
          <span>Auto-Arrange Grid</span>
        </div>
        <span class="text-[10px] text-emerald-400 font-semibold">Grid Aligned ✓</span>
      </button>

      <!-- Icon Size Selector -->
      <div class="px-3.5 py-1.5 flex items-center justify-between text-[11px] text-gray-300">
        <span>Icon Size:</span>
        <div class="flex items-center space-x-1">
          <button onclick="window.DesktopMgr.changeIconSize('small'); window.DesktopMgr.hideContextMenu();"
            class="px-2 py-0.5 rounded text-[10px] transition cursor-pointer ${currentIconSize === 'small' ? 'bg-blue-600 text-white font-bold' : 'bg-white/5 hover:bg-white/10 text-gray-400'}">S</button>
          <button onclick="window.DesktopMgr.changeIconSize('medium'); window.DesktopMgr.hideContextMenu();"
            class="px-2 py-0.5 rounded text-[10px] transition cursor-pointer ${currentIconSize === 'medium' ? 'bg-blue-600 text-white font-bold' : 'bg-white/5 hover:bg-white/10 text-gray-400'}">M</button>
          <button onclick="window.DesktopMgr.changeIconSize('large'); window.DesktopMgr.hideContextMenu();"
            class="px-2 py-0.5 rounded text-[10px] transition cursor-pointer ${currentIconSize === 'large' ? 'bg-blue-600 text-white font-bold' : 'bg-white/5 hover:bg-white/10 text-gray-400'}">L</button>
        </div>
      </div>

      <!-- Wallpaper & Personalization -->
      <div class="my-1 border-t border-white/10"></div>
      <div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">Wallpaper Settings</div>

      <button onclick="window.DesktopMgr.openWallpaperModal(); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center justify-between transition cursor-pointer">
        <div class="flex items-center space-x-2.5">
          <i data-lucide="image" class="w-4 h-4 text-pink-400"></i>
          <span>Wallpaper Gallery</span>
        </div>
        <span class="text-[10px] text-pink-400 font-mono">${this.wallpaperPresets.length} Presets</span>
      </button>

      <button onclick="window.DesktopMgr.cycleRandomWallpaper(); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="shuffle" class="w-4 h-4 text-cyan-400"></i>
        <span>Random Wallpaper</span>
      </button>

      <!-- Desktop Widgets Section -->
      <div class="my-1 border-t border-white/10"></div>
      <div class="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider flex items-center justify-between">
        <span>Desktop Widgets</span>
        <button onclick="window.DesktopWidgetMgr.openWidgetGallery(${x}, ${y}); window.DesktopMgr.hideContextMenu();"
          class="text-sky-400 hover:underline cursor-pointer text-[9px] uppercase font-bold">Gallery</button>
      </div>

      <button onclick="window.DesktopWidgetMgr.openWidgetGallery(${x}, ${y}); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center justify-between transition cursor-pointer text-purple-300 font-medium">
        <div class="flex items-center space-x-2.5">
          <i data-lucide="layout-grid" class="w-4 h-4 text-purple-400"></i>
          <span>Add Widgets...</span>
        </div>
        <span class="text-[10px] text-purple-400 font-mono">6 Available</span>
      </button>

      <div class="grid grid-cols-2 gap-1 px-2.5 py-1">
        <button onclick="window.DesktopWidgetMgr.addWidget('analog_clock', ${x}, ${y}); window.DesktopMgr.hideContextMenu();"
          class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1 cursor-pointer">
          <span>🕒</span><span>Analog Clock</span>
        </button>
        <button onclick="window.DesktopWidgetMgr.addWidget('digital_clock', ${x}, ${y}); window.DesktopMgr.hideContextMenu();"
          class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1 cursor-pointer">
          <span>⏰</span><span>Digital Clock</span>
        </button>
        <button onclick="window.DesktopWidgetMgr.addWidget('weather', ${x}, ${y}); window.DesktopMgr.hideContextMenu();"
          class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1 cursor-pointer">
          <span>☀️</span><span>Live Weather</span>
        </button>
        <button onclick="window.DesktopWidgetMgr.addWidget('sticky_note', ${x}, ${y}); window.DesktopMgr.hideContextMenu();"
          class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1 cursor-pointer">
          <span>📝</span><span>Sticky Note</span>
        </button>
        <button onclick="window.DesktopWidgetMgr.addWidget('contact', ${x}, ${y}); window.DesktopMgr.hideContextMenu();"
          class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1 cursor-pointer">
          <span>👤</span><span>Quick Contact</span>
        </button>
        <button onclick="window.DesktopWidgetMgr.addWidget('calendar', ${x}, ${y}); window.DesktopMgr.hideContextMenu();"
          class="px-2 py-1.5 bg-white/5 hover:bg-white/15 rounded-xl text-[10px] text-left transition truncate flex items-center space-x-1 cursor-pointer">
          <span>📅</span><span>Calendar</span>
        </button>
      </div>

      <!-- System Quick Access -->
      <div class="my-1 border-t border-white/10"></div>
      <button onclick="window.MashCore.apps.open('terminal'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="terminal" class="w-4 h-4 text-emerald-400"></i>
        <span>Open Terminal Here</span>
      </button>
      <button onclick="window.filesystem.currentPath='Home/Desktop'; window.MashCore.apps.open('files'); window.MashFilesUI.refresh(); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="folder" class="w-4 h-4 text-amber-400"></i>
        <span>Open in File Manager</span>
      </button>
      <button onclick="window.MashCore.apps.open('taskmanager'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="activity" class="w-4 h-4 text-rose-400"></i>
        <span>Task Manager</span>
      </button>
      <button onclick="window.MashCore.apps.open('stickynotes'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="sticky-note" class="w-4 h-4 text-amber-300"></i>
        <span>New Sticky Note</span>
      </button>
      <button onclick="window.MashCore.apps.open('screenshot'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="camera" class="w-4 h-4 text-sky-400"></i>
        <span>Take Screenshot</span>
      </button>
      <button onclick="window.MashCore.apps.open('paint'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="palette" class="w-4 h-4 text-pink-400"></i>
        <span>Paint & Sketch Studio</span>
      </button>
      <button onclick="window.MashCore.apps.open('racer'); window.DesktopMgr.hideContextMenu();"
        class="w-full text-left px-3.5 py-1.5 hover:bg-white/15 flex items-center space-x-2.5 transition cursor-pointer">
        <i data-lucide="gauge" class="w-4 h-4 text-amber-400"></i>
        <span>3D Speed Racer</span>
      </button>
    `;

    // Display menu first so true geometry can be measured
    menu.classList.remove('hidden');
    refreshIcons(menu);

    // Position menu securely within viewport bounds: sprout UPWARDS if near bottom of webpage!
    const menuWidth = menu.offsetWidth || 256;
    const menuHeight = menu.offsetHeight || 420;

    let posX = x;
    let posY = y;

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

  public hideContextMenu() {
    const menu = document.getElementById('desktop-right-click-menu');
    if (menu) menu.classList.add('hidden');
  }

  // --- ITEM CONTEXT MENU FOR APPS & FILES (LONG-PRESS & RIGHT-CLICK) ---
  public showItemContextMenu(x: number, y: number, type: 'app' | 'file', targetIdOrPath: string) {
    this.hideContextMenu();
    this.hideItemContextMenu();
    document.getElementById('start-menu')?.classList.add('hidden');
    document.getElementById('notification-panel')?.classList.add('hidden');
    document.getElementById('quick-settings-panel')?.classList.add('hidden');
    document.getElementById('files-context-menu')?.classList.add('hidden');

    let menu = document.getElementById('mash-item-context-menu');
    if (!menu) {
      menu = document.createElement('div');
      menu.id = 'mash-item-context-menu';
      menu.className = 'fixed z-[3500] w-60 glass-dark text-white rounded-2xl shadow-2xl border border-white/20 py-2 text-xs select-none backdrop-blur-2xl animate-pop';
      menu.addEventListener('click', (e) => {
        const btn = (e.target as HTMLElement | null)?.closest('button[data-item-action]') as HTMLElement | null;
        if (!btn) return;
        const action = btn.dataset.itemAction;
        const target = btn.dataset.itemTarget || '';
        this.hideItemContextMenu();
        if (action === 'open-app') (window as any).MashCore?.apps?.open?.(target);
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

        <button data-item-action="delete-app" data-item-target="${safeTarget}"
          class="w-full text-left px-3.5 py-2 hover:bg-rose-500/20 text-rose-300 flex items-center space-x-2.5 transition cursor-pointer">
          <i data-lucide="trash-2" class="w-4 h-4 text-rose-400"></i>
          <span>Remove from Desktop</span>
        </button>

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
    const name = customApp?.name || appDef?.name || id;

    if (customApp || id.startsWith('custom_') || id.startsWith('app_')) {
      const ok = await osConfirm({
        title: 'Uninstall App',
        message: `Uninstall and remove "${name}" from Start Menu and Desktop?`,
        confirmText: 'Uninstall',
        danger: true
      });
      if (ok) {
        (window as any).InstalledAppsMgr?.deleteApp(id);

        if (core?.apps?.unregister) {
          core.apps.unregister(id);
        } else if (core?.apps?.registry) {
          delete core.apps.registry[id];
        }

        const hiddenDeskList = this.getHiddenDesktopShortcuts();
        if (!hiddenDeskList.includes(id)) {
          hiddenDeskList.push(id);
        }

        const hiddenStartList = this.getHiddenStartApps();
        if (!hiddenStartList.includes(id)) {
          hiddenStartList.push(id);
        }
        userCloudSync.updateDesktopState({
          hiddenDesktopShortcuts: hiddenDeskList,
          hiddenStartApps: hiddenStartList
        });

        (window as any).MashCore?.wm?.close?.(id);
        (window as any).MashUI?.renderDesktopShortcuts?.();
        (window as any).MashUI?.renderStartMenu?.();
        (window as any).MashUI?.renderDock?.();
      }
    } else {
      const ok = await osConfirm({
        title: 'Remove App Shortcut',
        message: `Remove "${name}" from Start Menu and Desktop?`,
        confirmText: 'Remove',
        danger: true
      });
      if (ok) {
        const hiddenStartList = this.getHiddenStartApps();
        if (!hiddenStartList.includes(id)) {
          hiddenStartList.push(id);
        }
        const hiddenDeskList = this.getHiddenDesktopShortcuts();
        if (!hiddenDeskList.includes(id)) {
          hiddenDeskList.push(id);
        }
        userCloudSync.updateDesktopState({
          hiddenDesktopShortcuts: hiddenDeskList,
          hiddenStartApps: hiddenStartList
        });

        if (core?.apps?.unregister) {
          core.apps.unregister(id);
        } else if (core?.apps?.registry) {
          delete core.apps.registry[id];
        }
        (window as any).MashCore?.wm?.close?.(id);

        (window as any).MashUI?.renderDesktopShortcuts?.();
        (window as any).MashUI?.renderStartMenu?.();
        (window as any).MashUI?.renderDock?.();
      }
    }
  }

  // --- UNIVERSAL TOUCH LONG-PRESS LISTENER ---
  private touchTimer: any = null;
  private touchStartX = 0;
  private touchStartY = 0;
  private isLongPressTriggered = false;
  private lastLongPressTime = 0;

  public handleTouchStart(e: TouchEvent, type: 'app' | 'file', targetId: string) {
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
      this.showItemContextMenu(this.touchStartX, this.touchStartY, type, targetId);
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
    if (shortcutsEl) {
      const items = shortcutsEl.querySelectorAll<HTMLElement>('[data-desktop-key]');
      items.forEach((el) => {
        const ix = parseFloat(el.style.left) || el.offsetLeft || 0;
        const iy = parseFloat(el.style.top) || el.offsetTop || 0;
        const slot = this.coordsToGridSlot(ix, iy, metrics.colsCount, metrics.rowsCount);
        occupiedIconCells.add(`${slot.col},${slot.row}`);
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
      occupiedIconCells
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
    const occupiedSlots = new Set<string>();

    // 1. Place icons with saved grid positions, strictly snapping to discrete grid boxes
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
        } else {
          box.classList.remove('hidden');
          const targetSlot = this.coordsToGridSlot(currentLeft, currentTop, colsCount, rowsCount);
          const snapCoords = this.gridSlotToCoords(targetSlot.col, targetSlot.row);
          box.style.left = `${snapCoords.x}px`;
          box.style.top = `${snapCoords.y}px`;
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
          item.classList.remove('opacity-90', 'scale-105', 'z-50', 'cursor-grabbing');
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

          const targetSlot = this.coordsToGridSlot(currentLeft, currentTop, colsCount, rowsCount);
          const snapPos = this.gridSlotToCoords(targetSlot.col, targetSlot.row);

          // If another icon occupies this grid box, swap it into the dragged icon's previous grid box
          const allItems = Array.from(container.querySelectorAll<HTMLElement>('[data-desktop-key]'));
          const occupant = allItems.find((el) => {
            if (el === item) return false;
            const ex = parseFloat(el.style.left) || el.offsetLeft || 0;
            const ey = parseFloat(el.style.top) || el.offsetTop || 0;
            const eSlot = this.coordsToGridSlot(ex, ey, colsCount, rowsCount);
            return eSlot.col === targetSlot.col && eSlot.row === targetSlot.row;
          });

          if (occupant && occupant.dataset.desktopKey) {
            occupant.style.left = `${origSnapped.x}px`;
            occupant.style.top = `${origSnapped.y}px`;
            this.iconPositions[occupant.dataset.desktopKey] = { x: origSnapped.x, y: origSnapped.y };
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
  }

  // --- Widgets ---
  public renderDesktopWidgets() {
    desktopWidgetManager.init();
  }
}

export const desktopManager = new DesktopManager();
(window as any).DesktopMgr = desktopManager;
