// MashOS ATLAS AI — Real-Time Gemini Voice Mode
// Integrates with Gemini Live API via /ws/atlas-live WebSocket bridge.
// Provides live bidirectional 16kHz PCM input / 24kHz PCM output,
// animated voice waveform canvas, persistent memory, and native MashOS desktop control tools.

import { notifications } from './notifications.ts';
import { settings } from './settings.ts';
import { filesystem } from './filesystem.ts';
import { processManager } from './processManager.ts';
import { shellEngine } from './shellEngine.ts';
import { getFirebaseIdToken, establishServerProxySession } from './firebase.ts';
import { openFileInApp } from './fileAssociations.ts';
import { chatEngine } from './chatEngine.ts';
import { automateEngine } from './automateEngine.ts';
import { soundSystem } from './soundSystem.ts';
import { lockScreenManager } from './lockScreen.ts';
import { desktopManager } from './desktopManager.ts';
import { refreshIcons, safeGetItem, safeSetItem } from './utils.ts';
import { atlasPointer } from './atlasPointer.ts';
import { isScreenLockedOrLogin } from './auth.ts';
import { isInternalViewerApp } from './hiddenApps.ts';
import { authManager } from './auth.ts';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase.ts';
import { isVmSandboxMode } from './vmSandbox.ts';
import { userCloudSync } from './userCloudSync.ts';
import { addSyncedStickyNote } from '../apps/stickyNotesApp.ts';
import { addSyncedContact, deleteSyncedContactByName, getSyncedContactsList, syncContactsFromCloudNow } from '../apps/contactsApp.ts';
import { addSyncedCalendarEvent, getSyncedCalendarEvents, removeSyncedCalendarEventsByTitle, syncCalendarCloudNow } from '../apps/calendarApp.ts';
import { appChangeTracker } from './appChangeTracker.ts';

export class AtlasMemoryEngine {
  private memoriesByUid = new Map<string, Record<string, { value: string; timestamp: number }>>();

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('mashos_before_logout', () => {
        this.memoriesByUid.clear();
      });
      window.addEventListener('mashos_user_unlocked', () => {
        void this.syncFromCloud();
      });
      window.addEventListener('mashos_user_changed', () => {
        void this.syncFromCloud();
      });
    }
  }

  private getUid(): string {
    return auth?.currentUser?.uid || (window as any).currentUserAccount?.uid || 'guest';
  }

  public save(key: string, value: string) {
    const uid = this.getUid();
    const mem = { ...this.getAll() };
    mem[key] = { value, timestamp: Date.now() };
    this.memoriesByUid.set(uid, mem);
    void this.syncToCloud();
  }

  public recall(query: string): Record<string, string> {
    const mem = this.getAll();
    const q = (query || '').toLowerCase();
    const out: Record<string, string> = {};
    for (const [k, obj] of Object.entries(mem)) {
      if (!q || k.toLowerCase().includes(q) || (obj as any).value.toLowerCase().includes(q)) {
        out[k] = (obj as any).value;
      }
    }
    return out;
  }

  public getAll(): Record<string, any> {
    const uid = this.getUid();
    return { ...(this.memoriesByUid.get(uid) || {}) };
  }

  public clearAll() {
    const uid = this.getUid();
    this.memoriesByUid.delete(uid);
    void this.syncToCloud();
  }

  public async syncFromCloud(): Promise<void> {
    if (isVmSandboxMode()) return;
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    try {
      const snap = await getDoc(doc(db, 'users', uid, 'app_atlas', 'memories'));
      if (!snap.exists()) return;
      const data = snap.data();
      const map: Record<string, { value: string; timestamp: number }> = { ...this.getAll() };
      if (Array.isArray(data?.memories)) {
        for (const item of data.memories) {
          if (item && typeof item.key === 'string' && typeof item.value === 'string') {
            const cur = map[item.key];
            const ts = Number(item.timestamp || 0);
            if (!cur || ts >= cur.timestamp) {
              map[item.key] = { value: item.value, timestamp: ts };
            }
          }
        }
      }
      this.memoriesByUid.set(uid, map);
    } catch { /* ignore */ }
  }

  public async syncToCloud(): Promise<void> {
    if (isVmSandboxMode()) return;
    const uid = auth?.currentUser?.uid;
    if (!db || !uid) return;
    try {
      const mem = this.getAll();
      const list = Object.entries(mem)
        .slice(0, 300)
        .map(([key, obj]: [string, any]) => ({
          key,
          value: String(obj?.value || ''),
          timestamp: Number(obj?.timestamp || Date.now())
        }));
      await setDoc(doc(db, 'users', uid, 'app_atlas', 'memories'), {
        ownerUid: uid,
        memories: list,
        updatedAt: Date.now()
      }, { merge: true });
    } catch { /* ignore */ }
  }
}
export const atlasMemory = new AtlasMemoryEngine();

export type VoiceState = 'idle' | 'connecting' | 'connected' | 'speaking' | 'listening' | 'error';

export class AtlasVoiceController {
  private ws: WebSocket | null = null;
  private inputAudioCtx: AudioContext | null = null;
  private outputAudioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micProcessor: ScriptProcessorNode | null = null;
  private micAnalyser: AnalyserNode | null = null;
  private outputAnalyser: AnalyserNode | null = null;
  private outputGain: GainNode | null = null;

  private state: VoiceState = 'idle';
  private isMuted: boolean = false;
  private nextScheduledTime: number = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private animFrameId: number | null = null;
  private pendingGoodbyeEnd: boolean = false;
  private goodbyeCheckTimer: ReturnType<typeof setTimeout> | null = null;
  private goodbyeFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  private userTranscriptBuffer: string = '';
  private modelTranscriptBuffer: string = '';
  private screenStreamTimer: ReturnType<typeof setInterval> | null = null;
  private lastScreenFrameAt: number = 0;
  private launcherWaveFrameId: number | null = null;
  private launcherWaveListenersBound = false;
  private systemEnabled: boolean = true;
  private connectTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private errorNotifiedForSession: boolean = false;

  // DOM Elements
  private dockSlotEl: HTMLElement | null = null;

  public init() {
    this.loadSystemEnabledState();
    this.syncInstalledState();
    this.refreshLauncherWaves();
  }

  public async syncFromCloud(): Promise<void> {
    await atlasMemory.syncFromCloud();
    this.loadSystemEnabledState();
    this.syncSystemToggleUI();
    this.applyLauncherThemeColors();
    this.refreshLauncherWaves();
  }

  public isAtlasInstalled(): boolean {
    return true;
  }

  public syncInstalledState() {
    this.ensureDockVoiceButton();
    this.updateStatusDot();
    this.syncSystemToggleUI();
    this.applyLauncherThemeColors();
    this.ensureLauncherWaveLoop();
  }

  private loadSystemEnabledState() {
    if (isVmSandboxMode()) {
      this.systemEnabled = true;
      return;
    }
    const cloudPref = userCloudSync.getPreferences().atlasVoiceEnabled;
    if (typeof cloudPref === 'boolean') {
      this.systemEnabled = cloudPref;
      safeSetItem('mashos_atlas_voice_enabled', cloudPref ? 'true' : 'false');
      return;
    }
    const localSaved = safeGetItem('mashos_atlas_voice_enabled');
    this.systemEnabled = localSaved === null ? true : localSaved !== 'false';
  }

  public isSystemEnabled(): boolean {
    return this.systemEnabled;
  }

  public setSystemEnabled(enabled: boolean, options?: { notify?: boolean; syncCloud?: boolean }) {
    const next = !!enabled;
    this.systemEnabled = next;
    if (!isVmSandboxMode()) {
      safeSetItem('mashos_atlas_voice_enabled', next ? 'true' : 'false');
      if (options?.syncCloud !== false) {
        userCloudSync.updatePreferences({ atlasVoiceEnabled: next }, true);
      }
    }

    if (!next && this.isVoiceActive()) {
      this.endSession();
    } else {
      this.renderDockUI();
      this.updateStatusDot();
      this.refreshLauncherWaves();
    }

    this.syncSystemToggleUI();

    if (options?.notify) {
      notifications.add(
        'Atlas AI Voice',
        next ? 'Atlas AI Voice is now turned ON.' : 'Atlas AI Voice has been turned OFF.',
        next ? 'success' : 'info',
        { appId: 'atlas', channel: 'toast' }
      );
    }
  }

  public toggleSystemEnabled(): boolean {
    const next = !this.systemEnabled;
    this.setSystemEnabled(next, { notify: true, syncCloud: true });
    return next;
  }

  public handleLauncherVoiceButtonClick() {
    if (!this.systemEnabled) {
      this.setSystemEnabled(true, { notify: true, syncCloud: true });
      return;
    }
    if (this.isVoiceActive()) {
      this.endSession();
    } else {
      void this.startSession();
    }
  }

  public handleLauncherVoiceContextMenu(ev: Event) {
    try {
      ev.preventDefault();
      ev.stopPropagation();
    } catch { /* ignore */ }
    this.toggleSystemEnabled();
  }

  public getState(): VoiceState {
    return this.state;
  }

  public isVoiceActive(): boolean {
    return this.state !== 'idle' && this.state !== 'error';
  }

  private isDefaultLauncherMode(): boolean {
    if (typeof document === 'undefined') return true;
    const b = document.body;
    if (!b) return true;
    if (b.classList.contains('launcher-macos') || b.classList.contains('launcher-win11')) {
      return false;
    }
    if (document.getElementById('macos-dock') || document.getElementById('win11-taskbar-center')) {
      return false;
    }
    return true;
  }

  // --------------------------------------------------------------------------
  // Dock Voice Button & Oval Morphing UI (MashOS Default Launcher Only)
  // --------------------------------------------------------------------------

  public ensureDockVoiceButton() {
    if (!this.isAtlasInstalled() || !this.isDefaultLauncherMode()) {
      document.getElementById('atlas-dock-voice-slot')?.remove();
      this.dockSlotEl = null;
      this.stopWaveAnimation();
      return;
    }

    const aside = document.querySelector('aside');
    if (!aside) return;

    const bottomSection = aside.querySelector(':scope > div:last-child');
    if (!bottomSection) return;

    let slot = document.getElementById('atlas-dock-voice-slot');
    if (!slot) {
      slot = document.createElement('div');
      slot.id = 'atlas-dock-voice-slot';
      slot.className = 'w-full flex items-center justify-center relative transition-all duration-300';
      const settingsBtn = bottomSection.querySelector('button[title="Settings"]') || bottomSection.firstElementChild;
      if (settingsBtn) {
        bottomSection.insertBefore(slot, settingsBtn);
      } else {
        bottomSection.appendChild(slot);
      }
    }
    this.dockSlotEl = slot;
    this.renderDockUI();
  }

  public renderDockUI() {
    if (!this.isAtlasInstalled() || !this.isDefaultLauncherMode()) {
      document.getElementById('atlas-dock-voice-slot')?.remove();
      this.dockSlotEl = null;
      this.stopWaveAnimation();
      this.updateStatusDot();
      this.refreshLauncherWaves();
      return;
    }

    if (!this.dockSlotEl) return;

    if (this.state === 'idle' || this.state === 'error') {
      this.dockSlotEl.className = 'w-full flex items-center justify-center relative transition-all duration-300';
      const enabled = this.systemEnabled;
      this.dockSlotEl.innerHTML = `
        <button id="atlas-voice-dock-btn"
          onclick="window.AtlasVoice?.handleLauncherVoiceButtonClick?.()"
          oncontextmenu="window.AtlasVoice?.handleLauncherVoiceContextMenu?.(event)"
          class="w-11 h-11 rounded-2xl ${enabled
            ? 'bg-gradient-to-tr from-cyan-500 via-indigo-600 to-violet-600 hover:from-cyan-400 hover:to-violet-500 shadow-lg shadow-indigo-500/25'
            : 'bg-slate-800/80 border border-white/15 opacity-60 hover:opacity-90'} active:scale-95 text-white flex items-center justify-center transition-all duration-300 group relative cursor-pointer"
          title="${enabled ? 'Atlas Live Voice Mode (Right-click to Turn Off)' : 'Atlas AI Voice is Off (Click to Turn On)'}">
          <i data-lucide="${enabled ? 'audio-lines' : 'mic-off'}" class="w-5 h-5 transition-transform group-hover:scale-110"></i>
          <span class="absolute inset-0 rounded-2xl border border-cyan-400/40 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none"></span>
          <span class="absolute left-16 bg-gray-900/95 backdrop-blur-md text-white text-xs px-2.5 py-1 rounded-lg shadow-xl border border-white/10 opacity-0 group-hover:opacity-100 transition pointer-events-none whitespace-nowrap z-50">
            ${enabled ? 'Atlas Live Voice' : 'Atlas Voice (Off)'}
          </span>
        </button>
      `;
      refreshIcons(this.dockSlotEl);
      this.stopWaveAnimation();
      this.updateStatusDot();
    } else {
      this.dockSlotEl.className = 'w-full flex flex-col items-center justify-center relative transition-all duration-300 py-1';
      const isConnecting = this.state === 'connecting';
      const isAtlasSpeaking = this.state === 'speaking';
      const isUserSpeaking = this.state === 'listening';

      this.dockSlotEl.innerHTML = `
        <div id="atlas-voice-oval"
          class="w-12 py-3 rounded-full bg-slate-900/95 border border-cyan-500/40 shadow-2xl shadow-cyan-500/20 backdrop-blur-2xl flex flex-col items-center space-y-2.5 transition-all duration-300 animate-pop z-50 pointer-events-auto"
          style="min-height: 140px;">
          <div class="relative flex items-center justify-center shrink-0 pt-1" title="Status: ${this.state}">
            <span class="w-2.5 h-2.5 rounded-full ${
              isConnecting
                ? 'bg-amber-400 animate-ping'
                : isAtlasSpeaking
                ? 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]'
                : isUserSpeaking
                ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]'
                : 'bg-emerald-400'
            }"></span>
          </div>

          <div class="w-7 h-14 relative flex items-center justify-center overflow-hidden bg-black/40 rounded-xl border border-white/10">
            <canvas id="atlas-voice-canvas" width="28" height="56" class="w-full h-full block"></canvas>
            ${isConnecting ? `
              <span class="absolute text-[8px] font-mono text-cyan-300 uppercase animate-pulse">...</span>
            ` : ''}
          </div>

          <button id="atlas-voice-mute-btn" onclick="window.AtlasVoice?.toggleMute()"
            class="p-1.5 rounded-xl ${this.isMuted ? 'bg-red-500/20 text-red-400 border border-red-500/40' : 'bg-white/10 hover:bg-white/20 text-slate-200'} transition cursor-pointer"
            title="${this.isMuted ? 'Unmute' : 'Mute'}">
            <i data-lucide="${this.isMuted ? 'mic-off' : 'mic'}" class="w-3.5 h-3.5"></i>
          </button>

          <button id="atlas-voice-end-btn" onclick="window.AtlasVoice?.endSession()"
            class="p-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white transition shadow-sm cursor-pointer active:scale-95"
            title="End Session">
            <i data-lucide="phone-off" class="w-3.5 h-3.5"></i>
          </button>
        </div>
      `;
      refreshIcons(this.dockSlotEl);
      this.startWaveAnimation();
    }
  }

