// MashOS Central Sound System & Audio Bus
// Controls global system volume, Web Audio API sound effects synthesis, and media playback
import { CLOUD_PREFS_EVENT, userCloudSync } from './userCloudSync.ts';
import { appChangeTracker } from './appChangeTracker.ts';

export interface Track {
  id: string;
  title: string;
  artist: string;
  duration: number; // in seconds
  genre: string;
  coverUrl: string;
  audioUrl?: string;
  isSynthesized?: boolean;
}

class SoundSystem {
  private masterVolume: number = 0.75; // 0.0 to 1.0
  private isMuted: boolean = false;
  private soundEffectsEnabled: boolean = true;
  private audioCtx: AudioContext | null = null;
  private currentTrackIndex: number = 0;
  private isPlaying: boolean = false;
  private currentTime: number = 0;
  private playTimer: any = null;
  private listeners: Set<() => void> = new Set();
  private synthGainNode: GainNode | null = null;
  private synthOscillator: OscillatorNode | null = null;
  private lastClickAt: number = 0;
  private onPrefsChangeCallback: (() => void) | null = null;

  public readonly playlist: Track[] = [
    {
      id: 'track-1',
      title: 'Neon Drift (Lo-Fi Study)',
      artist: 'MashOS Sound Lab',
      duration: 184,
      genre: 'Chillhop / Ambient',
      coverUrl: 'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?q=80&w=300&auto=format&fit=crop',
      isSynthesized: true
    },
    {
      id: 'track-2',
      title: 'Midnight Terminal Horizon',
      artist: 'Aether Codecs',
      duration: 215,
      genre: 'Synthwave / Downtempo',
      coverUrl: 'https://images.unsplash.com/photo-1508739773434-c26b3d09e071?q=80&w=300&auto=format&fit=crop',
      isSynthesized: true
    },
    {
      id: 'track-3',
      title: 'Subsurface Neural Echoes',
      artist: 'Quantum Pulse',
      duration: 168,
      genre: 'Deep Ambient',
      coverUrl: 'https://images.unsplash.com/photo-1511671782779-c97d3d27a1d4?q=80&w=300&auto=format&fit=crop',
      isSynthesized: true
    },
    {
      id: 'track-4',
      title: 'Solar Winds & Silicon Valleys',
      artist: 'Mash Core Ensemble',
      duration: 242,
      genre: 'Space Ambient',
      coverUrl: 'https://images.unsplash.com/photo-1519681393784-d120267933ba?q=80&w=300&auto=format&fit=crop',
      isSynthesized: true
    }
  ];

  constructor() {
    // Audio settings live in memory during guest sessions and synchronize via Firestore when signed in.
    const initial = userCloudSync.getPreferences();
    this.applySyncedAudioPrefs({
      volume: initial.soundVolume,
      muted: initial.soundMuted,
      sfxEnabled: initial.soundEffectsEnabled
    });
    if (typeof window !== 'undefined') {
      window.addEventListener(CLOUD_PREFS_EVENT, () => {
        const p = userCloudSync.getPreferences();
        this.applySyncedAudioPrefs({
          volume: p.soundVolume,
          muted: p.soundMuted,
          sfxEnabled: p.soundEffectsEnabled
        });
      });
    }
  }

  public setOnPrefsChange(cb: () => void) {
    this.onPrefsChangeCallback = cb;
  }

  public applySyncedAudioPrefs(prefs: { volume?: number; muted?: boolean; sfxEnabled?: boolean }) {
    let changed = false;
    if (typeof prefs.volume === 'number' && Number.isFinite(prefs.volume)) {
      const clamped = Math.max(0, Math.min(1, prefs.volume));
      if (clamped !== this.masterVolume) {
        this.masterVolume = clamped;
        changed = true;
      }
    }
    if (typeof prefs.muted === 'boolean' && prefs.muted !== this.isMuted) {
      this.isMuted = prefs.muted;
      changed = true;
    }
    if (typeof prefs.sfxEnabled === 'boolean' && prefs.sfxEnabled !== this.soundEffectsEnabled) {
      this.soundEffectsEnabled = prefs.sfxEnabled;
      changed = true;
    }
    if (changed) {
      if (this.synthGainNode && this.audioCtx) {
        this.synthGainNode.gain.setValueAtTime(this.getEffectiveGain(), this.audioCtx.currentTime);
      }
      this.notify();
    }
  }

