// Lightweight synchronous AppDefinition wrapper for code-split lazy-loaded MashOS apps.
import type { AppDefinition } from './types.ts';
import { escapeHTML, refreshIcons } from './utils.ts';

export interface LazyAppMeta {
  id: string;
  name: string;
  icon: string;
  width?: string;
  height?: string;
}

export function createLazyApp(
  meta: LazyAppMeta,
  loader: () => Promise<AppDefinition>
): AppDefinition {
  let loadedApp: AppDefinition | null = null;
  let loadPromise: Promise<AppDefinition> | null = null;
  let mountSeq = 0;

  const ensureLoaded = (): Promise<AppDefinition> => {
    if (loadedApp) return Promise.resolve(loadedApp);
    if (!loadPromise) {
      loadPromise = loader()
        .then((modApp) => {
          loadedApp = modApp;
          return modApp;
        })
        .catch((err) => {
          loadPromise = null;
          throw err;
        });
    }
    return loadPromise;
  };

  const hostId = `mash-lazy-host-${meta.id.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return {
    id: meta.id,
    name: meta.name,
    icon: meta.icon,
    width: meta.width,
    height: meta.height,
    render() {
      if (loadedApp) {
        return loadedApp.render();
      }
      return `
        <div id="${hostId}" class="h-full w-full relative overflow-hidden">
          <div class="h-full w-full flex flex-col items-center justify-center gap-2 bg-slate-950/95 text-slate-400 text-xs select-none">
            <div class="w-5 h-5 rounded-full border-2 border-slate-700 border-t-blue-500 animate-spin"></div>
            <span>Opening ${escapeHTML(meta.name)}...</span>
          </div>
        </div>
      `;
    },
    onMount(winEl: HTMLElement) {
      if (loadedApp) {
        loadedApp.onMount?.(winEl);
        return;
      }
      const seq = ++mountSeq;
      void ensureLoaded()
        .then((realApp) => {
          if (seq !== mountSeq || winEl.dataset.closing === '1' || !winEl.isConnected) return;
          const host = winEl.querySelector(`#${hostId}`) as HTMLElement | null;
          if (host) {
            host.innerHTML = realApp.render();
            refreshIcons(host);
          }
          realApp.onMount?.(winEl);
        })
        .catch((err) => {
          if (seq !== mountSeq || !winEl.isConnected) return;
          const host = winEl.querySelector(`#${hostId}`) as HTMLElement | null;
          if (host) {
            host.innerHTML = `
              <div class="h-full w-full flex flex-col items-center justify-center gap-2 bg-slate-950 text-rose-300 text-xs p-6 text-center">
                <span class="font-semibold">Unable to load ${escapeHTML(meta.name)}</span>
                <span class="text-[11px] text-slate-400">${escapeHTML(err?.message || 'Module failed to load.')}</span>
              </div>
            `;
          }
        });
    },
    onReload(winEl: HTMLElement) {
      if (!loadedApp) {
        this.onMount?.(winEl);
        return;
      }
      loadedApp.onClose?.();
      const target =
        (winEl.querySelector(`#${hostId}`) as HTMLElement | null) ||
        (winEl.querySelector(`#win-body-${meta.id}`) as HTMLElement | null);
      if (target) {
        target.innerHTML = loadedApp.render();
        refreshIcons(target);
      }
      loadedApp.onMount?.(winEl);
    },
    onClose() {
      mountSeq++;
      loadedApp?.onClose?.();
    }
  };
}
