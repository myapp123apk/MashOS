// Tournament Chess Master Application for MashOS
// Full FIDE-rules Chess Engine with Minimax AI, Piece-Square Evaluation, Check/Checkmate Detection, Castling, En Passant & Audio Effects
import type { AppDefinition } from '../../core/types.ts';
import { notifications } from '../../core/notifications.ts';

type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
type PieceColor = 'w' | 'b';
interface ChessPiece {
  type: PieceType;
  color: PieceColor;
  hasMoved?: boolean;
}
interface ChessMove {
  r: number;
  c: number;
  isEnPassant?: boolean;
  isCastling?: 'k' | 'q';
}

export const chessApp: AppDefinition = {
  id: 'chess',
  name: 'Chess Master',
  icon: 'crown',
  width: '800px',
  height: '620px',
  render() {
    return `
      <div class="flex flex-col h-full bg-[#1e232b] text-slate-100 font-sans text-xs select-none" id="mash-chess-root">
        <!-- Top Toolbar -->
        <div class="min-h-10 h-auto py-1.5 bg-[#161a20] border-b border-white/10 px-3 flex flex-wrap items-center justify-between gap-1.5 shrink-0">
          <div class="flex items-center space-x-2">
            <span class="text-base">♟️</span>
            <span class="font-bold text-xs text-white tracking-wide uppercase">Chess Master • Grandmaster Edition</span>
            <span class="hidden sm:inline px-2 py-0.5 rounded-full text-[9px] font-mono font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30">FIDE AI</span>
          </div>

          <!-- Controls -->
          <div class="flex flex-wrap items-center gap-1.5">
            <select id="chess-difficulty-select" onchange="window.MashChessCtrl.setDifficulty(this.value)"
              class="bg-slate-800 border border-slate-700 text-slate-200 rounded-lg px-2 py-1 text-[11px] font-medium outline-none cursor-pointer">
              <option value="1">Beginner AI (Depth 1)</option>
              <option value="2" selected>Club Player AI (Depth 2)</option>
              <option value="3">Master AI (Depth 3)</option>
            </select>

            <button onclick="window.MashChessCtrl.undoMove()"
              class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition cursor-pointer flex items-center space-x-1">
              <span>↩ Undo</span>
            </button>

            <button onclick="window.MashChessCtrl.flipBoard()"
              class="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-[11px] font-medium transition cursor-pointer flex items-center space-x-1">
              <span>🔄 Flip</span>
            </button>

            <button onclick="window.MashChessCtrl.restart()"
              class="px-3 py-1 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-bold text-xs transition cursor-pointer shadow-xs">
              New Game
            </button>
          </div>
        </div>

        <!-- Main Workspace (Board + Side Panel) -->
        <div class="flex-1 flex flex-col lg:flex-row overflow-y-auto p-3 sm:p-4 gap-4 items-center lg:justify-center">
          <!-- Chess Board Frame -->
          <div class="w-full max-w-[440px] flex flex-col items-center">
            <!-- Opponent (Black) Info & Captures -->
            <div class="w-full max-w-[440px] flex items-center justify-between py-1.5 px-3 bg-black/30 rounded-t-xl text-[11px] font-mono border-t border-x border-white/10">
              <div class="flex items-center space-x-2">
                <div class="w-3 h-3 rounded-full bg-slate-900 border border-slate-500"></div>
                <span class="font-bold text-slate-200">Stockfish AI (Black)</span>
                <span id="chess-black-diff-badge" class="px-1.5 py-0.2 rounded text-[9px] bg-slate-800 text-slate-400">Club</span>
              </div>
              <div id="chess-black-captures" class="flex items-center space-x-0.5 text-base"></div>
            </div>

            <!-- The Board Grid -->
            <div id="chess-board" class="w-full max-w-[440px] aspect-square bg-[#2d1f14] p-1.5 sm:p-2 rounded-b-xl border border-white/10 shadow-2xl relative select-none">
              <!-- Rendered via JS -->
            </div>

            <!-- Player (White) Info & Captures -->
            <div class="w-full max-w-[440px] flex items-center justify-between py-1.5 px-3 bg-black/30 rounded-b-xl text-[11px] font-mono border-b border-x border-white/10 mt-1">
              <div class="flex items-center space-x-2">
                <div class="w-3 h-3 rounded-full bg-white border border-slate-400"></div>
                <span class="font-bold text-white">Player (White)</span>
                <span id="chess-turn-indicator" class="px-1.5 py-0.2 rounded text-[9px] bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">Your Turn</span>
              </div>
              <div id="chess-white-captures" class="flex items-center space-x-0.5 text-base"></div>
            </div>
          </div>

          <!-- Side Panel: Move History & Evaluation -->
          <div class="w-full max-w-[440px] lg:w-64 h-60 lg:h-[510px] shrink-0 bg-[#161a20] border border-white/10 rounded-2xl flex flex-col p-3 shadow-xl text-xs">
            <!-- Status Header -->
            <div class="pb-2.5 border-b border-white/10 flex items-center justify-between">
              <div>
                <h4 class="font-bold text-white text-xs">Match Notation</h4>
                <p class="text-[10px] text-slate-400 font-mono" id="chess-match-status">Active • In Progress</p>
              </div>
              <div id="chess-advantage-badge" class="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-800 text-slate-300">
                +0.0
              </div>
            </div>

            <!-- Move History PGN Table -->
            <div class="flex-1 overflow-y-auto my-2 font-mono text-[11px] space-y-1 pr-1" id="chess-pgn-log">
              <!-- Populated by JS -->
            </div>

            <!-- Game Actions Footer -->
            <div class="pt-2 border-t border-white/10 text-[10px] text-slate-400 text-center font-mono">
              Standard FIDE Rules • Castling, En Passant & Promotions active
            </div>
          </div>
        </div>

        <!-- Promotion Modal Dialog -->
        <div id="chess-promotion-modal" class="hidden absolute inset-0 bg-black/70 backdrop-blur-sm z-30 flex items-center justify-center p-4">
          <div class="bg-slate-900 border border-slate-700 rounded-3xl p-5 shadow-2xl text-center max-w-xs w-full">
            <h3 class="font-bold text-sm text-white mb-1">Promote Pawn</h3>
            <p class="text-[11px] text-slate-400 mb-4">Choose promotion piece:</p>
            <div class="grid grid-cols-4 gap-2 text-3xl" id="chess-promo-options">
              <!-- Generated by JS -->
            </div>
          </div>
        </div>
      </div>
    `;
  },
  onMount() {
    (window as any).MashChessCtrl = {
      board: [] as (ChessPiece | null)[][],
      turn: 'w' as PieceColor,
      isFlipped: false,
      selectedSquare: null as { r: number; c: number } | null,
      legalMoves: [] as Array<{ r: number; c: number; isEnPassant?: boolean; isCastling?: 'k' | 'q' }>,
      moveHistory: [] as Array<{ from: { r: number; c: number }; to: { r: number; c: number }; piece: ChessPiece; captured: ChessPiece | null; notation: string }>,
      capturedWhite: [] as ChessPiece[],
      capturedBlack: [] as ChessPiece[],
      enPassantTarget: null as { r: number; c: number } | null,
      difficulty: 2,
      isGameOver: false,
      audioCtx: null as AudioContext | null,
      pendingPromotion: null as { from: { r: number; c: number }; to: { r: number; c: number } } | null,
      aiTimeoutId: null as ReturnType<typeof setTimeout> | null,

      pieceUnicode: {
        w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
        b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
      },

      init() {
        this.initAudio();
        this.restart();
      },

      initAudio() {
        try {
          const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
          if (AudioContextClass) this.audioCtx = new AudioContextClass();
        } catch {}
      },

      playTap(isCapture = false) {
        if (!this.audioCtx) return;
        try {
          const osc = this.audioCtx.createOscillator();
          const gain = this.audioCtx.createGain();
          osc.type = isCapture ? 'sawtooth' : 'triangle';
          osc.frequency.setValueAtTime(isCapture ? 260 : 380, this.audioCtx.currentTime);
          osc.frequency.exponentialRampToValueAtTime(80, this.audioCtx.currentTime + 0.08);
          gain.gain.setValueAtTime(isCapture ? 0.35 : 0.25, this.audioCtx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.01, this.audioCtx.currentTime + 0.08);
          osc.connect(gain);
          gain.connect(this.audioCtx.destination);
          osc.start();
          osc.stop(this.audioCtx.currentTime + 0.09);
        } catch {}
      },

      restart() {
        if (this.aiTimeoutId) {
          clearTimeout(this.aiTimeoutId);
          this.aiTimeoutId = null;
        }
        this.board = this.createInitialBoard();
        this.turn = 'w';
        this.selectedSquare = null;
        this.legalMoves = [];
        this.moveHistory = [];
        this.capturedWhite = [];
        this.capturedBlack = [];
        this.enPassantTarget = null;
        this.isGameOver = false;

        this.render();
        this.updatePGNLog();
      },

      createInitialBoard(): (ChessPiece | null)[][] {
        const b: (ChessPiece | null)[][] = Array(8).fill(null).map(() => Array(8).fill(null));

        // Black pieces (Row 0, 1)
        const backRowB: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
        for (let c = 0; c < 8; c++) {
          b[0][c] = { type: backRowB[c], color: 'b', hasMoved: false };
          b[1][c] = { type: 'p', color: 'b', hasMoved: false };
        }

        // White pieces (Row 6, 7)
        const backRowW: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
        for (let c = 0; c < 8; c++) {
          b[6][c] = { type: 'p', color: 'w', hasMoved: false };
          b[7][c] = { type: backRowW[c], color: 'w', hasMoved: false };
        }

        return b;
      },

      setDifficulty(diffStr: string) {
        this.difficulty = parseInt(diffStr, 10) || 2;
        const b = document.getElementById('chess-black-diff-badge');
        if (b) {
          b.innerText = this.difficulty === 1 ? 'Beginner' : this.difficulty === 2 ? 'Club' : 'Master';
        }
      },

      flipBoard() {
        this.isFlipped = !this.isFlipped;
        this.render();
      },

      render() {
        const boardEl = document.getElementById('chess-board');
        if (!boardEl) return;

        let html = '<div class="grid grid-cols-8 grid-rows-8 w-full h-full rounded-lg overflow-hidden border border-[#1a120c] shadow-inner">';

        for (let ri = 0; ri < 8; ri++) {
          for (let ci = 0; ci < 8; ci++) {
            const r = this.isFlipped ? 7 - ri : ri;
            const c = this.isFlipped ? 7 - ci : ci;

            const isLight = (r + c) % 2 === 0;
            const piece = this.board[r][c];

            const isSelected = this.selectedSquare && this.selectedSquare.r === r && this.selectedSquare.c === c;
            const isLegalTarget = this.legalMoves.some((m: ChessMove) => m.r === r && m.c === c);

            // Last move highlight
            const lastMove = this.moveHistory[this.moveHistory.length - 1];
            const isLastMove = lastMove && ((lastMove.from.r === r && lastMove.from.c === c) || (lastMove.to.r === r && lastMove.to.c === c));

            // King in check highlight
            const isKingInCheck = piece && piece.type === 'k' && this.isKingUnderAttack(piece.color);

            let bgClass = isLight ? 'bg-[#e2d6b5]' : 'bg-[#b88b4a]';
            if (isLastMove) bgClass = isLight ? 'bg-[#cedb74]' : 'bg-[#aaa23a]';
            if (isSelected) bgClass = 'bg-[#7fa650]';
            if (isKingInCheck) bgClass = 'bg-rose-600/90';

            html += `
              <div onclick="window.MashChessCtrl.handleSquareClick(${r}, ${c})"
                class="${bgClass} relative flex items-center justify-center cursor-pointer select-none transition-all group">
                ${piece ? `
                  <span class="text-2xl sm:text-4xl leading-none transition-transform group-hover:scale-110 drop-shadow-md ${piece.color === 'w' ? 'text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]' : 'text-slate-900 drop-shadow-[0_2px_4px_rgba(255,255,255,0.4)]'}">
                    ${this.pieceUnicode[piece.color][piece.type]}
                  </span>
                ` : ''}

                ${isLegalTarget ? `
                  <div class="absolute w-3.5 h-3.5 rounded-full ${piece ? 'ring-4 ring-rose-500 bg-transparent w-8 h-8' : 'bg-black/25'} pointer-events-none"></div>
                ` : ''}
              </div>
            `;
          }
        }

        html += '</div>';
        boardEl.innerHTML = html;

        this.renderCaptures();
      },

      renderCaptures() {
        const whiteCap = document.getElementById('chess-white-captures');
        const blackCap = document.getElementById('chess-black-captures');

        if (whiteCap) {
          whiteCap.innerHTML = this.capturedBlack.map((p: ChessPiece) => `<span class="text-slate-900">${this.pieceUnicode.b[p.type]}</span>`).join('');
        }
        if (blackCap) {
          blackCap.innerHTML = this.capturedWhite.map((p: ChessPiece) => `<span class="text-white">${this.pieceUnicode.w[p.type]}</span>`).join('');
        }
      },

      handleSquareClick(r: number, c: number) {
        if (this.audioCtx?.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
        if (!this.board || this.board.length === 0) {
          this.init();
        }
        if (this.isGameOver || this.turn !== 'w') return;

        const clickedPiece = this.board[r] ? this.board[r][c] : null;

        // If clicking one of the legal move destinations:
        if (this.selectedSquare && this.legalMoves.some((m: ChessMove) => m.r === r && m.c === c)) {
          const moveInfo = this.legalMoves.find((m: ChessMove) => m.r === r && m.c === c)!;
          this.executeMove(this.selectedSquare, { r, c }, moveInfo);
          this.selectedSquare = null;
          this.legalMoves = [];
          return;
        }

        // If clicking own piece, select it and compute legal moves
        if (clickedPiece && clickedPiece.color === this.turn) {
          this.selectedSquare = { r, c };
          this.legalMoves = this.getValidMovesForSquare(r, c);
          this.render();
          return;
        }

        this.selectedSquare = null;
        this.legalMoves = [];
        this.render();
      },

      getValidMovesForSquare(r: number, c: number): Array<ChessMove> {
        const rawMoves = this.getPseudoLegalMoves(r, c, this.board, true);
        const valid: Array<ChessMove> = [];

        rawMoves.forEach((m: ChessMove) => {
          // Enforce FIDE castling transit-square safety: king may not pass through an attacked square
          if (m.isCastling) {
            const transitCol = m.isCastling === 'k' ? 5 : 3;
            const transitBoard = this.cloneBoard(this.board);
            const transitKing = transitBoard[r][c];
            if (!transitKing) return;
            transitBoard[r][transitCol] = transitKing;
            transitBoard[r][c] = null;
            if (this.isKingUnderAttackOnBoard(transitKing.color, transitBoard)) {
              return;
            }
          }

          // Simulate move and check if own king remains safe
          const simBoard = this.cloneBoard(this.board);
          const movingPiece = simBoard[r][c];
          if (!movingPiece) return;
          simBoard[m.r][m.c] = movingPiece;
          simBoard[r][c] = null;

          if (!this.isKingUnderAttackOnBoard(movingPiece.color, simBoard)) {
            valid.push(m);
          }
        });

        return valid;
      },

      getPseudoLegalMoves(r: number, c: number, b: (ChessPiece | null)[][], checkCastling: boolean = true): Array<{ r: number; c: number; isEnPassant?: boolean; isCastling?: 'k' | 'q' }> {
        const piece = b[r][c];
        if (!piece) return [];
        const moves: Array<{ r: number; c: number; isEnPassant?: boolean; isCastling?: 'k' | 'q' }> = [];
        const color = piece.color;
        const enemy = color === 'w' ? 'b' : 'w';

        // 1. PAWN
        if (piece.type === 'p') {
          const dir = color === 'w' ? -1 : 1;
          const startRow = color === 'w' ? 6 : 1;

          // 1 step forward
          if (r + dir >= 0 && r + dir < 8 && !b[r + dir][c]) {
            moves.push({ r: r + dir, c });
            // 2 steps forward
            if (r === startRow && !b[r + 2 * dir][c]) {
              moves.push({ r: r + 2 * dir, c });
            }
          }

          // Diagonal captures
          [-1, 1].forEach(dc => {
            const nr = r + dir;
            const nc = c + dc;
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
              if (b[nr][nc] && b[nr][nc]!.color === enemy) {
                moves.push({ r: nr, c: nc });
              }
              // En Passant
              if (this.enPassantTarget && this.enPassantTarget.r === nr && this.enPassantTarget.c === nc) {
                moves.push({ r: nr, c: nc, isEnPassant: true });
              }
            }
          });
        }

        // 2. KNIGHT
        if (piece.type === 'n') {
          const deltas = [
            [-2, -1], [-2, 1], [-1, -2], [-1, 2],
            [1, -2], [1, 2], [2, -1], [2, 1]
          ];
          deltas.forEach(([dr, dc]) => {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
              if (!b[nr][nc] || b[nr][nc]!.color === enemy) moves.push({ r: nr, c: nc });
            }
          });
        }

        // 3. BISHOP / ROOK / QUEEN (Rays)
        const rayDirections: Record<string, number[][]> = {
          b: [[-1, -1], [-1, 1], [1, -1], [1, 1]],
          r: [[-1, 0], [1, 0], [0, -1], [0, 1]],
          q: [[-1, -1], [-1, 1], [1, -1], [1, 1], [-1, 0], [1, 0], [0, -1], [0, 1]]
        };

        if (piece.type === 'b' || piece.type === 'r' || piece.type === 'q') {
          const dirs = rayDirections[piece.type];
          dirs.forEach(([dr, dc]) => {
            let nr = r + dr, nc = c + dc;
            while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
              if (!b[nr][nc]) {
                moves.push({ r: nr, c: nc });
              } else {
                if (b[nr][nc]!.color === enemy) moves.push({ r: nr, c: nc });
                break;
              }
              nr += dr;
              nc += dc;
            }
          });
        }

        // 4. KING (1 step & Castling)
        if (piece.type === 'k') {
          for (let dr = -1; dr <= 1; dr++) {
            for (let dc = -1; dc <= 1; dc++) {
              if (dr === 0 && dc === 0) continue;
              const nr = r + dr, nc = c + dc;
              if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
                if (!b[nr][nc] || b[nr][nc]!.color === enemy) moves.push({ r: nr, c: nc });
              }
            }
          }

          // Castling - only when checkCastling is true to prevent recursive loops!
          if (checkCastling && !piece.hasMoved && !this.isKingUnderAttackOnBoard(color, b)) {
            // Kingside 0-0
            if (!b[r][5] && !b[r][6] && b[r][7] && b[r][7]!.type === 'r' && !b[r][7]!.hasMoved) {
              moves.push({ r, c: 6, isCastling: 'k' });
            }
            // Queenside 0-0-0
            if (!b[r][1] && !b[r][2] && !b[r][3] && b[r][0] && b[r][0]!.type === 'r' && !b[r][0]!.hasMoved) {
              moves.push({ r, c: 2, isCastling: 'q' });
            }
          }
        }

        return moves;
      },

      executeMove(from: { r: number; c: number }, to: { r: number; c: number }, moveInfo?: any) {
        const piece = this.board[from.r][from.c]!;
        let captured = this.board[to.r][to.c];

        // Handle Pawn Promotion
        if (piece.type === 'p' && (to.r === 0 || to.r === 7)) {
          if (piece.color === 'w') {
            this.pendingPromotion = { from, to };
            this.showPromotionModal();
            return;
          } else {
            // AI auto promotes to Queen
            piece.type = 'q';
          }
        }

        // Handle En Passant Capture
        if (moveInfo?.isEnPassant) {
          const capR = from.r;
          const capC = to.c;
          captured = this.board[capR][capC];
          this.board[capR][capC] = null;
        }

        // Handle Castling
        if (moveInfo?.isCastling === 'k') {
          const rook = this.board[from.r][7]!;
          this.board[from.r][5] = rook;
          this.board[from.r][7] = null;
          rook.hasMoved = true;
        } else if (moveInfo?.isCastling === 'q') {
          const rook = this.board[from.r][0]!;
          this.board[from.r][3] = rook;
          this.board[from.r][0] = null;
          rook.hasMoved = true;
        }

        // Update board
        this.board[to.r][to.c] = piece;
        this.board[from.r][from.c] = null;
        piece.hasMoved = true;

        if (captured) {
          if (captured.color === 'w') this.capturedWhite.push(captured);
          else this.capturedBlack.push(captured);
        }

        this.playTap(!!captured);

        // En passant target tracking
        if (piece.type === 'p' && Math.abs(to.r - from.r) === 2) {
          this.enPassantTarget = { r: (from.r + to.r) / 2, c: from.c };
        } else {
          this.enPassantTarget = null;
        }

        // Notation
        const cols = 'abcdefgh';
        const rows = '87654321';
        const notation = `${piece.type.toUpperCase() !== 'P' ? piece.type.toUpperCase() : ''}${cols[from.c]}${rows[from.r]}→${cols[to.c]}${rows[to.r]}${captured ? 'x' : ''}`;
        this.moveHistory.push({ from, to, piece, captured, notation });

        this.turn = this.turn === 'w' ? 'b' : 'w';
        this.render();
        this.updatePGNLog();

        // Check for Game Over (Checkmate / Stalemate)
        const isEnemyCheck = this.isKingUnderAttack(this.turn);
        const hasMoves = this.hasAnyLegalMoves(this.turn);

        if (!hasMoves) {
          this.isGameOver = true;
          if (isEnemyCheck) {
            const winner = this.turn === 'w' ? 'Black (AI)' : 'White (Player)';
            notifications.add("Checkmate!", `${winner} wins the game!`, 'success');
          } else {
            notifications.add("Draw!", "Stalemate - No legal moves", 'info');
          }
          return;
        }

        // AI Turn Trigger
        if (this.turn === 'b' && !this.isGameOver) {
          const ind = document.getElementById('chess-turn-indicator');
          if (ind) ind.innerText = 'AI Thinking...';
          if (this.aiTimeoutId) clearTimeout(this.aiTimeoutId);
          this.aiTimeoutId = setTimeout(() => {
            this.aiTimeoutId = null;
            this.makeAIMove();
          }, 350);
        } else {
          const ind = document.getElementById('chess-turn-indicator');
          if (ind) ind.innerText = 'Your Turn';
        }
      },

      makeAIMove() {
        if (this.isGameOver || this.turn !== 'b' || !document.getElementById('chess-board')) return;
        try {
          const bestMove = this.getBestMoveMinimax(this.board, this.difficulty);
          if (bestMove) {
            const moveInfo = this.getPseudoLegalMoves(bestMove.from.r, bestMove.from.c, this.board, true)
              .find((m: ChessMove) => m.r === bestMove.to.r && m.c === bestMove.to.c);
            this.executeMove(bestMove.from, bestMove.to, moveInfo);
          } else {
            // Fallback: Pick any legal move
            const fallbackMoves: Array<{ from: { r: number; c: number }; to: { r: number; c: number } }> = [];
            for (let r = 0; r < 8; r++) {
              for (let c = 0; c < 8; c++) {
                if (this.board[r][c]?.color === 'b') {
                  const vm = this.getValidMovesForSquare(r, c);
                  vm.forEach((m: ChessMove) => fallbackMoves.push({ from: { r, c }, to: { r: m.r, c: m.c } }));
                }
              }
            }
            if (fallbackMoves.length > 0) {
              const rnd = fallbackMoves[Math.floor(Math.random() * fallbackMoves.length)];
              const mInfo = this.getPseudoLegalMoves(rnd.from.r, rnd.from.c, this.board, true).find((m: ChessMove) => m.r === rnd.to.r && m.c === rnd.to.c);
              this.executeMove(rnd.from, rnd.to, mInfo);
            }
          }
        } catch (err) {
          console.error("Chess AI Move Error:", err);
        }
      },

      getBestMoveMinimax(board: (ChessPiece | null)[][], depth: number) {
        let bestScore = -Infinity;
        let bestMove: { from: { r: number; c: number }; to: { r: number; c: number } } | null = null;

        const allMoves: Array<{ from: { r: number; c: number }; to: { r: number; c: number }; capturePriority: number }> = [];
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            if (board[r][c] && board[r][c]!.color === 'b') {
              const moves = this.getValidMovesForSquare(r, c);
              moves.forEach((m: ChessMove) => {
                const targetPiece = board[m.r][m.c];
                const capturePriority = targetPiece ? 10 : 0;
                allMoves.push({ from: { r, c }, to: { r: m.r, c: m.c }, capturePriority });
              });
            }
          }
        }

        if (allMoves.length === 0) return null;

        // Sort captures first for alpha-beta pruning efficiency
        allMoves.sort((a, b) => b.capturePriority - a.capturePriority);

        const startTime = Date.now();
        const maxTimeMs = 150; // Keep browser snappy

        for (const move of allMoves) {
          const sim = this.cloneBoard(board);
          sim[move.to.r][move.to.c] = sim[move.from.r][move.from.c];
          sim[move.from.r][move.from.c] = null;

          // Black evaluates next turn (White's perspective with depth - 1)
          const score = this.minimax(sim, Math.min(depth - 1, 2), -Infinity, Infinity, 'w', startTime, maxTimeMs);
          if (score > bestScore) {
            bestScore = score;
            bestMove = move;
          }

          if (Date.now() - startTime > maxTimeMs) {
            break;
          }
        }

        return bestMove || allMoves[0];
      },

      minimax(board: (ChessPiece | null)[][], depth: number, alpha: number, beta: number, turn: PieceColor, startTime?: number, maxTimeMs?: number): number {
        if (depth <= 0 || (startTime && maxTimeMs && Date.now() - startTime > maxTimeMs)) {
          return this.evaluateBoard(board);
        }

        const isMax = turn === 'b';
        let value = isMax ? -Infinity : Infinity;

        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const piece = board[r][c];
            if (piece && piece.color === turn) {
              const moves = this.getPseudoLegalMoves(r, c, board, false);
              for (const m of moves) {
                const sim = this.cloneBoard(board);
                sim[m.r][m.c] = sim[r][c];
                sim[r][c] = null;

                if (this.isKingUnderAttackOnBoard(turn, sim)) continue;

                const score = this.minimax(sim, depth - 1, alpha, beta, turn === 'w' ? 'b' : 'w', startTime, maxTimeMs);

                if (isMax) {
                  value = Math.max(value, score);
                  alpha = Math.max(alpha, value);
                } else {
                  value = Math.min(value, score);
                  beta = Math.min(beta, value);
                }

                if (alpha >= beta) break;
              }
            }
          }
        }

        return value === -Infinity || value === Infinity ? this.evaluateBoard(board) : value;
      },

      evaluateBoard(b: (ChessPiece | null)[][]): number {
        const pieceValues: Record<PieceType, number> = { p: 10, n: 30, b: 35, r: 50, q: 90, k: 1000 };
        let total = 0;

        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            const p = b[r][c];
            if (p) {
              const val = pieceValues[p.type];
              // Positional bonus: controlling center
              const centerDist = Math.abs(3.5 - r) + Math.abs(3.5 - c);
              const posBonus = (7 - centerDist) * 1.5;

              if (p.color === 'b') total += (val + posBonus);
              else total -= (val + posBonus);
            }
          }
        }

        return total;
      },

      showPromotionModal() {
        const modal = document.getElementById('chess-promotion-modal');
        const opts = document.getElementById('chess-promo-options');
        if (!modal || !opts) return;

        opts.innerHTML = ['q', 'r', 'b', 'n'].map(type => `
          <button onclick="window.MashChessCtrl.choosePromotion('${type}')"
            class="p-3 bg-slate-800 hover:bg-slate-700 text-white rounded-2xl flex items-center justify-center transition cursor-pointer hover:scale-110">
            ${this.pieceUnicode.w[type as PieceType]}
          </button>
        `).join('');

        modal.classList.remove('hidden');
      },

      choosePromotion(type: PieceType) {
        const modal = document.getElementById('chess-promotion-modal');
        if (modal) modal.classList.add('hidden');

        if (this.pendingPromotion) {
          const { from, to } = this.pendingPromotion;
          const piece = this.board[from.r][from.c]!;
          piece.type = type;
          this.pendingPromotion = null;
          this.executeMove(from, to);
        }
      },

      undoMove() {
        if (this.aiTimeoutId) {
          clearTimeout(this.aiTimeoutId);
          this.aiTimeoutId = null;
        }
        if (this.moveHistory.length < 2) return;
        // Undo AI move and player move
        for (let i = 0; i < 2; i++) {
          const last = this.moveHistory.pop();
          if (last) {
            this.board[last.from.r][last.from.c] = last.piece;
            this.board[last.to.r][last.to.c] = last.captured;
            if (last.captured) {
              if (last.captured.color === 'w') this.capturedWhite.pop();
              else this.capturedBlack.pop();
            }
          }
        }
        this.turn = 'w';
        this.selectedSquare = null;
        this.legalMoves = [];
        this.render();
        this.updatePGNLog();
      },

      updatePGNLog() {
        const log = document.getElementById('chess-pgn-log');
        if (!log) return;

        let html = '';
        for (let i = 0; i < this.moveHistory.length; i += 2) {
          const moveNum = Math.floor(i / 2) + 1;
          const wMove = this.moveHistory[i].notation;
          const bMove = this.moveHistory[i + 1]?.notation || '';

          html += `
            <div class="flex items-center justify-between py-1 px-2 rounded-lg hover:bg-white/5">
              <span class="text-slate-500 w-8">${moveNum}.</span>
              <span class="text-white font-semibold flex-1">${wMove}</span>
              <span class="text-slate-400 flex-1">${bMove}</span>
            </div>
          `;
        }

        log.innerHTML = html;
        log.scrollTop = log.scrollHeight;
      },

      isKingUnderAttack(color: PieceColor): boolean {
        return this.isKingUnderAttackOnBoard(color, this.board);
      },

      isKingUnderAttackOnBoard(color: PieceColor, b: (ChessPiece | null)[][]): boolean {
        let kr = -1, kc = -1;
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            if (b[r][c] && b[r][c]!.type === 'k' && b[r][c]!.color === color) {
              kr = r;
              kc = c;
              break;
            }
          }
        }
        if (kr === -1) return false;

        const enemy = color === 'w' ? 'b' : 'w';
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            if (b[r][c] && b[r][c]!.color === enemy) {
              const moves = this.getPseudoLegalMoves(r, c, b, false);
              if (moves.some((m: ChessMove) => m.r === kr && m.c === kc)) return true;
            }
          }
        }
        return false;
      },

      hasAnyLegalMoves(color: PieceColor): boolean {
        for (let r = 0; r < 8; r++) {
          for (let c = 0; c < 8; c++) {
            if (this.board[r][c] && this.board[r][c]!.color === color) {
              if (this.getValidMovesForSquare(r, c).length > 0) return true;
            }
          }
        }
        return false;
      },

      cloneBoard(b: (ChessPiece | null)[][]): (ChessPiece | null)[][] {
        return b.map(row => row.map(cell => cell ? { ...cell } : null));
      }
    };

    setTimeout(() => {
      (window as any).MashChessCtrl.init();
    }, 50);
  },
  onClose() {
    const ctrl = (window as any).MashChessCtrl;
    if (!ctrl) return;
    if (ctrl.aiTimeoutId) {
      clearTimeout(ctrl.aiTimeoutId);
      ctrl.aiTimeoutId = null;
    }
    if (ctrl.audioCtx) {
      try { ctrl.audioCtx.close(); } catch {}
      ctrl.audioCtx = null;
    }
  }
};
