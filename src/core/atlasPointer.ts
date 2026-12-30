// MashOS ATLAS AI — Animated Mouse Pointer, DOM Screen Observer & Visual Screen Compositor

export interface ScreenElementInfo {
  ref: number;
  label: string;
  type: string;
  region: string;
  x: number;
  y: number;
  normX: number;
  normY: number;
  w: number;
  h: number;
  id?: string;
  value?: string;
  checked?: boolean;
  disabled?: boolean;
  offscreen?: boolean;
  min?: string;
  max?: string;
  step?: string;
  options?: string[];
}

export interface ScreenWindowInfo {
  id: string;
  name: string;
  zIndex: number;
  focused: boolean;
  minimized: boolean;
  maximized: boolean;
  workspaceId: number;
  x: number;
  y: number;
  w: number;
  h: number;
  visibleText: string;
}

export interface ScreenOCRBlock {
  ref?: number;
  text: string;
  tag: string;
  role: string;
  region: string;
  windowId?: string;
  windowName?: string;
  isFocusedWindow: boolean;
  isInteractive: boolean;
  x: number;
  y: number;
  normX: number;
  normY: number;
  w: number;
  h: number;
  fontSize?: number;
}

export interface ScreenOCRResult {
  timestamp: number;
  viewport: { width: number; height: number };
  focusedWindow: { id: string; name: string } | null;
  activeOverlay: string | null;
  summary: string;
  ocrText: string;
  activeWindowText: string;
  blocks: ScreenOCRBlock[];
  interactiveElements: ScreenElementInfo[];
  imageJpegBase64?: string | null;
}

export interface ScreenSnapshot {
  viewport: { width: number; height: number };
  launcherMode: string;
  theme: string;
  lockScreenVisible: boolean;
  activeOverlay: string | null;
  focusedWindowId: string | null;
  windows: ScreenWindowInfo[];
  interactiveElements: ScreenElementInfo[];
  ocrSummary?: string;
  ocrPreview?: string;
}

export interface PointerTargetOptions {
  ref?: number;
  target?: string;
  x?: number;
  y?: number;
  normX?: number;
  normY?: number;
  button?: 'left' | 'double' | 'right';
  actionLabel?: string;
}

