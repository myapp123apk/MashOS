// MashOS Camera Studio App
// Real-time camera capture with Selfie (front) & Rear camera flipping,
// Photo capture, Video recording with audio, rich photography filters,
// countdown timer, rule-of-thirds grid, and automatic saving to the Files app (Home/Pictures & Home/Videos).

import { filesystem } from '../core/filesystem.ts';
import { notifications } from '../core/notifications.ts';
import { soundSystem } from '../core/soundSystem.ts';
import { openFileInApp } from '../core/fileAssociations.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';
import { appChangeTracker } from '../core/appChangeTracker.ts';
import type { AppDefinition } from '../core/types.ts';

export type CameraMode = 'photo' | 'video' | 'square';
export type CameraFacing = 'user' | 'environment';

export interface CameraFilter {
  id: string;
  name: string;
  css: string;
  icon: string;
}

export const CAMERA_FILTERS: CameraFilter[] = [
  { id: 'normal', name: 'Normal', css: 'none', icon: 'camera' },
  { id: 'vivid', name: 'Vivid', css: 'contrast(125%) saturate(145%)', icon: 'sparkles' },
  { id: 'mono', name: 'Mono / B&W', css: 'grayscale(100%) contrast(125%)', icon: 'circle-slash' },
  { id: 'vintage', name: 'Vintage', css: 'sepia(75%) contrast(110%) brightness(95%)', icon: 'sun-medium' },
  { id: 'warm', name: 'Warm', css: 'sepia(35%) saturate(135%) hue-rotate(-12deg)', icon: 'flame' },
  { id: 'cool', name: 'Cool', css: 'saturate(115%) hue-rotate(25deg) brightness(105%)', icon: 'snowflake' },
  { id: 'cyber', name: 'Cyber', css: 'invert(100%) hue-rotate(180deg)', icon: 'zap' },
  { id: 'soft', name: 'Soft Glow', css: 'contrast(95%) brightness(112%) saturate(110%) blur(0.4px)', icon: 'heart' },
  { id: 'noir', name: 'Noir Film', css: 'grayscale(100%) contrast(195%) brightness(85%)', icon: 'film' },
  { id: 'retro', name: 'Retro Gold', css: 'sepia(50%) saturate(160%) contrast(115%)', icon: 'award' }
];

class CameraController {
  private stream: MediaStream | null = null;
  private facingMode: CameraFacing = 'user';
  private currentMode: CameraMode = 'photo';
  private activeFilterId: string = 'normal';
  private isGridVisible: boolean = false;
  private timerSeconds: number = 0; // 0 (off), 3, 5, 10
  private countdownTimer: ReturnType<typeof setInterval> | null = null;

  // Video recording
  private mediaRecorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private isRecording: boolean = false;
  private recordingStartTs: number = 0;
  private recordingInterval: ReturnType<typeof setInterval> | null = null;

  // Gallery state
  private lastCapturedPath: string | null = null;
  private lastCapturedType: 'image' | 'video' = 'image';
  private lastCapturedThumb: string | null = null;

  public async initCamera() {
    this.stopStream();
    const videoEl = document.getElementById('camera-viewfinder') as HTMLVideoElement | null;
    const errorEl = document.getElementById('camera-error-view');
    const promptEl = document.getElementById('camera-prompt-view');

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (errorEl) {
        errorEl.classList.remove('hidden');
        errorEl.innerHTML = `
          <div class="text-center p-6 space-y-3">
            <div class="w-12 h-12 mx-auto rounded-2xl bg-rose-500/20 text-rose-400 flex items-center justify-center">
              <i data-lucide="camera-off" class="w-6 h-6"></i>
            </div>
            <h3 class="font-bold text-sm text-white">Camera Unsupported</h3>
            <p class="text-xs text-gray-400">WebRTC camera access is not supported in this browser.</p>
          </div>
        `;
        refreshIcons(errorEl);
      }
      return;
    }

