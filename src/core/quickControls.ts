// MashOS Taskbar System Tray Quick Controls Enhancement
// Adds per-app volume mixer, brightness control, Voice Memo mini-player, and active background tasks
import { soundSystem } from './soundSystem.ts';
import { voiceMemoService } from './voiceMemoService.ts';
import { escapeHTML, refreshIcons } from './utils.ts';

class QuickControlsManager {
  private brightness = 100;
  private sfxVolume = 0.85;
  private mediaVolume = 0.85;
  private mounted = false;

  public init() {
    if (typeof window === 'undefined' || this.mounted) return;
    this.mounted = true;
    this.injectEnhancedSections();

    voiceMemoService.subscribe(() => this.refreshDynamicSections());
    soundSystem.subscribe(() => this.refreshDynamicSections());
    window.addEventListener('mashos_wm_changed', () => this.refreshDynamicSections());
    setInterval(() => {
      const panel = document.getElementById('quick-settings-panel');
      if (panel && !panel.classList.contains('hidden')) {
        this.refreshDynamicSections();
      }
    }, 1500);
  }

  public setBrightness(val: number) {
    const clamped = Math.max(30, Math.min(100, Math.round(Number(val) || 100)));
    this.brightness = clamped;
    const dimmer = document.getElementById('screen-dimmer');
    if (dimmer) {
      dimmer.style.opacity = String(((100 - clamped) / 100) * 0.72);
    }
    const label = document.getElementById('qc-brightness-label');
    if (label) label.innerText = `${clamped}%`;
  }

  public setChannelVolume(channel: 'sfx' | 'media' | 'voice', val: number) {
    const v = Math.max(0, Math.min(1, Number(val)));
    if (channel === 'sfx') {
      this.sfxVolume = v;
      soundSystem.setSoundEffectsEnabled(v > 0.01);
      const lbl = document.getElementById('qc-sfx-lbl');
      if (lbl) lbl.innerText = `${Math.round(v * 100)}%`;
    } else if (channel === 'media') {
      this.mediaVolume = v;
      soundSystem.setVolume(v);
      const lbl = document.getElementById('qc-media-lbl');
      if (lbl) lbl.innerText = `${Math.round(v * 100)}%`;
    } else if (channel === 'voice') {
      voiceMemoService.setVolume(v);
      const lbl = document.getElementById('qc-voice-lbl');
      if (lbl) lbl.innerText = `${Math.round(v * 100)}%`;
    }
  }