  public getAudioPrefsSnapshot() {
    return {
      soundVolume: Number(this.masterVolume.toFixed(2)),
      soundMuted: this.isMuted,
      soundEffectsEnabled: this.soundEffectsEnabled
    };
  }

  private ensureAudioContext(): AudioContext | null {
    if (!this.audioCtx) {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (AudioContextClass) {
        this.audioCtx = new AudioContextClass();
      }
    }
    if (this.audioCtx && this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume().catch(() => {});
    }
    return this.audioCtx;
  }

  private canPlaySfx(): boolean {
    return this.soundEffectsEnabled && !this.isMuted && this.masterVolume > 0.005;
  }

  public getVolume(): number {
    return this.isMuted ? 0 : this.masterVolume;
  }

  public getRawVolume(): number {
    return this.masterVolume;
  }

  public isMutedState(): boolean {
    return this.isMuted;
  }

  public setMuted(muted: boolean) {
    if (appChangeTracker.getActiveApp()) {
      appChangeTracker.recordPrefMutation('soundMuted', this.isMuted);
    } else {
      appChangeTracker.clearPrefKeyAcrossApps('soundMuted');
    }
    this.isMuted = !!muted;
    if (this.synthGainNode && this.audioCtx) {
      this.synthGainNode.gain.setValueAtTime(this.getEffectiveGain(), this.audioCtx.currentTime);
    }
    this.notify();
    this.emitPrefsChanged();
  }

  public isSoundEffectsEnabled(): boolean {
    return this.soundEffectsEnabled;
  }

  public setSoundEffectsEnabled(enabled: boolean) {
    if (appChangeTracker.getActiveApp()) {
      appChangeTracker.recordPrefMutation('soundEffectsEnabled', this.soundEffectsEnabled);
    } else {
      appChangeTracker.clearPrefKeyAcrossApps('soundEffectsEnabled');
    }
    this.soundEffectsEnabled = !!enabled;
    this.notify();
    this.emitPrefsChanged();
  }

  public setVolume(vol: number, silentSync: boolean = false) {
    if (!silentSync) {
      if (appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('soundVolume', this.masterVolume);
      } else {
        appChangeTracker.clearPrefKeyAcrossApps('soundVolume');
      }
    }
    this.masterVolume = Math.max(0, Math.min(1, vol));
    if (this.masterVolume > 0 && this.isMuted) {
      if (!silentSync && appChangeTracker.getActiveApp()) {
        appChangeTracker.recordPrefMutation('soundMuted', true);
      }
      this.isMuted = false;
    }
    if (this.synthGainNode && this.audioCtx) {
      this.synthGainNode.gain.setValueAtTime(this.getEffectiveGain(), this.audioCtx.currentTime);
    }
    this.notify();
    if (!silentSync) {
      this.emitPrefsChanged();
    }
  }

  public toggleMute() {
    if (appChangeTracker.getActiveApp()) {
      appChangeTracker.recordPrefMutation('soundMuted', this.isMuted);
    } else {
      appChangeTracker.clearPrefKeyAcrossApps('soundMuted');
    }
    this.isMuted = !this.isMuted;
    if (this.synthGainNode && this.audioCtx) {
      this.synthGainNode.gain.setValueAtTime(this.getEffectiveGain(), this.audioCtx.currentTime);
    }
    this.notify();
    this.emitPrefsChanged();
  }

