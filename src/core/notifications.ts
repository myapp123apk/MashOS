import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, setDoc, updateDoc } from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import { soundSystem } from './soundSystem.ts';
import { tauriBridge } from './tauriBridge.ts';
import { CLOUD_PREFS_EVENT, userCloudSync } from './userCloudSync.ts';
import type { SystemNotification } from './types.ts';
import { escapeHTML, refreshIcons } from './utils.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import { appChangeTracker } from './appChangeTracker.ts';
import { toast } from './toast.ts';

export type NotificationChannel = 'auto' | 'toast' | 'notification';

export interface NotificationAddOptions {
  appId?: string;
  silent?: boolean;
  persistent?: boolean;
  tag?: string;
  channel?: NotificationChannel;
  duration?: number;
}

const TRANSIENT_INFO_PATTERN = /\b(complete|completed|finished|done|saved|copied|deleted|removed|restored|updated|changed|applied|switched|created|uploaded|downloaded|exported|imported|installed|uninstalled|connected|disconnected|revoked|captured|empty|started|stopped|cleared|reset|synced|ready|opened|inserted|placed|drafted|blocked|turned off|install from market|shortcut|no open windows|open at least)\b/i;

const PERSISTENT_ALERT_PATTERN = /\b(new message|new email|new emails|pairing request|file received|real-time notification)\b/i;

function shouldRouteToToast(
  title: string,
  message: string,
  type: 'info' | 'success' | 'warning' | 'error'
): boolean {
  if (type === 'error' || type === 'success' || type === 'warning') {
    return true;
  }
  const combined = `${title} ${message}`;
  if (PERSISTENT_ALERT_PATTERN.test(combined)) {
    return false;
  }
  return TRANSIENT_INFO_PATTERN.test(combined);
}

