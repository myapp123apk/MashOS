// MashOS Global Keyboard Macro Recorder & Runner
// Records sequences of OS actions, syncs via userCloudSync, and binds optional shortcuts
import { userCloudSync, CLOUD_APP_STATE_EVENT } from './userCloudSync.ts';
import { notifications } from './notifications.ts';
import { settings } from './settings.ts';
import { workspaceLayouts, type SnapPresetId } from './workspaceLayouts.ts';
import { escapeHTML, refreshIcons } from './utils.ts';

export type MacroStepType =
  | 'open_app'
  | 'switch_workspace'
  | 'apply_theme'
  | 'snap_preset'
  | 'toggle_dnd'
  | 'tile_windows'
  | 'minimize_all'
  | 'start_focus';

export interface MacroStep {
  id: string;
  type: MacroStepType;
  label: string;
  value?: string;
}

export interface SavedMacro {
  id: string;
  name: string;
  shortcut?: string; // e.g. "Alt+Shift+1"
  steps: MacroStep[];
  runCount: number;
  updatedAt: number;
}

class MacroManager {
  private macros: SavedMacro[] = [];
  private isRecording = false;
  private recordedSteps: MacroStep[] = [];
  private bound = false;
  private modalOpen = false;

  public init() {
    this.loadFromCloud();
    if (typeof window === 'undefined' || this.bound) return;
    this.bound = true;

    window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
      const appId = (ev as CustomEvent)?.detail?.appId;
      if (!appId || appId === 'saved_macros') {
        this.loadFromCloud();
        if (this.modalOpen) this.renderModal();
      }
    });

    // Global shortcut trigger for macros
    window.addEventListener('keydown', (e) => {
      if (typeof (window as any).isScreenLockedOrLogin === 'function' && (window as any).isScreenLockedOrLogin()) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;

      const comboParts: string[] = [];
      if (e.ctrlKey) comboParts.push('Ctrl');
      if (e.altKey) comboParts.push('Alt');
      if (e.shiftKey) comboParts.push('Shift');
      const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      if (!['Control', 'Alt', 'Shift', 'Meta'].includes(k)) {
        comboParts.push(k);
        const combo = comboParts.join('+');
        const matched = this.macros.find((m) => m.shortcut && m.shortcut.toLowerCase() === combo.toLowerCase());
        if (matched) {
          e.preventDefault();
          void this.runMacro(matched.id);
        }
      }
    });
  }

  private loadFromCloud() {
    const raw = userCloudSync.getAppState<{ macros?: SavedMacro[] }>('saved_macros', {});
    this.macros = Array.isArray(raw?.macros) ? raw.macros.slice(0, 30) : [];
  }

  private persist() {
    userCloudSync.setAppState('saved_macros', { macros: this.macros.slice(0, 30) });
  }

  public getMacros(): SavedMacro[] {
    return [...this.macros];
  }

  public recording(): boolean {
    return this.isRecording;
  }

  public recordStep(type: MacroStepType, label: string, value?: string) {
    if (!this.isRecording) return;
    this.recordedSteps.push({
      id: `step_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      type,
      label,
      value
    });
    if (this.modalOpen) this.renderModal();
  }

  public startRecording() {
    this.isRecording = true;
    this.recordedSteps = [];
    notifications.add('Macro Recorder', 'Recording actions… Open apps, switch desktops, or snap windows.', 'info');
    if (this.modalOpen) this.renderModal();
  }

  public stopAndSave(name: string, shortcut?: string): SavedMacro | null {
    this.isRecording = false;
    if (this.recordedSteps.length === 0) {
      notifications.add('Macro Recorder', 'No steps recorded.', 'info');
      if (this.modalOpen) this.renderModal();
      return null;
    }
    const cleanName = (name.trim() || `Macro ${this.macros.length + 1}`).slice(0, 40);
    const macro: SavedMacro = {
      id: `macro_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: cleanName,
      shortcut: shortcut?.trim().slice(0, 24) || '',
      steps: [...this.recordedSteps],
      runCount: 0,
      updatedAt: Date.now()
    };
    this.recordedSteps = [];
    this.macros.unshift(macro);
    this.macros = this.macros.slice(0, 30);
    this.persist();
    notifications.add('Macro Saved', `Saved "${cleanName}" (${macro.steps.length} steps).`, 'success');
    if (this.modalOpen) this.renderModal();
    return macro;
  }

  public cancelRecording() {
    this.isRecording = false;
    this.recordedSteps = [];
    if (this.modalOpen) this.renderModal();
  }

  public addQuickMacro(name: string, steps: Omit<MacroStep, 'id'>[], shortcut = '') {
    const macro: SavedMacro = {
      id: `macro_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      name: name.slice(0, 40),
      shortcut: shortcut.slice(0, 24),
      steps: steps.map((s, i) => ({ ...s, id: `st_${i}_${Date.now().toString(36)}` })),
      runCount: 0,
      updatedAt: Date.now()
    };
    this.macros.unshift(macro);
    this.persist();
    if (this.modalOpen) this.renderModal();
    return macro;
  }

  public deleteMacro(id: string) {
    this.macros = this.macros.filter((m) => m.id !== id);
    this.persist();
    if (this.modalOpen) this.renderModal();
  }

  public async runMacro(id: string) {
    const macro = this.macros.find((m) => m.id === id);
    if (!macro) return;
    const core = (window as any).MashCore;
    for (const step of macro.steps) {
      switch (step.type) {
        case 'open_app':
          if (step.value) core?.apps?.open(step.value);
          break;
        case 'switch_workspace':
          if (step.value) core?.wm?.switchWorkspace(Number(step.value) || 1);
          break;
        case 'apply_theme':
          if (step.value) settings.applyTheme(step.value);
          break;
        case 'snap_preset':
          if (step.value) workspaceLayouts.applySnapPreset(step.value as SnapPresetId);
          break;
        case 'tile_windows':
          core?.wm?.tileWindows((step.value as any) || 'grid');
          break;
        case 'toggle_dnd':
          core?.notifications?.setDnd(step.value === 'off' ? false : true);
          break;
        case 'minimize_all':
          core?.wm?.minimizeAll();
          break;
        case 'start_focus':
          core?.apps?.open('focustimer');
          setTimeout(() => {
            const mins = Number(step.value || '25');
            (window as any).MashFocusCtrl?.startCustomMinutes?.(mins);
          }, 120);
          break;
      }
      await new Promise((r) => setTimeout(r, 90));
    }
    macro.runCount = (macro.runCount || 0) + 1;
    macro.updatedAt = Date.now();
    this.persist();
    notifications.add('Macro Executed', `Ran "${macro.name}".`, 'success');
    if (this.modalOpen) this.renderModal();
  }

  public openModal() {
    this.ensureModal();
    this.modalOpen = true;
    document.getElementById('mash-macro-modal')?.classList.remove('hidden');
    this.renderModal();
  }

  public closeModal() {
    this.modalOpen = false;
    document.getElementById('mash-macro-modal')?.classList.add('hidden');
  }

  private ensureModal() {
    if (document.getElementById('mash-macro-modal')) return;
    const modal = document.createElement('div');
    modal.id = 'mash-macro-modal';
    modal.className = 'hidden fixed inset-0 z-[4200] bg-black/60 backdrop-blur-md flex items-center justify-center p-4';
    modal.addEventListener('click', (e) => {
      if (e.target === modal) this.closeModal();
    });
    document.body.appendChild(modal);
  }

  private renderModal() {
    const modal = document.getElementById('mash-macro-modal');
    if (!modal) return;
    modal.innerHTML = `
      <div class="w-full max-w-lg glass-dark text-white rounded-3xl border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[82vh] animate-pop">
        <div class="px-5 py-3.5 border-b border-white/10 flex items-center justify-between bg-white/5">
          <div class="flex items-center gap-2.5">
            <div class="w-8 h-8 rounded-xl bg-violet-600/30 border border-violet-400/40 flex items-center justify-center">
              <i data-lucide="zap" class="w-4 h-4 text-violet-300"></i>
            </div>
            <div>
              <h3 class="text-sm font-bold">Command Macros</h3>
              <p class="text-[10px] text-slate-400">Record actions &amp; replay via Spotlight or keyboard shortcuts</p>
            </div>
          </div>
          <button onclick="window.MacroMgr.closeModal()" class="p-1.5 rounded-lg hover:bg-white/10 cursor-pointer">✕</button>
        </div>

        <div class="p-4 border-b border-white/10 space-y-3">
          ${this.isRecording ? `
            <div class="p-3 rounded-2xl bg-rose-500/15 border border-rose-400/40 space-y-2.5">
              <div class="flex items-center justify-between">
                <span class="text-xs font-semibold text-rose-200 flex items-center gap-2">
                  <span class="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse"></span>
                  Recording (${this.recordedSteps.length} steps)
                </span>
                <button onclick="window.MacroMgr.cancelRecording()" class="text-[10px] text-slate-300 hover:text-white cursor-pointer">Cancel</button>
              </div>
              <div class="flex flex-wrap gap-1">
                ${this.recordedSteps.map((s) => `<span class="px-2 py-0.5 rounded-lg bg-white/10 text-[10px] font-mono">${escapeHTML(s.label)}</span>`).join('') || '<span class="text-[11px] text-slate-400">Add quick steps below or perform OS actions…</span>'}
              </div>
              <div class="flex flex-wrap gap-1.5">
                <button onclick="window.MacroMgr.recordStep('open_app','Open Code','codeeditor')" class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">+ Code</button>
                <button onclick="window.MacroMgr.recordStep('open_app','Open Terminal','terminal')" class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">+ Terminal</button>
                <button onclick="window.MacroMgr.recordStep('open_app','Open Notes','notes')" class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">+ Notes</button>
                <button onclick="window.MacroMgr.recordStep('snap_preset','Split 50/50','split-50')" class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">+ Split 50/50</button>
                <button onclick="window.MacroMgr.recordStep('toggle_dnd','Enable DND','on')" class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">+ DND On</button>
                <button onclick="window.MacroMgr.recordStep('apply_theme','Dark Theme','dark')" class="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[10px] cursor-pointer">+ Dark</button>
              </div>
              <div class="flex gap-2">
                <input id="macro-save-name" type="text" placeholder="Macro name (e.g. Deep Work)" class="flex-1 h-8 px-3 rounded-xl bg-black/30 border border-white/15 text-xs outline-none focus:border-violet-400" />
                <input id="macro-save-shortcut" type="text" placeholder="Alt+Shift+1" class="w-28 h-8 px-2.5 rounded-xl bg-black/30 border border-white/15 text-xs font-mono outline-none focus:border-violet-400" />
                <button onclick="window.MacroMgr.stopAndSave(document.getElementById('macro-save-name').value, document.getElementById('macro-save-shortcut').value)"
                  class="px-3 h-8 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold cursor-pointer">Save</button>
              </div>
            </div>
          ` : `
            <div class="flex items-center justify-between gap-2">
              <button onclick="window.MacroMgr.startRecording()" class="px-3.5 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 text-xs font-semibold flex items-center gap-2 cursor-pointer">
                <i data-lucide="circle-dot" class="w-3.5 h-3.5"></i>
                <span>Start Recording Macro</span>
              </button>
              <button onclick="window.MacroMgr.addQuickMacro('Deep Focus Setup', [{type:'switch_workspace',label:'Desktop 4',value:'4'},{type:'toggle_dnd',label:'DND On',value:'on'},{type:'open_app',label:'Open Notes',value:'notes'},{type:'open_app',label:'Open Focus Timer',value:'focustimer'},{type:'snap_preset',label:'70/30 Focus',value:'focus-70-30'}], 'Alt+Shift+F')"
                class="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] cursor-pointer">+ Deep Focus Preset</button>
            </div>
          `}
        </div>

        <div class="flex-1 overflow-y-auto p-4 space-y-2">
          ${this.macros.length === 0
            ? `<div class="py-8 text-center text-xs text-slate-400">No macros saved yet. Record one or add the Deep Focus preset.</div>`
            : this.macros.map((m) => `
              <div class="p-3 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-between gap-3">
                <div class="min-w-0">
                  <div class="flex items-center gap-2">
                    <span class="text-xs font-bold text-white truncate">${escapeHTML(m.name)}</span>
                    ${m.shortcut ? `<span class="px-1.5 py-0.5 rounded bg-black/40 border border-white/10 text-[10px] font-mono text-sky-300">${escapeHTML(m.shortcut)}</span>` : ''}
                  </div>
                  <div class="text-[10px] text-slate-400 mt-0.5 truncate">${m.steps.map((s) => escapeHTML(s.label)).join(' → ')}</div>
                </div>
                <div class="flex items-center gap-1.5 shrink-0">
                  <button data-macro-id="${escapeHTML(m.id)}" onclick="window.MacroMgr.runMacro(this.dataset.macroId)" class="px-2.5 py-1.5 rounded-xl bg-emerald-600/80 hover:bg-emerald-500 text-[11px] font-semibold cursor-pointer">Run</button>
                  <button data-macro-id="${escapeHTML(m.id)}" onclick="window.MacroMgr.deleteMacro(this.dataset.macroId)" class="p-1.5 rounded-xl bg-white/5 hover:bg-rose-500/30 text-slate-300 hover:text-rose-200 cursor-pointer">
                    <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
                  </button>
                </div>
              </div>
            `).join('')
          }
        </div>
      </div>
    `;
    refreshIcons(modal);
  }
}

export const macroManager = new MacroManager();
