// Blox Build Application for MashOS (iframe to https://tinyurl.com/blox-build without extra bars)
import type { AppDefinition } from '../../core/types.ts';

const BLOX_BUILD_URL = 'https://tinyurl.com/blox-build';

let activeIframe: HTMLIFrameElement | null = null;

export const bloxBuildApp: AppDefinition = {
  id: 'bloxbuild',
  name: 'Blox Build',
  icon: 'blocks',
  width: '1040px',
  height: '660px',
  render() {
    return `
      <div class="w-full h-full bg-slate-950 overflow-hidden" id="mash-bloxbuild-root">
        <iframe
          id="bloxbuild-frame"
          title="Blox Build"
          src="${BLOX_BUILD_URL}"
          class="w-full h-full border-0 block bg-slate-950"
          allow="fullscreen; autoplay; pointer-lock; gamepad; keyboard-map; clipboard-read; clipboard-write"
          allowfullscreen
        ></iframe>
      </div>
    `;
  },
  onMount(winEl: HTMLElement) {
    activeIframe = winEl.querySelector('#bloxbuild-frame') as HTMLIFrameElement | null;
    if (activeIframe) {
      activeIframe.addEventListener(
        'load',
        () => {
          try {
            activeIframe?.focus();
          } catch {
            // Ignore cross-origin focus issues
          }
        },
        { once: true }
      );
    }
  },
  onClose() {
    if (activeIframe) {
      try {
        activeIframe.src = 'about:blank';
      } catch {
        // Ignore teardown errors
      }
      activeIframe = null;
    }
  }
};
