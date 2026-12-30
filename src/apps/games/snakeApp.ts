// Standalone Neon Snake Application for MashOS
import type { AppDefinition } from '../../core/types.ts';
import { userCloudSync } from '../../core/userCloudSync.ts';
import { isScreenLockedOrAuth } from '../../core/utils.ts';

export const snakeApp: AppDefinition = {
  id: 'snake',
  name: 'Snake',
  icon: 'gamepad-2',
  width: '540px',
  height: '560px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none" id="mash-snake-root">
        <!-- Top Toolbar -->
        <div class="h-10 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between">
          <div class="flex items-center space-x-2">
            <span class="text-base">🐍</span>
            <span class="font-bold text-xs text-white">Neon Snake</span>
            <span class="text-[10px] text-emerald-400 font-mono" id="snake-score-hud">Score: 0</span>
          </div>

          <div class="flex items-center space-x-2 text-[11px]">
            <span class="text-slate-400 font-mono text-[10px]" id="snake-highscore-hud">Best: 0</span>
            <button onclick="window.MashSnakeCtrl.restart()"
              class="px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg font-semibold transition cursor-pointer shadow-xs">
              Restart
            </button>
          </div>
        </div>

        <!-- Snake Game Viewport -->
        <div class="flex-1 flex flex-col items-center justify-center p-4 bg-slate-950 relative overflow-hidden">
          <canvas id="snake-canvas" width="400" height="400"
            class="bg-slate-900 border-2 border-emerald-500/40 rounded-2xl shadow-[0_0_30px_rgba(16,185,129,0.15)] max-w-full max-h-full"></canvas>

          <!-- On-screen Mobile/Touch Controls -->
          <div class="mt-4 flex flex-col items-center space-y-1 sm:hidden">
            <button onclick="window.MashSnakeCtrl.setDir(0, -1)" class="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 active:bg-emerald-600 flex items-center justify-center text-lg text-white">▲</button>
            <div class="flex items-center space-x-4">
              <button onclick="window.MashSnakeCtrl.setDir(-1, 0)" class="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 active:bg-emerald-600 flex items-center justify-center text-lg text-white">◀</button>
              <button onclick="window.MashSnakeCtrl.setDir(0, 1)" class="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 active:bg-emerald-600 flex items-center justify-center text-lg text-white">▼</button>
              <button onclick="window.MashSnakeCtrl.setDir(1, 0)" class="w-10 h-10 rounded-xl bg-slate-800 border border-slate-700 active:bg-emerald-600 flex items-center justify-center text-lg text-white">▶</button>
            </div>
          </div>

          <div class="hidden sm:block text-[10px] text-slate-500 mt-2 font-mono">
            Control with Arrow Keys or WASD • Space to Pause
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashSnakeCtrl = {
      canvas: null as HTMLCanvasElement | null,
      ctx: null as CanvasRenderingContext2D | null,
      gridSize: 20,
      tileCount: 20,
      snake: [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }],
      food: { x: 15, y: 10, isSpecial: false },
      dx: 1,
      dy: 0,
      inputQueue: [] as Array<{ dx: number; dy: number }>,
      score: 0,
      highScore: 0,
      gameInterval: null as ReturnType<typeof setInterval> | null,
      countdownTimer: null as ReturnType<typeof setTimeout> | null,
      keyDownHandler: null as ((e: KeyboardEvent) => void) | null,
      isPaused: false,
      isGameOver: false,
      isCountingDown: false,
      countdownText: '',

      readHighScore(): number {
        const s = userCloudSync.getAppState<{ highScore?: number }>('snake', { highScore: 0 });
        return Number(s?.highScore) || 0;
      },

      init() {
        this.canvas = document.getElementById('snake-canvas') as HTMLCanvasElement | null;
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext('2d');
        this.tileCount = this.canvas.width / this.gridSize;
        this.highScore = this.readHighScore();

        const bestEl = document.getElementById('snake-highscore-hud');
        if (bestEl) bestEl.innerText = `Best: ${this.highScore}`;

        this.bindEvents();
        this.restart();
      },

      bindEvents() {
        if (this.keyDownHandler) {
          window.removeEventListener('keydown', this.keyDownHandler);
        }
        this.keyDownHandler = (e: KeyboardEvent) => {
          if (isScreenLockedOrAuth()) return;
          const target = (e.target as HTMLElement | null) || (document.activeElement as HTMLElement | null);
          if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
            return;
          }
          const key = e.key.toLowerCase();
          if (key === 'arrowup' || key === 'w') {
            this.setDir(0, -1);
            e.preventDefault();
          } else if (key === 'arrowdown' || key === 's') {
            this.setDir(0, 1);
            e.preventDefault();
          } else if (key === 'arrowleft' || key === 'a') {
            this.setDir(-1, 0);
            e.preventDefault();
          } else if (key === 'arrowright' || key === 'd') {
            this.setDir(1, 0);
            e.preventDefault();
          } else if (key === ' ' || key === 'spacebar') {
            if (this.isGameOver) {
              this.restart();
            } else {
              this.togglePause();
            }
            e.preventDefault();
          }
        };
        window.addEventListener('keydown', this.keyDownHandler);
      },

      setDir(x: number, y: number) {
        if (this.isCountingDown || this.isPaused || this.isGameOver) return;
        const last = this.inputQueue.length > 0 ? this.inputQueue[this.inputQueue.length - 1] : { dx: this.dx, dy: this.dy };
        if (last.dx === x && last.dy === y) return;
        if (last.dx === -x && x !== 0) return;
        if (last.dy === -y && y !== 0) return;
        if (this.inputQueue.length < 2) {
          this.inputQueue.push({ dx: x, dy: y });
        }
      },

      togglePause() {
        if (this.isCountingDown || this.isGameOver) return;
        this.isPaused = !this.isPaused;
        this.draw();
        if (this.isPaused && this.ctx && this.canvas) {
          this.ctx.fillStyle = 'rgba(2, 6, 23, 0.6)';
          this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
          this.ctx.fillStyle = '#38bdf8';
          this.ctx.font = 'bold 28px monospace';
          this.ctx.textAlign = 'center';
          this.ctx.textBaseline = 'middle';
          this.ctx.fillText('PAUSED', this.canvas.width / 2, this.canvas.height / 2);
          this.ctx.textBaseline = 'alphabetic';
        }
      },

      restart() {
        if (this.gameInterval) {
          clearInterval(this.gameInterval);
          this.gameInterval = null;
        }
        if (this.countdownTimer) {
          clearTimeout(this.countdownTimer);
          this.countdownTimer = null;
        }
        this.highScore = this.readHighScore();
        this.snake = [{ x: 10, y: 10 }, { x: 9, y: 10 }, { x: 8, y: 10 }];
        this.dx = 1;
        this.dy = 0;
        this.inputQueue = [];
        this.score = 0;
        this.isPaused = false;
        this.isGameOver = false;
        this.isCountingDown = true;
        this.countdownText = '3';

        this.updateHUD();
        this.spawnFood();
        this.runCountdown(0);
      },

      runCountdown(stepIdx: number) {
        const steps: Array<{ label: string; delay: number; color: string }> = [
          { label: '3', delay: 700, color: '#38bdf8' },
          { label: '2', delay: 700, color: '#fbbf24' },
          { label: '1', delay: 700, color: '#f43f5e' },
          { label: 'START!', delay: 450, color: '#10b981' }
        ];

        if (stepIdx >= steps.length) {
          this.isCountingDown = false;
          this.countdownText = '';
          this.draw();
          this.gameInterval = setInterval(() => {
            this.step();
          }, 110);
          return;
        }

        const current = steps[stepIdx];
        this.countdownText = current.label;
        this.draw();
        this.drawCountdownOverlay(current.label, current.color, stepIdx < 3 ? 'GET READY' : 'GO!');

        this.countdownTimer = setTimeout(() => {
          this.countdownTimer = null;
          this.runCountdown(stepIdx + 1);
        }, current.delay);
      },

      drawCountdownOverlay(label: string, color: string, subtitle: string) {
        if (!this.ctx || !this.canvas) return;
        const ctx = this.ctx;
        const cx = this.canvas.width / 2;
        const cy = this.canvas.height / 2;

        ctx.save();
        ctx.fillStyle = 'rgba(2, 6, 23, 0.72)';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        ctx.font = 'bold 12px monospace';
        ctx.fillStyle = '#94a3b8';
        ctx.fillText(subtitle, cx, cy - 48);

        ctx.font = label === 'START!' ? 'bold 46px monospace' : 'bold 68px monospace';
        ctx.fillStyle = color;
        ctx.shadowColor = color;
        ctx.shadowBlur = 24;
        ctx.fillText(label, cx, cy + 4);
        ctx.restore();
      },

      spawnFood() {
        const isSpecial = Math.random() < 0.2;
        let fx = Math.floor(Math.random() * this.tileCount);
        let fy = Math.floor(Math.random() * this.tileCount);

        while (this.snake.some((s: { x: number; y: number }) => s.x === fx && s.y === fy)) {
          fx = Math.floor(Math.random() * this.tileCount);
          fy = Math.floor(Math.random() * this.tileCount);
        }

        this.food = { x: fx, y: fy, isSpecial };
      },

      step() {
        if (this.isCountingDown || this.isPaused || this.isGameOver || !this.ctx || !this.canvas) return;

        if (this.inputQueue.length > 0) {
          const nextDir = this.inputQueue.shift()!;
          this.dx = nextDir.dx;
          this.dy = nextDir.dy;
        }

        // Move head
        const head = { x: this.snake[0].x + this.dx, y: this.snake[0].y + this.dy };

        // Wall collisions
        if (head.x < 0 || head.x >= this.tileCount || head.y < 0 || head.y >= this.tileCount) {
          this.gameOver();
          return;
        }

        // Self collision
        if (this.snake.some((s: { x: number; y: number }) => s.x === head.x && s.y === head.y)) {
          this.gameOver();
          return;
        }

        this.snake.unshift(head);

        // Food collision
        if (head.x === this.food.x && head.y === this.food.y) {
          const points = this.food.isSpecial ? 30 : 10;
          this.score += points;
          if (this.score > this.highScore) {
            this.highScore = this.score;
            userCloudSync.setAppState('snake', { highScore: this.highScore }, true);
          }
          this.updateHUD();
          this.spawnFood();
        } else {
          this.snake.pop();
        }

        this.draw();
      },

      draw() {
        if (!this.ctx || !this.canvas) return;
        const ctx = this.ctx;
        const size = this.gridSize;

        // Clear background
        ctx.fillStyle = '#090d16';
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);

        // Draw soft grid pattern
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.03)';
        ctx.lineWidth = 1;
        for (let i = 0; i <= this.canvas.width; i += size) {
          ctx.beginPath();
          ctx.moveTo(i, 0);
          ctx.lineTo(i, this.canvas.height);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(0, i);
          ctx.lineTo(this.canvas.width, i);
          ctx.stroke();
        }

        // Draw Food
        const fx = this.food.x * size;
        const fy = this.food.y * size;
        if (this.food.isSpecial) {
          ctx.fillStyle = '#fbbf24';
          ctx.shadowColor = '#fbbf24';
          ctx.shadowBlur = 15;
        } else {
          ctx.fillStyle = '#f43f5e';
          ctx.shadowColor = '#f43f5e';
          ctx.shadowBlur = 12;
        }
        ctx.beginPath();
        ctx.arc(fx + size / 2, fy + size / 2, size / 2 - 2, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowBlur = 0;

        // Draw Snake
        this.snake.forEach((part: { x: number; y: number }, index: number) => {
          const px = part.x * size;
          const py = part.y * size;

          if (index === 0) {
            // Head
            ctx.fillStyle = '#10b981';
            ctx.shadowColor = '#10b981';
            ctx.shadowBlur = 15;
            ctx.beginPath();
            ctx.roundRect(px + 1, py + 1, size - 2, size - 2, 6);
            ctx.fill();
            ctx.shadowBlur = 0;

            // Eyes
            ctx.fillStyle = '#022c22';
            ctx.beginPath();
            ctx.arc(px + size * 0.35, py + size * 0.35, 2, 0, Math.PI * 2);
            ctx.arc(px + size * 0.65, py + size * 0.35, 2, 0, Math.PI * 2);
            ctx.fill();
          } else {
            // Body with gradient green
            const alpha = Math.max(0.4, 1 - (index / this.snake.length) * 0.6);
            ctx.fillStyle = `rgba(52, 211, 153, ${alpha})`;
            ctx.beginPath();
            ctx.roundRect(px + 2, py + 2, size - 4, size - 4, 4);
            ctx.fill();
          }
        });
      },

      gameOver() {
        this.isGameOver = true;
        if (this.gameInterval) {
          clearInterval(this.gameInterval);
          this.gameInterval = null;
        }

        if (this.ctx && this.canvas) {
          this.ctx.fillStyle = 'rgba(0,0,0,0.7)';
          this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
          this.ctx.fillStyle = '#f43f5e';
          this.ctx.font = 'bold 24px monospace';
          this.ctx.textAlign = 'center';
          this.ctx.fillText('GAME OVER', this.canvas.width / 2, this.canvas.height / 2 - 10);
          this.ctx.fillStyle = '#94a3b8';
          this.ctx.font = '13px monospace';
          this.ctx.fillText(`Final Score: ${this.score} • Click Restart or Space`, this.canvas.width / 2, this.canvas.height / 2 + 20);
        }
      },

      updateHUD() {
        const s = document.getElementById('snake-score-hud');
        const b = document.getElementById('snake-highscore-hud');
        if (s) s.innerText = `Score: ${this.score}`;
        if (b) b.innerText = `Best: ${this.highScore}`;
      }
    };

    setTimeout(() => {
      (window as any).MashSnakeCtrl.init();
    }, 50);
  },
  onClose() {
    const ctrl = (window as any).MashSnakeCtrl;
    if (!ctrl) return;
    if (ctrl.countdownTimer) {
      clearTimeout(ctrl.countdownTimer);
      ctrl.countdownTimer = null;
    }
    if (ctrl.gameInterval) {
      clearInterval(ctrl.gameInterval);
      ctrl.gameInterval = null;
    }
    if (ctrl.keyDownHandler) {
      window.removeEventListener('keydown', ctrl.keyDownHandler);
      ctrl.keyDownHandler = null;
    }
  }
};
