// MashOS Focus Timer & Pomodoro Clock Application
import { soundSystem } from '../core/soundSystem.ts';
import { notifications } from '../core/notifications.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

export const focusTimerApp: AppDefinition = {
  id: 'focustimer',
  name: 'Focus Timer',
  icon: 'timer',
  width: '560px',
  height: '460px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none" id="mash-focus-root">
        <!-- Interval Selector Tabs -->
        <div class="h-10 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between">
          <div class="flex items-center space-x-1.5" id="focus-modes">
            <button onclick="window.MashFocusCtrl.setMode('pomodoro')" id="focus-btn-pomodoro"
              class="px-3 py-1 rounded-lg text-xs font-semibold bg-sky-600 text-white transition cursor-pointer">
              Focus (25m)
            </button>
            <button onclick="window.MashFocusCtrl.setMode('short')" id="focus-btn-short"
              class="px-3 py-1 rounded-lg text-xs font-semibold text-slate-400 hover:text-white transition cursor-pointer">
              Short Break (5m)
            </button>
            <button onclick="window.MashFocusCtrl.setMode('long')" id="focus-btn-long"
              class="px-3 py-1 rounded-lg text-xs font-semibold text-slate-400 hover:text-white transition cursor-pointer">
              Long Break (15m)
            </button>
          </div>
          <span class="text-[10px] text-slate-400 font-mono" id="focus-completed-label">0 Cycles Done</span>
        </div>

        <!-- Center Timer Dial -->
        <div class="flex-1 flex flex-col items-center justify-center p-6 space-y-4">
          <div class="relative w-48 h-48 flex items-center justify-center">
            <!-- Circular SVG Progress -->
            <svg class="w-full h-full -rotate-90" viewBox="0 0 100 100">
              <circle cx="50" cy="50" r="44" stroke="#1e293b" stroke-width="6" fill="transparent" />
              <circle id="focus-progress-circle" cx="50" cy="50" r="44" stroke="#38bdf8" stroke-width="6" fill="transparent"
                stroke-dasharray="276.46" stroke-dashoffset="0" stroke-linecap="round" class="transition-all duration-300" />
            </svg>

            <div class="absolute flex flex-col items-center justify-center text-center">
              <span class="text-4xl font-extrabold font-mono tracking-tight text-white" id="focus-time-display">25:00</span>
              <span class="text-[11px] text-slate-400 font-medium uppercase tracking-wider mt-1" id="focus-mode-label">Focus Session</span>
            </div>
          </div>

          <!-- Controls -->
          <div class="flex items-center space-x-3">
            <button onclick="window.MashFocusCtrl.toggleTimer()" id="focus-start-btn"
              class="px-6 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-xl font-bold text-xs transition cursor-pointer shadow-md">
              Start Focus
            </button>
            <button onclick="window.MashFocusCtrl.resetTimer()"
              class="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-semibold text-xs transition cursor-pointer">
              Reset
            </button>
          </div>
        </div>

        <!-- Mini Tasks Checklist -->
        <div class="h-28 bg-slate-900 border-t border-slate-800 p-3 flex flex-col">
          <div class="flex items-center justify-between pb-1.5 border-b border-slate-800">
            <span class="text-[11px] font-semibold text-slate-300">Session Goal & Tasks</span>
            <input type="text" id="focus-task-input" placeholder="Add task and press Enter..."
              onkeydown="if(event.key==='Enter') window.MashFocusCtrl.addTask(this)"
              class="bg-slate-800 text-[10px] px-2 py-0.5 rounded-md outline-none text-white border border-slate-700 w-48" />
          </div>
          <div class="flex-1 overflow-y-auto space-y-1 pt-1.5" id="focus-tasks-list">
            <!-- Tasks rendered here -->
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashFocusCtrl = {
      mode: 'pomodoro', // 'pomodoro' | 'short' | 'long'
      durations: { pomodoro: 1500, short: 300, long: 900 },
      remaining: 1500,
      isRunning: false,
      timerInterval: null as any,
      completedCycles: 0,
      tasks: [
        { id: 't1', text: 'Outline system architectural improvements', done: true },
        { id: 't2', text: 'Test window edge snapping and workspaces', done: false }
      ],

      init() {
        this.renderTasks();
        this.updateDisplay();
      },

      setMode(m: 'pomodoro' | 'short' | 'long') {
        this.pause();
        this.mode = m;
        this.remaining = this.durations[m];

        ['pomodoro', 'short', 'long'].forEach(name => {
          const btn = document.getElementById(`focus-btn-${name}`);
          if (btn) {
            btn.className = name === m
              ? "px-3 py-1 rounded-lg text-xs font-semibold bg-sky-600 text-white transition cursor-pointer"
              : "px-3 py-1 rounded-lg text-xs font-semibold text-slate-400 hover:text-white transition cursor-pointer";
          }
        });

        const modeLabel = document.getElementById('focus-mode-label');
        if (modeLabel) {
          modeLabel.innerText = m === 'pomodoro' ? 'Focus Session' : m === 'short' ? 'Short Break' : 'Long Break';
        }

        this.updateDisplay();
      },

      toggleTimer() {
        if (this.isRunning) this.pause();
        else this.start();
      },

      start() {
        clearInterval(this.timerInterval);
        this.isRunning = true;
        const btn = document.getElementById('focus-start-btn');
        if (btn) {
          btn.innerText = 'Pause';
          btn.className = "px-6 py-2 bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl font-bold text-xs transition cursor-pointer shadow-md";
        }

        this.timerInterval = setInterval(() => {
          if (this.remaining > 0) {
            this.remaining--;
            this.updateDisplay();
          } else {
            this.onTimerComplete();
          }
        }, 1000);
      },

      pause() {
        this.isRunning = false;
        clearInterval(this.timerInterval);
        const btn = document.getElementById('focus-start-btn');
        if (btn) {
          btn.innerText = 'Resume';
          btn.className = "px-6 py-2 bg-sky-500 hover:bg-sky-400 text-slate-950 rounded-xl font-bold text-xs transition cursor-pointer shadow-md";
        }
      },

      resetTimer() {
        this.pause();
        this.remaining = this.durations[this.mode];
        const btn = document.getElementById('focus-start-btn');
        if (btn) btn.innerText = 'Start Focus';
        this.updateDisplay();
      },

      onTimerComplete() {
        this.pause();
        soundSystem.playNotificationSound();
        const completedMode = this.mode;

        if (this.mode === 'pomodoro') {
          this.completedCycles++;
          notifications.add("Focus Session Complete", "Great job! Time for a well-deserved break.", 'success', { appId: 'focustimer' });
          const countEl = document.getElementById('focus-completed-label');
          if (countEl) countEl.innerText = `${this.completedCycles} Cycles Done`;
          this.setMode('short');
        } else {
          notifications.add("Break Complete", "Ready to start another focus block?", 'info', { appId: 'focustimer' });
          this.setMode('pomodoro');
        }
        window.dispatchEvent(new CustomEvent('mashos_focus_complete', {
          detail: { mode: completedMode, completedCycles: this.completedCycles }
        }));
      },

      updateDisplay() {
        const display = document.getElementById('focus-time-display');
        const circle = document.getElementById('focus-progress-circle');
        const m = Math.floor(this.remaining / 60);
        const s = this.remaining % 60;
        if (display) display.innerText = `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;

        if (circle) {
          const total = this.durations[this.mode];
          const circumference = 276.46;
          const offset = circumference - (this.remaining / total) * circumference;
          circle.style.strokeDashoffset = offset.toString();
        }
      },

      renderTasks() {
        const list = document.getElementById('focus-tasks-list');
        if (!list) return;

        list.innerHTML = this.tasks.map((t: any, idx: number) => `
          <div class="flex items-center justify-between text-[11px] group">
            <label class="flex items-center space-x-2 cursor-pointer truncate">
              <input type="checkbox" ${t.done ? 'checked' : ''}
                onchange="window.MashFocusCtrl.toggleTask(${idx})"
                class="rounded border-slate-700 bg-slate-800 text-sky-500 cursor-pointer" />
              <span class="${t.done ? 'line-through text-slate-500' : 'text-slate-300'} truncate">${escapeHTML(t.text)}</span>
            </label>
            <button onclick="window.MashFocusCtrl.deleteTask(${idx})" class="text-slate-600 hover:text-rose-400 opacity-0 group-hover:opacity-100 transition cursor-pointer">×</button>
          </div>
        `).join('');
      },

      addTask(input: HTMLInputElement) {
        const val = input.value.trim();
        if (!val) return;
        this.tasks.push({ id: `t-${Date.now()}`, text: val, done: false });
        input.value = '';
        this.renderTasks();
      },

      toggleTask(idx: number) {
        if (this.tasks[idx]) {
          this.tasks[idx].done = !this.tasks[idx].done;
          this.renderTasks();
        }
      },

      deleteTask(idx: number) {
        this.tasks.splice(idx, 1);
        this.renderTasks();
      }
    };

    (window as any).MashFocusCtrl.init();
    refreshIcons(document.getElementById('mash-focus-root'));
  },
  onClose() {
    const ctrl = (window as any).MashFocusCtrl;
    if (ctrl?.timerInterval) {
      clearInterval(ctrl.timerInterval);
      ctrl.timerInterval = null;
    }
    if (ctrl) ctrl.isRunning = false;
  }
};