const DEFAULT_MANAGED_APPS: Array<{ id: string; label: string }> = [
  { id: 'system', label: 'MashOS System & Sync' },
  { id: 'automate', label: 'Automate Routines' },
  { id: 'wireless', label: 'Wireless Transfers' },
  { id: 'develop', label: 'Develop Updates' },
  { id: 'chat', label: 'Messages' },
  { id: 'focustimer', label: 'Focus Timer' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'mail', label: 'Gmail' },
  { id: 'files', label: 'File Manager' }
];

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export class NotificationManager {
  public list: SystemNotification[] = [];
  private currentUserKey: string = 'guest';
  private dnd: boolean = false;
  private appPrefs: Record<string, boolean> = {};
  private recentTags: Map<string, number> = new Map();

  private sessionNotifsByUser = new Map<string, SystemNotification[]>();

  constructor() {
    this.resolveUserKey();
    this.load();
    window.addEventListener('mashos_user_changed', () => {
      this.switchUser();
    });
    window.addEventListener(CLOUD_PREFS_EVENT, () => {
      const p = userCloudSync.getPreferences();
      this.dnd = !!p.dnd;
      this.appPrefs = p.notifAppPrefs && typeof p.notifAppPrefs === 'object' ? { ...p.notifAppPrefs } : {};
      this.updateIndicators();
    });
  }

  private resolveUserKey(): string {
    const uid = auth?.currentUser?.uid;
    if (uid) {
      this.currentUserKey = uid;
      return uid;
    }
    const active = typeof window !== 'undefined' ? (window as any).currentUserAccount : null;
    if (active?.uid) {
      this.currentUserKey = String(active.uid);
      return this.currentUserKey;
    }
    this.currentUserKey = 'guest';
    return 'guest';
  }

  public switchUser() {
    const prevKey = this.currentUserKey;
    this.sessionNotifsByUser.set(prevKey, [...this.list]);
    this.resolveUserKey();
    this.load();
    this.render();
    void this.syncFromCloud();
  }

  public load() {
    this.list = [...(this.sessionNotifsByUser.get(this.currentUserKey) || [])];
    const p = userCloudSync.getPreferences();
    this.dnd = !!p.dnd;
    this.appPrefs = p.notifAppPrefs && typeof p.notifAppPrefs === 'object' ? { ...p.notifAppPrefs } : {};
  }

  public save() {
    this.sessionNotifsByUser.set(this.currentUserKey, [...this.list]);
  }

  public isDnd(): boolean {
    return this.dnd;
  }

  public setDnd(enabled: boolean): boolean {
    const next = !!enabled;
    const prev = this.dnd;
    if (appChangeTracker.getActiveApp()) {
      appChangeTracker.recordPrefMutation('dnd', prev);
    } else {
      appChangeTracker.clearPrefKeyAcrossApps('dnd');
    }
    this.dnd = next;
    userCloudSync.updatePreferences({ dnd: this.dnd }, true);
    this.updateIndicators();
    window.dispatchEvent(new CustomEvent('mashos_dnd_changed', { detail: { enabled: this.dnd } }));
    return this.dnd;
  }

  public toggleDnd(): boolean {
    return this.setDnd(!this.dnd);
  }

  public getAppPref(appId: string): boolean {
    if (!appId) return true;
    return this.appPrefs[appId] !== false;
  }

  public setAppPref(appId: string, enabled: boolean) {
    this.appPrefs[appId] = !!enabled;
    userCloudSync.updatePreferences({ notifAppPrefs: { ...this.appPrefs } }, true);
  }

  public getManagedAppPrefs(): Array<{ id: string; label: string; enabled: boolean }> {
    return DEFAULT_MANAGED_APPS.map((a) => ({
      ...a,
      enabled: this.getAppPref(a.id)
    }));
  }

  public getUnreadCount(): number {
    return this.list.filter((n) => n.read === false).length;
  }

  public add(
    title: string,
    message: string,
    type: 'info' | 'success' | 'warning' | 'error' = 'info',
    options?: NotificationAddOptions
  ) {
    const appId = options?.appId;
    if (appId && !this.getAppPref(appId)) {
      return;
    }

    const channel = options?.channel || 'auto';
    if (channel === 'toast' || (channel === 'auto' && shouldRouteToToast(title, message, type))) {
      toast.show(title, message, type, {
        appId,
        tag: options?.tag,
        duration: options?.duration
      });
      return;
    }

    // Deduplicate identical notifications or identical tags within 3 seconds
    const now = Date.now();
    if (options?.tag) {
      const lastTagAt = this.recentTags.get(options.tag);
      if (lastTagAt && now - lastTagAt < 3000) return;
      this.recentTags.set(options.tag, now);
    }

    const isDup = this.list.some((n) => n.title === title && n.message === message && (now - n.timestamp) < 3000);
    if (isDup) return;

    const notif: SystemNotification = {
      id: now,
      title,
      message,
      type,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      timestamp: now,
      appId,
      read: false
    };

    this.list.unshift(notif);
    if (this.list.length > 50) this.list.pop();
    this.save();
    this.render();

    if (!this.dnd && !options?.silent) {
      if (type === 'error' || type === 'warning') {
        soundSystem.playErrorSound();
      } else {
        soundSystem.playNotificationSound();
      }
      void this.dispatchDesktopNotification(notif, options?.tag);
    }

    if (options?.persistent !== false) {
      void this.persistSingleToCloud(notif);
    }
  }

  public show(opt: {
    title: string;
    message: string;
    type?: 'info' | 'success' | 'warning' | 'error' | 'system';
    appId?: string;
    silent?: boolean;
    tag?: string;
    channel?: NotificationChannel;
  }) {
    const t = opt.type === 'system' ? 'info' : (opt.type || 'info');
    this.add(opt.title, opt.message, t, {
      appId: opt.appId,
      silent: opt.silent,
      tag: opt.tag,
      channel: opt.channel
    });
  }

  public markRead(id: number) {
    const target = this.list.find((n) => n.id === id);
    if (!target || target.read === true) return;
    target.read = true;
    this.save();
    this.render();

    const uid = auth?.currentUser?.uid;
    if (db && uid) {
      void updateDoc(doc(db, 'users', uid, 'notifications', String(id)), { read: true }).catch(() => {});
    }
  }

  public markAllRead() {
    let changed = false;
    this.list.forEach((n) => {
      if (n.read === false) {
        n.read = true;
        changed = true;
      }
    });
    if (!changed) {
      this.updateIndicators();
      return;
    }
    this.save();
    this.render();

    const uid = auth?.currentUser?.uid;
    if (db && uid) {
      const fsDb = db;
      this.list.slice(0, 20).forEach((n) => {
        void updateDoc(doc(fsDb, 'users', uid, 'notifications', String(n.id)), { read: true }).catch(() => {});
      });
    }
  }

  public openFromNotification(id: number) {
    const target = this.list.find((n) => n.id === id);
    if (!target) return;
    this.markRead(id);
    if (target.appId) {
      (window as any).MashCore?.apps?.open(target.appId);
      document.getElementById('notification-panel')?.classList.add('hidden');
      document.getElementById('win11-action-center')?.classList.add('hidden');
    }
  }

  public clearAll() {
    const existingIds = this.list.map((n) => String(n.id));
    this.list = [];
    this.save();
    this.render();

    const uid = auth?.currentUser?.uid;
    if (db && uid) {
      const fsDb = db;
      existingIds.slice(0, 25).forEach((idStr) => {
        void deleteDoc(doc(fsDb, 'users', uid, 'notifications', idStr)).catch(() => {});
      });
    }
  }

  public removeByAppId(appId: string) {
    if (!appId) return;
    const removedIds = this.list.filter((n) => n.appId === appId).map((n) => String(n.id));
    if (removedIds.length > 0) {
      this.list = this.list.filter((n) => n.appId !== appId);
      this.save();
      this.render();
      this.updateIndicators();

      const uid = auth?.currentUser?.uid;
      if (db && uid && !isVmSandboxMode()) {
        const fsDb = db;
        removedIds.slice(0, 25).forEach((idStr) => {
          void deleteDoc(doc(fsDb, 'users', uid, 'notifications', idStr)).catch(() => {});
        });
      }
    }

    if (Object.prototype.hasOwnProperty.call(this.appPrefs, appId)) {
      delete this.appPrefs[appId];
      userCloudSync.updatePreferences({ notifAppPrefs: { ...this.appPrefs } }, true);
    }
  }

  private async persistSingleToCloud(notif: SystemNotification) {
    if (isVmSandboxMode()) return;
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    try {
      await setDoc(doc(db, 'users', uid, 'notifications', String(notif.id)), {
        id: String(notif.id),
        ownerUid: uid,
        title: notif.title.slice(0, 180),
        message: notif.message.slice(0, 2000),
        type: notif.type,
        appId: notif.appId || null,
        read: notif.read === true,
        time: notif.time,
        timestamp: notif.timestamp
      });
    } catch {
      // Silently ignore offline/transient errors; local persistence remains source of truth
    }
  }

  public async syncFromCloud() {
    if (isVmSandboxMode()) return;
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    try {
      const q = query(
        collection(db, 'users', uid, 'notifications'),
        orderBy('timestamp', 'desc'),
        limit(30)
      );
      const snap = await getDocs(q);
      if (snap.empty) return;

      const byId = new Map<number, SystemNotification>();
      this.list.forEach((n) => byId.set(n.id, n));
      let changed = false;
      snap.forEach((d) => {
        const data = d.data();
        const numId = Number(data.timestamp || data.id);
        if (!Number.isFinite(numId)) return;
        const existing = byId.get(numId);
        const nextRead = existing?.read === true || data.read === true;
        if (!existing || existing.read !== nextRead || existing.message !== String(data.message || '')) {
          changed = true;
        }
        byId.set(numId, {
          id: numId,
          title: String(data.title || 'Notification'),
          message: String(data.message || ''),
          type: (data.type as any) || 'info',
          time: String(data.time || ''),
          timestamp: Number(data.timestamp || numId),
          appId: data.appId || undefined,
          read: nextRead
        });
      });

      if (changed) {
        this.list = Array.from(byId.values())
          .sort((a, b) => b.timestamp - a.timestamp)
          .slice(0, 50);
        this.save();
        this.render();
      }
    } catch { /* ignore */ }
  }

  public getDesktopPermission(): NotificationPermission | 'unsupported' | 'tauri' {
    if (tauriBridge.isTauri()) return 'tauri';
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission;
  }

  public async getDesktopPermissionAsync(): Promise<NotificationPermission | 'unsupported'> {
    if (tauriBridge.isTauri()) {
      const perm = await tauriBridge.getNotificationPermission();
      return perm === 'prompt' ? 'default' : perm;
    }
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission;
  }

  public async requestDesktopPermission(): Promise<NotificationPermission | 'unsupported'> {
    if (tauriBridge.isTauri()) {
      const perm = await tauriBridge.requestNotificationPermission();
      return perm === 'prompt' ? 'default' : perm;
    }
    if (typeof Notification === 'undefined') return 'unsupported';
    const res = await Notification.requestPermission();
    return res;
  }

  public async isWebPushSubscribed(): Promise<boolean> {
    if (isVmSandboxMode()) return false;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return false;
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      return !!sub;
    } catch {
      return false;
    }
  }

  public async subscribeWebPush(): Promise<{ ok: boolean; message: string }> {
    if (isVmSandboxMode()) {
      return { ok: false, message: 'Web Push is disabled in isolated VM sandbox mode.' };
    }
    if (tauriBridge.isTauri()) {
      const perm = await this.requestDesktopPermission();
      if (perm === 'granted') {
        return { ok: true, message: 'Native desktop notification permission granted and active.' };
      }
      return {
        ok: false,
        message: 'Desktop notification permission was denied. Enable notifications for MashOS in OS System Settings.'
      };
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || typeof Notification === 'undefined') {
      return { ok: false, message: 'Web Push is not supported in this browser.' };
    }
    const perm = await this.requestDesktopPermission();
    if (perm !== 'granted') {
      return { ok: false, message: 'Browser notification permission was not granted.' };
    }
    const user = auth?.currentUser;
    if (!user) {
      return { ok: true, message: 'Browser desktop notifications enabled (sign in to cloud account for server Web Push).' };
    }
    try {
      const cfgResp = await fetch('/api/push/config');
      const cfg = await cfgResp.json();
      if (!cfg?.enabled || !cfg?.publicKey) {
        return { ok: false, message: 'Server VAPID Web Push configuration unavailable.' };
      }

      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        const applicationServerKey = urlBase64ToUint8Array(String(cfg.publicKey));
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: applicationServerKey as BufferSource
        });
      }
      const token = await user.getIdToken();
      const saveResp = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({ subscription: sub.toJSON() })
      });
      if (!saveResp.ok) {
        const err = await saveResp.json().catch(() => ({}));
        return { ok: false, message: err?.error || 'Could not register push subscription.' };
      }
      return { ok: true, message: 'Real-time desktop Web Push subscription active.' };
    } catch (err: any) {
      return { ok: false, message: err?.message || 'Push subscription failed.' };
    }
  }

  public async unsubscribeWebPush(): Promise<boolean> {
    if (isVmSandboxMode()) return false;
    try {
      if (!('serviceWorker' in navigator)) return false;
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      const endpoint = sub?.endpoint;
      if (sub) await sub.unsubscribe();
      const user = auth?.currentUser;
      if (user) {
        const token = await user.getIdToken();
        await fetch('/api/push/subscribe', {
          method: 'DELETE',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ endpoint })
        }).catch(() => {});
      }
      return true;
    } catch {
      return false;
    }
  }

  public async sendTestNotification(): Promise<{ deliveredWebPush: boolean; message: string }> {
    const title = 'MashOS Real-Time Notification';
    const body = 'Notifications are active and ready across MashOS apps.';
    if (isVmSandboxMode()) {
      this.add(title, body, 'info', { appId: 'settings', persistent: false, channel: 'notification', tag: `test_${Date.now()}` });
      return { deliveredWebPush: false, message: 'Sent local VM notification.' };
    }

    if (tauriBridge.isTauri()) {
      const perm = await this.requestDesktopPermission();
      this.add(title, body, 'info', { appId: 'settings', channel: 'notification', tag: `test_${Date.now()}` });
      return {
        deliveredWebPush: false,
        message: perm === 'granted'
          ? 'Sent native desktop notification.'
          : 'Desktop notification permission is denied in OS settings (logged in Notification Center).'
      };
    }

    this.add(title, body, 'info', { appId: 'settings', channel: 'notification', tag: `test_${Date.now()}` });

    const user = auth?.currentUser;
    if (user) {
      try {
        const subActive = await this.isWebPushSubscribed();
        if (subActive) {
          const token = await user.getIdToken();
          const resp = await fetch('/api/push/notify', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ title, body, appId: 'settings', tag: `push_test_${Date.now()}` })
          });
          if (resp.ok) {
            const data = await resp.json();
            return {
              deliveredWebPush: (data.sent || 0) > 0,
              message: (data.sent || 0) > 0
                ? 'Sent local & server Web Push notification.'
                : 'Sent desktop notification.'
            };
          }
        }
      } catch { /* fall through */ }
    }
    return { deliveredWebPush: false, message: 'Sent desktop notification.' };
  }

  private async dispatchDesktopNotification(notif: SystemNotification, customTag?: string) {
    if (tauriBridge.isTauri()) {
      await tauriBridge.sendNativeNotification(notif.title, notif.message, notif.appId);
      return;
    }
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      return;
    }

    const tag = customTag || `mashos_${notif.appId || 'sys'}_${Math.floor(notif.timestamp / 3000)}`;
    const url = notif.appId ? `/?openApp=${encodeURIComponent(notif.appId)}` : '/';

    try {
      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration('/');
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(notif.title, {
            body: notif.message,
            icon: '/pwa-192x192.png',
            badge: '/pwa-192x192.png',
            tag,
            data: { appId: notif.appId, url }
          });
          return;
        }
      }
      const n = new Notification(notif.title, {
        body: notif.message,
        icon: '/pwa-192x192.png',
        tag
      });
      n.onclick = () => {
        window.focus();
        if (notif.appId) {
          (window as any).MashCore?.apps?.open(notif.appId);
        }
        n.close();
      };
    } catch {
      // Browser blocked background notification popup
    }
  }

  public updateIndicators() {
    const unread = this.getUnreadCount();
    const badge = document.getElementById('notif-badge');
    if (badge) {
      if (unread > 0) {
        badge.classList.remove('hidden');
        badge.textContent = unread > 9 ? '9+' : String(unread);
      } else {
        badge.classList.add('hidden');
        badge.textContent = '';
      }
    }

    const win11Dot = document.getElementById('win11-notif-dot');
    if (win11Dot) {
      if (unread > 0) win11Dot.classList.remove('hidden');
      else win11Dot.classList.add('hidden');
    }

    const headerCount = document.getElementById('notif-unread-count');
    if (headerCount) {
      headerCount.textContent = unread > 0 ? `${unread} unread` : 'All caught up';
    }

    const dndBtn = document.getElementById('notif-dnd-btn');
    if (dndBtn) {
      dndBtn.classList.toggle('bg-amber-500/20', this.dnd);
      dndBtn.classList.toggle('text-amber-300', this.dnd);
      dndBtn.classList.toggle('border-amber-400/40', this.dnd);
      dndBtn.setAttribute('aria-pressed', String(this.dnd));
      dndBtn.title = this.dnd ? 'Do Not Disturb is On (Click to disable)' : 'Turn on Do Not Disturb';
    }

    const win11Dnd = document.getElementById('win11-dnd-toggle');
    if (win11Dnd) {
      win11Dnd.classList.toggle('bg-amber-500/25', this.dnd);
      win11Dnd.classList.toggle('border-amber-400/50', this.dnd);
    }

    const macDnd = document.getElementById('macos-dnd-toggle');
    if (macDnd) {
      macDnd.classList.toggle('bg-indigo-500/40', this.dnd);
      macDnd.classList.toggle('border-indigo-400/50', this.dnd);
    }
  }

  public render() {
    this.updateIndicators();

    const targets = [
      document.getElementById('notification-list'),
      document.getElementById('win11-notif-list')
    ].filter(Boolean) as HTMLElement[];

    if (!targets.length) return;

    const typeIcons: Record<string, string> = {
      info: 'info',
      success: 'check-circle-2',
      warning: 'alert-triangle',
      error: 'alert-octagon'
    };

    const typeColors: Record<string, string> = {
      info: 'text-blue-400',
      success: 'text-emerald-400',
      warning: 'text-amber-400',
      error: 'text-red-400'
    };

    const html = this.list.length === 0
      ? `<div class="text-xs text-gray-400 text-center py-8">No notifications</div>`
      : this.list.map((n) => {
          const isUnread = n.read === false;
          const clickable = n.appId ? 'cursor-pointer' : '';
          return `
            <div data-notif-id="${n.id}"
              onclick="window.MashCore?.notifications?.${n.appId ? `openFromNotification(${n.id})` : `markRead(${n.id})`}"
              class="${clickable} ${isUnread ? 'bg-white/10 border-blue-400/35' : 'bg-white/5 border-white/5 opacity-80'} hover:bg-white/15 p-3 rounded-xl border transition flex space-x-2.5 items-start">
              <i data-lucide="${typeIcons[n.type] || 'bell'}" class="w-4 h-4 ${typeColors[n.type] || 'text-blue-400'} shrink-0 mt-0.5"></i>
              <div class="flex-1 min-w-0">
                <div class="flex items-center justify-between text-xs font-semibold mb-0.5 gap-2">
                  <span class="${typeColors[n.type] || 'text-white'} truncate flex items-center gap-1.5">
                    ${isUnread ? '<span class="w-1.5 h-1.5 rounded-full bg-blue-400 shrink-0"></span>' : ''}
                    <span class="truncate">${escapeHTML(n.title)}</span>
                  </span>
                  <span class="text-[10px] text-gray-400 shrink-0 tabular-nums">${escapeHTML(n.time)}</span>
                </div>
                <p class="text-[11px] text-gray-300 leading-relaxed break-words">${escapeHTML(n.message)}</p>
                ${n.appId ? `<div class="mt-1 text-[10px] text-blue-300 font-medium">Open ${escapeHTML(n.appId)}</div>` : ''}
              </div>
            </div>
          `;
        }).join('');

    for (const el of targets) {
      el.innerHTML = html;
      refreshIcons(el);
    }
  }
}

export const notifications = new NotificationManager();
