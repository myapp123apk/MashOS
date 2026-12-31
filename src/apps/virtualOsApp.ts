import type { AppDefinition } from '../core/types.ts';
import { refreshIcons, escapeHTML } from '../core/utils.ts';
import { launcherTheme, type LauncherMode } from '../core/launcherThemeManager.ts';
import { notifications } from '../core/notifications.ts';
import { soundSystem } from '../core/soundSystem.ts';
import { isVmSandboxMode } from '../core/vmSandbox.ts';

export function getVirtualOsDisplayName(mode?: LauncherMode): string {
  const current = mode || launcherTheme?.currentMode || 'default';
  if (current === 'macos') return 'Parallels Desktop';
  if (current === 'win11') return 'Virtual Box';
  return 'VirtualOS';
}

interface OsProfile {
  id: LauncherMode;
  name: string;
  codename: string;
  architecture: string;
  kernel: string;
  badgeColor: string;
  icon: string;
  tagline: string;
  features: {
    title: string;
    description: string;
    icon: string;
  }[];
  specs: {
    cpu: string;
    ram: string;
    storage: string;
    graphics: string;
    network: string;
  };
  shortcuts: {
    key: string;
    action: string;
  }[];
}

interface VmTabSession {
  id: string;
  os: LauncherMode;
  title: string;
  createdAt: number;
  nonce: number;
}

