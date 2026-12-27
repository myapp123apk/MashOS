// MashOS Makeover Launcher Theme Manager (Windows 11 & macOS Sonoma)
// Full operating system makeover engine functioning like Nova Launcher on Android:
// Transforms the entire desktop shell, taskbar, dock, menus, flyouts, and window aesthetics
// to replicate Windows 11 and macOS with 100% working interactive buttons, widgets, and flyouts.

import { DEFAULT_MASHOS_WALLPAPER, settings } from './settings.ts';
import { filesystem } from './filesystem.ts';
import { weatherService, type WeatherData } from './weatherService.ts';
import { authManager } from './auth.ts';
import { CLOUD_PREFS_EVENT, userCloudSync } from './userCloudSync.ts';
import { escapeHTML, isSafeImageUrl, refreshIcons } from './utils.ts';
import { getVmSandboxOs, isVmSandboxMode, readHostLauncherMode, saveHostLauncherMode } from './vmSandbox.ts';
import { desktopManager } from './desktopManager.ts';
import { appChangeTracker } from './appChangeTracker.ts';

export type LauncherMode = 'default' | 'win11' | 'macos';

export const WIN11_BLOOM_WALLPAPER = "/assets/aistudio/image_dc6b9faf.png";
export const MACOS_SONOMA_WALLPAPER = "/assets/aistudio/enhanced_b4934eff-8825-43a3-98f6-fbc0399a2f9e-image_2026-12-09_175508090_f4e13aec.png";

export const MASHOS_START_MENU_HTML = `
  <div class="flex items-center space-x-3 pb-3 border-b border-white/10 mb-3">
    <div id="start-avatar" class="w-10 h-10 rounded-full bg-gradient-to-tr from-purple-500 to-indigo-600 flex items-center justify-center font-bold text-lg shadow-inner">MO</div>
    <div>
      <h3 id="start-username" class="font-semibold text-sm leading-tight">User Account</h3>
      <p id="start-useremail" class="text-xs text-gray-400">user@mashos.local</p>
    </div>
    <div class="ml-auto flex items-center space-x-1">
      <button onclick="window.MashCore.recovery.shutdown()" title="Shut Down MashOS" class="text-gray-400 hover:text-red-400 p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer">
        <i data-lucide="power" class="w-4 h-4"></i>
      </button>
      <button onclick="window.MashCore.auth.logout()" title="Lock Session" class="text-gray-400 hover:text-amber-400 p-1.5 rounded-lg hover:bg-white/10 transition cursor-pointer">
        <i data-lucide="log-out" class="w-4 h-4"></i>
      </button>
    </div>
  </div>

  <div class="grid grid-cols-2 gap-2 mb-4">
    <div id="start-cloud-box" onclick="window.filesystem.syncToCloud(true)" class="bg-white/5 hover:bg-white/10 p-2.5 rounded-xl border border-white/5 transition flex items-center space-x-3 cursor-pointer" title="Cloud Storage (Click to sync)">
      <div id="start-cloud-icon" class="p-2 bg-emerald-500 text-white rounded-lg"><i data-lucide="cloud" class="w-4 h-4"></i></div>
      <div><div class="text-xs font-medium">Cloud Storage</div><div id="start-cloud-status" class="text-[10px] text-emerald-400">Connected</div></div>
    </div>
    <div onclick="window.MashCore.hardware.connectBluetooth()" class="bg-white/5 hover:bg-white/10 p-2.5 rounded-xl border border-white/5 transition flex items-center space-x-3 cursor-pointer">
      <div id="bt-status-icon" class="p-2 bg-indigo-500 text-white rounded-lg"><i data-lucide="bluetooth" class="w-4 h-4"></i></div>
      <div><div class="text-xs font-medium">Bluetooth</div><div id="bt-status-text" class="text-[10px] text-gray-400">Click to Pair</div></div>
    </div>
  </div>

  <!-- Storage Quota Meter Widget -->
  <div id="start-storage-meter" class="mb-3"></div>

  <!-- Launcher Apps Category Tabs & Grid -->
  <div class="flex items-center justify-between mb-2 px-1">
    <span class="text-xs font-semibold text-gray-400 uppercase tracking-wider">Applications</span>
    <span class="text-[10px] text-blue-400 font-mono">MashOS 1.8.0</span>
  </div>

  <!-- Category Filter Pills -->
  <div class="flex items-center space-x-1 mb-2.5 overflow-x-auto pb-1" id="start-category-filters">
    <button onclick="window.MashUI.setStartFilter('all')" class="start-filter-btn px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white transition cursor-pointer" data-cat="all" data-active="true">All</button>
    <button onclick="window.MashUI.setStartFilter('games')" class="start-filter-btn px-2.5 py-0.5 rounded-full text-[10px] font-medium text-gray-300 hover:text-white hover:bg-white/10 transition cursor-pointer" data-cat="games">🎮 Games</button>
    <button onclick="window.MashUI.setStartFilter('productivity')" class="start-filter-btn px-2.5 py-0.5 rounded-full text-[10px] font-medium text-gray-300 hover:text-white hover:bg-white/10 transition cursor-pointer" data-cat="productivity">Productivity</button>
    <button onclick="window.MashUI.setStartFilter('utilities')" class="start-filter-btn px-2.5 py-0.5 rounded-full text-[10px] font-medium text-gray-300 hover:text-white hover:bg-white/10 transition cursor-pointer" data-cat="utilities">Utilities</button>
  </div>

  <div id="start-apps-grid" class="grid grid-cols-4 gap-3 mb-4 max-h-56 overflow-y-auto pr-1"></div>

  <div class="pt-3 border-t border-white/10 flex justify-between items-center text-xs text-gray-400">
    <div class="flex items-center space-x-2">
      <button onclick="window.MashCore.recovery.shutdown()" class="px-2.5 py-1 bg-red-600/30 hover:bg-red-600/50 text-red-200 border border-red-500/40 rounded-lg flex items-center space-x-1.5 transition cursor-pointer font-medium text-[11px]">
        <i data-lucide="power" class="w-3.5 h-3.5 text-red-400"></i>
        <span>Shut Down</span>
      </button>
      <button onclick="window.MashCore.recovery.restart()" class="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-gray-300 rounded-lg flex items-center space-x-1 transition cursor-pointer text-[11px]">
        <i data-lucide="rotate-cw" class="w-3 h-3"></i>
        <span>Restart</span>
      </button>
      <button onclick="window.MashSpatial3D?.toggleARView(); document.getElementById('start-menu')?.classList.add('hidden');" class="px-2.5 py-1 bg-cyan-600/30 hover:bg-cyan-600/50 text-cyan-200 border border-cyan-500/40 rounded-lg flex items-center space-x-1 transition cursor-pointer text-[11px]" title="Spatial 3D AR Desktop">
        <i data-lucide="box" class="w-3.5 h-3.5 text-cyan-400"></i>
        <span>3D AR</span>
      </button>
    </div>
    <div class="flex items-center space-x-2">
      <button onclick="window.MashCore.apps.open('about'); window.MashUI.toggleStartMenu();" class="hover:text-blue-400 p-1 rounded transition text-[11px] cursor-pointer flex items-center space-x-1">
        <i data-lucide="info" class="w-3.5 h-3.5 text-blue-400"></i>
        <span>About</span>
      </button>
      <button onclick="window.MashCore.recovery.open()" class="hover:text-yellow-400 p-1 rounded transition text-[11px] cursor-pointer">Recovery</button>
    </div>
  </div>
`;

export class LauncherThemeManager {
  public currentMode: LauncherMode = 'default';
  public win11StartView: 'pinned' | 'all' = 'pinned';
  public activeAppName: string = 'Finder';

  private originalTopbarHTML: string = '';
  private originalStartMenuHTML: string = '';
  private originalDockHTML: string = '';
  private win11ClockInterval: any = null;
  private macosClockInterval: any = null;
  private nightLightActive = false;
  private listenersBound = false;
  private weatherUnsub: (() => void) | null = null;
  private calendarDate: Date = new Date();
  private macosWifiEnabled = true;
  private macosWifiNetwork = 'MashOS-5G';

  constructor() {
    this.loadState();
  }

  public loadState() {
    if (isVmSandboxMode()) {
      this.currentMode = getVmSandboxOs();
      return;
    }
    const hostMode = readHostLauncherMode();
    if (hostMode && ['default', 'win11', 'macos'].includes(hostMode)) {
      this.currentMode = hostMode;
      return;
    }
    const saved = userCloudSync.getPreferences().launcherMode as LauncherMode | undefined;
    if (saved && ['default', 'win11', 'macos'].includes(saved)) {
      this.currentMode = saved;
    } else {
      this.currentMode = 'default';
    }
  }

  public init() {
    // Cache original HTML structures on initial boot
    const header = document.querySelector('header');
    const startMenu = document.getElementById('start-menu');
    const dock = document.querySelector('aside');

    if (header && !this.originalTopbarHTML) this.originalTopbarHTML = header.innerHTML;
    if (startMenu && !this.originalStartMenuHTML) this.originalStartMenuHTML = startMenu.innerHTML;
    if (dock && !this.originalDockHTML) this.originalDockHTML = dock.innerHTML;

    // Ensure main MashOS start-menu is in original style
    if (startMenu && this.currentMode === 'default') {
      startMenu.className = "hidden fixed top-11 left-0 w-80 sm:w-96 glass-dark text-white rounded-r-2xl rounded-bl-none rounded-tl-none p-4 shadow-2xl z-50 animate-pop border-r border-b border-white/15";
      if (!startMenu.querySelector('#start-apps-grid')) {
        startMenu.innerHTML = MASHOS_START_MENU_HTML;
      }
    }

    if (this.weatherUnsub) {
      this.weatherUnsub();
      this.weatherUnsub = null;
    }
    this.weatherUnsub = weatherService.subscribe((w) => {
      this.updateWin11WeatherUI(w);
    });

    // Apply saved launcher
    this.applyLauncher(this.currentMode, false);

    if (this.listenersBound) return;
    this.listenersBound = true;
    this.bindLauncherFullNameHoverTooltip();

    // Global click listener to close launcher flyouts when clicking outside
    document.addEventListener('pointerdown', (e) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;

      if (!target.closest('#start-menu') && !target.closest('#start-btn')) {
        document.getElementById('start-menu')?.classList.add('hidden');
      }
      if (!target.closest('#win11-start-menu') && !target.closest('#win11-start-btn')) {
        document.getElementById('win11-start-menu')?.classList.add('hidden');
      }
      if (!target.closest('#win11-widgets-board') && !target.closest('#win11-widgets-btn')) {
        document.getElementById('win11-widgets-board')?.classList.add('hidden');
      }
      if (!target.closest('#win11-action-center') && !target.closest('#win11-action-center-btn')) {
        document.getElementById('win11-action-center')?.classList.add('hidden');
      }
      if (!target.closest('#win11-calendar-flyout') && !target.closest('#win11-clock-btn')) {
        document.getElementById('win11-calendar-flyout')?.classList.add('hidden');
      }
      if (!target.closest('#win11-power-flyout') && !target.closest('#win11-power-btn')) {
        document.getElementById('win11-power-flyout')?.classList.add('hidden');
      }
      if (!target.closest('#macos-control-center') && !target.closest('#macos-cc-btn')) {
        document.getElementById('macos-control-center')?.classList.add('hidden');
      }
      if (!target.closest('.macos-menu-dropdown') && !target.closest('.macos-menu-btn')) {
        document.querySelectorAll('.macos-menu-dropdown').forEach(el => el.classList.add('hidden'));
      }
    });

    window.addEventListener(CLOUD_PREFS_EVENT, () => {
      if (isVmSandboxMode()) return;
      const hostPinned = readHostLauncherMode();
      if (hostPinned && ['default', 'win11', 'macos'].includes(hostPinned)) {
        if (hostPinned !== this.currentMode) {
          this.currentMode = hostPinned;
          this.applyLauncher(hostPinned, false);
          window.dispatchEvent(new CustomEvent('mashos_launcher_changed', { detail: { mode: hostPinned } }));
        }
        return;
      }
      const cloudMode = userCloudSync.getPreferences().launcherMode as LauncherMode | undefined;
      if (cloudMode && ['default', 'win11', 'macos'].includes(cloudMode) && cloudMode !== this.currentMode) {
        this.currentMode = cloudMode;
        this.applyLauncher(cloudMode, false);
        window.dispatchEvent(new CustomEvent('mashos_launcher_changed', { detail: { mode: cloudMode } }));
      }
    });

