import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
  type Unsubscribe
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';
import { filesystem } from './filesystem.ts';
import { notifications } from './notifications.ts';
import { CLOUD_APP_STATE_EVENT, userCloudSync } from './userCloudSync.ts';
import { isVmSandboxMode } from './vmSandbox.ts';

export interface UnifiedPeer {
  key: string;
  devicePeerId?: string;
  wsPeerId?: string;
  cloudUid?: string;
  tabPeerId?: string;
  displayName: string;
  userId?: string;
  emoji?: string;
  deviceName: string;
  platform: string;
  discoverable: boolean;
  paired: boolean;
  isSameAccount: boolean;
  transports: Array<'ws' | 'cloud' | 'tab'>;
  rtcConnected: boolean;
  lastSeen: number;
}

export interface PendingIncomingPair {
  id: string;
  peerKey: string;
  fromPeerId: string;
  fromUid?: string;
  fromDeviceName: string;
  fromDisplayName?: string;
  fromPlatform: string;
  code: string;
  transport: 'ws' | 'cloud' | 'tab';
}

export interface TransferRecord {
  id: string;
  filename: string;
  size: number;
  mime: string;
  peerName: string;
  direction: 'send' | 'receive';
  status: 'transferring' | 'completed' | 'failed';
  progress: number;
  channelUsed: string;
  error?: string;
  downloadUrl?: string;
  savedPath?: string;
  timestamp: number;
}

export interface WirelessStatusMessage {
  tone: 'info' | 'success' | 'error';
  text: string;
}

export type WsConnectionStatus = 'connected' | 'connecting' | 'auth_required' | 'disconnected';
export type CloudConnectionStatus = 'connected' | 'connecting' | 'auth_required' | 'unavailable';

const WS_CHUNK_BYTES = 32 * 1024;
const CLOUD_RELAY_CHUNK_BYTES = 96 * 1024;
const CLOUD_RELAY_MAX_BYTES = 2 * 1024 * 1024;
const MAX_P2P_WS_BYTES = 15 * 1024 * 1024;
const PEER_STALE_MS = 75_000;
const TAB_STALE_MS = 12_000;

export function formatWirelessSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function getDefaultDeviceName(): string {
  const saved = userCloudSync.getAppState<{ deviceName?: string }>('wireless_prefs', {}).deviceName;
  if (saved && saved.trim()) return saved.trim().slice(0, 48);
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const os = ua.includes('Mac') ? 'Mac' : ua.includes('Win') ? 'Windows' : ua.includes('Android') ? 'Android' : ua.includes('iPhone') || ua.includes('iPad') ? 'iOS' : ua.includes('Linux') ? 'Linux' : 'Browser';
  return `MashOS-${os}`;
}

