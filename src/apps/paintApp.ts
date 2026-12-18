// MashOS Paint & Vector Sketching Canvas Application
import { filesystem } from '../core/filesystem.ts';
import { notifications } from '../core/notifications.ts';
import type { AppDefinition } from '../core/types.ts';
import { refreshIcons } from '../core/utils.ts';

export const paintApp: AppDefinition = {
  id: 'paint',
  name: 'Paint Studio',
  icon: 'palette',
  width: '760px',
  height: '540px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none" id="mash-paint-root">
        <!-- Top Application Toolbar -->
        <div class="h-11 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between">
          <!-- Tool Selection -->
          <div class="flex items-center space-x-1.5">
            <div class="flex items-center bg-slate-950/70 p-1 rounded-xl border border-slate-800 space-x-0.5">
              <button onclick="window.MashPaintCtrl.setTool('pencil')" id="paint-tool-pencil" title="Pencil"
                class="p-1.5 rounded-lg bg-sky-500 text-slate-950 transition cursor-pointer">
                <i data-lucide="pencil" class="w-4 h-4"></i>
              </button>
              <button onclick="window.MashPaintCtrl.setTool('brush')" id="paint-tool-brush" title="Brush"
                class="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition cursor-pointer">
                <i data-lucide="brush" class="w-4 h-4"></i>
              </button>
              <button onclick="window.MashPaintCtrl.setTool('spray')" id="paint-tool-spray" title="Spray Can"
                class="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition cursor-pointer">
                <i data-lucide="spray-can" class="w-4 h-4"></i>
              </button>
              <button onclick="window.MashPaintCtrl.setTool('eraser')" id="paint-tool-eraser" title="Eraser"
                class="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition cursor-pointer">
                <i data-lucide="eraser" class="w-4 h-4"></i>
              </button>
              <button onclick="window.MashPaintCtrl.setTool('line')" id="paint-tool-line" title="Line"
                class="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition cursor-pointer">
                <i data-lucide="minus" class="w-4 h-4"></i>
              </button>
              <button onclick="window.MashPaintCtrl.setTool('rect')" id="paint-tool-rect" title="Rectangle"
                class="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition cursor-pointer">
                <i data-lucide="square" class="w-4 h-4"></i>
              </button>
              <button onclick="window.MashPaintCtrl.setTool('circle')" id="paint-tool-circle" title="Circle"
                class="p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition cursor-pointer">
                <i data-lucide="circle" class="w-4 h-4"></i>
              </button>
            </div>

            <!-- Stroke Size Slider -->
            <div class="flex items-center space-x-1.5 px-2 bg-slate-950/70 py-1 rounded-xl border border-slate-800">
              <span class="text-[10px] text-slate-400">Size:</span>
              <input type="range" id="paint-size-slider" min="1" max="40" value="4"
                oninput="window.MashPaintCtrl.setSize(Number(this.value))"
                class="w-16 h-1 bg-slate-700 rounded-lg accent-sky-400 cursor-pointer" />
              <span class="text-[10px] text-sky-400 font-mono w-4" id="paint-size-label">4</span>
            </div>
          </div>

          <!-- Color Palette & Swatches -->
          <div class="flex items-center space-x-2">
            <div class="flex items-center space-x-1 bg-slate-950/70 p-1 rounded-xl border border-slate-800">
              <input type="color" id="paint-color-picker" value="#38bdf8"
                onchange="window.MashPaintCtrl.setColor(this.value)"
                class="w-6 h-6 rounded-lg border-none bg-transparent cursor-pointer" title="Custom Color" />
              <div class="flex items-center space-x-1 px-1" id="paint-swatches">
                <div onclick="window.MashPaintCtrl.setColor('#ffffff')" class="w-4 h-4 rounded-full bg-white cursor-pointer ring-1 ring-white/20 hover:scale-110 transition"></div>
                <div onclick="window.MashPaintCtrl.setColor('#0f172a')" class="w-4 h-4 rounded-full bg-slate-900 cursor-pointer ring-1 ring-white/20 hover:scale-110 transition"></div>
                <div onclick="window.MashPaintCtrl.setColor('#ef4444')" class="w-4 h-4 rounded-full bg-red-500 cursor-pointer ring-1 ring-white/20 hover:scale-110 transition"></div>
                <div onclick="window.MashPaintCtrl.setColor('#f97316')" class="w-4 h-4 rounded-full bg-orange-500 cursor-pointer ring-1 ring-white/20 hover:scale-110 transition"></div>
                <div onclick="window.MashPaintCtrl.setColor('#eab308')" class="w-4 h-4 rounded-full bg-yellow-500 cursor-pointer ring-1 ring-white/20 hover:scale-110 transition"></div>
                <div onclick="window.MashPaintCtrl.setColor('#22c55e')" class="w-4 h-4 rounded-full bg-emerald-500 cursor-pointer ring-1 ring-white/20 hover:scale-110 transition"></div>
                <div onclick="window.MashPaintCtrl.setColor('#38bdf8')" class="w-4 h-4 rounded-full bg-sky-400 cursor-pointer ring-1 ring-white/20 hover:scale-110 transition"></div>
                <div onclick="window.MashPaintCtrl.setColor('#a855f7')" class="w-4 h-4 rounded-full bg-purple-500 cursor-pointer ring-1 ring-white/20 hover:scale-110 transition"></div>
              </div>
            </div>

            <!-- Undo / Clear / Save -->
            <div class="flex items-center space-x-1">
              <button onclick="window.MashPaintCtrl.undo()" title="Undo (Ctrl+Z)"
                class="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer">
                <i data-lucide="undo-2" class="w-3.5 h-3.5"></i>
              </button>
              <button onclick="window.MashPaintCtrl.clearCanvas()" title="Clear Canvas"
                class="p-2 bg-slate-800 hover:bg-rose-900/60 text-slate-300 hover:text-rose-400 rounded-xl transition cursor-pointer">
                <i data-lucide="trash-2" class="w-3.5 h-3.5"></i>
              </button>
              <button onclick="window.MashPaintCtrl.saveToPictures()" title="Save to Pictures"
                class="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl flex items-center space-x-1.5 font-medium transition cursor-pointer shadow-xs">
                <i data-lucide="save" class="w-3.5 h-3.5"></i>
                <span>Save</span>
              </button>
              <button onclick="window.MashPaintCtrl.exportPNG()" title="Download PNG"
                class="p-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl transition cursor-pointer">
                <i data-lucide="download" class="w-3.5 h-3.5"></i>
              </button>
            </div>
          </div>
        </div>

        <!-- Canvas Workspace Area -->
        <div class="flex-1 overflow-auto bg-slate-900/60 p-4 flex items-center justify-center relative" id="paint-viewport">
          <canvas id="paint-canvas" width="800" height="500"
            class="bg-white rounded-xl shadow-2xl border border-slate-700 cursor-crosshair max-w-full max-h-full"></canvas>
        </div>

        <!-- Canvas Status Footer -->
        <div class="h-7 bg-slate-950 border-t border-slate-800 px-4 flex items-center justify-between text-[11px] text-slate-400 font-mono">
          <div class="flex items-center space-x-4">
            <span id="paint-coord-label">X: 0, Y: 0</span>
            <span id="paint-canvas-dims">800 × 500 px</span>
          </div>
          <span class="text-sky-400">MashOS Paint & Sketch</span>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashPaintCtrl = {
      canvas: null as HTMLCanvasElement | null,
      ctx: null as CanvasRenderingContext2D | null,
      tool: 'pencil' as 'pencil' | 'brush' | 'spray' | 'eraser' | 'line' | 'rect' | 'circle',
      color: '#38bdf8',
      size: 4,
      isDrawing: false,
      startX: 0,
      startY: 0,
      history: [] as ImageData[],
      maxHistory: 20,
      snapshot: null as ImageData | null,

      init() {
        this.canvas = document.getElementById('paint-canvas') as HTMLCanvasElement;
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
        if (!this.ctx) return;

        // Initialize clean white canvas
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.saveState();

        this.bindEvents();
      },

      setTool(t: any) {
        this.tool = t;
        const tools = ['pencil', 'brush', 'spray', 'eraser', 'line', 'rect', 'circle'];
        tools.forEach(toolName => {
          const btn = document.getElementById(`paint-tool-${toolName}`);
          if (btn) {
            if (toolName === t) {
              btn.className = 'p-1.5 rounded-lg bg-sky-500 text-slate-950 transition cursor-pointer';
            } else {
              btn.className = 'p-1.5 rounded-lg text-slate-300 hover:bg-slate-800 transition cursor-pointer';
            }
          }
        });
      },

      setColor(c: string) {
        this.color = c;
        const picker = document.getElementById('paint-color-picker') as HTMLInputElement | null;
        if (picker) picker.value = c;
      },

      setSize(s: number) {
        this.size = s;
        const label = document.getElementById('paint-size-label');
        if (label) label.innerText = String(s);
      },

      saveState() {
        if (!this.canvas || !this.ctx) return;
        if (this.history.length >= this.maxHistory) {
          this.history.shift();
        }
        this.history.push(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height));
      },

      undo() {
        if (!this.canvas || !this.ctx || this.history.length <= 1) {
          return;
        }
        this.history.pop(); // Remove current
        const prevState = this.history[this.history.length - 1];
        if (prevState) {
          this.ctx.putImageData(prevState, 0, 0);
        }
      },

      clearCanvas() {
        if (!this.canvas || !this.ctx) return;
        this.ctx.fillStyle = '#ffffff';
        this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
        this.saveState();
      },

      bindEvents() {
        if (!this.canvas) return;

        const getPos = (e: MouseEvent) => {
          const rect = this.canvas!.getBoundingClientRect();
          const scaleX = this.canvas!.width / rect.width;
          const scaleY = this.canvas!.height / rect.height;
          return {
            x: Math.round((e.clientX - rect.left) * scaleX),
            y: Math.round((e.clientY - rect.top) * scaleY)
          };
        };

        this.canvas.addEventListener('mousemove', (e: MouseEvent) => {
          const pos = getPos(e);
          const coord = document.getElementById('paint-coord-label');
          if (coord) coord.innerText = `X: ${pos.x}, Y: ${pos.y}`;

          if (!this.isDrawing || !this.ctx) return;

          if (this.tool === 'pencil' || this.tool === 'brush') {
            this.ctx.strokeStyle = this.color;
            this.ctx.lineWidth = this.tool === 'brush' ? this.size * 2 : this.size;
            this.ctx.lineCap = 'round';
            this.ctx.lineJoin = 'round';
            this.ctx.lineTo(pos.x, pos.y);
            this.ctx.stroke();
          } else if (this.tool === 'eraser') {
            this.ctx.strokeStyle = '#ffffff';
            this.ctx.lineWidth = this.size * 2.5;
            this.ctx.lineCap = 'round';
            this.ctx.lineTo(pos.x, pos.y);
            this.ctx.stroke();
          } else if (this.tool === 'spray') {
            this.ctx.fillStyle = this.color;
            const density = this.size * 3;
            for (let i = 0; i < density; i++) {
              const offsetX = (Math.random() - 0.5) * (this.size * 3);
              const offsetY = (Math.random() - 0.5) * (this.size * 3);
              this.ctx.fillRect(pos.x + offsetX, pos.y + offsetY, 1, 1);
            }
          } else if (['line', 'rect', 'circle'].includes(this.tool)) {
            // Restore snapshot for live preview
            if (this.snapshot) {
              this.ctx.putImageData(this.snapshot, 0, 0);
            }
            this.ctx.strokeStyle = this.color;
            this.ctx.lineWidth = this.size;
            this.ctx.fillStyle = this.color + '33'; // translucent fill

            if (this.tool === 'line') {
              this.ctx.beginPath();
              this.ctx.moveTo(this.startX, this.startY);
              this.ctx.lineTo(pos.x, pos.y);
              this.ctx.stroke();
            } else if (this.tool === 'rect') {
              const w = pos.x - this.startX;
              const h = pos.y - this.startY;
              this.ctx.beginPath();
              this.ctx.rect(this.startX, this.startY, w, h);
              this.ctx.fill();
              this.ctx.stroke();
            } else if (this.tool === 'circle') {
              const radius = Math.sqrt(Math.pow(pos.x - this.startX, 2) + Math.pow(pos.y - this.startY, 2));
              this.ctx.beginPath();
              this.ctx.arc(this.startX, this.startY, radius, 0, Math.PI * 2);
              this.ctx.fill();
              this.ctx.stroke();
            }
          }
        });

        this.canvas.addEventListener('mousedown', (e: MouseEvent) => {
          this.isDrawing = true;
          const pos = getPos(e);
          this.startX = pos.x;
          this.startY = pos.y;

          if (!this.ctx) return;
          this.snapshot = this.ctx.getImageData(0, 0, this.canvas!.width, this.canvas!.height);

          this.ctx.beginPath();
          this.ctx.moveTo(pos.x, pos.y);
        });

        const stopDrawing = () => {
          if (this.isDrawing) {
            this.isDrawing = false;
            this.saveState();
          }
        };

        this.canvas.addEventListener('mouseup', stopDrawing);
        this.canvas.addEventListener('mouseleave', stopDrawing);
      },

      saveToPictures() {
        if (!this.canvas) return;
        const dataUrl = this.canvas.toDataURL('image/png');
        const filename = `Artwork_${Date.now().toString().slice(-6)}.png`;

        try {
          filesystem.saveFile('Home/Pictures', filename, dataUrl, 'image/png');
          (window as any).MashFilesUI?.refresh?.();
        } catch (e: any) {
          notifications.show({
            title: 'Paint Studio',
            message: `Failed to save: ${e?.message || 'Error'}`,
            type: 'error'
          });
        }
      },

      exportPNG() {
        if (!this.canvas) return;
        const link = document.createElement('a');
        link.download = `MashOS_Sketch_${Date.now().toString().slice(-6)}.png`;
        link.href = this.canvas.toDataURL('image/png');
        link.click();
      }
    };

    setTimeout(() => {
      (window as any).MashPaintCtrl.init();
      refreshIcons(document.getElementById('mash-paint-root'));
    }, 50);
  },
  onClose() {
    const ctrl = (window as any).MashPaintCtrl;
    if (ctrl) {
      ctrl.isDrawing = false;
      ctrl.history = [];
      ctrl.snapshot = null;
      ctrl.canvas = null;
      ctrl.ctx = null;
    }
  }
};