  private micZeroGain: GainNode | null = null;
  private lastErrorMsg: string = '';

  private notifyVoiceError(message: string) {
    if (this.errorNotifiedForSession) return;
    this.errorNotifiedForSession = true;
    notifications.add('Atlas Voice', message, 'error', { appId: 'atlas', channel: 'toast' });
  }

  public async startSession() {
    if (!this.systemEnabled) {
      notifications.add('Atlas Voice', 'Atlas AI Voice is currently turned OFF. Turn it ON from Control Center, Quick Settings, or Settings.', 'info', { appId: 'atlas', channel: 'toast' });
      this.state = 'idle';
      this.renderDockUI();
      this.updateStatusDot();
      return;
    }

    if (this.state !== 'idle' && this.state !== 'error') return;

    if (isScreenLockedOrLogin() || !authManager.getCurrentUser() || sessionStorage.getItem('mashos_session_unlocked') !== 'true') {
      notifications.add('Atlas Voice', 'Atlas Voice is disabled while signed out or on the lock screen.', 'warning', { channel: 'toast' });
      this.state = 'idle';
      this.renderDockUI();
      return;
    }

    this.pendingGoodbyeEnd = false;
    this.userTranscriptBuffer = '';
    this.modelTranscriptBuffer = '';
    this.lastErrorMsg = '';
    this.errorNotifiedForSession = false;
    this.clearGoodbyeTimers();
    this.isMuted = false;
    this.state = 'connecting';
    this.renderDockUI();

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is not supported in this browser.');
      }