  private emitPrefsChanged() {
    const snap = this.getAudioPrefsSnapshot();
    userCloudSync.updatePreferences(snap, true);
    if (this.onPrefsChangeCallback) {
      try { this.onPrefsChangeCallback(); } catch { /* ignore */ }
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mashos_audio_prefs_changed', {
        detail: snap
      }));
    }
  }

  private getEffectiveGain(): number {
    if (this.isMuted) return 0;
    return this.masterVolume * 0.15; // gentle ambient background volume
  }

  // System UI Audio Effects synthesized on the fly via Web Audio API
  public playClickSound() {
    try {
      const nowMs = Date.now();
      if (nowMs - this.lastClickAt < 45) return;
      this.lastClickAt = nowMs;

      if (!this.canPlaySfx()) return;
      const ctx = this.ensureAudioContext();
      if (!ctx) return;

      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(920, t);
      osc.frequency.exponentialRampToValueAtTime(440, t + 0.042);

      gain.gain.setValueAtTime(this.masterVolume * 0.075, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.045);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.05);
    } catch {
      // Audio context might be restricted before first user gesture
    }
  }

  public playOpenSound() {
    try {
      if (!this.canPlaySfx()) return;
      const ctx = this.ensureAudioContext();
      if (!ctx) return;

      const t = ctx.currentTime;
      const notes = [523.25, 783.99]; // C5 -> G5
      notes.forEach((freq, idx) => {
        const start = t + idx * 0.055;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, start);
        gain.gain.setValueAtTime(0.0001, start);
        gain.gain.linearRampToValueAtTime(this.masterVolume * 0.07, start + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(start);
        osc.stop(start + 0.15);
      });
    } catch {
      // Ignore
    }
  }

  public playCloseSound() {
    try {
      if (!this.canPlaySfx()) return;
      const ctx = this.ensureAudioContext();
      if (!ctx) return;

      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(392.0, t); // G4
      osc.frequency.exponentialRampToValueAtTime(246.94, t + 0.11); // B3

      gain.gain.setValueAtTime(this.masterVolume * 0.075, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.12);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    } catch {
      // Ignore
    }
  }

  public playMinimizeSound() {
    try {
      if (!this.canPlaySfx()) return;
      const ctx = this.ensureAudioContext();
      if (!ctx) return;

      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const subOsc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(560, t);
      osc.frequency.exponentialRampToValueAtTime(205, t + 0.14);

      subOsc.type = 'triangle';
      subOsc.frequency.setValueAtTime(280, t);
      subOsc.frequency.exponentialRampToValueAtTime(110, t + 0.14);

      gain.gain.setValueAtTime(this.masterVolume * 0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.15);

      osc.connect(gain);
      subOsc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(t);
      subOsc.start(t);
      osc.stop(t + 0.16);
      subOsc.stop(t + 0.16);
    } catch {
      // Ignore
    }
  }

  public playRestoreSound() {
    try {
      if (!this.canPlaySfx()) return;
      const ctx = this.ensureAudioContext();
      if (!ctx) return;

      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(235, t);
      osc.frequency.exponentialRampToValueAtTime(560, t + 0.135);

      gain.gain.setValueAtTime(this.masterVolume * 0.08, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.145);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.155);
    } catch {
      // Ignore
    }
  }

  public playErrorSound() {
    try {
      if (!this.canPlaySfx()) return;
      const ctx = this.ensureAudioContext();
      if (!ctx) return;

      const t = ctx.currentTime;
      const pulse = (offset: number, fStart: number, fEnd: number, dur: number) => {
        const start = t + offset;
        const osc1 = ctx.createOscillator();
        const osc2 = ctx.createOscillator();
        const gain = ctx.createGain();

        osc1.type = 'triangle';
        osc1.frequency.setValueAtTime(fStart, start);
        osc1.frequency.exponentialRampToValueAtTime(fEnd, start + dur);

        osc2.type = 'sawtooth';
        osc2.frequency.setValueAtTime(fStart * 0.96, start);
        osc2.frequency.exponentialRampToValueAtTime(fEnd * 0.94, start + dur);

        gain.gain.setValueAtTime(this.masterVolume * 0.085, start);
        gain.gain.exponentialRampToValueAtTime(0.0008, start + dur);

        osc1.connect(gain);
        osc2.connect(gain);
        gain.connect(ctx.destination);

        osc1.start(start);
        osc2.start(start);
        osc1.stop(start + dur + 0.01);
        osc2.stop(start + dur + 0.01);
      };

      pulse(0, 196, 152, 0.09);
      pulse(0.105, 165, 122, 0.14);
    } catch {
      // Ignore
    }
  }

  public playNotificationSound() {
    try {
      if (!this.canPlaySfx()) return;
      const ctx = this.ensureAudioContext();
      if (!ctx) return;

      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, t); // D5
      osc.frequency.setValueAtTime(880.0, t + 0.08); // A5

      gain.gain.setValueAtTime(this.masterVolume * 0.1, t);
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.34);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.35);
    } catch {
      // Ignore
    }
  }

  // Media Player Controls
  public getCurrentTrack(): Track {
    return this.playlist[this.currentTrackIndex];
  }

  public getPlaybackState() {
    return {
      isPlaying: this.isPlaying,
      currentTime: this.currentTime,
      duration: this.getCurrentTrack().duration,
      track: this.getCurrentTrack(),
      volume: this.masterVolume,
      isMuted: this.isMuted,
      soundEffectsEnabled: this.soundEffectsEnabled
    };
  }

  public playTrack(index?: number) {
    this.ensureAudioContext();
    if (index !== undefined && index >= 0 && index < this.playlist.length) {
      if (this.currentTrackIndex !== index) {
        this.currentTrackIndex = index;
        this.currentTime = 0;
      }
    }
    this.isPlaying = true;
    this.startAmbientSynth();
    this.startProgressTicker();
    this.notify();
  }

  public pauseTrack() {
    this.isPlaying = false;
    this.stopAmbientSynth();
    this.stopProgressTicker();
    this.notify();
  }

  public togglePlayPause() {
    if (this.isPlaying) {
      this.pauseTrack();
    } else {
      this.playTrack();
    }
  }

  // Convenience aliases for OS components and themes
  public play() {
    this.playTrack();
  }

  public pause() {
    this.pauseTrack();
  }

  public toggle() {
    this.togglePlayPause();
  }

  public togglePlay() {
    this.togglePlayPause();
  }

  public togglePlayback() {
    this.togglePlayPause();
  }

  public setMasterVolume(vol: number) {
    this.setVolume(vol);
  }

  public nextTrack() {
    this.currentTrackIndex = (this.currentTrackIndex + 1) % this.playlist.length;
    this.currentTime = 0;
    if (this.isPlaying) {
      this.stopAmbientSynth();
      this.startAmbientSynth();
    }
    this.notify();
  }

  public prevTrack() {
    if (this.currentTime > 5) {
      this.currentTime = 0;
    } else {
      this.currentTrackIndex = (this.currentTrackIndex - 1 + this.playlist.length) % this.playlist.length;
      this.currentTime = 0;
    }
    if (this.isPlaying) {
      this.stopAmbientSynth();
      this.startAmbientSynth();
    }
    this.notify();
  }

  public seek(seconds: number) {
    const dur = this.getCurrentTrack().duration;
    this.currentTime = Math.max(0, Math.min(dur, seconds));
    this.notify();
  }

  private startProgressTicker() {
    this.stopProgressTicker();
    this.playTimer = setInterval(() => {
      if (!this.isPlaying) {
        this.stopProgressTicker();
        return;
      }
      this.currentTime++;
      const dur = this.getCurrentTrack().duration;
      if (this.currentTime >= dur) {
        this.nextTrack();
      } else {
        this.notify();
      }
    }, 1000);
  }

  private stopProgressTicker() {
    if (this.playTimer) {
      clearInterval(this.playTimer);
      this.playTimer = null;
    }
  }

  // Generative soothing harmonic pad for lo-fi playback
  private startAmbientSynth() {
    try {
      this.stopAmbientSynth();
      const ctx = this.ensureAudioContext();
      if (!ctx || this.isMuted) return;

      const baseFreqs = [220, 261.63, 329.63, 392.0]; // Am7 chord
      const freq = baseFreqs[this.currentTrackIndex % baseFreqs.length];

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime);

      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.linearRampToValueAtTime(this.getEffectiveGain(), ctx.currentTime + 0.4);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();

      this.synthOscillator = osc;
      this.synthGainNode = gain;
    } catch (e) {
      console.warn('startAmbientSynth warning:', e);
    }
  }

  private stopAmbientSynth() {
    try {
      if (this.synthGainNode && this.audioCtx) {
        try {
          this.synthGainNode.gain.cancelScheduledValues(this.audioCtx.currentTime);
          this.synthGainNode.gain.setValueAtTime(0, this.audioCtx.currentTime);
        } catch { /* ignore */ }
      }
      if (this.synthOscillator) {
        try {
          this.synthOscillator.stop();
          this.synthOscillator.disconnect();
        } catch { /* ignore */ }
        this.synthOscillator = null;
      }
      if (this.synthGainNode) {
        try {
          this.synthGainNode.disconnect();
        } catch { /* ignore */ }
        this.synthGainNode = null;
      }
    } catch (e) {
      console.warn('stopAmbientSynth warning:', e);
    }
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notify() {
    this.listeners.forEach(cb => {
      try { cb(); } catch (e) { console.error('Sound listener error:', e); }
    });
  }
}

export const soundSystem = new SoundSystem();
(window as any).soundSystem = soundSystem;
