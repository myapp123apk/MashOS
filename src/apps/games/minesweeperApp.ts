// Standalone Minesweeper Application for MashOS
import type { AppDefinition } from '../../core/types.ts';

export const minesweeperApp: AppDefinition = {
  id: 'minesweeper',
  name: 'Minesweeper',
  icon: 'bomb',
  width: '460px',
  height: '540px',
  render() {
    return `
      <div class="flex flex-col h-full bg-slate-950 text-slate-100 font-sans text-xs select-none" id="mash-minesweeper-root">
        <!-- Top Toolbar with Difficulties -->
        <div class="h-10 bg-slate-900 border-b border-slate-800 px-3 flex items-center justify-between">
          <div class="flex items-center space-x-1.5">
            <span class="text-base">💣</span>
            <span class="font-bold text-xs text-white">Minesweeper</span>
          </div>

          <div class="flex items-center space-x-1 text-[11px]">
            <button onclick="window.MashMinesweeperCtrl.setDifficulty('easy')" id="mine-diff-easy"
              class="px-2.5 py-1 rounded-lg font-semibold bg-blue-600 text-white transition cursor-pointer">
              Easy
            </button>
            <button onclick="window.MashMinesweeperCtrl.setDifficulty('medium')" id="mine-diff-medium"
              class="px-2.5 py-1 rounded-lg font-medium text-slate-400 hover:text-white transition cursor-pointer">
              Medium
            </button>
            <button onclick="window.MashMinesweeperCtrl.setDifficulty('hard')" id="mine-diff-hard"
              class="px-2.5 py-1 rounded-lg font-medium text-slate-400 hover:text-white transition cursor-pointer">
              Expert
            </button>
          </div>
        </div>

        <!-- Game Canvas & Counters -->
        <div class="flex-1 flex flex-col items-center justify-center p-4 bg-slate-950 overflow-auto">
          <!-- Control Panel -->
          <div class="p-3 bg-slate-900 border border-slate-800 rounded-2xl mb-4 flex items-center space-x-8 text-xs font-mono shadow-lg">
            <div class="flex items-center space-x-1 text-rose-400 font-bold text-sm" id="mine-flag-counter">
              <span>🚩</span>
              <span id="mine-flag-num">010</span>
            </div>
            <button onclick="window.MashMinesweeperCtrl.reset()" class="text-2xl hover:scale-110 active:scale-90 transition cursor-pointer p-1 bg-slate-800 rounded-xl" id="mine-face-btn">😊</button>
            <div class="flex items-center space-x-1 text-amber-400 font-bold text-sm" id="mine-timer">
              <span>⏱</span>
              <span id="mine-time-num">000</span>
            </div>
          </div>

          <!-- Minesweeper Grid -->
          <div class="max-w-full overflow-x-auto pb-1 flex justify-center">
            <div id="minesweeper-grid" class="inline-grid gap-1 bg-slate-900 p-2.5 rounded-2xl border border-slate-800 shadow-2xl"></div>
          </div>

          <div class="text-[11px] text-slate-400 mt-3 text-center">
            Left click to uncover • Right click or Alt+Click to flag 🚩
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashMinesweeperCtrl = {
      difficulty: 'easy' as 'easy' | 'medium' | 'hard',
      rows: 9,
      cols: 9,
      totalMines: 10,
      grid: [] as any[],
      timerInterval: null as any,
      seconds: 0,
      gameOver: false,
      started: false,

      init() {
        this.reset();
      },

      setDifficulty(diff: 'easy' | 'medium' | 'hard') {
        this.difficulty = diff;
        if (diff === 'easy') {
          this.rows = 9;
          this.cols = 9;
          this.totalMines = 10;
        } else if (diff === 'medium') {
          this.rows = 14;
          this.cols = 14;
          this.totalMines = 28;
        } else {
          this.rows = 16;
          this.cols = 16;
          this.totalMines = 40;
        }

        ['easy', 'medium', 'hard'].forEach(d => {
          const btn = document.getElementById(`mine-diff-${d}`);
          if (btn) {
            btn.className = d === diff
              ? "px-2.5 py-1 rounded-lg font-semibold bg-blue-600 text-white transition cursor-pointer"
              : "px-2.5 py-1 rounded-lg font-medium text-slate-400 hover:text-white transition cursor-pointer";
          }
        });

        this.reset();
      },

      reset() {
        this.seconds = 0;
        this.gameOver = false;
        this.started = false;
        if (this.timerInterval) {
          clearInterval(this.timerInterval);
          this.timerInterval = null;
        }

        const face = document.getElementById('mine-face-btn');
        const timeNum = document.getElementById('mine-time-num');
        const flagNum = document.getElementById('mine-flag-num');
        if (face) face.innerText = '😊';
        if (timeNum) timeNum.innerText = '000';
        if (flagNum) flagNum.innerText = String(this.totalMines).padStart(3, '0');

        // Build blank field
        this.grid = [];
        for (let r = 0; r < this.rows; r++) {
          const row = [];
          for (let c = 0; c < this.cols; c++) {
            row.push({ isMine: false, revealed: false, flagged: false, count: 0, r, c });
          }
          this.grid.push(row);
        }

        // Place mines randomly
        let placed = 0;
        while (placed < this.totalMines) {
          const rr = Math.floor(Math.random() * this.rows);
          const cc = Math.floor(Math.random() * this.cols);
          if (!this.grid[rr][cc].isMine) {
            this.grid[rr][cc].isMine = true;
            placed++;
          }
        }

        // Compute adjacent numbers
        for (let r = 0; r < this.rows; r++) {
          for (let c = 0; c < this.cols; c++) {
            if (!this.grid[r][c].isMine) {
              let cnt = 0;
              for (let dr = -1; dr <= 1; dr++) {
                for (let dc = -1; dc <= 1; dc++) {
                  const nr = r + dr, nc = c + dc;
                  if (nr >= 0 && nr < this.rows && nc >= 0 && nc < this.cols) {
                    if (this.grid[nr][nc].isMine) cnt++;
                  }
                }
              }
              this.grid[r][c].count = cnt;
            }
          }
        }

        this.renderGrid();
      },

      renderGrid() {
        const gridEl = document.getElementById('minesweeper-grid');
        if (!gridEl) return;

        gridEl.style.gridTemplateColumns = `repeat(${this.cols}, minmax(0, 1fr))`;
        gridEl.innerHTML = '';

        const cellSize = this.difficulty === 'hard' ? 'w-6 h-6 text-[10px]' : this.difficulty === 'medium' ? 'w-7 h-7 text-xs' : 'w-8 h-8 text-xs';

        for (let r = 0; r < this.rows; r++) {
          for (let c = 0; c < this.cols; c++) {
            const cell = this.grid[r][c];
            const btn = document.createElement('button');
            btn.className = `${cellSize} rounded-lg font-bold font-mono transition flex items-center justify-center cursor-pointer select-none ${
              cell.revealed
                ? cell.isMine ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-100'
                : 'bg-slate-700 hover:bg-slate-600 text-slate-300 shadow-xs'
            }`;

            if (cell.flagged) {
              btn.innerText = '🚩';
            } else if (cell.revealed) {
              if (cell.isMine) {
                btn.innerText = '💣';
              } else if (cell.count > 0) {
                btn.innerText = String(cell.count);
                const colors = ['', 'text-blue-400', 'text-emerald-400', 'text-rose-400', 'text-purple-400', 'text-amber-400', 'text-cyan-400', 'text-pink-400', 'text-yellow-300'];
                btn.classList.add(colors[cell.count] || 'text-white');
              }
            }

            btn.onclick = (e) => {
              if (e.altKey) {
                this.toggleFlag(r, c);
              } else {
                this.reveal(r, c);
              }
            };

            btn.oncontextmenu = (e) => {
              e.preventDefault();
              this.toggleFlag(r, c);
            };

            gridEl.appendChild(btn);
          }
        }
      },

      startTimer() {
        if (this.started) return;
        this.started = true;
        this.timerInterval = setInterval(() => {
          if (!this.gameOver) {
            this.seconds++;
            const timeNum = document.getElementById('mine-time-num');
            if (timeNum) timeNum.innerText = String(Math.min(999, this.seconds)).padStart(3, '0');
          }
        }, 1000);
      },

      reveal(r: number, c: number) {
        if (this.gameOver) return;
        this.startTimer();

        const cell = this.grid[r][c];
        if (cell.flagged || cell.revealed) return;

        cell.revealed = true;

        if (cell.isMine) {
          // Game Over Loss
          this.gameOver = true;
          if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
          }
          const face = document.getElementById('mine-face-btn');
          if (face) face.innerText = '😵';

          // Reveal all mines
          for (let rr = 0; rr < this.rows; rr++) {
            for (let cc = 0; cc < this.cols; cc++) {
              if (this.grid[rr][cc].isMine) this.grid[rr][cc].revealed = true;
            }
          }
          this.renderGrid();
          return;
        }

        // Flood fill empty spaces
        if (cell.count === 0) {
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              const nr = r + dr, nc = c + dc;
              if (nr >= 0 && nr < this.rows && nc >= 0 && nc < this.cols) {
                if (!this.grid[nr][nc].revealed && !this.grid[nr][nc].flagged) {
                  this.reveal(nr, nc);
                }
              }
            }
          }
        }

        this.checkWin();
        this.renderGrid();
      },

      toggleFlag(r: number, c: number) {
        if (this.gameOver) return;
        const cell = this.grid[r][c];
        if (cell.revealed) return;

        cell.flagged = !cell.flagged;

        let flagsCount = 0;
        for (let rr = 0; rr < this.rows; rr++) {
          for (let cc = 0; cc < this.cols; cc++) {
            if (this.grid[rr][cc].flagged) flagsCount++;
          }
        }

        const remaining = Math.max(0, this.totalMines - flagsCount);
        const flagNum = document.getElementById('mine-flag-num');
        if (flagNum) flagNum.innerText = String(remaining).padStart(3, '0');

        this.renderGrid();
      },

      checkWin() {
        let unrevealedSafe = 0;
        for (let r = 0; r < this.rows; r++) {
          for (let c = 0; c < this.cols; c++) {
            if (!this.grid[r][c].isMine && !this.grid[r][c].revealed) {
              unrevealedSafe++;
            }
          }
        }

        if (unrevealedSafe === 0) {
          this.gameOver = true;
          if (this.timerInterval) {
            clearInterval(this.timerInterval);
            this.timerInterval = null;
          }
          const face = document.getElementById('mine-face-btn');
          if (face) face.innerText = '😎';
        }
      }
    };

    setTimeout(() => {
      (window as any).MashMinesweeperCtrl.init();
    }, 50);
  },
  onClose() {
    if ((window as any).MashMinesweeperCtrl?.timerInterval) {
      clearInterval((window as any).MashMinesweeperCtrl.timerInterval);
      (window as any).MashMinesweeperCtrl.timerInterval = null;
    }
  }
};