      const AudioCtxClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtxClass) {
        throw new Error('Web Audio API is not supported in this browser.');
      }

      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      const primaryMicTrack = this.micStream.getAudioTracks()[0];
      if (primaryMicTrack) {
        primaryMicTrack.onended = () => {
          if (this.isVoiceActive()) {
            this.notifyVoiceError('Microphone disconnected. Voice session ended.');
            this.endSession();
          }
        };
      }

      const createAudioContext = (sampleRate: number): AudioContext => {
        try {
          return new AudioCtxClass({ sampleRate });
        } catch {
          return new AudioCtxClass();
        }
      };
      this.inputAudioCtx = createAudioContext(16000);
      this.outputAudioCtx = createAudioContext(24000);

      if (this.inputAudioCtx.state === 'suspended') {
        await this.inputAudioCtx.resume().catch(() => {});
      }
      if (this.outputAudioCtx.state === 'suspended') {
        await this.outputAudioCtx.resume().catch(() => {});
      }

      this.outputGain = this.outputAudioCtx.createGain();
      this.outputGain.gain.value = 1.0;
      this.outputAnalyser = this.outputAudioCtx.createAnalyser();
      this.outputAnalyser.fftSize = 64;
      this.outputGain.connect(this.outputAnalyser);
      this.outputAnalyser.connect(this.outputAudioCtx.destination);

      this.micSource = this.inputAudioCtx.createMediaStreamSource(this.micStream);
      this.micAnalyser = this.inputAudioCtx.createAnalyser();
      this.micAnalyser.fftSize = 64;
      this.micSource.connect(this.micAnalyser);

      // Route ScriptProcessor through a muted GainNode(0) so onaudioprocess runs without mic echo
      this.micZeroGain = this.inputAudioCtx.createGain();
      this.micZeroGain.gain.value = 0;

      // 4096-sample frames (~256ms at 16kHz / ~85ms at 48kHz) prevent WebSocket flooding and rate limits
      this.micProcessor = this.inputAudioCtx.createScriptProcessor(4096, 1, 1);
      this.micSource.connect(this.micProcessor);
      this.micProcessor.connect(this.micZeroGain);
      this.micZeroGain.connect(this.inputAudioCtx.destination);

      const inputSampleRate = this.inputAudioCtx.sampleRate || 16000;

      this.micProcessor.onaudioprocess = (e) => {
        if (this.isMuted || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
        if (this.state === 'connecting' || this.state === 'idle' || this.state === 'error') return;

        const rawInput = e.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < rawInput.length; i++) {
          sum += rawInput[i] * rawInput[i];
        }
        const rms = Math.sqrt(sum / rawInput.length);
        if (rms > 0.03 && this.state !== 'speaking') {
          if (this.state !== 'listening') {
            this.state = 'listening';
            this.updateStatusDot();
          }
        } else if (rms <= 0.015 && this.state === 'listening') {
          this.state = 'connected';
          this.updateStatusDot();
        }

        const pcmInput = inputSampleRate === 16000
          ? rawInput
          : this.resampleTo16kHz(rawInput, inputSampleRate);
        const pcm16Base64 = this.floatToPcm16Base64(pcmInput);
        if (pcm16Base64) {
          try {
            this.ws.send(JSON.stringify({ type: 'audio', audio: pcm16Base64 }));
          } catch {}
        }
      };

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      let token = await getFirebaseIdToken(false);
      if (!token) {
        token = await getFirebaseIdToken(true);
      }
      await establishServerProxySession().catch(() => false);
      if (!token) {
        throw new Error('Authentication required for Atlas Voice. Please sign in again.');
      }
      const wsUrl = `${proto}//${window.location.host}/ws/atlas-live?token=${encodeURIComponent(token)}`;

      this.ws = new WebSocket(wsUrl);

      if (this.connectTimeoutTimer) clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = setTimeout(() => {
        if (this.state === 'connecting') {
          this.notifyVoiceError('Timed out connecting to Atlas Live Voice service.');
          this.endSession();
        }
      }, 15000);

      this.ws.onopen = () => {
        // Send initial context right away (queued server-side until Gemini Live session connects)
        this.sendDesktopContext();
      };

      this.ws.onmessage = (event) => {
        this.handleServerMessage(event.data);
      };

      this.ws.onerror = () => {
        console.warn('[ATLAS VOICE] WebSocket connection error');
        if (!this.lastErrorMsg) {
          this.lastErrorMsg = 'Could not connect to Atlas Live Voice service.';
        }
      };

      this.ws.onclose = (ev) => {
        if (this.state !== 'idle' && this.state !== 'error') {
          if (ev.code && ev.code !== 1000) {
            const msg = this.lastErrorMsg || ev.reason || `Voice connection closed unexpectedly (code ${ev.code}).`;
            this.notifyVoiceError(msg);
          }
          this.endSession();
        }
      };
    } catch (e: any) {
      const errMsg = e?.message || 'Could not start Atlas Voice Mode.';
      console.warn('[ATLAS VOICE] Start session error:', e);
      this.cleanupAudioAndSocket();
      this.state = 'error';
      this.renderDockUI();
      this.notifyVoiceError(errMsg);
      setTimeout(() => {
        if (this.state === 'error') {
          this.state = 'idle';
          this.renderDockUI();
        }
      }, 2500);
    }
  }

  private pushScreenFrame(force = false) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (this.state === 'idle' || this.state === 'connecting' || this.state === 'error') return;
    const now = Date.now();
    if (now - this.lastScreenFrameAt < 1050) return; // <= 1 FPS per Live API guideline
    if (!force && !atlasPointer.hasVisualStateChanged() && now - this.lastScreenFrameAt < 6000) return;

    const img = atlasPointer.captureScreenJpegBase64();
    if (img) {
      this.lastScreenFrameAt = now;
      try {
        this.ws.send(JSON.stringify({ type: 'screen_frame', image: img }));
      } catch {}
    }
  }

  private schedulePostActionScreenFrame(delayMs = 260) {
    setTimeout(() => this.pushScreenFrame(true), delayMs);
  }

  private cleanupAudioAndSocket() {
    if (this.connectTimeoutTimer) {
      clearTimeout(this.connectTimeoutTimer);
      this.connectTimeoutTimer = null;
    }
    this.stopWaveAnimation();
    this.stopAllAudioPlayback();

    if (this.screenStreamTimer) {
      clearInterval(this.screenStreamTimer);
      this.screenStreamTimer = null;
    }

    if (this.micProcessor) {
      try {
        this.micProcessor.onaudioprocess = null;
        this.micProcessor.disconnect();
      } catch {}
      this.micProcessor = null;
    }
    if (this.micZeroGain) {
      try { this.micZeroGain.disconnect(); } catch {}
      this.micZeroGain = null;
    }
    if (this.micSource) {
      try { this.micSource.disconnect(); } catch {}
      this.micSource = null;
    }
    if (this.outputGain) {
      try { this.outputGain.disconnect(); } catch {}
      this.outputGain = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach(t => {
        t.onended = null;
        t.stop();
      });
      this.micStream = null;
    }
    if (this.inputAudioCtx) {
      try { this.inputAudioCtx.close(); } catch {}
      this.inputAudioCtx = null;
    }
    if (this.outputAudioCtx) {
      try { this.outputAudioCtx.close(); } catch {}
      this.outputAudioCtx = null;
    }
    if (this.ws) {
      const sock = this.ws;
      this.ws = null;
      sock.onopen = null;
      sock.onmessage = null;
      sock.onerror = null;
      sock.onclose = null;
      try {
        if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) {
          sock.close(1000, 'Session ended');
        }
      } catch {}
    }
  }

  public endSession() {
    this.state = 'idle';
    this.isMuted = false;
    this.pendingGoodbyeEnd = false;
    this.userTranscriptBuffer = '';
    this.modelTranscriptBuffer = '';
    this.clearGoodbyeTimers();
    this.cleanupAudioAndSocket();

    this.renderDockUI();
    this.updateStatusDot();
  }

  public toggleMute() {
    this.isMuted = !this.isMuted;
    this.renderDockUI();
    this.updateStatusDot();
  }

  private clearGoodbyeTimers() {
    if (this.goodbyeCheckTimer) {
      clearTimeout(this.goodbyeCheckTimer);
      this.goodbyeCheckTimer = null;
    }
    if (this.goodbyeFallbackTimer) {
      clearTimeout(this.goodbyeFallbackTimer);
      this.goodbyeFallbackTimer = null;
    }
  }

  private isFarewellPhrase(text: string): boolean {
    const clean = text.trim();
    if (!clean) return false;
    const normalized = clean.replace(/\s+/g, ' ');
    return /\b(bye|bye[\s-]+bye|goodbye|good[\s-]+bye|see\s+you(\s+(soon|later))?|see\s+ya|catch\s+you\s+later|talk\s+to\s+you\s+later|farewell|turn\s+off\s+voice|stop\s+listening|end\s+(voice|session|conversation))\b/i.test(normalized)
      || /(^|[\s,.!?])(good\s*bye|bye\s*bye|bye)([\s,.!?]|$)/i.test(normalized);
  }

  private tryFinishGoodbye(delayMs: number = 400) {
    if (!this.pendingGoodbyeEnd || this.state === 'idle') return;
    if (this.goodbyeCheckTimer) {
      clearTimeout(this.goodbyeCheckTimer);
      this.goodbyeCheckTimer = null;
    }
    this.goodbyeCheckTimer = setTimeout(() => {
      if (!this.pendingGoodbyeEnd || this.state === 'idle') return;
      const audioStillQueued =
        this.activeSources.length > 0 ||
        (!!this.outputAudioCtx && this.outputAudioCtx.currentTime < this.nextScheduledTime - 0.05);
      if (!audioStillQueued) {
        this.endSession();
      } else {
        // Poll again until queued farewell audio finishes
        this.tryFinishGoodbye(220);
      }
    }, delayMs);
  }

  private triggerGoodbyeShutdown(source: 'user' | 'model' | 'tool') {
    if (this.state === 'idle') return;
    this.pendingGoodbyeEnd = true;

    if (!this.goodbyeFallbackTimer) {
      this.goodbyeFallbackTimer = setTimeout(() => {
        if (this.pendingGoodbyeEnd && this.state !== 'idle') {
          this.endSession();
        }
      }, 6500);
    }

    // Wait briefly so Atlas can finish generating/playing its spoken goodbye before closing
    const initialWaitMs = source === 'user' ? 2400 : 850;
    this.tryFinishGoodbye(initialWaitMs);
  }

  private handleServerMessage(rawData: any) {
    let msg: any;
    try {
      msg = typeof rawData === 'string' ? JSON.parse(rawData) : JSON.parse(rawData.toString());
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    if (msg.type === 'connected') {
      if (this.connectTimeoutTimer) {
        clearTimeout(this.connectTimeoutTimer);
        this.connectTimeoutTimer = null;
      }
      this.state = 'connected';
      this.renderDockUI();
      this.lastScreenFrameAt = 0;
      this.pushScreenFrame(true);
      if (this.screenStreamTimer) clearInterval(this.screenStreamTimer);
      this.screenStreamTimer = setInterval(() => this.pushScreenFrame(false), 2600);
      return;
    }

    if (msg.type === 'error') {
      if (this.connectTimeoutTimer) {
        clearTimeout(this.connectTimeoutTimer);
        this.connectTimeoutTimer = null;
      }
      const errText = String(msg.error || 'Atlas Voice encountered an error.');
      this.lastErrorMsg = errText;
      console.error('[ATLAS VOICE] Server error:', errText);
      this.notifyVoiceError(errText);
      this.endSession();
      return;
    }

    if (msg.type === 'interrupted') {
      this.stopAllAudioPlayback();
      this.state = 'connected';
      this.updateStatusDot();
      if (this.pendingGoodbyeEnd) {
        this.tryFinishGoodbye(450);
      }
      return;
    }

    if (msg.type === 'audio' && typeof msg.audio === 'string') {
      this.playPcm16Chunk(msg.audio);
      return;
    }

    if (msg.type === 'text' && typeof msg.text === 'string') {
      const source = msg.source === 'user' ? 'user' : 'model';
      if (source === 'user') {
        this.userTranscriptBuffer = (this.userTranscriptBuffer + msg.text).slice(-240);
        if (this.isFarewellPhrase(msg.text) || this.isFarewellPhrase(this.userTranscriptBuffer)) {
          this.triggerGoodbyeShutdown('user');
        }
      } else {
        this.modelTranscriptBuffer = (this.modelTranscriptBuffer + msg.text).slice(-240);
        if (this.isFarewellPhrase(msg.text) || this.isFarewellPhrase(this.modelTranscriptBuffer)) {
          this.triggerGoodbyeShutdown('model');
        }
      }
      return;
    }

    if (msg.type === 'turn_complete') {
      this.userTranscriptBuffer = '';
      this.modelTranscriptBuffer = '';
      if (this.pendingGoodbyeEnd) {
        this.tryFinishGoodbye(350);
      }
      return;
    }

    if (msg.type === 'tool_call' && msg.callId && msg.name) {
      this.executeDesktopTool(msg.callId, msg.name, msg.args || {});
      return;
    }
  }

  private sendDesktopContext() {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const context = this.captureDesktopContext();
    try {
      this.ws.send(JSON.stringify({ type: 'context', context }));
    } catch {}
  }

  private getAvailableAppsList(): Array<{ id: string; name: string }> {
    const registry = ((window as any).MashCore?.apps?.registry || {}) as Record<string, any>;
    return Object.values(registry)
      .filter((a: any) => a && a.id && !isInternalViewerApp(a.id))
      .map((a: any) => ({ id: String(a.id), name: String(a.name || a.id) }));
  }

  private resolveAppId(rawInput: string): { id: string | null; name?: string } {
    const raw = String(rawInput || '').toLowerCase().trim();
    if (!raw || isInternalViewerApp(raw)) return { id: null };

    const registry = ((window as any).MashCore?.apps?.registry || {}) as Record<string, any>;
    if (registry[raw]) {
      return { id: raw, name: registry[raw].name || raw };
    }

    const compact = raw.replace(/[^a-z0-9]/g, '');
    if (isInternalViewerApp(compact)) return { id: null };
    for (const appDef of Object.values(registry)) {
      if (!appDef?.id || isInternalViewerApp(appDef.id)) continue;
      const appIdLow = String(appDef.id).toLowerCase();
      const appNameLow = String(appDef.name || '').toLowerCase();
      const appNameCompact = appNameLow.replace(/[^a-z0-9]/g, '');
      if (appIdLow === compact || appNameLow === raw || appNameCompact === compact) {
        return { id: appDef.id, name: appDef.name || appDef.id };
      }
    }

    const aliases: Record<string, string> = {
      'web': 'browser',
      'web browser': 'browser',
      'internet': 'browser',
      'wikipedia': 'browser',
      'wikipedia browser': 'browser',
      'chrome': 'browser',
      'edge': 'browser',
      'safari': 'browser',
      'file manager': 'files',
      'file explorer': 'files',
      'explorer': 'files',
      'finder': 'files',
      'my files': 'files',
      'folder': 'files',
      'folders': 'files',
      'notepad': 'notes',
      'memo': 'notes',
      'note': 'notes',
      'preferences': 'settings',
      'system settings': 'settings',
      'control panel': 'settings',
      'word': 'docs',
      'document': 'docs',
      'documents': 'docs',
      'documents studio': 'docs',
      'writer': 'docs',
      'excel': 'spreadsheets',
      'sheet': 'spreadsheets',
      'sheets': 'spreadsheets',
      'spreadsheet': 'spreadsheets',
      'powerpoint': 'slides',
      'ppt': 'slides',
      'presentation': 'slides',
      'presentations': 'slides',
      'keynote': 'slides',
      'atlas ai': 'atlas',
      'assistant': 'atlas',
      'ai': 'atlas',
      'address book': 'contacts',
      'people': 'contacts',
      'schedule': 'calendar',
      'agenda': 'calendar',
      'events': 'calendar',
      'alarm': 'clock',
      'stopwatch': 'clock',
      'timer': 'clock',
      'world clock': 'clock',
      'calc': 'calculator',
      'math': 'calculator',
      'shell': 'terminal',
      'console': 'terminal',
      'bash': 'terminal',
      'cmd': 'terminal',
      'command prompt': 'terminal',
      'task manager': 'taskmanager',
      'activity monitor': 'taskmanager',
      'processes': 'taskmanager',
      'code': 'codeeditor',
      'code studio': 'codeeditor',
      'code editor': 'codeeditor',
      'vs code': 'codeeditor',
      'vscode': 'codeeditor',
      'ide': 'codeeditor',
      'media player': 'mediaplayer',
      'music': 'mediaplayer',
      'music player': 'mediaplayer',
      'sound lab': 'mediaplayer',
      'soundlab': 'mediaplayer',
      'spotify': 'mediaplayer',
      'youtube': 'youtube',
      'gmail': 'browser',
      'system diagnostics': 'diagnostics',
      'health': 'diagnostics',
      'archive': 'archivemanager',
      'zip': 'archivemanager',
      'unzip': 'archivemanager',
      'sticky': 'stickynotes',
      'sticky notes': 'stickynotes',
      'stickies': 'stickynotes',
      'focus': 'focustimer',
      'focus timer': 'focustimer',
      'pomodoro': 'focustimer',
      'paint studio': 'paint',
      'ms paint': 'paint',
      'google maps': 'maps',
      'navigation': 'maps',
      'gps': 'maps',
      'about mashos': 'settings',
      'os info': 'settings',
      'mashchat': 'chat',
      'messages': 'chat',
      'messenger': 'chat',
      'editor': 'imageeditor',
      'image editor': 'imageeditor',
      'photo editor': 'imageeditor',
      'photopea': 'imageeditor',
      'file converter': 'converter',
      'pdf converter': 'converter',
      'word to pdf': 'converter',
      'pdf to word': 'converter',
      'whiteboard': 'board',
      'canvas': 'board',
      'drawing board': 'board',
      'diagram': 'board',
      'automation': 'automate',
      'workflows': 'automate',
      'routines': 'automate',
      'airdrop': 'wireless',
      'wireless share': 'wireless',
      'developer': 'develop',
      'app builder': 'develop',
      'custom apps': 'develop',
      'speed racer': 'racer',
      'racing': 'racer',
      'ping pong': 'pingpong',
      'table tennis': 'pingpong',
      'chess master': 'chess',
      'royal carrom': 'carrom',
      'klondike solitaire': 'solitaire',
      'neon snake': 'snake',
      'marvel': 'marvelcardforge',
      'marvel card forge': 'marvelcardforge',
      'virtualos': 'virtualos',
      'virtual os': 'virtualos',
      'virtual machine': 'virtualos',
      'vm': 'virtualos',
      'parallels': 'virtualos',
      'parallels desktop': 'virtualos',
      'virtual box': 'virtualos',
      'virtualbox': 'virtualos'
    };

    const aliasDirect = aliases[raw] || aliases[raw.replace(/\s+app$/, '').trim()];
    if (aliasDirect && registry[aliasDirect]) {
      return { id: aliasDirect, name: registry[aliasDirect].name || aliasDirect };
    }

    for (const [aliasKey, targetId] of Object.entries(aliases)) {
      if (raw.includes(aliasKey) && registry[targetId]) {
        return { id: targetId, name: registry[targetId].name || targetId };
      }
    }

    if (raw.length >= 2) {
      for (const appDef of Object.values(registry)) {
        if (!appDef?.id) continue;
        const appIdLow = String(appDef.id).toLowerCase();
        const appNameLow = String(appDef.name || '').toLowerCase();
        if (appNameLow.includes(raw) || appIdLow.includes(compact)) {
          return { id: appDef.id, name: appDef.name || appDef.id };
        }
      }
    }

    return { id: null };
  }

  private normalizeVfsPath(rawPath: string): string {
    const clean = String(rawPath || '').trim().replace(/^\/+/, '');
    if (!clean) return 'Home';
    if (clean === 'Home' || clean.startsWith('Home/')) return clean;
    if (/^(Documents|Desktop|Downloads|Pictures|Music|Videos|Trash)(\/|$)/i.test(clean)) {
      const [first, ...rest] = clean.split('/');
      const cap = first.charAt(0).toUpperCase() + first.slice(1).toLowerCase();
      return ['Home', cap, ...rest].join('/');
    }
    return `Home/${clean}`;
  }

  private resolveSettingsTab(rawTab: string): string {
    const t = String(rawTab || '').toLowerCase().trim();
    const valid = ['account', 'appearance', 'wallpaper', 'icons', 'windows', 'shortcuts', 'cloud', 'notifications', 'google', 'recovery', 'about'];
    if (valid.includes(t)) return t;
    const map: Record<string, string> = {
      profile: 'account',
      user: 'account',
      security: 'account',
      secrets: 'account',
      theme: 'appearance',
      themes: 'appearance',
      dark: 'appearance',
      background: 'wallpaper',
      icon: 'icons',
      desktop: 'icons',
      window: 'windows',
      gestures: 'windows',
      snap: 'windows',
      keys: 'shortcuts',
      keyboard: 'shortcuts',
      sync: 'cloud',
      storage: 'cloud',
      backup: 'cloud',
      notif: 'notifications',
      dnd: 'notifications',
      alerts: 'notifications',
      network: 'google',
      oauth: 'google',
      reset: 'recovery',
      system: 'about',
      version: 'about'
    };
    return map[t] || 'account';
  }

  private captureScreenSummary(activeId?: string): Record<string, any> {
    const out: Record<string, any> = {};
    if (activeId) {
      const bodyEl = document.getElementById(`win-body-${activeId}`);
      if (bodyEl) {
        const text = (bodyEl.innerText || '').replace(/\s+/g, ' ').trim();
        if (text) out.activeWindowScreenText = text.slice(0, 1200);
      }
    }
    const browserTabs = (window as any).MashBrowserCtrl?.getTabs?.();
    if (Array.isArray(browserTabs) && browserTabs.length > 0) {
      out.browserTabs = browserTabs;
    }
    const desktopNode = filesystem.getNode('Home/Desktop');
    if (desktopNode?.type === 'dir') {
      out.desktopFiles = Object.keys(desktopNode.children).slice(0, 20);
    }
    const snap = atlasPointer.inspectScreen(160, { includeOffscreenScrollable: true });
    out.viewport = snap.viewport;
    out.activeOverlay = snap.activeOverlay;
    out.focusedWindowId = snap.focusedWindowId;
    out.totalControls = snap.interactiveElements.length;
    out.interactiveElements = snap.interactiveElements.map(e => ({
      ref: e.ref,
      label: e.label,
      type: e.type,
      region: e.region,
      x: e.x,
      y: e.y,
      ...(e.value !== undefined ? { value: e.value } : {}),
      ...(e.checked !== undefined ? { checked: e.checked } : {}),
      ...(e.offscreen ? { offscreen: true } : {})
    }));
    return out;
  }

  private captureDesktopContext(): Record<string, any> {
    const wm = (window as any).MashCore?.wm;
    const activeWin = wm?.getFocusedWindow?.() || wm?.activeWindow || null;
    const runningApps = Array.isArray(wm?.windows)
      ? wm.windows.map((w: any) => ({
          id: w.id,
          name: w.name,
          workspaceId: w.workspaceId || 1,
          minimized: w.el?.classList?.contains('hidden') || false
        }))
      : [];
    const playback = soundSystem.getPlaybackState();
    return {
      activeApp: activeWin?.id || 'desktop',
      activeAppName: activeWin?.name || 'Desktop',
      runningApps,
      windowCount: runningApps.length,
      currentWorkspace: wm?.currentWorkspace || 1,
      theme: settings.theme,
      dnd: notifications.isDnd(),
      volume: soundSystem.getVolume(),
      musicPlaying: playback.isPlaying,
      currentTrack: playback.track?.title,
      launcherMode: (window as any).MashLauncherTheme?.currentMode || 'default',
      user: (window as any).currentUserAccount?.username || 'user',
      availableApps: this.getAvailableAppsList(),
      screen: this.captureScreenSummary(activeWin?.id),
      memories: atlasMemory.getAll()
    };
  }

  private async executeDesktopTool(callId: string, name: string, args: Record<string, any>) {
    const wm = (window as any).MashCore?.wm;
    const apps = (window as any).MashCore?.apps;
    let result: any = { success: true };

    try {
      await appChangeTracker.runWithAppAsync('atlas', async () => {
      switch (name) {
        case 'get_desktop_state': {
          result = this.captureDesktopContext();
          break;
        }

        case 'list_apps': {
          result = { success: true, availableApps: this.getAvailableAppsList() };
          break;
        }

        case 'open_app': {
          const requested = String(args.appId || '').trim();
          const resolved = this.resolveAppId(requested);
          if (!resolved.id) {
            result = {
              success: false,
              error: `App "${requested}" is not installed.`,
              availableApps: this.getAvailableAppsList()
            };
            break;
          }
          const appId = resolved.id;
          apps?.open(appId);
          wm?.focus?.(appId);
          const initialArg = args.initialArg ? String(args.initialArg).trim() : '';
          if (initialArg) {
            if (appId === 'settings') {
              const tab = this.resolveSettingsTab(initialArg);
              setTimeout(() => (window as any).MashSettingsAppCtrl?.switchTab?.(tab), 100);
            } else if (appId === 'files') {
              const folder = this.normalizeVfsPath(initialArg);
              setTimeout(() => (window as any).MashFilesUI?.navigateTo?.(folder), 100);
            } else if (appId === 'browser') {
              setTimeout(() => (window as any).MashBrowserCtrl?.navigate?.(initialArg), 120);
            }
          }
          result = { success: true, opened: appId, name: resolved.name || appId };
          break;
        }

        case 'close_tab': {
          const targetRaw = String(args.target || '').trim();
          const scope = String(args.scope || 'auto').toLowerCase().trim();
          const targetLow = targetRaw.toLowerCase();
          const activeWin = wm?.getFocusedWindow?.() || wm?.activeWindow;
          const activeId = activeWin?.id;

          if (targetLow === 'all') {
            wm?.closeAll?.();
            result = { success: true, closed: 'all_windows' };
            break;
          }

          const browserCtrl = (window as any).MashBrowserCtrl;
          const browserTabs: any[] = browserCtrl?.getTabs?.() || [];
          const matchedBrowserTab = targetRaw
            ? browserTabs.find((t: any) =>
                String(t.id).toLowerCase() === targetLow ||
                String(t.title || '').toLowerCase().includes(targetLow) ||
                String(t.url || '').toLowerCase().includes(targetLow)
              )
            : null;

          // Close specific or active Browser tab when explicitly in browser scope or matching an open browser tab
          if (scope === 'browser' || (matchedBrowserTab && activeId === 'browser')) {
            if (matchedBrowserTab && browserTabs.length > 1) {
              browserCtrl.closeTab(matchedBrowserTab.id);
              result = { success: true, closedBrowserTab: matchedBrowserTab.title };
              break;
            }
            if ((!targetRaw || targetLow === 'current' || targetLow === 'this') && activeId === 'browser' && browserTabs.length > 1) {
              browserCtrl.closeActiveTab();
              result = { success: true, closedBrowserTab: 'active_tab' };
              break;
            }
          }

          // Close Code Studio tab if focused and multiple tabs open
          if ((scope === 'codeeditor' || (!targetRaw && activeId === 'codeeditor')) && targetLow !== 'codeeditor') {
            const closeBtn = document.querySelector('#code-tabs-bar [data-tab-id].bg-slate-800 button[data-tab-id]') as HTMLElement | null;
            const totalCodeTabs = document.querySelectorAll('#code-tabs-bar [data-tab-id]').length;
            if (closeBtn && totalCodeTabs > 1) {
              closeBtn.click();
              result = { success: true, closedCodeTab: closeBtn.dataset.tabId || 'active' };
              break;
            }
          }

          // If target is current/this/empty -> permanently close the focused window (NEVER minimize)
          if (!targetRaw || targetLow === 'current' || targetLow === 'this' || targetLow === 'this tab' || targetLow === 'current tab') {
            if (activeId) {
              wm?.close?.(activeId);
              result = { success: true, closedWindow: activeId };
            } else if (Array.isArray(wm?.windows) && wm.windows.length > 0) {
              const lastWin = wm.windows[wm.windows.length - 1];
              wm?.close?.(lastWin.id);
              result = { success: true, closedWindow: lastWin.id };
            } else {
              result = { success: false, error: 'No open tabs or windows to close.' };
            }
            break;
          }

          // Otherwise resolve as an open MashOS app window and permanently close it
          const resolved = this.resolveAppId(targetRaw);
          const candidateId = resolved.id || targetLow;
          const isOpen = Array.isArray(wm?.windows) && wm.windows.some((w: any) => w.id === candidateId);
          if (isOpen) {
            wm.close(candidateId);
            result = { success: true, closedWindow: candidateId, name: resolved.name || candidateId };
          } else if (matchedBrowserTab) {
            if (browserTabs.length > 1) {
              browserCtrl.closeTab(matchedBrowserTab.id);
              result = { success: true, closedBrowserTab: matchedBrowserTab.title };
            } else {
              wm?.close?.('browser');
              result = { success: true, closedWindow: 'browser' };
            }
          } else {
            result = { success: false, error: `No open tab or window found matching "${targetRaw}".` };
          }
          break;
        }

        case 'close_app': {
          const requested = String(args.appId || '').trim();
          const low = requested.toLowerCase();
          if (low === 'all') {
            wm?.closeAll?.();
            result = { success: true, closed: 'all' };
          } else if (low === 'current' || !low) {
            const activeId = wm?.getFocusedWindow?.()?.id || wm?.activeWindow?.id;
            if (activeId) {
              wm?.close(activeId);
              result = { success: true, closed: activeId };
            } else {
              result = { success: false, error: 'No active window is open' };
            }
          } else {
            const resolved = this.resolveAppId(requested);
            const targetId = resolved.id || low;
            const isOpen = Array.isArray(wm?.windows) && wm.windows.some((w: any) => w.id === targetId);
            if (isOpen) {
              wm?.close(targetId);
              result = { success: true, closed: targetId };
            } else {
              result = { success: false, error: `App "${requested}" is not currently open` };
            }
          }
          break;
        }

        case 'switch_app': {
          const requested = String(args.appId || '').trim();
          const resolved = this.resolveAppId(requested);
          if (!resolved.id) {
            result = {
              success: false,
              error: `App "${requested}" not found.`,
              availableApps: this.getAvailableAppsList()
            };
            break;
          }
          const appId = resolved.id;
          const hasOpen = Array.isArray(wm?.windows) && wm.windows.some((w: any) => w.id === appId);
          if (hasOpen) {
            wm.focus(appId);
            result = { success: true, focused: appId, name: resolved.name || appId };
          } else {
            apps?.open(appId);
            wm?.focus?.(appId);
            result = { success: true, opened: appId, name: resolved.name || appId };
          }
          break;
        }

        case 'manage_window': {
          const action = String(args.action || '').toLowerCase().trim();
          const resolvedTarget = args.appId ? this.resolveAppId(String(args.appId)).id : null;
          const activeId = resolvedTarget || wm?.getFocusedWindow?.()?.id || wm?.activeWindow?.id;
          const wsNum = typeof args.workspace === 'number' ? Math.max(1, Math.min(4, Math.round(args.workspace))) : undefined;

          if (action === 'close') {
            if (activeId) {
              wm?.close?.(activeId);
              result = { success: true, action: 'closed', appId: activeId };
            } else {
              result = { success: false, error: 'No open window to close' };
            }
          } else if (action === 'closeall' || action === 'close_all') {
            wm?.closeAll?.();
            result = { success: true, action: 'closed_all' };
          } else if (action === 'tile') {
            wm?.tileWindows?.();
            result = { success: true, action: 'tiled' };
          } else if (action === 'cascade') {
            wm?.cascadeWindows?.();
            result = { success: true, action: 'cascaded' };
          } else if (action === 'minall' || action === 'minimize' || action === 'minimize_all') {
            if (action === 'minimize' && resolvedTarget) {
              wm?.minimize?.(resolvedTarget);
              result = { success: true, action: 'minimized', appId: resolvedTarget };
            } else {
              wm?.minimizeAll?.();
              result = { success: true, action: 'minimized_all' };
            }
          } else if (action === 'restoreall' || action === 'restore_all' || action === 'restore') {
            wm?.restoreAll?.();
            result = { success: true, action: 'restored_all' };
          } else if (action === 'snap_top_left' || action === 'top_left') {
            if (activeId) wm?.snapTopLeft?.(activeId);
            result = activeId ? { success: true, action: 'snapped_top_left', appId: activeId } : { success: false, error: 'No window' };
          } else if (action === 'snap_top_right' || action === 'top_right') {
            if (activeId) wm?.snapTopRight?.(activeId);
            result = activeId ? { success: true, action: 'snapped_top_right', appId: activeId } : { success: false, error: 'No window' };
          } else if (action === 'snap_bottom_left' || action === 'bottom_left') {
            if (activeId) wm?.snapBottomLeft?.(activeId);
            result = activeId ? { success: true, action: 'snapped_bottom_left', appId: activeId } : { success: false, error: 'No window' };
          } else if (action === 'snap_bottom_right' || action === 'bottom_right') {
            if (activeId) wm?.snapBottomRight?.(activeId);
            result = activeId ? { success: true, action: 'snapped_bottom_right', appId: activeId } : { success: false, error: 'No window' };
          } else if (action.includes('left')) {
            if (activeId) wm?.snapLeft?.(activeId);
            result = activeId ? { success: true, action: 'snapped_left', appId: activeId } : { success: false, error: 'No window to snap' };
          } else if (action.includes('right')) {
            if (activeId) wm?.snapRight?.(activeId);
            result = activeId ? { success: true, action: 'snapped_right', appId: activeId } : { success: false, error: 'No window to snap' };
          } else if (action === 'maximize') {
            if (activeId) wm?.maximize?.(activeId);
            result = activeId ? { success: true, action: 'maximized', appId: activeId } : { success: false, error: 'No window to maximize' };
          } else if (action === 'switch_workspace' && wsNum) {
            wm?.switchWorkspace?.(wsNum);
            result = { success: true, action: 'switched_workspace', workspace: wsNum };
          } else if (action === 'move_to_workspace' && activeId && wsNum) {
            wm?.moveWindowToWorkspace?.(activeId, wsNum);
            result = { success: true, action: 'moved_to_workspace', appId: activeId, workspace: wsNum };
          } else if (action === 'toggle_overview') {
            wm?.toggleOverview?.();
            result = { success: true, action: 'toggled_overview' };
          } else if (action === 'show_desktop') {
            wm?.toggleShowDesktop?.();
            result = { success: true, action: 'toggled_show_desktop' };
          } else {
            result = { success: false, error: `Unknown window action: ${action}` };
          }
          break;
        }

        case 'switch_launcher': {
          const modeRaw = String(args.mode || 'default').toLowerCase().trim();
          const mode = modeRaw.includes('win') ? 'win11' : modeRaw.includes('mac') ? 'macos' : 'default';
          (window as any).MashLauncherTheme?.applyLauncher?.(mode, false);
          result = { success: true, launcherMode: mode };
          break;
        }

        case 'change_theme': {
          const theme = String(args.theme || '').toLowerCase().trim();
          if (['dark', 'light', 'cyber', 'matrix', 'ocean', 'amoled'].includes(theme)) {
            settings.applyTheme(theme as any);
            result = { success: true, theme };
          } else {
            result = { success: false, error: 'Unsupported theme. Choose dark, light, cyber, matrix, ocean, or amoled.' };
          }
          break;
        }

        case 'open_settings': {
          apps?.open('settings');
          wm?.focus?.('settings');
          const tab = args.tab ? this.resolveSettingsTab(String(args.tab)) : '';
          if (tab) {
            setTimeout(() => {
              (window as any).MashSettingsAppCtrl?.switchTab?.(tab);
            }, 100);
          }
          result = { success: true, tab: tab || 'account' };
          break;
        }

        case 'manage_settings': {
          if (args.displayName || args.fullname) {
            const newName = String(args.displayName || args.fullname).trim();
            if (newName) {
              await authManager.updateProfile({ fullname: newName });
              notifications.add('Display Name Updated', `Atlas AI Voice changed your name to ${newName}`, 'success');
            }
          }
          if (args.avatarEmoji || args.emoji) {
            const newEmoji = String(args.avatarEmoji || args.emoji).trim();
            if (newEmoji) {
              await authManager.updateProfile({ emoji: newEmoji });
              notifications.add('Avatar Updated', `Atlas AI Voice updated avatar to ${newEmoji}`, 'success');
            }
          }
          if (args.wallpaper) {
            const rawWp = String(args.wallpaper).trim();
            const preset = desktopManager.wallpaperPresets.find(
              p => p.id.toLowerCase() === rawWp.toLowerCase() || p.name.toLowerCase().includes(rawWp.toLowerCase())
            );
            settings.applyWallpaper(preset ? preset.fullUrl : rawWp);
            notifications.add('Wallpaper Changed', `Atlas AI Voice updated desktop wallpaper`, 'success');
          }
          if (args.accentColor) {
            const color = String(args.accentColor).trim();
            settings.applyAccentColor(color);
            notifications.add('Accent Color Updated', `Applied accent color ${color}`, 'info');
          }
          if (args.blurIntensity) {
            let blurPx = 16;
            if (typeof args.blurIntensity === 'number') {
              blurPx = args.blurIntensity;
            } else {
              const bLow = String(args.blurIntensity).toLowerCase();
              if (bLow === 'none' || bLow === 'off') blurPx = 0;
              else if (bLow === 'low') blurPx = 8;
              else if (bLow === 'medium') blurPx = 16;
              else if (bLow === 'high') blurPx = 24;
              else if (bLow === 'ultra') blurPx = 32;
              else blurPx = parseInt(bLow, 10) || 16;
            }
            settings.applyBlurIntensity(blurPx);
          }
          if (typeof args.glassOpacity === 'number' && Number.isFinite(args.glassOpacity)) {
            settings.applyGlassOpacity(args.glassOpacity);
          }
          if (args.theme && ['glass', 'dark', 'light', 'highcontrast'].includes(args.theme)) {
            settings.applyTheme(args.theme);
          }
          if (args.launcherMode || args.launcher) {
            const rawMode = String(args.launcherMode || args.launcher).toLowerCase().trim();
            const mode = (rawMode === 'mac' || rawMode === 'macos' || rawMode === 'apple' || rawMode === 'sonoma')
              ? 'macos'
              : (rawMode === 'win' || rawMode === 'win11' || rawMode === 'windows' || rawMode === 'windows11')
              ? 'win11'
              : 'default';
            const lt = (window as any).MashLauncherTheme;
            if (lt?.setLauncher) {
              lt.setLauncher(mode);
              notifications.add('Launcher Changed', `Switched launcher environment to ${mode === 'macos' ? 'macOS Sonoma' : mode === 'win11' ? 'Windows 11' : 'MashOS Native'}`, 'info');
            }
          }
          if (typeof args.soundEffects === 'boolean') {
            soundSystem.setSoundEffectsEnabled(args.soundEffects);
          }
          if (args.windowControlStyle && ['macos', 'windows11'].includes(args.windowControlStyle)) {
            settings.applyWindowControlStyle(args.windowControlStyle);
          }
          if (args.iconSize && ['small', 'medium', 'large'].includes(args.iconSize)) {
            settings.applyIconSize(args.iconSize);
          }
          if (typeof args.volume === 'number' && Number.isFinite(args.volume)) {
            const clamped = Math.max(0, Math.min(1, args.volume));
            soundSystem.setMasterVolume(clamped);
          }
          if (typeof args.dnd === 'boolean') {
            notifications.setDnd(args.dnd);
          }
          if (typeof args.nightLight === 'boolean') {
            const lt = (window as any).MashLauncherTheme;
            if (lt && Boolean(lt.nightLightActive) !== args.nightLight) {
              lt.toggleNightLight?.();
            }
          }
          result = { success: true, applied: args };
          break;
        }

        case 'browse_website': {
          const queryOrUrl = String(args.queryOrUrl || '').trim();
          if (!queryOrUrl) {
            result = { success: false, error: 'Missing URL or search query' };
            break;
          }
          apps?.open('browser');
          wm?.focus?.('browser');
          const openInNew = Boolean(args.newTab);
          const navigateBrowser = (attempt = 0) => {
            const ctrl = (window as any).MashBrowserCtrl;
            if (ctrl?.navigate) {
              if (openInNew && ctrl.openTab) ctrl.openTab(queryOrUrl);
              else ctrl.navigate(queryOrUrl);
            } else if (attempt < 6) {
              setTimeout(() => navigateBrowser(attempt + 1), 80);
            }
          };
          setTimeout(() => navigateBrowser(0), 60);
          result = { success: true, navigated: queryOrUrl, newTab: openInNew };
          break;
        }

        case 'browser_control': {
          const action = String(args.action || '').toLowerCase().trim();
          const qUrl = String(args.queryOrUrl || '').trim();
          const tabQuery = String(args.tabQuery || '').toLowerCase().trim();

          if (action === 'list_tabs') {
            const tabs = (window as any).MashBrowserCtrl?.getTabs?.() || [];
            result = { success: true, tabs };
            break;
          }

          apps?.open('browser');
          wm?.focus?.('browser');
          await new Promise(r => setTimeout(r, 80));
          const ctrl = (window as any).MashBrowserCtrl;
          if (!ctrl) {
            result = { success: false, error: 'Browser controller unavailable' };
            break;
          }

          const tabs: any[] = ctrl.getTabs?.() || [];
          const findMatchingTab = () => tabQuery
            ? tabs.find((t: any) =>
                String(t.id).toLowerCase() === tabQuery ||
                String(t.title || '').toLowerCase().includes(tabQuery) ||
                String(t.url || '').toLowerCase().includes(tabQuery)
              )
            : null;

          if (action === 'new_tab') {
            ctrl.newTab();
            result = { success: true, action: 'new_tab' };
          } else if (action === 'open_tab') {
            ctrl.openTab(qUrl || 'https://www.wikipedia.org/');
            result = { success: true, action: 'open_tab', url: qUrl };
          } else if (action === 'navigate') {
            ctrl.navigate(qUrl);
            result = { success: true, action: 'navigate', url: qUrl };
          } else if (action === 'switch_tab') {
            const match = findMatchingTab();
            if (match) {
              ctrl.switchTab(match.id);
              result = { success: true, switchedTo: match.title };
            } else {
              result = { success: false, error: 'Tab not found', tabs };
            }
          } else if (action === 'close_tab') {
            const match = findMatchingTab();
            if (tabs.length <= 1 && !tabQuery) {
              wm?.close?.('browser');
              result = { success: true, closedWindow: 'browser' };
            } else if (match) {
              ctrl.closeTab(match.id);
              result = { success: true, closedTab: match.title };
            } else {
              ctrl.closeActiveTab?.();
              result = { success: true, closedActiveTab: true };
            }
          } else if (action === 'close_all_tabs') {
            ctrl.closeAllTabs();
            result = { success: true, action: 'close_all_tabs' };
          } else if (action === 'reopen_tab') {
            ctrl.reopenClosedTab();
            result = { success: true, action: 'reopen_tab' };
          } else if (action === 'reload') {
            ctrl.reload();
            result = { success: true, action: 'reloaded' };
          } else {
            result = { success: false, error: `Unknown browser action: ${action}` };
          }
          break;
        }

        case 'create_file': {
          const filePath = this.normalizeVfsPath(String(args.path || ''));
          const content = String(args.content || '');
          if (filePath && filePath !== 'Home') {
            const written = filesystem.writeFile(filePath, content);
            (window as any).MashUI?.renderDesktopShortcuts?.();
            (window as any).MashFilesUI?.refresh?.();
            if (written && args.openAfter) {
              openFileInApp(filePath);
            }
            result = written
              ? { success: true, path: filePath }
              : { success: false, error: `Could not create file at "${filePath}"` };
          } else {
            result = { success: false, error: 'Missing valid file path' };
          }
          break;
        }

        case 'read_file': {
          const filePath = this.normalizeVfsPath(String(args.path || ''));
          const node = filesystem.getNode(filePath);
          if (node && node.type === 'file') {
            result = { success: true, path: filePath, content: node.content.slice(0, 4000) };
          } else {
            result = { success: false, error: `File not found at "${filePath}"` };
          }
          break;
        }

        case 'manage_files': {
          const action = String(args.action || '').toLowerCase().trim();
          const rawPath = args.path ? this.normalizeVfsPath(String(args.path)) : '';
          const destRaw = args.destination ? String(args.destination).trim() : '';

          if (action === 'list_dir') {
            const dirPath = rawPath || 'Home';
            const node = filesystem.getNode(dirPath);
            if (node && node.type === 'dir') {
              const items = Object.entries(node.children).map(([n, c]) => ({
                name: n,
                type: c.type,
                path: `${dirPath}/${n}`
              }));
              result = { success: true, path: dirPath, items };
            } else {
              result = { success: false, error: `Directory "${dirPath}" not found` };
            }
          } else if (action === 'create_folder') {
            const ok = filesystem.createFolder(rawPath) !== false;
            (window as any).MashUI?.renderDesktopShortcuts?.();
            (window as any).MashFilesUI?.refresh?.();
            result = ok ? { success: true, folder: rawPath } : { success: false, error: `Could not create folder "${rawPath}"` };
          } else if (action === 'delete') {
            if (args.confirmed !== true) {
              result = {
                success: false,
                requiresConfirmation: true,
                warning: `Deleting "${rawPath}" requires explicit confirmation. Please ask the user to confirm before proceeding.`,
                prompt: `Are you sure you want to delete "${rawPath}"? Please confirm.`
              };
              break;
            }
            const ok = await filesystem.deleteItemAndSync(rawPath, !args.permanent);
            (window as any).MashUI?.renderDesktopShortcuts?.();
            (window as any).MashFilesUI?.refresh?.();
            result = ok ? { success: true, deleted: rawPath, toTrash: !args.permanent } : { success: false, error: `Could not delete "${rawPath}"` };
          } else if (action === 'restore') {
            const trashPath = rawPath.startsWith('Home/Trash/') ? rawPath : `Home/Trash/${rawPath.replace(/^Home\//, '')}`;
            const ok = filesystem.restore(trashPath);
            (window as any).MashUI?.renderDesktopShortcuts?.();
            (window as any).MashFilesUI?.refresh?.();
            result = ok ? { success: true, restored: trashPath } : { success: false, error: `Could not restore "${trashPath}"` };
          } else if (action === 'empty_trash') {
            if (args.confirmed !== true) {
              result = {
                success: false,
                requiresConfirmation: true,
                warning: `Emptying Trash requires explicit confirmation. Please ask the user to confirm first.`,
                prompt: `Are you sure you want to empty the trash and permanently delete all items? Please confirm.`
              };
              break;
            }
            const ok = await filesystem.emptyTrash();
            (window as any).MashFilesUI?.refresh?.();
            result = { success: ok, emptied: true };
          } else if (action === 'rename') {
            const ok = filesystem.rename(rawPath, destRaw);
            (window as any).MashUI?.renderDesktopShortcuts?.();
            (window as any).MashFilesUI?.refresh?.();
            result = ok ? { success: true, renamed: rawPath, newName: destRaw } : { success: false, error: 'Rename failed' };
          } else if (action === 'copy') {
            const node = filesystem.getNode(rawPath);
            const destDir = this.normalizeVfsPath(destRaw || 'Home/Desktop');
            if (node && node.type === 'file') {
              const saved = filesystem.writeFile(`${destDir}/${node.name}`, node.content || '');
              (window as any).MashUI?.renderDesktopShortcuts?.();
              (window as any).MashFilesUI?.refresh?.();
              result = saved ? { success: true, copiedTo: `${destDir}/${node.name}` } : { success: false, error: 'Copy failed' };
            } else {
              result = { success: false, error: `Source file "${rawPath}" not found` };
            }
          } else if (action === 'move') {
            const destDir = this.normalizeVfsPath(destRaw || 'Home/Documents');
            const ok = filesystem.move(rawPath, destDir);
            (window as any).MashUI?.renderDesktopShortcuts?.();
            (window as any).MashFilesUI?.refresh?.();
            result = ok ? { success: true, movedTo: destDir } : { success: false, error: 'Move failed' };
          } else if (action === 'open_file') {
            const node = filesystem.getNode(rawPath);
            if (node) {
              openFileInApp(rawPath);
              result = { success: true, opened: rawPath };
            } else {
              result = { success: false, error: `File "${rawPath}" not found` };
            }
          } else if (action === 'sync_cloud') {
            await filesystem.syncToCloud(true);
            await chatEngine.refreshCloudSilent?.();
            await automateEngine.syncFromCloud?.();
            result = { success: true, synced: true };
          } else {
            result = { success: false, error: `Unknown file action: ${action}` };
          }
          break;
        }

        case 'search_files': {
          const q = String(args.query || '').toLowerCase().trim();
          const matches: string[] = [];
          const traverse = (dirPath: string) => {
            const node = filesystem.getNode(dirPath);
            if (node && node.type === 'dir') {
              for (const [entryName, child] of Object.entries(node.children)) {
                const subPath = `${dirPath}/${entryName}`;
                if (entryName.toLowerCase().includes(q)) matches.push(subPath);
                if (child.type === 'dir' && matches.length < 25) traverse(subPath);
              }
            }
          };
          traverse('Home');
          result = { success: true, matches };
          break;
        }

        case 'open_folder': {
          const folderPath = this.normalizeVfsPath(String(args.path || 'Home/Documents'));
          const node = filesystem.getNode(folderPath);
          const resolvedFolder = node && node.type === 'dir' ? folderPath : 'Home';
          apps?.open('files');
          wm?.focus?.('files');
          setTimeout(() => {
            (window as any).MashFilesUI?.navigateTo?.(resolvedFolder);
          }, 100);
          result = { success: true, folder: resolvedFolder };
          break;
        }

        case 'write_note_or_doc': {
          const targetApp = String(args.app || 'notes').toLowerCase().trim();
          const title = String(args.title || 'Atlas Note').trim();
          const content = String(args.content || '').trim();

          if (targetApp === 'stickynotes') {
            addSyncedStickyNote({ title, content, color: 'yellow' });
            apps?.open('stickynotes');
            wm?.focus?.('stickynotes');
            setTimeout(() => (window as any).MashStickyCtrl?.init?.(), 80);
            result = { success: true, app: 'stickynotes', title };
          } else if (targetApp === 'docs') {
            const cleanTitle = title.endsWith('.html') || title.endsWith('.doc') ? title : `${title}.doc`;
            const filePath = `Home/Documents/${cleanTitle}`;
            const htmlContent = content.startsWith('<') ? content : `<h1>${title}</h1><p>${content.replace(/\n/g, '</p><p>')}</p>`;
            filesystem.writeFile(filePath, htmlContent);
            (window as any)._activeOpenFile = { name: cleanTitle, path: filePath, content: htmlContent };
            apps?.open('docs');
            wm?.focus?.('docs');
            result = { success: true, app: 'docs', path: filePath };
          } else {
            const cleanTitle = title.includes('.') ? title : `${title}.md`;
            const filePath = `Home/Documents/${cleanTitle}`;
            filesystem.writeFile(filePath, content);
            (window as any)._activeOpenFile = { name: cleanTitle, path: filePath, content };
            apps?.open('notes');
            wm?.focus?.('notes');
            setTimeout(() => {
              if ((window as any).MashEditCtrl?.loadNote) {
                (window as any).MashEditCtrl.loadNote(cleanTitle, content, filePath);
              }
            }, 120);
            result = { success: true, app: 'notes', path: filePath };
          }
          break;
        }

        case 'write_code': {
          const filename = String(args.filename || 'script.ts').trim();
          const code = String(args.code || '');
          const filePath = `Home/Documents/${filename}`;
          filesystem.writeFile(filePath, code);
          apps?.open('codeeditor');
          wm?.focus?.('codeeditor');
          setTimeout(() => {
            const ctrl = (window as any).MashCodeCtrl;
            if (ctrl?.loadFile) {
              ctrl.loadFile(filePath, filename);
              if (args.runAfter) setTimeout(() => ctrl.runTest?.(), 150);
            }
          }, 150);
          result = { success: true, path: filePath, filename };
          break;
        }

        case 'media_control': {
          const action = String(args.action || '').toLowerCase().trim();
          if (action === 'play') {
            soundSystem.playTrack(typeof args.trackIndex === 'number' ? args.trackIndex : undefined);
          } else if (action === 'pause') {
            soundSystem.pauseTrack();
          } else if (action === 'toggle') {
            soundSystem.togglePlayPause();
          } else if (action === 'next') {
            soundSystem.nextTrack();
          } else if (action === 'prev') {
            soundSystem.prevTrack();
          } else if (action === 'set_volume' && typeof args.volume === 'number') {
            soundSystem.setMasterVolume(Math.max(0, Math.min(1, args.volume)));
          } else if (action === 'mute') {
            soundSystem.toggleMute();
          }
          const st = soundSystem.getPlaybackState();
          result = { success: true, playing: st.isPlaying, track: st.track?.title, volume: st.volume };
          break;
        }

        case 'timer_and_clock': {
          const target = String(args.target || 'clock_timer').toLowerCase().trim();
          const action = String(args.action || '').toLowerCase().trim();
          if (target === 'focus_timer') {
            apps?.open('focustimer');
            wm?.focus?.('focustimer');
            setTimeout(() => {
              const ctrl = (window as any).MashFocusCtrl;
              if (!ctrl) return;
              if (action === 'start') ctrl.start?.();
              else if (action === 'pause') ctrl.pause?.();
              else if (action === 'reset') ctrl.resetTimer?.();
              else if (action === 'toggle') ctrl.toggleTimer?.();
              else if (action === 'pomodoro') ctrl.setMode?.('pomodoro');
              else if (action === 'short_break') ctrl.setMode?.('short');
              else if (action === 'long_break') ctrl.setMode?.('long');
              else if (action === 'add_task' && args.taskText) {
                ctrl.tasks?.push?.({ text: String(args.taskText), done: false });
                ctrl.renderTasks?.();
              }
            }, 120);
          } else {
            apps?.open('clock');
            wm?.focus?.('clock');
            setTimeout(() => {
              const ctrl = (window as any).MashClockAppCtrl;
              if (!ctrl) return;
              if (target === 'stopwatch') {
                ctrl.switchTab?.('stopwatch');
                if (action === 'start' || action === 'toggle' || action === 'pause') ctrl.startStopwatch?.();
                else if (action === 'reset') ctrl.resetStopwatch?.();
              } else {
                ctrl.switchTab?.('timer');
                if (typeof args.minutes === 'number' && args.minutes > 0) ctrl.setTimer?.(args.minutes);
                if (action === 'start' || action === 'toggle' || action === 'pause') ctrl.toggleTimer?.();
                else if (action === 'reset') ctrl.resetTimer?.();
              }
            }, 120);
          }
          result = { success: true, target, action };
          break;
        }

        case 'chat_control': {
          const action = String(args.action || '').toLowerCase().trim();
          const recipient = String(args.recipient || '').trim();
          const message = String(args.message || '').trim();

          if (action === 'list_chats') {
            result = {
              success: true,
              chats: chatEngine.getContactsSummary()
            };
          } else if (action === 'read_messages') {
            const match = recipient ? chatEngine.findChatMatch(recipient) : undefined;
            const chatId = match?.id || chatEngine.getActiveChatId();
            const msgs = chatId ? chatEngine.getRecentMessages(chatId, 12) : [];
            result = { success: true, chatId, messages: msgs };
          } else if (action === 'open_chat' || action === 'send_message') {
            const match = recipient ? chatEngine.findChatMatch(recipient) : undefined;
            if (!match && recipient) {
              result = { success: false, error: `No chat/contact matching "${recipient}" found.` };
              break;
            }
            apps?.open('chat');
            wm?.focus?.('chat');
            if (match) chatEngine.openChat(match.id);
            if (action === 'send_message' && message) {
              chatEngine.sendMessage(message);
              result = { success: true, sentTo: match?.name || chatEngine.getActiveChatId(), message };
            } else {
              result = { success: true, openedChat: match?.name || chatEngine.getActiveChatId() };
            }
          } else if (action === 'post_status' && message) {
            chatEngine.postStatus(message);
            result = { success: true, statusPosted: message };
          } else {
            result = { success: false, error: 'Missing required chat arguments' };
          }
          break;
        }

        case 'contacts_control': {
          const action = String(args.action || 'list').toLowerCase().trim();
          await syncContactsFromCloudNow();

          if (action === 'list') {
            result = { success: true, contacts: getSyncedContactsList() };
          } else if (action === 'add' && args.name) {
            const added = addSyncedContact({
              name: String(args.name).trim(),
              moId: args.userId ? String(args.userId).trim().toUpperCase() : undefined,
              email: String(args.email || '').trim(),
              phone: String(args.phone || '').trim(),
              company: String(args.company || '').trim()
            });
            result = { success: true, added };
          } else if (action === 'delete' && args.name) {
            const removedCount = deleteSyncedContactByName(String(args.name));
            result = { success: removedCount > 0, remainingCount: getSyncedContactsList().length };
          } else {
            result = { success: false, error: 'Invalid contacts_control parameters' };
          }
          break;
        }

        case 'calendar_control': {
          const action = String(args.action || 'list').toLowerCase().trim();
          await syncCalendarCloudNow();

          if (action === 'list') {
            result = { success: true, events: getSyncedCalendarEvents() };
          } else if (action === 'add' && args.title) {
            const ev = addSyncedCalendarEvent({
              title: String(args.title).trim(),
              date: String(args.date || new Date().toISOString().split('T')[0]).trim(),
              time: String(args.time || '09:00 AM').trim(),
              description: String(args.description || '').trim(),
              color: 'bg-blue-500'
            });
            result = { success: true, added: ev };
          } else if (action === 'delete' && args.title) {
            const removed = removeSyncedCalendarEventsByTitle(String(args.title));
            result = { success: removed > 0 };
          } else {
            result = { success: false, error: 'Invalid calendar_control parameters' };
          }
          break;
        }

        case 'automate_control': {
          const action = String(args.action || 'list').toLowerCase().trim();
          const q = String(args.routine || '').toLowerCase().trim();
          if (action === 'list') {
            result = {
              success: true,
              routines: automateEngine.routines.map(r => ({ id: r.id, name: r.name, enabled: r.enabled }))
            };
          } else {
            const match = automateEngine.routines.find(r => r.id === q || r.name.toLowerCase().includes(q));
            if (!match) {
              result = { success: false, error: `Routine "${args.routine}" not found` };
            } else if (action === 'run') {
              const log = await automateEngine.testRoutine(match.id);
              result = { success: true, ran: match.name, status: log?.status || 'success' };
            } else if (action === 'toggle') {
              const enabled = automateEngine.toggleRoutine(match.id);
              result = { success: true, routine: match.name, enabled };
            } else {
              result = { success: false, error: `Unknown automate action: ${action}` };
            }
          }
          break;
        }

        case 'process_control': {
          const action = String(args.action || 'list').toLowerCase().trim();
          if (action === 'list') {
            result = { success: true, processes: processManager.getProcesses() };
          } else if (action === 'kill' && typeof args.pid === 'number') {
            const ok = processManager.killProcess(args.pid);
            result = { success: ok, killedPid: args.pid };
          } else {
            result = { success: false, error: 'Invalid process_control arguments' };
          }
          break;
        }

        case 'system_control': {
          const action = String(args.action || '').toLowerCase().trim();
          if (action === 'lock_screen') {
            this.endSession();
            lockScreenManager.lock(false);
            result = { success: true, locked: true };
          } else if (action === 'sleep') {
            this.endSession();
            (window as any).MashLauncherTheme?.sleepScreen?.();
            result = { success: true, sleeping: true };
          } else if (action === 'toggle_spotlight') {
            (window as any).MashSpotlight?.toggle?.();
            result = { success: true, spotlight: true };
          } else if (action === 'toggle_start_menu') {
            (window as any).MashUI?.toggleStartMenu?.();
            result = { success: true, startMenu: true };
          } else if (action === 'clear_notifications') {
            notifications.clearAll();
            result = { success: true, cleared: true };
          } else if (action === 'reload_os' || action === 'restart' || action === 'restart_os') {
            if (args.confirmed !== true) {
              result = {
                success: false,
                requiresConfirmation: true,
                warning: `Restarting OS requires explicit confirmation. Please ask the user to confirm first.`,
                prompt: `Are you sure you want to restart MashOS? Please confirm.`
              };
              break;
            }
            this.endSession();
            (window as any).MashCore?.recovery?.restart?.();
            result = { success: true, restarting: true };
          } else if (action === 'shutdown') {
            if (args.confirmed !== true) {
              result = {
                success: false,
                requiresConfirmation: true,
                warning: `Shutting down OS requires explicit confirmation. Please ask the user to confirm first.`,
                prompt: `Are you sure you want to shut down MashOS? Please confirm.`
              };
              break;
            }
            this.endSession();
            (window as any).MashCore?.recovery?.shutdown?.();
            result = { success: true, shuttingDown: true };
          } else {
            result = { success: false, error: `Unknown system_control action: ${action}` };
          }
          break;
        }

        case 'show_notifications': {
          const title = String(args.title || 'System Notification').trim();
          const message = String(args.message || '').trim();
          const type = (args.type || 'info') as any;
          if (message) {
            notifications.add(title, message, type, { channel: type === 'error' || type === 'success' ? 'toast' : 'notification' });
          } else {
            (window as any).MashUI?.toggleNotifications();
          }
          result = { success: true };
          break;
        }

        case 'terminal_command': {
          const cmd = String(args.command || '').trim();
          if (cmd) {
            const shellRes = await shellEngine.execute(cmd, 'Home');
            result = { success: true, output: (shellRes.output || shellRes.error || '').slice(0, 2000) };
          } else {
            result = { success: false, error: 'Empty command' };
          }
          break;
        }

        case 'save_memory': {
          const key = String(args.key || '').trim();
          const value = String(args.value || '').trim();
          if (key && value) {
            atlasMemory.save(key, value);
            result = { success: true, saved: { key, value } };
          } else {
            result = { success: false, error: 'Missing key or value' };
          }
          break;
        }

        case 'recall_memory': {
          const query = String(args.query || '').trim();
          const memories = atlasMemory.recall(query);
          result = { success: true, memories };
          break;
        }

        case 'draw_on_canvas': {
          const prompt = String(args.prompt || '').trim() || 'Atlas Drawing';
          const shape = args.shape ? String(args.shape).trim() : 'sticky';
          apps?.open('board');
          wm?.focus?.('board');
          const ctrl = (window as any).MashBoardCtrl;
          if (ctrl?.drawDiagram) {
            ctrl.drawDiagram(prompt, shape);
          } else {
            const q = ((window as any).__pendingBoardDrawActions = (window as any).__pendingBoardDrawActions || []);
            q.push({ prompt, shape });
          }
          result = { success: true, canvasDrawn: prompt, shape };
          break;
        }

        case 'inspect_screen':
        case 'screen_ocr':
        case 'read_screen': {
          const maxBlocks = typeof args.maxBlocks === 'number' && args.maxBlocks > 0 ? args.maxBlocks : 140;
          const maxElements = typeof args.maxElements === 'number' && args.maxElements > 0 ? args.maxElements : 240;
          const ocr = atlasPointer.extractScreenOCR({
            includeSnapshot: true,
            maxBlocks,
            maxElements,
            region: args.region ? String(args.region) : undefined,
            includeOffscreenScrollable: args.includeOffscreen !== false
          });
          if (ocr.imageJpegBase64 && this.ws && this.ws.readyState === WebSocket.OPEN && Date.now() - this.lastScreenFrameAt >= 1050) {
            this.lastScreenFrameAt = Date.now();
            try { this.ws.send(JSON.stringify({ type: 'screen_frame', image: ocr.imageJpegBase64 })); } catch {}
          }
          result = {
            success: true,
            summary: ocr.summary,
            focusedWindow: ocr.focusedWindow,
            activeOverlay: ocr.activeOverlay,
            ocrText: ocr.ocrText,
            activeWindowText: ocr.activeWindowText,
            interactiveElements: ocr.interactiveElements,
            controlsCount: ocr.interactiveElements.length,
            blocksCount: ocr.blocks.length
          };
          break;
        }

        case 'find_ui_controls':
        case 'list_ui_controls': {
          const found = atlasPointer.findControls({
            query: args.query ? String(args.query) : undefined,
            region: args.region ? String(args.region) : undefined,
            includeOffscreen: args.includeOffscreen !== false,
            maxResults: typeof args.maxResults === 'number' && args.maxResults > 0 ? args.maxResults : 150
          });
          result = { success: true, ...found };
          break;
        }

        case 'set_control_value': {
          result = await atlasPointer.setControlValue({
            ref: typeof args.ref === 'number' ? args.ref : undefined,
            target: args.target ? String(args.target) : undefined,
            x: typeof args.x === 'number' ? args.x : undefined,
            y: typeof args.y === 'number' ? args.y : undefined,
            normX: typeof args.normX === 'number' ? args.normX : undefined,
            normY: typeof args.normY === 'number' ? args.normY : undefined,
            value: args.value
          });
          this.schedulePostActionScreenFrame(260);
          break;
        }

        case 'mouse_move': {
          result = await atlasPointer.moveTo({
            ref: typeof args.ref === 'number' ? args.ref : undefined,
            target: args.target ? String(args.target) : undefined,
            x: typeof args.x === 'number' ? args.x : undefined,
            y: typeof args.y === 'number' ? args.y : undefined,
            normX: typeof args.normX === 'number' ? args.normX : undefined,
            normY: typeof args.normY === 'number' ? args.normY : undefined
          });
          break;
        }

        case 'mouse_click': {
          const btnRaw = String(args.button || 'left').toLowerCase();
          const btn = btnRaw === 'double' || btnRaw === 'right' ? btnRaw : 'left';
          const pointerOpts = {
            ref: typeof args.ref === 'number' ? args.ref : undefined,
            target: args.target ? String(args.target) : undefined,
            x: typeof args.x === 'number' ? args.x : undefined,
            y: typeof args.y === 'number' ? args.y : undefined,
            normX: typeof args.normX === 'number' ? args.normX : undefined,
            normY: typeof args.normY === 'number' ? args.normY : undefined,
            button: btn as 'left' | 'double' | 'right'
          };
          const peek = atlasPointer.peekTarget(pointerOpts);
          if (!peek.error && peek.isSensitive && args.confirmed !== true) {
            result = {
              success: false,
              requiresConfirmation: true,
              target: peek.matchedLabel,
              warning: `Clicking "${peek.matchedLabel}" is a destructive or security-sensitive action. Ask the user to confirm before proceeding, then call mouse_click again with confirmed: true.`,
              prompt: `Are you sure you want me to click "${peek.matchedLabel}"? Please confirm.`
            };
            break;
          }
          result = await atlasPointer.click(pointerOpts);
          this.schedulePostActionScreenFrame(260);
          break;
        }

        case 'type_at_element': {
          result = await atlasPointer.typeText({
            ref: typeof args.ref === 'number' ? args.ref : undefined,
            target: args.target ? String(args.target) : undefined,
            x: typeof args.x === 'number' ? args.x : undefined,
            y: typeof args.y === 'number' ? args.y : undefined,
            text: String(args.text ?? ''),
            clearFirst: args.clearFirst !== false,
            pressEnter: Boolean(args.pressEnter)
          });
          this.schedulePostActionScreenFrame(260);
          break;
        }

        case 'scroll_screen': {
          result = await atlasPointer.scroll({
            direction: String(args.direction || 'down'),
            amount: typeof args.amount === 'number' ? args.amount : 320,
            target: args.target ? String(args.target) : undefined,
            ref: typeof args.ref === 'number' ? args.ref : undefined
          });
          this.schedulePostActionScreenFrame(260);
          break;
        }

        case 'drag_and_drop': {
          result = await atlasPointer.drag({
            fromTarget: args.fromTarget ? String(args.fromTarget) : undefined,
            fromRef: typeof args.fromRef === 'number' ? args.fromRef : undefined,
            fromX: typeof args.fromX === 'number' ? args.fromX : undefined,
            fromY: typeof args.fromY === 'number' ? args.fromY : undefined,
            toTarget: args.toTarget ? String(args.toTarget) : undefined,
            toRef: typeof args.toRef === 'number' ? args.toRef : undefined,
            toX: typeof args.toX === 'number' ? args.toX : undefined,
            toY: typeof args.toY === 'number' ? args.toY : undefined
          });
          this.schedulePostActionScreenFrame(260);
          break;
        }

        case 'press_key': {
          result = atlasPointer.pressKey(
            String(args.key || 'Enter'),
            {
              ctrlKey: Boolean(args.ctrlKey),
              shiftKey: Boolean(args.shiftKey),
              altKey: Boolean(args.altKey)
            },
            typeof args.holdMs === 'number' ? args.holdMs : undefined
          );
          this.schedulePostActionScreenFrame(260);
          break;
        }

        case 'press_key_sequence': {
          const keys = Array.isArray(args.keys) ? args.keys.map(k => String(k)) : [];
          const delayMs = typeof args.delayMs === 'number' && args.delayMs > 0 ? args.delayMs : 120;
          const holdMs = typeof args.holdMs === 'number' && args.holdMs >= 0 ? args.holdMs : undefined;
          result = await atlasPointer.pressKeySequence(keys, delayMs, holdMs);
          this.schedulePostActionScreenFrame(260);
          break;
        }

        case 'key_down': {
          result = atlasPointer.keyDown(String(args.key || ''), {
            ctrlKey: Boolean(args.ctrlKey),
            shiftKey: Boolean(args.shiftKey),
            altKey: Boolean(args.altKey)
          });
          break;
        }

        case 'key_up': {
          result = atlasPointer.keyUp(String(args.key || ''), {
            ctrlKey: Boolean(args.ctrlKey),
            shiftKey: Boolean(args.shiftKey),
            altKey: Boolean(args.altKey)
          });
          break;
        }

        case 'end_voice_session': {
          this.triggerGoodbyeShutdown('tool');
          result = { success: true, status: 'ending_after_farewell' };
          break;
        }

        default:
          result = { success: false, error: `Unknown tool: ${name}` };
      }
      if (['open_app', 'close_tab', 'close_app', 'switch_app', 'manage_window', 'switch_launcher', 'change_theme', 'open_settings'].includes(name)) {
        this.schedulePostActionScreenFrame(320);
      }
      });
    } catch (toolErr: any) {
      result = { success: false, error: toolErr?.message || String(toolErr) };
    }

    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({
          type: 'tool_response',
          callId,
          name,
          response: result
        }));
      } catch {}
    }
  }

  private resampleTo16kHz(samples: Float32Array, fromRate: number): Float32Array {
    if (!fromRate || fromRate === 16000) return samples;
    const ratio = fromRate / 16000;
    const outLength = Math.max(1, Math.round(samples.length / ratio));
    const output = new Float32Array(outLength);
    for (let i = 0; i < outLength; i++) {
      const srcIdx = i * ratio;
      const idx0 = Math.floor(srcIdx);
      const idx1 = Math.min(samples.length - 1, idx0 + 1);
      const frac = srcIdx - idx0;
      output[i] = samples[idx0] * (1 - frac) + samples[idx1] * frac;
    }
    return output;
  }

  private floatToPcm16Base64(floats: Float32Array): string {
    const buffer = new ArrayBuffer(floats.length * 2);
    const view = new DataView(buffer);
    let offset = 0;
    for (let i = 0; i < floats.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, floats[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const chunk = 8192;
    for (let i = 0; i < bytes.length; i += chunk) {
      binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
    }
    return btoa(binary);
  }

  private playPcm16Chunk(base64Pcm: string) {
    if (!this.outputAudioCtx || this.outputAudioCtx.state === 'closed') return;

    if (this.outputAudioCtx.state === 'suspended') {
      this.outputAudioCtx.resume().catch(() => {});
    }

    try {
      const binary = atob(base64Pcm);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      const numSamples = Math.floor(bytes.length / 2);
      if (numSamples <= 0) return;
      const floatSamples = new Float32Array(numSamples);
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

      for (let i = 0; i < numSamples; i++) {
        const int16 = view.getInt16(i * 2, true);
        floatSamples[i] = int16 / 32768.0;
      }

      const audioBuffer = this.outputAudioCtx.createBuffer(1, numSamples, 24000);
      audioBuffer.getChannelData(0).set(floatSamples);

      const source = this.outputAudioCtx.createBufferSource();
      source.buffer = audioBuffer;
      if (this.outputGain) {
        source.connect(this.outputGain);
      } else {
        source.connect(this.outputAudioCtx.destination);
      }

      const curTime = this.outputAudioCtx.currentTime;
      const startTime = Math.max(curTime, this.nextScheduledTime);
      source.start(startTime);
      this.nextScheduledTime = startTime + audioBuffer.duration;

      // New goodbye audio arriving: cancel any premature idle check so playback completes first
      if (this.pendingGoodbyeEnd && this.goodbyeCheckTimer) {
        clearTimeout(this.goodbyeCheckTimer);
        this.goodbyeCheckTimer = null;
      }

      this.activeSources.push(source);
      source.onended = () => {
        const idx = this.activeSources.indexOf(source);
        if (idx !== -1) this.activeSources.splice(idx, 1);
        if (this.activeSources.length === 0) {
          if (this.state === 'speaking') {
            this.state = 'connected';
            this.updateStatusDot();
          }
          if (this.pendingGoodbyeEnd) {
            this.tryFinishGoodbye(400);
          }
        }
      };

      if (this.state !== 'speaking') {
        this.state = 'speaking';
        this.updateStatusDot();
      }
    } catch (decodeErr) {
      console.warn('[ATLAS VOICE] Audio decode error:', decodeErr);
    }
  }

  private stopAllAudioPlayback() {
    this.activeSources.forEach(s => {
      try { s.stop(); s.disconnect(); } catch {}
    });
    this.activeSources = [];
    if (this.outputAudioCtx) {
      this.nextScheduledTime = this.outputAudioCtx.currentTime;
    }
  }

  private updateStatusDot() {
    const dot = document.querySelector('#atlas-voice-oval span.rounded-full') as HTMLElement | null;
    if (dot) {
      if (this.state === 'speaking') {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-cyan-400 shadow-[0_0_8px_#22d3ee] animate-pulse';
      } else if (this.state === 'listening') {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399] animate-pulse';
      } else if (this.state === 'connecting') {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping';
      } else {
        dot.className = 'w-2.5 h-2.5 rounded-full bg-emerald-400';
      }
    }

    // Windows 11 Taskbar Atlas Voice Waves Box & Indicator
    const win11Dot = document.getElementById('win11-voice-status-dot');
    const win11Btn = document.getElementById('win11-voice-taskbar-btn');
    const win11OffLabel = document.getElementById('win11-voice-off-label');
    const win11MuteBtn = document.getElementById('win11-voice-mute-btn');
    const enabled = this.systemEnabled;
    const isActive = this.isVoiceActive();

    if (win11Dot) {
      if (!enabled) {
        win11Dot.className = 'w-2 h-2 rounded-full bg-slate-500 opacity-75';
        win11Dot.style.backgroundColor = '';
      } else if (this.state === 'speaking') {
        win11Dot.className = 'w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_6px_#22d3ee] animate-pulse opacity-100';
        win11Dot.style.backgroundColor = '';
      } else if (this.state === 'listening') {
        win11Dot.className = 'w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_6px_#34d399] animate-pulse opacity-100';
        win11Dot.style.backgroundColor = '';
      } else if (this.state === 'connecting') {
        win11Dot.className = 'w-2 h-2 rounded-full bg-amber-400 animate-ping opacity-100';
        win11Dot.style.backgroundColor = '';
      } else {
        win11Dot.className = 'w-2 h-2 rounded-full opacity-80';
        win11Dot.style.backgroundColor = 'var(--mash-accent)';
      }
    }
    if (win11OffLabel) {
      win11OffLabel.classList.toggle('hidden', enabled);
    }
    if (win11Btn) {
      win11Btn.classList.toggle('opacity-55', !enabled);
      win11Btn.title = !enabled
        ? 'Atlas AI Voice is Off (Click to Turn On)'
        : isActive
          ? 'Atlas AI Voice Active (Click to End • Right-click to Turn Off)'
          : 'Atlas AI Voice Waves (Click to Start • Right-click to Turn Off)';
      if (enabled && (this.state === 'connected' || this.state === 'speaking' || this.state === 'listening')) {
        win11Btn.classList.add('ring-2', 'ring-cyan-400/70');
      } else {
        win11Btn.classList.remove('ring-2', 'ring-cyan-400/70');
      }
    }
    if (win11MuteBtn) {
      win11MuteBtn.classList.toggle('hidden', !enabled || !isActive);
      win11MuteBtn.innerHTML = `<i data-lucide="${this.isMuted ? 'mic-off' : 'mic'}" class="w-3.5 h-3.5"></i>`;
      win11MuteBtn.className = `${!enabled || !isActive ? 'hidden ' : ''}h-8 w-8 rounded-lg border flex items-center justify-center transition cursor-pointer ${
        this.isMuted ? 'bg-rose-500/25 border-rose-400/50 text-rose-300' : 'bg-white/10 hover:bg-white/20 border-white/15 text-slate-200'
      }`;
      win11MuteBtn.title = this.isMuted ? 'Unmute Microphone' : 'Mute Microphone';
      refreshIcons(win11MuteBtn);
    }

    // macOS Top Bar Atlas Voice Waves Box & Indicator
    const macosDot = document.getElementById('macos-voice-status-dot');
    const macosBtn = document.getElementById('macos-voice-topbar-btn');
    const macosOffLabel = document.getElementById('macos-voice-off-label');
    const macosMuteBtn = document.getElementById('macos-voice-mute-btn');
    if (macosDot) {
      if (!enabled) {
        macosDot.className = 'w-1.5 h-1.5 rounded-full bg-slate-500 opacity-75';
        macosDot.style.backgroundColor = '';
      } else if (this.state === 'speaking') {
        macosDot.className = 'w-1.5 h-1.5 rounded-full bg-cyan-400 shadow-[0_0_4px_#22d3ee] animate-pulse opacity-100';
        macosDot.style.backgroundColor = '';
      } else if (this.state === 'listening') {
        macosDot.className = 'w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_4px_#34d399] animate-pulse opacity-100';
        macosDot.style.backgroundColor = '';
      } else if (this.state === 'connecting') {
        macosDot.className = 'w-1.5 h-1.5 rounded-full bg-amber-400 animate-ping opacity-100';
        macosDot.style.backgroundColor = '';
      } else {
        macosDot.className = 'w-1.5 h-1.5 rounded-full opacity-80';
        macosDot.style.backgroundColor = 'var(--mash-accent)';
      }
    }
    if (macosOffLabel) {
      macosOffLabel.classList.toggle('hidden', enabled);
    }
    if (macosBtn) {
      macosBtn.classList.toggle('opacity-55', !enabled);
      macosBtn.title = !enabled
        ? 'Atlas AI Voice is Off (Click to Turn On)'
        : isActive
          ? 'Atlas AI Voice Active (Click to End • Right-click to Turn Off)'
          : 'Atlas AI Voice Waves (Click to Start • Right-click to Turn Off)';
      if (enabled && (this.state === 'connected' || this.state === 'speaking' || this.state === 'listening')) {
        macosBtn.classList.add('ring-1', 'ring-cyan-400/70');
      } else {
        macosBtn.classList.remove('ring-1', 'ring-cyan-400/70');
      }
    }
    if (macosMuteBtn) {
      macosMuteBtn.classList.toggle('hidden', !enabled || !isActive);
      macosMuteBtn.innerHTML = `<i data-lucide="${this.isMuted ? 'mic-off' : 'mic'}" class="w-3 h-3"></i>`;
      macosMuteBtn.className = `${!enabled || !isActive ? 'hidden ' : ''}h-5 w-5 rounded-md border flex items-center justify-center transition cursor-pointer ${
        this.isMuted ? 'bg-rose-500/25 border-rose-400/50 text-rose-300' : 'bg-white/10 hover:bg-white/20 border-white/15 text-slate-200'
      }`;
      macosMuteBtn.title = this.isMuted ? 'Unmute Microphone' : 'Mute Microphone';
      refreshIcons(macosMuteBtn);
    }

    this.syncSystemToggleUI();
  }

  public syncSystemToggleUI() {
    const installed = this.isAtlasInstalled();
    const enabled = this.systemEnabled;

    // Hide all launcher voice wrappers when ATLAS AI is not installed
    const win11Wrap = document.getElementById('win11-voice-taskbar-wrap');
    if (win11Wrap) win11Wrap.classList.toggle('hidden', !installed);
    const macosWrap = document.getElementById('macos-voice-topbar-wrap');
    if (macosWrap) macosWrap.classList.toggle('hidden', !installed);
    const win11Btn = document.getElementById('win11-voice-taskbar-btn');
    if (win11Btn && !installed) win11Btn.classList.add('hidden');
    else if (win11Btn && installed) win11Btn.classList.remove('hidden');
    const win11MuteBtn = document.getElementById('win11-voice-mute-btn');
    if (win11MuteBtn && !installed) win11MuteBtn.classList.add('hidden');
    const macosBtn = document.getElementById('macos-voice-topbar-btn');
    if (macosBtn && !installed) macosBtn.classList.add('hidden');
    else if (macosBtn && installed) macosBtn.classList.remove('hidden');
    const macosMuteBtn = document.getElementById('macos-voice-mute-btn');
    if (macosMuteBtn && !installed) macosMuteBtn.classList.add('hidden');

    // macOS Control Center toggle
    const macSwitch = document.getElementById('macos-cc-voice-switch');
    const macCard = document.getElementById('macos-cc-voice-card');
    const macStateEl = document.getElementById('macos-cc-voice-state');
    if (macCard) {
      macCard.classList.toggle('hidden', !installed);
      macCard.classList.toggle('border-sky-400/35', enabled);
      macCard.classList.toggle('border-white/10', !enabled);
    }
    if (macSwitch) {
      macSwitch.textContent = enabled ? 'On' : 'Off';
      macSwitch.className = `px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition ${
        enabled ? 'bg-blue-600 text-white' : 'bg-white/15 text-slate-300'
      }`;
    }
    if (macStateEl) {
      macStateEl.textContent = !enabled
        ? 'Turned Off'
        : this.isVoiceActive()
          ? 'Live Session Active'
          : 'Ready in Top Taskbar';
    }

    // Windows 11 Action Center toggle
    const winCard = document.getElementById('win11-ac-voice-card');
    const winSwitch = document.getElementById('win11-ac-voice-switch');
    const winStateEl = document.getElementById('win11-ac-voice-state');
    if (winCard) {
      winCard.classList.toggle('hidden', !installed);
    }
    if (winSwitch) {
      winSwitch.textContent = enabled ? 'On' : 'Off';
      winSwitch.className = `px-2.5 py-0.5 rounded-full text-[10px] font-bold cursor-pointer transition ${
        enabled ? 'bg-blue-600 text-white' : 'bg-white/15 text-slate-300'
      }`;
    }
    if (winStateEl) {
      winStateEl.textContent = !enabled
        ? 'Turned Off'
        : this.isVoiceActive()
          ? 'Live Session Active'
          : 'Ready on Taskbar';
    }

    // MashOS Quick Settings toggle
    const qsBtn = document.getElementById('qs-atlas-voice-toggle');
    const qsBadge = document.getElementById('qs-atlas-voice-badge');
    if (qsBtn) {
      qsBtn.classList.toggle('hidden', !installed);
      qsBtn.classList.toggle('bg-blue-600/20', enabled);
      qsBtn.classList.toggle('border-blue-400/40', enabled);
    }
    if (qsBadge) {
      qsBadge.textContent = enabled ? 'On' : 'Off';
      qsBadge.className = `px-2 py-0.5 rounded-full text-[10px] font-bold ${
        enabled ? 'bg-blue-600 text-white' : 'bg-white/15 text-gray-300'
      }`;
    }

    // Settings App toggle
    const setRow = document.getElementById('set-atlas-voice-row');
    if (setRow) setRow.classList.toggle('hidden', !installed);
    const setToggle = document.getElementById('set-atlas-voice-toggle') as HTMLInputElement | null;
    if (setToggle) setToggle.checked = enabled;
  }

  public refreshLauncherWaves() {
    if (!this.launcherWaveListenersBound && typeof window !== 'undefined') {
      this.launcherWaveListenersBound = true;
      window.addEventListener('mashos_theme_builder_changed', () => this.applyLauncherThemeColors());
      window.addEventListener('mashos_launcher_changed', () => {
        this.ensureDockVoiceButton();
        this.refreshLauncherWaves();
      });
      window.addEventListener('mashos_cloud_prefs_synced', () => {
        if (!isVmSandboxMode()) {
          const cloudPref = userCloudSync.getPreferences().atlasVoiceEnabled;
          if (typeof cloudPref === 'boolean' && cloudPref !== this.systemEnabled) {
            this.setSystemEnabled(cloudPref, { notify: false, syncCloud: false });
          }
        }
      });
      window.addEventListener('mashos_user_changed', () => {
        this.loadSystemEnabledState();
        this.syncInstalledState();
      });
      window.addEventListener('mashos_market_changed', () => {
        this.syncInstalledState();
      });
    }
    this.applyLauncherThemeColors();
    this.ensureLauncherWaveLoop();
  }

  private applyLauncherThemeColors() {
    const win11Btn = document.getElementById('win11-voice-taskbar-btn');
    if (win11Btn) {
      win11Btn.style.borderColor = this.systemEnabled ? 'rgba(var(--mash-accent-rgb), 0.45)' : 'rgba(148, 163, 184, 0.30)';
      win11Btn.style.background = this.systemEnabled
        ? 'linear-gradient(135deg, rgba(var(--mash-accent-rgb), 0.22), rgba(15, 23, 42, 0.72))'
        : 'rgba(15, 23, 42, 0.55)';
      win11Btn.style.color = this.systemEnabled ? 'var(--mash-accent)' : '#94a3b8';
    }
    const macosBtn = document.getElementById('macos-voice-topbar-btn');
    if (macosBtn) {
      macosBtn.style.borderColor = this.systemEnabled ? 'rgba(var(--mash-accent-rgb), 0.45)' : 'rgba(148, 163, 184, 0.30)';
      macosBtn.style.background = this.systemEnabled
        ? 'linear-gradient(135deg, rgba(var(--mash-accent-rgb), 0.24), rgba(15, 23, 42, 0.72))'
        : 'rgba(15, 23, 42, 0.55)';
      macosBtn.style.color = this.systemEnabled ? 'var(--mash-accent)' : '#94a3b8';
    }
    this.updateStatusDot();
  }

  private ensureLauncherWaveLoop() {
    if (!this.isAtlasInstalled()) {
      if (this.launcherWaveFrameId) {
        cancelAnimationFrame(this.launcherWaveFrameId);
        this.launcherWaveFrameId = null;
      }
      return;
    }
    const hasWin11 = !!document.getElementById('win11-voice-waves-canvas');
    const hasMacos = !!document.getElementById('macos-voice-waves-canvas');
    if (!hasWin11 && !hasMacos) {
      if (this.launcherWaveFrameId) {
        cancelAnimationFrame(this.launcherWaveFrameId);
        this.launcherWaveFrameId = null;
      }
      return;
    }

    // When turned OFF, draw one flat static baseline frame and pause the animation loop
    if (!this.systemEnabled) {
      if (this.launcherWaveFrameId) {
        cancelAnimationFrame(this.launcherWaveFrameId);
        this.launcherWaveFrameId = null;
      }
      const wCanvas = document.getElementById('win11-voice-waves-canvas') as HTMLCanvasElement | null;
      const mCanvas = document.getElementById('macos-voice-waves-canvas') as HTMLCanvasElement | null;
      if (wCanvas) this.drawLauncherWaveBox(wCanvas, 9);
      if (mCanvas) this.drawLauncherWaveBox(mCanvas, 7);
      return;
    }

    if (this.launcherWaveFrameId) return;

    const tick = () => {
      const wCanvas = document.getElementById('win11-voice-waves-canvas') as HTMLCanvasElement | null;
      const mCanvas = document.getElementById('macos-voice-waves-canvas') as HTMLCanvasElement | null;
      if (!this.systemEnabled || (!wCanvas && !mCanvas)) {
        this.launcherWaveFrameId = null;
        return;
      }
      if (wCanvas) this.drawLauncherWaveBox(wCanvas, 9);
      if (mCanvas) this.drawLauncherWaveBox(mCanvas, 7);
      this.launcherWaveFrameId = requestAnimationFrame(tick);
    };
    this.launcherWaveFrameId = requestAnimationFrame(tick);
  }

  private sampleVoiceAmplitudes(): { micAmp: number; outAmp: number } {
    let micAmp = 0;
    let outAmp = 0;
    if (this.micAnalyser && !this.isMuted) {
      const data = new Uint8Array(this.micAnalyser.frequencyBinCount);
      this.micAnalyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      micAmp = sum / (data.length * 255);
    }
    if (this.outputAnalyser && this.state === 'speaking') {
      const data = new Uint8Array(this.outputAnalyser.frequencyBinCount);
      this.outputAnalyser.getByteFrequencyData(data);
      let sum = 0;
      for (let i = 0; i < data.length; i++) sum += data[i];
      outAmp = sum / (data.length * 255);
    }
    return { micAmp, outAmp };
  }

  private drawLauncherWaveBox(canvas: HTMLCanvasElement, waveLayers: number) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const midY = h / 2;
    ctx.clearRect(0, 0, w, h);

    if (!this.systemEnabled) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1.6;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(2, midY);
      ctx.lineTo(w - 2, midY);
      ctx.stroke();
      return;
    }

    const styles = getComputedStyle(document.documentElement);
    const accentHex = (styles.getPropertyValue('--mash-accent') || '#3b82f6').trim() || '#3b82f6';
    const accentRgb = (styles.getPropertyValue('--mash-accent-rgb') || '59, 130, 246').trim() || '59, 130, 246';

    const { micAmp, outAmp } = this.sampleVoiceAmplitudes();
    const isActive = this.isVoiceActive();
    const energy = isActive
      ? Math.max(0.45, Math.min(1, Math.max(micAmp * 2.1, outAmp * 2.4) + 0.35))
      : 0.36;
    const t = Date.now() * (isActive ? 0.0095 : 0.0036);
    const layerCount = waveLayers >= 8 ? 3 : 2;

    for (let layer = 0; layer < layerCount; layer++) {
      const grad = ctx.createLinearGradient(0, 0, w, 0);
      const alpha = layer === 0 ? 0.98 : layer === 1 ? 0.62 : 0.36;
      if (this.state === 'speaking') {
        grad.addColorStop(0, `rgba(34, 211, 238, ${alpha * 0.45})`);
        grad.addColorStop(0.5, `rgba(34, 211, 238, ${alpha})`);
        grad.addColorStop(1, accentHex);
      } else if (this.state === 'listening') {
        grad.addColorStop(0, `rgba(52, 211, 153, ${alpha * 0.45})`);
        grad.addColorStop(0.5, `rgba(52, 211, 153, ${alpha})`);
        grad.addColorStop(1, accentHex);
      } else {
        grad.addColorStop(0, `rgba(${accentRgb}, ${alpha * 0.4})`);
        grad.addColorStop(0.5, `rgba(${accentRgb}, ${alpha})`);
        grad.addColorStop(1, `rgba(${accentRgb}, ${alpha * 0.4})`);
      }

      ctx.strokeStyle = grad;
      ctx.lineWidth = layer === 0 ? 2 : 1.35;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();

      const cycles = 2.4 + layer * 0.7;
      const speedDir = layer % 2 === 0 ? 1 : -0.85;
      const maxAmp = (midY - 2.2) * energy * (1 - layer * 0.22);

      for (let x = 0; x <= w; x += 2) {
        const u = x / w;
        const taper = Math.pow(Math.sin(u * Math.PI), 0.75);
        const y = midY + Math.sin(u * Math.PI * 2 * cycles - t * speedDir + layer * 1.1) * maxAmp * taper;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  private startWaveAnimation() {
    if (this.animFrameId) cancelAnimationFrame(this.animFrameId);

    const render = () => {
      this.drawWaveform();
      this.animFrameId = requestAnimationFrame(render);
    };
    this.animFrameId = requestAnimationFrame(render);
  }

  private stopWaveAnimation() {
    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }
  }

  private drawWaveform() {
    const canvas = document.getElementById('atlas-voice-canvas') as HTMLCanvasElement | null;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const { micAmp, outAmp } = this.sampleVoiceAmplitudes();
    const t = Date.now() * 0.005;
    const activeAmp = Math.max(micAmp * 1.5, outAmp * 1.8);
    const baseAmp = Math.max(0.15, activeAmp);

    const gradient = ctx.createLinearGradient(0, 0, 0, h);
    if (this.state === 'speaking') {
      gradient.addColorStop(0, '#22d3ee');
      gradient.addColorStop(0.5, '#6366f1');
      gradient.addColorStop(1, '#a855f7');
    } else if (this.state === 'listening') {
      gradient.addColorStop(0, '#34d399');
      gradient.addColorStop(0.5, '#3b82f6');
      gradient.addColorStop(1, '#22d3ee');
    } else {
      gradient.addColorStop(0, '#38bdf8');
      gradient.addColorStop(1, '#818cf8');
    }

    ctx.strokeStyle = gradient;
    ctx.lineWidth = 2.0;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    const midX = w / 2;
    for (let y = 0; y <= h; y += 2) {
      const normY = (y / h) * Math.PI * 4;
      const sinVal = Math.sin(normY + t * 4) * Math.cos(normY * 0.5 - t * 2);
      const x = midX + sinVal * (midX - 3) * baseAmp;
      if (y === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

export const atlasVoice = new AtlasVoiceController();
(window as any).AtlasVoice = atlasVoice;
