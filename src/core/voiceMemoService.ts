// MashOS Voice Memo Recording & Playback Service
// Powers both the Voice Memos app and the Taskbar Quick Controls Mini-Player
import { filesystem } from './filesystem.ts';
import { userCloudSync, CLOUD_APP_STATE_EVENT } from './userCloudSync.ts';
import { notifications } from './notifications.ts';

export interface VoiceMemoEntry {
  id: string;
  title: string;
  filePath: string;
  fileName: string;
  mimeType: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
}

class VoiceMemoService {
  private memos: VoiceMemoEntry[] = [];
  private listeners = new Set<() => void>();
  private mediaRecorder: MediaRecorder | null = null;
  private activeStream: MediaStream | null = null;
  private recordedChunks: Blob[] = [];
  private recordStartedAt = 0;
  private recordPausedAt = 0;
  private accumulatedPauseMs = 0;
  private recordTimer: any = null;
  private isRecording = false;
  private isPaused = false;
  private elapsedSec = 0;
  private analyser: AnalyserNode | null = null;
  private audioCtx: AudioContext | null = null;
  private freqData: Uint8Array | null = null;

  // Playback state
  private audioEl: HTMLAudioElement | null = null;
  private playingMemoId: string | null = null;
  private isPlaying = false;
  private currentTimeSec = 0;
  private durationSec = 0;
  private playbackRate = 1;
  private volume = 0.9;
  private activeBlobUrl: string | null = null;
  private loaded = false;

  public init() {
    this.loadFromCloud();
    if (typeof window !== 'undefined' && !this.loaded) {
      this.loaded = true;
      window.addEventListener(CLOUD_APP_STATE_EVENT, (ev: Event) => {
        const appId = (ev as CustomEvent)?.detail?.appId;
        if (!appId || appId === 'voice_memos') {
          this.loadFromCloud();
          this.emit();
        }
      });
    }
  }

  private loadFromCloud() {
    const raw = userCloudSync.getAppState<{ memos?: VoiceMemoEntry[] }>('voice_memos', {});
    this.memos = Array.isArray(raw?.memos) ? raw.memos.slice(0, 60) : [];
  }

  private persist() {
    userCloudSync.setAppState('voice_memos', { memos: this.memos.slice(0, 60) });
  }

