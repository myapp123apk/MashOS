/**
 * MashOS Tauri Desktop Bridge
 * Safely interfaces with Tauri v2 global IPC (`window.__TAURI__`) when packaged as a desktop app,
 * and gracefully reports unsupported status when running inside a standard web browser.
 */

interface TauriGlobal {
  core?: {
    invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event?: {
    listen: <T = unknown>(
      event: string,
      handler: (ev: { payload: T }) => void
    ) => Promise<() => void>;
  };
}

class TauriBridge {
  private get tauri(): TauriGlobal | null {
    const win = window as unknown as { __TAURI__?: TauriGlobal; __TAURI_INTERNALS__?: unknown };
    if (win.__TAURI__?.core?.invoke) return win.__TAURI__;
    return null;
  }

  public isTauri(): boolean {
    return this.tauri !== null;
  }

  public async invoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T | null> {
    if (!this.tauri?.core?.invoke) return null;
    try {
      return await this.tauri.core.invoke<T>(cmd, args);
    } catch {
      return null;
    }
  }

  public async getNotificationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
    if (!this.isTauri()) return 'denied';
    try {
      const granted = await this.tauri!.core!.invoke<boolean | null>('plugin:notification|is_permission_granted');
      if (granted === true) return 'granted';
      if (granted === false) return 'denied';
    } catch {
      // Fallback below
    }
    if (typeof Notification !== 'undefined') {
      if (Notification.permission === 'granted') return 'granted';
      if (Notification.permission === 'denied') return 'denied';
    }
    return 'prompt';
  }

  public async requestNotificationPermission(): Promise<'granted' | 'denied' | 'prompt'> {
    if (!this.isTauri()) return 'denied';
    const current = await this.getNotificationPermission();
    if (current === 'granted') return 'granted';

    try {
      const res = await this.tauri!.core!.invoke<string | null>('plugin:notification|request_permission');
      if (res === 'granted') return 'granted';
      if (res === 'denied') return 'denied';
    } catch {
      // Fallback to WebView Notification permission prompt if available
    }

    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      try {
        const webRes = await Notification.requestPermission();
        if (webRes === 'granted') return 'granted';
        if (webRes === 'denied') return 'denied';
      } catch { /* ignore */ }
    }

    return await this.getNotificationPermission();
  }

  public async sendNativeNotification(title: string, body: string, appId?: string): Promise<boolean> {
    if (!this.isTauri()) return false;
    try {
      let perm = await this.getNotificationPermission();
      if (perm === 'prompt') {
        perm = await this.requestNotificationPermission();
      }
      if (perm === 'denied') return false;

      await this.tauri!.core!.invoke('send_native_notification', {
        title,
        body,
        appId: appId || null
      });
      return true;
    } catch {
      return false;
    }
  }

  public async setBackgroundMode(enabled: boolean): Promise<boolean | null> {
    return this.invoke<boolean>('set_background_mode', { enabled });
  }

  public async getBackgroundMode(): Promise<boolean | null> {
    return this.invoke<boolean>('get_background_mode');
  }

  public async setAutostart(enabled: boolean): Promise<boolean | null> {
    return this.invoke<boolean>('set_autostart', { enabled });
  }

  public async getAutostart(): Promise<boolean | null> {
    return this.invoke<boolean>('get_autostart');
  }

  public async focusMainWindow(openAppId?: string): Promise<void> {
    await this.invoke('focus_main_window', { openAppId: openAppId || null });
  }

  public async onNavigateApp(cb: (appId: string) => void): Promise<() => void> {
    if (!this.tauri?.event?.listen) return () => {};
    try {
      return await this.tauri.event.listen<string>('mashos://open-app', (ev) => {
        if (typeof ev?.payload === 'string' && ev.payload) {
          cb(ev.payload);
        }
      });
    } catch {
      return () => {};
    }
  }

  public async onTrayAction(cb: (action: string) => void): Promise<() => void> {
    if (!this.tauri?.event?.listen) return () => {};
    try {
      return await this.tauri.event.listen<string>('mashos://tray-action', (ev) => {
        if (typeof ev?.payload === 'string' && ev.payload) {
          cb(ev.payload);
        }
      });
    } catch {
      return () => {};
    }
  }
}

export const tauriBridge = new TauriBridge();