    try {
      if (promptEl) promptEl.classList.remove('hidden');
      if (errorEl) errorEl.classList.add('hidden');

      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: this.facingMode },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: true
      };

      let mediaStream: MediaStream;
      try {
        mediaStream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        // Fallback for laptops where specific facingMode (e.g. environment) is unsupported
        try {
          mediaStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: true
          });
        } catch {
          mediaStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: false
          });
        }
      }

      this.stream = mediaStream;

      if (promptEl) promptEl.classList.add('hidden');
      if (videoEl) {
        videoEl.srcObject = mediaStream;
        videoEl.style.transform = this.facingMode === 'user' ? 'scaleX(-1)' : 'none';
        await videoEl.play().catch(() => {});
        this.applyFilter(this.activeFilterId);
      }
    } catch (err: any) {
      if (promptEl) promptEl.classList.add('hidden');
      if (errorEl) {
        errorEl.classList.remove('hidden');
        errorEl.innerHTML = `
          <div class="text-center p-6 space-y-3 max-w-sm">
            <div class="w-12 h-12 mx-auto rounded-2xl bg-amber-500/20 text-amber-400 flex items-center justify-center">
              <i data-lucide="camera" class="w-6 h-6"></i>
            </div>
            <h3 class="font-bold text-sm text-white">Camera Access Required</h3>
            <p class="text-xs text-gray-400 leading-relaxed">
              ${escapeHTML(err?.message || 'Please allow camera permissions in your browser to take selfies and record videos.')}
            </p>
            <button onclick="window.MashCameraCtrl?.initCamera()" class="px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs transition cursor-pointer">
              Retry Camera Permission
            </button>
          </div>
        `;
        refreshIcons(errorEl);
      }
    }
  }

  public stopStream() {
    if (this.stream) {
      this.stream.getTracks().forEach((track) => track.stop());
      this.stream = null;
    }
    if (this.isRecording) {
      this.stopVideoRecording();
    }
  }

  public flipCamera() {
    this.facingMode = this.facingMode === 'user' ? 'environment' : 'user';
    const flipBtn = document.getElementById('cam-flip-btn');
    if (flipBtn) {
      flipBtn.classList.add('rotate-180');
      setTimeout(() => flipBtn.classList.remove('rotate-180'), 300);
    }
    void this.initCamera();
    notifications.add(
      'Camera Flipped',
      this.facingMode === 'user' ? 'Switched to Selfie (Front) camera' : 'Switched to Rear camera',
      'info'
    );
  }

  public setMode(mode: CameraMode) {
    if (this.isRecording) {
      this.stopVideoRecording();
    }
    this.currentMode = mode;

    ['photo', 'video', 'square'].forEach((m) => {
      const tab = document.getElementById(`cam-mode-${m}`);
      if (tab) {
        if (m === mode) {
          tab.className = 'px-3 py-1 text-xs font-bold text-amber-400 border-b-2 border-amber-400 transition cursor-pointer';
        } else {
          tab.className = 'px-3 py-1 text-xs font-medium text-gray-400 hover:text-white transition cursor-pointer';
        }
      }
    });

    const viewfinder = document.getElementById('camera-viewfinder');
    const container = document.getElementById('camera-viewfinder-container');
    if (container && viewfinder) {
      if (mode === 'square') {
        container.style.aspectRatio = '1 / 1';
        container.style.maxHeight = '72vh';
      } else {
        container.style.aspectRatio = '16 / 9';
        container.style.maxHeight = '100%';
      }
    }

    const shutterBtn = document.getElementById('cam-shutter-btn');
    if (shutterBtn) {
      if (mode === 'video') {
        shutterBtn.innerHTML = `<span class="w-7 h-7 rounded-full bg-rose-600 transition-all duration-200"></span>`;
        shutterBtn.setAttribute('title', 'Start Recording Video');
      } else {
        shutterBtn.innerHTML = `<span class="w-8 h-8 rounded-full bg-white transition-all duration-200 shadow-sm"></span>`;
        shutterBtn.setAttribute('title', 'Take Photo');
      }
    }
  }

  public applyFilter(filterId: string) {
    this.activeFilterId = filterId;
    const filter = CAMERA_FILTERS.find((f) => f.id === filterId) || CAMERA_FILTERS[0];
    const videoEl = document.getElementById('camera-viewfinder');
    if (videoEl) {
      videoEl.style.filter = filter.css;
    }

    CAMERA_FILTERS.forEach((f) => {
      const btn = document.getElementById(`cam-filter-${f.id}`);
      if (btn) {
        if (f.id === filterId) {
          btn.classList.add('border-amber-400', 'bg-amber-400/20');
          btn.classList.remove('border-white/10');
        } else {
          btn.classList.remove('border-amber-400', 'bg-amber-400/20');
          btn.classList.add('border-white/10');
        }
      }
    });
  }

  public toggleGrid() {
    this.isGridVisible = !this.isGridVisible;
    const gridEl = document.getElementById('camera-grid-overlay');
    const gridBtn = document.getElementById('cam-grid-toggle');
    if (gridEl) {
      gridEl.classList.toggle('hidden', !this.isGridVisible);
    }
    if (gridBtn) {
      gridBtn.classList.toggle('text-amber-400', this.isGridVisible);
      gridBtn.classList.toggle('bg-amber-400/20', this.isGridVisible);
    }
  }

  public cycleTimer() {
    const sequence = [0, 3, 5, 10];
    const curIdx = sequence.indexOf(this.timerSeconds);
    this.timerSeconds = sequence[(curIdx + 1) % sequence.length];

    const timerBtn = document.getElementById('cam-timer-toggle');
    const timerLabel = document.getElementById('cam-timer-label');
    if (timerBtn && timerLabel) {
      timerLabel.innerText = this.timerSeconds === 0 ? 'Off' : `${this.timerSeconds}s`;
      timerBtn.classList.toggle('text-amber-400', this.timerSeconds > 0);
      timerBtn.classList.toggle('bg-amber-400/20', this.timerSeconds > 0);
    }
  }

  public handleShutterClick() {
    if (this.currentMode === 'video') {
      if (this.isRecording) {
        this.stopVideoRecording();
      } else {
        this.startVideoRecording();
      }
      return;
    }

    if (this.timerSeconds > 0) {
      this.startCountdownAndCapture();
    } else {
      void this.capturePhoto();
    }
  }

  private startCountdownAndCapture() {
    const overlay = document.getElementById('camera-timer-overlay');
    if (!overlay) {
      void this.capturePhoto();
      return;
    }

    let remaining = this.timerSeconds;
    overlay.classList.remove('hidden');
    overlay.innerText = String(remaining);

    if (this.countdownTimer) clearInterval(this.countdownTimer);

    this.countdownTimer = setInterval(() => {
      remaining--;
      if (remaining > 0) {
        overlay.innerText = String(remaining);
      } else {
        clearInterval(this.countdownTimer!);
        this.countdownTimer = null;
        overlay.classList.add('hidden');
        void this.capturePhoto();
      }
    }, 1000);
  }

  public async capturePhoto() {
    const video = document.getElementById('camera-viewfinder') as HTMLVideoElement | null;
    const canvas = document.getElementById('camera-capture-canvas') as HTMLCanvasElement | null;
    const flash = document.getElementById('camera-flash-overlay');

    if (!video || !canvas || video.readyState < 2) {
      notifications.add('Camera Not Ready', 'Please wait for the camera video feed to initialize.', 'warning');
      return;
    }

    // Trigger visual shutter flash
    if (flash) {
      flash.style.opacity = '0.9';
      setTimeout(() => {
        flash.style.opacity = '0';
      }, 120);
    }

    // Shutter sound
    try {
      soundSystem.play();
    } catch { /* ignore */ }

    const isSelfie = this.facingMode === 'user';
    const isSquare = this.currentMode === 'square';

    let vw = video.videoWidth || 1280;
    let vh = video.videoHeight || 720;

    let targetW = vw;
    let targetH = vh;
    let sx = 0;
    let sy = 0;

    if (isSquare) {
      const squareSide = Math.min(vw, vh);
      sx = (vw - squareSide) / 2;
      sy = (vh - squareSide) / 2;
      targetW = squareSide;
      targetH = squareSide;
    }

    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Apply active camera filter to canvas
    const filter = CAMERA_FILTERS.find((f) => f.id === this.activeFilterId);
    if (filter && filter.css && filter.css !== 'none') {
      ctx.filter = filter.css;
    } else {
      ctx.filter = 'none';
    }

    if (isSelfie) {
      ctx.translate(targetW, 0);
      ctx.scale(-1, 1);
    }

    ctx.drawImage(video, sx, sy, targetW, targetH, 0, 0, targetW, targetH);

    const dataUrl = canvas.toDataURL('image/png', 0.95);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const filename = `IMG_${stamp}.png`;
    const folder = 'Home/Pictures';

    if (!filesystem.getNode(folder)) {
      filesystem.createFolder(folder);
    }

    appChangeTracker.runWithApp('camera', () => {
      filesystem.saveFile(folder, filename, dataUrl, 'image/png');
    });

    const fullPath = `${folder}/${filename}`;
    this.lastCapturedPath = fullPath;
    this.lastCapturedType = 'image';
    this.lastCapturedThumb = dataUrl;

    this.updateThumbnailUI(dataUrl);

    notifications.add(
      'Photo Saved',
      `Saved ${isSelfie ? 'selfie' : 'photo'} to Files (${fullPath}).`,
      'success'
    );
    (window as any).MashFilesUI?.refresh?.();
  }

  // --- Video Recording ---
  public startVideoRecording() {
    if (!this.stream) {
      notifications.add('No Camera Feed', 'Camera stream is required to record video.', 'warning');
      return;
    }

    this.recordedChunks = [];
    const mimeTypes = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
    let chosenMime = 'video/webm';
    for (const m of mimeTypes) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) {
        chosenMime = m;
        break;
      }
    }

    try {
      this.mediaRecorder = new MediaRecorder(this.stream, { mimeType: chosenMime });
    } catch {
      this.mediaRecorder = new MediaRecorder(this.stream);
    }

    this.mediaRecorder.ondataavailable = (ev: BlobEvent) => {
      if (ev.data && ev.data.size > 0) {
        this.recordedChunks.push(ev.data);
      }
    };

    this.mediaRecorder.onstop = () => {
      void this.finishVideoRecording(chosenMime);
    };

    this.mediaRecorder.start(200);
    this.isRecording = true;
    this.recordingStartTs = Date.now();

    // UI Updates
    const recIndicator = document.getElementById('camera-rec-indicator');
    const shutterBtn = document.getElementById('cam-shutter-btn');
    if (recIndicator) recIndicator.classList.remove('hidden');
    if (shutterBtn) {
      shutterBtn.innerHTML = `<span class="w-6 h-6 rounded-md bg-rose-600 transition-all duration-200 animate-pulse"></span>`;
      shutterBtn.setAttribute('title', 'Stop Recording');
    }

    this.recordingInterval = setInterval(() => {
      const elapsedSec = Math.floor((Date.now() - this.recordingStartTs) / 1000);
      const m = Math.floor(elapsedSec / 60);
      const s = elapsedSec % 60;
      const timeStr = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
      const timerEl = document.getElementById('camera-rec-time');
      if (timerEl) timerEl.innerText = timeStr;
    }, 500);

    notifications.add('Recording Video', 'Camera recording started…', 'info');
  }

  public stopVideoRecording() {
    if (this.recordingInterval) {
      clearInterval(this.recordingInterval);
      this.recordingInterval = null;
    }
    if (this.mediaRecorder && this.mediaRecorder.state !== 'inactive') {
      this.mediaRecorder.stop();
    }
    this.isRecording = false;

    const recIndicator = document.getElementById('camera-rec-indicator');
    const shutterBtn = document.getElementById('cam-shutter-btn');
    if (recIndicator) recIndicator.classList.add('hidden');
    if (shutterBtn) {
      shutterBtn.innerHTML = `<span class="w-7 h-7 rounded-full bg-rose-600 transition-all duration-200"></span>`;
      shutterBtn.setAttribute('title', 'Start Recording Video');
    }
  }

  private async finishVideoRecording(mimeType: string) {
    if (this.recordedChunks.length === 0) return;

    const blob = new Blob(this.recordedChunks, { type: mimeType });
    this.recordedChunks = [];

    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = reader.result as string;
      const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
      const filename = `VID_${stamp}.webm`;
      const folder = 'Home/Videos';

      if (!filesystem.getNode(folder)) {
        filesystem.createFolder(folder);
      }

      appChangeTracker.runWithApp('camera', () => {
        filesystem.saveFile(folder, filename, dataUrl, mimeType);
      });

      const fullPath = `${folder}/${filename}`;
      this.lastCapturedPath = fullPath;
      this.lastCapturedType = 'video';

      // Generate a thumbnail frame from canvas
      const video = document.getElementById('camera-viewfinder') as HTMLVideoElement | null;
      if (video) {
        const thumbCanvas = document.createElement('canvas');
        thumbCanvas.width = 120;
        thumbCanvas.height = 120;
        const ctx = thumbCanvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, 120, 120);
          this.lastCapturedThumb = thumbCanvas.toDataURL('image/jpeg', 0.8);
          this.updateThumbnailUI(this.lastCapturedThumb);
        }
      }

      notifications.add(
        'Video Saved',
        `Saved video recording to Files (${fullPath}).`,
        'success'
      );
      (window as any).MashFilesUI?.refresh?.();
    };
    reader.readAsDataURL(blob);
  }

  private updateThumbnailUI(thumbUrl: string) {
    const thumbBtn = document.getElementById('cam-last-thumb-btn');
    if (thumbBtn) {
      thumbBtn.classList.remove('hidden');
      thumbBtn.innerHTML = `<img src="${escapeHTML(thumbUrl)}" class="w-full h-full object-cover rounded-xl" alt="Recent capture" />`;
    }
  }

  public openLastCaptureInFiles() {
    if (this.lastCapturedPath) {
      openFileInApp(this.lastCapturedPath);
    } else {
      (window as any).MashCore?.apps?.open('files');
    }
  }
}

