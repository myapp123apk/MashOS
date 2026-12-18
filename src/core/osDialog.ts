import { soundSystem } from './soundSystem.ts';
import { escapeHTML } from './utils.ts';

export interface ConfirmOptions {
  title?: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

export interface PromptOptions {
  title?: string;
  message: string;
  defaultValue?: string;
  placeholder?: string;
  confirmText?: string;
  cancelText?: string;
  inputType?: 'text' | 'password' | 'url';
}

export interface AlertOptions {
  title?: string;
  message: string;
  buttonText?: string;
}

const MODAL_CONTAINER_ID = 'mashos-global-dialog-root';

function createModalOverlay(zIndex = 9500): HTMLElement {
  const existing = document.getElementById(MODAL_CONTAINER_ID);
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.id = MODAL_CONTAINER_ID;
  overlay.style.zIndex = String(zIndex);
  overlay.className = 'fixed inset-0 bg-black/65 backdrop-blur-md flex items-center justify-center p-4 select-none animate-pop';
  document.body.appendChild(overlay);
  return overlay;
}

export function osConfirm(options: ConfirmOptions | string): Promise<boolean> {
  const opts: ConfirmOptions = typeof options === 'string' ? { message: options } : options;
  if (opts.danger || /error|delete|remove|wipe|reset|warning/i.test(opts.title || '')) {
    soundSystem.playErrorSound();
  }
  return new Promise((resolve) => {
    const overlay = createModalOverlay();
    const title = opts.title || 'Confirm Action';
    const confirmText = opts.confirmText || 'Confirm';
    const cancelText = opts.cancelText || 'Cancel';
    const btnColor = opts.danger
      ? 'bg-rose-600 hover:bg-rose-500 text-white'
      : 'bg-sky-600 hover:bg-sky-500 text-white';

    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" class="w-full max-w-sm glass-dark text-white rounded-3xl p-5 shadow-2xl border border-white/20 space-y-4">
        <div class="flex items-start justify-between border-b border-white/10 pb-3">
          <h3 class="font-bold text-sm text-white">${escapeHTML(title)}</h3>
          <button type="button" data-action="cancel" class="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-300 text-xs cursor-pointer">✕</button>
        </div>
        <p class="text-xs text-gray-200 leading-relaxed whitespace-pre-wrap">${escapeHTML(opts.message)}</p>
        <div class="flex items-center justify-end space-x-2 pt-1">
          <button type="button" data-action="cancel" class="px-3.5 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-white/20 text-gray-200 transition cursor-pointer">${escapeHTML(cancelText)}</button>
          <button type="button" data-action="confirm" class="px-4 py-1.5 rounded-xl text-xs font-semibold shadow-sm transition cursor-pointer ${btnColor}">${escapeHTML(confirmText)}</button>
        </div>
      </div>
    `;

    const cleanup = (result: boolean) => {
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      resolve(result);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup(false);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        cleanup(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    overlay.querySelectorAll('[data-action="cancel"]').forEach((btn) => {
      btn.addEventListener('click', () => cleanup(false));
    });
    overlay.querySelector('[data-action="confirm"]')?.addEventListener('click', () => cleanup(true));
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup(false);
    });
    (overlay.querySelector('[data-action="confirm"]') as HTMLElement | null)?.focus();
  });
}

export function osPrompt(options: PromptOptions | string, defaultValueArg = ''): Promise<string | null> {
  const opts: PromptOptions = typeof options === 'string'
    ? { message: options, defaultValue: defaultValueArg }
    : options;

  return new Promise((resolve) => {
    const overlay = createModalOverlay();
    const title = opts.title || 'MashOS Input';
    const confirmText = opts.confirmText || 'OK';
    const cancelText = opts.cancelText || 'Cancel';
    const inputType = opts.inputType || 'text';

    overlay.innerHTML = `
      <form role="dialog" aria-modal="true" class="w-full max-w-sm glass-dark text-white rounded-3xl p-5 shadow-2xl border border-white/20 space-y-3.5">
        <div class="flex items-start justify-between border-b border-white/10 pb-2.5">
          <h3 class="font-bold text-sm text-white">${escapeHTML(title)}</h3>
          <button type="button" data-action="cancel" class="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-300 text-xs cursor-pointer">✕</button>
        </div>
        <p class="text-xs text-gray-300 leading-relaxed whitespace-pre-wrap">${escapeHTML(opts.message)}</p>
        <input id="mashos-dialog-input" type="${inputType}" value="${escapeHTML(opts.defaultValue || '')}" placeholder="${escapeHTML(opts.placeholder || '')}"
          class="w-full h-9 px-3 text-xs bg-white/10 border border-white/20 rounded-xl text-white placeholder-gray-400 outline-none focus:border-sky-400" />
        <div class="flex items-center justify-end space-x-2 pt-1">
          <button type="button" data-action="cancel" class="px-3.5 py-1.5 rounded-xl text-xs bg-white/10 hover:bg-white/20 text-gray-200 transition cursor-pointer">${escapeHTML(cancelText)}</button>
          <button type="submit" class="px-4 py-1.5 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white shadow-sm transition cursor-pointer">${escapeHTML(confirmText)}</button>
        </div>
      </form>
    `;

    const input = overlay.querySelector('#mashos-dialog-input') as HTMLInputElement | null;
    const form = overlay.querySelector('form');

    const cleanup = (val: string | null) => {
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      resolve(val);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      cleanup(input ? input.value : '');
    });
    overlay.querySelectorAll('[data-action="cancel"]').forEach((btn) => {
      btn.addEventListener('click', () => cleanup(null));
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup(null);
    });

    if (input) {
      input.focus();
      input.select();
    }
  });
}

export function osAlert(options: AlertOptions | string): Promise<void> {
  const opts: AlertOptions = typeof options === 'string' ? { message: options } : options;
  if (/error|fail|denied|unable|warning|invalid/i.test(opts.title || '') || /error|failed|denied/i.test(opts.message || '')) {
    soundSystem.playErrorSound();
  } else {
    soundSystem.playNotificationSound();
  }
  return new Promise((resolve) => {
    const overlay = createModalOverlay();
    const title = opts.title || 'MashOS Notice';
    const buttonText = opts.buttonText || 'OK';

    overlay.innerHTML = `
      <div role="dialog" aria-modal="true" class="w-full max-w-sm glass-dark text-white rounded-3xl p-5 shadow-2xl border border-white/20 space-y-4">
        <div class="flex items-start justify-between border-b border-white/10 pb-2.5">
          <h3 class="font-bold text-sm text-white">${escapeHTML(title)}</h3>
          <button type="button" data-action="close" class="w-6 h-6 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-gray-300 text-xs cursor-pointer">✕</button>
        </div>
        <p class="text-xs text-gray-200 leading-relaxed whitespace-pre-wrap">${escapeHTML(opts.message)}</p>
        <div class="flex justify-end">
          <button type="button" data-action="close" class="px-4 py-1.5 rounded-xl text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white shadow-sm transition cursor-pointer">${escapeHTML(buttonText)}</button>
        </div>
      </div>
    `;

    const cleanup = () => {
      window.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      resolve();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        cleanup();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    overlay.querySelectorAll('[data-action="close"]').forEach((btn) => {
      btn.addEventListener('click', cleanup);
    });
    overlay.addEventListener('click', (e) => {
      if (e.target === overlay) cleanup();
    });
    (overlay.querySelector('[data-action="close"]:last-of-type') as HTMLElement | null)?.focus();
  });
}

if (typeof window !== 'undefined') {
  (window as any).MashDialog = {
    confirm: osConfirm,
    prompt: osPrompt,
    alert: osAlert
  };
}
