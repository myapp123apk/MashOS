// Royal Carrom Board Game Application for MashOS
// Physics-based authentic wooden Carrom board with 2D elastic collisions, Queen cover rule, Striker baseline aiming & Web Audio
import type { AppDefinition } from '../../core/types.ts';

interface CarromPiece {
  id: string;
  type: 'white' | 'black' | 'queen' | 'striker';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  mass: number;
  color: string;
  isPocketed: boolean;
  scoreVal: number;
}

export const carromApp: AppDefinition = {
  id: 'carrom',
  name: 'Royal Carrom',
  icon: 'target',
  width: '740px',
  height: '680px',
  render() {
    return `
      <div class="flex flex-col h-full bg-[#1b1511] text-slate-100 font-sans text-xs select-none relative overflow-hidden" id="mash-carrom-root">
        <!-- Top Navigation Bar -->
        <div class="h-10 bg-[#120e0b] border-b border-amber-900/40 px-3 flex items-center justify-between shrink-0">
          <div class="flex items-center space-x-2">
            <span class="text-base">🎯</span>
            <span class="font-bold text-xs text-amber-200 tracking-wider uppercase">Royal Carrom • Tournament Board</span>
            <span class="px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-amber-600/20 text-amber-400 border border-amber-600/30">Physics</span>
          </div>

          <!-- Controls & Modes -->
          <div class="flex items-center space-x-2">
            <select id="carrom-mode-select" onchange="window.MashCarromCtrl.setMode(this.value)"
              class="bg-[#241a14] border border-amber-900/60 text-amber-200 rounded-lg px-2 py-1 text-[11px] font-medium outline-none cursor-pointer">
              <option value="ai" selected>vs Smart AI</option>
              <option value="2p">2-Player Pass & Play</option>
            </select>

            <button onclick="window.MashCarromCtrl.restart()"
              class="px-3 py-1 bg-amber-700 hover:bg-amber-600 text-white rounded-lg font-bold text-xs transition cursor-pointer shadow-xs">
              New Game
            </button>
          </div>
        </div>

        <!-- Main Carrom Arena -->
        <div class="flex-1 flex flex-col items-center justify-center p-3 relative overflow-hidden">
          <!-- Scoreboard Header -->
          <div class="mb-2 w-full max-w-[500px] bg-[#241a14]/90 backdrop-blur-md border border-amber-900/50 rounded-2xl px-5 py-2 flex items-center justify-between shadow-xl font-mono text-xs">
            <!-- Player 1 -->
            <div class="flex items-center space-x-2">
              <span class="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" id="carrom-turn-p1"></span>
              <div>
                <div class="text-[9px] text-amber-400 uppercase font-bold" id="carrom-p1-label">Player 1 (White)</div>
                <div class="text-xl font-black text-white leading-none" id="carrom-p1-score">0 pts</div>
              </div>
            </div>

            <!-- Queen Status Center -->
            <div class="flex flex-col items-center">
              <span class="text-[9px] text-amber-300/80 uppercase tracking-widest font-bold">QUEEN</span>
              <span id="carrom-queen-status" class="text-[10px] text-rose-400 font-bold">On Board (30)</span>
            </div>

            <!-- Player 2 / AI -->
            <div class="flex items-center space-x-2 text-right">
              <div>
                <div class="text-[9px] text-slate-400 uppercase font-bold" id="carrom-p2-label">AI Rival (Black)</div>
                <div class="text-xl font-black text-white leading-none" id="carrom-p2-score">0 pts</div>
              </div>
              <span class="w-2.5 h-2.5 rounded-full bg-slate-500 hidden" id="carrom-turn-p2"></span>
            </div>
          </div>

          <!-- Carrom Canvas -->
          <div class="relative max-w-full rounded-3xl p-2 sm:p-3 bg-gradient-to-br from-[#45220c] via-[#2f1505] to-[#1a0b02] shadow-[0_20px_50px_rgba(0,0,0,0.9)] border-4 border-[#5a2e12]">
            <canvas id="carrom-canvas" width="480" height="480"
              class="w-full max-w-[480px] aspect-square h-auto rounded-2xl cursor-crosshair shadow-inner bg-[#e6c280] touch-none"></canvas>

            <!-- Striker Baseline Slider -->
            <div class="mt-2 flex items-center justify-between gap-2 px-1 sm:px-2 text-[10px] text-amber-300 font-mono">
              <span class="shrink-0">Position Striker:</span>
              <input type="range" id="carrom-striker-slider" min="110" max="370" value="240"
                oninput="window.MashCarromCtrl.updateStrikerPosition(parseFloat(this.value))"
                class="w-36 sm:w-56 accent-amber-500 cursor-pointer" />
              <span id="carrom-slider-val" class="shrink-0">Center</span>
            </div>
          </div>

          <div class="text-[11px] text-amber-200/70 mt-2 font-mono text-center">
            Slide striker along baseline • Click and drag backwards to aim & strike!
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashCarromCtrl = {
      canvas: null as HTMLCanvasElement | null,
      ctx: null as CanvasRenderingContext2D | null,
      mode: 'ai' as 'ai' | '2p',
      turn: 'p1' as 'p1' | 'p2',
      pieces: [] as CarromPiece[],
      striker: null as CarromPiece | null,

      // Scores
      p1Score: 0,
      p2Score: 0,
      queenPocketedBy: '' as 'p1' | 'p2' | '',
      queenCovered: false,

      // Interaction
      isAiming: false,
      aimStart: { x: 0, y: 0 },
      aimEnd: { x: 0, y: 0 },
      isMoving: false,

      // Dimensions
      boardSize: 480,
      pocketRadius: 22,
      pockets: [] as Array<{ x: number; y: number }>,

      audioCtx: null as AudioContext | null,
      animFrameId: 0,
      aiTimeoutId: null as ReturnType<typeof setTimeout> | null,
      mouseUpHandler: null as (() => void) | null,
      touchEndHandler: null as (() => void) | null,

      init() {
        this.canvas = document.getElementById('carrom-canvas') as HTMLCanvasElement | null;
        if (!this.canvas) return;
        this.ctx = this.canvas.getContext('2d');

        this.pockets = [
          { x: 32, y: 32 },
          { x: this.boardSize - 32, y: 32 },
          { x: 32, y: this.boardSize - 32 },
          { x: this.boardSize - 32, y: this.boardSize - 32 }
        ];

        this.initAudio();
        this.bindEvents();
        this.restart();
      },

      initAudio() {
        try {
          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioContextClass) this.audioCtx = new AudioContextClass();
        } catch {}
      },

      playClack(isPocket = false) {
        if (!this.audioCtx) return;
        try {
          const osc = this.audioCtx.createOscillator();
          const gain = this.audioCtx.createGain();

          if (isPocket) {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(320, this.audioCtx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(100, this.audioCtx.currentTime + 0.12);
            gain.gain.setValueAtTime(0.4, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.12);
          } else {
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(800, this.audioCtx.currentTime);
            osc.frequency.exponentialRampToValueAtTime(150, this.audioCtx.currentTime + 0.04);
            gain.gain.setValueAtTime(0.3, this.audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.04);
          }

          osc.connect(gain);
          gain.connect(this.audioCtx.destination);
          osc.start();
          osc.stop(this.audioCtx.currentTime + (isPocket ? 0.13 : 0.05));
        } catch {}
      },

      setMode(m: 'ai' | '2p') {
        this.mode = m;
        const p2Label = document.getElementById('carrom-p2-label');
        if (p2Label) {
          p2Label.innerText = m === 'ai' ? 'AI Rival (Black)' : 'Player 2 (Black)';
        }
        this.restart();
      },

      restart() {
        if (this.aiTimeoutId) {
          clearTimeout(this.aiTimeoutId);
          this.aiTimeoutId = null;
        }
        this.p1Score = 0;
        this.p2Score = 0;
        this.turn = 'p1';
        this.queenPocketedBy = '';
        this.queenCovered = false;
        this.isMoving = false;
        this.isAiming = false;

        this.setupPieces();
        this.updateHUD();

        if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
        this.loop();
      },

      setupPieces() {
        this.pieces = [];
        const cx = this.boardSize / 2;
        const cy = this.boardSize / 2;
        const r = 12.5;

        // Red Queen at exact center
        this.pieces.push({
          id: 'queen',
          type: 'queen',
          x: cx,
          y: cy,
          vx: 0,
          vy: 0,
          radius: r,
          mass: 1.0,
          color: '#e11d48',
          isPocketed: false,
          scoreVal: 30
        });

        // Inner circle of 6 pieces (alternating white and black)
        const innerR = r * 2.05;
        for (let i = 0; i < 6; i++) {
          const angle = (i * Math.PI) / 3;
          const isWhite = i % 2 === 0;
          this.pieces.push({
            id: `inner_${i}`,
            type: isWhite ? 'white' : 'black',
            x: cx + Math.cos(angle) * innerR,
            y: cy + Math.sin(angle) * innerR,
            vx: 0,
            vy: 0,
            radius: r,
            mass: 1.0,
            color: isWhite ? '#f8fafc' : '#1e293b',
            isPocketed: false,
            scoreVal: isWhite ? 10 : 5
          });
        }

        // Outer circle of 12 pieces
        const outerR = r * 4.08;
        for (let i = 0; i < 12; i++) {
          const angle = (i * Math.PI) / 6 + 0.26;
          const isWhite = (i % 2 === 0);
          this.pieces.push({
            id: `outer_${i}`,
            type: isWhite ? 'white' : 'black',
            x: cx + Math.cos(angle) * outerR,
            y: cy + Math.sin(angle) * outerR,
            vx: 0,
            vy: 0,
            radius: r,
            mass: 1.0,
            color: isWhite ? '#f8fafc' : '#1e293b',
            isPocketed: false,
            scoreVal: isWhite ? 10 : 5
          });
        }

        // Setup Player Striker along baseline
        this.resetStriker();
      },

      resetStriker() {
        const slider = document.getElementById('carrom-striker-slider') as HTMLInputElement | null;
        const posX = slider ? parseFloat(slider.value) : 240;
        const baselineY = this.turn === 'p1' ? 395 : 85;

        this.striker = {
          id: 'striker',
          type: 'striker',
          x: posX,
          y: baselineY,
          vx: 0,
          vy: 0,
          radius: 17.5,
          mass: 2.8,
          color: '#facc15',
          isPocketed: false,
          scoreVal: 0
        };
      },

      updateStrikerPosition(x: number) {
        if (this.audioCtx?.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
        if (this.isMoving || !this.striker) return;
        this.striker.x = x;
        const label = document.getElementById('carrom-slider-val');
        if (label) {
          if (x < 180) label.innerText = 'Left';
          else if (x > 300) label.innerText = 'Right';
          else label.innerText = 'Center';
        }
      },

      bindEvents() {
        if (!this.canvas) return;

        const getPos = (e: MouseEvent | Touch) => {
          const rect = this.canvas!.getBoundingClientRect();
          return {
            x: ((e.clientX - rect.left) / rect.width) * this.boardSize,
            y: ((e.clientY - rect.top) / rect.height) * this.boardSize
          };
        };

        const handleStart = (pos: { x: number; y: number }) => {
          if (this.audioCtx?.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
          }
          if (this.isMoving || !this.striker) return;
          if (this.mode === 'ai' && this.turn === 'p2') return;

          const dist = Math.hypot(pos.x - this.striker.x, pos.y - this.striker.y);
          if (dist < 40) {
            this.isAiming = true;
            this.aimStart = { x: this.striker.x, y: this.striker.y };
            this.aimEnd = pos;
          }
        };

        const handleMove = (pos: { x: number; y: number }) => {
          if (!this.isAiming) return;
          this.aimEnd = pos;
        };

        const handleEnd = () => {
          if (!this.isAiming || !this.striker) return;
          this.isAiming = false;

          // Pull back vector
          const dx = this.aimStart.x - this.aimEnd.x;
          const dy = this.aimStart.y - this.aimEnd.y;
          const power = Math.min(22, Math.hypot(dx, dy) * 0.28);

          if (power > 1.2) {
            const angle = Math.atan2(dy, dx);
            this.striker.vx = Math.cos(angle) * power;
            this.striker.vy = Math.sin(angle) * power;
            this.isMoving = true;
            this.playClack(false);
          }
        };

        if (this.mouseUpHandler) window.removeEventListener('mouseup', this.mouseUpHandler);
        if (this.touchEndHandler) window.removeEventListener('touchend', this.touchEndHandler);
        this.mouseUpHandler = () => handleEnd();
        this.touchEndHandler = () => handleEnd();

        this.canvas.addEventListener('mousedown', (e: MouseEvent) => handleStart(getPos(e)));
        this.canvas.addEventListener('mousemove', (e: MouseEvent) => handleMove(getPos(e)));
        window.addEventListener('mouseup', this.mouseUpHandler);

        this.canvas.addEventListener('touchstart', (e: TouchEvent) => {
          if (e.cancelable) e.preventDefault();
          if (e.touches.length > 0) handleStart(getPos(e.touches[0]));
        }, { passive: false });
        this.canvas.addEventListener('touchmove', (e: TouchEvent) => {
          if (e.cancelable) e.preventDefault();
          if (e.touches.length > 0) handleMove(getPos(e.touches[0]));
        }, { passive: false });
        window.addEventListener('touchend', this.touchEndHandler);
      },

      loop() {
        this.animFrameId = requestAnimationFrame(() => this.loop());
        this.updatePhysics();
        this.draw();
      },

      updatePhysics() {
        if (!this.isMoving) return;

        let anyPieceMoving = false;
        const allPieces = [...this.pieces.filter((p: CarromPiece) => !p.isPocketed)];
        if (this.striker && !this.striker.isPocketed) allPieces.push(this.striker);

        // Sub-stepping for rock-solid collision stability
        const subSteps = 6;
        for (let step = 0; step < subSteps; step++) {
          allPieces.forEach((p: CarromPiece) => {
            p.x += p.vx / subSteps;
            p.y += p.vy / subSteps;

            // Deceleration Friction
            p.vx *= Math.pow(0.985, 1 / subSteps);
            p.vy *= Math.pow(0.985, 1 / subSteps);

            if (Math.hypot(p.vx, p.vy) > 0.05) anyPieceMoving = true;

            // Wooden Bumper Wall Rebound
            const minX = 26 + p.radius;
            const maxX = this.boardSize - 26 - p.radius;
            const minY = 26 + p.radius;
            const maxY = this.boardSize - 26 - p.radius;

            if (p.x < minX) { p.x = minX; p.vx = -p.vx * 0.78; this.playClack(false); }
            if (p.x > maxX) { p.x = maxX; p.vx = -p.vx * 0.78; this.playClack(false); }
            if (p.y < minY) { p.y = minY; p.vy = -p.vy * 0.78; this.playClack(false); }
            if (p.y > maxY) { p.y = maxY; p.vy = -p.vy * 0.78; this.playClack(false); }

            // Pocket Check
            this.pockets.forEach((pkt: { x: number; y: number }) => {
              const d = Math.hypot(p.x - pkt.x, p.y - pkt.y);
              if (d < this.pocketRadius) {
                p.isPocketed = true;
                p.vx = 0;
                p.vy = 0;
                this.playClack(true);
                this.handlePocket(p);
              }
            });
          });

          // Piece-to-Piece 2D Elastic Collisions
          for (let i = 0; i < allPieces.length; i++) {
            for (let j = i + 1; j < allPieces.length; j++) {
              const p1 = allPieces[i];
              const p2 = allPieces[j];
              if (p1.isPocketed || p2.isPocketed) continue;

              const dx = p2.x - p1.x;
              const dy = p2.y - p1.y;
              const dist = Math.hypot(dx, dy);
              const minDist = p1.radius + p2.radius;

              if (dist < minDist && dist > 0.001) {
                // Separate overlap
                const overlap = (minDist - dist) / 2;
                const nx = dx / dist;
                const ny = dy / dist;

                p1.x -= nx * overlap;
                p1.y -= ny * overlap;
                p2.x += nx * overlap;
                p2.y += ny * overlap;

                // 2D Elastic Momentum Resolution
                const kx = p1.vx - p2.vx;
                const ky = p1.vy - p2.vy;
                const p = 2 * (nx * kx + ny * ky) / (p1.mass + p2.mass);

                p1.vx -= p * p2.mass * nx * 0.94;
                p1.vy -= p * p2.mass * ny * 0.94;
                p2.vx += p * p1.mass * nx * 0.94;
                p2.vy += p * p1.mass * ny * 0.94;

                this.playClack(false);
              }
            }
          }
        }

        // When everything settles to a stop:
        if (!anyPieceMoving) {
          this.isMoving = false;
          this.finishTurn();
        }
      },

      handlePocket(piece: CarromPiece) {
        if (piece.type === 'striker') {
          if (this.turn === 'p1') this.p1Score = Math.max(0, this.p1Score - 5);
          else this.p2Score = Math.max(0, this.p2Score - 5);
        } else if (piece.type === 'queen') {
          this.queenPocketedBy = this.turn;
        } else {
          const pts = piece.scoreVal;
          if (this.turn === 'p1') {
            this.p1Score += pts;
          } else {
            this.p2Score += pts;
          }

          if (this.queenPocketedBy === this.turn && !this.queenCovered) {
            this.queenCovered = true;
            if (this.turn === 'p1') this.p1Score += 30;
            else this.p2Score += 30;
          }
        }

        this.updateHUD();
      },

      finishTurn() {
        // If Queen was pocketed but not covered, Queen returns to center
        if (this.queenPocketedBy && !this.queenCovered) {
          const queen = this.pieces.find((p: CarromPiece) => p.type === 'queen');
          if (queen) {
            queen.isPocketed = false;
            queen.x = this.boardSize / 2;
            queen.y = this.boardSize / 2;
            queen.vx = 0;
            queen.vy = 0;
          }
          this.queenPocketedBy = '';
        }

        // Toggle Turn
        this.turn = this.turn === 'p1' ? 'p2' : 'p1';
        this.updateHUD();
        this.resetStriker();

        // Check if game cleared
        const remaining = this.pieces.filter((p: CarromPiece) => !p.isPocketed && p.type !== 'queen');
        if (remaining.length === 0) {
          return;
        }

        // If AI turn, trigger automated AI strike
        if (this.mode === 'ai' && this.turn === 'p2') {
          if (this.aiTimeoutId) clearTimeout(this.aiTimeoutId);
          this.aiTimeoutId = setTimeout(() => {
            this.aiTimeoutId = null;
            this.triggerAIMove();
          }, 600);
        }
      },

      triggerAIMove() {
        if (!this.striker || this.isMoving || !document.getElementById('carrom-canvas')) return;

        // Find nearest pocketable black or queen piece
        const targets = this.pieces.filter((p: CarromPiece) => !p.isPocketed && (p.type === 'black' || p.type === 'queen'));
        if (targets.length === 0) return;

        const target = targets[Math.floor(Math.random() * targets.length)];
        const aimDx = target.x - this.striker.x;
        const aimDy = target.y - this.striker.y;
        const angle = Math.atan2(aimDy, aimDx);
        const power = 14 + Math.random() * 5;

        this.striker.vx = Math.cos(angle) * power;
        this.striker.vy = Math.sin(angle) * power;
        this.isMoving = true;
        this.playClack(false);
      },

      updateHUD() {
        const s1 = document.getElementById('carrom-p1-score');
        const s2 = document.getElementById('carrom-p2-score');
        const t1 = document.getElementById('carrom-turn-p1');
        const t2 = document.getElementById('carrom-turn-p2');
        const qStat = document.getElementById('carrom-queen-status');

        if (s1) s1.innerText = `${this.p1Score} pts`;
        if (s2) s2.innerText = `${this.p2Score} pts`;

        if (t1 && t2) {
          if (this.turn === 'p1') {
            t1.classList.remove('hidden');
            t2.classList.add('hidden');
          } else {
            t1.classList.add('hidden');
            t2.classList.remove('hidden');
          }
        }

        if (qStat) {
          const queen = this.pieces.find((p: CarromPiece) => p.type === 'queen');
          if (queen?.isPocketed) {
            qStat.innerText = this.queenCovered ? "Covered (+30)" : "Pocketed (Pending Cover)";
            qStat.className = "text-[10px] text-emerald-400 font-bold";
          } else {
            qStat.innerText = "On Board (30)";
            qStat.className = "text-[10px] text-rose-400 font-bold";
          }
        }
      },

      draw() {
        if (!this.ctx || !this.canvas) return;
        const ctx = this.ctx;
        const b = this.boardSize;

        // Clear Board Surface (Polished English Birch plywood)
        ctx.fillStyle = '#edd298';
        ctx.fillRect(0, 0, b, b);

        // Soft natural wood grain lines
        ctx.strokeStyle = 'rgba(160, 115, 65, 0.08)';
        ctx.lineWidth = 2;
        for (let i = 0; i < b; i += 18) {
          ctx.beginPath();
          ctx.moveTo(0, i);
          ctx.lineTo(b, i);
          ctx.stroke();
        }

        // Dark Wood Border Frame
        ctx.strokeStyle = '#4a2511';
        ctx.lineWidth = 24;
        ctx.strokeRect(12, 12, b - 24, b - 24);

        // 4 Corner Pockets
        this.pockets.forEach((pkt: { x: number; y: number }) => {
          ctx.fillStyle = '#0a0a0a';
          ctx.beginPath();
          ctx.arc(pkt.x, pkt.y, this.pocketRadius, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#854d0e';
          ctx.lineWidth = 2;
          ctx.stroke();
        });

        // Center Concentric Circles
        const cx = b / 2;
        const cy = b / 2;

        ctx.strokeStyle = '#991b1b';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, 32, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(cx, cy, 12, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = '#1e293b';
        ctx.beginPath();
        ctx.arc(cx, cy, 85, 0, Math.PI * 2);
        ctx.stroke();

        // 4 Baselines with target circles
        const drawBaseline = (y: number) => {
          ctx.strokeStyle = '#991b1b';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(110, y);
          ctx.lineTo(370, y);
          ctx.stroke();

          // End circles
          ctx.fillStyle = '#dc2626';
          ctx.beginPath();
          ctx.arc(110, y, 9, 0, Math.PI * 2);
          ctx.arc(370, y, 9, 0, Math.PI * 2);
          ctx.fill();
        };

        drawBaseline(85);  // Top baseline
        drawBaseline(395); // Bottom baseline

        // Draw Aiming Guide Line
        if (this.isAiming && this.striker) {
          const dx = this.aimStart.x - this.aimEnd.x;
          const dy = this.aimStart.y - this.aimEnd.y;

          // Aim trajectory line
          ctx.strokeStyle = 'rgba(250, 204, 21, 0.85)';
          ctx.lineWidth = 3;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(this.striker.x, this.striker.y);
          ctx.lineTo(this.striker.x + dx * 2.5, this.striker.y + dy * 2.5);
          ctx.stroke();
          ctx.setLineDash([]);

          // Pull back arrow
          ctx.strokeStyle = '#f43f5e';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(this.aimStart.x, this.aimStart.y);
          ctx.lineTo(this.aimEnd.x, this.aimEnd.y);
          ctx.stroke();
        }

        // Draw Carrom Pieces
        this.pieces.forEach((p: CarromPiece) => {
          if (p.isPocketed) return;

          // Soft drop shadow
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.beginPath();
          ctx.arc(p.x + 2, p.y + 3, p.radius, 0, Math.PI * 2);
          ctx.fill();

          // Piece Body
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();

          // Rim groove
          ctx.strokeStyle = p.type === 'white' ? '#cbd5e1' : p.type === 'queen' ? '#f43f5e' : '#475569';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius - 3, 0, Math.PI * 2);
          ctx.stroke();

          // Center accent
          if (p.type === 'queen') {
            ctx.fillStyle = '#fde047';
            ctx.beginPath();
            ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
            ctx.fill();
          }
        });

        // Draw Striker
        if (this.striker && !this.striker.isPocketed) {
          const s = this.striker;
          // Shadow
          ctx.fillStyle = 'rgba(0,0,0,0.4)';
          ctx.beginPath();
          ctx.arc(s.x + 3, s.y + 4, s.radius, 0, Math.PI * 2);
          ctx.fill();

          // Heavy acrylic glossy body
          ctx.fillStyle = '#fef08a';
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
          ctx.fill();

          // Inner gold star/ring
          ctx.strokeStyle = '#ca8a04';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(s.x, s.y, s.radius - 4, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = '#b45309';
          ctx.beginPath();
          ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    setTimeout(() => {
      (window as any).MashCarromCtrl.init();
    }, 50);
  },
  onClose() {
    const ctrl = (window as any).MashCarromCtrl;
    if (!ctrl) return;
    if (ctrl.animFrameId) {
      cancelAnimationFrame(ctrl.animFrameId);
      ctrl.animFrameId = 0;
    }
    if (ctrl.aiTimeoutId) {
      clearTimeout(ctrl.aiTimeoutId);
      ctrl.aiTimeoutId = null;
    }
    if (ctrl.mouseUpHandler) {
      window.removeEventListener('mouseup', ctrl.mouseUpHandler);
      ctrl.mouseUpHandler = null;
    }
    if (ctrl.touchEndHandler) {
      window.removeEventListener('touchend', ctrl.touchEndHandler);
      ctrl.touchEndHandler = null;
    }
    if (ctrl.audioCtx) {
      try { ctrl.audioCtx.close(); } catch {}
      ctrl.audioCtx = null;
    }
  }
};