const OS_PROFILES: Record<LauncherMode, OsProfile> = {
  win11: {
    id: 'win11',
    name: 'Windows 11 Pro',
    codename: 'Version 23H2 (Fluent Sandbox)',
    architecture: 'x86_64 Hyper-V VM Frame',
    kernel: 'Windows NT Isolated Guest',
    badgeColor: 'from-blue-500 to-cyan-600',
    icon: 'layout-grid',
    tagline: 'Interactive Windows 11 desktop with centered taskbar, Fluent acrylic Start Menu, Quick Settings flyout, and live apps.',
    features: [
      {
        title: 'Interactive Taskbar & Start Menu',
        description: 'Open apps, pin workflows, toggle Action Center, Calendar flyout, and Quick Settings inside the VM frame.',
        icon: 'layout-grid'
      },
      {
        title: 'Atlas AI Voice Waves Box',
        description: 'Taskbar voice wave box positioned next to Windows Widgets with live theme-synced reactive waveform.',
        icon: 'audio-lines'
      },
      {
        title: 'Clean Guest Isolation',
        description: 'Runs completely offline from your personal files, chats, notes, and Firebase account—no login required.',
        icon: 'shield'
      },
      {
        title: 'Snap Layouts & Multi-Windowing',
        description: 'Spring-animated windows, left/right tiling, and virtual desktops for full interactive testing.',
        icon: 'maximize-2'
      }
    ],
    specs: {
      cpu: '8 vCPU Virtualized Core',
      ram: '16 GB Isolated Guest RAM',
      storage: 'Ephemeral Zero-Persistence Volume',
      graphics: 'WebGL Accelerated VM Display',
      network: 'Sandboxed Guest Loopback'
    },
    shortcuts: [
      { key: 'Win / Ctrl+Esc', action: 'Open Windows 11 Start Menu' },
      { key: 'Ctrl + Space', action: 'Universal Search Palette' },
      { key: 'Alt + Left / Right', action: 'Snap Guest Window' }
    ]
  },
  macos: {
    id: 'macos',
    name: 'macOS Sequoia',
    codename: 'Sequoia (Darwin Sandbox)',
    architecture: 'ARM64 Silicon VM Frame',
    kernel: 'Darwin Mach Isolated Guest',
    badgeColor: 'from-purple-500 to-indigo-600',
    icon: 'apple',
    tagline: 'Interactive macOS shell with top menu bar, Control Center, magnifying Sonoma Dock, and traffic-light windows.',
    features: [
      {
        title: 'Floating Glass Dock',
        description: 'Open guest apps, Finder, Launchpad, and multi-window workflows with macOS spring transitions.',
        icon: 'layout'
      },
      {
        title: 'Top Menu Bar & Voice Waves',
        description: 'Apple menu, Control Center toggles, live clock, and theme-synced Atlas AI Voice waves indicator.',
        icon: 'sliders'
      },
      {
        title: 'Zero User Data Footprint',
        description: 'Starts with clean default guest storage and zero personal account history or cloud writes.',
        icon: 'shield'
      },
      {
        title: 'Traffic Light Controls',
        description: 'Classic macOS Red, Yellow, and Green window buttons inside an interactive guest display.',
        icon: 'circle-dot'
      }
    ],
    specs: {
      cpu: '8-Core Virtual Silicon',
      ram: '16 GB Unified Guest Memory',
      storage: 'Ephemeral APFS Scratch Volume',
      graphics: 'Metal WebGL Display Driver',
      network: 'Sandboxed Guest Loopback'
    },
    shortcuts: [
      { key: 'Ctrl + Space', action: 'Spotlight Search' },
      { key: 'Ctrl + Alt + W', action: 'Mission Control Overview' },
      { key: 'Alt + 1..4', action: 'Tile Guest Windows' }
    ]
  },
  default: {
    id: 'default',
    name: 'MashOS Native',
    codename: 'MashOS Clean Guest 1.8.0',
    architecture: 'Cloud Web Sandbox VM',
    kernel: 'Isolated MashOS Guest Session',
    badgeColor: 'from-indigo-600 via-purple-600 to-pink-600',
    icon: 'dna',
    tagline: 'Clean stock MashOS desktop guest environment with zero personal files or account credentials.',
    features: [
      {
        title: 'Clean Default Dock & Workspace',
        description: 'Test fresh MashOS apps, System Status widget, and window physics in an isolated VM tab.',
        icon: 'app-window'
      },
      {
        title: 'No Login Required',
        description: 'Boots straight into a clean guest desktop without touching your main Firestore profile or settings.',
        icon: 'shield-check'
      },
      {
        title: 'Full Multitasking Frame',
        description: 'Open Files, Notes, Code Studio, Games, and Settings independently inside the sandbox tab.',
        icon: 'layers'
      },
      {
        title: 'Whole-OS Boot via Restart',
        description: 'To switch the full host OS with login & cloud account, click Restart and press SPACEBAR.',
        icon: 'rotate-cw'
      }
    ],
    specs: {
      cpu: 'Browser Worker Threads',
      ram: 'Sandboxed Memory Container',
      storage: 'Clean Ephemeral RAM Filesystem',
      graphics: 'WebGL 2.0 Guest Surface',
      network: 'Isolated Guest Mode'
    },
    shortcuts: [
      { key: 'Ctrl + Space', action: 'Command Palette' },
      { key: 'Restart -> Space', action: 'Full Host OS Boot Menu' },
      { key: 'Ctrl + Alt + 1..4', action: 'Switch Guest Workspace' }
    ]
  }
};

let currentSelectedOs: LauncherMode = 'win11';
let activeTabId: string = 'overview';
let vmTabs: VmTabSession[] = [];

function buildVmFrameUrl(os: LauncherMode, nonce: number): string {
  return `/?vmSandbox=1&vmOs=${encodeURIComponent(os)}&vmNonce=${nonce}`;
}