    // Keyboard shortcut for Launchpad & Spotlight
    window.addEventListener('keydown', (e) => {
      if (this.currentMode === 'macos') {
        if (e.key === 'F4') {
          e.preventDefault();
          this.toggleMacOSLaunchpad();
        }
      }
    });
  }

  public setLauncher(mode: LauncherMode) {
    const prevMode = this.currentMode;

    if (!isVmSandboxMode()) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('launcherMode', prevMode);
        appChangeTracker.recordPrefMutation('windowControlStyle', settings.windowControlStyle);
        appChangeTracker.recordPrefMutation('wallpaper', settings.wallpaper);
        appChangeTracker.recordPrefMutation('preservedMashosWallpaper', settings.getPreservedMashosWallpaper());
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('launcherMode');
      }
      if (prevMode === 'default' && mode !== 'default') {
        const curWp = settings.getUserWallpaper();
        if (curWp && curWp !== WIN11_BLOOM_WALLPAPER && curWp !== MACOS_SONOMA_WALLPAPER) {
          settings.savePreservedMashosWallpaper(curWp);
        }
      }
      saveHostLauncherMode(mode);
      userCloudSync.updatePreferences({ launcherMode: mode }, true);
    }

    this.currentMode = mode;
    this.applyLauncher(mode, true);

    window.dispatchEvent(new CustomEvent('mashos_launcher_changed', { detail: { mode } }));
  }

  public applyLauncher(mode: LauncherMode, _notify: boolean = true) {
    if (appChangeTracker.getActiveApp() && this.currentMode !== mode) {
      appChangeTracker.recordPrefMutation('launcherMode', this.currentMode);
      appChangeTracker.recordPrefMutation('windowControlStyle', settings.windowControlStyle);
      appChangeTracker.recordPrefMutation('wallpaper', settings.wallpaper);
      appChangeTracker.recordPrefMutation('preservedMashosWallpaper', settings.getPreservedMashosWallpaper());
    }
    this.currentMode = mode;
    document.body.classList.remove('launcher-default', 'launcher-win11', 'launcher-macos');
    document.body.classList.add(`launcher-${mode}`);

    // Clean up timers and any open flyouts
    if (this.win11ClockInterval) {
      clearInterval(this.win11ClockInterval);
      this.win11ClockInterval = null;
    }
    if (this.macosClockInterval) {
      clearInterval(this.macosClockInterval);
      this.macosClockInterval = null;
    }
    this.closeAllFlyouts();

    if (mode === 'win11') {
      settings.applyWindowControlStyle('windows11', !isVmSandboxMode());
      settings.applyWallpaper(WIN11_BLOOM_WALLPAPER, { syncCloud: false, markOverride: false, updatePreservedMashos: false });
      this.renderWin11Shell();
      this.renderWin11StartMenu();
    } else if (mode === 'macos') {
      settings.applyWindowControlStyle('macos', !isVmSandboxMode());
      settings.applyWallpaper(MACOS_SONOMA_WALLPAPER, { syncCloud: false, markOverride: false, updatePreservedMashos: false });
      this.renderMacOSShell();
      this.renderMacOSDock();
    } else {
      settings.applyWindowControlStyle('macos', !isVmSandboxMode());
      const preserved = isVmSandboxMode() ? DEFAULT_MASHOS_WALLPAPER : settings.getPreservedMashosWallpaper();
      settings.applyWallpaper(preserved, { syncCloud: false, markOverride: false, updatePreservedMashos: false });
      this.restoreDefaultShell();
    }

    setTimeout(() => {
      refreshIcons(document.querySelector('header'));
      refreshIcons(document.querySelector('aside'));
      refreshIcons(document.getElementById('start-menu'));
      refreshIcons(document.getElementById('win11-start-menu'));
      refreshIcons(document.getElementById('win11-widgets-board'));
      refreshIcons(document.getElementById('win11-action-center'));
      refreshIcons(document.getElementById('win11-calendar-flyout'));
      refreshIcons(document.getElementById('macos-control-center'));
      (window as any).MashCore?.wm?.refreshAllWindowControls?.();
      (window as any).MashCore?.wm?.recomputeWorkAreaLayouts?.();
      (window as any).AtlasVoice?.syncInstalledState?.();
      (window as any).AtlasVoice?.refreshLauncherWaves?.();
      this.onWindowsChanged();
    }, 60);
  }

  private hideLauncherHoverTooltip() {
    const tip = document.getElementById('mash-launcher-fullname-tooltip');
    if (tip) tip.classList.add('hidden');
  }

  private bindLauncherFullNameHoverTooltip() {
    if (typeof document === 'undefined') return;

    let activeEl: HTMLElement | null = null;

    const getTooltip = () => {
      let tip = document.getElementById('mash-launcher-fullname-tooltip');
      if (!tip) {
        tip = document.createElement('div');
        tip.id = 'mash-launcher-fullname-tooltip';
        tip.className = 'fixed z-[9995] hidden pointer-events-none px-3 py-1 rounded-xl bg-slate-950/95 text-white text-xs font-semibold border border-white/25 shadow-2xl backdrop-blur-xl whitespace-nowrap';
        document.body.appendChild(tip);
      }
      return tip;
    };

    const positionTooltip = (target: HTMLElement, text: string) => {
      const tip = getTooltip();
      tip.textContent = text;
      tip.classList.remove('hidden');

      const rect = target.getBoundingClientRect();
      const tipW = tip.offsetWidth || 120;
      const tipH = tip.offsetHeight || 28;
      const isDockItem = target.classList.contains('macos-dock-item');

      let left = rect.left + rect.width / 2 - tipW / 2;
      left = Math.max(8, Math.min(window.innerWidth - tipW - 8, left));

      let top: number;
      if (isDockItem) {
        const dockRect = target.closest('#macos-dock')?.getBoundingClientRect();
        top = (dockRect ? dockRect.top : rect.top) - tipH - 42;
      } else {
        top = rect.top - tipH - 8;
        if (top < 8) {
          top = rect.bottom + 8;
        }
      }

      tip.style.left = `${Math.round(left)}px`;
      tip.style.top = `${Math.max(8, Math.round(top))}px`;
    };

    document.addEventListener('mouseover', (e) => {
      const target = (e.target as HTMLElement | null)?.closest('[data-launcher-fullname]') as HTMLElement | null;
      if (!target) return;
      const fullName = target.getAttribute('data-launcher-fullname')?.trim();
      if (!fullName) return;
      activeEl = target;
      positionTooltip(target, fullName);
    });

    document.addEventListener('mouseout', (e) => {
      if (!activeEl) return;
      const related = e.relatedTarget as HTMLElement | null;
      if (related && activeEl.contains(related)) return;
      const nextTarget = related?.closest?.('[data-launcher-fullname]') as HTMLElement | null;
      if (nextTarget === activeEl) return;
      activeEl = null;
      this.hideLauncherHoverTooltip();
    });

    document.addEventListener('pointerdown', () => {
      activeEl = null;
      this.hideLauncherHoverTooltip();
    });
  }

  public closeAllFlyouts() {
    this.hideLauncherHoverTooltip();
    document.getElementById('win11-start-menu')?.classList.add('hidden');
    document.getElementById('win11-widgets-board')?.classList.add('hidden');
    document.getElementById('win11-action-center')?.classList.add('hidden');
    document.getElementById('win11-calendar-flyout')?.classList.add('hidden');
    document.getElementById('win11-power-flyout')?.classList.add('hidden');
    document.getElementById('macos-control-center')?.classList.add('hidden');
    document.getElementById('macos-launchpad-overlay')?.classList.add('hidden');
    document.querySelectorAll('.macos-menu-dropdown').forEach(el => el.classList.add('hidden'));
  }

  public onWindowsChanged() {
    if (this.currentMode === 'win11') {
      this.updateWin11RunningApps();
    } else if (this.currentMode === 'macos') {
      this.updateMacOSDockIndicators();
      this.updateMacOSTopBarAppsAndWorkspaces();
    } else {
      const wm = (window as any).MashCore?.wm;
      wm?.updateWorkspaceIndicators?.();
      wm?.updateTaskbar?.();
    }
  }

  public updateActiveApp(appName: string) {
    this.activeAppName = appName || 'Finder';
    const label = document.getElementById('macos-active-app-name');
    if (label) label.innerText = this.activeAppName;
  }

  // ==========================================
  // WINDOWS 11 IMPLEMENTATION
  // ==========================================

  private renderWin11Shell() {
    const dock = document.querySelector('aside');
    if (dock && dock.id === 'macos-dock') {
      dock.removeAttribute('id');
    }
    const header = document.querySelector('header');
    if (header) {
      header.className = "fixed bottom-0 left-0 right-0 h-12 bg-[#1c1c20]/90 backdrop-blur-3xl border-t border-white/10 z-50 flex items-center justify-between px-3 text-white select-none shadow-[0_-4px_24px_rgba(0,0,0,0.5)]";
      header.innerHTML = `
        <!-- Left: Widgets / Weather Button + Theme-Synced Atlas AI Voice Waves Box -->
        <div class="flex items-center space-x-2 text-xs font-medium text-slate-300">
          <button id="win11-widgets-btn" onclick="window.MashLauncherTheme.toggleWin11Widgets()"
            class="flex items-center space-x-2 px-2.5 py-1.5 rounded-lg hover:bg-white/10 active:scale-95 transition cursor-pointer border border-transparent hover:border-white/10" title="Widgets & Weather">
            <span id="win11-taskbar-weather-icon" class="text-base leading-none">${escapeHTML(weatherService.getCached()?.conditionIcon || '⛅')}</span>
            <div class="text-left leading-tight hidden sm:block">
              <div id="win11-taskbar-weather-temp" class="text-[11px] font-bold text-slate-100">${weatherService.getCached() ? `${Number(weatherService.getCached()!.temperatureF)}°F` : 'Weather'}</div>
              <div id="win11-taskbar-weather-cond" class="text-[9px] text-slate-400">${escapeHTML(weatherService.getCached()?.conditionText || 'Live Feed')}</div>
            </div>
          </button>

          <!-- Atlas AI Voice Horizontal Waves Box (Right of Windows Widgets Button, shown only when ATLAS AI is installed) -->
          <div id="win11-voice-taskbar-wrap" class="${(window as any).MarketSvc?.isInstalled?.('atlas') ? '' : 'hidden '}flex flex-row items-center space-x-1 shrink-0">
            <button id="win11-voice-taskbar-btn"
              onclick="window.AtlasVoice?.handleLauncherVoiceButtonClick?.()"
              oncontextmenu="window.AtlasVoice?.handleLauncherVoiceContextMenu?.(event)"
              class="h-8 px-3 rounded-xl border flex flex-row items-center space-x-2 shrink-0 whitespace-nowrap transition cursor-pointer group relative active:scale-95 shadow-sm"
              style="border-color: rgba(var(--mash-accent-rgb), 0.45); background: linear-gradient(90deg, rgba(var(--mash-accent-rgb), 0.24), rgba(15, 23, 42, 0.72)); color: var(--mash-accent);"
              title="Atlas AI Voice Waves (Click to Start / Stop • Right-click to Turn Off)">
              <canvas id="win11-voice-waves-canvas" width="92" height="20" class="block w-[92px] h-5 shrink-0"></canvas>
              <span id="win11-voice-off-label" class="hidden text-[9px] font-mono font-bold uppercase tracking-wider text-slate-300 shrink-0">Off</span>
              <span id="win11-voice-status-dot" class="w-2 h-2 rounded-full opacity-80 shrink-0" style="background-color: var(--mash-accent);"></span>
            </button>
            <button id="win11-voice-mute-btn" onclick="window.AtlasVoice?.toggleMute?.()"
              class="hidden h-8 w-8 rounded-lg border border-white/15 bg-white/10 hover:bg-white/20 items-center justify-center text-slate-200 transition cursor-pointer shrink-0"
              title="Mute Microphone">
              <i data-lucide="mic" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>

        <!-- Center: Centered Taskbar App Icons -->
        <div class="flex items-center space-x-1 bg-black/25 px-2 py-0.5 rounded-xl border border-white/5 shadow-inner" id="win11-taskbar-center">
          <!-- Windows Start Button -->
          <button onclick="event.stopPropagation(); window.MashLauncherTheme.toggleWin11StartMenu(event)" id="win11-start-btn"
            class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex items-center justify-center transition cursor-pointer group" title="Start (Win)">
            <svg class="w-5 h-5 text-sky-400 group-hover:scale-110 transition-transform drop-shadow" viewBox="0 0 24 24" fill="currentColor">
              <path d="M3 3h8v8H3V3zm10 0h8v8h-8V3zM3 13h8v8H3v-8zm10 0h8v8h-8v-8z"/>
            </svg>
          </button>

          <!-- Windows Search Button -->
          <button onclick="window.MashUI?.openCommandPalette()"
            class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex items-center justify-center text-slate-300 hover:text-white transition cursor-pointer" title="Search">
            <i data-lucide="search" class="w-4 h-4"></i>
          </button>

          <!-- Task View (Desktops & Overview) + Quick Workspace Switcher -->
          <button onclick="window.MashCore?.wm?.toggleOverview?.()"
            class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex items-center justify-center text-slate-300 hover:text-white transition cursor-pointer" title="Task View • Windows & Virtual Desktops">
            <i data-lucide="layout-grid" class="w-4 h-4"></i>
          </button>
          <div id="win11-workspace-selector" class="flex items-center space-x-0.5 px-1 py-0.5 bg-white/5 rounded-lg border border-white/10" title="Virtual Desktops (Ctrl+Alt+1..4)"></div>

          <div class="h-6 w-[1px] bg-white/15 mx-1"></div>

          <!-- Pinned Core Apps -->
          <button data-win11-app="files" onclick="window.MashCore?.apps?.open('files')" class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex flex-col items-center justify-center transition cursor-pointer text-amber-400 group relative" title="File Explorer">
            <i data-lucide="folder" class="w-5 h-5 group-hover:scale-105 transition-transform"></i>
            <span class="win11-app-dot hidden w-3 h-0.5 rounded-full bg-sky-400 absolute bottom-1"></span>
          </button>
          <button data-win11-app="browser" onclick="window.MashCore?.apps?.open('browser')" class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex flex-col items-center justify-center transition cursor-pointer text-blue-400 group relative" title="Wikipedia">
            <i data-lucide="book-open" class="w-5 h-5 group-hover:scale-105 transition-transform"></i>
            <span class="win11-app-dot hidden w-3 h-0.5 rounded-full bg-sky-400 absolute bottom-1"></span>
          </button>
          ${(window as any).MashCore?.apps?.registry?.['codeeditor'] ? `
          <button data-win11-app="codeeditor" onclick="window.MashCore?.apps?.open('codeeditor')" class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex flex-col items-center justify-center transition cursor-pointer text-cyan-400 group relative" title="Visual Studio Code">
            <i data-lucide="code" class="w-5 h-5 group-hover:scale-105 transition-transform"></i>
            <span class="win11-app-dot hidden w-3 h-0.5 rounded-full bg-sky-400 absolute bottom-1"></span>
          </button>` : ''}
          <button data-win11-app="terminal" onclick="window.MashCore?.apps?.open('terminal')" class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex flex-col items-center justify-center transition cursor-pointer text-emerald-400 group relative" title="Windows Terminal">
            <i data-lucide="terminal" class="w-5 h-5 group-hover:scale-105 transition-transform"></i>
            <span class="win11-app-dot hidden w-3 h-0.5 rounded-full bg-sky-400 absolute bottom-1"></span>
          </button>
          ${(window as any).MashCore?.apps?.registry?.['chess'] ? `
          <button data-win11-app="chess" onclick="window.MashCore?.apps?.open('chess')" class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex flex-col items-center justify-center transition cursor-pointer text-amber-200 group relative" title="Chess Master">
            <span class="text-base group-hover:scale-110 transition-transform">♟️</span>
            <span class="win11-app-dot hidden w-3 h-0.5 rounded-full bg-sky-400 absolute bottom-1"></span>
          </button>` : ''}

          <!-- Dynamic Active Windows Container -->
          <div id="win11-running-apps" class="flex items-center space-x-1 pl-1 border-l border-white/10"></div>
        </div>

        <!-- Right: Windows 11 System Tray -->
        <div class="flex items-center space-x-1.5 text-xs font-medium">
          <!-- Hidden Icons Chevron -->
          <button onclick="window.MashCore?.apps?.open('taskmanager')" title="Task Manager" class="hover:bg-white/15 p-1.5 rounded-lg text-slate-300 hover:text-white transition cursor-pointer">
            <i data-lucide="chevron-up" class="w-3.5 h-3.5"></i>
          </button>

          <!-- Quick Settings Pod (Wifi + Audio + Battery) -->
          <button id="win11-action-center-btn" onclick="window.MashLauncherTheme.toggleWin11ActionCenter()"
            class="flex items-center space-x-2 bg-white/5 hover:bg-white/15 px-2.5 py-1.5 rounded-xl border border-white/10 transition cursor-pointer" title="Internet, Sound & Battery Settings">
            <i data-lucide="wifi" class="w-3.5 h-3.5 text-slate-200"></i>
            <i data-lucide="volume-2" class="w-3.5 h-3.5 text-slate-200"></i>
            <i data-lucide="battery-charging" class="w-3.5 h-3.5 text-emerald-400"></i>
          </button>

          <!-- Clock & Date Pod -->
          <button id="win11-clock-btn" onclick="window.MashLauncherTheme.toggleWin11Calendar()"
            class="text-right px-2 py-1 rounded-xl hover:bg-white/15 transition cursor-pointer leading-tight flex flex-col justify-center border border-transparent hover:border-white/10" title="Calendar & Notifications">
            <span id="win11-clock-time" class="text-xs font-semibold text-slate-100">12:00 PM</span>
            <span id="win11-clock-date" class="text-[9px] text-slate-400 font-mono">1/1/2026</span>
          </button>

          <!-- Notification Bell -->
          <button onclick="window.MashUI?.toggleNotifications()" class="p-2 hover:bg-white/15 rounded-xl text-slate-300 hover:text-white transition cursor-pointer relative" title="Notifications">
            <i data-lucide="bell" class="w-4 h-4"></i>
            <span id="win11-notif-dot" class="hidden absolute top-1 right-1 w-2 h-2 rounded-full bg-blue-500"></span>
          </button>

          <!-- Peek to Desktop Strip -->
          <button onclick="window.MashCore?.wm?.minimizeAll()" class="w-2 h-8 hover:bg-white/30 border-l border-white/20 ml-1 transition cursor-pointer" title="Show Desktop"></button>
        </div>
      `;
    }

    this.ensureWin11FlyoutsInDOM();
    this.updateWin11Clock();
    this.updateWin11WeatherUI(weatherService.getCached());
    if (this.win11ClockInterval) clearInterval(this.win11ClockInterval);
    this.win11ClockInterval = setInterval(() => this.updateWin11Clock(), 1000);
  }

  private updateWin11RunningApps() {
    const wm = (window as any).MashCore?.wm;
    if (!wm) return;

    const wsContainer = document.getElementById('win11-workspace-selector');
    if (wsContainer) {
      wsContainer.innerHTML = [1, 2, 3, 4].map(num => {
        const count = wm.windows.filter((w: any) => w.workspaceId === num).length;
        const active = num === wm.currentWorkspace;
        return `
          <button onclick="window.MashCore.wm.switchWorkspace(${num})"
            title="Desktop ${num}${count > 0 ? ` (${count} open)` : ''}"
            class="px-1.5 py-0.5 rounded text-[10px] font-mono transition cursor-pointer flex items-center space-x-0.5 ${
              active ? 'bg-sky-500 text-white font-bold' : 'text-slate-300 hover:bg-white/10 hover:text-white'
            }">
            <span>${num}</span>
            ${count > 0 ? `<span class="w-1 h-1 rounded-full ${active ? 'bg-white' : 'bg-sky-400'}"></span>` : ''}
          </button>
        `;
      }).join('');
    }

    const visibleWindows = wm.windows.filter((w: any) => w.workspaceId === wm.currentWorkspace);
    const openIds = visibleWindows.map((w: any) => w.id);
    const focusedWin = wm.getFocusedWindow?.();

    document.querySelectorAll<HTMLElement>('[data-win11-app]').forEach((btn) => {
      const appId = btn.getAttribute('data-win11-app') || '';
      const isOpen = openIds.includes(appId);
      const isFocused = focusedWin?.id === appId;
      const dot = btn.querySelector('.win11-app-dot');
      if (dot) dot.classList.toggle('hidden', !isOpen);
      btn.classList.toggle('bg-white/15', isFocused);
      btn.classList.toggle('bg-white/5', isOpen && !isFocused);
    });

    const container = document.getElementById('win11-running-apps');
    if (!container) return;

    const pinnedIds = ['files', 'browser', 'codeeditor', 'terminal', 'chess'];
    const otherWindows = visibleWindows.filter((w: any) => !pinnedIds.includes(w.id));

    container.innerHTML = otherWindows.map((w: any) => {
      const isHidden = w.el.classList.contains('hidden');
      const isFocused = !isHidden && focusedWin?.id === w.id;
      return `
        <button onclick="window.MashCore.wm.focus('${w.id}')"
          class="w-10 h-10 rounded-lg hover:bg-white/15 active:scale-95 flex flex-col items-center justify-center transition cursor-pointer relative group ${isHidden ? 'opacity-50' : isFocused ? 'bg-white/20 shadow-xs' : 'bg-white/10 shadow-xs'}" title="${escapeHTML(w.name)}">
          <i data-lucide="${w.icon}" class="w-4 h-4 text-blue-400"></i>
          <span class="w-3 h-0.5 rounded-full ${isFocused ? 'bg-sky-300' : 'bg-sky-400/70'} mt-1"></span>
        </button>
      `;
    }).join('');

    refreshIcons(container);
  }

  public renderWin11StartMenu() {
    let startMenu = document.getElementById('win11-start-menu');
    if (!startMenu) {
      startMenu = document.createElement('div');
      startMenu.id = 'win11-start-menu';
      document.body.appendChild(startMenu);
    }

    startMenu.className = "hidden fixed bottom-14 left-1/2 -translate-x-1/2 w-[590px] max-w-[calc(100vw-1.5rem)] h-[620px] bg-[#1f1f23]/96 backdrop-blur-3xl text-white rounded-2xl p-6 shadow-2xl z-50 animate-pop border border-white/15 flex flex-col overflow-hidden";

    // Pinned Apps Definition (only show installed apps)
    const pinnedApps = [
      { id: 'market', name: 'Market', icon: 'shopping-bag', bg: 'bg-sky-600' },
      { id: 'browser', name: 'Wikipedia', icon: 'book-open', bg: 'bg-gradient-to-tr from-slate-600 to-slate-800' },
      { id: 'docs', name: 'Word Docs', icon: 'file-text', bg: 'bg-blue-700' },
      { id: 'spreadsheets', name: 'Excel Sheets', icon: 'table', bg: 'bg-emerald-600' },
      { id: 'slides', name: 'PowerPoint', icon: 'presentation', bg: 'bg-rose-600' },
      { id: 'files', name: 'File Explorer', icon: 'folder-open', bg: 'bg-amber-500' },
      { id: 'codeeditor', name: 'VS Code', icon: 'code', bg: 'bg-sky-600' },
      { id: 'imageeditor', name: 'Editor', icon: 'image-plus', bg: 'bg-pink-600' },
      { id: 'converter', name: 'Converter', icon: 'repeat', bg: 'bg-emerald-600' },
      { id: 'board', name: 'Board', icon: 'pen-tool', bg: 'bg-amber-600' },
      { id: 'terminal', name: 'Terminal', icon: 'terminal', bg: 'bg-slate-800' },
      { id: 'maps', name: 'Maps', icon: 'map', bg: 'bg-teal-600' },
      { id: 'atlas', name: 'Copilot AI', icon: 'sparkles', bg: 'bg-gradient-to-tr from-indigo-500 via-purple-500 to-pink-500' },
      { id: 'chat', name: 'Teams Chat', icon: 'message-square', bg: 'bg-indigo-600' },
      { id: 'calculator', name: 'Calculator', icon: 'calculator', bg: 'bg-slate-700' },
      { id: 'paint', name: 'Paint Studio', icon: 'palette', bg: 'bg-violet-600' },
      { id: 'clock', name: 'Clock & Timer', icon: 'clock', bg: 'bg-blue-600' },
      { id: 'stickynotes', name: 'Sticky Notes', icon: 'sticky-note', bg: 'bg-amber-400 text-amber-950' },
      { id: 'chess', name: 'Chess Master', icon: 'crown', bg: 'bg-stone-700' },
      { id: 'racer', name: 'Speed Racer', icon: 'gauge', bg: 'bg-red-600' },
      { id: 'carrom', name: 'Royal Carrom', icon: 'target', bg: 'bg-amber-700' },
      { id: 'automate', name: 'Automate', icon: 'workflow', bg: 'bg-sky-600' },
      { id: 'wireless', name: 'Wireless', icon: 'wifi', bg: 'bg-cyan-600' },
      { id: 'develop', name: 'Develop', icon: 'lightbulb', bg: 'bg-amber-500 text-amber-950' },
      { id: 'virtualos', name: 'Virtual Box', icon: 'layers', bg: 'bg-blue-600' },
      { id: 'marvelcardforge', name: 'Marvel Card Forge', icon: 'shield', bg: 'bg-emerald-600' },
      { id: 'settings', name: 'Settings', icon: 'settings', bg: 'bg-slate-600' }
    ].filter(a => Boolean((window as any).MashCore?.apps?.registry?.[a.id]));

    // Recommended recent files from filesystem
    const recentFiles: Array<{ name: string; path: string; ext: string }> = [];
    try {
      const docDir = filesystem.getNode('Home/Documents');
      if (docDir && docDir.type === 'dir') {
        Object.keys(docDir.children).slice(0, 6).forEach(fn => {
          recentFiles.push({ name: fn, path: `Home/Documents/${fn}`, ext: fn.split('.').pop() || 'file' });
        });
      }
    } catch { /* ignore */ }

    startMenu.innerHTML = `
      <!-- Top Search Box -->
      <div class="relative mb-4">
        <i data-lucide="search" class="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"></i>
        <input type="text" id="win11-start-search" placeholder="Type here to search..."
          oninput="window.MashLauncherTheme.filterWin11StartApps(this.value)"
          class="w-full h-10 bg-black/40 hover:bg-black/50 focus:bg-black/60 pl-10 pr-4 rounded-xl text-xs text-white placeholder-slate-400 border border-white/10 focus:border-sky-500 outline-none transition shadow-inner">
      </div>

      <!-- Start Content Container (Pinned or All Apps) -->
      <div id="win11-start-main-view" class="flex-1 overflow-y-auto pr-1">
        <!-- Pinned Header -->
        <div class="flex items-center justify-between mb-3 px-1">
          <span class="text-xs font-bold text-slate-200">Pinned</span>
          <button onclick="window.MashLauncherTheme.toggleWin11StartView('all')"
            class="px-2.5 py-1 bg-white/10 hover:bg-white/20 rounded-lg text-[11px] font-semibold text-slate-200 hover:text-white transition cursor-pointer flex items-center space-x-1">
            <span>All apps</span>
            <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
          </button>
        </div>

        <!-- Pinned 6-Column Grid -->
        <div id="win11-pinned-grid" class="grid grid-cols-6 gap-2 mb-6">
          ${pinnedApps.map(a => {
            const appearance = desktopManager.getAppAppearance(a.id, a.icon, a.bg);
            const displayName = desktopManager.getCustomLabels()[a.id] || a.name;
            const safeId = escapeHTML(a.id);
            return `
            <button data-app-id="${safeId}" data-launcher-fullname="${escapeHTML(displayName)}" title="${escapeHTML(displayName)}"
              onclick="if(window.DesktopMgr?.wasJustLongPressed()) return; window.MashCore?.apps?.open(this.dataset.appId); window.MashLauncherTheme.toggleWin11StartMenu();"
              oncontextmenu="event.preventDefault(); event.stopPropagation(); window.DesktopMgr?.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.appId, 'start');"
              class="flex flex-col items-center p-2 rounded-xl hover:bg-white/10 active:scale-95 transition cursor-pointer group select-none text-center relative">
              <div class="w-10 h-10 ${escapeHTML(appearance.bgClass)} rounded-xl flex items-center justify-center shadow-md group-hover:scale-105 transition text-white"
                ${appearance.bgStyle ? `style="${escapeHTML(appearance.bgStyle)}"` : ''}>
                <i data-lucide="${escapeHTML(appearance.icon)}" class="w-5 h-5"></i>
              </div>
              <span class="text-[10px] mt-1.5 text-slate-300 group-hover:text-white truncate max-w-[65px] font-medium leading-tight">${escapeHTML(displayName)}</span>
            </button>
          `;
          }).join('')}
        </div>

        <!-- Recommended Section -->
        <div class="border-t border-white/10 pt-4 mb-2">
          <div class="flex items-center justify-between mb-2 px-1">
            <span class="text-xs font-bold text-slate-200">Recommended</span>
            <button onclick="window.MashCore?.apps?.open('files')" class="text-[11px] text-sky-400 hover:underline">More ></button>
          </div>

          <div class="grid grid-cols-2 gap-2">
            ${recentFiles.length > 0 ? recentFiles.map(rf => `
              <div onclick="window.MashFilesUI?.handleDoubleClick('${escapeHTML(rf.path)}'); window.MashLauncherTheme.toggleWin11StartMenu();"
                class="p-2 bg-white/5 hover:bg-white/10 rounded-xl border border-white/5 flex items-center space-x-2.5 cursor-pointer transition group">
                <div class="w-8 h-8 rounded-lg bg-sky-600/30 text-sky-400 flex items-center justify-center shrink-0">
                  <i data-lucide="file-text" class="w-4 h-4"></i>
                </div>
                <div class="truncate">
                  <div class="text-[11px] font-semibold text-slate-200 group-hover:text-white truncate">${escapeHTML(rf.name)}</div>
                  <div class="text-[9px] text-slate-400 font-mono">Recently edited</div>
                </div>
              </div>
            `).join('') : `
              <div class="col-span-2 text-center py-4 text-xs text-slate-400">No recent files in Documents</div>
            `}
          </div>
        </div>
      </div>

      <!-- All Apps View (Hidden initially) -->
      <div id="win11-start-all-view" class="hidden flex-1 overflow-y-auto pr-1">
        <div class="flex items-center space-x-2 mb-3">
          <button onclick="window.MashLauncherTheme.toggleWin11StartView('pinned')"
            class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-semibold text-slate-200 flex items-center space-x-1 cursor-pointer">
            <i data-lucide="chevron-left" class="w-3.5 h-3.5"></i>
            <span>Back</span>
          </button>
          <span class="text-xs font-bold text-white">All Applications (A-Z)</span>
        </div>
        <div id="win11-all-apps-list" class="space-y-1"></div>
      </div>

      <!-- Bottom User Profile & Power Controls Bar -->
      <div class="border-t border-white/10 pt-3 flex items-center justify-between mt-auto shrink-0 select-none">
        ${(() => {
          const inVm = isVmSandboxMode();
          const u = authManager.getCurrentUser();
          const name = inVm ? 'Windows 11 Guest' : (u?.fullname || u?.username || 'MashOS User');
          const emailPart = inVm ? 'Isolated Guest VM • No Account Data' : (u?.email || u?.cleanUsername || 'Signed out');
          const metaText = inVm ? emailPart : (u?.userId ? `${emailPart} • ${u.userId}` : emailPart);
          const avatarHtml = !inVm && u?.photoURL && isSafeImageUrl(u.photoURL)
            ? `<img src="${escapeHTML(u.photoURL)}" class="w-full h-full object-cover rounded-full" alt="User avatar" />`
            : escapeHTML(inVm ? '🪟' : (u?.emoji || (name.slice(0, 2).toUpperCase() || 'MO')));
          return `
            <div class="flex items-center space-x-3 hover:bg-white/10 p-1.5 rounded-xl transition cursor-pointer" onclick="window.MashCore?.apps?.open('settings')">
              <div id="win11-start-avatar" class="w-8 h-8 rounded-full bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center font-bold text-xs text-white shadow-md overflow-hidden">
                ${avatarHtml}
              </div>
              <div class="text-left leading-tight">
                <div id="win11-start-username" class="text-xs font-bold text-white">${escapeHTML(name)}</div>
                <div id="win11-start-useremail" class="text-[10px] text-slate-400 font-mono">${escapeHTML(metaText)}</div>
              </div>
            </div>`;
        })()}

        <!-- Power Button -->
        <div class="relative">
          <button id="win11-power-btn" onclick="window.MashLauncherTheme.toggleWin11PowerFlyout()"
            class="p-2 hover:bg-white/15 rounded-xl text-slate-300 hover:text-rose-400 transition cursor-pointer" title="Power Options">
            <i data-lucide="power" class="w-5 h-5"></i>
          </button>

          <!-- Windows 11 Power Flyout -->
          <div id="win11-power-flyout" class="hidden absolute bottom-full right-0 mb-2 w-48 bg-[#1f1f23] rounded-xl border border-white/15 shadow-2xl p-1.5 text-xs z-50 animate-pop">
            <button onclick="window.MashCore?.auth?.logout(); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-2 hover:bg-white/10 rounded-lg flex items-center space-x-2 text-slate-200 cursor-pointer">
              <i data-lucide="lock" class="w-4 h-4 text-amber-400"></i>
              <span>Lock / Sign Out</span>
            </button>
            <button onclick="window.MashLauncherTheme.sleepScreen(); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-2 hover:bg-white/10 rounded-lg flex items-center space-x-2 text-slate-200 cursor-pointer">
              <i data-lucide="moon" class="w-4 h-4 text-sky-400"></i>
              <span>Sleep</span>
            </button>
            <button onclick="window.MashCore?.recovery?.restart()" class="w-full text-left px-3 py-2 hover:bg-white/10 rounded-lg flex items-center space-x-2 text-slate-200 cursor-pointer">
              <i data-lucide="rotate-cw" class="w-4 h-4 text-emerald-400"></i>
              <span>Restart</span>
            </button>
            <div class="border-t border-white/10 my-1"></div>
            <button onclick="window.MashCore?.recovery?.shutdown()" class="w-full text-left px-3 py-2 hover:bg-rose-600 hover:text-white rounded-lg flex items-center space-x-2 text-rose-300 cursor-pointer">
              <i data-lucide="power" class="w-4 h-4"></i>
              <span>Shut down</span>
            </button>
          </div>
        </div>
      </div>
    `;

    this.populateWin11AllApps();
    refreshIcons(startMenu);
  }

  public toggleWin11StartMenu(e?: Event) {
    if (e) {
      try {
        e.stopPropagation();
        e.preventDefault();
      } catch { /* ignore */ }
    }
    let el = document.getElementById('win11-start-menu');
    if (!el || !document.getElementById('win11-pinned-grid')) {
      this.renderWin11StartMenu();
      el = document.getElementById('win11-start-menu');
    }
    if (!el) return;

    const isHidden = el.classList.contains('hidden');
    this.closeAllFlyouts();
    if (isHidden) {
      el.classList.remove('hidden');
      const search = document.getElementById('win11-start-search') as HTMLInputElement | null;
      if (search) setTimeout(() => search.focus(), 60);
    } else {
      el.classList.add('hidden');
    }
  }

  public toggleWin11StartView(view: 'pinned' | 'all') {
    this.win11StartView = view;
    const mainView = document.getElementById('win11-start-main-view');
    const allView = document.getElementById('win11-start-all-view');
    if (mainView && allView) {
      if (view === 'pinned') {
        mainView.classList.remove('hidden');
        allView.classList.add('hidden');
      } else {
        mainView.classList.add('hidden');
        allView.classList.remove('hidden');
      }
    }
  }

  public filterWin11StartApps(q: string) {
    const query = q.trim().toLowerCase();
    if (!query) {
      this.toggleWin11StartView(this.win11StartView);
      return;
    }

    this.toggleWin11StartView('all');
    const container = document.getElementById('win11-all-apps-list');
    if (!container) return;

    const core = (window as any).MashCore;
    const all = Object.values(core?.apps?.registry || {}) as any[];
    const filtered = all.filter(a => a.name.toLowerCase().includes(query) || a.id.toLowerCase().includes(query));

    const customLabels = desktopManager.getCustomLabels();
    container.innerHTML = filtered.map(app => {
      const appearance = desktopManager.getAppAppearance(app.id, app.icon || 'app-window');
      const displayName = customLabels[app.id] || app.name;
      const safeId = escapeHTML(app.id);
      return `
      <div data-app-id="${safeId}"
        onclick="window.MashCore.apps.open(this.dataset.appId); window.MashLauncherTheme.toggleWin11StartMenu();"
        oncontextmenu="event.preventDefault(); event.stopPropagation(); window.DesktopMgr?.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.appId, 'start');"
        class="p-2 hover:bg-white/10 rounded-xl cursor-pointer flex items-center space-x-3 transition">
        <div class="w-8 h-8 rounded-lg ${escapeHTML(appearance.bgClass)} flex items-center justify-center text-white"
          ${appearance.bgStyle ? `style="${escapeHTML(appearance.bgStyle)}"` : ''}>
          <i data-lucide="${escapeHTML(appearance.icon)}" class="w-4 h-4"></i>
        </div>
        <div class="text-xs font-semibold text-white">${escapeHTML(displayName)}</div>
      </div>
    `;
    }).join('');

    refreshIcons(container);
  }

  private populateWin11AllApps() {
    const container = document.getElementById('win11-all-apps-list');
    if (!container) return;

    const core = (window as any).MashCore;
    const all = Object.values(core?.apps?.registry || {}) as any[];
    const customLabels = desktopManager.getCustomLabels();
    const sorted = [...all].sort((a, b) => (customLabels[a.id] || a.name).localeCompare(customLabels[b.id] || b.name));

    container.innerHTML = sorted.map(app => {
      const appearance = desktopManager.getAppAppearance(app.id, app.icon || 'app-window');
      const displayName = customLabels[app.id] || app.name;
      const safeId = escapeHTML(app.id);
      return `
      <div data-app-id="${safeId}"
        onclick="window.MashCore.apps.open(this.dataset.appId); window.MashLauncherTheme.toggleWin11StartMenu();"
        oncontextmenu="event.preventDefault(); event.stopPropagation(); window.DesktopMgr?.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.appId, 'start');"
        class="p-2 hover:bg-white/10 rounded-xl cursor-pointer flex items-center space-x-3 transition group select-none">
        <div class="w-8 h-8 rounded-lg ${escapeHTML(appearance.bgClass)} flex items-center justify-center text-white transition"
          ${appearance.bgStyle ? `style="${escapeHTML(appearance.bgStyle)}"` : ''}>
          <i data-lucide="${escapeHTML(appearance.icon)}" class="w-4 h-4"></i>
        </div>
        <span class="text-xs font-semibold text-slate-200 group-hover:text-white">${escapeHTML(displayName)}</span>
      </div>
    `;
    }).join('');
  }

  public toggleWin11PowerFlyout() {
    const flyout = document.getElementById('win11-power-flyout');
    if (flyout) flyout.classList.toggle('hidden');
  }

  public toggleWin11Widgets() {
    const board = document.getElementById('win11-widgets-board');
    if (!board) return;
    const isHidden = board.classList.contains('hidden');
    this.closeAllFlyouts();
    if (isHidden) board.classList.remove('hidden');
    else board.classList.add('hidden');
  }

  public toggleWin11ActionCenter() {
    const ac = document.getElementById('win11-action-center');
    if (!ac) return;
    const isHidden = ac.classList.contains('hidden');
    this.closeAllFlyouts();
    if (isHidden) ac.classList.remove('hidden');
    else ac.classList.add('hidden');
  }

  public toggleWin11Calendar() {
    const cal = document.getElementById('win11-calendar-flyout');
    if (!cal) return;
    const isHidden = cal.classList.contains('hidden');
    this.closeAllFlyouts();
    if (isHidden) cal.classList.remove('hidden');
    else cal.classList.add('hidden');
  }

  public sleepScreen() {
    let overlay = document.getElementById('mash-sleep-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'mash-sleep-overlay';
      overlay.className = 'fixed inset-0 z-[9999] bg-black flex flex-col items-center justify-center select-none cursor-none';
      overlay.innerHTML = `<div id="mash-sleep-hint" class="text-[11px] font-mono tracking-wider text-white/25 opacity-0 transition-opacity duration-300">Sleep Mode — Click or press any key to wake</div>`;
      document.body.appendChild(overlay);
    }

    overlay.classList.remove('hidden');
    overlay.style.display = 'flex';
    const hintEl = document.getElementById('mash-sleep-hint');
    let hintTimer: ReturnType<typeof setTimeout> | null = null;
    const onMove = () => {
      if (!overlay) return;
      overlay.style.cursor = 'pointer';
      if (hintEl) hintEl.style.opacity = '1';
      if (hintTimer) clearTimeout(hintTimer);
      hintTimer = setTimeout(() => {
        if (hintEl) hintEl.style.opacity = '0';
        if (overlay) overlay.style.cursor = 'none';
      }, 1500);
    };

    const wakeHandler = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      if (hintTimer) clearTimeout(hintTimer);
      if (overlay) {
        overlay.classList.add('hidden');
        overlay.style.display = 'none';
      }
      window.removeEventListener('pointerdown', wakeHandler, true);
      window.removeEventListener('keydown', wakeHandler, true);
      window.removeEventListener('mousemove', onMove);
    };

    setTimeout(() => {
      window.addEventListener('pointerdown', wakeHandler, true);
      window.addEventListener('keydown', wakeHandler, true);
      window.addEventListener('mousemove', onMove);
    }, 300);
  }

  private ensureWin11FlyoutsInDOM() {
    // 1. Widgets Board
    if (!document.getElementById('win11-widgets-board')) {
      const board = document.createElement('div');
      board.id = 'win11-widgets-board';
      board.className = 'hidden fixed bottom-14 left-3 w-[440px] max-w-[calc(100vw-1.5rem)] h-[540px] bg-[#1a1a1e]/96 backdrop-blur-3xl text-white rounded-2xl p-4 shadow-2xl z-50 animate-pop border border-white/15 flex flex-col overflow-y-auto space-y-3';
      board.innerHTML = `
        <div class="flex items-center justify-between pb-2 border-b border-white/10">
          <div class="flex items-center space-x-2">
            <span class="text-base">🪟</span>
            <span class="font-bold text-xs text-white">Windows Widgets</span>
          </div>
          <span class="text-[10px] text-sky-400 font-mono">MashOS Live Feed</span>
        </div>

        <!-- Weather Card -->
        <div id="win11-board-weather-card" class="p-3.5 bg-gradient-to-br from-sky-600/30 to-blue-900/40 rounded-2xl border border-sky-500/20 shadow-lg">
          ${this.renderWin11BoardWeatherHTML(weatherService.getCached())}
        </div>

        <!-- System Overview -->
        <div class="p-3.5 bg-white/5 rounded-2xl border border-white/5 space-y-2">
          <div class="flex items-center justify-between text-xs font-bold">
            <span>MashOS Workspace</span>
            <span class="text-[10px] text-emerald-400 font-mono">Active</span>
          </div>
          <div class="grid grid-cols-3 gap-2 text-[11px] font-mono">
            <button onclick="window.MashCore?.apps?.open('taskmanager'); window.MashLauncherTheme.closeAllFlyouts();" class="p-2 bg-black/30 hover:bg-black/45 rounded-xl text-left cursor-pointer transition"><div class="text-slate-400 text-[9px]">Monitor</div><div class="text-sky-400 font-bold">Tasks</div></button>
            <button onclick="window.MashCore?.apps?.open('diagnostics'); window.MashLauncherTheme.closeAllFlyouts();" class="p-2 bg-black/30 hover:bg-black/45 rounded-xl text-left cursor-pointer transition"><div class="text-slate-400 text-[9px]">System</div><div class="text-emerald-400 font-bold">Health</div></button>
            <button onclick="window.MashCore?.apps?.open('calendar'); window.MashLauncherTheme.closeAllFlyouts();" class="p-2 bg-black/30 hover:bg-black/45 rounded-xl text-left cursor-pointer transition"><div class="text-slate-400 text-[9px]">Schedule</div><div class="text-amber-400 font-bold">Events</div></button>
          </div>
        </div>

        <!-- Quick Sticky Note Widget -->
        <div class="p-3.5 bg-amber-500/10 rounded-2xl border border-amber-500/20 space-y-2">
          <div class="flex items-center justify-between text-xs font-bold text-amber-300">
            <span>📝 Quick Notes</span>
            <button onclick="window.MashLauncherTheme.saveQuickWidgetNote()" class="text-[10px] bg-amber-500 hover:bg-amber-400 text-amber-950 font-bold px-2 py-0.5 rounded cursor-pointer">Save Note</button>
          </div>
          <textarea id="win11-widget-note-input" placeholder="Jot down a quick thought..." class="w-full h-16 bg-black/30 p-2 rounded-xl text-xs text-amber-100 placeholder-amber-400/40 border border-amber-500/20 outline-none resize-none"></textarea>
        </div>

        <!-- Quick Launch Maps Widget -->
        <div onclick="window.MashCore?.apps?.open('maps'); window.MashLauncherTheme.closeAllFlyouts();" class="p-3 bg-white/5 hover:bg-white/10 rounded-2xl border border-white/5 flex items-center justify-between cursor-pointer transition">
          <div class="flex items-center space-x-2.5">
            <div class="w-8 h-8 rounded-xl bg-teal-600/30 text-teal-400 flex items-center justify-center"><i data-lucide="map" class="w-4 h-4"></i></div>
            <div><div class="text-xs font-bold">Traffic & Navigation</div><div class="text-[10px] text-slate-400">Open MapTiler World Map</div></div>
          </div>
          <i data-lucide="chevron-right" class="w-4 h-4 text-slate-400"></i>
        </div>
      `;
      document.body.appendChild(board);
    }

    // 2. Action Center / Quick Settings
    if (!document.getElementById('win11-action-center')) {
      const ac = document.createElement('div');
      ac.id = 'win11-action-center';
      ac.className = 'hidden fixed bottom-14 right-3 w-80 bg-[#1c1c20]/96 backdrop-blur-3xl text-white rounded-2xl p-4 shadow-2xl z-50 animate-pop border border-white/15 space-y-4';
      ac.innerHTML = `
        <!-- Quick OS Actions -->
        <div class="grid grid-cols-3 gap-2">
          <button onclick="window.filesystem?.syncToCloud(true)" class="h-14 rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex flex-col items-center justify-center p-1 transition cursor-pointer">
            <i data-lucide="wifi" class="w-4 h-4 mb-1"></i>
            <span class="text-[10px] font-bold">Cloud Sync</span>
          </button>
          <button onclick="window.MashCore?.hardware?.connectBluetooth()" class="h-14 rounded-xl bg-blue-600 hover:bg-blue-500 text-white flex flex-col items-center justify-center p-1 transition cursor-pointer">
            <i data-lucide="bluetooth" class="w-4 h-4 mb-1"></i>
            <span class="text-[10px] font-bold">Bluetooth</span>
          </button>
          <button onclick="window.soundSystem?.toggleMute?.()" class="h-14 rounded-xl bg-white/10 hover:bg-white/20 text-white flex flex-col items-center justify-center p-1 transition cursor-pointer">
            <i data-lucide="volume-x" class="w-4 h-4 mb-1"></i>
            <span class="text-[10px] font-bold">Mute Audio</span>
          </button>
          <button onclick="window.MashCore?.apps?.open('diagnostics'); window.MashLauncherTheme.closeAllFlyouts();" class="h-14 rounded-xl bg-white/10 hover:bg-white/20 text-white flex flex-col items-center justify-center p-1 transition cursor-pointer">
            <i data-lucide="activity" class="w-4 h-4 mb-1"></i>
            <span class="text-[10px] font-bold">Diagnostics</span>
          </button>
          <button id="win11-night-light-btn" onclick="window.MashLauncherTheme.toggleNightLight()" class="h-14 rounded-xl ${this.nightLightActive ? 'bg-blue-600' : 'bg-white/10'} hover:bg-white/20 text-white flex flex-col items-center justify-center p-1 transition cursor-pointer">
            <i data-lucide="moon" class="w-4 h-4 mb-1"></i>
            <span class="text-[10px] font-bold">Night Light</span>
          </button>
          <button id="win11-dnd-toggle" onclick="const on = window.MashCore?.notifications?.toggleDnd?.(); this.classList.toggle('bg-amber-500/25', on); this.classList.toggle('border-amber-400/50', on);" class="h-14 rounded-xl bg-white/10 hover:bg-white/20 border border-transparent text-white flex flex-col items-center justify-center p-1 transition cursor-pointer">
            <i data-lucide="bell-off" class="w-4 h-4 mb-1"></i>
            <span class="text-[10px] font-bold">Do Not Disturb</span>
          </button>
        </div>

        <!-- Atlas AI Voice On/Off System Row -->
        <div id="win11-ac-voice-card" class="${(window as any).MarketSvc?.isInstalled?.('atlas') ? '' : 'hidden '}p-2.5 bg-white/5 rounded-xl border border-white/10 flex items-center justify-between gap-2">
          <div class="flex items-center space-x-2.5 min-w-0">
            <div class="w-8 h-8 rounded-lg bg-gradient-to-tr from-cyan-500/30 to-indigo-600/30 border border-cyan-400/30 text-cyan-300 flex items-center justify-center shrink-0">
              <i data-lucide="audio-lines" class="w-4 h-4"></i>
            </div>
            <div class="min-w-0">
              <div class="text-[11px] font-bold text-white leading-tight">Atlas AI Voice</div>
              <div id="win11-ac-voice-state" class="text-[9px] text-slate-400 truncate">Ready on Taskbar</div>
            </div>
          </div>
          <div class="flex items-center space-x-1.5 shrink-0">
            <button type="button" onclick="window.AtlasVoice?.handleLauncherVoiceButtonClick?.()"
              class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-slate-200 transition cursor-pointer">
              Speak
            </button>
            <button id="win11-ac-voice-switch" type="button" onclick="window.AtlasVoice?.toggleSystemEnabled?.()"
              class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white cursor-pointer transition">
              On
            </button>
          </div>
        </div>

        <!-- Sliders -->
        <div class="space-y-3 pt-2 border-t border-white/10">
          <!-- Screen Brightness -->
          <div class="flex items-center space-x-3">
            <i data-lucide="sun" class="w-4 h-4 text-slate-400"></i>
            <input type="range" min="0" max="70" value="0"
              oninput="const d = document.getElementById('screen-dimmer'); if (d) d.style.opacity = (parseFloat(this.value) / 100).toString()"
              class="w-full accent-blue-500 cursor-pointer">
          </div>
          <!-- Volume -->
          <div class="flex items-center space-x-3">
            <i data-lucide="volume-2" class="w-4 h-4 text-slate-400"></i>
            <input type="range" min="0" max="100" value="85"
              oninput="window.soundSystem?.setMasterVolume?.(parseFloat(this.value)/100)"
              class="w-full accent-blue-500 cursor-pointer">
          </div>
        </div>

        <!-- Windows 11 Media Control Module -->
        <div class="p-2.5 bg-white/5 rounded-xl border border-white/10 flex items-center justify-between">
          <div class="flex items-center space-x-2 truncate">
            <div class="w-8 h-8 rounded-lg bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0">
              <i data-lucide="music" class="w-4 h-4"></i>
            </div>
            <div class="truncate">
              <div class="text-[11px] font-bold text-white truncate" id="win11-media-title">Neon Drift</div>
              <div class="text-[9px] text-slate-400 truncate" id="win11-media-artist">MashOS Sound Lab</div>
            </div>
          </div>
          <div class="flex items-center space-x-1 shrink-0">
            <button onclick="window.soundSystem?.prevTrack?.()" class="p-1 hover:bg-white/10 rounded cursor-pointer text-slate-300 hover:text-white transition" title="Previous">
              <i data-lucide="skip-back" class="w-3.5 h-3.5"></i>
            </button>
            <button onclick="window.soundSystem?.togglePlayPause?.()" id="win11-media-play-btn" class="p-1.5 bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-full cursor-pointer transition shadow-xs" title="Play / Pause">
              <i data-lucide="play" class="w-3.5 h-3.5 fill-current"></i>
            </button>
            <button onclick="window.soundSystem?.nextTrack?.()" class="p-1 hover:bg-white/10 rounded cursor-pointer text-slate-300 hover:text-white transition" title="Next">
              <i data-lucide="skip-forward" class="w-3.5 h-3.5"></i>
            </button>
          </div>
        </div>

        <!-- Footer -->
        <div class="flex items-center justify-between pt-2 border-t border-white/10 text-[11px] text-slate-300">
          <div class="flex items-center space-x-1.5">
            <i data-lucide="cloud" class="w-3.5 h-3.5 text-emerald-400"></i>
            <span>${navigator.onLine ? 'MashOS Cloud Ready' : 'Offline Workspace'}</span>
          </div>
          <button onclick="window.MashCore?.apps?.open('settings'); window.MashLauncherTheme.closeAllFlyouts();" class="p-1 hover:bg-white/10 rounded-lg text-slate-400 hover:text-white cursor-pointer" title="All Settings">
            <i data-lucide="settings" class="w-4 h-4"></i>
          </button>
        </div>
      `;
      document.body.appendChild(ac);
    }

    // 3. Calendar & Date Flyout
    if (!document.getElementById('win11-calendar-flyout')) {
      const cal = document.createElement('div');
      cal.id = 'win11-calendar-flyout';
      cal.className = 'hidden fixed bottom-14 right-3 w-80 bg-[#1c1c20]/96 backdrop-blur-3xl text-white rounded-2xl p-4 shadow-2xl z-50 animate-pop border border-white/15 space-y-3';
      this.calendarDate = new Date();
      cal.innerHTML = this.renderWin11CalendarHTML();
      document.body.appendChild(cal);
    }
  }

  private renderWin11CalendarHTML(): string {
    const monthNames = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
    const viewYear = this.calendarDate.getFullYear();
    const viewMonth = this.calendarDate.getMonth();
    const now = new Date();
    const isCurrentMonth = now.getFullYear() === viewYear && now.getMonth() === viewMonth;
    const todayDate = now.getDate();

    const firstWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const blanks = Array.from({ length: firstWeekday }, () => `<span class="w-8 h-8"></span>`).join('');
    const days = Array.from({ length: daysInMonth }, (_, i) => i + 1).map(day => `
      <button onclick="window.MashCore?.apps?.open('calendar'); window.MashLauncherTheme.closeAllFlyouts();"
        class="w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${isCurrentMonth && day === todayDate ? 'bg-sky-500 font-bold text-white shadow-md' : 'hover:bg-white/10 text-slate-200'}">
        ${day}
      </button>
    `).join('');

    return `
      <div class="flex items-center justify-between border-b border-white/10 pb-2">
        <button onclick="window.MashCore?.apps?.open('calendar'); window.MashLauncherTheme.closeAllFlyouts();" class="text-xs font-bold text-white hover:text-sky-300 cursor-pointer">${monthNames[viewMonth]} ${viewYear}</button>
        <div class="flex items-center space-x-1">
          <button onclick="window.MashLauncherTheme.shiftWin11CalendarMonth(-1)" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Previous Month"><i data-lucide="chevron-up" class="w-3.5 h-3.5 text-slate-300"></i></button>
          <button onclick="window.MashLauncherTheme.shiftWin11CalendarMonth(1)" class="p-1 hover:bg-white/10 rounded cursor-pointer" title="Next Month"><i data-lucide="chevron-down" class="w-3.5 h-3.5 text-slate-300"></i></button>
        </div>
      </div>

      <!-- Days of Week Header -->
      <div class="grid grid-cols-7 gap-1 text-center font-mono text-[10px] text-slate-400 font-bold">
        <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
      </div>

      <!-- Day Grid -->
      <div class="grid grid-cols-7 gap-1 text-center font-mono text-[11px]">
        ${blanks}${days}
      </div>

      <!-- Focus Timer Pod -->
      <div class="pt-2 border-t border-white/10 flex items-center justify-between text-xs">
        <div>
          <div class="font-bold text-white">Focus Session</div>
          <div class="text-[10px] text-slate-400">25 min timer</div>
        </div>
        <button onclick="window.MashCore?.apps?.open('focustimer'); window.MashLauncherTheme.closeAllFlyouts();"
          class="px-3 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-lg font-bold text-[11px] transition cursor-pointer">
          Start
        </button>
      </div>
    `;
  }

  public shiftWin11CalendarMonth(delta: number) {
    this.calendarDate = new Date(this.calendarDate.getFullYear(), this.calendarDate.getMonth() + delta, 1);
    const cal = document.getElementById('win11-calendar-flyout');
    if (cal) {
      cal.innerHTML = this.renderWin11CalendarHTML();
      refreshIcons(cal);
    }
  }

  public toggleNightLight() {
    if (appChangeTracker.getActiveApp()) {
      appChangeTracker.recordPrefMutation('_nightLight', this.nightLightActive);
    } else {
      appChangeTracker.clearPrefKeyAcrossApps('_nightLight');
    }
    this.nightLightActive = !this.nightLightActive;
    let overlay = document.getElementById('mashos-night-light-overlay');
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.id = 'mashos-night-light-overlay';
      overlay.className = 'fixed inset-0 pointer-events-none z-[9990] bg-amber-500/20 mix-blend-multiply transition-opacity duration-300 opacity-0';
      document.body.appendChild(overlay);
    }
    overlay.style.opacity = this.nightLightActive ? '1' : '0';
    const btn = document.getElementById('win11-night-light-btn');
    if (btn) {
      btn.classList.toggle('bg-blue-600', this.nightLightActive);
      btn.classList.toggle('bg-white/10', !this.nightLightActive);
    }
  }

  private renderWin11BoardWeatherHTML(w: WeatherData | null): string {
    if (!w) {
      return `
        <div class="flex items-center justify-between">
          <div>
            <div class="text-xs font-bold text-slate-200">Local Weather</div>
            <div class="text-sm font-semibold text-sky-200 mt-1">Click to load live weather</div>
          </div>
          <button onclick="window.WeatherService?.requestLocationPermission()" class="px-2.5 py-1 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-[10px] font-semibold cursor-pointer">Load</button>
        </div>
      `;
    }
    return `
      <div class="flex items-center justify-between">
        <div>
          <div class="text-xs font-bold text-slate-200">${escapeHTML(w.cityName)}</div>
          <div class="text-2xl font-black text-white mt-1">${Number(w.temperatureF)}°F <span class="text-xs font-normal text-sky-300">${escapeHTML(w.conditionText)}</span></div>
        </div>
        <span class="text-4xl">${escapeHTML(w.conditionIcon)}</span>
      </div>
      <div class="grid grid-cols-3 gap-2 mt-3 pt-2 border-t border-white/10 text-center text-[10px]">
        <div><div class="text-slate-400">Temp C</div><div class="font-bold">${Number(w.temperatureC)}°C</div></div>
        <div><div class="text-slate-400">Humidity</div><div class="font-bold">${Number(w.humidity)}%</div></div>
        <div><div class="text-slate-400">Wind</div><div class="font-bold">${Number(w.windSpeedKm)} km/h</div></div>
      </div>
    `;
  }

  private updateWin11WeatherUI(w: WeatherData | null) {
    const iconEl = document.getElementById('win11-taskbar-weather-icon');
    const tempEl = document.getElementById('win11-taskbar-weather-temp');
    const condEl = document.getElementById('win11-taskbar-weather-cond');
    if (w) {
      if (iconEl) iconEl.textContent = w.conditionIcon;
      if (tempEl) tempEl.textContent = `${Number(w.temperatureF)}°F`;
      if (condEl) condEl.textContent = w.conditionText;
    }
    const boardCard = document.getElementById('win11-board-weather-card');
    if (boardCard) {
      boardCard.innerHTML = this.renderWin11BoardWeatherHTML(w);
    }
  }

  public execMacEditCommand(cmd: 'undo' | 'redo' | 'selectAll') {
    this.closeAllFlyouts();
    const activeEl = document.activeElement as HTMLInputElement | HTMLTextAreaElement | null;
    if (cmd === 'selectAll' && activeEl && typeof activeEl.select === 'function') {
      activeEl.select();
      return;
    }
    try {
      document.execCommand(cmd);
    } catch { /* ignore */ }
  }

  public saveQuickWidgetNote() {
    const input = document.getElementById('win11-widget-note-input') as HTMLTextAreaElement | null;
    if (!input || !input.value.trim()) return;
    const content = input.value.trim();
    filesystem.createFile('Home/Documents/QuickNote.md', `# Quick Note\nSaved on ${new Date().toLocaleString()}\n\n${content}`);
    input.value = '';
  }

  // ==========================================
  // MACOS SONOMA IMPLEMENTATION
  // ==========================================

  private renderMacOSShell() {
    const header = document.querySelector('header');
    if (header) {
      header.className = "fixed top-0 left-0 right-0 h-7 bg-[#121215]/65 backdrop-blur-2xl border-b border-white/10 z-50 flex items-center justify-between px-3 text-white text-[11px] font-sans select-none shadow-sm";
      header.innerHTML = `
        <!-- Left: Apple Logo & Real Functional App Menus -->
        <div class="flex items-center space-x-3.5">
          <!--  Apple Menu Button -->
          <div class="relative">
            <button onclick="window.MashLauncherTheme.toggleAppleMenu()" class="macos-menu-btn hover:opacity-80 transition cursor-pointer text-sm leading-none flex items-center text-white p-0.5" title="Apple Menu">
              <svg class="w-3.5 h-3.5 fill-current" viewBox="0 0 170 170">
                <path d="M150.37 130.25c-2.45 5.66-5.35 10.87-8.71 15.66-4.58 6.53-8.33 11.05-11.22 13.56-4.48 4.12-9.28 6.23-14.42 6.35-3.69 0-8.14-1.05-13.32-3.18-5.19-2.12-9.97-3.17-14.34-3.17-4.58 0-9.49 1.05-14.75 3.17-5.26 2.13-9.5 3.24-12.74 3.35-4.35.13-9.16-1.9-14.42-6.08-3.7-3.08-7.71-7.96-12.01-14.64-5.66-8.81-10.15-18.79-13.48-29.93-3.32-11.14-4.99-21.75-4.99-31.84 0-14.42 3.82-26.25 11.46-35.48 7.64-9.24 17.06-13.98 28.26-14.23 4.87 0 10.17 1.25 15.89 3.74 5.72 2.5 9.4 3.79 11.03 3.88 1.41-.12 5.25-1.46 11.53-4.01 6.28-2.55 11.75-3.72 16.4-3.51 12.63.63 22.84 5.39 30.63 14.29-10.98 6.64-16.36 15.65-16.14 27.02.22 9.04 3.71 16.65 10.49 22.84 6.78 6.19 14.88 9.77 24.31 10.74-2.12 6.53-4.74 13.06-7.85 19.59zM119.22 31.84c0-7.23 2.65-13.97 7.96-20.21 5.3-6.24 11.89-10.23 19.76-11.97.23 1.05.35 2.17.35 3.36 0 7.37-2.81 14.33-8.43 20.89-5.63 6.56-12.27 10.37-19.92 11.45-.07-1.12-.11-2.07-.11-2.85z"/>
              </svg>
            </button>
            <div id="macos-apple-dropdown" class="macos-menu-dropdown hidden absolute top-full left-0 mt-1 w-56 bg-[#1a1a1f]/95 backdrop-blur-3xl rounded-xl border border-white/15 shadow-2xl py-1.5 z-50 text-xs">
              <button onclick="window.MashCore?.apps?.open('about'); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3.5 py-1.5 hover:bg-blue-600 hover:text-white transition flex items-center justify-between cursor-pointer">
                <span>About This Mac</span>
              </button>
              <div class="border-t border-white/10 my-1"></div>
              <button onclick="window.MashCore?.apps?.open('settings'); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3.5 py-1.5 hover:bg-blue-600 hover:text-white transition cursor-pointer">
                <span>System Settings...</span>
              </button>
              <button onclick="window.MashCore?.apps?.open('atlas'); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3.5 py-1.5 hover:bg-blue-600 hover:text-white transition flex items-center justify-between cursor-pointer">
                <span>Apple Intelligence (ATLAS)</span>
                <span class="text-[9px] text-pink-300">Beta</span>
              </button>
              <div class="border-t border-white/10 my-1"></div>
              <button onclick="window.MashLauncherTheme.sleepScreen(); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3.5 py-1.5 hover:bg-blue-600 hover:text-white transition cursor-pointer">
                <span>Sleep</span>
              </button>
              <button onclick="window.MashCore?.recovery?.restart()" class="w-full text-left px-3.5 py-1.5 hover:bg-blue-600 hover:text-white transition cursor-pointer">
                <span>Restart...</span>
              </button>
              <button onclick="window.MashCore?.recovery?.shutdown()" class="w-full text-left px-3.5 py-1.5 hover:bg-red-600 hover:text-white transition cursor-pointer">
                <span>Shut Down...</span>
              </button>
              <div class="border-t border-white/10 my-1"></div>
              <button onclick="window.MashCore?.auth?.logout(); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3.5 py-1.5 hover:bg-blue-600 hover:text-white transition cursor-pointer">
                <span>Lock Screen</span>
              </button>
            </div>
          </div>

          <!-- Dynamic Active App Name -->
          <span class="font-bold text-white tracking-wide" id="macos-active-app-name">${escapeHTML(this.activeAppName)}</span>

          <!-- File Menu Dropdown -->
          <div class="relative hidden sm:block">
            <button onclick="window.MashLauncherTheme.toggleMacMenu('file')" class="macos-menu-btn text-slate-300 hover:text-white cursor-pointer px-1">File</button>
            <div id="macos-menu-file" class="macos-menu-dropdown hidden absolute top-full left-0 mt-1 w-48 bg-[#1a1a1f]/95 backdrop-blur-3xl rounded-xl border border-white/15 shadow-2xl py-1 text-xs z-50">
              <button onclick="window.MashCore?.apps?.open('notes'); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">New Note</button>
              <button onclick="window.MashCore?.apps?.open('files'); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">Open File...</button>
              <div class="border-t border-white/10 my-1"></div>
              <button onclick="window.MashCore?.wm?.close(window.MashCore?.wm?.getFocusedWindow()?.id); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">Close Window</button>
            </div>
          </div>

          <!-- Edit Menu Dropdown -->
          <div class="relative hidden sm:block">
            <button onclick="window.MashLauncherTheme.toggleMacMenu('edit')" class="macos-menu-btn text-slate-300 hover:text-white cursor-pointer px-1">Edit</button>
            <div id="macos-menu-edit" class="macos-menu-dropdown hidden absolute top-full left-0 mt-1 w-44 bg-[#1a1a1f]/95 backdrop-blur-3xl rounded-xl border border-white/15 shadow-2xl py-1 text-xs z-50">
              <button onclick="window.MashLauncherTheme.execMacEditCommand('undo')" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition cursor-pointer">Undo</button>
              <button onclick="window.MashLauncherTheme.execMacEditCommand('redo')" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition cursor-pointer">Redo</button>
              <div class="border-t border-white/10 my-1"></div>
              <button onclick="window.MashLauncherTheme.execMacEditCommand('selectAll')" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition cursor-pointer">Select All</button>
            </div>
          </div>

          <!-- View Menu Dropdown -->
          <div class="relative hidden md:block">
            <button onclick="window.MashLauncherTheme.toggleMacMenu('view')" class="macos-menu-btn text-slate-300 hover:text-white cursor-pointer px-1">View</button>
            <div id="macos-menu-view" class="macos-menu-dropdown hidden absolute top-full left-0 mt-1 w-48 bg-[#1a1a1f]/95 backdrop-blur-3xl rounded-xl border border-white/15 shadow-2xl py-1 text-xs z-50">
              <button onclick="window.MashUI?.toggleFullscreen(); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">Enter Full Screen</button>
              <button onclick="window.MashCore?.wm?.minimizeAll(); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">Show Desktop</button>
            </div>
          </div>

          <!-- Window Menu Dropdown -->
          <div class="relative hidden md:block">
            <button onclick="window.MashLauncherTheme.toggleMacMenu('window')" class="macos-menu-btn text-slate-300 hover:text-white cursor-pointer px-1">Window</button>
            <div id="macos-menu-window" class="macos-menu-dropdown hidden absolute top-full left-0 mt-1 w-52 bg-[#1a1a1f]/95 backdrop-blur-3xl rounded-xl border border-white/15 shadow-2xl py-1 text-xs z-50">
              <button onclick="window.MashCore?.wm?.minimize(window.MashCore?.wm?.getFocusedWindow()?.id); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">Minimize</button>
              <button onclick="window.MashCore?.wm?.maximize(window.MashCore?.wm?.getFocusedWindow()?.id); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">Zoom</button>
              <div class="border-t border-white/10 my-1"></div>
              <button onclick="window.MashCore?.wm?.snapLeft(window.MashCore?.wm?.getFocusedWindow()?.id); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">Tile Window to Left of Screen</button>
              <button onclick="window.MashCore?.wm?.snapRight(window.MashCore?.wm?.getFocusedWindow()?.id); window.MashLauncherTheme.closeAllFlyouts();" class="w-full text-left px-3 py-1.5 hover:bg-blue-600 hover:text-white transition">Tile Window to Right of Screen</button>
            </div>
          </div>

          <!-- Help Menu Dropdown -->
          <div class="relative hidden sm:block">
            <button onclick="window.MashCore?.apps?.open('atlas')" class="text-slate-300 hover:text-white cursor-pointer px-1">Help</button>
          </div>
        </div>

        <!-- Center: Opened Apps & Virtual Desktops 1-4 -->
        <div class="flex items-center space-x-2 min-w-0 flex-1 justify-center px-2 overflow-hidden">
          <div id="macos-workspace-selector" class="flex items-center space-x-0.5 bg-white/10 px-1 py-0.5 rounded-md border border-white/10 shrink-0" title="Virtual Desktops (Ctrl+Alt+1..4)"></div>
          <button onclick="window.MashCore?.wm?.toggleOverview?.()" class="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200 hover:text-white cursor-pointer shrink-0 flex items-center space-x-1" title="Mission Control / Desktops">
            <i data-lucide="layout-grid" class="w-3 h-3 text-sky-300"></i>
          </button>
          <div id="macos-topbar-running-apps" class="flex items-center space-x-1 overflow-x-auto min-w-0"></div>
        </div>

        <!-- Right: Status Tray (Cloud, Wifi, Atlas Voice Horizontal Waves, Spotlight, Control Center, Clock) -->
        <div class="flex flex-row items-center space-x-3 text-slate-300 text-[11px] shrink-0">
          <!-- Cloud / Network Status -->
          <button onclick="window.MashCore?.apps?.open('diagnostics')" class="flex items-center space-x-1.5 text-slate-200 hover:text-white cursor-pointer" title="System Diagnostics & Status">
            <span class="font-mono text-[10px] hidden sm:inline">${navigator.onLine ? 'Online' : 'Offline'}</span>
            <i data-lucide="cloud" class="w-3.5 h-3.5 text-emerald-400"></i>
          </button>

          <!-- Wi-Fi / Sync -->
          <button onclick="window.filesystem?.syncToCloud(true)" class="hover:text-white cursor-pointer" title="Sync MashOS Cloud">
            <i data-lucide="wifi" class="w-3.5 h-3.5 text-slate-200"></i>
          </button>

          <!-- Atlas AI Voice Horizontal Waves Box (shown only when ATLAS AI is installed) -->
          <div id="macos-voice-topbar-wrap" class="${(window as any).MarketSvc?.isInstalled?.('atlas') ? '' : 'hidden '}flex flex-row items-center space-x-1 shrink-0">
            <button id="macos-voice-topbar-btn"
              onclick="window.AtlasVoice?.handleLauncherVoiceButtonClick?.()"
              oncontextmenu="window.AtlasVoice?.handleLauncherVoiceContextMenu?.(event)"
              class="h-5 px-2.5 rounded-full border flex flex-row items-center space-x-1.5 shrink-0 whitespace-nowrap transition cursor-pointer group active:scale-95 shadow-xs"
              style="border-color: rgba(var(--mash-accent-rgb), 0.45); background: linear-gradient(90deg, rgba(var(--mash-accent-rgb), 0.24), rgba(15, 23, 42, 0.72)); color: var(--mash-accent);"
              title="Atlas AI Voice Waves (Click to Start / Stop • Right-click to Turn Off)">
              <canvas id="macos-voice-waves-canvas" width="84" height="14" class="block w-[84px] h-3.5 shrink-0"></canvas>
              <span id="macos-voice-off-label" class="hidden text-[9px] font-mono font-bold uppercase tracking-wider text-slate-300 shrink-0">Off</span>
              <span id="macos-voice-status-dot" class="w-1.5 h-1.5 rounded-full opacity-80 shrink-0" style="background-color: var(--mash-accent);"></span>
            </button>
            <button id="macos-voice-mute-btn" onclick="window.AtlasVoice?.toggleMute?.()"
              class="hidden h-5 w-5 rounded-md border border-white/15 bg-white/10 hover:bg-white/20 items-center justify-center text-slate-200 transition cursor-pointer shrink-0"
              title="Mute Microphone">
              <i data-lucide="mic" class="w-3 h-3"></i>
            </button>
          </div>

          <!-- Spotlight Search (Cmd + Space) -->
          <button onclick="window.MashUI?.openCommandPalette()" class="hover:text-white transition cursor-pointer p-0.5" title="Spotlight Search (Cmd+Space)">
            <i data-lucide="search" class="w-3.5 h-3.5"></i>
          </button>

          <!-- Control Center Toggle -->
          <button id="macos-cc-btn" onclick="window.MashLauncherTheme.toggleMacOSControlCenter()" class="hover:text-white transition cursor-pointer p-0.5 rounded" title="Control Center">
            <svg class="w-3.5 h-3.5" viewBox="0 0 16 16" fill="currentColor">
              <path d="M2 4a2 2 0 1 1 4 0 2 2 0 0 1-4 0zm8 0a2 2 0 1 1 4 0 2 2 0 0 1-4 0zM2 12a2 2 0 1 1 4 0 2 2 0 0 1-4 0zm8 0a2 2 0 1 1 4 0 2 2 0 0 1-4 0z"/>
            </svg>
          </button>

          <!-- Clock (opens Notifications) -->
          <button onclick="window.MashUI?.toggleNotifications()" class="hover:text-white transition font-medium cursor-pointer" id="macos-clock-btn">
            <span id="macos-clock-text">Wed Jan 1 12:00 PM</span>
          </button>
        </div>
      `;
    }

    this.ensureMacOSFlyoutsInDOM();
    this.updateMacOSClock();
    this.updateMacOSTopBarAppsAndWorkspaces();
    if (this.macosClockInterval) clearInterval(this.macosClockInterval);
    this.macosClockInterval = setInterval(() => this.updateMacOSClock(), 1000);
  }

  public toggleAppleMenu() {
    const el = document.getElementById('macos-apple-dropdown');
    if (el) el.classList.toggle('hidden');
  }

  public toggleMacMenu(menuName: string) {
    const el = document.getElementById(`macos-menu-${menuName}`);
    if (el) {
      const isHidden = el.classList.contains('hidden');
      document.querySelectorAll('.macos-menu-dropdown').forEach(d => d.classList.add('hidden'));
      if (isHidden) el.classList.remove('hidden');
    }
  }

  public toggleMacOSControlCenter() {
    const cc = document.getElementById('macos-control-center');
    if (!cc) return;
    const isHidden = cc.classList.contains('hidden');
    this.closeAllFlyouts();
    if (isHidden) cc.classList.remove('hidden');
    else cc.classList.add('hidden');
  }

  public toggleMacOSLaunchpad() {
    const lp = document.getElementById('macos-launchpad-overlay');
    if (!lp) return;
    const isHidden = lp.classList.contains('hidden');
    this.closeAllFlyouts();
    if (isHidden) {
      lp.classList.remove('hidden');
      const input = document.getElementById('macos-launchpad-search') as HTMLInputElement | null;
      if (input) setTimeout(() => input.focus(), 50);
    } else {
      lp.classList.add('hidden');
    }
  }

  private renderMacOSDock() {
    document.getElementById('atlas-dock-voice-slot')?.remove();
    const aside = document.querySelector('aside');
    if (!aside) return;

    aside.id = 'macos-dock';
    aside.className = "fixed bottom-3 inset-x-0 mx-auto w-fit max-w-[calc(100vw-24px)] overflow-visible h-[68px] glass-dock rounded-3xl z-40 flex items-center px-3.5 py-1.5 shadow-2xl transition-all";
    aside.innerHTML = `
      <!-- macOS Dock Apps Container -->
      <div id="dock-apps-container" class="flex items-center space-x-2">
        <!-- Finder / Files -->
        <button data-app-id="files" data-launcher-fullname="Finder" onclick="window.MashCore?.apps?.open('files')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-sky-400 to-blue-600 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Finder">
          <i data-lucide="folder" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>

        <!-- Launchpad -->
        <button data-launcher-fullname="Launchpad" onclick="window.MashLauncherTheme.toggleMacOSLaunchpad()" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-slate-600 to-slate-800 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Launchpad (F4)">
          <i data-lucide="rocket" class="w-6 h-6 text-pink-400"></i>
        </button>

        <!-- Wikipedia -->
        <button data-app-id="browser" data-launcher-fullname="Wikipedia" onclick="window.MashCore?.apps?.open('browser')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-slate-200 to-slate-400 flex items-center justify-center text-slate-900 shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Wikipedia">
          <i data-lucide="book-open" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>

        <!-- Notes -->
        <button data-app-id="notes" data-launcher-fullname="Notes" onclick="window.MashCore?.apps?.open('notes')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 flex items-center justify-center text-amber-950 shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Notes">
          <i data-lucide="file-text" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>

        <!-- Market App Store -->
        <button data-app-id="market" data-launcher-fullname="Market" onclick="window.MashCore?.apps?.open('market')" class="macos-dock-item w-12 h-12 rounded-2xl bg-sky-600 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Market">
          <i data-lucide="shopping-bag" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>

        ${(window as any).MashCore?.apps?.registry?.['codeeditor'] ? `
        <!-- Code Studio -->
        <button data-app-id="codeeditor" data-launcher-fullname="Xcode Studio" onclick="window.MashCore?.apps?.open('codeeditor')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-cyan-500 to-blue-700 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Xcode Studio">
          <i data-lucide="code" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>` : ''}

        <!-- Terminal -->
        <button data-app-id="terminal" data-launcher-fullname="Terminal" onclick="window.MashCore?.apps?.open('terminal')" class="macos-dock-item w-12 h-12 rounded-2xl bg-slate-900 border border-slate-700 flex items-center justify-center text-emerald-400 shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Terminal">
          <i data-lucide="terminal" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>

        <!-- Maps -->
        <button data-app-id="maps" data-launcher-fullname="Maps" onclick="window.MashCore?.apps?.open('maps')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-teal-400 to-emerald-600 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Maps">
          <i data-lucide="map" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>

        ${(window as any).MashCore?.apps?.registry?.['chess'] ? `
        <!-- Chess Master -->
        <button data-app-id="chess" data-launcher-fullname="Chess Master" onclick="window.MashCore?.apps?.open('chess')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-amber-700 to-stone-900 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Chess Master">
          <span class="text-2xl">♟️</span>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>` : ''}

        ${(window as any).MashCore?.apps?.registry?.['chat'] ? `
        <!-- Messages / Chat -->
        <button data-app-id="chat" data-launcher-fullname="Messages" onclick="window.MashCore?.apps?.open('chat')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-emerald-400 to-green-600 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Messages">
          <i data-lucide="message-circle" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>` : ''}

        <!-- System Settings -->
        <button data-app-id="settings" data-launcher-fullname="System Settings" onclick="window.MashCore?.apps?.open('settings')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-slate-400 to-slate-600 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="System Settings">
          <i data-lucide="settings" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>

        ${(window as any).MashCore?.apps?.registry?.['virtualos'] ? `
        <!-- Parallels Desktop -->
        <button data-app-id="virtualos" data-launcher-fullname="Parallels Desktop" onclick="window.MashCore?.apps?.open('virtualos')" class="macos-dock-item w-12 h-12 rounded-2xl bg-gradient-to-b from-red-500 to-indigo-700 flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Parallels Desktop">
          <i data-lucide="layers" class="w-6 h-6"></i>
          <span class="macos-dock-dot hidden absolute -bottom-1.5 w-1 h-1 rounded-full bg-white"></span>
        </button>` : ''}
      </div>

      <!-- Dock Separator & Trash -->
      <div class="flex items-center pl-3 border-l border-white/20 ml-2">
        <button data-launcher-fullname="Trash" onclick="window.filesystem.currentPath='Home/Trash'; window.MashCore?.apps?.open('files'); window.MashFilesUI?.refresh?.();"
          class="macos-dock-item w-12 h-12 rounded-2xl bg-white/20 hover:bg-white/30 flex items-center justify-center text-slate-300 hover:text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group" title="Trash">
          <i data-lucide="trash-2" class="w-6 h-6"></i>
        </button>
      </div>
    `;

    this.bindMacOSDockMagnification(aside);
    aside.querySelectorAll<HTMLElement>('button[data-app-id]').forEach((btn) => {
      const appId = btn.dataset.appId;
      if (!appId) return;
      const custom = desktopManager.getCustomIcons()[appId];
      if (custom) {
        const appearance = desktopManager.getAppAppearance(appId, 'app-window');
        const iconEl = btn.querySelector('i[data-lucide]');
        if (iconEl && custom.icon) {
          iconEl.setAttribute('data-lucide', appearance.icon);
        }
        if (custom.bg) {
          if (appearance.bgStyle) {
            btn.setAttribute('style', appearance.bgStyle);
          } else {
            btn.className = `macos-dock-item w-12 h-12 rounded-2xl ${appearance.bgClass} flex items-center justify-center text-white shadow-lg origin-bottom transition-transform duration-150 cursor-pointer relative group`;
          }
        }
      }
      btn.oncontextmenu = (ev: MouseEvent) => {
        ev.preventDefault();
        ev.stopPropagation();
        desktopManager.showItemContextMenu(ev.clientX, ev.clientY, 'app', appId, 'dock');
      };
    });
    refreshIcons(aside);
    this.updateMacOSDockIndicators();
  }

  private bindMacOSDockMagnification(aside: HTMLElement) {
    if ((aside as any).__macosMagnifyBound) return;
    (aside as any).__macosMagnifyBound = true;

    let restingCenters: number[] = [];

    const captureRestingCenters = () => {
      const items = Array.from(aside.querySelectorAll<HTMLElement>('.macos-dock-item'));
      items.forEach((btn) => {
        btn.style.transform = '';
        btn.style.marginLeft = '';
        btn.style.marginRight = '';
        btn.style.zIndex = '';
      });
      restingCenters = items.map((btn) => {
        const rect = btn.getBoundingClientRect();
        return rect.left + rect.width / 2;
      });
    };

    const resetItems = () => {
      const items = Array.from(aside.querySelectorAll<HTMLElement>('.macos-dock-item'));
      items.forEach((btn) => {
        btn.style.transform = '';
        btn.style.marginLeft = '';
        btn.style.marginRight = '';
        btn.style.zIndex = '';
      });
      restingCenters = [];
    };

    aside.addEventListener('mouseenter', () => {
      if (this.currentMode !== 'macos') return;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
      captureRestingCenters();
    });

    aside.addEventListener('mousemove', (e: MouseEvent) => {
      if (this.currentMode !== 'macos') return;
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;

      const items = Array.from(aside.querySelectorAll<HTMLElement>('.macos-dock-item'));
      if (items.length === 0) return;
      if (restingCenters.length !== items.length) {
        captureRestingCenters();
      }

      const radius = 145;
      items.forEach((btn, idx) => {
        const centerX = restingCenters[idx] ?? (btn.getBoundingClientRect().left + btn.offsetWidth / 2);
        const dist = Math.abs(e.clientX - centerX);
        const raw = Math.max(0, 1 - dist / radius);
        const weight = Math.pow(raw, 1.35);

        const scale = 1 + 0.65 * weight;
        const liftY = -18 * weight;
        const marginPx = Math.round(11 * weight);

        btn.style.transform = weight > 0.01 ? `translateY(${liftY.toFixed(1)}px) scale(${scale.toFixed(3)})` : '';
        btn.style.marginLeft = marginPx > 0 ? `${marginPx}px` : '';
        btn.style.marginRight = marginPx > 0 ? `${marginPx}px` : '';
        btn.style.zIndex = weight > 0.15 ? String(Math.round(10 + weight * 30)) : '';
      });
    });

    aside.addEventListener('mouseleave', () => {
      resetItems();
    });
  }

  private updateMacOSDockIndicators() {
    const wm = (window as any).MashCore?.wm;
    if (!wm) return;
    const openIds = wm.windows.map((w: any) => w.id);

    document.querySelectorAll('.macos-dock-dot').forEach((dot: any) => {
      const btn = dot.closest('button');
      if (btn) {
        const appId = btn.getAttribute('data-app-id') || '';
        const title = btn.getAttribute('title')?.toLowerCase() || '';
        const isOpen = appId ? openIds.includes(appId) : openIds.some((id: string) => title.includes(id) || id.includes(title));
        if (isOpen) dot.classList.remove('hidden');
        else dot.classList.add('hidden');
      }
    });
  }

  private updateMacOSTopBarAppsAndWorkspaces() {
    const wm = (window as any).MashCore?.wm;
    if (!wm) return;

    const wsEl = document.getElementById('macos-workspace-selector');
    if (wsEl) {
      wsEl.innerHTML = [1, 2, 3, 4].map(num => {
        const count = wm.windows.filter((w: any) => w.workspaceId === num).length;
        const active = num === wm.currentWorkspace;
        return `
          <button onclick="window.MashCore.wm.switchWorkspace(${num})"
            title="Desktop ${num}${count > 0 ? ` (${count} open)` : ''}"
            class="px-1.5 py-0.5 rounded text-[10px] font-mono transition cursor-pointer flex items-center space-x-0.5 ${
              active ? 'bg-blue-600 text-white font-bold' : 'text-slate-300 hover:text-white hover:bg-white/10'
            }">
            <span>${num}</span>
            ${count > 0 ? `<span class="w-1 h-1 rounded-full ${active ? 'bg-white' : 'bg-sky-300'}"></span>` : ''}
          </button>
        `;
      }).join('');
    }

    const appsEl = document.getElementById('macos-topbar-running-apps');
    if (appsEl) {
      const currentWins = wm.windows.filter((w: any) => w.workspaceId === wm.currentWorkspace);
      const focusedWin = wm.getFocusedWindow?.();
      appsEl.innerHTML = currentWins.map((w: any) => {
        const isHidden = w.el.classList.contains('hidden');
        const isFocused = !isHidden && focusedWin?.id === w.id;
        return `
          <button onclick="window.MashCore.wm.focus('${escapeHTML(w.id)}')"
            title="${escapeHTML(w.name)}${isHidden ? ' (Minimized)' : ''}"
            class="px-2 py-0.5 rounded text-[10px] flex items-center space-x-1 transition cursor-pointer shrink-0 ${
              isHidden ? 'bg-white/5 opacity-60 text-slate-300' : isFocused ? 'bg-blue-600/40 border border-blue-400/50 text-white font-semibold' : 'bg-white/15 text-slate-100 hover:bg-white/25'
            }">
            <i data-lucide="${escapeHTML(w.icon)}" class="w-3 h-3 text-sky-300"></i>
            <span class="truncate max-w-[70px]">${escapeHTML(w.name)}</span>
          </button>
        `;
      }).join('');
      refreshIcons(appsEl);
    }
  }

  public toggleMacOSWifi() {
    this.macosWifiEnabled = !this.macosWifiEnabled;
    this.syncMacOSWifiUI();
  }

  public toggleMacOSWifiDrawer(e?: Event) {
    if (e) e.stopPropagation();
    const drawer = document.getElementById('macos-cc-wifi-drawer');
    if (drawer) {
      drawer.classList.toggle('hidden');
      refreshIcons(drawer);
    }
  }

  public selectMacOSWifiNetwork(ssid: string) {
    this.macosWifiEnabled = true;
    this.macosWifiNetwork = ssid;
    this.syncMacOSWifiUI();
  }

  private syncMacOSWifiUI() {
    const iconEl = document.getElementById('macos-cc-wifi-icon');
    const statusEl = document.getElementById('macos-cc-wifi-status');
    const drawerToggle = document.getElementById('macos-cc-wifi-switch');

    if (iconEl) {
      iconEl.classList.toggle('bg-blue-600', this.macosWifiEnabled);
      iconEl.classList.toggle('bg-white/15', !this.macosWifiEnabled);
      iconEl.classList.toggle('text-white', this.macosWifiEnabled);
      iconEl.classList.toggle('text-slate-300', !this.macosWifiEnabled);
    }
    if (statusEl) {
      statusEl.textContent = this.macosWifiEnabled ? this.macosWifiNetwork : 'Off';
    }
    if (drawerToggle) {
      drawerToggle.textContent = this.macosWifiEnabled ? 'On' : 'Off';
      drawerToggle.className = `px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition ${
        this.macosWifiEnabled ? 'bg-blue-600 text-white' : 'bg-white/15 text-slate-300'
      }`;
    }

    document.querySelectorAll<HTMLElement>('[data-macos-wifi-ssid]').forEach((row) => {
      const ssid = row.dataset.macosWifiSsid || '';
      const active = this.macosWifiEnabled && ssid === this.macosWifiNetwork;
      const check = row.querySelector('.macos-wifi-check');
      const badge = row.querySelector('.macos-wifi-badge');
      if (check) check.classList.toggle('opacity-0', !active);
      if (badge) {
        badge.className = `macos-wifi-badge w-5 h-5 rounded-full flex items-center justify-center ${
          active ? 'bg-blue-600 text-white' : 'bg-white/10 text-slate-300'
        }`;
      }
    });
  }

  private ensureMacOSFlyoutsInDOM() {
    // 1. Control Center Flyout
    if (!document.getElementById('macos-control-center')) {
      const cc = document.createElement('div');
      cc.id = 'macos-control-center';
      cc.className = 'hidden fixed top-9 right-3 w-80 bg-[#1a1a1f]/96 backdrop-blur-3xl text-white rounded-2xl p-4 shadow-2xl z-50 animate-pop border border-white/15 space-y-3';
      cc.innerHTML = `
        <div class="grid grid-cols-2 gap-2">
          <!-- Connectivity Module (Decorative Wi-Fi, Web Bluetooth, AirDrop -> Wireless) -->
          <div class="p-3 bg-white/5 rounded-2xl border border-white/10 space-y-2.5">
            <!-- Wi-Fi (Decorative) -->
            <div class="flex items-center justify-between group">
              <button type="button" onclick="window.MashLauncherTheme.toggleMacOSWifi()" class="flex items-center space-x-2.5 cursor-pointer text-left min-w-0 flex-1">
                <div id="macos-cc-wifi-icon" class="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center text-white shrink-0 transition"><i data-lucide="wifi" class="w-4 h-4"></i></div>
                <div class="min-w-0">
                  <div class="text-[11px] font-bold leading-tight">Wi-Fi</div>
                  <div id="macos-cc-wifi-status" class="text-[9px] text-slate-300 truncate">${escapeHTML(this.macosWifiNetwork)}</div>
                </div>
              </button>
              <button type="button" onclick="window.MashLauncherTheme.toggleMacOSWifiDrawer(event)" title="Wi-Fi Networks" class="p-1 rounded-lg hover:bg-white/15 text-slate-300 hover:text-white cursor-pointer shrink-0">
                <i data-lucide="chevron-right" class="w-3.5 h-3.5"></i>
              </button>
            </div>

            <!-- Bluetooth (Web Bluetooth Pairing) -->
            <button type="button" onclick="window.MashCore?.hardware?.connectBluetooth()" class="w-full flex items-center space-x-2.5 cursor-pointer hover:text-sky-300 transition text-left">
              <div id="macos-cc-bt-icon" class="w-7 h-7 rounded-full bg-blue-600 flex items-center justify-center text-white shrink-0 transition"><i data-lucide="bluetooth" class="w-4 h-4"></i></div>
              <div class="min-w-0 flex-1">
                <div class="text-[11px] font-bold leading-tight">Bluetooth</div>
                <div id="macos-cc-bt-status" class="text-[9px] text-slate-300 truncate">Click to Pair</div>
              </div>
            </button>

            <!-- AirDrop (Opens Wireless App) -->
            <button type="button" onclick="window.MashCore?.apps?.open('wireless'); window.MashLauncherTheme.closeAllFlyouts();" class="w-full flex items-center space-x-2.5 cursor-pointer hover:text-sky-300 transition text-left">
              <div class="w-7 h-7 rounded-full bg-sky-500 flex items-center justify-center text-white shrink-0"><i data-lucide="radar" class="w-4 h-4"></i></div>
              <div class="min-w-0 flex-1">
                <div class="text-[11px] font-bold leading-tight">AirDrop</div>
                <div class="text-[9px] text-slate-300 truncate">Open Wireless</div>
              </div>
            </button>
          </div>

          <!-- Right Column: Do Not Disturb + Quick Tools -->
          <div class="flex flex-col gap-2">
            <div id="macos-dnd-toggle" class="p-3 bg-white/5 rounded-2xl border border-white/10 flex-1 flex flex-col justify-between cursor-pointer hover:bg-white/10 transition" onclick="const on = window.MashCore?.notifications?.toggleDnd?.(); this.classList.toggle('bg-indigo-500/40', on); this.classList.toggle('border-indigo-400/50', on);">
              <div class="flex items-center space-x-2">
                <div class="w-7 h-7 rounded-full bg-indigo-600 flex items-center justify-center text-white shrink-0"><i data-lucide="moon" class="w-4 h-4"></i></div>
                <div class="text-[11px] font-bold">Do Not Disturb</div>
              </div>
              <div class="text-[10px] text-slate-300 flex items-center justify-between pt-1">
                <span>Focus</span>
                <span onclick="event.stopPropagation(); window.MashCore?.apps?.open('focustimer'); window.MashLauncherTheme.closeAllFlyouts();" class="text-sky-300 hover:underline">Timer</span>
              </div>
            </div>

            <div class="grid grid-cols-2 gap-2">
              <button type="button" onclick="window.MashUI?.openCommandPalette(); window.MashLauncherTheme.closeAllFlyouts();" class="p-2 bg-white/5 hover:bg-white/15 rounded-2xl border border-white/10 flex flex-col items-center justify-center space-y-1 cursor-pointer transition" title="Spotlight Search">
                <i data-lucide="search" class="w-4 h-4 text-sky-300"></i>
                <span class="text-[9px] font-semibold">Spotlight</span>
              </button>
              <button type="button" onclick="window.filesystem?.syncToCloud(true)" class="p-2 bg-white/5 hover:bg-white/15 rounded-2xl border border-white/10 flex flex-col items-center justify-center space-y-1 cursor-pointer transition" title="Cloud Sync">
                <i data-lucide="cloud" class="w-4 h-4 text-emerald-300"></i>
                <span class="text-[9px] font-semibold">Sync</span>
              </button>
            </div>
          </div>
        </div>

        <!-- Decorative Wi-Fi Options Drawer -->
        <div id="macos-cc-wifi-drawer" class="hidden p-3 bg-white/5 rounded-2xl border border-white/10 space-y-2">
          <div class="flex items-center justify-between pb-1 border-b border-white/10">
            <span class="text-[11px] font-bold text-slate-200">Wi-Fi Networks</span>
            <button id="macos-cc-wifi-switch" type="button" onclick="window.MashLauncherTheme.toggleMacOSWifi()" class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white cursor-pointer transition">On</button>
          </div>
          <div class="space-y-1">
            ${[
              { ssid: 'MashOS-5G', detail: '5 GHz · WPA3' },
              { ssid: 'Studio-Mesh-6E', detail: '6 GHz · Private' },
              { ssid: 'Cafe-Guest', detail: '2.4 GHz · Public' }
            ].map((net) => `
              <button type="button" data-macos-wifi-ssid="${escapeHTML(net.ssid)}" onclick="window.MashLauncherTheme.selectMacOSWifiNetwork('${escapeHTML(net.ssid)}')"
                class="w-full flex items-center justify-between px-2 py-1.5 rounded-xl hover:bg-white/10 transition cursor-pointer text-left">
                <div class="flex items-center space-x-2">
                  <span class="macos-wifi-badge w-5 h-5 rounded-full flex items-center justify-center bg-white/10 text-slate-300">
                    <i data-lucide="wifi" class="w-3 h-3"></i>
                  </span>
                  <div>
                    <div class="text-[11px] font-semibold leading-tight text-white">${escapeHTML(net.ssid)}</div>
                    <div class="text-[9px] text-slate-400">${escapeHTML(net.detail)}</div>
                  </div>
                </div>
                <i data-lucide="check" class="macos-wifi-check w-3.5 h-3.5 text-sky-400 opacity-0 transition"></i>
              </button>
            `).join('')}
          </div>
        </div>

        <!-- Atlas AI Voice On/Off Module -->
        <div id="macos-cc-voice-card" class="${(window as any).MarketSvc?.isInstalled?.('atlas') ? '' : 'hidden '}p-3 bg-white/5 rounded-2xl border border-sky-400/35 flex items-center justify-between gap-2">
          <div class="flex items-center space-x-2.5 min-w-0">
            <div class="w-7 h-7 rounded-full bg-gradient-to-tr from-cyan-500 to-indigo-600 flex items-center justify-center text-white shrink-0">
              <i data-lucide="audio-lines" class="w-3.5 h-3.5"></i>
            </div>
            <div class="min-w-0">
              <div class="text-[11px] font-bold leading-tight text-white">Atlas AI Voice</div>
              <div id="macos-cc-voice-state" class="text-[9px] text-slate-300 truncate">Ready in Top Taskbar</div>
            </div>
          </div>
          <div class="flex items-center space-x-1.5 shrink-0">
            <button type="button" onclick="window.AtlasVoice?.handleLauncherVoiceButtonClick?.(); window.MashLauncherTheme.closeAllFlyouts();"
              class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer transition">
              Speak
            </button>
            <button id="macos-cc-voice-switch" type="button" onclick="window.AtlasVoice?.toggleSystemEnabled?.()"
              class="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-600 text-white cursor-pointer transition">
              On
            </button>
          </div>
        </div>

        <!-- Sliders -->
        <div class="p-3 bg-white/5 rounded-2xl border border-white/5 space-y-3">
          <!-- Display Brightness -->
          <div>
            <div class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Display</div>
            <div class="flex items-center space-x-2.5">
              <i data-lucide="sun" class="w-4 h-4 text-slate-400"></i>
              <input type="range" min="0" max="70" value="0"
                oninput="const d = document.getElementById('screen-dimmer'); if (d) d.style.opacity = (parseFloat(this.value)/100).toString()"
                class="w-full accent-white cursor-pointer">
            </div>
          </div>
          <!-- Sound Volume -->
          <div>
            <div class="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1">Sound</div>
            <div class="flex items-center space-x-2.5">
              <i data-lucide="volume-2" class="w-4 h-4 text-slate-400"></i>
              <input type="range" min="0" max="100" value="85"
                oninput="window.soundSystem?.setMasterVolume?.(parseFloat(this.value)/100)"
                class="w-full accent-white cursor-pointer">
            </div>
          </div>
        </div>

        <!-- Music Playback Module -->
        <div class="p-3 bg-white/5 rounded-2xl border border-white/5 flex items-center space-x-3">
          <div class="w-10 h-10 rounded-xl bg-gradient-to-tr from-pink-500 to-rose-600 flex items-center justify-center text-white text-lg">🎵</div>
          <div class="truncate flex-1">
            <div class="text-xs font-bold truncate text-white" id="macos-cc-song">Ambient Chill Vibes</div>
            <div class="text-[10px] text-slate-400 truncate">MashOS Audio System</div>
          </div>
          <button onclick="window.soundSystem?.togglePlayPause?.()" id="macos-cc-play-btn" class="p-2 hover:bg-white/10 rounded-full text-white cursor-pointer" title="Play / Pause">
            <i data-lucide="play" class="w-4 h-4 fill-current"></i>
          </button>
        </div>
      `;
      document.body.appendChild(cc);
      this.syncMacOSWifiUI();
    }

    // 2. Fullscreen Launchpad Overlay
    if (!document.getElementById('macos-launchpad-overlay')) {
      const lp = document.createElement('div');
      lp.id = 'macos-launchpad-overlay';
      lp.className = 'hidden fixed inset-0 z-[2500] bg-black/80 backdrop-blur-3xl flex flex-col items-center justify-start p-8 select-none animate-pop overflow-y-auto';
      lp.innerHTML = `
        <!-- Launchpad Top Search Bar -->
        <div class="w-full max-w-md my-4 relative">
          <i data-lucide="search" class="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400"></i>
          <input type="text" id="macos-launchpad-search" placeholder="Search Applications"
            oninput="window.MashLauncherTheme.filterLaunchpadApps(this.value)"
            class="w-full h-10 bg-white/10 hover:bg-white/15 focus:bg-white/20 pl-10 pr-4 rounded-xl text-sm text-white placeholder-slate-400 border border-white/15 focus:border-white/40 outline-none transition">
          <button onclick="window.MashLauncherTheme.toggleMacOSLaunchpad()" class="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs font-bold">Esc</button>
        </div>

        <!-- Apps Grid -->
        <div id="macos-launchpad-grid" class="grid grid-cols-4 sm:grid-cols-6 md:grid-cols-7 gap-6 max-w-5xl my-6"></div>
      `;
      document.body.appendChild(lp);
    }

    this.populateLaunchpadApps();
  }

  public populateLaunchpadApps() {
    const grid = document.getElementById('macos-launchpad-grid');
    if (!grid) return;

    const core = (window as any).MashCore;
    const all = Object.values(core?.apps?.registry || {}) as any[];
    const customLabels = desktopManager.getCustomLabels();
    const sorted = [...all].sort((a, b) => {
      const nameA = customLabels[a.id] || (a.id === 'virtualos' ? 'Parallels Desktop' : a.name);
      const nameB = customLabels[b.id] || (b.id === 'virtualos' ? 'Parallels Desktop' : b.name);
      return nameA.localeCompare(nameB);
    });

    grid.innerHTML = sorted.map(app => {
      const appName = customLabels[app.id] || (app.id === 'virtualos' ? 'Parallels Desktop' : app.name);
      const custom = desktopManager.getCustomIcons()[app.id];
      const appearance = desktopManager.getAppAppearance(
        app.id,
        app.icon || 'app-window',
        'bg-gradient-to-tr from-slate-800 to-slate-700'
      );
      const bgCls = custom?.bg ? appearance.bgClass : 'bg-gradient-to-tr from-slate-800 to-slate-700';
      const safeId = escapeHTML(app.id);
      return `
      <button data-app-id="${safeId}" data-launcher-fullname="${escapeHTML(appName)}" title="${escapeHTML(appName)}"
        onclick="window.MashCore?.apps?.open(this.dataset.appId); window.MashLauncherTheme.toggleMacOSLaunchpad();"
        oncontextmenu="event.preventDefault(); event.stopPropagation(); window.DesktopMgr?.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.appId, 'start');"
        class="flex flex-col items-center group cursor-pointer transition select-none hover:scale-110 active:scale-95 duration-150 relative">
        <div class="w-16 h-16 rounded-2xl ${escapeHTML(bgCls)} border border-white/20 flex items-center justify-center text-white shadow-2xl group-hover:shadow-sky-500/30 transition text-2xl"
          ${custom?.bg && appearance.bgStyle ? `style="${escapeHTML(appearance.bgStyle)}"` : ''}>
          <i data-lucide="${escapeHTML(appearance.icon)}" class="w-8 h-8"></i>
        </div>
        <span class="text-xs text-slate-200 group-hover:text-white font-medium mt-2 truncate max-w-[85px] drop-shadow-md text-center">${escapeHTML(appName)}</span>
      </button>
    `;
    }).join('');

    refreshIcons(grid);
  }

  public filterLaunchpadApps(q: string) {
    const query = q.trim().toLowerCase();
    const grid = document.getElementById('macos-launchpad-grid');
    if (!grid) return;

    const core = (window as any).MashCore;
    const all = Object.values(core?.apps?.registry || {}) as any[];
    const customLabels = desktopManager.getCustomLabels();
    const filtered = all.filter(a => {
      const appName = customLabels[a.id] || (a.id === 'virtualos' ? 'Parallels Desktop' : a.name);
      return appName.toLowerCase().includes(query) || a.id.toLowerCase().includes(query);
    });

    grid.innerHTML = filtered.map(app => {
      const appName = customLabels[app.id] || (app.id === 'virtualos' ? 'Parallels Desktop' : app.name);
      const custom = desktopManager.getCustomIcons()[app.id];
      const appearance = desktopManager.getAppAppearance(
        app.id,
        app.icon || 'app-window',
        'bg-gradient-to-tr from-slate-800 to-slate-700'
      );
      const bgCls = custom?.bg ? appearance.bgClass : 'bg-gradient-to-tr from-slate-800 to-slate-700';
      const safeId = escapeHTML(app.id);
      return `
      <button data-app-id="${safeId}" data-launcher-fullname="${escapeHTML(appName)}" title="${escapeHTML(appName)}"
        onclick="window.MashCore?.apps?.open(this.dataset.appId); window.MashLauncherTheme.toggleMacOSLaunchpad();"
        oncontextmenu="event.preventDefault(); event.stopPropagation(); window.DesktopMgr?.showItemContextMenu(event.clientX, event.clientY, 'app', this.dataset.appId, 'start');"
        class="flex flex-col items-center group cursor-pointer transition select-none hover:scale-110 active:scale-95 duration-150 relative">
        <div class="w-16 h-16 rounded-2xl ${escapeHTML(bgCls)} border border-white/20 flex items-center justify-center text-white shadow-2xl group-hover:shadow-sky-500/30 transition text-2xl"
          ${custom?.bg && appearance.bgStyle ? `style="${escapeHTML(appearance.bgStyle)}"` : ''}>
          <i data-lucide="${escapeHTML(appearance.icon)}" class="w-8 h-8"></i>
        </div>
        <span class="text-xs text-slate-200 group-hover:text-white font-medium mt-2 truncate max-w-[85px] drop-shadow-md text-center">${escapeHTML(appName)}</span>
      </button>
    `;
    }).join('');

    refreshIcons(grid);
  }

  // ==========================================
  // RESTORE DEFAULT
  // ==========================================

  private restoreDefaultShell() {
    const header = document.querySelector('header');
    if (header && this.originalTopbarHTML) {
      header.className = "h-11 w-full glass-dark text-white flex items-center justify-between gap-2 px-3 fixed top-0 left-0 z-50 shadow-md";
      header.innerHTML = this.originalTopbarHTML;
      refreshIcons(header);
    }

    (window as any).MashCore?.wm?.updateWorkspaceIndicators?.();
    (window as any).MashCore?.wm?.updateTaskbar?.();

    // Ensure Win11 Start Menu is hidden
    document.getElementById('win11-start-menu')?.classList.add('hidden');

    const startMenu = document.getElementById('start-menu');
    if (startMenu) {
      startMenu.className = "hidden fixed top-11 left-0 w-80 sm:w-96 glass-dark text-white rounded-r-2xl rounded-bl-none rounded-tl-none p-4 shadow-2xl z-50 animate-pop border-r border-b border-white/15";
      if (!startMenu.querySelector('#start-apps-grid')) {
        startMenu.innerHTML = MASHOS_START_MENU_HTML;
      }
      (window as any).MashUI?.renderStartMenu?.();
      authManager.syncUserIdentityAcrossUI(authManager.getCurrentUser());
    }

    const dock = document.querySelector('aside');
    if (dock) {
      dock.removeAttribute('id');
      dock.className = "fixed left-3 top-16 bottom-4 w-16 glass-dock rounded-2xl z-40 flex flex-col items-center justify-between py-4 shadow-2xl";
      dock.innerHTML = `
        <div id="dock-apps-container" class="flex flex-col items-center space-y-3.5 w-full"></div>
        <div class="flex flex-col items-center space-y-3.5 w-full pt-3 border-t border-white/20">
          <button onclick="window.MashCore.apps.open('settings')" class="w-11 h-11 bg-gradient-to-b from-gray-500 to-gray-700 rounded-2xl flex items-center justify-center text-white shadow-lg hover:scale-110 active:scale-95 transition group relative cursor-pointer" title="Settings">
            <i data-lucide="settings" class="w-5 h-5"></i>
            <span class="absolute left-16 bg-gray-900 text-white text-xs px-2.5 py-1 rounded-lg shadow-md opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-50">Settings</span>
          </button>
        </div>
      `;
      (window as any).MashUI?.renderDock?.();
      (window as any).AtlasVoice?.syncInstalledState?.();
    }
  }

  private updateWin11Clock() {
    const now = new Date();
    const timeEl = document.getElementById('win11-clock-time');
    const dateEl = document.getElementById('win11-clock-date');
    if (timeEl) {
      timeEl.innerText = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    if (dateEl) {
      dateEl.innerText = now.toLocaleDateString();
    }
  }

  private updateMacOSClock() {
    const now = new Date();
    const clockText = document.getElementById('macos-clock-text');
    if (clockText) {
      const dayName = now.toLocaleDateString([], { weekday: 'short' });
      const monthName = now.toLocaleDateString([], { month: 'short' });
      const dayNum = now.getDate();
      const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      clockText.innerText = `${dayName} ${monthName} ${dayNum}  ${timeStr}`;
    }
  }
}

export const launcherTheme = new LauncherThemeManager();
(window as any).MashLauncherTheme = launcherTheme;
