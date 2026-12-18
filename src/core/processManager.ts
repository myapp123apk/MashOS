// MashOS Process Manager
// Tracks system and user application processes, CPU/Memory telemetry, and process lifecycle

export interface ProcessItem {
  pid: number;
  name: string;
  appId: string;
  windowId: string;
  cpuPercent: number;
  memoryMb: number;
  startTime: number;
  state: 'running' | 'idle' | 'suspended';
  threads: number;
}

export interface SystemMetrics {
  cpuUsage: number;
  memoryUsedMb: number;
  memoryTotalMb: number;
  activeProcesses: number;
  uptimeSeconds: number;
  cpuHistory: number[];
  memoryHistory: number[];
}

class ProcessManager {
  private processes: Map<number, ProcessItem> = new Map();
  private nextPid: number = 101;
  private bootTime: number = Date.now();
  private listeners: Set<() => void> = new Set();
  private cpuHistory: number[] = Array(30).fill(12);
  private memoryHistory: number[] = Array(30).fill(180);

  constructor() {
    this.initKernelProcesses();
    this.startTelemetryLoop();
  }

  private initKernelProcesses() {
    // Standard system kernel processes
    this.processes.set(1, {
      pid: 1,
      name: 'mash-kernel',
      appId: 'kernel',
      windowId: '',
      cpuPercent: 1.2,
      memoryMb: 48,
      startTime: this.bootTime,
      state: 'running',
      threads: 4
    });

    this.processes.set(2, {
      pid: 2,
      name: 'mash-window-compositor',
      appId: 'compositor',
      windowId: '',
      cpuPercent: 2.5,
      memoryMb: 64,
      startTime: this.bootTime,
      state: 'running',
      threads: 6
    });

    this.processes.set(3, {
      pid: 3,
      name: 'mash-vfs-daemon',
      appId: 'vfs',
      windowId: '',
      cpuPercent: 0.8,
      memoryMb: 32,
      startTime: this.bootTime,
      state: 'running',
      threads: 2
    });

    this.processes.set(4, {
      pid: 4,
      name: 'mash-audio-bus',
      appId: 'audio',
      windowId: '',
      cpuPercent: 0.4,
      memoryMb: 24,
      startTime: this.bootTime,
      state: 'running',
      threads: 2
    });
  }

  private startTelemetryLoop() {
    setInterval(() => {
      // Simulate realistic fluctuation for user and system processes
      let totalCpu = 0;
      let totalMem = 0;

      this.processes.forEach((proc) => {
        if (proc.appId === 'kernel' || proc.appId === 'compositor') {
          proc.cpuPercent = parseFloat((0.8 + Math.random() * 2.5).toFixed(1));
        } else {
          // User apps fluctuate between 0.2% and 6.0% depending on active status
          const base = proc.state === 'running' ? 1.5 : 0.3;
          proc.cpuPercent = parseFloat((base + Math.random() * 3.5).toFixed(1));
        }
        totalCpu += proc.cpuPercent;
        totalMem += proc.memoryMb;
      });

      // Maintain history sparkline metrics (keep last 30 samples)
      this.cpuHistory.push(Math.min(100, Math.round(totalCpu)));
      if (this.cpuHistory.length > 30) this.cpuHistory.shift();

      this.memoryHistory.push(Math.round(totalMem));
      if (this.memoryHistory.length > 30) this.memoryHistory.shift();

      this.notifyListeners();
    }, 1500);
  }

  public registerProcess(appId: string, name: string, windowId: string): number {
    const pid = this.nextPid++;
    const memUsage = Math.floor(25 + Math.random() * 35); // 25-60MB initial
    const newProc: ProcessItem = {
      pid,
      name,
      appId,
      windowId,
      cpuPercent: parseFloat((2.0 + Math.random() * 4.0).toFixed(1)),
      memoryMb: memUsage,
      startTime: Date.now(),
      state: 'running',
      threads: Math.floor(2 + Math.random() * 3)
    };

    this.processes.set(pid, newProc);
    this.notifyListeners();
    return pid;
  }

  public unregisterByWindowId(windowId: string) {
    for (const [pid, proc] of this.processes.entries()) {
      if (proc.windowId === windowId) {
        this.processes.delete(pid);
        break;
      }
    }
    this.notifyListeners();
  }

  public killProcess(pid: number): boolean {
    const proc = this.processes.get(pid);
    if (!proc) return false;

    // Do not allow killing critical system services
    if (proc.pid <= 4) {
      return false;
    }

    this.processes.delete(pid);

    // If tied to an active UI window, close it via WindowManager
    if (proc.windowId && (window as any).MashCore?.wm) {
      const wm = (window as any).MashCore.wm;
      wm.close(proc.appId);
    }

    this.notifyListeners();
    return true;
  }

  public spawnBackgroundProcess(name: string, appId: string = 'bg_task'): ProcessItem {
    const pid = this.nextPid++;
    const proc: ProcessItem = {
      pid,
      name,
      appId,
      windowId: '',
      cpuPercent: parseFloat((1.5 + Math.random() * 3.0).toFixed(1)),
      memoryMb: Math.round(18 + Math.random() * 24),
      startTime: Date.now(),
      state: 'running',
      threads: 2
    };
    this.processes.set(pid, proc);
    this.notifyListeners();
    return proc;
  }

  public completeProcess(pid: number) {
    if (this.processes.has(pid)) {
      this.processes.delete(pid);
      this.notifyListeners();
    }
  }

  public getProcesses(): ProcessItem[] {
    return Array.from(this.processes.values()).sort((a, b) => b.cpuPercent - a.cpuPercent);
  }

  public getMetrics(): SystemMetrics {
    const procs = this.getProcesses();
    const cpuTotal = procs.reduce((acc, p) => acc + p.cpuPercent, 0);
    const memTotal = procs.reduce((acc, p) => acc + p.memoryMb, 0);

    return {
      cpuUsage: Math.min(100, Math.round(cpuTotal)),
      memoryUsedMb: memTotal,
      memoryTotalMb: 4096, // 4GB virtual OS allocation
      activeProcesses: procs.length,
      uptimeSeconds: Math.floor((Date.now() - this.bootTime) / 1000),
      cpuHistory: [...this.cpuHistory],
      memoryHistory: [...this.memoryHistory]
    };
  }

  public subscribe(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private notifyListeners() {
    this.listeners.forEach(cb => {
      try { cb(); } catch (e) { console.error("Process listener error:", e); }
    });
  }
}

export const processManager = new ProcessManager();
(window as any).processManager = processManager;