  public subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((fn) => {
      try { fn(); } catch { /* ignore */ }
    });
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('mashos_voicememo_changed'));
    }
  }

  public getState() {
    const activeMemo = this.playingMemoId ? this.memos.find((m) => m.id === this.playingMemoId) || null : null;
    return {
      memos: [...this.memos].sort((a, b) => b.createdAt - a.createdAt),
      isRecording: this.isRecording,
      isPaused: this.isPaused,
      elapsedSec: this.elapsedSec,
      playingMemoId: this.playingMemoId,
      activeMemo,
      isPlaying: this.isPlaying,
      currentTimeSec: this.currentTimeSec,
      durationSec: this.durationSec,
      playbackRate: this.playbackRate,
      volume: this.volume
    };
  }

  public getLiveWaveformLevel(): Uint8Array | null {
    if (!this.analyser || !this.freqData || !this.isRecording || this.isPaused) return null;
    this.analyser.getByteTimeDomainData(this.freqData as Uint8Array<ArrayBuffer>);
    return this.freqData;
  }

  public setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, Number(vol) || 0));
    if (this.audioEl) this.audioEl.volume = this.volume;
    this.emit();
  }

  public setPlaybackRate(rate: number) {
    this.playbackRate = rate;
    if (this.audioEl) this.audioEl.playbackRate = rate;
    this.emit();
  }

  public async startRecording(): Promise<boolean> {
    if (this.isRecording) return true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        notifications.add('Voice Memos', 'Microphone recording is not supported in this browser.', 'error');
        return false;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.activeStream = stream;
      this.recordedChunks = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';

      this.mediaRecorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      // Setup live audio analyser for waveform canvas
      try {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext;
        this.audioCtx = new Ctx();
        const src = this.audioCtx.createMediaStreamSource(stream);
        this.analyser = this.audioCtx.createAnalyser();
        this.analyser.fftSize = 128;
        this.freqData = new Uint8Array(this.analyser.frequencyBinCount);
        src.connect(this.analyser);
      } catch { /* analyser optional */ }

      this.mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.recordedChunks.push(ev.data);
      };

      this.mediaRecorder.onstop = () => {
        void this.finalizeRecording();
      };

      this.mediaRecorder.start(250);
      this.isRecording = true;
      this.isPaused = false;
      this.recordStartedAt = Date.now();
      this.accumulatedPauseMs = 0;
      this.elapsedSec = 0;
      if (this.recordTimer) clearInterval(this.recordTimer);
      this.recordTimer = setInterval(() => {
        if (!this.isPaused) {
          this.elapsedSec = Math.max(0, (Date.now() - this.recordStartedAt - this.accumulatedPauseMs) / 1000);
          this.emit();
        }
      }, 150);

      this.emit();
      notifications.add('Voice Memos', 'Recording started…', 'info');
      return true;
    } catch (err: any) {
      notifications.add('Voice Memos', err?.message || 'Microphone permission denied.', 'error');
      this.cleanupStream();
      return false;
    }
  }

  public togglePauseRecording() {
    if (!this.mediaRecorder || !this.isRecording) return;
    if (this.isPaused) {
      this.mediaRecorder.resume();
      this.isPaused = false;
      this.accumulatedPauseMs += Date.now() - this.recordPausedAt;
    } else {
      this.mediaRecorder.pause();
      this.isPaused = true;
      this.recordPausedAt = Date.now();
    }
    this.emit();
  }

  public stopRecording() {
    if (!this.mediaRecorder || !this.isRecording) return;
    this.isRecording = false;
    this.isPaused = false;
    if (this.recordTimer) {
      clearInterval(this.recordTimer);
      this.recordTimer = null;
    }
    try {
      this.mediaRecorder.stop();
    } catch {
      this.cleanupStream();
    }
    this.emit();
  }

  private cleanupStream() {
    if (this.activeStream) {
      this.activeStream.getTracks().forEach((t) => t.stop());
      this.activeStream = null;
    }
    if (this.audioCtx) {
      try { void this.audioCtx.close(); } catch { /* ignore */ }
      this.audioCtx = null;
    }
    this.analyser = null;
    this.freqData = null;
    this.mediaRecorder = null;
  }

  private async finalizeRecording() {
    const duration = Math.max(1, Math.round(this.elapsedSec));
    const chunks = [...this.recordedChunks];
    this.recordedChunks = [];
    this.cleanupStream();

    if (chunks.length === 0) return;
    const mime = chunks[0].type || 'audio/webm';
    const blob = new Blob(chunks, { type: mime });
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    }).catch(() => '');

    if (!dataUrl) return;

    const stamp = new Date();
    const label = `Memo ${stamp.toLocaleDateString([], { month: 'short', day: 'numeric' })} ${stamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    const ext = mime.includes('ogg') ? 'ogg' : mime.includes('mp4') ? 'm4a' : 'webm';
    const fileName = `VoiceMemo_${stamp.getTime()}.${ext}`;
    const folder = 'Home/Recordings';
    const filePath = `${folder}/${fileName}`;

    if (!filesystem.getNode(folder)) {
      filesystem.createFolder(folder);
    }
    filesystem.saveFile(folder, fileName, dataUrl, mime);

    const entry: VoiceMemoEntry = {
      id: `memo_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`,
      title: label,
      filePath,
      fileName,
      mimeType: mime,
      durationSec: duration,
      sizeBytes: blob.size,
      createdAt: stamp.getTime()
    };

    this.memos.unshift(entry);
    this.memos = this.memos.slice(0, 60);
    this.persist();
    this.elapsedSec = 0;
    this.emit();
    notifications.add('Voice Memo Saved', `Saved "${label}" to Home/Recordings.`, 'success');
    (window as any).MashFilesUI?.refresh?.();
  }

  public async playMemo(id: string) {
    const memo = this.memos.find((m) => m.id === id);
    if (!memo) return;

    if (this.playingMemoId === id && this.audioEl) {
      if (this.audioEl.paused) {
        await this.audioEl.play().catch(() => {});
        this.isPlaying = true;
      } else {
        this.audioEl.pause();
        this.isPlaying = false;
      }
      this.emit();
      return;
    }

    const node = filesystem.getNode(memo.filePath);
    if (!node || node.type !== 'file' || !node.content) {
      notifications.add('Voice Memos', 'Audio file not found in Home/Recordings.', 'warning');
      return;
    }

    this.stopPlayback();
    this.playingMemoId = id;

    let src = node.content;
    if (src.startsWith('data:')) {
      try {
        const res = await fetch(src);
        const blob = await res.blob();
        this.activeBlobUrl = URL.createObjectURL(blob);
        src = this.activeBlobUrl;
      } catch { /* use dataUrl directly */ }
    }

    const audio = new Audio(src);
    audio.volume = this.volume;
    audio.playbackRate = this.playbackRate;
    audio.ontimeupdate = () => {
      this.currentTimeSec = audio.currentTime || 0;
      this.durationSec = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : memo.durationSec;
      this.emit();
    };
    audio.onloadedmetadata = () => {
      this.durationSec = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : memo.durationSec;
      this.emit();
    };
    audio.onended = () => {
      this.isPlaying = false;
      this.currentTimeSec = 0;
      this.emit();
    };
    this.audioEl = audio;
    this.durationSec = memo.durationSec;
    this.currentTimeSec = 0;
    try {
      await audio.play();
      this.isPlaying = true;
    } catch {
      this.isPlaying = false;
    }
    this.emit();
  }

  public seekTo(seconds: number) {
    if (!this.audioEl) return;
    this.audioEl.currentTime = Math.max(0, Math.min(this.durationSec || seconds, seconds));
    this.currentTimeSec = this.audioEl.currentTime;
    this.emit();
  }

  public stopPlayback() {
    if (this.audioEl) {
      this.audioEl.pause();
      this.audioEl.src = '';
      this.audioEl = null;
    }
    if (this.activeBlobUrl) {
      URL.revokeObjectURL(this.activeBlobUrl);
      this.activeBlobUrl = null;
    }
    this.isPlaying = false;
    this.playingMemoId = null;
    this.currentTimeSec = 0;
    this.durationSec = 0;
    this.emit();
  }

  public renameMemo(id: string, newTitle: string) {
    const memo = this.memos.find((m) => m.id === id);
    if (!memo) return;
    memo.title = newTitle.trim().slice(0, 60) || memo.title;
    this.persist();
    this.emit();
  }

  public deleteMemo(id: string) {
    const memo = this.memos.find((m) => m.id === id);
    if (!memo) return;
    if (this.playingMemoId === id) this.stopPlayback();
    this.memos = this.memos.filter((m) => m.id !== id);
    this.persist();
    try { filesystem.deleteItem(memo.filePath, true); } catch { /* ignore */ }
    this.emit();
    (window as any).MashFilesUI?.refresh?.();
  }

  public downloadMemo(id: string) {
    const memo = this.memos.find((m) => m.id === id);
    if (!memo) return;
    const node = filesystem.getNode(memo.filePath);
    if (!node || node.type !== 'file') return;
    const a = document.createElement('a');
    a.href = node.content;
    a.download = memo.fileName;
    a.click();
  }
}

export const voiceMemoService = new VoiceMemoService();
