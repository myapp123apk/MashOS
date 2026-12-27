// Minecraft Application for MashOS (iframe to https://minecraftdarsh.edgeone.app)
import type { AppDefinition } from '../../core/types.ts';
import { refreshIcons } from '../../core/utils.ts';

const MINECRAFT_GAME_URL = 'https://minecraftdarsh.edgeone.app';

interface MinecraftController {
  reload: () => void;
  toggleFullscreen: () => void;
  focusGame: () => void;
}

declare global {
  interface Window {
    MashMinecraftCtrl?: MinecraftController;
  }
}

let activeIframe: HTMLIFrameElement | null = null;
let activeViewport: HTMLElement | null = null;
let activeLoader: HTMLElement | null = null;
let activeFsLabel: HTMLElement | null = null;
let loadTimeoutId: number | null = null;
let fsChangeHandler: (() => void) | null = null;

function hideLoader() {
  if (loadTimeoutId !== null) {
    window.clearTimeout(loadTimeoutId);
    loadTimeoutId = null;
  }
  if (activeLoader) {
    activeLoader.classList.add('opacity-0', 'pointer-events-none');
  }
}

function showLoader() {
  if (activeLoader) {
    activeLoader.classList.remove('opacity-0', 'pointer-events-none');
  }
  if (loadTimeoutId !== null) {
    window.clearTimeout(loadTimeoutId);
  }
  // Safety fallback so a slow WASM boot never leaves the overlay stuck
  loadTimeoutId = window.setTimeout(() => {
    hideLoader();
  }, 6000);
}

function focusGame() {
  try {
    activeIframe?.focus();
    activeIframe?.contentWindow?.focus?.();
  } catch {
    // Ignore focus errors if iframe is navigating
  }
}

function reloadGame() {
  if (!activeIframe) return;
  showLoader();
  const targetFrame = activeIframe;
  targetFrame.src = 'about:blank';
  window.setTimeout(() => {
    if (activeIframe !== targetFrame) return;
    targetFrame.addEventListener('load', () => {
      hideLoader();
      focusGame();
    }, { once: true });
    targetFrame.src = MINECRAFT_GAME_URL;
  }, 30);
}

function updateFullscreenLabel() {
  if (!activeFsLabel) return;
  const isFs = Boolean(document.fullscreenElement && activeViewport && document.fullscreenElement === activeViewport);
  activeFsLabel.textContent = isFs ? 'Exit Fullscreen' : 'Fullscreen';
}

function toggleFullscreen() {
  if (!activeViewport) return;
  try {
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      activeViewport.requestFullscreen?.().then(() => {
        focusGame();
      }).catch(() => {});
    }
  } catch {
    // Ignore fullscreen rejections in restricted environments
  }
}

function cleanupInstance() {
  if (loadTimeoutId !== null) {
    window.clearTimeout(loadTimeoutId);
    loadTimeoutId = null;
  }
  if (fsChangeHandler) {
    document.removeEventListener('fullscreenchange', fsChangeHandler);
    fsChangeHandler = null;
  }
  if (activeIframe) {
    try {
      activeIframe.src = 'about:blank';
    } catch {
      // Ignore teardown errors
    }
  }
  activeIframe = null;
  activeViewport = null;
  activeLoader = null;
  activeFsLabel = null;
  if (window.MashMinecraftCtrl) {
    delete window.MashMinecraftCtrl;
  }
}

export const minecraftApp: AppDefinition = {
  id: 'minecraft',
  name: 'Minecraft',
  icon: 'box',
  width: '1040px',
  height: '660px',
  render() {
    return `
      <div class="flex flex-col h-full w-full bg-neutral-950 text-neutral-100 font-sans text-xs select-none overflow-hidden" id="mash-minecraft-root">
        <div class="h-10 bg-neutral-900 border-b border-emerald-900/50 px-3 flex items-center justify-between shrink-0 z-20">
          <div class="flex items-center space-x-2.5 min-w-0">
            <div class="w-6 h-6 rounded-md overflow-hidden border border-emerald-700/60 shadow-sm shrink-0 flex flex-col">
              <div class="h-2 bg-emerald-500"></div>
              <div class="h-0.5 bg-lime-700"></div>
              <div class="flex-1 bg-amber-900"></div>
            </div>
            <span class="font-bold text-xs text-white tracking-wide truncate">Minecraft</span>
          </div>

          <div class="flex items-center space-x-2 shrink-0">
            <span class="hidden sm:inline text-[10px] text-neutral-400 mr-1">Click inside to play · ESC releases mouse</span>
            <button
              type="button"
              onclick="window.MashMinecraftCtrl?.reload()"
              class="px-2.5 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-md text-[11px] font-medium transition cursor-pointer flex items-center space-x-1.5 border border-neutral-700/70"
              title="Reload Minecraft"
            >
              <i data-lucide="rotate-cw" class="w-3.5 h-3.5"></i>
              <span>Reload</span>
            </button>
            <button
              type="button"
              onclick="window.MashMinecraftCtrl?.toggleFullscreen()"
              class="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded-md text-[11px] font-semibold transition cursor-pointer flex items-center space-x-1.5"
              title="Toggle Fullscreen"
            >
              <i data-lucide="maximize-2" class="w-3.5 h-3.5"></i>
              <span id="mc-fs-label">Fullscreen</span>
            </button>
          </div>
        </div>

        <div class="flex-1 relative w-full h-full bg-black overflow-hidden" id="mc-viewport">
          <iframe
            id="mc-frame"
            title="Minecraft Game"
            src="${MINECRAFT_GAME_URL}"
            class="w-full h-full border-0 bg-black block"
            allow="fullscreen; autoplay; pointer-lock; gamepad; keyboard-map; clipboard-read; clipboard-write"
            allowfullscreen
          ></iframe>

          <div
            id="mc-loader"
            class="absolute inset-0 bg-neutral-950 flex flex-col items-center justify-center space-y-3 transition-opacity duration-300 z-10"
          >
            <div class="w-12 h-12 rounded-lg overflow-hidden border-2 border-emerald-500/70 shadow-lg flex flex-col">
              <div class="h-4 bg-emerald-500"></div>
              <div class="h-1 bg-lime-700"></div>
              <div class="flex-1 bg-amber-900"></div>
            </div>
            <div class="text-sm font-bold text-white tracking-wide">Loading Minecraft…</div>
            <div class="text-[11px] text-neutral-400">Connecting to minecraftdarsh.edgeone.app</div>
          </div>
        </div>
      </div>
    `;
  },
  onMount(winEl: HTMLElement) {
    cleanupInstance();

    activeIframe = winEl.querySelector('#mc-frame') as HTMLIFrameElement | null;
    activeViewport = winEl.querySelector('#mc-viewport') as HTMLElement | null;
    activeLoader = winEl.querySelector('#mc-loader') as HTMLElement | null;
    activeFsLabel = winEl.querySelector('#mc-fs-label') as HTMLElement | null;

    refreshIcons(winEl);
    showLoader();

    if (activeIframe) {
      activeIframe.addEventListener('load', () => {
        hideLoader();
        focusGame();
      }, { once: true });
      activeIframe.addEventListener('error', () => {
        hideLoader();
      }, { once: true });
    }

    if (activeViewport) {
      activeViewport.addEventListener('mousedown', () => {
        focusGame();
      });
    }

    fsChangeHandler = () => updateFullscreenLabel();
    document.addEventListener('fullscreenchange', fsChangeHandler);

    window.MashMinecraftCtrl = {
      reload: reloadGame,
      toggleFullscreen,
      focusGame
    };
  },
  onClose() {
    cleanupInstance();
  }
};
