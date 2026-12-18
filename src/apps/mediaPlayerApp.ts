// MashOS Audio & Media Player Application
import { soundSystem } from '../core/soundSystem.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, isSafeImageUrl, refreshIcons } from '../core/utils.ts';

export const mediaPlayerApp: AppDefinition = {
  id: 'mediaplayer',
  name: 'Media Player',
  icon: 'music',
  width: '620px',
  height: '460px',
  render() {
    const state = soundSystem.getPlaybackState();
    const current = state.track;

    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none" id="mash-media-root">
        <!-- Main Content Area: Split View (Now Playing + Playlist) -->
        <div class="flex-1 flex overflow-hidden">
          <!-- Left: Now Playing Player Card -->
          <div class="w-1/2 p-4 flex flex-col items-center justify-center text-center border-r border-slate-800 space-y-3">
            <div class="relative w-40 h-40 rounded-2xl overflow-hidden shadow-2xl border border-slate-700/60 group">
              <img src="${current.coverUrl && isSafeImageUrl(current.coverUrl) ? escapeHTML(current.coverUrl) : ''}" alt="Album Art" id="media-art" class="w-full h-full object-cover transition duration-500 group-hover:scale-105" />
              <div class="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent"></div>
              <div class="absolute bottom-2 left-2 text-[10px] font-mono text-sky-400 bg-slate-900/80 px-2 py-0.5 rounded-md">
                ${escapeHTML(current.genre)}
              </div>
            </div>

            <div class="space-y-0.5 max-w-xs">
              <h3 class="font-bold text-sm text-white truncate" id="media-title">${escapeHTML(current.title)}</h3>
              <p class="text-[11px] text-slate-400 truncate" id="media-artist">${escapeHTML(current.artist)}</p>
            </div>

            <!-- Visualizer Waveform Canvas -->
            <div class="w-48 h-10 bg-slate-900/50 rounded-xl overflow-hidden p-1 flex items-center justify-center border border-slate-800">
              <canvas id="media-visualizer-canvas" width="180" height="32" class="w-full h-full"></canvas>
            </div>
          </div>

          <!-- Right: Playlist Queue -->
          <div class="w-1/2 flex flex-col bg-slate-900/40">
            <div class="p-3 border-b border-slate-800 flex items-center justify-between text-xs">
              <span class="font-semibold text-slate-300">Playlist Queue</span>
              <span class="text-[10px] text-slate-500 font-mono">${soundSystem.playlist.length} Tracks</span>
            </div>
            <div class="flex-1 overflow-y-auto divide-y divide-slate-800/40 p-1" id="media-playlist-container">
              <!-- Rendered via JS -->
            </div>
          </div>
        </div>

        <!-- Bottom Transport Bar -->
        <div class="h-20 bg-slate-900 border-t border-slate-800 px-4 flex flex-col justify-center space-y-1.5">
          <!-- Time Scrub Bar -->
          <div class="flex items-center space-x-2 text-[10px] font-mono text-slate-400">
            <span id="media-time-current" class="w-8 text-right">0:00</span>
            <input type="range" id="media-scrub-slider" min="0" max="${current.duration}" value="${state.currentTime}"
              oninput="window.MashMediaCtrl.onSeek(this.value)"
              class="flex-1 h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-sky-400" />
            <span id="media-time-total" class="w-8">${formatTime(current.duration)}</span>
          </div>

          <!-- Controls & Volume -->
          <div class="flex items-center justify-between">
            <!-- Left Info -->
            <div class="text-[10px] text-slate-400 truncate w-32">
              <span id="media-status-text">${state.isPlaying ? '▶ Now Playing' : '⏸ Paused'}</span>
            </div>

            <!-- Center Buttons -->
            <div class="flex items-center space-x-3">
              <button onclick="window.MashMediaCtrl.prev()" title="Previous Track"
                class="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition cursor-pointer">
                <i data-lucide="skip-back" class="w-4 h-4"></i>
              </button>
              <button onclick="window.MashMediaCtrl.togglePlay()" title="Play / Pause" id="media-play-btn"
                class="w-10 h-10 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 flex items-center justify-center transition shadow-lg cursor-pointer">
                <i data-lucide="${state.isPlaying ? 'pause' : 'play'}" class="w-5 h-5 fill-current"></i>
              </button>
              <button onclick="window.MashMediaCtrl.next()" title="Next Track"
                class="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition cursor-pointer">
                <i data-lucide="skip-forward" class="w-4 h-4"></i>
              </button>
            </div>

            <!-- Right Volume -->
            <div class="flex items-center space-x-2 w-32 justify-end">
              <button onclick="window.MashMediaCtrl.toggleMute()" class="text-slate-400 hover:text-white transition cursor-pointer" title="Mute/Unmute">
                <i data-lucide="${state.isMuted ? 'volume-x' : 'volume-2'}" class="w-4 h-4" id="media-vol-icon"></i>
              </button>
              <input type="range" min="0" max="1" step="0.05" value="${state.volume}"
                oninput="window.MashMediaCtrl.onVolume(this.value)"
                class="w-16 h-1 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-sky-400" />
            </div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashMediaCtrl = {
      unsubscribe: null as any,
      visAnimId: null as any,
      lastTrackId: '',

      init() {
        this.renderPlaylist();
        this.unsubscribe = soundSystem.subscribe(() => {
          this.syncUI();
        });
        this.startVisualizer();
      },

      renderPlaylist() {
        const container = document.getElementById('media-playlist-container');
        if (!container) return;

        const current = soundSystem.getCurrentTrack();

        container.innerHTML = soundSystem.playlist.map((track, i) => {
          const isSelected = track.id === current.id;
          return `
            <div onclick="window.MashMediaCtrl.selectTrack(${i})"
              class="p-2.5 rounded-xl flex items-center justify-between cursor-pointer transition ${isSelected ? 'bg-sky-950/60 border border-sky-800/60' : 'hover:bg-slate-800/40'}">
              <div class="flex items-center space-x-2.5 truncate">
                <div class="w-7 h-7 rounded-lg overflow-hidden shrink-0">
                  <img src="${track.coverUrl && isSafeImageUrl(track.coverUrl) ? escapeHTML(track.coverUrl) : ''}" class="w-full h-full object-cover" />
                </div>
                <div class="truncate">
                  <div class="font-medium text-xs text-white truncate ${isSelected ? 'text-sky-400 font-semibold' : ''}">${escapeHTML(track.title)}</div>
                  <div class="text-[10px] text-slate-400 truncate">${escapeHTML(track.artist)}</div>
                </div>
              </div>
              <span class="text-[10px] font-mono text-slate-500">${formatTime(track.duration)}</span>
            </div>
          `;
        }).join('');
      },

      syncUI() {
        const state = soundSystem.getPlaybackState();
        const current = state.track;

        const titleEl = document.getElementById('media-title');
        const artistEl = document.getElementById('media-artist');
        const artEl = document.getElementById('media-art') as HTMLImageElement | null;
        const curTimeEl = document.getElementById('media-time-current');
        const totalTimeEl = document.getElementById('media-time-total');
        const slider = document.getElementById('media-scrub-slider') as HTMLInputElement | null;
        const playBtn = document.getElementById('media-play-btn');
        const statusEl = document.getElementById('media-status-text');

        if (titleEl) titleEl.innerText = current.title;
        if (artistEl) artistEl.innerText = current.artist;
        if (artEl && current.coverUrl && isSafeImageUrl(current.coverUrl) && artEl.src !== current.coverUrl) artEl.src = current.coverUrl;
        if (curTimeEl) curTimeEl.innerText = formatTime(state.currentTime);
        if (totalTimeEl) totalTimeEl.innerText = formatTime(current.duration);
        if (slider) {
          slider.max = current.duration.toString();
          slider.value = state.currentTime.toString();
        }
        if (statusEl) {
          statusEl.innerText = state.isPlaying ? '▶ Now Playing' : '⏸ Paused';
        }
        if (playBtn) {
          playBtn.innerHTML = `<i data-lucide="${state.isPlaying ? 'pause' : 'play'}" class="w-5 h-5 fill-current"></i>`;
          refreshIcons(playBtn);
        }
        if (this.lastTrackId !== current.id) {
          this.lastTrackId = current.id;
          this.renderPlaylist();
        }
      },

      startVisualizer() {
        const canvas = document.getElementById('media-visualizer-canvas') as HTMLCanvasElement | null;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const animate = () => {
          this.visAnimId = requestAnimationFrame(animate);
          const state = soundSystem.getPlaybackState();
          ctx.clearRect(0, 0, canvas.width, canvas.height);

          const bars = 16;
          const barWidth = 8;
          const gap = 3;

          for (let i = 0; i < bars; i++) {
            let height = 3;
            if (state.isPlaying) {
              const freq = (Math.sin(Date.now() / 150 + i * 0.8) + 1.2) * 0.45;
              height = Math.max(4, Math.floor(freq * canvas.height * 0.85));
            }
            const x = i * (barWidth + gap) + 4;
            const y = canvas.height - height;

            ctx.fillStyle = state.isPlaying ? '#38bdf8' : '#475569';
            ctx.fillRect(x, y, barWidth, height);
          }
        };

        animate();
      },

      selectTrack(idx: number) {
        soundSystem.playTrack(idx);
      },

      togglePlay() {
        soundSystem.togglePlayPause();
      },

      next() {
        soundSystem.nextTrack();
      },

      prev() {
        soundSystem.prevTrack();
      },

      onSeek(val: string) {
        soundSystem.seek(parseInt(val, 10));
      },

      onVolume(val: string) {
        soundSystem.setVolume(parseFloat(val));
      },

      toggleMute() {
        soundSystem.toggleMute();
      }
    };

    (window as any).MashMediaCtrl.init();
    refreshIcons(document.getElementById('mash-media-root'));
  },
  onClose() {
    const ctrl = (window as any).MashMediaCtrl;
    if (ctrl?.unsubscribe) {
      ctrl.unsubscribe();
      ctrl.unsubscribe = null;
    }
    if (ctrl?.visAnimId) {
      cancelAnimationFrame(ctrl.visAnimId);
      ctrl.visAnimId = null;
    }
  }
};

function formatTime(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}
