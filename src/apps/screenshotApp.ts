// MashOS Screenshot Studio Application
import { filesystem } from '../core/filesystem.ts';
import type { AppDefinition } from '../core/types.ts';
import { refreshIcons } from '../core/utils.ts';

export const screenshotApp: AppDefinition = {
  id: 'screenshot',
  name: 'Screenshot Studio',
  icon: 'camera',
  width: '720px',
  height: '500px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none" id="mash-screenshot-root">
        <!-- Top Toolbar -->
        <div class="h-11 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between">
          <div class="flex items-center space-x-2">
            <button onclick="window.MashShotCtrl.captureWorkspace()" title="Capture Workspace"
              class="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl flex items-center space-x-1.5 transition cursor-pointer font-medium shadow-xs">
              <i data-lucide="camera" class="w-4 h-4"></i>
              <span>Capture Screen</span>
            </button>
            <button onclick="window.MashShotCtrl.captureWindow()" title="Capture Active Window"
              class="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl flex items-center space-x-1.5 transition cursor-pointer">
              <i data-lucide="app-window" class="w-4 h-4"></i>
              <span>Active Window</span>
            </button>
            <button onclick="window.MashShotCtrl.createSampleSnap()" title="Generate Test Snapshot"
              class="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl flex items-center space-x-1 transition cursor-pointer text-[11px]">
              <i data-lucide="sparkles" class="w-3.5 h-3.5"></i>
              <span>Generate Sample</span>
            </button>
          </div>

          <div class="flex items-center space-x-2">
            <!-- Markup Tools -->
            <div class="flex items-center space-x-1 bg-slate-800/80 p-1 rounded-xl border border-slate-700">
              <button onclick="window.MashShotCtrl.setTool('pen')" id="shot-tool-pen"
                class="p-1.5 rounded-lg bg-sky-500 text-slate-950 transition cursor-pointer" title="Pen">
                <i data-lucide="pen-tool" class="w-3.5 h-3.5"></i>
              </button>
              <button onclick="window.MashShotCtrl.setTool('arrow')" id="shot-tool-arrow"
                class="p-1.5 rounded-lg hover:bg-slate-700 text-slate-300 transition cursor-pointer" title="Arrow">
                <i data-lucide="arrow-up-right" class="w-3.5 h-3.5"></i>
              </button>
              <button onclick="window.MashShotCtrl.setTool('rect')" id="shot-tool-rect"
                class="p-1.5 rounded-lg hover:bg-slate-700 text-slate-300 transition cursor-pointer" title="Highlight Box">
                <i data-lucide="square" class="w-3.5 h-3.5"></i>
              </button>
            </div>

            <!-- Color picker -->
            <input type="color" id="shot-color-picker" value="#ef4444"
              onchange="window.MashShotCtrl.color = this.value"
              class="w-7 h-7 rounded-lg border-none bg-transparent cursor-pointer" title="Stroke Color" />

            <!-- Save Actions -->
            <button onclick="window.MashShotCtrl.saveToVirtualFS()"
              class="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-xl flex items-center space-x-1.5 transition cursor-pointer font-medium shadow-xs">
              <i data-lucide="save" class="w-3.5 h-3.5"></i>
              <span>Save to Pictures</span>
            </button>
            <button onclick="window.MashShotCtrl.downloadBlob()"
              class="p-1.5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer" title="Download PNG">
              <i data-lucide="download" class="w-4 h-4"></i>
            </button>
          </div>
        </div>

        <!-- Canvas Viewport -->
        <div class="flex-1 bg-slate-900/60 p-4 flex items-center justify-center overflow-auto relative" id="shot-canvas-container">
          <canvas id="shot-main-canvas" width="640" height="360"
            class="bg-slate-950 rounded-2xl shadow-2xl border border-slate-800 cursor-crosshair max-w-full max-h-full"></canvas>
        </div>

        <!-- Status Footer -->
        <div class="h-7 bg-slate-950 border-t border-slate-800 px-3 flex items-center justify-between text-[10px] text-slate-400 font-mono">
          <span id="shot-res-label">Canvas: 640 x 360 px</span>
          <span id="shot-mode-label">Tool: Pen (#ef4444)</span>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashShotCtrl = {
      tool: 'pen',
      color: '#ef4444',
      isDrawing: false,
      startX: 0,
      startY: 0,
      snapshotData: null as ImageData | null,

      init() {
        this.createSampleSnap();
        this.bindCanvasEvents();
      },

      setTool(t: string) {
        this.tool = t;
        ['pen', 'arrow', 'rect'].forEach(name => {
          const btn = document.getElementById(`shot-tool-${name}`);
          if (btn) {
            btn.className = name === t
              ? "p-1.5 rounded-lg bg-sky-500 text-slate-950 transition cursor-pointer"
              : "p-1.5 rounded-lg hover:bg-slate-700 text-slate-300 transition cursor-pointer";
          }
        });
        const label = document.getElementById('shot-mode-label');
        if (label) label.innerText = `Tool: ${t.toUpperCase()} (${this.color})`;
      },

      bindCanvasEvents() {
        const canvas = document.getElementById('shot-main-canvas') as HTMLCanvasElement | null;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const getPos = (e: MouseEvent) => {
          const rect = canvas.getBoundingClientRect();
          const scaleX = rect.width ? canvas.width / rect.width : 1;
          const scaleY = rect.height ? canvas.height / rect.height : 1;
          return {
            x: (e.clientX - rect.left) * scaleX,
            y: (e.clientY - rect.top) * scaleY
          };
        };

        canvas.onmousedown = (e) => {
          this.isDrawing = true;
          const pos = getPos(e);
          this.startX = pos.x;
          this.startY = pos.y;
          this.snapshotData = ctx.getImageData(0, 0, canvas.width, canvas.height);

          if (this.tool === 'pen') {
            ctx.beginPath();
            ctx.moveTo(this.startX, this.startY);
          }
        };

        canvas.onmousemove = (e) => {
          if (!this.isDrawing) return;
          const pos = getPos(e);
          const curX = pos.x;
          const curY = pos.y;

          ctx.strokeStyle = this.color;
          ctx.lineWidth = 3;
          ctx.lineCap = 'round';

          if (this.tool === 'pen') {
            ctx.lineTo(curX, curY);
            ctx.stroke();
          } else if (this.tool === 'rect') {
            if (this.snapshotData) ctx.putImageData(this.snapshotData, 0, 0);
            ctx.strokeRect(this.startX, this.startY, curX - this.startX, curY - this.startY);
          } else if (this.tool === 'arrow') {
            if (this.snapshotData) ctx.putImageData(this.snapshotData, 0, 0);
            this.drawArrow(ctx, this.startX, this.startY, curX, curY);
          }
        };

        const stopDrawing = () => {
          this.isDrawing = false;
        };

        canvas.onmouseup = stopDrawing;
        canvas.onmouseleave = stopDrawing;
      },

      drawArrow(ctx: CanvasRenderingContext2D, fromX: number, fromY: number, toX: number, toY: number) {
        const headlen = 12;
        const dx = toX - fromX;
        const dy = toY - fromY;
        const angle = Math.atan2(dy, dx);
        ctx.beginPath();
        ctx.moveTo(fromX, fromY);
        ctx.lineTo(toX, toY);
        ctx.lineTo(toX - headlen * Math.cos(angle - Math.PI / 6), toY - headlen * Math.sin(angle - Math.PI / 6));
        ctx.moveTo(toX, toY);
        ctx.lineTo(toX - headlen * Math.cos(angle + Math.PI / 6), toY - headlen * Math.sin(angle + Math.PI / 6));
        ctx.stroke();
      },

      captureWorkspace() {
        const canvas = document.getElementById('shot-main-canvas') as HTMLCanvasElement | null;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Render current desktop environment snapshot onto canvas
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Header bar simulation
        ctx.fillStyle = '#020617';
        ctx.fillRect(0, 0, canvas.width, 32);
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText('MashOS Desktop Viewport', 16, 20);

        // Desktop window wireframe representations
        const wm = (window as any).MashCore?.wm;
        if (wm && wm.windows) {
          wm.windows.forEach((w: any, idx: number) => {
            const x = 40 + (idx * 30);
            const y = 50 + (idx * 30);
            ctx.fillStyle = '#1e293b';
            ctx.strokeStyle = '#475569';
            ctx.lineWidth = 1;
            ctx.fillRect(x, y, 240, 160);
            ctx.strokeRect(x, y, 240, 160);

            ctx.fillStyle = '#334155';
            ctx.fillRect(x, y, 240, 24);
            ctx.fillStyle = '#f8fafc';
            ctx.font = '10px sans-serif';
            ctx.fillText(w.name || 'Window', x + 10, y + 16);
          });
        }
      },

      captureWindow() {
        const canvas = document.getElementById('shot-main-canvas') as HTMLCanvasElement | null;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const wm = (window as any).MashCore?.wm;
        const activeWin = wm?.getFocusedWindow?.();

        ctx.fillStyle = '#090d16';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Center window representation
        const wWidth = 480;
        const wHeight = 280;
        const wx = (canvas.width - wWidth) / 2;
        const wy = (canvas.height - wHeight) / 2;

        ctx.fillStyle = '#1e293b';
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.fillRect(wx, wy, wWidth, wHeight);
        ctx.strokeRect(wx, wy, wWidth, wHeight);

        ctx.fillStyle = '#0f172a';
        ctx.fillRect(wx, wy, wWidth, 30);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 12px sans-serif';
        ctx.fillText(activeWin ? activeWin.name : 'Terminal', wx + 16, wy + 20);
      },

      createSampleSnap() {
        const canvas = document.getElementById('shot-main-canvas') as HTMLCanvasElement | null;
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Gradient background
        const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
        grad.addColorStop(0, '#1e1b4b');
        grad.addColorStop(0.5, '#0f172a');
        grad.addColorStop(1, '#020617');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        // Stylized logo & text
        ctx.fillStyle = '#38bdf8';
        ctx.font = 'bold 20px sans-serif';
        ctx.fillText('MashOS Workspace Snapshot', 40, 70);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '12px sans-serif';
        ctx.fillText(`Timestamp: ${new Date().toLocaleString()}`, 40, 95);

        // Sample metric graph
        ctx.strokeStyle = '#34d399';
        ctx.lineWidth = 3;
        ctx.beginPath();
        for (let i = 0; i < 20; i++) {
          const x = 40 + i * 28;
          const y = 240 - Math.sin(i * 0.5) * 60 - Math.random() * 20;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      },

      saveToVirtualFS() {
        const canvas = document.getElementById('shot-main-canvas') as HTMLCanvasElement | null;
        if (!canvas) return;

        const dataUrl = canvas.toDataURL('image/png');
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const fileName = `Screenshot_${timestamp}.png`;

        filesystem.saveFile('Home/Pictures', fileName, dataUrl, 'image/png');
      },

      downloadBlob() {
        const canvas = document.getElementById('shot-main-canvas') as HTMLCanvasElement | null;
        if (!canvas) return;

        const link = document.createElement('a');
        link.download = `MashOS_Screenshot_${Date.now()}.png`;
        link.href = canvas.toDataURL('image/png');
        link.click();
      }
    };

    (window as any).MashShotCtrl.init();
    refreshIcons(document.getElementById('mash-screenshot-root'));
  },
  onClose() {
    const ctrl = (window as any).MashShotCtrl;
    if (ctrl) {
      ctrl.isDrawing = false;
      ctrl.snapshotData = null;
    }
  }
};
