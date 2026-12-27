import { escapeHTML, refreshIcons } from './utils.ts';

export type ToastType = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  duration?: number;
  appId?: string;
  tag?: string;
  action?: ToastAction;
}

interface ActiveToast {
  id: number;
  title: string;
  message: string;
  type: ToastType;
  duration: number;
  timer: number | null;
  remaining: number;
  startedAt: number;
  el: HTMLElement;
}

const DEFAULT_DURATIONS: Record<ToastType, number> = {
  info: 3500,
  success: 3500,
  warning: 4600,
  error: 5600
};

const MAX_VISIBLE_TOASTS = 4;

const TYPE_ICONS: Record<ToastType, string> = {
  info: 'info',
  success: 'check-circle-2',
  warning: 'alert-triangle',
  error: 'alert-circle'
};

export class ToastManager {
  private container: HTMLElement | null = null;
  private toasts: ActiveToast[] = [];
  private recentTags = new Map<string, number>();
  private recentMessages = new Map<string, number>();
  private nextId = 1;

  private ensureContainer(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    if (this.container && document.body.contains(this.container)) {
      return this.container;
    }
    let el = document.getElementById('mash-toast-container');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mash-toast-container';
      el.className = 'mash-toast-container';
      el.setAttribute('role', 'region');
      el.setAttribute('aria-label', 'Status messages');
      el.setAttribute('aria-live', 'polite');
      document.body.appendChild(el);
    }
    this.container = el;
    return el;
  }

  public show(
    title: string,
    message: string,
    type: ToastType = 'info',
    options?: ToastOptions
  ): number | null {
    const container = this.ensureContainer();
    if (!container) return null;

    const cleanTitle = String(title || '').trim();
    const cleanMessage = String(message || '').trim();
    if (!cleanTitle && !cleanMessage) return null;

    const now = Date.now();
    if (options?.tag) {
      const prev = this.recentTags.get(options.tag);
      if (prev && now - prev < 2000) return null;
      this.recentTags.set(options.tag, now);
    }

    const dedupKey = `${type}:${cleanTitle}:${cleanMessage}`;
    const prevMsg = this.recentMessages.get(dedupKey);
    if (prevMsg && now - prevMsg < 2000) return null;
    this.recentMessages.set(dedupKey, now);
    if (this.recentMessages.size > 60) {
      for (const [k, ts] of this.recentMessages.entries()) {
        if (now - ts > 5000) this.recentMessages.delete(k);
      }
    }

    // Keep toast stack compact and non-intrusive
    while (this.toasts.length >= MAX_VISIBLE_TOASTS) {
      const oldest = this.toasts[0];
      this.dismiss(oldest.id);
    }

    const id = this.nextId++;
    const duration = Math.max(1800, Number(options?.duration || DEFAULT_DURATIONS[type] || 3500));

    const el = document.createElement('div');
    el.className = `mash-toast mash-toast-${type}`;
    el.setAttribute('data-toast-id', String(id));
    el.setAttribute('role', type === 'error' ? 'alert' : 'status');

    const iconName = TYPE_ICONS[type] || 'info';
    const actionBtnHtml = options?.action
      ? `<button type="button" class="mash-toast-action">${escapeHTML(options.action.label)}</button>`
      : options?.appId
        ? `<button type="button" class="mash-toast-action">Open</button>`
        : '';

    el.innerHTML = `
      <span class="mash-toast-accent" aria-hidden="true"></span>
      <span class="mash-toast-icon" aria-hidden="true">
        <i data-lucide="${iconName}" class="w-4 h-4"></i>
      </span>
      <div class="mash-toast-body">
        ${cleanTitle ? `<div class="mash-toast-title">${escapeHTML(cleanTitle)}</div>` : ''}
        ${cleanMessage ? `<div class="mash-toast-msg">${escapeHTML(cleanMessage)}</div>` : ''}
        ${actionBtnHtml ? `<div class="mash-toast-actions">${actionBtnHtml}</div>` : ''}
      </div>
      <button type="button" class="mash-toast-close" aria-label="Dismiss message">
        <i data-lucide="x" class="w-3.5 h-3.5"></i>
      </button>
      <span class="mash-toast-progress" aria-hidden="true" style="animation-duration:${duration}ms"></span>
    `;

    const closeBtn = el.querySelector('.mash-toast-close') as HTMLButtonElement | null;
    closeBtn?.addEventListener('click', (e) => {
      e.stopPropagation();
      this.dismiss(id);
    });

    const actionBtn = el.querySelector('.mash-toast-action') as HTMLButtonElement | null;
    if (actionBtn) {
      actionBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (options?.action) {
          options.action.onClick();
        } else if (options?.appId) {
          (window as any).MashCore?.apps?.open?.(options.appId);
        }
        this.dismiss(id);
      });
    }

    const record: ActiveToast = {
      id,
      title: cleanTitle,
      message: cleanMessage,
      type,
      duration,
      timer: null,
      remaining: duration,
      startedAt: Date.now(),
      el
    };

    const scheduleTimer = () => {
      record.startedAt = Date.now();
      record.timer = window.setTimeout(() => this.dismiss(id), record.remaining);
      const bar = el.querySelector('.mash-toast-progress') as HTMLElement | null;
      if (bar) bar.style.animationPlayState = 'running';
    };

    const pauseTimer = () => {
      if (record.timer !== null) {
        window.clearTimeout(record.timer);
        record.timer = null;
        record.remaining = Math.max(400, record.remaining - (Date.now() - record.startedAt));
        const bar = el.querySelector('.mash-toast-progress') as HTMLElement | null;
        if (bar) bar.style.animationPlayState = 'paused';
      }
    };

    el.addEventListener('mouseenter', pauseTimer);
    el.addEventListener('mouseleave', scheduleTimer);

    this.toasts.push(record);
    container.appendChild(el);
    refreshIcons(el);

    requestAnimationFrame(() => {
      el.classList.add('is-visible');
    });

    scheduleTimer();
    return id;
  }

  public info(title: string, message: string, options?: ToastOptions): number | null {
    return this.show(title, message, 'info', options);
  }

  public success(title: string, message: string, options?: ToastOptions): number | null {
    return this.show(title, message, 'success', options);
  }

  public warning(title: string, message: string, options?: ToastOptions): number | null {
    return this.show(title, message, 'warning', options);
  }

  public error(title: string, message: string, options?: ToastOptions): number | null {
    return this.show(title, message, 'error', options);
  }

  public dismiss(id: number): void {
    const idx = this.toasts.findIndex((t) => t.id === id);
    if (idx === -1) return;
    const record = this.toasts[idx];
    this.toasts.splice(idx, 1);
    if (record.timer !== null) {
      window.clearTimeout(record.timer);
      record.timer = null;
    }
    record.el.classList.remove('is-visible');
    record.el.classList.add('is-leaving');
    window.setTimeout(() => {
      record.el.remove();
    }, 200);
  }

  public clear(): void {
    const ids = this.toasts.map((t) => t.id);
    for (const id of ids) {
      this.dismiss(id);
    }
  }
}

export const toast = new ToastManager();
