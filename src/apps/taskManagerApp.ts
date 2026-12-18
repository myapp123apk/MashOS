// MashOS Interactive Task Manager & Performance Monitor
import { processManager } from '../core/processManager.ts';
import type { AppDefinition } from '../core/types.ts';
import { escapeHTML, refreshIcons } from '../core/utils.ts';

export const taskManagerApp: AppDefinition = {
  id: 'taskmanager',
  name: 'Task Manager',
  icon: 'activity',
  width: '680px',
  height: '480px',
  render() {
    const metrics = processManager.getMetrics();
    const procs = processManager.getProcesses();

    return `
      <div class="flex flex-col h-full bg-slate-900 text-slate-100 font-sans text-xs select-none" id="mash-taskmgr-root">
        <!-- Window Sub-Header Tabs -->
        <div class="h-10 bg-slate-950 border-b border-slate-800 px-3 flex items-center justify-between">
          <div class="flex items-center space-x-1" id="taskmgr-tabs">
            <button onclick="window.MashTaskMgrCtrl.switchTab('processes')" id="tab-btn-processes"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-sky-400 transition cursor-pointer">
              Processes (${procs.length})
            </button>
            <button onclick="window.MashTaskMgrCtrl.switchTab('performance')" id="tab-btn-performance"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 transition cursor-pointer">
              Performance & Graphs
            </button>
            <button onclick="window.MashTaskMgrCtrl.switchTab('details')" id="tab-btn-details"
              class="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 transition cursor-pointer">
              System Telemetry
            </button>
          </div>
          <div class="flex items-center space-x-2">
            <input type="text" id="taskmgr-search" placeholder="Filter processes..."
              oninput="window.MashTaskMgrCtrl.filterQuery = this.value; window.MashTaskMgrCtrl.renderProcessesList();"
              class="h-6 w-36 px-2 text-[11px] bg-slate-800 border border-slate-700 rounded-md text-slate-200 placeholder-slate-500 outline-none focus:border-sky-500" />
          </div>
        </div>

        <!-- TAB 1: PROCESSES -->
        <div id="pane-processes" class="flex-1 flex flex-col overflow-hidden">
          <!-- Summary Cards -->
          <div class="p-3 bg-slate-900/60 border-b border-slate-800/80 grid grid-cols-4 gap-2 text-center text-xs">
            <div class="p-2 bg-slate-800/60 rounded-xl border border-slate-700/60">
              <div class="text-[10px] text-slate-400 font-medium">CPU Utilization</div>
              <div class="text-sm font-bold text-sky-400 font-mono tabular-nums" id="tm-cpu-stat">${metrics.cpuUsage}%</div>
            </div>
            <div class="p-2 bg-slate-800/60 rounded-xl border border-slate-700/60">
              <div class="text-[10px] text-slate-400 font-medium">RAM Allocation</div>
              <div class="text-sm font-bold text-emerald-400 font-mono tabular-nums" id="tm-mem-stat">${metrics.memoryUsedMb} MB</div>
            </div>
            <div class="p-2 bg-slate-800/60 rounded-xl border border-slate-700/60">
              <div class="text-[10px] text-slate-400 font-medium">Virtual Memory</div>
              <div class="text-sm font-bold text-indigo-400 font-mono tabular-nums">${metrics.memoryTotalMb} MB</div>
            </div>
            <div class="p-2 bg-slate-800/60 rounded-xl border border-slate-700/60">
              <div class="text-[10px] text-slate-400 font-medium">Active Tasks</div>
              <div class="text-sm font-bold text-amber-400 font-mono tabular-nums" id="tm-tasks-stat">${metrics.activeProcesses}</div>
            </div>
          </div>

          <!-- Process Table Header -->
          <div class="px-4 py-2 bg-slate-950/80 border-b border-slate-800 text-[11px] font-semibold text-slate-400 grid grid-cols-12 gap-2">
            <div class="col-span-1">PID</div>
            <div class="col-span-5">Process Name</div>
            <div class="col-span-2 text-right">CPU %</div>
            <div class="col-span-2 text-right">Memory</div>
            <div class="col-span-2 text-center">Action</div>
          </div>

          <!-- Process List Rows -->
          <div class="flex-1 overflow-y-auto divide-y divide-slate-800/60 font-mono text-[11px]" id="taskmgr-proc-rows">
            <!-- Dynamically populated -->
          </div>
        </div>

        <!-- TAB 2: PERFORMANCE -->
        <div id="pane-performance" class="hidden flex-1 p-4 overflow-y-auto space-y-4">
          <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
            <!-- CPU Sparkline Canvas Card -->
            <div class="p-3.5 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
              <div class="flex items-center justify-between text-xs font-semibold">
                <span class="text-sky-400 flex items-center space-x-1.5">
                  <i data-lucide="cpu" class="w-4 h-4"></i>
                  <span>CPU Usage (History)</span>
                </span>
                <span class="font-mono text-sky-400" id="perf-cpu-val">${metrics.cpuUsage}%</span>
              </div>
              <div class="h-32 w-full bg-slate-900/60 rounded-xl overflow-hidden border border-slate-800/60 p-1 flex items-center justify-center">
                <canvas id="canvas-cpu-history" width="300" height="120" class="w-full h-full"></canvas>
              </div>
              <div class="flex justify-between text-[10px] text-slate-500 font-mono">
                <span>60s ago</span>
                <span>Current Load</span>
              </div>
            </div>

            <!-- Memory Sparkline Canvas Card -->
            <div class="p-3.5 bg-slate-950 rounded-2xl border border-slate-800 space-y-2">
              <div class="flex items-center justify-between text-xs font-semibold">
                <span class="text-emerald-400 flex items-center space-x-1.5">
                  <i data-lucide="hard-drive" class="w-4 h-4"></i>
                  <span>RAM Memory Load</span>
                </span>
                <span class="font-mono text-emerald-400" id="perf-mem-val">${metrics.memoryUsedMb} MB</span>
              </div>
              <div class="h-32 w-full bg-slate-900/60 rounded-xl overflow-hidden border border-slate-800/60 p-1 flex items-center justify-center">
                <canvas id="canvas-mem-history" width="300" height="120" class="w-full h-full"></canvas>
              </div>
              <div class="flex justify-between text-[10px] text-slate-500 font-mono">
                <span>Virtual Pool 4096 MB</span>
                <span>In-Use Heap</span>
              </div>
            </div>
          </div>

          <!-- System Specs Matrix -->
          <div class="p-3.5 bg-slate-950 rounded-2xl border border-slate-800 text-xs">
            <h4 class="font-semibold text-slate-300 mb-2.5">Operating System Metrics</h4>
            <div class="grid grid-cols-2 sm:grid-cols-3 gap-3 text-slate-400 font-mono text-[11px]">
              <div>Kernel: <span class="text-slate-200">x86_64 Browser Host</span></div>
              <div>Thread Pools: <span class="text-slate-200">16 Web Workers</span></div>
              <div>System Uptime: <span class="text-slate-200" id="perf-uptime-val">Loading...</span></div>
              <div>Storage Engine: <span class="text-slate-200">IndexedDB + Cloud Sync</span></div>
              <div>Compositor: <span class="text-slate-200">Hardware Accel CSS3</span></div>
              <div>Security State: <span class="text-emerald-400">Sandboxed Protected</span></div>
            </div>
          </div>
        </div>

        <!-- TAB 3: SYSTEM TELEMETRY -->
        <div id="pane-details" class="hidden flex-1 p-4 overflow-y-auto space-y-3 text-xs">
          <div class="bg-slate-950 p-4 rounded-2xl border border-slate-800 space-y-3">
            <h4 class="font-bold text-slate-200 text-sm">MashOS 1.8.0 Cloud Kernel Telemetry</h4>
            <p class="text-slate-400 leading-relaxed text-[11px]">
              Every open application window in MashOS runs inside an isolated process container registered with the central ProcessManager. Terminating an application halts its state thread and frees window DOM nodes.
            </p>
            <div class="pt-2 border-t border-slate-800 flex items-center justify-between">
              <span class="text-slate-400">Crash Protection Daemon:</span>
              <span class="text-emerald-400 font-semibold font-mono">ACTIVE (Auto-Recovery Ready)</span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-slate-400">Virtual File System Cache:</span>
              <span class="text-sky-400 font-semibold font-mono">Synchronized Local/Cloud</span>
            </div>
            <div class="flex items-center justify-between">
              <span class="text-slate-400">Web Audio Bus Engine:</span>
              <span class="text-amber-400 font-semibold font-mono">Online (48.0 kHz 32-bit Float)</span>
            </div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashTaskMgrCtrl = {
      activeTab: 'processes',
      filterQuery: '',
      unsubscribe: null as any,

      init() {
        this.renderProcessesList();
        this.unsubscribe = processManager.subscribe(() => {
          this.updateMetricsUI();
          if (this.activeTab === 'processes') {
            this.renderProcessesList();
          } else if (this.activeTab === 'performance') {
            this.drawCharts();
          }
        });
      },

      switchTab(tab: string) {
        this.activeTab = tab;
        ['processes', 'performance', 'details'].forEach(t => {
          const pane = document.getElementById(`pane-${t}`);
          const btn = document.getElementById(`tab-btn-${t}`);
          if (pane) pane.classList.toggle('hidden', t !== tab);
          if (btn) {
            if (t === tab) {
              btn.className = "px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-800 text-sky-400 transition cursor-pointer";
            } else {
              btn.className = "px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-400 hover:text-slate-200 transition cursor-pointer";
            }
          }
        });

        if (tab === 'performance') {
          setTimeout(() => this.drawCharts(), 50);
        }
      },

      renderProcessesList() {
        const container = document.getElementById('taskmgr-proc-rows');
        if (!container) return;

        let procs = processManager.getProcesses();
        if (this.filterQuery.trim()) {
          const q = this.filterQuery.trim().toLowerCase();
          procs = procs.filter(p => p.name.toLowerCase().includes(q) || p.pid.toString().includes(q));
        }

        container.innerHTML = procs.map(p => {
          const isSystem = p.pid <= 4;
          return `
            <div class="px-4 py-2 hover:bg-slate-800/40 grid grid-cols-12 gap-2 items-center transition">
              <div class="col-span-1 text-slate-500">${p.pid}</div>
              <div class="col-span-5 flex items-center space-x-2 truncate">
                <span class="w-1.5 h-1.5 rounded-full ${isSystem ? 'bg-indigo-400' : 'bg-emerald-400'}"></span>
                <span class="text-slate-200 font-sans font-medium truncate" title="${escapeHTML(p.name)}">${escapeHTML(p.name)}</span>
                ${isSystem ? '<span class="text-[9px] text-slate-500 font-sans px-1 rounded bg-slate-800">system</span>' : ''}
              </div>
              <div class="col-span-2 text-right text-sky-400 tabular-nums">${p.cpuPercent.toFixed(1)}%</div>
              <div class="col-span-2 text-right text-emerald-400 tabular-nums">${p.memoryMb} MB</div>
              <div class="col-span-2 flex justify-center">
                ${isSystem ? `
                  <span class="text-[10px] text-slate-600 font-sans">Protected</span>
                ` : `
                  <button data-pid="${p.pid}" data-name="${escapeHTML(p.name)}"
                    onclick="window.MashTaskMgrCtrl.endTask(Number(this.dataset.pid), this.dataset.name || '')"
                    class="px-2 py-0.5 bg-rose-600/30 hover:bg-rose-600 text-rose-200 rounded font-sans text-[10px] font-medium transition cursor-pointer">
                    End Task
                  </button>
                `}
              </div>
            </div>
          `;
        }).join('');
      },

      updateMetricsUI() {
        const m = processManager.getMetrics();
        const cpuEl = document.getElementById('tm-cpu-stat');
        const memEl = document.getElementById('tm-mem-stat');
        const tasksEl = document.getElementById('tm-tasks-stat');
        const perfCpu = document.getElementById('perf-cpu-val');
        const perfMem = document.getElementById('perf-mem-val');
        const uptimeEl = document.getElementById('perf-uptime-val');

        if (cpuEl) cpuEl.innerText = `${m.cpuUsage}%`;
        if (memEl) memEl.innerText = `${m.memoryUsedMb} MB`;
        if (tasksEl) tasksEl.innerText = `${m.activeProcesses}`;
        if (perfCpu) perfCpu.innerText = `${m.cpuUsage}%`;
        if (perfMem) perfMem.innerText = `${m.memoryUsedMb} MB`;

        if (uptimeEl) {
          const s = m.uptimeSeconds;
          const h = Math.floor(s / 3600);
          const min = Math.floor((s % 3600) / 60);
          const sec = s % 60;
          uptimeEl.innerText = `${h}h ${min}m ${sec}s`;
        }
      },

      drawCharts() {
        const m = processManager.getMetrics();
        this.renderSparkline('canvas-cpu-history', m.cpuHistory, '#38bdf8', 100);
        this.renderSparkline('canvas-mem-history', m.memoryHistory, '#34d399', 4096);
      },

      renderSparkline(canvasId: string, data: number[], color: string, maxVal: number) {
        const canvas = document.getElementById(canvasId) as HTMLCanvasElement | null;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const w = canvas.width;
        const h = canvas.height;
        ctx.clearRect(0, 0, w, h);

        if (data.length < 2) return;

        // Draw horizontal grid lines
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, h * 0.25); ctx.lineTo(w, h * 0.25);
        ctx.moveTo(0, h * 0.5); ctx.lineTo(w, h * 0.5);
        ctx.moveTo(0, h * 0.75); ctx.lineTo(w, h * 0.75);
        ctx.stroke();

        // Draw filled gradient area
        const stepX = w / (data.length - 1);
        ctx.beginPath();
        data.forEach((val, i) => {
          const norm = Math.min(1, Math.max(0, val / maxVal));
          const y = h - norm * (h - 8) - 4;
          if (i === 0) ctx.moveTo(0, y);
          else ctx.lineTo(i * stepX, y);
        });

        // Save path for stroke
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.stroke();

        // Fill area beneath
        ctx.lineTo(w, h);
        ctx.lineTo(0, h);
        ctx.closePath();
        ctx.fillStyle = color.replace(')', ', 0.15)').replace('rgb', 'rgba').replace('#38bdf8', 'rgba(56, 189, 248, 0.15)').replace('#34d399', 'rgba(52, 211, 153, 0.15)');
        ctx.fill();
      },

      endTask(pid: number, _name: string) {
        const ok = processManager.killProcess(pid);
        if (ok) {
          this.renderProcessesList();
        }
      }
    };

    (window as any).MashTaskMgrCtrl.init();
    refreshIcons(document.getElementById('mash-taskmgr-root'));
  },
  onClose() {
    if ((window as any).MashTaskMgrCtrl?.unsubscribe) {
      (window as any).MashTaskMgrCtrl.unsubscribe();
      (window as any).MashTaskMgrCtrl.unsubscribe = null;
    }
  }
};