export const virtualOsApp: AppDefinition = {
  id: 'virtualos',
  name: 'VirtualOS',
  icon: 'layers',
  width: '1040px',
  height: '660px',
  render() {
    const activeHostMode = launcherTheme?.currentMode || 'default';
    const appDisplayName = getVirtualOsDisplayName(activeHostMode);

    if (isVmSandboxMode()) {
      return `
        <div class="flex flex-col items-center justify-center h-full bg-slate-950 text-slate-200 p-6 text-center select-none" id="virtualos-app-root">
          <div class="w-12 h-12 rounded-2xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center text-indigo-300 mb-3">
            <i data-lucide="shield-alert" class="w-6 h-6"></i>
          </div>
          <h2 class="text-sm font-bold text-white">${escapeHTML(appDisplayName)} — Guest Sandbox</h2>
          <p class="text-xs text-slate-400 mt-1 max-w-sm">Nested virtualization is disabled inside a running VM guest frame. Close or reload this VM tab from the host ${escapeHTML(appDisplayName)} window.</p>
        </div>
      `;
    }

    const selected = OS_PROFILES[currentSelectedOs] || OS_PROFILES.win11;
    const isOverview = activeTabId === 'overview' || !vmTabs.some((t) => t.id === activeTabId);

    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 select-none overflow-hidden font-sans" id="virtualos-app-root">
        <!-- Hypervisor Top Bar & VM Tabs -->
        <header class="flex items-center justify-between px-4 py-2 border-b border-white/10 bg-slate-900/95 backdrop-blur-md shrink-0 gap-2">
          <div class="flex items-center space-x-2.5 min-w-0">
            <div class="w-7 h-7 rounded-lg bg-gradient-to-tr from-indigo-500 via-sky-500 to-emerald-500 flex items-center justify-center text-white shadow-sm shrink-0">
              <i data-lucide="layers" class="w-4 h-4"></i>
            </div>
            <div class="min-w-0">
              <div class="flex items-center space-x-2">
                <h1 class="text-xs font-bold tracking-tight text-white truncate">${escapeHTML(appDisplayName)}</h1>
                <span class="px-1.5 py-0.5 rounded-full text-[9px] font-mono font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                  Zero-Data Guest VM
                </span>
              </div>
            </div>
          </div>

          <!-- Interactive VM Tab Strip -->
          <div id="virtualos-tabs-strip" class="flex-1 flex items-center space-x-1.5 overflow-x-auto px-2 min-w-0">
            <button data-vos-tab="overview" onclick="window.MashVirtualOSCtrl?.activateTab('overview')"
              class="px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center space-x-1.5 shrink-0 cursor-pointer transition ${
                isOverview
                  ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
                  : 'bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 border border-white/5'
              }">
              <i data-lucide="sliders" class="w-3 h-3"></i>
              <span>VM Profiles</span>
            </button>
            ${vmTabs.map((tab) => {
              const prof = OS_PROFILES[tab.os];
              const isCur = activeTabId === tab.id;
              return `
                <div data-vos-tab="${escapeHTML(tab.id)}"
                  onclick="window.MashVirtualOSCtrl?.activateTab('${escapeHTML(tab.id)}')"
                  class="px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center space-x-1.5 shrink-0 cursor-pointer transition group ${
                    isCur
                      ? 'bg-blue-600/30 text-white border border-blue-400/50 shadow-sm'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-white/10'
                  }">
                  <i data-lucide="${prof.icon}" class="w-3 h-3 text-sky-300"></i>
                  <span class="truncate max-w-[125px]">${escapeHTML(tab.title)}</span>
                  <button onclick="event.stopPropagation(); window.MashVirtualOSCtrl?.closeTab('${escapeHTML(tab.id)}')"
                    class="ml-1 p-0.5 rounded hover:bg-red-500/30 text-slate-400 hover:text-red-300 transition cursor-pointer" title="Power off & close VM">
                    <i data-lucide="x" class="w-2.5 h-2.5"></i>
                  </button>
                </div>
              `;
            }).join('')}
          </div>

          <!-- Quick New VM Buttons -->
          <div class="flex items-center space-x-1.5 shrink-0">
            <button onclick="window.MashVirtualOSCtrl?.openVmTab('win11')"
              class="px-2.5 py-1 rounded-lg bg-blue-600/80 hover:bg-blue-500 text-white text-[10px] font-semibold flex items-center space-x-1 cursor-pointer transition shadow-sm" title="Launch Windows 11 in New VM Tab">
              <i data-lucide="plus" class="w-3 h-3"></i>
              <span>Win 11 VM</span>
            </button>
            <button onclick="window.MashVirtualOSCtrl?.openVmTab('macos')"
              class="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-[10px] font-semibold flex items-center space-x-1 cursor-pointer transition" title="Launch macOS in New VM Tab">
              <i data-lucide="plus" class="w-3 h-3"></i>
              <span>macOS VM</span>
            </button>
          </div>
        </header>

        <!-- Main Workspace Stack (Overview + Preserved Interactive VM Iframe Tabs) -->
        <div class="flex-1 relative overflow-hidden">
          <!-- Overview & Features View -->
          <div id="virtualos-overview-pane" class="${isOverview ? 'flex' : 'hidden'} h-full overflow-hidden">
            <!-- Left Sidebar: Guest OS Selector -->
            <aside class="w-72 border-r border-white/10 bg-slate-900/60 p-3.5 flex flex-col justify-between shrink-0 overflow-y-auto">
              <div>
                <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-2.5 px-1 flex items-center justify-between">
                  <span>Guest Environments</span>
                  <span class="text-[9px] text-slate-500">Sandbox VMs</span>
                </div>

                <div class="space-y-2">
                  ${(['win11', 'macos', 'default'] as LauncherMode[]).map((mode) => {
                    const profile = OS_PROFILES[mode];
                    const isSelected = currentSelectedOs === mode;
                    const runningCount = vmTabs.filter((t) => t.os === mode).length;
                    return `
                      <div onclick="window.MashVirtualOSCtrl?.selectOS('${mode}')"
                        class="p-3 rounded-xl border transition-all cursor-pointer select-none group relative ${
                          isSelected
                            ? 'bg-gradient-to-r from-white/15 to-white/5 border-sky-400/50 shadow-lg shadow-sky-500/10'
                            : 'bg-white/5 border-white/5 hover:bg-white/10 hover:border-white/15'
                        }">
                        <div class="flex items-start space-x-3">
                          <div class="w-9 h-9 rounded-xl bg-gradient-to-tr ${profile.badgeColor} flex items-center justify-center text-white shrink-0 shadow-md group-hover:scale-105 transition-transform">
                            <i data-lucide="${profile.icon}" class="w-4 h-4"></i>
                          </div>
                          <div class="flex-1 min-w-0">
                            <div class="flex items-center justify-between gap-1">
                              <h3 class="text-xs font-bold text-white truncate">${escapeHTML(profile.name)}</h3>
                              ${
                                runningCount > 0
                                  ? `<span class="px-1.5 py-0.5 rounded text-[8px] font-bold bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 shrink-0">${runningCount} RUNNING</span>`
                                  : `<span class="text-[9px] text-slate-500 font-mono">VM</span>`
                              }
                            </div>
                            <p class="text-[10px] text-slate-400 truncate mt-0.5">${escapeHTML(profile.architecture)}</p>
                          </div>
                        </div>
                      </div>
                    `;
                  }).join('')}
                </div>
              </div>

              <!-- Virtualization Policy Card -->
              <div class="p-3 rounded-xl bg-black/40 border border-white/10 text-[10px] space-y-2 mt-4">
                <div class="flex items-center justify-between text-slate-300">
                  <span class="flex items-center space-x-1.5">
                    <i data-lucide="shield-check" class="w-3.5 h-3.5 text-emerald-400"></i>
                    <span>Guest Isolation</span>
                  </span>
                  <span class="font-mono text-emerald-400">Zero Data</span>
                </div>
                <div class="flex items-center justify-between text-slate-300">
                  <span class="flex items-center space-x-1.5">
                    <i data-lucide="user-x" class="w-3.5 h-3.5 text-sky-400"></i>
                    <span>Account / Login</span>
                  </span>
                  <span class="font-mono text-slate-300">Disabled in VM</span>
                </div>
                <p class="text-[10px] text-slate-400 leading-relaxed pt-1 border-t border-white/10">
                  VMs open inside isolated tabs without changing your host OS. To switch your full host OS with login & cloud sync, use <strong class="text-slate-200">Restart</strong> + <strong class="text-slate-200">Spacebar</strong>.
                </p>
              </div>
            </aside>

            <!-- Right Content Area: Features of Selected OS + Launch VM Tab Button -->
            <main class="flex-1 p-5 overflow-y-auto space-y-5 bg-gradient-to-b from-slate-900/40 via-slate-950 to-slate-950">
              <div class="p-5 rounded-2xl bg-gradient-to-br from-white/10 via-white/5 to-transparent border border-white/15 shadow-xl">
                <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div class="flex items-start space-x-4">
                    <div class="w-13 h-13 rounded-2xl bg-gradient-to-tr ${selected.badgeColor} flex items-center justify-center text-white shadow-xl shrink-0">
                      <i data-lucide="${selected.icon}" class="w-7 h-7"></i>
                    </div>
                    <div>
                      <div class="flex items-center space-x-2 flex-wrap">
                        <h2 class="text-lg font-black text-white tracking-tight">${escapeHTML(selected.name)}</h2>
                        <span class="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/10 text-slate-300 border border-white/15">
                          ${escapeHTML(selected.codename)}
                        </span>
                      </div>
                      <p class="text-xs text-slate-300 mt-1 max-w-xl leading-relaxed">${escapeHTML(selected.tagline)}</p>
                    </div>
                  </div>

                  <div class="shrink-0 flex items-center space-x-2">
                    <button onclick="window.MashVirtualOSCtrl?.openVmTab('${selected.id}')"
                      class="px-4 py-2.5 rounded-xl bg-gradient-to-r ${selected.badgeColor} hover:brightness-110 active:scale-95 text-white text-xs font-bold shadow-lg shadow-sky-500/20 transition cursor-pointer flex items-center space-x-2">
                      <i data-lucide="play" class="w-4 h-4 fill-current"></i>
                      <span>Start ${escapeHTML(selected.name)} VM Tab</span>
                    </button>
                  </div>
                </div>
              </div>

              <!-- Capabilities Grid -->
              <div>
                <h3 class="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center space-x-1.5">
                  <i data-lucide="sparkles" class="w-3.5 h-3.5 text-sky-400"></i>
                  <span>Selected OS Features</span>
                </h3>
                <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
                  ${selected.features.map((f) => `
                    <div class="p-3.5 rounded-xl bg-white/5 border border-white/10 hover:bg-white/10 transition-colors">
                      <div class="flex items-start space-x-3">
                        <div class="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center text-sky-400 shrink-0">
                          <i data-lucide="${f.icon}" class="w-4 h-4"></i>
                        </div>
                        <div class="min-w-0 flex-1">
                          <h4 class="text-xs font-semibold text-white">${escapeHTML(f.title)}</h4>
                          <p class="text-[11px] text-slate-400 mt-0.5 leading-relaxed">${escapeHTML(f.description)}</p>
                        </div>
                      </div>
                    </div>
                  `).join('')}
                </div>
              </div>

              <!-- Virtual Specs & Shortcuts -->
              <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div class="p-4 rounded-xl bg-white/5 border border-white/10 space-y-2">
                  <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center space-x-1.5">
                    <i data-lucide="server" class="w-3.5 h-3.5 text-indigo-400"></i>
                    <span>Virtual Hardware Profile</span>
                  </h4>
                  <div class="space-y-1.5 text-xs">
                    <div class="flex justify-between py-1 border-b border-white/5"><span class="text-slate-400">CPU:</span><span class="font-mono text-slate-200">${escapeHTML(selected.specs.cpu)}</span></div>
                    <div class="flex justify-between py-1 border-b border-white/5"><span class="text-slate-400">Memory:</span><span class="font-mono text-slate-200">${escapeHTML(selected.specs.ram)}</span></div>
                    <div class="flex justify-between py-1 border-b border-white/5"><span class="text-slate-400">Storage:</span><span class="font-mono text-slate-200">${escapeHTML(selected.specs.storage)}</span></div>
                    <div class="flex justify-between py-1"><span class="text-slate-400">Network:</span><span class="font-mono text-emerald-400">${escapeHTML(selected.specs.network)}</span></div>
                  </div>
                </div>
                <div class="p-4 rounded-xl bg-white/5 border border-white/10 space-y-2">
                  <h4 class="text-xs font-bold uppercase tracking-wider text-slate-400 flex items-center space-x-1.5">
                    <i data-lucide="command" class="w-3.5 h-3.5 text-purple-400"></i>
                    <span>Guest Shortcuts</span>
                  </h4>
                  <div class="space-y-2 text-xs">
                    ${selected.shortcuts.map((sc) => `
                      <div class="flex items-center justify-between py-1 border-b border-white/5">
                        <span class="text-slate-300 text-[11px]">${escapeHTML(sc.action)}</span>
                        <kbd class="px-2 py-0.5 rounded bg-black/50 border border-white/15 font-mono text-[10px] text-sky-300">${escapeHTML(sc.key)}</kbd>
                      </div>
                    `).join('')}
                  </div>
                </div>
              </div>
            </main>
          </div>

          <!-- Running Interactive VM Tabs Container -->
          <div id="virtualos-vm-frames-container" class="${isOverview ? 'hidden' : 'block'} w-full h-full relative bg-black">
            ${vmTabs.map((tab) => {
              const prof = OS_PROFILES[tab.os];
              const isCur = activeTabId === tab.id;
              return `
                <div id="vos-pane-${escapeHTML(tab.id)}" class="${isCur ? 'flex' : 'hidden'} flex-col w-full h-full">
                  <div class="h-8 px-3 bg-slate-900 border-b border-white/10 flex items-center justify-between text-[11px] shrink-0">
                    <div class="flex items-center space-x-2">
                      <span class="w-2 h-2 rounded-full bg-emerald-400"></span>
                      <span class="font-semibold text-white">${escapeHTML(prof.name)}</span>
                      <span class="px-1.5 py-0.5 rounded bg-white/5 text-[9px] font-mono text-slate-400 border border-white/10">
                        Isolated Guest Frame • No Account Data • No Login
                      </span>
                    </div>
                    <div class="flex items-center space-x-1.5">
                      <button data-tab-id="${escapeHTML(tab.id)}" onclick="window.MashVirtualOSCtrl?.reloadTab(this.dataset.tabId)"
                        class="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200 flex items-center space-x-1 cursor-pointer transition text-[10px]">
                        <i data-lucide="rotate-cw" class="w-3 h-3"></i>
                        <span>Reset VM</span>
                      </button>
                      <button data-tab-id="${escapeHTML(tab.id)}" onclick="window.MashVirtualOSCtrl?.closeTab(this.dataset.tabId)"
                        class="px-2 py-0.5 rounded bg-red-500/20 hover:bg-red-500/35 text-red-200 flex items-center space-x-1 cursor-pointer transition text-[10px]">
                        <i data-lucide="square" class="w-3 h-3"></i>
                        <span>Power Off</span>
                      </button>
                    </div>
                  </div>
                  <iframe id="vos-iframe-${escapeHTML(tab.id)}"
                    src="${escapeHTML(buildVmFrameUrl(tab.os, tab.nonce))}"
                    title="${escapeHTML(tab.title)}"
                    class="w-full flex-1 border-0 bg-slate-950"
                    sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups">
                  </iframe>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    refreshIcons(document.getElementById('virtualos-app-root'));

    const updateViewVisibility = () => {
      const root = document.getElementById('virtualos-app-root');
      if (!root) return;
      const isOverview = activeTabId === 'overview' || !vmTabs.some((t) => t.id === activeTabId);
      const overviewPane = document.getElementById('virtualos-overview-pane');
      const framesContainer = document.getElementById('virtualos-vm-frames-container');

      if (overviewPane) {
        overviewPane.classList.toggle('hidden', !isOverview);
        overviewPane.classList.toggle('flex', isOverview);
      }
      if (framesContainer) {
        framesContainer.classList.toggle('hidden', isOverview);
        framesContainer.classList.toggle('block', !isOverview);
      }

      vmTabs.forEach((tab) => {
        const pane = document.getElementById(`vos-pane-${tab.id}`);
        if (pane) {
          const isCur = activeTabId === tab.id;
          pane.classList.toggle('hidden', !isCur);
          pane.classList.toggle('flex', isCur);
        }
      });

      root.querySelectorAll<HTMLElement>('[data-vos-tab]').forEach((btn) => {
        const tid = btn.dataset.vosTab;
        const isCur = tid === activeTabId || (isOverview && tid === 'overview');
        if (tid === 'overview') {
          btn.className = `px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center space-x-1.5 shrink-0 cursor-pointer transition ${
            isCur
              ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40'
              : 'bg-white/5 text-slate-400 hover:text-white hover:bg-white/10 border border-white/5'
          }`;
        } else {
          btn.className = `px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center space-x-1.5 shrink-0 cursor-pointer transition group ${
            isCur
              ? 'bg-blue-600/30 text-white border border-blue-400/50 shadow-sm'
              : 'bg-white/5 text-slate-300 hover:bg-white/10 border border-white/10'
          }`;
        }
      });
    };

    const reRenderPreservingIframes = () => {
      const root = document.getElementById('virtualos-app-root');
      if (!root) return;
      const parent = root.parentElement;
      if (!parent) return;

      // Preserve existing running iframe elements so switching or adding a tab doesn't reboot running VMs
      const savedIframes = new Map<string, HTMLIFrameElement>();
      vmTabs.forEach((tab) => {
        const el = document.getElementById(`vos-iframe-${tab.id}`) as HTMLIFrameElement | null;
        if (el) savedIframes.set(tab.id, el);
      });

      parent.innerHTML = virtualOsApp.render();

      savedIframes.forEach((oldIframe, tabId) => {
        const placeholder = document.getElementById(`vos-iframe-${tabId}`);
        if (placeholder && placeholder.parentNode) {
          placeholder.parentNode.replaceChild(oldIframe, placeholder);
        }
      });

      virtualOsApp.onMount?.(parent);
    };

    (window as any).MashVirtualOSCtrl = {
      selectOS(mode: LauncherMode) {
        currentSelectedOs = mode;
        activeTabId = 'overview';
        reRenderPreservingIframes();
      },
      activateTab(tabId: string) {
        activeTabId = tabId;
        updateViewVisibility();
      },
      openVmTab(mode: LauncherMode = 'win11') {
        if (isVmSandboxMode()) return;
        soundSystem.playOpenSound();
        const prof = OS_PROFILES[mode] || OS_PROFILES.win11;
        const idx = vmTabs.filter((t) => t.os === mode).length + 1;
        const id = `vm_${mode}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const title = idx > 1 ? `${prof.name} #${idx}` : prof.name;
        vmTabs.push({ id, os: mode, title, createdAt: Date.now(), nonce: Date.now() });
        activeTabId = id;
        notifications.add(
          `${prof.name} VM Started`,
          `Opened isolated ${prof.name} sandbox tab (no user data or login).`,
          'info',
          { appId: 'virtualos' }
        );
        reRenderPreservingIframes();
      },
      reloadTab(tabId: string) {
        soundSystem.playClickSound();
        const tab = vmTabs.find((t) => t.id === tabId);
        if (!tab) return;
        tab.nonce = Date.now();
        const iframe = document.getElementById(`vos-iframe-${tabId}`) as HTMLIFrameElement | null;
        if (iframe) {
          iframe.src = buildVmFrameUrl(tab.os, tab.nonce);
        }
      },
      closeTab(tabId: string) {
        soundSystem.playClickSound();
        vmTabs = vmTabs.filter((t) => t.id !== tabId);
        if (activeTabId === tabId) {
          activeTabId = vmTabs.length > 0 ? vmTabs[vmTabs.length - 1].id : 'overview';
        }
        reRenderPreservingIframes();
      }
    };
  }
};
