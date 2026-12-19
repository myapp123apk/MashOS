// MashOS Voice Memos Studio App
import { voiceMemoService } from '../core/voiceMemoService.ts';
import { osPrompt, osConfirm } from '../core/osDialog.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

let unsubscribeMemo: (() => void) | null = null;
let waveRafId: number | null = null;

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function drawWaveform() {
  const canvas = document.getElementById('voicememo-wave-canvas') as HTMLCanvasElement | null;
  if (!canvas) {
    waveRafId = null;
    return;
  }
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const levels = voiceMemoService.getLiveWaveformLevel();
    const state = voiceMemoService.getState();

    ctx.lineWidth = 2;
    ctx.strokeStyle = state.isRecording ? (state.isPaused ? '#fbbf24' : '#f43f5e') : '#38bdf8';
    ctx.beginPath();

    if (levels && levels.length > 0) {
      const slice = w / levels.length;
      for (let i = 0; i < levels.length; i++) {
        const v = levels[i] / 128.0;
        const y = (v * h) / 2;
        if (i === 0) ctx.moveTo(0, y);
        else ctx.lineTo(i * slice, y);
      }
    } else {
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
    }
    ctx.stroke();
  }
  waveRafId = requestAnimationFrame(drawWaveform);
}

function renderVoiceMemosUI() {
  const root = document.getElementById('mash-voicememos-root');
  if (!root) return;
  const s = voiceMemoService.getState();

  const recControls = s.isRecording
    ? `
      <div class="flex items-center gap-2">
        <button onclick="window.VoiceMemoSvc.togglePauseRecording()" class="px-4 py-2 rounded-full bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-semibold cursor-pointer transition flex items-center gap-1.5">
          <i data-lucide="${s.isPaused ? 'play' : 'pause'}" class="w-3.5 h-3.5"></i>
          <span>${s.isPaused ? 'Resume' : 'Pause'}</span>
        </button>
        <button onclick="window.VoiceMemoSvc.stopRecording()" class="px-5 py-2 rounded-full bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold shadow-lg shadow-rose-600/30 cursor-pointer transition flex items-center gap-1.5">
          <i data-lucide="square" class="w-3.5 h-3.5 fill-current"></i>
          <span>Stop &amp; Save</span>
        </button>
      </div>
    `
    : `
      <button onclick="window.VoiceMemoSvc.startRecording()" class="px-6 py-2.5 rounded-full bg-gradient-to-r from-rose-600 to-pink-600 hover:from-rose-500 hover:to-pink-500 text-white text-xs font-bold shadow-lg shadow-rose-600/30 cursor-pointer transition flex items-center gap-2 active:scale-95">
        <i data-lucide="mic" class="w-4 h-4"></i>
        <span>Record New Memo</span>
      </button>
    `;

  const listHtml = s.memos.length === 0
    ? `
      <div class="py-12 text-center space-y-2 text-slate-400">
        <div class="w-12 h-12 rounded-2xl bg-white/5 border border-white/10 flex items-center justify-center mx-auto">
          <i data-lucide="mic-off" class="w-5 h-5 text-slate-500"></i>
        </div>
        <div class="text-xs font-semibold text-slate-300">No voice memos yet</div>
        <p class="text-[11px] text-slate-500">Recordings are saved directly to Home/Recordings</p>
      </div>
    `
    : s.memos.map((m) => {
      const isCurrent = s.playingMemoId === m.id;
      const pct = isCurrent && s.durationSec > 0 ? Math.min(100, (s.currentTimeSec / s.durationSec) * 100) : 0;
      const dateStr = new Date(m.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
      return `
        <div class="p-3 rounded-2xl border transition ${isCurrent ? 'bg-sky-500/15 border-sky-400/40' : 'bg-white/5 hover:bg-white/10 border-white/10'} space-y-2">
          <div class="flex items-center justify-between gap-2.5">
            <button onclick="window.VoiceMemoSvc.playMemo('${escapeHTML(m.id)}')"
              class="w-9 h-9 rounded-full shrink-0 flex items-center justify-center cursor-pointer transition ${isCurrent && s.isPlaying ? 'bg-sky-500 text-white shadow-lg shadow-sky-500/30' : 'bg-white/10 hover:bg-sky-600 text-white'}">
              <i data-lucide="${isCurrent && s.isPlaying ? 'pause' : 'play'}" class="w-4 h-4"></i>
            </button>
            <div class="flex-1 min-w-0">
              <div class="text-xs font-semibold text-white truncate">${escapeHTML(m.title)}</div>
              <div class="text-[10px] text-slate-400 font-mono flex items-center gap-2">
                <span>${fmtTime(m.durationSec)}</span>
                <span>•</span>
                <span>${fmtSize(m.sizeBytes)}</span>
                <span>•</span>
                <span class="truncate">${escapeHTML(dateStr)}</span>
              </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button onclick="window.MashVoiceMemosCtrl.rename('${escapeHTML(m.id)}')" title="Rename" class="p-1.5 rounded-lg hover:bg-white/15 text-slate-300 cursor-pointer">
                <i data-lucide="pencil" class="w-3.5 h-3.5"></i>
              </button>
              <button onclick="window.VoiceMemoSvc.downloadMemo('${escapeHTML(m.id)}')" title="Download" class="p-1.5 rounded-lg hover:bg-white/15 text-slate-300 cursor-pointer">
                <i data-lucide="download" class="w-3.5 h-3.5"></i>
              </button>
              <button onclick="window.MashVoiceMemosCtrl.remove('${escapeHTML(m.id)}')" title="Delete" class="p-1.5 rounded-lg hover:bg-rose-500/25 text-slate-300 hover:text-rose-300 cursor-pointer">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </div>
          ${isCurrent ? `
            <div class="flex items-center gap-2 pt-1">
              <span class="text-[10px] font-mono text-sky-300 w-10">${fmtTime(s.currentTimeSec)}</span>
              <input type="range" min="0" max="${Math.max(1, s.durationSec)}" step="0.1" value="${s.currentTimeSec}"
                oninput="window.VoiceMemoSvc.seekTo(parseFloat(this.value))"
                class="flex-1 h-1 bg-white/20 rounded-lg appearance-none cursor-pointer accent-sky-400" />
              <span class="text-[10px] font-mono text-slate-400 w-10 text-right">${fmtTime(s.durationSec)}</span>
              <button onclick="window.VoiceMemoSvc.setPlaybackRate(${s.playbackRate >= 2 ? 1 : s.playbackRate + 0.5})"
                class="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-mono cursor-pointer">${s.playbackRate}x</button>
            </div>
          ` : `
            <div class="h-0.5 w-full bg-white/5 rounded-full overflow-hidden">
              <div class="h-full bg-sky-400" style="width:${pct}%"></div>
            </div>
          `}
        </div>
      `;
    }).join('');

  root.innerHTML = `
    <div class="h-full flex flex-col bg-slate-950 text-white">
      <!-- Studio Recorder Header -->
      <div class="p-4 border-b border-white/10 bg-gradient-to-br from-rose-950/50 via-slate-900 to-slate-950 space-y-3">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <div class="w-9 h-9 rounded-xl bg-rose-500/20 border border-rose-400/30 flex items-center justify-center">
              <i data-lucide="mic" class="w-4 h-4 text-rose-400"></i>
            </div>
            <div>
              <h2 class="text-sm font-bold tracking-tight">Voice Memos</h2>
              <p class="text-[10px] text-slate-400">Saved to Home/Recordings • Mini-player in Control Center</p>
            </div>
          </div>
          <div class="text-xl font-mono font-bold tabular-nums ${s.isRecording ? 'text-rose-400' : 'text-slate-300'}">
            ${fmtTime(s.isRecording ? s.elapsedSec : 0)}
          </div>
        </div>

        <canvas id="voicememo-wave-canvas" width="600" height="56" class="w-full h-14 rounded-xl bg-black/40 border border-white/10"></canvas>

        <div class="flex items-center justify-between gap-2">
          ${recControls}
          <button onclick="window.MashCore.apps.open('files'); setTimeout(() => window.MashFilesUI?.navigateTo('Home/Recordings'), 80);"
            class="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[11px] text-slate-200 cursor-pointer flex items-center gap-1.5">
            <i data-lucide="folder" class="w-3.5 h-3.5 text-amber-300"></i>
            <span>Open Folder</span>
          </button>
        </div>
      </div>

      <!-- Recordings List -->
      <div class="flex-1 overflow-y-auto p-4 space-y-2.5">
        <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400 px-1">
          <span>All Recordings (${s.memos.length})</span>
          <span class="font-mono text-sky-400">${s.isRecording ? (s.isPaused ? 'Paused' : 'Live') : 'Ready'}</span>
        </div>
        ${listHtml}
      </div>
    </div>
  `;
  refreshIcons(root);
}

export const voiceMemosApp: AppDefinition = {
  id: 'voicememos',
  name: 'Voice Memos',
  icon: 'mic',
  width: '620px',
  height: '560px',
  render() {
    return `<div id="mash-voicememos-root" class="w-full h-full"></div>`;
  },
  onMount() {
    (window as any).MashVoiceMemosCtrl = {
      async rename(id: string) {
        const memo = voiceMemoService.getState().memos.find((m) => m.id === id);
        if (!memo) return;
        const next = await osPrompt({ title: 'Rename Voice Memo', message: 'Enter a new title:', defaultValue: memo.title });
        if (next && next.trim()) voiceMemoService.renameMemo(id, next);
      },
      async remove(id: string) {
        const ok = await osConfirm({ title: 'Delete Voice Memo', message: 'Delete this recording permanently?', confirmText: 'Delete', danger: true });
        if (ok) voiceMemoService.deleteMemo(id);
      }
    };
    renderVoiceMemosUI();
    if (unsubscribeMemo) unsubscribeMemo();
    unsubscribeMemo = voiceMemoService.subscribe(() => renderVoiceMemosUI());
    if (waveRafId !== null) cancelAnimationFrame(waveRafId);
    waveRafId = requestAnimationFrame(drawWaveform);
  },
  onClose() {
    if (unsubscribeMemo) {
      unsubscribeMemo();
      unsubscribeMemo = null;
    }
    if (waveRafId !== null) {
      cancelAnimationFrame(waveRafId);
      waveRafId = null;
    }
  }
};