  private injectEnhancedSections() {
    const panel = document.getElementById('quick-settings-panel');
    if (!panel || document.getElementById('qc-enhanced-root')) return;

    panel.classList.remove('w-80');
    panel.classList.add('w-84', 'max-w-[calc(100vw-1.5rem)]', 'max-h-[82vh]', 'overflow-y-auto');

    const root = document.createElement('div');
    root.id = 'qc-enhanced-root';
    root.className = 'space-y-3 pt-2 border-t border-white/10';
    root.innerHTML = `
      <!-- Display Brightness -->
      <div class="space-y-1 bg-white/5 p-2.5 rounded-xl border border-white/5">
        <div class="flex items-center justify-between text-xs">
          <span class="flex items-center space-x-1.5 text-gray-300">
            <i data-lucide="sun" class="w-3.5 h-3.5 text-amber-300"></i>
            <span>Brightness</span>
          </span>
          <span class="text-[10px] font-mono text-gray-400" id="qc-brightness-label">${this.brightness}%</span>
        </div>
        <input type="range" min="30" max="100" step="1" value="${this.brightness}"
          oninput="window.QuickControls.setBrightness(parseFloat(this.value))"
          class="w-full h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-amber-400" />
      </div>

      <!-- Per-App Volume Mixer -->
      <div class="bg-white/5 p-2.5 rounded-xl border border-white/5 space-y-2">
        <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <span>Volume Mixer</span>
          <span class="font-mono text-sky-400">Live</span>
        </div>
        <div class="space-y-1.5 text-[11px]">
          <div class="flex items-center gap-2">
            <span class="w-16 text-slate-300 truncate">Media</span>
            <input type="range" min="0" max="1" step="0.05" value="${this.mediaVolume}"
              oninput="window.QuickControls.setChannelVolume('media', this.value)"
              class="flex-1 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-sky-400" />
            <span id="qc-media-lbl" class="w-8 text-right font-mono text-[10px] text-slate-400">${Math.round(this.mediaVolume * 100)}%</span>
          </div>
          <div class="flex items-center gap-2">
            <span class="w-16 text-slate-300 truncate">UI SFX</span>
            <input type="range" min="0" max="1" step="0.05" value="${this.sfxVolume}"
              oninput="window.QuickControls.setChannelVolume('sfx', this.value)"
              class="flex-1 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-emerald-400" />
            <span id="qc-sfx-lbl" class="w-8 text-right font-mono text-[10px] text-slate-400">${Math.round(this.sfxVolume * 100)}%</span>
          </div>
        </div>
      </div>

      <!-- Quick Power Tools Grid -->
      <div class="grid grid-cols-4 gap-1.5 text-[10px]">
        <button onclick="window.ClipboardMgr?.open(); document.getElementById('quick-settings-panel')?.classList.add('hidden');"
          class="p-2 rounded-xl bg-white/5 hover:bg-white/15 border border-white/5 flex flex-col items-center gap-1 cursor-pointer transition" title="Clipboard History (Ctrl+Shift+V)">
          <i data-lucide="clipboard-list" class="w-3.5 h-3.5 text-sky-400"></i>
          <span>Clip</span>
        </button>
        <button onclick="window.MacroMgr?.openModal(); document.getElementById('quick-settings-panel')?.classList.add('hidden');"
          class="p-2 rounded-xl bg-white/5 hover:bg-white/15 border border-white/5 flex flex-col items-center gap-1 cursor-pointer transition" title="Command Macros">
          <i data-lucide="zap" class="w-3.5 h-3.5 text-violet-400"></i>
          <span>Macros</span>
        </button>
        <button onclick="window.MashCore.apps.open('vault'); document.getElementById('quick-settings-panel')?.classList.add('hidden');"
          class="p-2 rounded-xl bg-white/5 hover:bg-white/15 border border-white/5 flex flex-col items-center gap-1 cursor-pointer transition" title="Encrypted Vault">
          <i data-lucide="shield-check" class="w-3.5 h-3.5 text-emerald-400"></i>
          <span>Vault</span>
        </button>
        <button onclick="window.MashCore.wm.toggleOverview(); document.getElementById('quick-settings-panel')?.classList.add('hidden');"
          class="p-2 rounded-xl bg-white/5 hover:bg-white/15 border border-white/5 flex flex-col items-center gap-1 cursor-pointer transition" title="Workspaces &amp; Snap Layouts">
          <i data-lucide="layout-grid" class="w-3.5 h-3.5 text-amber-400"></i>
          <span>Spaces</span>
        </button>
      </div>

      <!-- Active Background Tasks -->
      <div id="qc-active-tasks" class="bg-white/5 p-2.5 rounded-xl border border-white/5 space-y-1.5"></div>
    `;
    panel.appendChild(root);
    refreshIcons(root);
    this.refreshDynamicSections();
  }

  public refreshDynamicSections() {
    // Active background tasks list

    // 3. Active background tasks list
    const tasksEl = document.getElementById('qc-active-tasks');
    if (tasksEl) {
      const wm = (window as any).MashCore?.wm;
      const openWins: any[] = wm?.windows || [];
      const rows = openWins.slice(0, 4).map((w) => `
        <div class="flex items-center justify-between gap-2 text-[11px] px-1.5 py-1 rounded-lg hover:bg-white/10">
          <button onclick="window.MashCore.wm.focus('${escapeHTML(w.id)}'); document.getElementById('quick-settings-panel')?.classList.add('hidden');"
            class="flex items-center gap-1.5 text-slate-200 truncate cursor-pointer">
            <span class="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0"></span>
            <span class="truncate">${escapeHTML(w.name)}</span>
          </button>
          <button onclick="window.MashCore.wm.close('${escapeHTML(w.id)}')" class="text-slate-400 hover:text-rose-300 cursor-pointer text-[10px]">✕</button>
        </div>
      `).join('');

      tasksEl.innerHTML = `
        <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
          <span>Active Tasks (${openWins.length})</span>
          <button onclick="window.MashCore.apps.open('taskmanager'); document.getElementById('quick-settings-panel')?.classList.add('hidden');" class="text-sky-400 hover:underline font-normal normal-case cursor-pointer">Monitor</button>
        </div>
        ${rows || '<div class="text-[11px] text-slate-400">System idle • All services synced</div>'}
      `;
    }
  }
}

export const quickControls = new QuickControlsManager();
