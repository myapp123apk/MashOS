import type { AppDefinition } from '../core/types.ts';
import { evaluateMathExpression } from '../core/utils.ts';

export const clockApp: AppDefinition = {
  id: 'clock',
  name: 'Clock',
  icon: 'clock-3',
  width: '420px',
  height: '380px',
  render() {
    return `
      <div class="flex flex-col h-full bg-gray-950 text-white select-none" id="mash-clock-app">
        <!-- Tab Header -->
        <div class="h-10 bg-gray-900 border-b border-gray-800 px-4 flex items-center justify-around text-xs font-semibold text-gray-400">
          <button onclick="window.MashClockAppCtrl.switchTab('world')" id="clock-tab-world" class="hover:text-white transition py-2 text-white border-b-2 border-blue-500 cursor-pointer">World Clock</button>
          <button onclick="window.MashClockAppCtrl.switchTab('stopwatch')" id="clock-tab-stopwatch" class="hover:text-white transition py-2 cursor-pointer">Stopwatch</button>
          <button onclick="window.MashClockAppCtrl.switchTab('timer')" id="clock-tab-timer" class="hover:text-white transition py-2 cursor-pointer">Timer</button>
        </div>

        <!-- World Clock Tab -->
        <div class="flex-1 flex flex-col items-center justify-center p-6 text-center" id="clock-pane-world">
          <div id="mash-clock-app-large" class="text-5xl font-extralight tracking-tight font-mono text-blue-400">--:--:--</div>
          <div id="mash-clock-app-date" class="text-xs text-gray-400 mt-2 font-medium"></div>

          <div class="mt-6 p-3 bg-gray-900 rounded-xl border border-gray-800 text-xs w-full max-w-xs space-y-1 text-left">
            <div class="text-[10px] text-gray-400 font-semibold uppercase tracking-wider">System Timezone</div>
            <div class="font-mono text-gray-200" id="mash-clock-tz">UTC</div>
          </div>
        </div>

        <!-- Stopwatch Tab -->
        <div class="hidden flex-1 flex flex-col items-center justify-center p-6 text-center" id="clock-pane-stopwatch">
          <div id="stopwatch-display" class="text-5xl font-mono font-light tracking-tight text-emerald-400 mb-6">00:00.0</div>
          <div class="flex space-x-3">
            <button onclick="window.MashClockAppCtrl.startStopwatch()" id="stopwatch-start-btn" class="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-semibold rounded-xl text-xs transition cursor-pointer">Start</button>
            <button onclick="window.MashClockAppCtrl.resetStopwatch()" class="px-5 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 font-semibold rounded-xl text-xs transition cursor-pointer">Reset</button>
          </div>
        </div>

        <!-- Timer Tab -->
        <div class="hidden flex-1 flex flex-col items-center justify-center p-6 text-center" id="clock-pane-timer">
          <div id="timer-display" class="text-5xl font-mono font-light tracking-tight text-amber-400 mb-4">05:00</div>
          <div class="flex items-center space-x-2 mb-6">
            <button onclick="window.MashClockAppCtrl.setTimer(1)" class="px-3 py-1 bg-gray-900 hover:bg-gray-800 border border-gray-800 rounded text-xs cursor-pointer">1 min</button>
            <button onclick="window.MashClockAppCtrl.setTimer(5)" class="px-3 py-1 bg-gray-900 hover:bg-gray-800 border border-gray-800 rounded text-xs cursor-pointer">5 min</button>
            <button onclick="window.MashClockAppCtrl.setTimer(15)" class="px-3 py-1 bg-gray-900 hover:bg-gray-800 border border-gray-800 rounded text-xs cursor-pointer">15 min</button>
          </div>
          <div class="flex space-x-3">
            <button onclick="window.MashClockAppCtrl.toggleTimer()" id="timer-start-btn" class="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-xl text-xs transition cursor-pointer">Start</button>
            <button onclick="window.MashClockAppCtrl.resetTimer()" class="px-5 py-2 bg-gray-800 hover:bg-gray-700 text-gray-300 font-semibold rounded-xl text-xs transition cursor-pointer">Reset</button>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashClockAppCtrl = {
      activeTab: 'world',
      swTimer: null as any,
      swElapsed: 0,
      swRunning: false,

      tmTimer: null as any,
      tmSeconds: 300,
      tmRunning: false,
      worldClockTimer: null as any,

      init() {
        this.updateWorldClock();
        if (this.worldClockTimer) clearInterval(this.worldClockTimer);
        this.worldClockTimer = setInterval(() => this.updateWorldClock(), 1000);
      },

      switchTab(tab: 'world' | 'stopwatch' | 'timer') {
        this.activeTab = tab;
        ['world', 'stopwatch', 'timer'].forEach(t => {
          const btn = document.getElementById(`clock-tab-${t}`);
          const pane = document.getElementById(`clock-pane-${t}`);
          if (btn && pane) {
            if (t === tab) {
              btn.className = "hover:text-white transition py-2 text-white border-b-2 border-blue-500 cursor-pointer";
              pane.classList.remove('hidden');
            } else {
              btn.className = "hover:text-white transition py-2 cursor-pointer";
              pane.classList.add('hidden');
            }
          }
        });
      },

      updateWorldClock() {
        const timeEl = document.getElementById('mash-clock-app-large');
        const dateEl = document.getElementById('mash-clock-app-date');
        const tzEl = document.getElementById('mash-clock-tz');
        const now = new Date();

        if (timeEl) timeEl.innerText = now.toLocaleTimeString();
        if (dateEl) {
          dateEl.innerText = now.toLocaleDateString(undefined, {
            weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
          });
        }
        if (tzEl) tzEl.innerText = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      },

      startStopwatch() {
        const btn = document.getElementById('stopwatch-start-btn');
        if (this.swRunning) {
          clearInterval(this.swTimer);
          this.swRunning = false;
          if (btn) btn.innerText = "Resume";
        } else {
          this.swRunning = true;
          if (btn) btn.innerText = "Pause";
          const startTime = Date.now() - this.swElapsed;
          this.swTimer = setInterval(() => {
            this.swElapsed = Date.now() - startTime;
            const display = document.getElementById('stopwatch-display');
            if (display) {
              const ms = Math.floor((this.swElapsed % 1000) / 100);
              const sec = Math.floor((this.swElapsed / 1000) % 60);
              const min = Math.floor((this.swElapsed / (1000 * 60)) % 60);
              display.innerText = `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${ms}`;
            }
          }, 100);
        }
      },

      resetStopwatch() {
        clearInterval(this.swTimer);
        this.swRunning = false;
        this.swElapsed = 0;
        const display = document.getElementById('stopwatch-display');
        const btn = document.getElementById('stopwatch-start-btn');
        if (display) display.innerText = "00:00.0";
        if (btn) btn.innerText = "Start";
      },

      setTimer(minutes: number) {
        this.resetTimer();
        this.tmSeconds = minutes * 60;
        this.updateTimerDisplay();
      },

      updateTimerDisplay() {
        const display = document.getElementById('timer-display');
        if (display) {
          const min = Math.floor(this.tmSeconds / 60);
          const sec = this.tmSeconds % 60;
          display.innerText = `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
        }
      },

      toggleTimer() {
        const btn = document.getElementById('timer-start-btn');
        if (this.tmRunning) {
          clearInterval(this.tmTimer);
          this.tmRunning = false;
          if (btn) btn.innerText = "Resume";
        } else {
          this.tmRunning = true;
          if (btn) btn.innerText = "Pause";
          this.tmTimer = setInterval(() => {
            if (this.tmSeconds > 0) {
              this.tmSeconds--;
              this.updateTimerDisplay();
            } else {
              clearInterval(this.tmTimer);
              this.tmRunning = false;
              (window as any).MashCore?.notifications?.add("Timer Finished", "Your countdown timer has expired.", 'warning');
              if (btn) btn.innerText = "Start";
            }
          }, 1000);
        }
      },

      resetTimer() {
        clearInterval(this.tmTimer);
        this.tmRunning = false;
        this.tmSeconds = 300;
        this.updateTimerDisplay();
        const btn = document.getElementById('timer-start-btn');
        if (btn) btn.innerText = "Start";
      }
    };

    window.MashClockAppCtrl.init();
  },
  onClose() {
    const ctrl = (window as any).MashClockAppCtrl;
    if (ctrl?.worldClockTimer) {
      clearInterval(ctrl.worldClockTimer);
      ctrl.worldClockTimer = null;
    }
    if (ctrl?.swTimer) {
      clearInterval(ctrl.swTimer);
      ctrl.swTimer = null;
      ctrl.swRunning = false;
    }
    if (ctrl?.tmTimer) {
      clearInterval(ctrl.tmTimer);
      ctrl.tmTimer = null;
      ctrl.tmRunning = false;
    }
  }
};