export const cameraController = new CameraController();
(window as any).MashCameraCtrl = cameraController;

export const cameraApp: AppDefinition = {
  id: 'camera',
  name: 'Camera',
  icon: 'camera',
  width: '820px',
  height: '620px',
  render() {
    return `
      <div id="mash-camera-root" class="relative w-full h-full bg-black text-white flex flex-col select-none overflow-hidden font-sans">
        <!-- Top Toolbar: Mode, Grid, Timer, Flip -->
        <div class="h-12 bg-black/80 backdrop-blur-md px-4 flex items-center justify-between z-20 border-b border-white/10 shrink-0">
          <div class="flex items-center space-x-2">
            <div class="flex items-center space-x-1 bg-white/10 p-0.5 rounded-xl text-xs">
              <button id="cam-mode-photo" type="button" onclick="window.MashCameraCtrl.setMode('photo')"
                class="px-3 py-1 text-xs font-bold text-amber-400 border-b-2 border-amber-400 transition cursor-pointer">
                Photo
              </button>
              <button id="cam-mode-video" type="button" onclick="window.MashCameraCtrl.setMode('video')"
                class="px-3 py-1 text-xs font-medium text-gray-400 hover:text-white transition cursor-pointer">
                Video
              </button>
              <button id="cam-mode-square" type="button" onclick="window.MashCameraCtrl.setMode('square')"
                class="px-3 py-1 text-xs font-medium text-gray-400 hover:text-white transition cursor-pointer">
                Square (1:1)
              </button>
            </div>
          </div>

          <!-- Utility Icons: Timer, Grid, Flip -->
          <div class="flex items-center space-x-2">
            <button id="cam-timer-toggle" type="button" onclick="window.MashCameraCtrl.cycleTimer()"
              class="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 transition flex items-center space-x-1.5 text-xs text-gray-300 cursor-pointer"
              title="Countdown Timer (Off, 3s, 5s, 10s)">
              <i data-lucide="timer" class="w-3.5 h-3.5"></i>
              <span id="cam-timer-label" class="font-mono font-bold text-[11px]">Off</span>
            </button>

            <button id="cam-grid-toggle" type="button" onclick="window.MashCameraCtrl.toggleGrid()"
              class="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition text-gray-300 cursor-pointer"
              title="Rule-of-Thirds Grid Lines">
              <i data-lucide="grid-3x3" class="w-4 h-4"></i>
            </button>

            <button id="cam-flip-btn" type="button" onclick="window.MashCameraCtrl.flipCamera()"
              class="p-2 rounded-xl bg-white/10 hover:bg-white/20 transition text-gray-300 cursor-pointer transition-transform duration-300"
              title="Flip Camera (Selfie / Rear Camera)">
              <i data-lucide="refresh-cw" class="w-4 h-4 text-sky-400"></i>
            </button>
          </div>
        </div>

        <!-- Center Viewfinder Container -->
        <div class="flex-1 relative flex items-center justify-center overflow-hidden bg-black min-h-0">
          <div id="camera-viewfinder-container" class="relative w-full h-full flex items-center justify-center transition-all duration-300">
            <video id="camera-viewfinder" autoplay playsinline muted class="w-full h-full object-cover transition-all duration-300"></video>
            <canvas id="camera-capture-canvas" class="hidden"></canvas>

            <!-- Rule of Thirds Grid Overlay -->
            <div id="camera-grid-overlay" class="hidden absolute inset-0 pointer-events-none grid grid-cols-3 grid-rows-3 z-10">
              <div class="border-r border-b border-white/25"></div>
              <div class="border-r border-b border-white/25"></div>
              <div class="border-b border-white/25"></div>
              <div class="border-r border-b border-white/25"></div>
              <div class="border-r border-b border-white/25"></div>
              <div class="border-b border-white/25"></div>
              <div class="border-r border-white/25"></div>
              <div class="border-r border-white/25"></div>
              <div></div>
            </div>

            <!-- Shutter Flash Animation Layer -->
            <div id="camera-flash-overlay" class="absolute inset-0 bg-white pointer-events-none opacity-0 transition-opacity duration-150 z-20"></div>

            <!-- Countdown Timer Display -->
            <div id="camera-timer-overlay" class="hidden absolute inset-0 flex items-center justify-center font-black text-white text-8xl drop-shadow-2xl z-20 animate-ping pointer-events-none"></div>

            <!-- Video Recording Live Indicator -->
            <div id="camera-rec-indicator" class="hidden absolute top-4 left-4 z-20 flex items-center space-x-2 bg-black/70 backdrop-blur-md px-3 py-1.5 rounded-full border border-rose-500/40 text-xs">
              <span class="w-2.5 h-2.5 rounded-full bg-rose-500 animate-ping"></span>
              <span class="font-bold text-rose-300 tracking-wider">REC</span>
              <span id="camera-rec-time" class="font-mono font-bold text-white">00:00</span>
            </div>

            <!-- Initial Permission Prompt View -->
            <div id="camera-prompt-view" class="absolute inset-0 flex items-center justify-center bg-black/80 z-30">
              <div class="text-center p-6 space-y-3 max-w-sm">
                <div class="w-12 h-12 mx-auto rounded-2xl bg-sky-500/20 text-sky-400 flex items-center justify-center animate-pulse">
                  <i data-lucide="camera" class="w-6 h-6"></i>
                </div>
                <h3 class="font-bold text-sm text-white">Initializing Camera…</h3>
                <p class="text-xs text-gray-400">Requesting browser video and microphone access.</p>
              </div>
            </div>

            <!-- Camera Error Fallback View -->
            <div id="camera-error-view" class="hidden absolute inset-0 flex items-center justify-center bg-black/90 z-30"></div>
          </div>
        </div>

        <!-- Filter Presets Horizontal Strip -->
        <div class="bg-black/85 backdrop-blur-md border-t border-white/10 px-4 py-2 shrink-0 z-20">
          <div class="flex items-center space-x-2 overflow-x-auto py-1 scrollbar-none">
            ${CAMERA_FILTERS.map(
              (f) => `
              <button id="cam-filter-${f.id}" type="button" onclick="window.MashCameraCtrl.applyFilter('${f.id}')"
                class="flex items-center space-x-1.5 px-3 py-1.5 rounded-xl border border-white/10 hover:border-white/30 text-xs text-gray-200 transition shrink-0 cursor-pointer ${
                  f.id === 'normal' ? 'border-amber-400 bg-amber-400/20' : 'bg-white/5'
                }">
                <i data-lucide="${f.icon}" class="w-3.5 h-3.5 text-amber-400"></i>
                <span>${f.name}</span>
              </button>
            `
            ).join('')}
          </div>
        </div>

        <!-- Bottom Shutter & Gallery Controls -->
        <div class="h-20 bg-black/95 backdrop-blur-md px-6 flex items-center justify-between shrink-0 z-20 border-t border-white/10">
          <!-- Recent Capture Thumbnail (Opens in Files App) -->
          <div class="w-12 h-12 flex items-center justify-center">
            <button id="cam-last-thumb-btn" type="button" onclick="window.MashCameraCtrl.openLastCaptureInFiles()"
              class="hidden w-11 h-11 rounded-xl border border-white/20 overflow-hidden hover:scale-105 transition cursor-pointer shadow-md bg-white/10"
              title="Open Recent Capture in Files App">
            </button>
          </div>

          <!-- Main Shutter Button -->
          <div class="flex items-center justify-center">
            <button id="cam-shutter-btn" type="button" onclick="window.MashCameraCtrl.handleShutterClick()"
              class="w-16 h-16 rounded-full border-4 border-white flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition cursor-pointer"
              title="Take Photo">
              <span class="w-8 h-8 rounded-full bg-white transition-all duration-200 shadow-sm"></span>
            </button>
          </div>

          <!-- Files Shortcut Indicator -->
          <div class="w-12 h-12 flex items-center justify-center">
            <button type="button" onclick="window.MashCore.apps.open('files')"
              class="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 transition text-sky-400 cursor-pointer"
              title="Open Pictures & Videos in Files App">
              <i data-lucide="folder" class="w-5 h-5"></i>
            </button>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    refreshIcons(document.getElementById('mash-camera-root'));
    void cameraController.initCamera();
  },
  onClose() {
    cameraController.stopStream();
  }
};
