// Standalone Klondike Solitaire Application for MashOS
import type { AppDefinition } from '../../core/types.ts';
import { notifications } from '../../core/notifications.ts';

export const solitaireApp: AppDefinition = {
  id: 'solitaire',
  name: 'Solitaire',
  icon: 'layout-grid',
  width: '640px',
  height: '560px',
  render() {
    return `
      <div class="flex flex-col h-full bg-[#0d4529] text-slate-100 font-sans text-xs select-none" id="mash-solitaire-root">
        <!-- Top Toolbar -->
        <div class="h-10 bg-emerald-950 border-b border-emerald-800/80 px-3 flex items-center justify-between">
          <div class="flex items-center space-x-2">
            <span class="text-base">🃏</span>
            <span class="font-bold text-xs text-white">Klondike Solitaire</span>
            <span class="text-[10px] text-emerald-400 font-mono" id="sol-score">Score: 0</span>
          </div>

          <div class="flex items-center space-x-2">
            <button onclick="window.MashSolitaireCtrl.dealNewGame()"
              class="px-2.5 py-1 bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg font-medium text-xs transition cursor-pointer shadow-xs">
              New Game
            </button>
            <button onclick="window.MashSolitaireCtrl.autoCollect()"
              class="px-2.5 py-1 bg-emerald-800/80 hover:bg-emerald-700 text-emerald-200 rounded-lg font-medium text-xs transition cursor-pointer shadow-xs">
              Auto Finish
            </button>
          </div>
        </div>

        <!-- Green Felt Game Area -->
        <div class="flex-1 p-2 sm:p-4 overflow-auto flex flex-col justify-between">
          <!-- Top Row: Stock, Waste, and 4 Foundations -->
          <div class="flex items-center justify-between mb-4 pb-3 border-b border-emerald-800/60 max-w-lg mx-auto w-full gap-2">
            <div class="flex items-center space-x-1.5 sm:space-x-3">
              <!-- Stock Pile -->
              <div onclick="window.MashSolitaireCtrl.drawCard()" id="sol-stock"
                class="w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-emerald-600 bg-emerald-900/90 flex items-center justify-center cursor-pointer shadow-lg hover:border-emerald-400 text-base sm:text-xl transition hover:scale-105 active:scale-95">
                🂠
              </div>
              <!-- Waste Pile -->
              <div id="sol-waste" class="w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-dashed border-emerald-700/80 flex items-center justify-center text-xs font-bold transition"></div>
            </div>

            <!-- Foundations (4 Suits) -->
            <div class="flex items-center space-x-1 sm:space-x-2">
              <div id="sol-found-0" class="w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-emerald-700/80 bg-emerald-900/40 flex items-center justify-center text-rose-400 font-bold text-sm sm:text-lg">♥</div>
              <div id="sol-found-1" class="w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-emerald-700/80 bg-emerald-900/40 flex items-center justify-center text-rose-400 font-bold text-sm sm:text-lg">♦</div>
              <div id="sol-found-2" class="w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-emerald-700/80 bg-emerald-900/40 flex items-center justify-center text-slate-300 font-bold text-sm sm:text-lg">♣</div>
              <div id="sol-found-3" class="w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-emerald-700/80 bg-emerald-900/40 flex items-center justify-center text-slate-300 font-bold text-sm sm:text-lg">♠</div>
            </div>
          </div>

          <!-- Tableau (7 Columns) -->
          <div id="sol-tableau" class="flex justify-between gap-1 max-w-lg mx-auto w-full flex-1"></div>

          <div class="text-[11px] text-emerald-400/80 text-center mt-3 font-medium">
            Click cards to auto-play to foundations or opposite-color columns
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashSolitaireCtrl = {
      deck: [] as any[],
      stock: [] as any[],
      waste: [] as any[],
      foundations: [[], [], [], []] as any[][],
      tableau: [[], [], [], [], [], [], []] as any[][],
      score: 0,
      autoCollectTimer: null as ReturnType<typeof setTimeout> | null,

      init() {
        this.dealNewGame();
      },

      dealNewGame() {
        if (this.autoCollectTimer) {
          clearTimeout(this.autoCollectTimer);
          this.autoCollectTimer = null;
        }
        const suits = ['♥', '♦', '♣', '♠'];
        const values = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
        const cards: Array<{ suit: string; val: string; num: number; isRed: boolean; faceUp: boolean }> = [];

        suits.forEach((suit, sIdx) => {
          values.forEach((val, vIdx) => {
            cards.push({
              suit,
              val,
              num: vIdx + 1,
              isRed: sIdx < 2,
              faceUp: false
            });
          });
        });

        // Fisher-Yates Shuffle
        for (let i = cards.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [cards[i], cards[j]] = [cards[j], cards[i]];
        }

        this.foundations = [[], [], [], []];
        this.waste = [];
        this.tableau = [[], [], [], [], [], [], []];
        this.score = 0;

        // Deal 7 columns
        for (let col = 0; col < 7; col++) {
          for (let i = 0; i <= col; i++) {
            const card = cards.pop()!;
            if (i === col) card.faceUp = true;
            this.tableau[col].push(card);
          }
        }

        this.stock = cards;
        this.render();
      },

      drawCard() {
        if (this.stock.length > 0) {
          const card = this.stock.pop();
          card.faceUp = true;
          this.waste.push(card);
        } else if (this.waste.length > 0) {
          this.stock = this.waste.reverse().map((c: any) => { c.faceUp = false; return c; });
          this.waste = [];
        }
        this.render();
      },

      render() {
        const scoreEl = document.getElementById('sol-score');
        const wasteEl = document.getElementById('sol-waste');
        const tableauEl = document.getElementById('sol-tableau');
        if (scoreEl) scoreEl.innerText = `Score: ${this.score}`;
        if (!wasteEl || !tableauEl) return;

        // Render waste
        if (this.waste.length > 0) {
          const top = this.waste[this.waste.length - 1];
          wasteEl.className = `w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl bg-white border border-slate-300 shadow-md flex flex-col justify-between p-1 sm:p-1.5 cursor-pointer font-bold select-none hover:scale-105 transition ${top.isRed ? 'text-red-600' : 'text-slate-900'}`;
          wasteEl.innerHTML = `<div class="text-[10px] sm:text-xs leading-none">${top.val}</div><div class="text-center text-sm sm:text-lg leading-none">${top.suit}</div><div class="text-right text-[9px] sm:text-[10px] leading-none">${top.val}</div>`;
          wasteEl.onclick = () => this.tryAutoMoveCard(top, 'waste');
        } else {
          wasteEl.className = 'w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-dashed border-emerald-700/80 flex items-center justify-center text-xs text-emerald-600/50';
          wasteEl.innerHTML = '';
          wasteEl.onclick = null;
        }

        // Render foundations
        this.foundations.forEach((found: any[], idx: number) => {
          const el = document.getElementById(`sol-found-${idx}`);
          if (!el) return;
          if (found.length > 0) {
            const top = found[found.length - 1];
            el.className = `w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl bg-white border border-slate-300 shadow-md flex flex-col justify-between p-1 sm:p-1.5 font-bold ${top.isRed ? 'text-red-600' : 'text-slate-900'}`;
            el.innerHTML = `<div class="text-[10px] sm:text-xs leading-none">${top.val}</div><div class="text-center text-sm sm:text-lg leading-none">${top.suit}</div><div class="text-right text-[9px] sm:text-[10px] leading-none">${top.val}</div>`;
          } else {
            const symbols = ['♥', '♦', '♣', '♠'];
            el.className = 'w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-emerald-700/80 bg-emerald-900/40 flex items-center justify-center font-bold text-sm sm:text-lg ' + (idx < 2 ? 'text-rose-400' : 'text-slate-300');
            el.innerHTML = symbols[idx];
          }
        });

        // Render tableau
        tableauEl.innerHTML = this.tableau.map((col: any[], colIdx: number) => `
          <div class="flex flex-col space-y-[-34px] sm:space-y-[-48px]">
            ${col.length === 0 ? `
              <div onclick="window.MashSolitaireCtrl.moveKingToCol(${colIdx})"
                class="w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl border-2 border-dashed border-emerald-700/80 flex items-center justify-center text-xs font-bold text-emerald-600/60 cursor-pointer hover:border-emerald-500">
                K
              </div>
            ` : col.map((card: any, cardIdx: number) => `
              <div onclick="window.MashSolitaireCtrl.clickTableauCard(${colIdx}, ${cardIdx})"
                class="w-10 sm:w-14 h-14 sm:h-20 rounded-lg sm:rounded-xl transition cursor-pointer shadow-md select-none ${
                  card.faceUp
                    ? `bg-white border border-slate-300 flex flex-col justify-between p-1 sm:p-1.5 font-bold hover:scale-105 ${card.isRed ? 'text-red-600' : 'text-slate-900'}`
                    : 'bg-emerald-900 border-2 border-emerald-600 flex items-center justify-center text-sm sm:text-base text-emerald-400 hover:border-emerald-400'
                }">
                ${card.faceUp ? `
                  <div class="text-[9px] sm:text-[10px] leading-none">${card.val}</div>
                  <div class="text-center text-xs sm:text-sm leading-none">${card.suit}</div>
                  <div class="text-right text-[8px] sm:text-[9px] leading-none">${card.val}</div>
                ` : '🂠'}
              </div>
            `).join('')}
          </div>
        `).join('');

        this.checkWin();
      },

      tryAutoMoveCard(card: any, from: 'waste' | number) {
        // Try move to foundation first
        for (let i = 0; i < 4; i++) {
          const f = this.foundations[i];
          const expectedNum = f.length + 1;
          const suitMatches = (i === 0 && card.suit === '♥') ||
                              (i === 1 && card.suit === '♦') ||
                              (i === 2 && card.suit === '♣') ||
                              (i === 3 && card.suit === '♠');

          if (suitMatches && card.num === expectedNum) {
            f.push(card);
            this.score += 10;
            if (from === 'waste') {
              this.waste.pop();
            } else {
              this.tableau[from].pop();
              if (this.tableau[from].length > 0) {
                this.tableau[from][this.tableau[from].length - 1].faceUp = true;
              }
            }
            this.render();
            return true;
          }
        }

        // Try move to another column on tableau (descending, alternating colors)
        for (let c = 0; c < 7; c++) {
          if (from === c) continue;
          const destCol = this.tableau[c];
          if (destCol.length === 0) {
            if (card.num === 13) { // King to empty column
              destCol.push(card);
              if (from === 'waste') {
                this.waste.pop();
              } else {
                this.tableau[from].pop();
                if (this.tableau[from].length > 0) {
                  this.tableau[from][this.tableau[from].length - 1].faceUp = true;
                }
              }
              this.render();
              return true;
            }
          } else {
            const destTop = destCol[destCol.length - 1];
            if (destTop.faceUp && destTop.isRed !== card.isRed && destTop.num === card.num + 1) {
              destCol.push(card);
              this.score += 5;
              if (from === 'waste') {
                this.waste.pop();
              } else {
                this.tableau[from].pop();
                if (this.tableau[from].length > 0) {
                  this.tableau[from][this.tableau[from].length - 1].faceUp = true;
                }
              }
              this.render();
              return true;
            }
          }
        }

        return false;
      },

      clickTableauCard(colIdx: number, cardIdx: number) {
        const col = this.tableau[colIdx];
        const card = col[cardIdx];

        if (!card.faceUp) {
          if (cardIdx === col.length - 1) {
            card.faceUp = true;
            this.render();
          }
          return;
        }

        // If clicking the top card of column, attempt auto move
        if (cardIdx === col.length - 1) {
          this.tryAutoMoveCard(card, colIdx);
          return;
        }

        // Move sub-stack to another tableau column
        const movingStack = col.slice(cardIdx);
        const baseCard = movingStack[0];

        for (let targetCol = 0; targetCol < 7; targetCol++) {
          if (targetCol === colIdx) continue;
          const target = this.tableau[targetCol];

          if (target.length === 0) {
            if (baseCard.num === 13) {
              this.tableau[targetCol].push(...movingStack);
              this.tableau[colIdx] = col.slice(0, cardIdx);
              if (this.tableau[colIdx].length > 0) {
                this.tableau[colIdx][this.tableau[colIdx].length - 1].faceUp = true;
              }
              this.render();
              return;
            }
          } else {
            const topCard = target[target.length - 1];
            if (topCard.faceUp && topCard.isRed !== baseCard.isRed && topCard.num === baseCard.num + 1) {
              this.tableau[targetCol].push(...movingStack);
              this.tableau[colIdx] = col.slice(0, cardIdx);
              if (this.tableau[colIdx].length > 0) {
                this.tableau[colIdx][this.tableau[colIdx].length - 1].faceUp = true;
              }
              this.render();
              return;
            }
          }
        }
      },

      moveKingToCol(colIdx: number) {
        if (this.waste.length > 0 && this.waste[this.waste.length - 1].num === 13) {
          this.tableau[colIdx].push(this.waste.pop());
          this.render();
        }
      },

      autoCollect() {
        if (!document.getElementById('sol-tableau')) return;
        let moved = false;
        // Check waste card
        if (this.waste.length > 0) {
          const top = this.waste[this.waste.length - 1];
          for (let i = 0; i < 4; i++) {
            const f = this.foundations[i];
            const suitMatches = (i === 0 && top.suit === '♥') || (i === 1 && top.suit === '♦') || (i === 2 && top.suit === '♣') || (i === 3 && top.suit === '♠');
            if (suitMatches && top.num === f.length + 1) {
              f.push(this.waste.pop());
              moved = true;
              break;
            }
          }
        }

        // Check tableau tops
        for (let c = 0; c < 7; c++) {
          const col = this.tableau[c];
          if (col.length > 0) {
            const top = col[col.length - 1];
            if (top.faceUp) {
              for (let i = 0; i < 4; i++) {
                const f = this.foundations[i];
                const suitMatches = (i === 0 && top.suit === '♥') || (i === 1 && top.suit === '♦') || (i === 2 && top.suit === '♣') || (i === 3 && top.suit === '♠');
                if (suitMatches && top.num === f.length + 1) {
                  f.push(col.pop());
                  if (col.length > 0) col[col.length - 1].faceUp = true;
                  moved = true;
                  break;
                }
              }
            }
          }
        }

        if (moved) {
          this.score += 10;
          this.render();
          if (this.autoCollectTimer) clearTimeout(this.autoCollectTimer);
          this.autoCollectTimer = setTimeout(() => {
            this.autoCollectTimer = null;
            this.autoCollect();
          }, 120);
        }
      },

      checkWin() {
        const totalInFoundations = this.foundations.reduce((sum: number, f: any[]) => sum + f.length, 0);
        if (totalInFoundations === 52) {
          notifications.add("Solitaire Champion!", "You cleared all 52 cards to the foundations!", 'success');
        }
      }
    };

    setTimeout(() => {
      (window as any).MashSolitaireCtrl.init();
    }, 50);
  },
  onClose() {
    const ctrl = (window as any).MashSolitaireCtrl;
    if (ctrl?.autoCollectTimer) {
      clearTimeout(ctrl.autoCollectTimer);
      ctrl.autoCollectTimer = null;
    }
  }
};