export const calculatorApp: AppDefinition = {
  id: 'calculator',
  name: 'Calculator',
  icon: 'calculator',
  width: '300px',
  height: '420px',
  render() {
    return `
      <div class="flex-1 bg-gray-900 p-4 flex flex-col h-full text-white select-none">
        <div id="calc-display" class="text-right text-4xl font-light h-20 flex items-end justify-end mb-3 pr-2 overflow-x-auto text-emerald-400 font-mono">0</div>
        <div class="grid grid-cols-4 gap-2 flex-1 text-sm font-semibold">
          <button onclick="window.MashCalcCtrl.press('C')" class="bg-gray-700 hover:bg-gray-600 rounded-xl cursor-pointer">C</button>
          <button onclick="window.MashCalcCtrl.press('(')" class="bg-gray-700 hover:bg-gray-600 rounded-xl cursor-pointer">(</button>
          <button onclick="window.MashCalcCtrl.press(')')" class="bg-gray-700 hover:bg-gray-600 rounded-xl cursor-pointer">)</button>
          <button onclick="window.MashCalcCtrl.press('/')" class="bg-amber-600 hover:bg-amber-700 rounded-xl cursor-pointer">÷</button>

          <button onclick="window.MashCalcCtrl.press('7')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">7</button>
          <button onclick="window.MashCalcCtrl.press('8')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">8</button>
          <button onclick="window.MashCalcCtrl.press('9')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">9</button>
          <button onclick="window.MashCalcCtrl.press('*')" class="bg-amber-600 hover:bg-amber-700 rounded-xl cursor-pointer">×</button>

          <button onclick="window.MashCalcCtrl.press('4')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">4</button>
          <button onclick="window.MashCalcCtrl.press('5')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">5</button>
          <button onclick="window.MashCalcCtrl.press('6')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">6</button>
          <button onclick="window.MashCalcCtrl.press('-')" class="bg-amber-600 hover:bg-amber-700 rounded-xl cursor-pointer">−</button>

          <button onclick="window.MashCalcCtrl.press('1')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">1</button>
          <button onclick="window.MashCalcCtrl.press('2')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">2</button>
          <button onclick="window.MashCalcCtrl.press('3')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">3</button>
          <button onclick="window.MashCalcCtrl.press('+')" class="bg-amber-600 hover:bg-amber-700 rounded-xl cursor-pointer">+</button>

          <button onclick="window.MashCalcCtrl.press('0')" class="col-span-2 bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">0</button>
          <button onclick="window.MashCalcCtrl.press('.')" class="bg-gray-800 hover:bg-gray-700 rounded-xl cursor-pointer">.</button>
          <button onclick="window.MashCalcCtrl.press('=')" class="bg-emerald-600 hover:bg-emerald-700 rounded-xl cursor-pointer">=</button>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashCalcCtrl = {
      expr: '0',
      press(key: string) {
        const display = document.getElementById('calc-display');
        if (!display) return;

        if (key === 'C') {
          this.expr = '0';
        } else if (key === '=') {
          try {
            const sanitized = this.expr.replace(/×/g, '*').replace(/÷/g, '/');
            const res = evaluateMathExpression(sanitized);
            this.expr = String(Math.round(res * 100000) / 100000);
          } catch {
            this.expr = 'Error';
          }
        } else {
          if (this.expr === '0' || this.expr === 'Error') {
            this.expr = key;
          } else {
            this.expr += key;
          }
        }
        display.innerText = this.expr;
      }
    };
  }
};