function getOrCreateTabPeerId(): string {
  try {
    const existing = sessionStorage.getItem('mashos_wl_tab_peer_id');
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      return existing;
    }
    const rand = typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : Math.random().toString(36).slice(2, 14);
    const created = `wl_${Date.now().toString(36)}_${rand}`;
    sessionStorage.setItem('mashos_wl_tab_peer_id', created);
    return created;
  } catch {
    return `wl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  }
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function getCurrentAccountMeta(): { uid: string | null; displayName: string; userId: string; emoji: string } {
  if (isVmSandboxMode()) {
    return { uid: null, displayName: 'VM Guest', userId: '', emoji: '🖥️' };
  }
  const fbUser = auth?.currentUser;
  const stored: any = typeof window !== 'undefined' ? ((window as any).currentUserAccount || null) : null;

  const displayName = String(
    stored?.fullname ||
    stored?.username ||
    fbUser?.displayName ||
    (fbUser?.email ? fbUser.email.split('@')[0] : '') ||
    'MashOS User'
  ).trim().slice(0, 100) || 'MashOS User';

  const userId = String(stored?.userId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  const emoji = String(stored?.emoji || '🧬').slice(0, 32);
  return {
    uid: fbUser?.uid || null,
    displayName,
    userId,
    emoji
  };
}

class WirelessService {
  private initialized = false;
  public readonly selfPeerId: string = getOrCreateTabPeerId();
  private selfWsPeerId = '';
  private deviceName: string = getDefaultDeviceName();
  private discoverable: boolean = true;

  private wsStatus: WsConnectionStatus = 'auth_required';
  private cloudStatus: CloudConnectionStatus = 'auth_required';

  private wsPeers = new Map<string, {
    peerId: string;
    devicePeerId?: string;
    userId?: string;
    displayName?: string;
    deviceName: string;
    platform: string;
    discoverable: boolean;
    paired: boolean;
    isSameAccount: boolean;
  }>();

  private cloudPeers = new Map<string, {
    peerId: string;
    ownerUid: string;
    userId?: string;
    displayName: string;
    deviceName: string;
    platform: string;
    emoji?: string;
    discoverable: boolean;
    lastSeen: number;
  }>();

  private tabPeers = new Map<string, {
    peerId: string;
    devicePeerId?: string;
    displayName?: string;
    userId?: string;
    deviceName: string;
    platform: string;
    discoverable: boolean;
    lastSeen: number;
  }>();

  private pairedCloudPeers = new Set<string>();
  private pairedTabPeers = new Set<string>();
  private pendingOutgoingCloudPairs = new Map<string, { code: string; targetUid: string; targetName: string }>();
  private pendingOutgoingTabPairs = new Map<string, string>();
  private incomingRequests: PendingIncomingPair[] = [];
  private outgoingCodeInfo: { targetName: string; code: string } | null = null;
  private transfers: TransferRecord[] = [];
  private statusMessage: WirelessStatusMessage | null = null;

  private incomingFileBuffers = new Map<
    string,
    { filename: string; mime: string; size: number; totalChunks: number; received: number; chunks: Uint8Array[]; peerName: string; transport: string }
  >();
  private processedSignalIds = new Set<string>();

  private rtcConnections = new Map<string, { pc: RTCPeerConnection; dc: RTCDataChannel | null; route: 'ws' | 'cloud'; targetUid?: string; targetPeerId: string }>();

  private activeSocket: WebSocket | null = null;
  private reconnectTimer: any = null;
  private cloudHeartbeatTimer: any = null;
  private cloudPeersUnsub: Unsubscribe | null = null;
  private cloudSignalsUnsub: Unsubscribe | null = null;
  private activeCloudUid: string | null = null;

  private bc: BroadcastChannel | null = null;
  private listeners = new Set<() => void>();

  constructor() {
    this.syncPrefsFromCloudCache();
  }

  private syncPrefsFromCloudCache() {
    const prefs = userCloudSync.getAppState<{ deviceName?: string; discoverable?: boolean }>('wireless_prefs', {});
    this.deviceName = prefs.deviceName?.trim() ? prefs.deviceName.trim().slice(0, 48) : getDefaultDeviceName();
    this.discoverable = prefs.discoverable !== false;
  }

  public init() {
    if (this.initialized) return;
    this.initialized = true;
    if (isVmSandboxMode()) {
      this.wsStatus = 'auth_required';
      this.cloudStatus = 'auth_required';
      return;
    }

    this.initBroadcastChannel();

    window.addEventListener('mashos_before_logout', () => {
      this.stopCloudDiscovery();
      this.activeSocket?.close();
      this.activeSocket = null;
      this.deviceName = getDefaultDeviceName();
      this.discoverable = true;
      this.emit();
    });
    window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
      const detail = (ev as CustomEvent).detail;
      if (!detail || detail.appId === 'wireless_prefs') {
        this.syncPrefsFromCloudCache();
        this.sendWsAnnounce();
        this.broadcastTabPresence();
        void this.publishCloudPresence();
        this.emit();
      }
    });
    window.addEventListener('mashos_user_changed', () => {
      this.syncPrefsFromCloudCache();
      this.handleSessionRefresh(true);
    });
    window.addEventListener('mashos_user_unlocked', () => {
      this.syncPrefsFromCloudCache();
      this.handleSessionRefresh(true);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        void this.publishCloudPresence();
        this.broadcastTabPresence();
        this.emit();
      }
    });
    window.addEventListener('beforeunload', () => {
      this.teardownCloudPresenceBeacon();
    });

    setInterval(() => {
      this.pruneAndNotify();
    }, 10_000);

    this.handleSessionRefresh(false);
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  private emit() {
    this.listeners.forEach((fn) => {
      try { fn(); } catch { /* ignore */ }
    });
  }

  public getState() {
    return {
      selfPeerId: this.selfPeerId,
      deviceName: this.deviceName,
      discoverable: this.discoverable,
      wsStatus: this.wsStatus,
      cloudStatus: this.cloudStatus,
      peers: this.getCombinedPeers(),
      incomingRequests: [...this.incomingRequests],
      outgoingCodeInfo: this.outgoingCodeInfo ? { ...this.outgoingCodeInfo } : null,
      transfers: [...this.transfers],
      statusMessage: this.statusMessage ? { ...this.statusMessage } : null,
      isAuthenticated: !!auth?.currentUser
    };
  }

  public clearStatusMessage() {
    this.statusMessage = null;
    this.emit();
  }

  public clearOutgoingCode() {
    this.outgoingCodeInfo = null;
    this.emit();
  }

  public setDeviceName(name: string) {
    const clean = name.trim().slice(0, 48);
    if (!clean) return;
    this.deviceName = clean;
    userCloudSync.setAppState('wireless_prefs', { deviceName: this.deviceName, discoverable: this.discoverable });

    this.sendWsAnnounce();
    this.broadcastTabPresence();
    void this.publishCloudPresence();
    this.statusMessage = { tone: 'success', text: `Device renamed to "${clean}".` };
    this.emit();
  }

  public setDiscoverable(enabled: boolean) {
    this.discoverable = !!enabled;
    userCloudSync.setAppState('wireless_prefs', { deviceName: this.deviceName, discoverable: this.discoverable });

    this.sendWsAnnounce();
    this.broadcastTabPresence();
    void this.publishCloudPresence();
    this.emit();
  }

  public async scanNow() {
    if (isVmSandboxMode()) return;
    this.broadcastTabPresence();
    this.sendWsAnnounce();
    if (auth?.currentUser) {
      if (!this.activeSocket || this.activeSocket.readyState !== WebSocket.OPEN) {
        void this.connectWebSocket();
      }
      if (!this.cloudPeersUnsub || this.activeCloudUid !== auth.currentUser.uid) {
        this.startCloudDiscovery();
      } else {
        await this.publishCloudPresence();
      }
    }
    this.pruneAndNotify();
  }

  private isSessionActiveForCloud(): boolean {
    if (!auth?.currentUser) return false;
    try {
      if (sessionStorage.getItem('mashos_session_unlocked') === 'true') return true;
    } catch { /* ignore */ }
    // Also allow when user explicitly opens Wireless UI while authenticated
    return document.getElementById('wireless-app-root') !== null;
  }

  public ensureActiveFromUI() {
    this.handleSessionRefresh(false);
  }

  private handleSessionRefresh(userChanged: boolean) {
    const user = auth?.currentUser;
    if (!user) {
      this.stopCloudDiscovery();
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      this.activeSocket?.close();
      this.activeSocket = null;
      this.wsPeers.clear();
      this.pairedCloudPeers.clear();
      this.wsStatus = 'auth_required';
      this.cloudStatus = 'auth_required';
      this.emit();
      return;
    }

    if (userChanged && this.activeCloudUid && this.activeCloudUid !== user.uid) {
      this.stopCloudDiscovery();
      this.activeSocket?.close();
      this.activeSocket = null;
      this.pairedCloudPeers.clear();
      this.incomingRequests = [];
      this.outgoingCodeInfo = null;
    }

    if (this.isSessionActiveForCloud()) {
      this.startCloudDiscovery();
      if (!this.activeSocket || this.activeSocket.readyState === WebSocket.CLOSED || this.activeSocket.readyState === WebSocket.CLOSING) {
        void this.connectWebSocket();
      } else {
        this.sendWsAnnounce();
      }
    }
    this.broadcastTabPresence();
    this.emit();
  }

  private initBroadcastChannel() {
    if (isVmSandboxMode() || typeof BroadcastChannel === 'undefined') return;
    this.bc = new BroadcastChannel('mashos_wireless_local_v1');
    this.bc.onmessage = (ev) => {
      const msg = ev.data;
      if (!msg || msg.peerId === this.selfPeerId) return;
      if (msg.targetPeerId && msg.targetPeerId !== this.selfPeerId) return;

      if (msg.type === 'tab_beacon') {
        if (msg.discoverable) {
          this.tabPeers.set(msg.peerId, {
            peerId: msg.peerId,
            devicePeerId: msg.devicePeerId || msg.peerId,
            displayName: msg.displayName,
            userId: msg.userId,
            deviceName: msg.deviceName,
            platform: msg.platform,
            discoverable: true,
            lastSeen: Date.now()
          });
        } else {
          this.tabPeers.delete(msg.peerId);
        }
        this.emit();
      } else if (msg.type === 'pair_request') {
        this.pendingOutgoingTabPairs.set(msg.fromPeerId, msg.code);
        if (!this.incomingRequests.some((r) => r.fromPeerId === msg.fromPeerId && r.transport === 'tab')) {
          this.incomingRequests.push({
            id: `tab_${msg.fromPeerId}_${Date.now()}`,
            peerKey: msg.fromDevicePeerId || msg.fromPeerId,
            fromPeerId: msg.fromPeerId,
            fromDeviceName: msg.fromDeviceName,
            fromDisplayName: msg.fromDisplayName,
            fromPlatform: 'Browser Tab',
            code: msg.code,
            transport: 'tab'
          });
        }
        notifications.add('Wireless Pairing Request', `${msg.fromDeviceName} wants to pair (Code: ${msg.code}).`, 'info', { appId: 'wireless', channel: 'notification' });
        this.emit();
      } else if (msg.type === 'pair_response') {
        const expected = this.pendingOutgoingTabPairs.get(msg.fromPeerId);
        if (msg.accepted && expected === msg.code) {
          this.pairedTabPeers.add(msg.fromPeerId);
          this.outgoingCodeInfo = null;
          this.statusMessage = { tone: 'success', text: `Paired with ${msg.fromDeviceName}.` };
        } else {
          this.outgoingCodeInfo = null;
          this.statusMessage = { tone: 'error', text: `${msg.fromDeviceName} declined pairing.` };
        }
        this.emit();
      } else if (msg.type === 'disconnect_peer') {
        this.pairedTabPeers.delete(msg.fromPeerId);
        this.statusMessage = { tone: 'info', text: `Disconnected from ${msg.fromDeviceName}.` };
        this.emit();
      } else if (msg.type === 'file_meta' || msg.type === 'file_chunk' || msg.type === 'file_abort') {
        if (!this.pairedTabPeers.has(msg.fromPeerId)) return;
        this.handleIncomingTransferPayload(msg, 'Same-Browser Channel');
      }
    };

    this.broadcastTabPresence();
    setInterval(() => this.broadcastTabPresence(), 4000);
  }

  private broadcastTabPresence() {
    if (!this.bc) return;
    const meta = getCurrentAccountMeta();
    this.bc.postMessage({
      type: 'tab_beacon',
      peerId: this.selfPeerId,
      devicePeerId: this.selfPeerId,
      displayName: meta.displayName,
      userId: meta.userId,
      deviceName: `${this.deviceName} (Tab)`,
      platform: 'Browser Tab',
      discoverable: this.discoverable
    });
  }

  private sendWsAnnounce() {
    if (!this.activeSocket || this.activeSocket.readyState !== WebSocket.OPEN) return;
    const meta = getCurrentAccountMeta();
    this.activeSocket.send(JSON.stringify({
      type: 'announce',
      devicePeerId: this.selfPeerId,
      displayName: meta.displayName,
      userId: meta.userId,
      deviceName: this.deviceName,
      platform: 'MashOS Web',
      discoverable: this.discoverable
    }));
  }

  private async connectWebSocket() {
    if (isVmSandboxMode()) {
      this.wsStatus = 'auth_required';
      this.emit();
      return;
    }
    const user = auth?.currentUser;
    if (!user) {
      this.wsStatus = 'auth_required';
      this.emit();
      return;
    }

    if (this.activeSocket && (this.activeSocket.readyState === WebSocket.OPEN || this.activeSocket.readyState === WebSocket.CONNECTING)) {
      return;
    }

    this.wsStatus = 'connecting';
    this.emit();

    try {
      const token = await user.getIdToken();
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws/wireless?token=${encodeURIComponent(token)}`);
      this.activeSocket = ws;

      ws.onopen = () => {
        this.wsStatus = 'connected';
        this.sendWsAnnounce();
        this.emit();
      };

      ws.onmessage = (ev) => {
        let msg: any;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (!msg?.type) return;

        if (msg.type === 'welcome') {
          this.selfWsPeerId = String(msg.peerId || '');
        } else if (msg.type === 'peers_list') {
          this.wsPeers.clear();
          const arr = Array.isArray(msg.peers) ? msg.peers : [];
          arr.forEach((p: any) => {
            this.wsPeers.set(p.peerId, {
              peerId: p.peerId,
              devicePeerId: p.devicePeerId || undefined,
              userId: p.userId || undefined,
              displayName: p.displayName || undefined,
              deviceName: p.deviceName,
              platform: p.platform,
              discoverable: !!p.discoverable,
              paired: !!p.paired,
              isSameAccount: !!p.isSameAccount
            });
          });
          this.emit();
        } else if (msg.type === 'pair_pending') {
          this.outgoingCodeInfo = { targetName: msg.targetDeviceName || 'Peer', code: msg.code };
          this.statusMessage = { tone: 'info', text: `Verification code ${msg.code} sent to ${msg.targetDeviceName}.` };
          this.emit();
        } else if (msg.type === 'pair_request') {
          if (!this.incomingRequests.some((r) => r.fromPeerId === msg.fromPeerId && r.transport === 'ws')) {
            this.incomingRequests.push({
              id: `ws_${msg.fromPeerId}_${Date.now()}`,
              peerKey: msg.fromPeerId,
              fromPeerId: msg.fromPeerId,
              fromDeviceName: msg.fromDeviceName,
              fromDisplayName: msg.fromDisplayName || undefined,
              fromPlatform: msg.fromPlatform || 'MashOS Device',
              code: msg.code,
              transport: 'ws'
            });
          }
          notifications.add('Wireless Pairing Request', `${msg.fromDisplayName || msg.fromDeviceName} wants to pair (Code: ${msg.code}).`, 'info', { appId: 'wireless', channel: 'notification' });
          this.emit();
        } else if (msg.type === 'pair_established') {
          this.outgoingCodeInfo = null;
          this.statusMessage = { tone: 'success', text: `Paired securely with ${msg.deviceName}.` };
          this.getOrCreateRtc(msg.peerId, this.selfWsPeerId < msg.peerId, 'ws');
          this.emit();
        } else if (msg.type === 'pair_rejected') {
          this.outgoingCodeInfo = null;
          this.statusMessage = { tone: 'error', text: `${msg.deviceName} declined the pairing request.` };
          this.emit();
        } else if (msg.type === 'peer_disconnected') {
          const rtc = this.rtcConnections.get(msg.peerId);
          rtc?.pc.close();
          this.rtcConnections.delete(msg.peerId);
          this.statusMessage = { tone: 'info', text: `Disconnected from ${msg.deviceName || 'peer'}.` };
          this.emit();
        } else if (msg.type === 'rtc_signal') {
          void this.handleRtcSignal(msg.fromPeerId, msg.signal, 'ws');
        } else if (msg.type === 'file_meta' || msg.type === 'file_chunk' || msg.type === 'file_abort') {
          this.handleIncomingTransferPayload(msg, 'Authenticated WS Relay');
        } else if (msg.type === 'transfer_error') {
          this.statusMessage = { tone: 'error', text: String(msg.error || 'Transfer rejected by server policy.') };
          this.emit();
        }
      };

      ws.onerror = () => {
        if (this.wsStatus === 'connecting') {
          this.wsStatus = 'disconnected';
          this.emit();
        }
      };

      ws.onclose = () => {
        if (this.activeSocket === ws) {
          this.activeSocket = null;
        }
        this.wsPeers.clear();
        this.wsStatus = auth?.currentUser ? 'disconnected' : 'auth_required';
        this.emit();
        if (auth?.currentUser && this.isSessionActiveForCloud()) {
          if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
          this.reconnectTimer = setTimeout(() => void this.connectWebSocket(), 6000);
        }
      };
    } catch {
      this.wsStatus = 'disconnected';
      this.emit();
    }
  }

  private startCloudDiscovery() {
    const user = auth?.currentUser;
    if (!db || !user) {
      this.cloudStatus = user ? 'unavailable' : 'auth_required';
      return;
    }

    if (this.activeCloudUid === user.uid && this.cloudPeersUnsub && this.cloudSignalsUnsub) {
      void this.publishCloudPresence();
      return;
    }

    this.stopCloudDiscovery();
    this.activeCloudUid = user.uid;
    this.cloudStatus = 'connecting';
    this.emit();

    const fsDb = db;

    // 1. Publish own presence & start 20s heartbeat
    void this.publishCloudPresence();
    this.cloudHeartbeatTimer = setInterval(() => {
      void this.publishCloudPresence();
    }, 20_000);

    // 2. Listen to all discoverable peers in shared Firestore (works across ais-dev, ais-pre, devices, Tauri)
    const peersPath = 'wireless_peers';
    const peersQ = query(
      collection(fsDb, peersPath),
      where('discoverable', '==', true),
      limit(60)
    );

    this.cloudPeersUnsub = onSnapshot(peersQ, (snapshot) => {
      this.cloudStatus = 'connected';
      const now = Date.now();
      this.cloudPeers.clear();
      snapshot.forEach((docSnap) => {
        const d = docSnap.data();
        if (!d || d.peerId === this.selfPeerId) return;
        const lastSeen = Number(d.lastSeen || d.updatedAt || 0);
        if (now - lastSeen > PEER_STALE_MS) return;
        this.cloudPeers.set(String(d.peerId), {
          peerId: String(d.peerId),
          ownerUid: String(d.ownerUid || ''),
          userId: d.userId ? String(d.userId) : undefined,
          displayName: String(d.displayName || 'MashOS User'),
          deviceName: String(d.deviceName || 'MashOS Device'),
          platform: String(d.platform || 'MashOS Web'),
          emoji: d.emoji ? String(d.emoji) : undefined,
          discoverable: d.discoverable !== false,
          lastSeen
        });
      });
      this.emit();
    }, (error) => {
      if (!auth?.currentUser) return;
      this.cloudStatus = 'unavailable';
      this.emit();
      if (String(error?.message || '').toLowerCase().includes('permission')) {
        handleFirestoreError(error, OperationType.LIST, peersPath);
      }
    });

    // 3. Listen to incoming wireless signals addressed to our UID (filtering by toPeerId === selfPeerId)
    const signalsPath = 'wireless_signals';
    const signalsQ = query(
      collection(fsDb, signalsPath),
      where('toUid', '==', user.uid),
      limit(100)
    );

    this.cloudSignalsUnsub = onSnapshot(signalsQ, (snapshot) => {
      snapshot.docChanges().forEach((change) => {
        if (change.type !== 'added') return;
        const sig = change.doc.data();
        if (!sig || !sig.id) return;
        if (sig.toPeerId !== this.selfPeerId) return;
        if (this.processedSignalIds.has(sig.id)) return;
        this.processedSignalIds.add(sig.id);
        if (this.processedSignalIds.size > 500) {
          const oldest = this.processedSignalIds.values().next().value;
          if (oldest) this.processedSignalIds.delete(oldest);
        }

        // Discard stale signals (> 3 minutes old)
        const ageMs = Date.now() - Number(sig.createdAt || 0);
        if (ageMs <= 180_000) {
          this.handleIncomingCloudSignal(sig);
        }

        deleteDoc(doc(fsDb, signalsPath, change.doc.id)).catch(() => {});
      });
    }, (error) => {
      if (!auth?.currentUser) return;
      if (String(error?.message || '').toLowerCase().includes('permission')) {
        handleFirestoreError(error, OperationType.LIST, signalsPath);
      }
    });
  }

  private stopCloudDiscovery() {
    if (this.cloudHeartbeatTimer) {
      clearInterval(this.cloudHeartbeatTimer);
      this.cloudHeartbeatTimer = null;
    }
    this.cloudPeersUnsub?.();
    this.cloudPeersUnsub = null;
    this.cloudSignalsUnsub?.();
    this.cloudSignalsUnsub = null;

    if (db && auth?.currentUser && this.activeCloudUid === auth.currentUser.uid) {
      deleteDoc(doc(db, 'wireless_peers', this.selfPeerId)).catch(() => {});
    }
    this.activeCloudUid = null;
    this.cloudPeers.clear();
  }

  private teardownCloudPresenceBeacon() {
    if (db && auth?.currentUser) {
      deleteDoc(doc(db, 'wireless_peers', this.selfPeerId)).catch(() => {});
    }
  }

  private async publishCloudPresence() {
    const user = auth?.currentUser;
    if (!db || !user || !this.isSessionActiveForCloud()) return;
    const meta = getCurrentAccountMeta();
    const now = Date.now();
    const peerDocPath = `wireless_peers/${this.selfPeerId}`;
    try {
      await setDoc(doc(db, 'wireless_peers', this.selfPeerId), {
        peerId: this.selfPeerId,
        ownerUid: user.uid,
        ...(meta.userId ? { userId: meta.userId } : {}),
        displayName: meta.displayName,
        deviceName: this.deviceName.slice(0, 64),
        platform: (window as any).__TAURI__ ? 'MashOS Desktop' : 'MashOS Web',
        ...(meta.emoji ? { emoji: meta.emoji } : {}),
        discoverable: this.discoverable,
        lastSeen: now,
        updatedAt: now
      });
      this.cloudStatus = 'connected';
    } catch (err: any) {
      if (!auth?.currentUser) return;
      if (String(err?.message || '').toLowerCase().includes('permission')) {
        handleFirestoreError(err, OperationType.WRITE, peerDocPath);
      }
      this.cloudStatus = 'unavailable';
    }
  }

  private async sendCloudSignal(
    toPeerId: string,
    toUid: string,
    type: 'pair_request' | 'pair_response' | 'disconnect_peer' | 'rtc_signal' | 'file_meta' | 'file_chunk' | 'file_abort',
    payload: Record<string, any>
  ) {
    const user = auth?.currentUser;
    if (!db || !user) throw new Error('Cloud session unavailable');
    const meta = getCurrentAccountMeta();
    const sigId = `sig_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
    const sigPath = `wireless_signals/${sigId}`;
    try {
      await setDoc(doc(db, 'wireless_signals', sigId), {
        id: sigId,
        fromPeerId: this.selfPeerId,
        fromUid: user.uid,
        fromDeviceName: this.deviceName.slice(0, 64),
        fromPlatform: (window as any).__TAURI__ ? 'MashOS Desktop' : 'MashOS Web',
        fromDisplayName: meta.displayName,
        toPeerId,
        toUid,
        type,
        payload,
        createdAt: Date.now()
      });
    } catch (err: any) {
      if (String(err?.message || '').toLowerCase().includes('permission')) {
        handleFirestoreError(err, OperationType.CREATE, sigPath);
      }
      throw err;
    }
  }

  private handleIncomingCloudSignal(sig: any) {
    const type = String(sig.type || '');
    const fromPeerId = String(sig.fromPeerId || '');
    const fromUid = String(sig.fromUid || '');
    const fromDeviceName = String(sig.fromDeviceName || 'MashOS Device');
    const fromDisplayName = sig.fromDisplayName ? String(sig.fromDisplayName) : undefined;
    const fromPlatform = String(sig.fromPlatform || 'MashOS Device');
    const payload = (sig.payload && typeof sig.payload === 'object') ? sig.payload : {};

    if (type === 'pair_request') {
      const code = String(payload.code || '');
      if (!code) return;
      if (!this.incomingRequests.some((r) => r.fromPeerId === fromPeerId && r.transport === 'cloud')) {
        this.incomingRequests.push({
          id: `cloud_${fromPeerId}_${Date.now()}`,
          peerKey: fromPeerId,
          fromPeerId,
          fromUid,
          fromDeviceName,
          fromDisplayName,
          fromPlatform,
          code,
          transport: 'cloud'
        });
      }
      notifications.add(
        'Wireless Pairing Request',
        `${fromDisplayName || fromDeviceName} wants to pair (Code: ${code}).`,
        'info',
        { appId: 'wireless', channel: 'notification' }
      );
      this.emit();
    } else if (type === 'pair_response') {
      const pending = this.pendingOutgoingCloudPairs.get(fromPeerId);
      if (!pending) return;
      this.pendingOutgoingCloudPairs.delete(fromPeerId);
      const accepted = !!payload.accepted && String(payload.code || '') === pending.code;
      this.outgoingCodeInfo = null;
      if (accepted) {
        this.pairedCloudPeers.add(fromPeerId);
        this.statusMessage = { tone: 'success', text: `Paired securely with ${fromDisplayName || fromDeviceName}.` };
        this.getOrCreateRtc(fromPeerId, this.selfPeerId < fromPeerId, 'cloud', fromUid);
      } else {
        this.statusMessage = { tone: 'error', text: `${fromDisplayName || fromDeviceName} declined pairing.` };
      }
      this.emit();
    } else if (type === 'disconnect_peer') {
      this.pairedCloudPeers.delete(fromPeerId);
      const rtc = this.rtcConnections.get(fromPeerId);
      rtc?.pc.close();
      this.rtcConnections.delete(fromPeerId);
      this.statusMessage = { tone: 'info', text: `Disconnected from ${fromDisplayName || fromDeviceName}.` };
      this.emit();
    } else if (type === 'rtc_signal') {
      if (!this.pairedCloudPeers.has(fromPeerId)) return;
      void this.handleRtcSignal(fromPeerId, payload.signal, 'cloud', fromUid);
    } else if (type === 'file_meta' || type === 'file_chunk' || type === 'file_abort') {
      if (!this.pairedCloudPeers.has(fromPeerId)) return;
      this.handleIncomingTransferPayload(
        {
          type,
          ...payload,
          fromDeviceName: fromDisplayName ? `${fromDisplayName} (${fromDeviceName})` : fromDeviceName
        },
        'Cloud Encrypted Relay'
      );
    }
  }

  private pruneAndNotify() {
    const now = Date.now();
    let changed = false;
    for (const [k, entry] of this.tabPeers.entries()) {
      if (now - entry.lastSeen > TAB_STALE_MS) {
        this.tabPeers.delete(k);
        changed = true;
      }
    }
    for (const [k, entry] of this.cloudPeers.entries()) {
      if (now - entry.lastSeen > PEER_STALE_MS) {
        this.cloudPeers.delete(k);
        changed = true;
      }
    }
    if (changed) this.emit();
  }

  public getCombinedPeers(): UnifiedPeer[] {
    const now = Date.now();
    const myUid = auth?.currentUser?.uid || '';
    const map = new Map<string, UnifiedPeer>();

    // 1. Add low-latency WebSocket peers
    this.wsPeers.forEach((p) => {
      const key = p.devicePeerId || p.peerId;
      const rtc = this.rtcConnections.get(p.peerId) || (p.devicePeerId ? this.rtcConnections.get(p.devicePeerId) : undefined);
      map.set(key, {
        key,
        devicePeerId: p.devicePeerId,
        wsPeerId: p.peerId,
        displayName: p.displayName || p.deviceName,
        userId: p.userId,
        deviceName: p.deviceName,
        platform: p.platform,
        discoverable: p.discoverable,
        paired: p.paired,
        isSameAccount: p.isSameAccount,
        transports: ['ws'],
        rtcConnected: rtc?.dc?.readyState === 'open',
        lastSeen: now
      });
    });

    // 2. Merge Firestore Cloud peers (works across ais-dev, ais-pre, devices, Tauri)
    this.cloudPeers.forEach((p) => {
      if (now - p.lastSeen > PEER_STALE_MS) return;
      const existing = map.get(p.peerId);
      const rtc = this.rtcConnections.get(p.peerId);
      const isCloudPaired = this.pairedCloudPeers.has(p.peerId);

      if (existing) {
        existing.devicePeerId = p.peerId;
        existing.cloudUid = p.ownerUid;
        existing.displayName = p.displayName || existing.displayName;
        existing.userId = p.userId || existing.userId;
        existing.emoji = p.emoji;
        existing.paired = existing.paired || isCloudPaired;
        existing.rtcConnected = existing.rtcConnected || rtc?.dc?.readyState === 'open';
        if (!existing.transports.includes('cloud')) existing.transports.push('cloud');
      } else {
        map.set(p.peerId, {
          key: p.peerId,
          devicePeerId: p.peerId,
          cloudUid: p.ownerUid,
          displayName: p.displayName,
          userId: p.userId,
          emoji: p.emoji,
          deviceName: p.deviceName,
          platform: p.platform,
          discoverable: p.discoverable,
          paired: isCloudPaired,
          isSameAccount: !!myUid && p.ownerUid === myUid,
          transports: ['cloud'],
          rtcConnected: rtc?.dc?.readyState === 'open',
          lastSeen: p.lastSeen
        });
      }
    });

    // 3. Merge Same-Browser Tab peers
    this.tabPeers.forEach((t) => {
      if (now - t.lastSeen > TAB_STALE_MS) return;
      const key = t.devicePeerId || t.peerId;
      const existing = map.get(key);
      const isTabPaired = this.pairedTabPeers.has(t.peerId);
      if (existing) {
        existing.tabPeerId = t.peerId;
        existing.paired = existing.paired || isTabPaired;
        if (!existing.transports.includes('tab')) existing.transports.push('tab');
      } else {
        map.set(key, {
          key,
          devicePeerId: key,
          tabPeerId: t.peerId,
          displayName: t.displayName || t.deviceName,
          userId: t.userId,
          deviceName: t.deviceName,
          platform: t.platform,
          discoverable: t.discoverable,
          paired: isTabPaired,
          isSameAccount: true,
          transports: ['tab'],
          rtcConnected: false,
          lastSeen: t.lastSeen
        });
      }
    });

    return Array.from(map.values()).sort((a, b) => {
      if (a.paired !== b.paired) return a.paired ? -1 : 1;
      if (a.isSameAccount !== b.isSameAccount) return a.isSameAccount ? 1 : -1; // other nearby people first!
      return a.displayName.localeCompare(b.displayName);
    });
  }

  public async requestPairing(peer: UnifiedPeer) {
    if (peer.wsPeerId && this.activeSocket && this.activeSocket.readyState === WebSocket.OPEN) {
      this.activeSocket.send(JSON.stringify({ type: 'pair_request', targetPeerId: peer.wsPeerId }));
      return;
    }

    if (peer.cloudUid && peer.devicePeerId && auth?.currentUser) {
      const code = String(Math.floor(100000 + Math.random() * 900000));
      this.pendingOutgoingCloudPairs.set(peer.devicePeerId, {
        code,
        targetUid: peer.cloudUid,
        targetName: `${peer.displayName} (${peer.deviceName})`
      });
      this.outgoingCodeInfo = { targetName: `${peer.displayName} (${peer.deviceName})`, code };
      this.statusMessage = { tone: 'info', text: `Verification code ${code} sent to ${peer.displayName}.` };
      this.emit();
      try {
        await this.sendCloudSignal(peer.devicePeerId, peer.cloudUid, 'pair_request', { code });
      } catch (err: any) {
        this.pendingOutgoingCloudPairs.delete(peer.devicePeerId);
        this.outgoingCodeInfo = null;
        this.statusMessage = { tone: 'error', text: err?.message || 'Could not send cloud pairing request.' };
        this.emit();
      }
      return;
    }

    if (peer.tabPeerId && this.bc) {
      const meta = getCurrentAccountMeta();
      const code = String(Math.floor(100000 + Math.random() * 900000));
      this.pendingOutgoingTabPairs.set(peer.tabPeerId, code);
      this.outgoingCodeInfo = { targetName: peer.deviceName, code };
      this.bc.postMessage({
        type: 'pair_request',
        targetPeerId: peer.tabPeerId,
        fromPeerId: this.selfPeerId,
        fromDevicePeerId: this.selfPeerId,
        fromDisplayName: meta.displayName,
        fromDeviceName: `${this.deviceName} (Tab)`,
        code
      });
      this.emit();
      return;
    }

    this.statusMessage = { tone: 'error', text: 'No active signaling transport available for this peer.' };
    this.emit();
  }

  public async respondPairing(reqItem: PendingIncomingPair, accepted: boolean) {
    this.incomingRequests = this.incomingRequests.filter((r) => r.id !== reqItem.id);

    if (reqItem.transport === 'ws') {
      this.activeSocket?.send(JSON.stringify({
        type: 'pair_response',
        targetPeerId: reqItem.fromPeerId,
        accepted,
        code: reqItem.code
      }));
    } else if (reqItem.transport === 'cloud' && reqItem.fromUid) {
      if (accepted) {
        this.pairedCloudPeers.add(reqItem.fromPeerId);
        this.statusMessage = { tone: 'success', text: `Paired securely with ${reqItem.fromDisplayName || reqItem.fromDeviceName}.` };
      }
      try {
        await this.sendCloudSignal(reqItem.fromPeerId, reqItem.fromUid, 'pair_response', {
          accepted,
          code: reqItem.code
        });
        if (accepted) {
          this.getOrCreateRtc(reqItem.fromPeerId, this.selfPeerId < reqItem.fromPeerId, 'cloud', reqItem.fromUid);
        }
      } catch (err: any) {
        this.statusMessage = { tone: 'error', text: err?.message || 'Failed to send pairing response.' };
      }
    } else if (reqItem.transport === 'tab' && this.bc) {
      if (accepted) this.pairedTabPeers.add(reqItem.fromPeerId);
      this.bc.postMessage({
        type: 'pair_response',
        targetPeerId: reqItem.fromPeerId,
        fromPeerId: this.selfPeerId,
        fromDeviceName: `${this.deviceName} (Tab)`,
        accepted,
        code: reqItem.code
      });
    }
    this.emit();
  }

  public async disconnectPeer(peer: UnifiedPeer) {
    if (peer.wsPeerId && this.activeSocket && this.activeSocket.readyState === WebSocket.OPEN) {
      this.activeSocket.send(JSON.stringify({ type: 'disconnect_peer', targetPeerId: peer.wsPeerId }));
      const rtc = this.rtcConnections.get(peer.wsPeerId);
      rtc?.pc.close();
      this.rtcConnections.delete(peer.wsPeerId);
    }

    if (peer.devicePeerId && this.pairedCloudPeers.has(peer.devicePeerId)) {
      this.pairedCloudPeers.delete(peer.devicePeerId);
      const rtc = this.rtcConnections.get(peer.devicePeerId);
      rtc?.pc.close();
      this.rtcConnections.delete(peer.devicePeerId);
      if (peer.cloudUid) {
        this.sendCloudSignal(peer.devicePeerId, peer.cloudUid, 'disconnect_peer', {}).catch(() => {});
      }
    }

    if (peer.tabPeerId && this.pairedTabPeers.has(peer.tabPeerId)) {
      this.pairedTabPeers.delete(peer.tabPeerId);
      this.bc?.postMessage({
        type: 'disconnect_peer',
        targetPeerId: peer.tabPeerId,
        fromPeerId: this.selfPeerId,
        fromDeviceName: `${this.deviceName} (Tab)`
      });
    }

    this.emit();
  }

  private getActiveRtc(peer: UnifiedPeer): { pc: RTCPeerConnection; dc: RTCDataChannel | null } | undefined {
    const candidates = [peer.wsPeerId, peer.devicePeerId, peer.key].filter(Boolean) as string[];
    for (const id of candidates) {
      const entry = this.rtcConnections.get(id);
      if (entry?.dc?.readyState === 'open') return entry;
    }
    return undefined;
  }

  private getOrCreateRtc(targetPeerId: string, isInitiator: boolean, route: 'ws' | 'cloud', targetUid?: string) {
    const existing = this.rtcConnections.get(targetPeerId);
    if (existing && existing.pc.connectionState !== 'closed' && existing.pc.connectionState !== 'failed') {
      return existing;
    }

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });

    const entry: { pc: RTCPeerConnection; dc: RTCDataChannel | null; route: 'ws' | 'cloud'; targetUid?: string; targetPeerId: string } = {
      pc,
      dc: null,
      route,
      targetUid,
      targetPeerId
    };
    this.rtcConnections.set(targetPeerId, entry);

    const dispatchSignal = (signal: unknown) => {
      if (route === 'ws' && this.activeSocket && this.activeSocket.readyState === WebSocket.OPEN) {
        this.activeSocket.send(JSON.stringify({ type: 'rtc_signal', targetPeerId, signal }));
      } else if (route === 'cloud' && targetUid) {
        this.sendCloudSignal(targetPeerId, targetUid, 'rtc_signal', { signal }).catch(() => {});
      }
    };

    const attachDcHandlers = (dc: RTCDataChannel) => {
      entry.dc = dc;
      dc.binaryType = 'arraybuffer';
      dc.onopen = () => this.emit();
      dc.onclose = () => this.emit();
      dc.onmessage = (ev) => {
        if (typeof ev.data === 'string') {
          try {
            const parsed = JSON.parse(ev.data);
            this.handleIncomingTransferPayload(parsed, 'WebRTC P2P');
          } catch { /* ignore */ }
        }
      };
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate) dispatchSignal({ candidate: ev.candidate.toJSON() });
    };

    pc.ondatachannel = (ev) => {
      attachDcHandlers(ev.channel);
    };

    if (isInitiator) {
      const dc = pc.createDataChannel('mashos-file-share', { ordered: true });
      attachDcHandlers(dc);
      void pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .then(() => {
          if (pc.localDescription) dispatchSignal({ sdp: pc.localDescription.toJSON() });
        })
        .catch(() => {});
    }

    return entry;
  }

  private async handleRtcSignal(fromPeerId: string, signal: any, route: 'ws' | 'cloud', fromUid?: string) {
    if (!signal) return;
    try {
      const entry = this.getOrCreateRtc(fromPeerId, false, route, fromUid);
      const pc = entry.pc;
      if (signal.sdp) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal.sdp));
        if (signal.sdp.type === 'offer') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          if (pc.localDescription) {
            const sdpPayload = pc.localDescription.toJSON();
            if (route === 'ws' && this.activeSocket && this.activeSocket.readyState === WebSocket.OPEN) {
              this.activeSocket.send(JSON.stringify({ type: 'rtc_signal', targetPeerId: fromPeerId, signal: { sdp: sdpPayload } }));
            } else if (route === 'cloud' && fromUid) {
              this.sendCloudSignal(fromPeerId, fromUid, 'rtc_signal', { signal: { sdp: sdpPayload } }).catch(() => {});
            }
          }
        }
      } else if (signal.candidate) {
        await pc.addIceCandidate(new RTCIceCandidate(signal.candidate));
      }
    } catch {
      // Relay transport remains active if NAT blocks WebRTC ICE
    }
  }

  private upsertTransfer(rec: TransferRecord) {
    const idx = this.transfers.findIndex((t) => t.id === rec.id);
    if (idx >= 0) this.transfers[idx] = rec;
    else this.transfers.unshift(rec);
    if (this.transfers.length > 40) this.transfers.pop();
    this.emit();
  }

  private finalizeReceivedFile(transferId: string) {
    const buf = this.incomingFileBuffers.get(transferId);
    if (!buf) return;
    this.incomingFileBuffers.delete(transferId);

    const blob = new Blob(buf.chunks as BlobPart[], { type: buf.mime || 'application/octet-stream' });
    const downloadUrl = URL.createObjectURL(blob);

    if (blob.size <= 512 * 1024) {
      const reader = new FileReader();
      reader.onload = () => {
        const content = typeof reader.result === 'string' ? reader.result : '';
        const savedName = filesystem.saveFile('Home/Downloads', buf.filename, content, buf.mime || 'application/octet-stream');
        const savedPath = `Home/Downloads/${savedName}`;
        this.upsertTransfer({
          id: transferId,
          filename: buf.filename,
          size: buf.size,
          mime: buf.mime,
          peerName: buf.peerName,
          direction: 'receive',
          status: 'completed',
          progress: 100,
          channelUsed: buf.transport,
          downloadUrl,
          savedPath,
          timestamp: Date.now()
        });
      };
      if (buf.mime.startsWith('text/') || buf.mime.includes('json') || buf.mime.includes('xml')) {
        reader.readAsText(blob);
      } else {
        reader.readAsDataURL(blob);
      }
    } else {
      this.upsertTransfer({
        id: transferId,
        filename: buf.filename,
        size: buf.size,
        mime: buf.mime,
        peerName: buf.peerName,
        direction: 'receive',
        status: 'completed',
        progress: 100,
        channelUsed: buf.transport,
        downloadUrl,
        savedPath: 'Ready for direct browser download',
        timestamp: Date.now()
      });
    }

    notifications.add(
      'Wireless File Received',
      `Received "${buf.filename}" (${formatWirelessSize(buf.size)}) from ${buf.peerName}.`,
      'success',
      { appId: 'wireless', tag: `wl_rx_${transferId}`, channel: 'notification' }
    );
  }

  private handleIncomingTransferPayload(msg: any, transportLabel: string) {
    if (msg.type === 'file_meta') {
      const chunks = new Array<Uint8Array>(Math.max(1, Number(msg.totalChunks || 1)));
      this.incomingFileBuffers.set(msg.transferId, {
        filename: String(msg.filename || 'shared_file'),
        mime: String(msg.mime || 'application/octet-stream'),
        size: Number(msg.size || 0),
        totalChunks: Math.max(1, Number(msg.totalChunks || 1)),
        received: 0,
        chunks,
        peerName: String(msg.fromDeviceName || 'Paired Peer'),
        transport: transportLabel
      });
      this.upsertTransfer({
        id: msg.transferId,
        filename: String(msg.filename || 'shared_file'),
        size: Number(msg.size || 0),
        mime: String(msg.mime || 'application/octet-stream'),
        peerName: String(msg.fromDeviceName || 'Paired Peer'),
        direction: 'receive',
        status: 'transferring',
        progress: 0,
        channelUsed: transportLabel,
        timestamp: Date.now()
      });
    } else if (msg.type === 'file_chunk') {
      const state = this.incomingFileBuffers.get(msg.transferId);
      if (!state) return;
      const idx = Number(msg.index);
      if (idx < 0 || idx >= state.totalChunks) return;
      state.chunks[idx] = base64ToUint8Array(String(msg.data || ''));
      state.received += 1;
      const pct = Math.min(100, Math.round((state.received / state.totalChunks) * 100));
      this.upsertTransfer({
        id: msg.transferId,
        filename: state.filename,
        size: state.size,
        mime: state.mime,
        peerName: state.peerName,
        direction: 'receive',
        status: 'transferring',
        progress: pct,
        channelUsed: state.transport,
        timestamp: Date.now()
      });
      if (state.received >= state.totalChunks) {
        this.finalizeReceivedFile(msg.transferId);
      }
    } else if (msg.type === 'file_abort') {
      const state = this.incomingFileBuffers.get(msg.transferId);
      this.incomingFileBuffers.delete(msg.transferId);
      if (state) {
        this.upsertTransfer({
          id: msg.transferId,
          filename: state.filename,
          size: state.size,
          mime: state.mime,
          peerName: state.peerName,
          direction: 'receive',
          status: 'failed',
          progress: 0,
          channelUsed: state.transport,
          error: String(msg.reason || 'Transfer cancelled by sender'),
          timestamp: Date.now()
        });
      }
    }
  }

  public async sendFileToPeer(peer: UnifiedPeer, file: { name: string; mime: string; buffer: ArrayBuffer }): Promise<boolean> {
    if (!peer.paired) {
      this.statusMessage = { tone: 'error', text: 'Pair and verify consent with the device before sending files.' };
      this.emit();
      return false;
    }

    const activeRtc = this.getActiveRtc(peer);
    const hasWs = !!(peer.wsPeerId && this.activeSocket && this.activeSocket.readyState === WebSocket.OPEN);
    const hasTab = !!(peer.tabPeerId && this.pairedTabPeers.has(peer.tabPeerId) && this.bc);
    const hasCloud = !!(peer.devicePeerId && peer.cloudUid && this.pairedCloudPeers.has(peer.devicePeerId));

    const useRtc = !!activeRtc;
    const channelLabel = useRtc
      ? 'WebRTC P2P'
      : hasWs
        ? 'Authenticated WS Relay'
        : hasTab
          ? 'Same-Browser Channel'
          : 'Cloud Encrypted Relay';

    const maxBytes = (useRtc || hasWs || hasTab) ? MAX_P2P_WS_BYTES : CLOUD_RELAY_MAX_BYTES;
    if (file.buffer.byteLength > maxBytes) {
      const limitLabel = (useRtc || hasWs || hasTab) ? '15 MB' : '2 MB (Cloud Relay)';
      this.statusMessage = { tone: 'error', text: `File "${file.name}" exceeds the ${limitLabel} wireless transfer limit.` };
      this.emit();
      return false;
    }

    const chunkSize = (useRtc || hasWs || hasTab) ? WS_CHUNK_BYTES : CLOUD_RELAY_CHUNK_BYTES;
    const transferId = `tx_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const totalChunks = Math.max(1, Math.ceil(file.buffer.byteLength / chunkSize));

    this.upsertTransfer({
      id: transferId,
      filename: file.name,
      size: file.buffer.byteLength,
      mime: file.mime,
      peerName: `${peer.displayName} (${peer.deviceName})`,
      direction: 'send',
      status: 'transferring',
      progress: 0,
      channelUsed: channelLabel,
      timestamp: Date.now()
    });

    const dispatchPacket = async (type: 'file_meta' | 'file_chunk' | 'file_abort', payload: Record<string, any>) => {
      if (useRtc && activeRtc?.dc?.readyState === 'open') {
        activeRtc.dc.send(JSON.stringify({ type, ...payload, fromDeviceName: this.deviceName }));
        return;
      }
      if (hasWs && peer.wsPeerId && this.activeSocket?.readyState === WebSocket.OPEN) {
        this.activeSocket.send(JSON.stringify({ type, ...payload, targetPeerId: peer.wsPeerId }));
        return;
      }
      if (hasTab && peer.tabPeerId && this.bc) {
        this.bc.postMessage({
          type,
          ...payload,
          targetPeerId: peer.tabPeerId,
          fromPeerId: this.selfPeerId,
          fromDeviceName: `${this.deviceName} (Tab)`
        });
        return;
      }
      if (hasCloud && peer.devicePeerId && peer.cloudUid) {
        await this.sendCloudSignal(peer.devicePeerId, peer.cloudUid, type, payload);
        return;
      }
      throw new Error('Peer connection unavailable during transfer');
    };

    try {
      await dispatchPacket('file_meta', {
        transferId,
        filename: file.name,
        mime: file.mime,
        size: file.buffer.byteLength,
        totalChunks
      });

      for (let i = 0; i < totalChunks; i++) {
        const start = i * chunkSize;
        const slice = file.buffer.slice(start, Math.min(file.buffer.byteLength, start + chunkSize));
        await dispatchPacket('file_chunk', {
          transferId,
          index: i,
          data: arrayBufferToBase64(slice)
        });

        const pct = Math.round(((i + 1) / totalChunks) * 100);
        this.upsertTransfer({
          id: transferId,
          filename: file.name,
          size: file.buffer.byteLength,
          mime: file.mime,
          peerName: `${peer.displayName} (${peer.deviceName})`,
          direction: 'send',
          status: i + 1 === totalChunks ? 'completed' : 'transferring',
          progress: pct,
          channelUsed: channelLabel,
          timestamp: Date.now()
        });

        if (i % 4 === 3) {
          await new Promise((r) => setTimeout(r, hasCloud && !useRtc && !hasWs ? 60 : 12));
        }
      }

      this.statusMessage = { tone: 'success', text: `Sent "${file.name}" to ${peer.displayName}.` };
      this.emit();
      return true;
    } catch (err: any) {
      try {
        await dispatchPacket('file_abort', { transferId, reason: err?.message || 'Send failed' });
      } catch { /* ignore */ }
      this.upsertTransfer({
        id: transferId,
        filename: file.name,
        size: file.buffer.byteLength,
        mime: file.mime,
        peerName: `${peer.displayName} (${peer.deviceName})`,
        direction: 'send',
        status: 'failed',
        progress: 0,
        channelUsed: channelLabel,
        error: err?.message || 'Transfer interrupted',
        timestamp: Date.now()
      });
      return false;
    }
  }
}

export const wirelessService = new WirelessService();