function escapeRegExpStr(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const INTERACTIVE_UI_SELECTOR = [
  'button',
  'a[href]',
  'input:not([type="hidden"])',
  'textarea',
  'select',
  'summary',
  'label[for]',
  '[role="button"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="menuitemcheckbox"]',
  '[role="menuitemradio"]',
  '[role="switch"]',
  '[role="checkbox"]',
  '[role="radio"]',
  '[role="slider"]',
  '[role="option"]',
  '[role="combobox"]',
  '[role="link"]',
  '[role="treeitem"]',
  '[onclick]',
  '[data-action]',
  '[data-tab]',
  '[data-tab-id]',
  '[data-app]',
  '[data-app-id]',
  '[data-win11-app]',
  '[data-macos-app]',
  '[data-desktop-key]',
  '[data-widget-id]',
  '[data-tool]',
  '[data-brush]',
  '[tabindex]:not([tabindex="-1"])',
  '.desktop-icon',
  '.cursor-pointer',
  '[style*="cursor: pointer"]',
  '[style*="cursor:pointer"]',
  '[contenteditable="true"]'
].join(', ');

const OVERLAY_REGION_SELECTORS: Array<[string, string]> = [
  ['#lock-screen', 'Lock Screen'],
  ['#auth-screen', 'Login Screen'],
  ['#mash-global-context-menu', 'Context Menu'],
  ['#desktop-right-click-menu', 'Context Menu'],
  ['#mash-item-context-menu', 'Item Context Menu'],
  ['#mash-widget-gallery-modal', 'Widget Gallery'],
  ['#desktop-wallpaper-modal', 'Wallpaper Picker'],
  ['#desktop-create-file-modal', 'Create Item Modal'],
  ['#mash-shortcuts-helper-modal', 'Shortcuts Modal'],
  ['#command-palette', 'Command Palette'],
  ['#spotlight-overlay', 'Spotlight Search'],
  ['#macos-launchpad-overlay', 'macOS Launchpad'],
  ['#macos-control-center', 'macOS Control Center'],
  ['#win11-power-flyout', 'Windows 11 Power Menu'],
  ['#win11-action-center', 'Windows 11 Action Center'],
  ['#win11-calendar-flyout', 'Windows 11 Calendar'],
  ['#win11-widgets-board', 'Windows 11 Widgets Board'],
  ['#win11-start-menu', 'Windows 11 Start Menu'],
  ['#start-menu', 'Start Menu'],
  ['#quick-settings-panel', 'Quick Settings'],
  ['#notification-panel', 'Notification Center'],
  ['#task-overview-overlay', 'Virtual Desktops Overview'],
  ['#recovery-mode', 'Recovery Console']
];

class AtlasPointerController {
  private cursorEl: HTMLElement | null = null;
  private labelEl: HTMLElement | null = null;
  private rippleEl: HTMLElement | null = null;
  private curX: number = typeof window !== 'undefined' ? Math.round(window.innerWidth * 0.5) : 500;
  private curY: number = typeof window !== 'undefined' ? Math.round(window.innerHeight * 0.5) : 350;
  private hideTimer: ReturnType<typeof setTimeout> | null = null;
  private moveRaf: number | null = null;
  private refMap = new Map<number, HTMLElement>();
  private lastVisualSignature = '';

  private keyboardEl: HTMLElement | null = null;
  private keyHighlightTimer: ReturnType<typeof setTimeout> | null = null;
  private keyboardInactivityTimer: ReturnType<typeof setTimeout> | null = null;
  private heldKeys = new Set<string>();
  private pressReleaseTimers = new Map<string, ReturnType<typeof setTimeout>>();

  public hideKeyboard() {
    if (this.keyboardInactivityTimer) {
      clearTimeout(this.keyboardInactivityTimer);
      this.keyboardInactivityTimer = null;
    }
    if (this.keyHighlightTimer) {
      clearTimeout(this.keyHighlightTimer);
      this.keyHighlightTimer = null;
    }
    if (this.keyboardEl) {
      this.keyboardEl.style.opacity = '0';
      this.keyboardEl.classList.add('pointer-events-none');
      this.keyboardEl.classList.remove('pointer-events-auto');
    }
  }

  public showKeyboard() {
    this.ensureKeyboardDOM();
    if (!this.keyboardEl) return;
    this.keyboardEl.style.opacity = '1';
    this.keyboardEl.classList.remove('pointer-events-none');
    this.keyboardEl.classList.add('pointer-events-auto');
    this.resetKeyboardInactivityTimer();
  }

  private resetKeyboardInactivityTimer() {
    if (this.keyboardInactivityTimer) {
      clearTimeout(this.keyboardInactivityTimer);
    }
    if (this.heldKeys.size > 0) {
      this.keyboardInactivityTimer = null;
      return;
    }
    this.keyboardInactivityTimer = setTimeout(() => {
      if (this.heldKeys.size === 0) {
        this.hideKeyboard();
      }
    }, 5000);
  }

  private ensureKeyboardDOM() {
    if (typeof document === 'undefined') return;
    if (this.keyboardEl && this.keyboardEl.isConnected) return;

    const existing = document.getElementById('atlas-ai-keyboard-hud');
    if (existing) existing.remove();

    const kb = document.createElement('div');
    kb.id = 'atlas-ai-keyboard-hud';
    kb.setAttribute('aria-hidden', 'true');
    kb.className = 'fixed bottom-4 right-4 z-[9998] pointer-events-none select-none transition-all duration-300 opacity-0 bg-slate-950/95 border border-cyan-500/50 rounded-2xl p-2.5 shadow-2xl backdrop-blur-xl flex flex-col space-y-1 w-[460px] max-w-[calc(100vw-2rem)]';
    kb.innerHTML = `
      <!-- Header -->
      <div class="flex items-center justify-between w-full px-1 pb-1 border-b border-white/10">
        <div class="flex items-center space-x-2">
          <span class="w-2 h-2 rounded-full bg-cyan-400 animate-pulse"></span>
          <span class="text-[10px] font-mono font-bold tracking-wider text-cyan-300 uppercase">Atlas Virtual Keyboard</span>
          <span class="text-[9px] font-mono text-slate-400 hidden sm:inline">(5s auto-hide)</span>
        </div>
        <div class="flex items-center space-x-1.5">
          <div id="atlas-key-display" class="px-2 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-[10px] font-mono text-cyan-200 font-bold min-w-[42px] text-center">ready</div>
          <button onclick="window.MashAtlasPointer?.hideKeyboard?.()" class="p-1 text-slate-400 hover:text-white hover:bg-white/10 rounded transition cursor-pointer" title="Hide Keyboard">
            <svg class="w-3 h-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>

      <!-- Function Row: Esc, F1-F12, Del -->
      <div class="grid grid-cols-14 gap-0.5 pt-0.5 text-[8.5px] font-mono text-slate-300">
        <div class="kb-key px-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="Escape">Esc</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F1">F1</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F2">F2</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F3">F3</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F4">F4</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F5">F5</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F6">F6</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F7">F7</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F8">F8</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F9">F9</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F10">F10</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F11">F11</div>
        <div class="kb-key px-0.5 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="F12">F12</div>
        <div class="kb-key px-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="Delete">Del</div>
      </div>

      <!-- Numbers Row: ~ 1 2 3 4 5 6 7 8 9 0 - = Backspace -->
      <div class="grid grid-cols-14 gap-0.5 text-[9px] font-mono text-slate-300">
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="\`">~ &#96;</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="1">1 !</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="2">2 @</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="3">3 #</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="4">4 $</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="5">5 %</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="6">6 ^</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="7">7 &</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="8">8 *</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="9">9 (</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="0">0 )</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="-">- _</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="=">= +</div>
        <div class="kb-key py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[8px]" data-k="Backspace">⌫</div>
      </div>

      <!-- QWERTY Row -->
      <div class="flex items-center space-x-0.5 text-[9px] font-mono text-slate-300 w-full">
        <div class="kb-key w-10 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[8px]" data-k="Tab">Tab</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="q">Q</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="w">W</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="e">E</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="r">R</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="t">T</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="y">Y</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="u">U</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="i">I</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="o">O</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="p">P</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="[">[ {</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="]">] }</div>
        <div class="kb-key w-9 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[8px]" data-k="\\">\\ |</div>
      </div>

      <!-- Home Row: Caps, A-L, ;, ', Enter -->
      <div class="flex items-center space-x-0.5 text-[9px] font-mono text-slate-300 w-full">
        <div class="kb-key w-11 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[8px]" data-k="CapsLock">Caps</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="a">A</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="s">S</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="d">D</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="f">F</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="g">G</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="h">H</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="j">J</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="k">K</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="l">L</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k=";">; :</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="'">' "</div>
        <div class="kb-key w-12 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[8px] font-bold text-cyan-300" data-k="Enter">↵ Enter</div>
      </div>

      <!-- Shift Row: Shift, Z-M, ,, ., /, Shift -->
      <div class="flex items-center space-x-0.5 text-[9px] font-mono text-slate-300 w-full">
        <div class="kb-key w-12 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[8px]" data-k="Shift">⇧ Shift</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="z">Z</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="x">X</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="c">C</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="v">V</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="b">B</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="n">N</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="m">M</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k=",">, &lt;</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k=".">. &gt;</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="/">/ ?</div>
        <div class="kb-key w-12 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[8px]" data-k="Shift">⇧ Shift</div>
      </div>

      <!-- Bottom Row: Ctrl, Win, Alt, Space, Alt, Ctrl, Arrows -->
      <div class="flex items-center space-x-0.5 text-[8.5px] font-mono text-slate-300 w-full">
        <div class="kb-key w-9 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="Control">Ctrl</div>
        <div class="kb-key w-8 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="Meta">Win</div>
        <div class="kb-key w-8 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="Alt">Alt</div>
        <div class="kb-key flex-1 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 font-sans text-[9px]" data-k=" ">Space</div>
        <div class="kb-key w-8 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="Alt">Alt</div>
        <div class="kb-key w-9 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50" data-k="Control">Ctrl</div>
        <div class="kb-key w-7 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[9px]" data-k="ArrowLeft">◄</div>
        <div class="kb-key w-7 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[9px]" data-k="ArrowUp">▲</div>
        <div class="kb-key w-7 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[9px]" data-k="ArrowDown">▼</div>
        <div class="kb-key w-7 py-1 rounded bg-slate-900 border border-white/10 text-center cursor-pointer hover:border-cyan-400/50 text-[9px]" data-k="ArrowRight">►</div>
      </div>
    `;

    // Click handler on keyboard buttons so user can click them as well
    kb.querySelectorAll<HTMLElement>('.kb-key').forEach(el => {
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        const key = el.getAttribute('data-k');
        if (key) {
          this.pressKey(key);
        }
      });
    });

    document.body.appendChild(kb);
    this.keyboardEl = kb;
  }

  private normalizeKeySpec(rawKey: string): { key: string; code: string; keyCode: number; label: string; isPrintable: boolean } {
    const k = String(rawKey ?? '');
    const lower = k.trim().toLowerCase();

    if (k === ' ' || lower === 'space' || lower === 'spacebar') {
      return { key: ' ', code: 'Space', keyCode: 32, label: 'Space', isPrintable: true };
    }
    const specialMap: Record<string, { key: string; code: string; keyCode: number; label?: string }> = {
      arrowup: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
      up: { key: 'ArrowUp', code: 'ArrowUp', keyCode: 38 },
      arrowdown: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
      down: { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 },
      arrowleft: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
      left: { key: 'ArrowLeft', code: 'ArrowLeft', keyCode: 37 },
      arrowright: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
      right: { key: 'ArrowRight', code: 'ArrowRight', keyCode: 39 },
      enter: { key: 'Enter', code: 'Enter', keyCode: 13 },
      return: { key: 'Enter', code: 'Enter', keyCode: 13 },
      escape: { key: 'Escape', code: 'Escape', keyCode: 27 },
      esc: { key: 'Escape', code: 'Escape', keyCode: 27 },
      backspace: { key: 'Backspace', code: 'Backspace', keyCode: 8 },
      tab: { key: 'Tab', code: 'Tab', keyCode: 9 },
      shift: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 },
      shiftleft: { key: 'Shift', code: 'ShiftLeft', keyCode: 16 },
      shiftright: { key: 'Shift', code: 'ShiftRight', keyCode: 16 },
      control: { key: 'Control', code: 'ControlLeft', keyCode: 17, label: 'Ctrl' },
      ctrl: { key: 'Control', code: 'ControlLeft', keyCode: 17, label: 'Ctrl' },
      controlleft: { key: 'Control', code: 'ControlLeft', keyCode: 17, label: 'Ctrl' },
      controlright: { key: 'Control', code: 'ControlRight', keyCode: 17, label: 'Ctrl' },
      alt: { key: 'Alt', code: 'AltLeft', keyCode: 18 },
      altleft: { key: 'Alt', code: 'AltLeft', keyCode: 18 },
      altright: { key: 'Alt', code: 'AltRight', keyCode: 18 },
      meta: { key: 'Meta', code: 'MetaLeft', keyCode: 91, label: 'Win' },
      win: { key: 'Meta', code: 'MetaLeft', keyCode: 91, label: 'Win' },
      cmd: { key: 'Meta', code: 'MetaLeft', keyCode: 91, label: 'Cmd' },
      command: { key: 'Meta', code: 'MetaLeft', keyCode: 91, label: 'Cmd' },
      delete: { key: 'Delete', code: 'Delete', keyCode: 46, label: 'Del' },
      del: { key: 'Delete', code: 'Delete', keyCode: 46, label: 'Del' },
      capslock: { key: 'CapsLock', code: 'CapsLock', keyCode: 20, label: 'Caps' }
    };
    if (specialMap[lower]) {
      const s = specialMap[lower];
      return { key: s.key, code: s.code, keyCode: s.keyCode, label: s.label || s.key, isPrintable: false };
    }
    const fMatch = lower.match(/^f([1-9]|1[0-2])$/);
    if (fMatch) {
      const num = parseInt(fMatch[1], 10);
      const fk = `F${num}`;
      return { key: fk, code: fk, keyCode: 111 + num, label: fk, isPrintable: false };
    }
    if (k.length === 1) {
      if (k >= '0' && k <= '9') {
        return { key: k, code: `Digit${k}`, keyCode: k.charCodeAt(0), label: k, isPrintable: true };
      }
      if (/^[a-zA-Z]$/.test(k)) {
        const up = k.toUpperCase();
        return { key: k, code: `Key${up}`, keyCode: up.charCodeAt(0), label: up, isPrintable: true };
      }
      const punctMap: Record<string, { code: string; keyCode: number }> = {
        '`': { code: 'Backquote', keyCode: 192 }, '~': { code: 'Backquote', keyCode: 192 },
        '-': { code: 'Minus', keyCode: 189 }, '_': { code: 'Minus', keyCode: 189 },
        '=': { code: 'Equal', keyCode: 187 }, '+': { code: 'Equal', keyCode: 187 },
        '[': { code: 'BracketLeft', keyCode: 219 }, '{': { code: 'BracketLeft', keyCode: 219 },
        ']': { code: 'BracketRight', keyCode: 221 }, '}': { code: 'BracketRight', keyCode: 221 },
        '\\': { code: 'Backslash', keyCode: 220 }, '|': { code: 'Backslash', keyCode: 220 },
        ';': { code: 'Semicolon', keyCode: 186 }, ':': { code: 'Semicolon', keyCode: 186 },
        "'": { code: 'Quote', keyCode: 222 }, '"': { code: 'Quote', keyCode: 222 },
        ',': { code: 'Comma', keyCode: 188 }, '<': { code: 'Comma', keyCode: 188 },
        '.': { code: 'Period', keyCode: 190 }, '>': { code: 'Period', keyCode: 190 },
        '/': { code: 'Slash', keyCode: 191 }, '?': { code: 'Slash', keyCode: 191 }
      };
      if (punctMap[k]) {
        return { key: k, code: punctMap[k].code, keyCode: punctMap[k].keyCode, label: k, isPrintable: true };
      }
      return { key: k, code: `Key${k.toUpperCase()}`, keyCode: k.toUpperCase().charCodeAt(0), label: k, isPrintable: true };
    }
    return { key: k, code: k, keyCode: 0, label: k, isPrintable: false };
  }

  private setKeyElActive(el: HTMLElement, active: boolean) {
    if (active) {
      el.classList.remove('bg-slate-900', 'border-white/10', 'hover:border-cyan-400/50');
      el.classList.add('bg-cyan-400', 'text-slate-950', 'font-bold', 'border-cyan-200', 'shadow-[0_0_10px_#22d3ee]', 'scale-105', 'transition');
    } else {
      el.classList.remove('bg-cyan-400', 'text-slate-950', 'font-bold', 'border-cyan-200', 'shadow-[0_0_10px_#22d3ee]', 'scale-105');
      el.classList.add('bg-slate-900', 'border-white/10', 'hover:border-cyan-400/50');
    }
  }

  private matchKeyboardKeyEl(el: HTMLElement, normalizedKey: string): boolean {
    const cleanK = normalizedKey.toLowerCase();
    const symbolMap: Record<string, string> = {
      '~': '`', '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0',
      '_': '-', '+': '=', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/',
      'esc': 'escape', 'ctrl': 'control', 'win': 'meta', 'cmd': 'meta', 'command': 'meta', 'return': 'enter', 'space': ' '
    };
    const targetKey = symbolMap[cleanK] || cleanK;
    const kVal = (el.getAttribute('data-k') || '').toLowerCase();
    return kVal === cleanK || kVal === targetKey;
  }

  private syncKeyboardHighlights(displayLabel?: string, ephemeral = false) {
    if (!this.keyboardEl) return;
    const display = this.keyboardEl.querySelector('#atlas-key-display');
    const keys = Array.from(this.keyboardEl.querySelectorAll<HTMLElement>('.kb-key'));
    const activeSet = new Set(this.heldKeys);

    keys.forEach((el) => {
      let matched = false;
      for (const hk of activeSet) {
        if (this.matchKeyboardKeyEl(el, hk)) {
          matched = true;
          break;
        }
      }
      this.setKeyElActive(el, matched);
    });

    if (display) {
      if (activeSet.size > 0 || (ephemeral && displayLabel)) {
        const text = activeSet.size > 0
          ? Array.from(activeSet).map(k => this.normalizeKeySpec(k).label).join(' + ')
          : (displayLabel || 'ready');
        display.textContent = text.length > 14 ? text.slice(0, 13) + '…' : text;
        display.className = 'px-2 py-0.5 rounded-lg bg-cyan-400 border border-cyan-200 text-[10px] font-mono text-slate-950 font-extrabold min-w-[42px] text-center shadow-[0_0_10px_#22d3ee]';
      } else {
        display.textContent = 'ready';
        display.className = 'px-2 py-0.5 rounded-lg bg-cyan-500/20 border border-cyan-400/50 text-[10px] font-mono text-cyan-200 font-bold min-w-[42px] text-center';
      }
    }
  }

  public highlightKey(key: string) {
    this.showKeyboard();
    if (!this.keyboardEl) return;
    const spec = this.normalizeKeySpec(key);
    const keys = Array.from(this.keyboardEl.querySelectorAll<HTMLElement>('.kb-key'));
    keys.forEach((el) => {
      const matched = this.matchKeyboardKeyEl(el, spec.key) || this.heldKeys.has((el.getAttribute('data-k') || '').toLowerCase());
      this.setKeyElActive(el, matched);
    });
    const display = this.keyboardEl.querySelector('#atlas-key-display');
    if (display) {
      const label = spec.label;
      display.textContent = label.length > 12 ? label.slice(0, 11) + '…' : label;
      display.className = 'px-2 py-0.5 rounded-lg bg-cyan-400 border border-cyan-200 text-[10px] font-mono text-slate-950 font-extrabold min-w-[42px] text-center shadow-[0_0_10px_#22d3ee]';
    }

    if (this.keyHighlightTimer) clearTimeout(this.keyHighlightTimer);
    this.keyHighlightTimer = setTimeout(() => {
      this.syncKeyboardHighlights();
    }, 550);

    // Keep active for 5s of inactivity, then auto-hide (unless keys are held)
    this.resetKeyboardInactivityTimer();
  }

  private ensureCursorDOM() {
    if (typeof document === 'undefined') return;
    if (this.cursorEl && this.cursorEl.isConnected) return;

    const existing = document.getElementById('atlas-ai-cursor');
    if (existing) existing.remove();

    const wrapper = document.createElement('div');
    wrapper.id = 'atlas-ai-cursor';
    wrapper.setAttribute('aria-hidden', 'true');
    wrapper.className = 'fixed top-0 left-0 z-[9999] pointer-events-none select-none transition-opacity duration-300 opacity-0';
    wrapper.style.transform = `translate3d(${this.curX}px, ${this.curY}px, 0)`;

    wrapper.innerHTML = `
      <div class="relative -translate-x-[2px] -translate-y-[2px]">
        <div id="atlas-ai-click-ripple" class="absolute -left-3 -top-3 w-7 h-7 rounded-full border-2 border-cyan-400 opacity-0 scale-50 pointer-events-none"></div>
        <svg width="26" height="26" viewBox="0 0 26 26" fill="none" class="drop-shadow-[0_3px_10px_rgba(34,211,238,0.65)]">
          <path d="M3 2.5L21.5 11.2L13.5 14.1L10.4 22L3 2.5Z" fill="#0f172a" stroke="#22d3ee" stroke-width="1.8" stroke-linejoin="round"/>
          <path d="M5.5 5.6L17.8 11.4L12.3 13.4L10.2 18.7L5.5 5.6Z" fill="#6366f1" fill-opacity="0.85"/>
        </svg>
        <div id="atlas-ai-cursor-label" class="absolute left-5 top-4 px-2 py-0.5 rounded-full bg-slate-950/90 border border-cyan-400/50 text-[10px] font-semibold tracking-wide text-cyan-200 whitespace-nowrap shadow-lg backdrop-blur-md">
          ATLAS
        </div>
      </div>
    `;

    document.body.appendChild(wrapper);
    this.cursorEl = wrapper;
    this.labelEl = wrapper.querySelector('#atlas-ai-cursor-label');
    this.rippleEl = wrapper.querySelector('#atlas-ai-click-ripple');
  }

  public show(label?: string) {
    this.ensureCursorDOM();
    if (!this.cursorEl) return;
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.labelEl) {
      this.labelEl.textContent = label ? `ATLAS • ${label.slice(0, 28)}` : 'ATLAS';
    }
    this.cursorEl.style.opacity = '1';
    this.scheduleAutoHide(9000);
  }

  public hide() {
    if (this.hideTimer) {
      clearTimeout(this.hideTimer);
      this.hideTimer = null;
    }
    if (this.cursorEl) {
      this.cursorEl.style.opacity = '0';
    }
  }

  private scheduleAutoHide(ms: number) {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => {
      if (this.cursorEl) this.cursorEl.style.opacity = '0';
    }, ms);
  }

  private triggerClickRipple(button: 'left' | 'double' | 'right' = 'left') {
    if (!this.rippleEl) return;
    const colorClass = button === 'right' ? 'border-amber-400' : button === 'double' ? 'border-violet-400' : 'border-cyan-400';
    this.rippleEl.className = `absolute -left-3 -top-3 w-7 h-7 rounded-full border-2 ${colorClass} pointer-events-none`;
    this.rippleEl.animate(
      [
        { opacity: 0.95, transform: 'scale(0.45)' },
        { opacity: 0, transform: button === 'double' ? 'scale(2.4)' : 'scale(1.9)' }
      ],
      { duration: 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    );
  }

  public animateTo(targetX: number, targetY: number, durationMs = 260, label?: string): Promise<void> {
    this.show(label);
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const tx = Math.max(2, Math.min(vw - 4, Math.round(targetX)));
    const ty = Math.max(2, Math.min(vh - 4, Math.round(targetY)));

    if (this.moveRaf) {
      cancelAnimationFrame(this.moveRaf);
      this.moveRaf = null;
    }

    const startX = this.curX;
    const startY = this.curY;
    const dist = Math.hypot(tx - startX, ty - startY);
    const dur = dist < 8 ? 40 : Math.min(460, Math.max(140, durationMs));
    const startTs = performance.now();

    return new Promise((resolve) => {
      const tick = (now: number) => {
        const t = Math.min(1, (now - startTs) / dur);
        const eased = 1 - Math.pow(1 - t, 3);
        this.curX = startX + (tx - startX) * eased;
        this.curY = startY + (ty - startY) * eased;
        if (this.cursorEl) {
          this.cursorEl.style.transform = `translate3d(${this.curX.toFixed(1)}px, ${this.curY.toFixed(1)}px, 0)`;
        }
        if (t < 1) {
          this.moveRaf = requestAnimationFrame(tick);
        } else {
          this.curX = tx;
          this.curY = ty;
          this.moveRaf = null;
          resolve();
        }
      };
      this.moveRaf = requestAnimationFrame(tick);
    });
  }

  // --------------------------------------------------------------------------
  // Live Screen Inspection & Interactive Element Map
  // --------------------------------------------------------------------------

  private isElementStyleVisible(el: HTMLElement): boolean {
    if (!el || !el.isConnected) return false;
    if (el.id === 'atlas-ai-cursor' || el.closest('#atlas-ai-cursor')) return false;
    if (el.id === 'atlas-ai-keyboard-hud' || el.closest('#atlas-ai-keyboard-hud')) return false;

    let cur: HTMLElement | null = el;
    while (cur && cur !== document.documentElement) {
      if (cur.classList.contains('hidden')) return false;
      const st = window.getComputedStyle(cur);
      if (st.display === 'none' || st.visibility === 'hidden' || parseFloat(st.opacity || '1') === 0) {
        return false;
      }
      cur = cur.parentElement;
    }

    const rect = el.getBoundingClientRect();
    if (rect.width < 3 || rect.height < 3) return false;
    return true;
  }

  private isElementVisible(el: HTMLElement): boolean {
    if (!this.isElementStyleVisible(el)) return false;
    const rect = el.getBoundingClientRect();
    if (rect.right <= 0 || rect.bottom <= 0 || rect.left >= window.innerWidth || rect.top >= window.innerHeight) {
      return false;
    }
    return true;
  }

  private isAuthOrLockScreenVisible(): boolean {
    const authEl = document.getElementById('auth-screen');
    const lockEl = document.getElementById('lock-screen');
    return Boolean((authEl && this.isElementVisible(authEl)) || (lockEl && this.isElementVisible(lockEl)));
  }

  private extractLucideIconName(el: HTMLElement): string {
    const iconEl = el.matches('[data-lucide], svg')
      ? el
      : (el.querySelector('[data-lucide], svg.lucide, svg') as HTMLElement | null);
    if (!iconEl) return '';
    const dataName = iconEl.getAttribute('data-lucide');
    if (dataName) return dataName.replace(/[-_]+/g, ' ').trim();
    const cls = typeof iconEl.className === 'string'
      ? iconEl.className
      : String((iconEl.className as any)?.baseVal || '');
    const m = cls.match(/\blucide-([a-z0-9-]+)\b/i);
    if (m?.[1] && m[1] !== 'icon') return m[1].replace(/[-_]+/g, ' ').trim();
    return '';
  }

  private inferLabelFromOnclick(onclickAttr: string): string {
    if (!onclickAttr) return '';
    const colorMatch = onclickAttr.match(/setAccentColor\(['"](#[0-9a-f]{3,8})['"]\)/i);
    if (colorMatch?.[1]) return `Accent color ${colorMatch[1]}`;
    const tabMatch = onclickAttr.match(/switchTab\(['"]([^'"]+)['"]\)/i);
    if (tabMatch?.[1]) return `${tabMatch[1]} tab`;
    const widgetMatch = onclickAttr.match(/addWidget\(['"]([^'"]+)['"]/i);
    if (widgetMatch?.[1]) return `Add ${widgetMatch[1].replace(/_/g, ' ')} widget`;
    const appMatch = onclickAttr.match(/apps\?\.open\(['"]([^'"]+)['"]\)/i);
    if (appMatch?.[1]) return `Open ${appMatch[1]}`;
    const wmMatch = onclickAttr.match(/wm\.([a-zA-Z]+)\(/);
    if (wmMatch?.[1]) return wmMatch[1].replace(/([A-Z])/g, ' $1').trim().toLowerCase();
    return '';
  }

  private findNearbyFieldLabel(el: HTMLElement): string {
    if (el.id) {
      try {
        const assocLabel = document.querySelector(`label[for="${CSS.escape(el.id)}"]`) as HTMLElement | null;
        const txt = (assocLabel?.innerText || assocLabel?.textContent || '').replace(/\s+/g, ' ').trim();
        if (txt) return txt;
      } catch {}
    }
    const wrapLabel = el.closest('label') as HTMLElement | null;
    if (wrapLabel && wrapLabel !== el) {
      const txt = (wrapLabel.innerText || wrapLabel.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt) return txt;
    }
    const prev = el.previousElementSibling as HTMLElement | null;
    if (prev) {
      const txt = (prev.innerText || prev.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt && txt.length <= 45) return txt;
    }
    const parent = el.parentElement;
    if (parent && parent.children.length <= 3) {
      const sibling = Array.from(parent.children).find(c => c !== el && !c.matches('input, select, textarea, button')) as HTMLElement | undefined;
      const txt = (sibling?.innerText || sibling?.textContent || '').replace(/\s+/g, ' ').trim();
      if (txt && txt.length <= 45) return txt;
    }
    return '';
  }

  private getElementLabel(el: HTMLElement): string {
    const aria = el.getAttribute('aria-label')?.trim();
    const title = el.getAttribute('title')?.trim();
    const dataTooltip = (el.getAttribute('data-tooltip') || el.getAttribute('data-title') || el.getAttribute('data-label') || '').trim();
    const placeholder = (el as HTMLInputElement).placeholder?.trim();
    const alt = el.getAttribute('alt')?.trim();
    const inner = (el.innerText || '').replace(/\s+/g, ' ').trim();
    const textFallback = (el.textContent || '').replace(/\s+/g, ' ').trim();
    const tag = el.tagName.toLowerCase();

    let label = '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const nearby = this.findNearbyFieldLabel(el);
      label = aria || title || nearby || placeholder || dataTooltip || alt || el.getAttribute('name') || '';
    } else {
      label = aria || title || dataTooltip || inner || (textFallback && textFallback.length <= 80 ? textFallback : '') || placeholder || alt || '';
    }

    if (!label) {
      const ds = el.dataset || {};
      const dsVal = ds.launcherFullname || ds.action || ds.appId || ds.app || ds.win11App || ds.macosApp || ds.tabId || ds.tab || ds.tool || ds.brush || ds.desktopKey || ds.widgetId || '';
      if (dsVal) label = dsVal.replace(/[-_]+/g, ' ').trim();
    }

    if (!label) {
      const onclickHint = this.inferLabelFromOnclick(el.getAttribute('onclick') || '');
      if (onclickHint) label = onclickHint;
    }

    if (!label) {
      const iconName = this.extractLucideIconName(el);
      if (iconName) label = iconName;
    }

    if (!label && el.id) {
      label = el.id.replace(/^(win|tb|set|qs|macos|win11)-?/i, '').replace(/[-_]+/g, ' ').trim() || el.id;
    }

    if (!label) label = tag;
    return label.slice(0, 85);
  }

  private detectRegion(el: HTMLElement): string {
    if (el.closest('#lock-screen') || el.closest('#auth-screen')) return 'Lock/Login Screen';
    if (el.closest('#mash-global-context-menu, #desktop-right-click-menu, #mash-item-context-menu, .context-menu, #context-menu')) return 'Context Menu';
    if (el.closest('#mash-widget-gallery-modal, #desktop-wallpaper-modal, #desktop-create-file-modal, #mash-shortcuts-helper-modal, #mashos-dialog-input, [role="dialog"], [aria-modal="true"]')) return 'Modal Dialog';
    if (el.closest('#spotlight-overlay, #command-palette')) return 'Spotlight / Palette';
    if (el.closest('#start-menu, #win11-start-menu, #macos-launchpad-overlay')) return 'Start Menu / Launchpad';
    if (el.closest('#notification-panel, #notif-center, #win11-action-center, #win11-calendar-flyout')) return 'Notifications / Action Center';
    if (el.closest('#quick-settings-panel, #macos-control-center, #win11-widgets-board, #win11-power-flyout')) return 'Quick Settings / Control Center';
    if (el.closest('.macos-menu-dropdown')) return 'Menu Dropdown';
    if (el.closest('#task-overview-overlay, #mash-overview-grid-wrap')) return 'Task Overview';
    const winEl = el.closest('.draggable-window') as HTMLElement | null;
    if (winEl) {
      const winId = winEl.id.replace(/^win-/, '');
      const wm = (window as any).MashCore?.wm;
      const wObj = Array.isArray(wm?.windows) ? wm.windows.find((w: any) => w.id === winId) : null;
      return `Window:${wObj?.name || winId}`;
    }
    if (el.closest('#desktop-widgets-layer, .desktop-widget')) return 'Desktop Widgets';
    if (el.closest('#desktop-shortcuts, #desktop-icons-layer')) return 'Desktop Icons';
    if (el.closest('#win11-taskbar')) return 'Taskbar';
    if (el.closest('header, #macos-topbar')) return 'Top Bar';
    if (el.closest('aside, #macos-dock')) return 'Dock';
    return 'Desktop';
  }

  private detectActiveOverlay(): string | null {
    for (const [sel, name] of OVERLAY_REGION_SELECTORS) {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (el && this.isElementVisible(el)) return name;
    }
    const modal = document.querySelector('[role="dialog"], [aria-modal="true"]') as HTMLElement | null;
    if (modal && this.isElementVisible(modal)) return 'Dialog Overlay';
    return null;
  }

  private isClickableInSameLayer(el: HTMLElement, hitEl: HTMLElement | null): boolean {
    if (!hitEl) return true;
    if (hitEl === el || el.contains(hitEl) || hitEl.closest('#atlas-ai-cursor') || hitEl.closest('#atlas-ai-keyboard-hud')) {
      return true;
    }
    if (hitEl.contains(el)) {
      const hitZ = parseInt(window.getComputedStyle(hitEl).zIndex || '0', 10) || 0;
      const isBackdrop = hitEl.matches('#lock-screen, #auth-screen, #command-palette, #spotlight-overlay, #macos-launchpad-overlay, #task-overview-overlay');
      if (!isBackdrop && hitZ < 100) return true;
    }
    return false;
  }

  private isElementOccluded(el: HTMLElement, rect: DOMRect, vw: number, vh: number): boolean {
    const cx = Math.max(1, Math.min(vw - 2, Math.round(rect.left + rect.width / 2)));
    const cy = Math.max(1, Math.min(vh - 2, Math.round(rect.top + rect.height / 2)));
    const lx = Math.max(1, Math.min(vw - 2, Math.round(rect.left + Math.min(6, rect.width / 4))));
    const rx = Math.max(1, Math.min(vw - 2, Math.round(rect.right - Math.min(6, rect.width / 4))));

    const points: Array<[number, number]> = [[cx, cy]];
    if (rect.width >= 16) {
      points.push([lx, cy], [rx, cy]);
    }
    for (const [px, py] of points) {
      const topEl = document.elementFromPoint(px, py) as HTMLElement | null;
      if (this.isClickableInSameLayer(el, topEl)) {
        return false;
      }
    }
    return true;
  }

  private isInScrollableContainer(el: HTMLElement): boolean {
    let cur = el.parentElement;
    while (cur && cur !== document.body) {
      const st = window.getComputedStyle(cur);
      if (/(auto|scroll|clip|hidden)/.test(st.overflowY) && cur.scrollHeight > cur.clientHeight + 6) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  }

  public isSensitiveOrDestructiveElement(el: HTMLElement | null, label: string): boolean {
    const raw = [
      label,
      el?.id || '',
      el?.getAttribute('aria-label') || '',
      el?.getAttribute('title') || '',
      el?.getAttribute('onclick') || ''
    ].join(' ').toLowerCase();

    if (/^(close|cancel|done|ok|dismiss|back|minimize|maximize|restore)\b/.test(label.trim().toLowerCase())) {
      return false;
    }
    if (/\b(empty[\s_-]*trash|permanently[\s_-]*delete|delete[\s_-]*forever|factory[\s_-]*reset|wipe[\s_-]*all|clear[\s_-]*all[\s_-]*data|erase[\s_-]*all|reset[\s_-]*(mashos|os|all)|delete[\s_-]*account|delete[\s_-]*user|revoke[\s_-]*all)\b/i.test(raw)) {
      return true;
    }
    if (/\b(shut[\s_-]*down|shutdown|reload[\s_-]*os|restart[\s_-]*os|sign[\s_-]*out|log[\s_-]*out|logout)\b/i.test(raw)) {
      return true;
    }
    if (/\b(change[\s_-]*password|reset[\s_-]*password|reset[\s_-]*pin|delete[\s_-]*api[\s_-]*key|remove[\s_-]*secret)\b/i.test(raw)) {
      return true;
    }
    if (/deleteItem|emptyTrash|recovery\.shutdown|recovery\.reloadOS|auth\.logout/i.test(el?.getAttribute('onclick') || '')) {
      return true;
    }
    return false;
  }

  public inspectScreen(
    maxElements = 240,
    opts?: { region?: string; includeOffscreenScrollable?: boolean }
  ): ScreenSnapshot {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const wm = (window as any).MashCore?.wm;
    const focusedWinId = wm?.getFocusedWindow?.()?.id || wm?.activeWindow?.id || null;
    const lockScreenVisible = this.isAuthOrLockScreenVisible();
    const includeOffscreenScrollable = opts?.includeOffscreenScrollable !== false;
    const regionFilter = opts?.region ? String(opts.region).toLowerCase().trim() : '';

    const windows: ScreenWindowInfo[] = Array.isArray(wm?.windows)
      ? wm.windows
          .map((w: any) => {
            const el = w.el as HTMLElement | undefined;
            const rect = el ? el.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
            const minimized = !el || el.classList.contains('hidden');
            const zIndex = el ? (parseInt(window.getComputedStyle(el).zIndex || '0', 10) || 0) : 0;
            const bodyEl = document.getElementById(`win-body-${w.id}`);
            const visibleText = !minimized && bodyEl
              ? (bodyEl.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 600)
              : '';
            return {
              id: String(w.id),
              name: String(w.name || w.id),
              zIndex,
              focused: w.id === focusedWinId,
              minimized,
              maximized: Boolean(w.maximized),
              workspaceId: Number(w.workspaceId || 1),
              x: Math.round(rect.left),
              y: Math.round(rect.top),
              w: Math.round(rect.width),
              h: Math.round(rect.height),
              visibleText
            };
          })
          .sort((a: ScreenWindowInfo, b: ScreenWindowInfo) => b.zIndex - a.zIndex)
      : [];

    this.refMap.clear();
    const interactiveElements: ScreenElementInfo[] = [];
    const activeOverlay = this.detectActiveOverlay();

    const rawNodes = Array.from(document.querySelectorAll(INTERACTIVE_UI_SELECTOR)) as HTMLElement[];
    const seenElSet = new Set<HTMLElement>();

    const candidates: Array<{
      el: HTMLElement;
      rect: DOMRect;
      cx: number;
      cy: number;
      offscreen: boolean;
      priority: number;
      region: string;
    }> = [];

    for (const el of rawNodes) {
      if (seenElSet.has(el)) continue;
      if (!this.isElementStyleVisible(el)) continue;

      if (lockScreenVisible) {
        if (!el.closest('#auth-screen, #lock-screen')) continue;
      } else if (el.closest('#auth-screen, #lock-screen')) {
        continue;
      }

      const rect = el.getBoundingClientRect();
      // Skip full-screen backdrop containers marked cursor-pointer unless semantic interactive tags
      if (!el.matches('button, a[href], input, textarea, select') && rect.width > vw * 0.85 && rect.height > vh * 0.85) {
        continue;
      }

      // Skip purely decorative child wrappers inside <button> or <a> (e.g., tooltip spans, inner div flex boxes)
      const parentInteractive = el.parentElement?.closest('button, a[href], label[for]') as HTMLElement | null;
      if (parentInteractive && el !== parentInteractive && !el.matches('input, select, textarea, button')) {
        continue;
      }

      // Avoid double-counting a clickable wrapper and child when they occupy the exact same box
      const parentCursor = el.parentElement?.closest('.cursor-pointer, [role="button"], [onclick]') as HTMLElement | null;
      if (parentCursor && seenElSet.has(parentCursor)) {
        const pr = parentCursor.getBoundingClientRect();
        if (Math.abs(rect.width - pr.width) <= 4 && Math.abs(rect.height - pr.height) <= 4) {
          continue;
        }
      }

      const isInsideFocusedWin = Boolean(focusedWinId && el.closest(`#win-${focusedWinId}`));
      const isInsideActivePopup = Boolean(el.closest(
        '#mash-global-context-menu, #desktop-right-click-menu, #mash-item-context-menu, #mash-widget-gallery-modal, #desktop-wallpaper-modal, #desktop-create-file-modal, #mash-shortcuts-helper-modal, #start-menu, #win11-start-menu, #spotlight-overlay, #command-palette, #notification-panel, #quick-settings-panel, #win11-widgets-board, #win11-action-center, #win11-calendar-flyout, #win11-power-flyout, #macos-control-center, #macos-launchpad-overlay, .macos-menu-dropdown, [role="dialog"], [aria-modal="true"]'
      ));

      const onscreen = rect.right > 0 && rect.bottom > 0 && rect.left < vw && rect.top < vh;
      let offscreen = !onscreen;

      if (onscreen) {
        const occluded = this.isElementOccluded(el, rect, vw, vh);
        if (occluded) {
          // If inside focused window or open menu/modal and clipped inside a scroll box, allow as scrollableOffscreen
          if (includeOffscreenScrollable && (isInsideFocusedWin || isInsideActivePopup) && this.isInScrollableContainer(el)) {
            offscreen = true;
          } else {
            continue;
          }
        }
      } else {
        if (!includeOffscreenScrollable || (!isInsideFocusedWin && !isInsideActivePopup)) {
          continue;
        }
      }

      const region = this.detectRegion(el);
      if (regionFilter && !region.toLowerCase().includes(regionFilter)) {
        continue;
      }

      seenElSet.add(el);
      const cx = Math.round(rect.left + rect.width / 2);
      const cy = Math.round(rect.top + rect.height / 2);

      let priority = offscreen ? 1 : 12;
      if (isInsideActivePopup) priority += 20;
      if (isInsideFocusedWin) priority += 14;
      if (el.closest('header, aside, #win11-taskbar, #macos-topbar, #macos-dock')) priority += 8;
      if (el.closest('#desktop-widgets-layer, #desktop-shortcuts')) priority += 4;
      if (el.matches('button, input, select, textarea, [role="button"], [role="tab"], [role="switch"]')) priority += 2;

      candidates.push({ el, rect, cx, cy, offscreen, priority, region });
    }

    candidates.sort((a, b) => b.priority - a.priority);

    for (const item of candidates) {
      if (interactiveElements.length >= maxElements) break;
      const el = item.el;
      const ref = interactiveElements.length + 1;
      this.refMap.set(ref, el);

      const inputEl = el as HTMLInputElement;
      const tag = el.tagName.toLowerCase();
      const role = el.getAttribute('role');
      const type = tag === 'input'
        ? `input:${inputEl.type || 'text'}`
        : role || (el.classList.contains('desktop-icon') ? 'desktop-icon' : tag);

      const info: ScreenElementInfo = {
        ref,
        label: this.getElementLabel(el),
        type,
        region: item.region,
        x: item.cx,
        y: item.cy,
        normX: Math.round((item.cx / vw) * 1000),
        normY: Math.round((item.cy / vh) * 1000),
        w: Math.round(item.rect.width),
        h: Math.round(item.rect.height)
      };
      if (el.id) info.id = el.id;
      if (item.offscreen) info.offscreen = true;

      if (tag === 'input' || tag === 'textarea' || tag === 'select') {
        if (inputEl.type === 'checkbox' || inputEl.type === 'radio') {
          info.checked = Boolean(inputEl.checked);
        } else if (inputEl.type === 'range') {
          info.value = String(inputEl.value);
          info.min = inputEl.min || '0';
          info.max = inputEl.max || '100';
          info.step = inputEl.step || '1';
        } else if (inputEl.type !== 'password' && inputEl.value) {
          info.value = String(inputEl.value).slice(0, 60);
        }
        if (tag === 'select') {
          const selEl = el as HTMLSelectElement;
          info.options = Array.from(selEl.options).slice(0, 12).map(o => o.text.trim() || o.value);
        }
      } else if (role === 'switch' || role === 'checkbox' || role === 'radio') {
        const ariaChecked = el.getAttribute('aria-checked');
        if (ariaChecked === 'true' || ariaChecked === 'false') {
          info.checked = ariaChecked === 'true';
        }
      }

      if ((inputEl as any).disabled || el.getAttribute('aria-disabled') === 'true') {
        info.disabled = true;
      }

      interactiveElements.push(info);
    }

    const bodyCls = document.body.className || '';
    const themeMatch = bodyCls.match(/theme-([a-z0-9]+)/i);

    const activeWin = windows.find(w => w.id === focusedWinId && !w.minimized);
    const winOverview = windows.filter(w => !w.minimized).map(w => w.name).join(', ') || 'None';
    const ocrSummary = `Open Windows: ${winOverview}. Focused: ${activeWin?.name || 'None'}. Interactive elements: ${interactiveElements.length}.`;
    const ocrPreview = activeWin?.visibleText ? `[Focused: ${activeWin.name}] ${activeWin.visibleText.slice(0, 160)}` : '';

    return {
      viewport: { width: vw, height: vh },
      launcherMode: (window as any).MashLauncherTheme?.currentMode || 'default',
      theme: themeMatch ? themeMatch[1] : 'dark',
      lockScreenVisible,
      activeOverlay,
      focusedWindowId: focusedWinId,
      windows,
      interactiveElements,
      ocrSummary,
      ocrPreview
    };
  }

  public findControls(opts?: {
    query?: string;
    region?: string;
    includeOffscreen?: boolean;
    maxResults?: number;
  }): {
    totalDiscovered: number;
    matchedCount: number;
    regions: Record<string, number>;
    activeOverlay: string | null;
    focusedWindowId: string | null;
    controls: ScreenElementInfo[];
  } {
    const snap = this.inspectScreen(360, {
      region: opts?.region,
      includeOffscreenScrollable: opts?.includeOffscreen !== false
    });
    const q = (opts?.query || '').toLowerCase().trim();
    const maxResults = typeof opts?.maxResults === 'number' && opts.maxResults > 0 ? opts.maxResults : 120;

    const regions: Record<string, number> = {};
    for (const c of snap.interactiveElements) {
      regions[c.region] = (regions[c.region] || 0) + 1;
    }

    const matched = q
      ? snap.interactiveElements.filter((c) => {
          const hay = `${c.label} ${c.type} ${c.region} ${c.id || ''} ${c.value || ''}`.toLowerCase();
          return q.split(/\s+/).every(tok => hay.includes(tok));
        })
      : snap.interactiveElements;

    return {
      totalDiscovered: snap.interactiveElements.length,
      matchedCount: matched.length,
      regions,
      activeOverlay: snap.activeOverlay,
      focusedWindowId: snap.focusedWindowId,
      controls: matched.slice(0, maxResults)
    };
  }

  // --------------------------------------------------------------------------
  // Screen OCR & Snapshot Inspection Utility
  // --------------------------------------------------------------------------

  public extractScreenOCR(opts?: {
    includeSnapshot?: boolean;
    maxBlocks?: number;
    maxElements?: number;
    region?: string;
    includeOffscreenScrollable?: boolean;
  }): ScreenOCRResult {
    const maxEl = typeof opts?.maxElements === 'number' && opts.maxElements > 0 ? opts.maxElements : 240;
    const snap = this.inspectScreen(maxEl, {
      region: opts?.region,
      includeOffscreenScrollable: opts?.includeOffscreenScrollable !== false
    });
    const vw = snap.viewport.width;
    const vh = snap.viewport.height;
    const max = opts?.maxBlocks || 140;
    const wm = (window as any).MashCore?.wm;
    const focusedWin = wm?.getFocusedWindow?.();

    const textQuery = 'h1, h2, h3, h4, h5, h6, p, span, div, li, td, th, label, button, a, input, textarea, select, pre, code, [role="button"], [role="tab"]';
    const allEls = Array.from(document.querySelectorAll(textQuery)) as HTMLElement[];

    const blocks: ScreenOCRBlock[] = [];
    const seenTexts = new Set<string>();

    for (const el of allEls) {
      if (blocks.length >= max) break;
      if (!this.isElementVisible(el)) continue;
      if (snap.lockScreenVisible) {
        if (!el.closest('#auth-screen, #lock-screen')) continue;
      } else if (el.closest('#auth-screen, #lock-screen')) {
        continue;
      }

      let directText = '';
      const tag = el.tagName.toLowerCase();
      if (tag === 'input' || tag === 'textarea') {
        directText = (el as HTMLInputElement).value || (el as HTMLInputElement).placeholder || '';
      } else {
        const childElements = el.children;
        if (childElements.length === 0) {
          directText = el.textContent || '';
        } else {
          let t = '';
          for (let i = 0; i < el.childNodes.length; i++) {
            const node = el.childNodes[i];
            if (node.nodeType === Node.TEXT_NODE) {
              t += (node.textContent || '') + ' ';
            }
          }
          directText = t.trim() || (childElements.length <= 2 ? (el.textContent || '').slice(0, 100) : '');
        }
      }

      directText = directText.replace(/\s+/g, ' ').trim();
      if (!directText || directText.length < 1) continue;
      if (directText.length > 220) directText = directText.slice(0, 220) + '...';

      const rect = el.getBoundingClientRect();
      if (rect.width < 6 || rect.height < 6) continue;
      const cx = Math.round(rect.left + rect.width / 2);
      const cy = Math.round(rect.top + rect.height / 2);

      const winEl = el.closest('.draggable-window') as HTMLElement | null;
      const winId = winEl ? winEl.id.replace(/^win-/, '') : undefined;
      const winObj = winId && Array.isArray(wm?.windows) ? wm.windows.find((w: any) => w.id === winId) : null;
      const windowName = winObj?.name || (winId ? String(winId) : undefined);
      const isFocusedWindow = Boolean(focusedWin && winId === focusedWin.id);

      const dedupeKey = `${Math.round(cx / 8)}_${Math.round(cy / 8)}_${directText.slice(0, 24)}`;
      if (seenTexts.has(dedupeKey)) continue;
      seenTexts.add(dedupeKey);

      let ref: number | undefined;
      for (const [r, refEl] of this.refMap.entries()) {
        if (refEl === el || el.contains(refEl) || refEl.contains(el)) {
          ref = r;
          break;
        }
      }

      const style = window.getComputedStyle(el);
      const fontSize = parseFloat(style.fontSize || '13') || 13;
      const isInteractive = Boolean(
        ref !== undefined ||
        tag === 'button' ||
        tag === 'a' ||
        tag === 'input' ||
        el.getAttribute('role') === 'button' ||
        el.getAttribute('role') === 'tab' ||
        el.onclick !== null
      );

      blocks.push({
        ref,
        text: directText,
        tag,
        role: el.getAttribute('role') || tag,
        region: this.detectRegion(el),
        windowId: winId,
        windowName,
        isFocusedWindow,
        isInteractive,
        x: cx,
        y: cy,
        normX: Math.round((cx / vw) * 1000),
        normY: Math.round((cy / vh) * 1000),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        fontSize
      });
    }

    const regionGroups: Record<string, string[]> = {};
    const activeWinLines: string[] = [];

    for (const b of blocks) {
      const reg = b.region || 'Desktop';
      if (!regionGroups[reg]) regionGroups[reg] = [];
      const refTag = b.ref ? `[#${b.ref}] ` : '';
      regionGroups[reg].push(`${refTag}"${b.text}"`);

      if (b.isFocusedWindow) {
        activeWinLines.push(`${refTag}"${b.text}"`);
      }
    }

    let ocrText = `=== MASHOS SCREEN OCR ===\nViewport: ${vw}x${vh} | Theme: ${snap.theme} | Active Window: ${focusedWin?.name || 'None'}\n`;
    for (const [reg, lines] of Object.entries(regionGroups)) {
      ocrText += `\n[${reg.toUpperCase()}]\n${lines.join(' | ')}\n`;
    }

    const activeWindowText = activeWinLines.length > 0
      ? `[Active Window: ${focusedWin?.name || 'Focused'}]\n${activeWinLines.join('\n')}`
      : 'No active window open.';

    const img = opts?.includeSnapshot ? this.captureScreenJpegBase64(snap) : undefined;

    return {
      timestamp: Date.now(),
      viewport: { width: vw, height: vh },
      focusedWindow: focusedWin ? { id: focusedWin.id, name: focusedWin.name } : null,
      activeOverlay: snap.activeOverlay,
      summary: `Screen OCR captured ${blocks.length} text elements across ${Object.keys(regionGroups).length} screen regions. Active window: ${focusedWin?.name || 'None'}.`,
      ocrText,
      activeWindowText,
      blocks,
      interactiveElements: snap.interactiveElements,
      imageJpegBase64: img
    };
  }

  public getVisualSignature(): string {
    const wm = (window as any).MashCore?.wm;
    const focused = wm?.getFocusedWindow?.()?.id || '';
    const wins = Array.isArray(wm?.windows)
      ? wm.windows.map((w: any) => `${w.id}:${w.el?.classList?.contains('hidden') ? 0 : 1}:${w.el?.style?.left}:${w.el?.style?.top}`).join('|')
      : '';
    const overlay = this.detectActiveOverlay() || '';
    const ws = wm?.currentWorkspace || 1;
    const launcher = (window as any).MashLauncherTheme?.currentMode || 'default';
    return `${focused}#${ws}#${launcher}#${overlay}#${wins}`;
  }

  public hasVisualStateChanged(): boolean {
    const sig = this.getVisualSignature();
    if (sig !== this.lastVisualSignature) {
      this.lastVisualSignature = sig;
      return true;
    }
    return false;
  }

  // --------------------------------------------------------------------------
  // Real Visual Screen Snapshot Compositor (JPEG Base64, CORS-taint safe)
  // --------------------------------------------------------------------------

  public captureScreenJpegBase64(snap?: ScreenSnapshot): string | null {
    try {
      const state = snap || this.inspectScreen(80);
      const vw = state.viewport.width || 1280;
      const vh = state.viewport.height || 720;
      const outW = 960;
      const outH = Math.max(360, Math.round((vh / vw) * outW));
      const sx = outW / vw;
      const sy = outH / vh;

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      // 1. Desktop backdrop gradient according to active theme
      const bgGrad = ctx.createLinearGradient(0, 0, outW, outH);
      if (state.theme === 'light') {
        bgGrad.addColorStop(0, '#cbd5e1');
        bgGrad.addColorStop(1, '#94a3b8');
      } else if (state.theme === 'matrix') {
        bgGrad.addColorStop(0, '#021208');
        bgGrad.addColorStop(1, '#062c14');
      } else if (state.theme === 'cyber') {
        bgGrad.addColorStop(0, '#1e0b2e');
        bgGrad.addColorStop(1, '#0f172a');
      } else if (state.theme === 'ocean') {
        bgGrad.addColorStop(0, '#082032');
        bgGrad.addColorStop(1, '#0c4a6e');
      } else {
        bgGrad.addColorStop(0, '#0f172a');
        bgGrad.addColorStop(0.55, '#1e1b4b');
        bgGrad.addColorStop(1, '#090d16');
      }
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, outW, outH);

      // 2. Desktop icons & widgets
      const desktopIcons = document.querySelectorAll('#desktop-shortcuts .desktop-icon, #desktop-icons-layer .desktop-icon');
      desktopIcons.forEach((iconEl) => {
        const el = iconEl as HTMLElement;
        if (!this.isElementVisible(el)) return;
        const r = el.getBoundingClientRect();
        const x = r.left * sx;
        const y = r.top * sy;
        const w = r.width * sx;
        const h = r.height * sy;
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(x, y, w, h, 8);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#f8fafc';
        ctx.font = '10px sans-serif';
        const lbl = this.getElementLabel(el).slice(0, 14);
        ctx.fillText(lbl, x + 4, y + h - 5, Math.max(20, w - 8));
      });

      const desktopWidgets = document.querySelectorAll('#desktop-widgets-layer .desktop-widget');
      desktopWidgets.forEach((wEl) => {
        const el = wEl as HTMLElement;
        if (!this.isElementVisible(el)) return;
        const r = el.getBoundingClientRect();
        ctx.fillStyle = 'rgba(15,23,42,0.7)';
        ctx.strokeStyle = 'rgba(56,189,248,0.35)';
        ctx.beginPath();
        ctx.roundRect(r.left * sx, r.top * sy, r.width * sx, r.height * sy, 10);
        ctx.fill();
        ctx.stroke();
      });

      // 3. Top/Bottom Taskbar & Dock
      const bars = document.querySelectorAll('header, aside, #win11-taskbar, #macos-topbar, #macos-dock');
      bars.forEach((bar) => {
        const bEl = bar as HTMLElement;
        if (!this.isElementVisible(bEl)) return;
        const r = bEl.getBoundingClientRect();
        ctx.fillStyle = state.theme === 'light' ? 'rgba(241,245,249,0.92)' : 'rgba(15,23,42,0.92)';
        ctx.beginPath();
        ctx.roundRect(r.left * sx, r.top * sy, r.width * sx, r.height * sy, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.15)';
        ctx.stroke();
      });

      // 4. Open Windows painted back-to-front by zIndex
      const backToFront = [...state.windows].filter(w => !w.minimized).reverse();
      for (const w of backToFront) {
        const winEl = document.getElementById(`win-${w.id}`);
        if (!winEl) continue;
        const x = w.x * sx;
        const y = w.y * sy;
        const ww = w.w * sx;
        const wh = w.h * sy;

        const bodyEl = document.getElementById(`win-body-${w.id}`) || winEl;
        const bodyBg = window.getComputedStyle(bodyEl).backgroundColor || '#0f172a';
        const bodyColor = window.getComputedStyle(bodyEl).color || '#f8fafc';

        // Shadow & frame
        ctx.fillStyle = 'rgba(0,0,0,0.45)';
        ctx.beginPath();
        ctx.roundRect(x + 3, y + 4, ww, wh, 8);
        ctx.fill();

        ctx.fillStyle = bodyBg.startsWith('rgba(0, 0, 0, 0)') ? '#111827' : bodyBg;
        ctx.strokeStyle = w.focused ? '#38bdf8' : 'rgba(148,163,184,0.45)';
        ctx.lineWidth = w.focused ? 2 : 1;
        ctx.beginPath();
        ctx.roundRect(x, y, ww, wh, 8);
        ctx.fill();
        ctx.stroke();

        // Titlebar
        const titleH = Math.min(24, Math.max(18, 28 * sy));
        ctx.fillStyle = w.focused ? '#1e293b' : '#0f172a';
        ctx.fillRect(x, y, ww, titleH);
        ctx.fillStyle = '#f8fafc';
        ctx.font = 'bold 11px sans-serif';
        ctx.fillText(w.name, x + 46, y + titleH - 6, Math.max(40, ww - 70));

        // Copy real inner <canvas> elements (Paint, Board, Screenshot, Games) if same-origin clean
        const canvases = winEl.querySelectorAll('canvas');
        canvases.forEach((c) => {
          const cel = c as HTMLCanvasElement;
          if (!this.isElementVisible(cel)) return;
          const cr = cel.getBoundingClientRect();
          try {
            ctx.drawImage(cel, cr.left * sx, cr.top * sy, cr.width * sx, cr.height * sy);
          } catch { /* ignore tainted canvas */ }
        });

        // Visible text lines inside window body
        if (w.visibleText) {
          ctx.fillStyle = bodyColor || '#e2e8f0';
          ctx.font = '10px sans-serif';
          const words = w.visibleText.split(' ');
          let line = '';
          let ty = y + titleH + 14;
          const maxLineW = Math.max(40, ww - 20);
          for (const word of words) {
            if (ty > y + wh - 10) break;
            const candidate = line ? `${line} ${word}` : word;
            if (ctx.measureText(candidate).width > maxLineW) {
              ctx.fillText(line, x + 10, ty, maxLineW);
              line = word;
              ty += 12;
            } else {
              line = candidate;
            }
          }
          if (line && ty <= y + wh - 10) {
            ctx.fillText(line, x + 10, ty, maxLineW);
          }
        }
      }

      // 5. Interactive element boxes & crisp #ref badges so visual & structured grounding align 1:1
      for (const elInfo of state.interactiveElements.filter(e => !e.offscreen).slice(0, 160)) {
        const ex = (elInfo.x - elInfo.w / 2) * sx;
        const ey = (elInfo.y - elInfo.h / 2) * sy;
        const ew = elInfo.w * sx;
        const eh = elInfo.h * sy;

        ctx.strokeStyle = elInfo.type.startsWith('input') || elInfo.type === 'textarea'
          ? 'rgba(56, 189, 248, 0.8)'
          : 'rgba(167, 139, 250, 0.65)';
        ctx.lineWidth = 1;
        ctx.strokeRect(ex, ey, Math.max(8, ew), Math.max(8, eh));

        if (ew >= 18 && eh >= 12 && elInfo.label) {
          ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
          ctx.fillRect(ex + 1, ey + 1, Math.min(ew - 2, 18), 11);
          ctx.fillStyle = '#22d3ee';
          ctx.font = 'bold 8px monospace';
          ctx.fillText(`${elInfo.ref}`, ex + 3, ey + 9);
        }
      }

      // 6. Active overlay badge & virtual pointer marker
      if (state.activeOverlay) {
        ctx.fillStyle = 'rgba(2, 6, 23, 0.85)';
        ctx.fillRect(outW - 210, 6, 204, 20);
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 10px sans-serif';
        ctx.fillText(`Overlay: ${state.activeOverlay}`, outW - 202, 19);
      }

      ctx.fillStyle = '#22d3ee';
      ctx.beginPath();
      ctx.arc(this.curX * sx, this.curY * sy, 5, 0, Math.PI * 2);
      ctx.fill();

      const dataUrl = canvas.toDataURL('image/jpeg', 0.65);
      return dataUrl.split(',')[1] || null;
    } catch {
      return null;
    }
  }

  // --------------------------------------------------------------------------
  // Target Resolution & Real Pointer Interactions
  // --------------------------------------------------------------------------

  public peekTarget(opts: PointerTargetOptions): {
    el: HTMLElement | null;
    x: number;
    y: number;
    matchedLabel: string;
    isSensitive: boolean;
    error?: string;
  } {
    const res = this.resolveTargetElementAndCoords(opts);
    return {
      ...res,
      isSensitive: res.el ? this.isSensitiveOrDestructiveElement(res.el, res.matchedLabel) : false
    };
  }

  private resolveTargetElementAndCoords(opts: PointerTargetOptions): {
    el: HTMLElement | null;
    x: number;
    y: number;
    matchedLabel: string;
    error?: string;
  } {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;

    // 1. Numeric ref directly or "#12" / "ref:12" inside target
    let refNum = typeof opts.ref === 'number' && Number.isFinite(opts.ref) ? Math.round(opts.ref) : undefined;
    if (!refNum && typeof opts.target === 'string') {
      const m = opts.target.trim().match(/^(?:ref[:#\s]*|el#|#)(\d+)$/i);
      if (m?.[1]) refNum = Number(m[1]);
    }
    if (refNum) {
      let el = this.refMap.get(refNum);
      if (!el || !el.isConnected) {
        this.inspectScreen(320);
        el = this.refMap.get(refNum);
      }
      if (el && this.isElementStyleVisible(el)) {
        const r = el.getBoundingClientRect();
        return {
          el,
          x: Math.round(r.left + r.width / 2),
          y: Math.round(r.top + r.height / 2),
          matchedLabel: this.getElementLabel(el)
        };
      }
    }

    // 2. Semantic label / ID / CSS selector / fuzzy UI match across ALL controls
    if (typeof opts.target === 'string' && opts.target.trim()) {
      const rawTarget = opts.target.trim();
      const lowTarget = rawTarget.toLowerCase();

      // Try direct CSS selector if looks like selector
      if (/^[#.\[]/.test(rawTarget)) {
        try {
          const direct = document.querySelector(rawTarget) as HTMLElement | null;
          if (direct && this.isElementStyleVisible(direct)) {
            const r = direct.getBoundingClientRect();
            return {
              el: direct,
              x: Math.round(r.left + r.width / 2),
              y: Math.round(r.top + r.height / 2),
              matchedLabel: this.getElementLabel(direct)
            };
          }
        } catch { /* ignore invalid selector */ }
      }

      const snap = this.inspectScreen(360, { includeOffscreenScrollable: true });
      let best: ScreenElementInfo | null = null;
      let bestScore = 0;

      for (const item of snap.interactiveElements) {
        const lbl = item.label.toLowerCase();
        const reg = item.region.toLowerCase();
        const idStr = (item.id || '').toLowerCase();
        let score = 0;
        if (lbl === lowTarget || (idStr && idStr === lowTarget.replace(/^#/, ''))) score = 110;
        else if (lbl.startsWith(lowTarget)) score = 88;
        else if (lbl.includes(lowTarget)) score = 70;
        else if (lowTarget.includes(lbl) && lbl.length >= 3) score = 50;
        else if (`${reg} ${lbl} ${item.type}`.includes(lowTarget)) score = 40;
        else {
          const tokens = lowTarget.split(/\s+/).filter(Boolean);
          if (tokens.length > 1 && tokens.every(tok => `${reg} ${lbl} ${idStr} ${item.type}`.includes(tok))) {
            score = 62;
          }
        }

        if (score > 0 && snap.focusedWindowId && reg.includes(snap.focusedWindowId)) {
          score += 12;
        }
        if (score > 0 && !item.offscreen) {
          score += 5;
        }
        if (score > bestScore) {
          bestScore = score;
          best = item;
        }
      }

      if (best) {
        let el = this.refMap.get(best.ref) || (document.elementFromPoint(best.x, best.y) as HTMLElement | null);
        if (el) {
          // If el is a broad container or wrapper, drill down to the actual inner interactive button/input/link if present
          const innerInteractive = el.querySelector('button, a[href], input, select, textarea, [role="button"], [role="tab"]') as HTMLElement | null;
          if (innerInteractive && this.isElementStyleVisible(innerInteractive)) {
            el = innerInteractive;
          }
          const r = el.getBoundingClientRect();
          return {
            el,
            x: Math.round(r.left + r.width / 2),
            y: Math.round(r.top + r.height / 2),
            matchedLabel: this.getElementLabel(el)
          };
        }
      }

      // Check if explicit coordinates were ALSO provided as fallback before failing
      if (typeof opts.x !== 'number' && typeof opts.normX !== 'number') {
        return {
          el: null,
          x: this.curX,
          y: this.curY,
          matchedLabel: rawTarget,
          error: `Could not find interactive UI element matching "${rawTarget}" on screen.`
        };
      }
    }

    // 3. Explicit pixel or normalized (0..1000) coordinates
    let px = typeof opts.x === 'number' && Number.isFinite(opts.x) ? opts.x : undefined;
    let py = typeof opts.y === 'number' && Number.isFinite(opts.y) ? opts.y : undefined;
    if (px === undefined && typeof opts.normX === 'number' && Number.isFinite(opts.normX)) {
      px = Math.round((opts.normX / 1000) * vw);
    }
    if (py === undefined && typeof opts.normY === 'number' && Number.isFinite(opts.normY)) {
      py = Math.round((opts.normY / 1000) * vh);
    }

    if (typeof px === 'number' && typeof py === 'number') {
      const clampedX = Math.max(1, Math.min(vw - 2, Math.round(px)));
      const clampedY = Math.max(1, Math.min(vh - 2, Math.round(py)));
      const hit = document.elementFromPoint(clampedX, clampedY) as HTMLElement | null;
      const interactive = hit?.closest(INTERACTIVE_UI_SELECTOR) as HTMLElement | null;
      const targetEl = interactive || hit;
      return {
        el: targetEl,
        x: clampedX,
        y: clampedY,
        matchedLabel: targetEl ? this.getElementLabel(targetEl) : `(${clampedX}, ${clampedY})`
      };
    }

    return {
      el: document.elementFromPoint(this.curX, this.curY) as HTMLElement | null,
      x: this.curX,
      y: this.curY,
      matchedLabel: 'current position'
    };
  }

  private async ensureElementScrolledInView(
    el: HTMLElement | null,
    fallbackX: number,
    fallbackY: number
  ): Promise<{ x: number; y: number }> {
    if (!el || !el.isConnected) return { x: fallbackX, y: fallbackY };
    const winEl = el.closest('.draggable-window') as HTMLElement | null;
    if (winEl) {
      const winId = winEl.id.replace(/^win-/, '');
      (window as any).MashCore?.wm?.focus?.(winId);
    }

    const r = el.getBoundingClientRect();
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const winRect = winEl?.getBoundingClientRect();
    const outsideViewport = r.bottom <= 4 || r.top >= vh - 4 || r.right <= 4 || r.left >= vw - 4;
    const outsideWin = winRect ? (r.bottom <= winRect.top + 36 || r.top >= winRect.bottom - 2 || r.right <= winRect.left || r.left >= winRect.right) : false;

    if (outsideViewport || outsideWin || this.isElementOccluded(el, r, vw, vh)) {
      try {
        el.scrollIntoView({ behavior: 'instant', block: 'center', inline: 'nearest' });
        await new Promise(res => requestAnimationFrame(() => res(undefined)));
      } catch {}
    }

    const nextRect = el.getBoundingClientRect();
    return {
      x: Math.max(2, Math.min(vw - 3, Math.round(nextRect.left + nextRect.width / 2))),
      y: Math.max(2, Math.min(vh - 3, Math.round(nextRect.top + nextRect.height / 2)))
    };
  }

  public async moveTo(opts: PointerTargetOptions): Promise<{ success: boolean; x: number; y: number; label: string; error?: string }> {
    const resolved = this.resolveTargetElementAndCoords(opts);
    if (resolved.error) {
      return { success: false, x: this.curX, y: this.curY, label: resolved.matchedLabel, error: resolved.error };
    }
    const coords = await this.ensureElementScrolledInView(resolved.el, resolved.x, resolved.y);
    await this.animateTo(coords.x, coords.y, 260, opts.actionLabel || resolved.matchedLabel);
    if (resolved.el) {
      const common = { bubbles: true, cancelable: true, clientX: coords.x, clientY: coords.y };
      resolved.el.dispatchEvent(new PointerEvent('pointerover', common));
      resolved.el.dispatchEvent(new MouseEvent('mouseover', common));
      resolved.el.dispatchEvent(new PointerEvent('pointermove', common));
      resolved.el.dispatchEvent(new MouseEvent('mousemove', common));
    }
    return { success: true, x: coords.x, y: coords.y, label: resolved.matchedLabel };
  }

  public async click(opts: PointerTargetOptions): Promise<{ success: boolean; clicked: string; button: string; x: number; y: number; error?: string }> {
    const btn = opts.button || 'left';
    const resolved = this.resolveTargetElementAndCoords(opts);
    if (resolved.error) {
      return { success: false, clicked: resolved.matchedLabel, button: btn, x: this.curX, y: this.curY, error: resolved.error };
    }

    const coords = await this.ensureElementScrolledInView(resolved.el, resolved.x, resolved.y);
    await this.animateTo(coords.x, coords.y, 260, opts.actionLabel || resolved.matchedLabel);

    const el = resolved.el || (document.elementFromPoint(coords.x, coords.y) as HTMLElement | null);
    this.triggerClickRipple(btn);

    if (el) {
      const winEl = el.closest('.draggable-window') as HTMLElement | null;
      if (winEl) {
        const winId = winEl.id.replace(/^win-/, '');
        (window as any).MashCore?.wm?.focus?.(winId);
      }

      const mouseBtn = btn === 'right' ? 2 : 0;
      const common: MouseEventInit = {
        bubbles: true,
        cancelable: true,
        view: window,
        button: mouseBtn,
        buttons: btn === 'right' ? 2 : 1,
        clientX: coords.x,
        clientY: coords.y
      };

      el.dispatchEvent(new PointerEvent('pointerover', common));
      el.dispatchEvent(new MouseEvent('mouseover', common));
      el.dispatchEvent(new PointerEvent('pointerdown', common));
      el.dispatchEvent(new MouseEvent('mousedown', common));

      if (typeof el.focus === 'function') {
        try { el.focus({ preventScroll: true }); } catch {}
      }

      el.dispatchEvent(new PointerEvent('pointerup', common));
      el.dispatchEvent(new MouseEvent('mouseup', common));

      if (btn === 'right') {
        el.dispatchEvent(new MouseEvent('contextmenu', common));
      } else if (btn === 'double') {
        if (typeof (el as any).click === 'function') (el as any).click();
        else el.dispatchEvent(new MouseEvent('click', common));
        el.dispatchEvent(new MouseEvent('dblclick', { ...common, detail: 2 }));
      } else {
        if (typeof (el as any).click === 'function') {
          (el as any).click();
        } else {
          el.dispatchEvent(new MouseEvent('click', common));
        }
      }
    }

    return {
      success: true,
      clicked: resolved.matchedLabel,
      button: btn,
      x: coords.x,
      y: coords.y
    };
  }

  public async setControlValue(
    opts: PointerTargetOptions & { value: string | number | boolean }
  ): Promise<{ success: boolean; target: string; value: string | number | boolean; error?: string }> {
    const resolved = this.resolveTargetElementAndCoords(opts);
    if (resolved.error || !resolved.el) {
      return {
        success: false,
        target: resolved.matchedLabel,
        value: opts.value,
        error: resolved.error || 'Could not locate target UI control.'
      };
    }

    let el = resolved.el;
    // Unwrap enclosing label if user targeted the label wrapping an input/select
    if (el.tagName.toLowerCase() === 'label') {
      const innerInput = el.querySelector('input, select, textarea') as HTMLElement | null;
      if (innerInput) el = innerInput;
    }

    const coords = await this.ensureElementScrolledInView(el, resolved.x, resolved.y);
    const val = opts.value;

    if (el instanceof HTMLInputElement && el.type === 'range') {
      const min = parseFloat(el.min || '0');
      const max = parseFloat(el.max || '100');
      const rawNum = typeof val === 'number' ? val : parseFloat(String(val).replace(/%$/, ''));
      if (Number.isNaN(rawNum)) {
        return { success: false, target: resolved.matchedLabel, value: val, error: `Invalid numeric slider value "${val}".` };
      }
      const clamped = Math.max(min, Math.min(max, rawNum));
      const ratio = max > min ? (clamped - min) / (max - min) : 0.5;
      const r = el.getBoundingClientRect();
      const thumbX = Math.round(r.left + ratio * r.width);
      await this.animateTo(thumbX, coords.y, 240, `${resolved.matchedLabel}: ${clamped}`);
      this.triggerClickRipple('left');
      const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      if (nativeSetter) nativeSetter.call(el, String(clamped));
      else el.value = String(clamped);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { success: true, target: resolved.matchedLabel, value: clamped };
    }

    if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) {
      await this.animateTo(coords.x, coords.y, 220, resolved.matchedLabel);
      this.triggerClickRipple('left');
      const desired = typeof val === 'boolean'
        ? val
        : typeof val === 'string'
        ? (val.toLowerCase() === 'toggle' ? !el.checked : /^(true|1|on|yes|enable|checked)$/i.test(val))
        : Boolean(val);
      if (el.checked !== desired) {
        el.click();
      }
      return { success: true, target: resolved.matchedLabel, value: el.checked };
    }

    if (el.getAttribute('role') === 'switch' || el.getAttribute('role') === 'checkbox') {
      const curChecked = el.getAttribute('aria-checked') === 'true';
      await this.animateTo(coords.x, coords.y, 220, resolved.matchedLabel);
      this.triggerClickRipple('left');
      const desired = typeof val === 'boolean'
        ? val
        : String(val).toLowerCase() === 'toggle'
        ? !curChecked
        : /^(true|1|on|yes|enable)$/i.test(String(val));
      if (el.getAttribute('aria-checked') === null || curChecked !== desired) {
        el.click();
      }
      return { success: true, target: resolved.matchedLabel, value: desired };
    }

    if (el instanceof HTMLSelectElement) {
      await this.animateTo(coords.x, coords.y, 220, resolved.matchedLabel);
      this.triggerClickRipple('left');
      const q = String(val).toLowerCase().trim();
      const opt = Array.from(el.options).find(o =>
        o.value.toLowerCase() === q || o.text.trim().toLowerCase() === q || o.text.trim().toLowerCase().includes(q)
      );
      if (!opt) {
        return { success: false, target: resolved.matchedLabel, value: val, error: `Option "${val}" not found in dropdown.` };
      }
      el.value = opt.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { success: true, target: resolved.matchedLabel, value: opt.text.trim() || opt.value };
    }

    if (el instanceof HTMLInputElement && el.type === 'color') {
      await this.animateTo(coords.x, coords.y, 220, resolved.matchedLabel);
      this.triggerClickRipple('left');
      const hex = String(val).trim();
      el.value = hex.startsWith('#') ? hex : `#${hex}`;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return { success: true, target: resolved.matchedLabel, value: el.value };
    }

    const typed = await this.typeText({ ...opts, text: String(val), clearFirst: true });
    return {
      success: typed.success,
      target: typed.target,
      value: typed.typed,
      error: typed.error
    };
  }

  public async typeText(opts: PointerTargetOptions & { text: string; clearFirst?: boolean; pressEnter?: boolean }): Promise<{ success: boolean; typed: string; target: string; error?: string }> {
    let targetEl: HTMLElement | null = null;
    let label = 'active input';

    if (opts.ref || opts.target || typeof opts.x === 'number' || typeof opts.normX === 'number') {
      const res = this.resolveTargetElementAndCoords(opts);
      if (res.error) {
        return { success: false, typed: opts.text, target: res.matchedLabel, error: res.error };
      }
      await this.click({ ...opts, actionLabel: 'Typing...' });
      targetEl = res.el;
      label = res.matchedLabel;
    } else {
      targetEl = (document.activeElement as HTMLElement | null) || null;
      if (targetEl && this.isElementVisible(targetEl)) {
        const r = targetEl.getBoundingClientRect();
        await this.animateTo(r.left + r.width / 2, r.top + r.height / 2, 180, 'Typing...');
        label = this.getElementLabel(targetEl);
      }
    }

    if (!targetEl) {
      return { success: false, typed: opts.text, target: label, error: 'No input element focused or found.' };
    }

    const inputLike = targetEl.matches('input, textarea, select, [contenteditable="true"]')
      ? targetEl
      : (targetEl.querySelector('input, textarea, [contenteditable="true"]') as HTMLElement | null) || targetEl;

    try { inputLike.focus(); } catch {}

    const text = String(opts.text ?? '');
    if (inputLike instanceof HTMLInputElement || inputLike instanceof HTMLTextAreaElement) {
      const proto = inputLike instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      const nativeSetter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
      const nextVal = opts.clearFirst === false ? `${inputLike.value}${text}` : text;
      if (nativeSetter) nativeSetter.call(inputLike, nextVal);
      else inputLike.value = nextVal;
      inputLike.dispatchEvent(new Event('input', { bubbles: true }));
      inputLike.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (inputLike instanceof HTMLSelectElement) {
      const opt = Array.from(inputLike.options).find(o =>
        o.value.toLowerCase() === text.toLowerCase() || o.text.toLowerCase().includes(text.toLowerCase())
      );
      if (opt) {
        inputLike.value = opt.value;
        inputLike.dispatchEvent(new Event('change', { bubbles: true }));
      }
    } else if (inputLike.isContentEditable) {
      inputLike.textContent = opts.clearFirst === false ? `${inputLike.textContent || ''}${text}` : text;
      inputLike.dispatchEvent(new Event('input', { bubbles: true }));
    } else {
      return { success: false, typed: text, target: label, error: `Element "${label}" is not editable.` };
    }

    if (opts.pressEnter) {
      inputLike.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      inputLike.dispatchEvent(new KeyboardEvent('keypress', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      inputLike.dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter', code: 'Enter', keyCode: 13, bubbles: true }));
      const form = inputLike.closest('form');
      if (form) {
        form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      }
    }

    return { success: true, typed: text, target: label };
  }

  public async scroll(opts: { direction: string; amount?: number; target?: string; ref?: number }): Promise<{ success: boolean; direction: string; scrolledBy: number }> {
    const dir = (opts.direction || 'down').toLowerCase();
    const amount = typeof opts.amount === 'number' && opts.amount > 0 ? opts.amount : 320;
    let container: HTMLElement | null = null;

    if (opts.target || opts.ref) {
      const res = this.resolveTargetElementAndCoords({ target: opts.target, ref: opts.ref });
      if (!res.error && res.el) {
        await this.animateTo(res.x, res.y, 180, `Scroll ${dir}`);
        container = res.el;
      }
    }

    if (!container) {
      const wm = (window as any).MashCore?.wm;
      const focusedId = wm?.getFocusedWindow?.()?.id || wm?.activeWindow?.id;
      if (focusedId) {
        container = document.getElementById(`win-body-${focusedId}`);
      }
    }

    // Climb to nearest scrollable parent if container itself doesn't scroll
    let scroller: HTMLElement | null = container;
    while (scroller && scroller !== document.body) {
      const st = window.getComputedStyle(scroller);
      const canY = /(auto|scroll)/.test(st.overflowY) && scroller.scrollHeight > scroller.clientHeight + 2;
      const canX = /(auto|scroll)/.test(st.overflowX) && scroller.scrollWidth > scroller.clientWidth + 2;
      if ((dir === 'up' || dir === 'down') && canY) break;
      if ((dir === 'left' || dir === 'right') && canX) break;
      scroller = scroller.parentElement;
    }

    // Also inspect scrollable children inside active window if body wrapper wraps an overflow-y-auto child
    if ((!scroller || scroller === document.body) && container) {
      const innerScrollable = container.querySelector('.overflow-y-auto, .overflow-auto') as HTMLElement | null;
      if (innerScrollable) scroller = innerScrollable;
    }

    const dx = dir === 'right' ? amount : dir === 'left' ? -amount : 0;
    const dy = dir === 'down' ? amount : dir === 'up' ? -amount : 0;

    if (scroller && scroller !== document.body) {
      const r = scroller.getBoundingClientRect();
      await this.animateTo(r.left + r.width / 2, r.top + r.height / 2, 160, `Scroll ${dir}`);
      scroller.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
    } else {
      window.scrollBy({ left: dx, top: dy, behavior: 'smooth' });
    }

    return { success: true, direction: dir, scrolledBy: amount };
  }

  public async drag(opts: {
    fromTarget?: string;
    fromRef?: number;
    fromX?: number;
    fromY?: number;
    fromNormX?: number;
    fromNormY?: number;
    toTarget?: string;
    toRef?: number;
    toX?: number;
    toY?: number;
    toNormX?: number;
    toNormY?: number;
  }): Promise<{ success: boolean; from: { x: number; y: number }; to: { x: number; y: number }; error?: string }> {
    const start = this.resolveTargetElementAndCoords({
      ref: opts.fromRef,
      target: opts.fromTarget,
      x: opts.fromX,
      y: opts.fromY,
      normX: opts.fromNormX,
      normY: opts.fromNormY
    });
    if (start.error) {
      return { success: false, from: { x: this.curX, y: this.curY }, to: { x: this.curX, y: this.curY }, error: start.error };
    }

    const end = this.resolveTargetElementAndCoords({
      ref: opts.toRef,
      target: opts.toTarget,
      x: opts.toX,
      y: opts.toY,
      normX: opts.toNormX,
      normY: opts.toNormY
    });
    if (end.error) {
      return { success: false, from: { x: start.x, y: start.y }, to: { x: this.curX, y: this.curY }, error: end.error };
    }

    await this.animateTo(start.x, start.y, 200, 'Dragging');
    const el = start.el || (document.elementFromPoint(start.x, start.y) as HTMLElement | null);
    const downInit: MouseEventInit = {
      bubbles: true, cancelable: true, view: window, button: 0, buttons: 1, clientX: start.x, clientY: start.y
    };
    el?.dispatchEvent(new PointerEvent('pointerdown', downInit));
    el?.dispatchEvent(new MouseEvent('mousedown', downInit));

    const steps = 14;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      const mx = Math.round(start.x + (end.x - start.x) * t);
      const my = Math.round(start.y + (end.y - start.y) * t);
      this.curX = mx;
      this.curY = my;
      if (this.cursorEl) this.cursorEl.style.transform = `translate3d(${mx}px, ${my}px, 0)`;
      const moveTarget = document.elementFromPoint(mx, my) || el || document;
      const moveInit: MouseEventInit = {
        bubbles: true, cancelable: true, view: window, button: 0, buttons: 1, clientX: mx, clientY: my
      };
      moveTarget.dispatchEvent(new PointerEvent('pointermove', moveInit));
      moveTarget.dispatchEvent(new MouseEvent('mousemove', moveInit));
      await new Promise(r => setTimeout(r, 18));
    }

    const upTarget = document.elementFromPoint(end.x, end.y) || el || document;
    const upInit: MouseEventInit = {
      bubbles: true, cancelable: true, view: window, button: 0, buttons: 0, clientX: end.x, clientY: end.y
    };
    upTarget.dispatchEvent(new PointerEvent('pointerup', upInit));
    upTarget.dispatchEvent(new MouseEvent('mouseup', upInit));

    return {
      success: true,
      from: { x: start.x, y: start.y },
      to: { x: end.x, y: end.y }
    };
  }

  private getTopFocusedWindow(): { el: HTMLElement; appId: string } | null {
    const wins = Array.from(document.querySelectorAll<HTMLElement>('.os-window'));
    let best: HTMLElement | null = null;
    let bestZ = -Infinity;
    for (const w of wins) {
      if (w.classList.contains('hidden') || w.style.display === 'none') continue;
      const z = parseInt(getComputedStyle(w).zIndex || '0', 10) || 0;
      if (z >= bestZ) {
        bestZ = z;
        best = w;
      }
    }
    if (!best) return null;
    return { el: best, appId: best.id.replace(/^win-/, '').toLowerCase() };
  }

  private resolveKeyboardTarget(): {
    target: EventTarget;
    isGameFocused: boolean;
    isInputTarget: boolean;
    iframeBlockedNote?: string;
    appId?: string;
  } {
    const gameIds = new Set(['snake', 'racer', 'pingpong', 'carrom', 'chess', 'minesweeper', 'solitaire', 'minecraft']);
    const topWin = this.getTopFocusedWindow();
    const active = document.activeElement as HTMLElement | null;
    const activeIsEditable = Boolean(
      active &&
      (active instanceof HTMLInputElement ||
        active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement ||
        active.isContentEditable)
    );

    if (topWin && gameIds.has(topWin.appId)) {
      const iframe = topWin.el.querySelector('iframe');
      if (iframe) {
        try {
          iframe.focus();
          iframe.contentWindow?.focus?.();
          const iDoc = iframe.contentDocument;
          if (iDoc) {
            const innerTarget = (iDoc.activeElement as HTMLElement | null) || iDoc.querySelector('canvas') || iDoc.body;
            return { target: innerTarget, isGameFocused: true, isInputTarget: false, appId: topWin.appId };
          }
        } catch {
          return {
            target: topWin.el.querySelector('canvas') || topWin.el,
            isGameFocused: true,
            isInputTarget: false,
            appId: topWin.appId,
            iframeBlockedNote: 'Game runs inside a cross-origin iframe; browsers block synthetic key events inside cross-origin frames.'
          };
        }
      }
      const canvas = topWin.el.querySelector('canvas') as HTMLElement | null;
      const target = canvas || topWin.el;
      return { target, isGameFocused: true, isInputTarget: false, appId: topWin.appId };
    }

    if (active && activeIsEditable) {
      return { target: active, isGameFocused: false, isInputTarget: true, appId: topWin?.appId };
    }

    if (active instanceof HTMLIFrameElement) {
      try {
        active.contentWindow?.focus?.();
        const iDoc = active.contentDocument;
        if (iDoc) {
          const innerTarget = (iDoc.activeElement as HTMLElement | null) || iDoc.body;
          return { target: innerTarget, isGameFocused: false, isInputTarget: false, appId: topWin?.appId };
        }
      } catch {
        return {
          target: active,
          isGameFocused: false,
          isInputTarget: false,
          appId: topWin?.appId,
          iframeBlockedNote: 'Cross-origin iframe focused; browsers block synthetic key events inside cross-origin frames.'
        };
      }
    }

    return {
      target: active && active !== document.body ? active : (topWin?.el || document.body),
      isGameFocused: false,
      isInputTarget: false,
      appId: topWin?.appId
    };
  }

  private buildKeyboardEventInit(
    rawKey: string,
    mods?: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean },
    repeat = false
  ): { spec: ReturnType<AtlasPointerController['normalizeKeySpec']>; init: KeyboardEventInit & { keyCode?: number; which?: number } } {
    const spec = this.normalizeKeySpec(rawKey);
    const init: KeyboardEventInit & { keyCode?: number; which?: number } = {
      key: spec.key,
      code: spec.code,
      keyCode: spec.keyCode,
      which: spec.keyCode,
      bubbles: true,
      cancelable: true,
      composed: true,
      repeat,
      ctrlKey: Boolean(mods?.ctrlKey || this.heldKeys.has('control')),
      shiftKey: Boolean(mods?.shiftKey || this.heldKeys.has('shift')),
      altKey: Boolean(mods?.altKey || this.heldKeys.has('alt'))
    };
    return { spec, init };
  }

  private dispatchSingleKeyboardEvent(target: EventTarget, type: 'keydown' | 'keypress' | 'keyup', init: KeyboardEventInit) {
    const ev = new KeyboardEvent(type, init);
    target.dispatchEvent(ev);
    // Events with bubbles: true already propagate from connected DOM elements to window.
    // Only dispatch directly on window when target is disconnected or not a DOM node.
    if (target !== window && target instanceof Node && !target.isConnected) {
      window.dispatchEvent(new KeyboardEvent(type, init));
    }
  }

  public pressKey(
    key: string,
    mods?: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean },
    holdMs?: number
  ): { success: boolean; key: string; code: string; heldMs: number; note?: string } {
    const { spec, init } = this.buildKeyboardEventInit(key, mods, false);
    const resolved = this.resolveKeyboardTarget();
    const effectiveHoldMs =
      typeof holdMs === 'number' && holdMs >= 0
        ? Math.min(holdMs, 2000)
        : (resolved.isGameFocused ? 95 : 0);

    // Clear any pending auto-release for the same key so rapid re-taps emit clean down/up pairs
    const normId = spec.key.toLowerCase();
    const existingTimer = this.pressReleaseTimers.get(normId);
    if (existingTimer) {
      clearTimeout(existingTimer);
      this.pressReleaseTimers.delete(normId);
    }

    // Dispatch ONE bubbling keydown (+ keypress for printable keys) so game listeners fire ONCE
    this.dispatchSingleKeyboardEvent(resolved.target, 'keydown', init);
    if (spec.isPrintable) {
      this.dispatchSingleKeyboardEvent(resolved.target, 'keypress', init);
    }
    window.dispatchEvent(new CustomEvent('atlas_voice_keyboard_signal', {
      detail: { key: spec.key, code: spec.code, keyCode: spec.keyCode, state: 'down', appId: resolved.appId }
    }));

    // Insert character only when genuinely typing into a non-game input/textarea
    if (
      resolved.isInputTarget &&
      (resolved.target instanceof HTMLInputElement || resolved.target instanceof HTMLTextAreaElement) &&
      spec.key.length === 1
    ) {
      const inputEl = resolved.target;
      const start = inputEl.selectionStart ?? inputEl.value.length;
      const end = inputEl.selectionEnd ?? inputEl.value.length;
      inputEl.value = inputEl.value.slice(0, start) + spec.key + inputEl.value.slice(end);
      inputEl.selectionStart = inputEl.selectionEnd = start + 1;
      inputEl.dispatchEvent(new Event('input', { bubbles: true }));
      inputEl.dispatchEvent(new Event('change', { bubbles: true }));
    }

    if (effectiveHoldMs > 0) {
      this.heldKeys.add(normId);
      this.showKeyboard();
      this.syncKeyboardHighlights(spec.label);
      const timer = setTimeout(() => {
        this.pressReleaseTimers.delete(normId);
        this.heldKeys.delete(normId);
        this.dispatchSingleKeyboardEvent(resolved.target, 'keyup', init);
        window.dispatchEvent(new CustomEvent('atlas_voice_keyboard_signal', {
          detail: { key: spec.key, code: spec.code, keyCode: spec.keyCode, state: 'up', appId: resolved.appId }
        }));
        this.syncKeyboardHighlights();
        this.resetKeyboardInactivityTimer();
      }, effectiveHoldMs);
      this.pressReleaseTimers.set(normId, timer);
    } else {
      this.highlightKey(spec.key);
      this.dispatchSingleKeyboardEvent(resolved.target, 'keyup', init);
      window.dispatchEvent(new CustomEvent('atlas_voice_keyboard_signal', {
        detail: { key: spec.key, code: spec.code, keyCode: spec.keyCode, state: 'up', appId: resolved.appId }
      }));
    }

    return {
      success: true,
      key: spec.key,
      code: spec.code,
      heldMs: effectiveHoldMs,
      ...(resolved.iframeBlockedNote ? { note: resolved.iframeBlockedNote } : {})
    };
  }

  public async pressKeySequence(
    keys: string[],
    delayMs = 120,
    holdMs?: number
  ): Promise<{ success: boolean; sequence: string[]; heldMs: number }> {
    const resolved = this.resolveKeyboardTarget();
    const effectiveHold =
      typeof holdMs === 'number' && holdMs >= 0
        ? Math.min(holdMs, 1000)
        : (resolved.isGameFocused ? 80 : 0);
    const stepDelay = Math.max(40, delayMs, effectiveHold + 25);
    const normalizedSeq: string[] = [];
    for (const k of keys) {
      const res = this.pressKey(k, undefined, effectiveHold);
      normalizedSeq.push(res.key);
      await new Promise(r => setTimeout(r, stepDelay));
    }
    return { success: true, sequence: normalizedSeq, heldMs: effectiveHold };
  }

  public keyDown(
    key: string,
    mods?: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }
  ): { success: boolean; key: string; code: string; note?: string } {
    const { spec, init } = this.buildKeyboardEventInit(key, mods, this.heldKeys.has(this.normalizeKeySpec(key).key.toLowerCase()));
    const resolved = this.resolveKeyboardTarget();
    const normId = spec.key.toLowerCase();

    const pendingRelease = this.pressReleaseTimers.get(normId);
    if (pendingRelease) {
      clearTimeout(pendingRelease);
      this.pressReleaseTimers.delete(normId);
    }

    this.heldKeys.add(normId);
    this.showKeyboard();
    this.syncKeyboardHighlights(spec.label);

    this.dispatchSingleKeyboardEvent(resolved.target, 'keydown', init);
    window.dispatchEvent(new CustomEvent('atlas_voice_keyboard_signal', {
      detail: { key: spec.key, code: spec.code, keyCode: spec.keyCode, state: 'down', appId: resolved.appId }
    }));
    return {
      success: true,
      key: spec.key,
      code: spec.code,
      ...(resolved.iframeBlockedNote ? { note: resolved.iframeBlockedNote } : {})
    };
  }

  public keyUp(
    key: string,
    mods?: { ctrlKey?: boolean; shiftKey?: boolean; altKey?: boolean }
  ): { success: boolean; key: string; code: string } {
    const { spec, init } = this.buildKeyboardEventInit(key, mods, false);
    const resolved = this.resolveKeyboardTarget();
    const normId = spec.key.toLowerCase();

    const pendingRelease = this.pressReleaseTimers.get(normId);
    if (pendingRelease) {
      clearTimeout(pendingRelease);
      this.pressReleaseTimers.delete(normId);
    }

    this.heldKeys.delete(normId);
    this.dispatchSingleKeyboardEvent(resolved.target, 'keyup', init);
    window.dispatchEvent(new CustomEvent('atlas_voice_keyboard_signal', {
      detail: { key: spec.key, code: spec.code, keyCode: spec.keyCode, state: 'up', appId: resolved.appId }
    }));
    this.syncKeyboardHighlights();
    this.resetKeyboardInactivityTimer();
    return { success: true, key: spec.key, code: spec.code };
  }

  public releaseAllKeys(): { success: boolean; released: string[] } {
    const keys = Array.from(this.heldKeys);
    for (const k of keys) {
      this.keyUp(k);
    }
    return { success: true, released: keys };
  }
}

export const atlasPointer = new AtlasPointerController();
(window as any).MashAtlasPointer = atlasPointer;
(window as any).MashScreenOCR = {
  extractText: (opts?: any) => atlasPointer.extractScreenOCR(opts).ocrText,
  inspect: (opts?: any) => atlasPointer.extractScreenOCR(opts),
  captureSnapshot: () => atlasPointer.captureScreenJpegBase64()
};
