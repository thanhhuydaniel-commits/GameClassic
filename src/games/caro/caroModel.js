export const BOARD_SIZE = 15;
export const WIN_LENGTH = 5;

const DIRECTIONS = [
  [0, 1], // horizontal
  [1, 0], // vertical
  [1, 1], // diagonal down-right
  [1, -1], // diagonal down-left
];

/**
 * CaroModel — Pure game state and rules (15x15 board, 5-in-a-row win detection).
 */
export class CaroModel {
  constructor(size = BOARD_SIZE) {
    this.size = size;
    this.reset();
  }

  reset(startingPlayer = 'X') {
    this.grid = Array.from({ length: this.size }, () => Array(this.size).fill(null));
    this.currentPlayer = startingPlayer;
    this.winner = null; // 'X' | 'O' | 'DRAW' | null
    this.winningLine = []; // Array of [r, c]
    this.history = []; // Array of { r, c, player }
  }

  isInside(r, c) {
    return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < this.size && c >= 0 && c < this.size;
  }

  canPlace(r, c) {
    return !this.winner && this.isInside(r, c) && this.grid[r][c] === null;
  }

  place(r, c, forcedPlayer = null) {
    if (!this.canPlace(r, c)) {
      return null;
    }

    const player = forcedPlayer || this.currentPlayer;
    this.grid[r][c] = player;
    const move = { r, c, player };
    this.history.push(move);

    const winLine = this._findWinningLine(r, c, player);
    if (winLine) {
      this.winner = player;
      this.winningLine = winLine;
    } else if (this.history.length >= this.size * this.size) {
      this.winner = 'DRAW';
      this.winningLine = [];
    } else {
      this.currentPlayer = player === 'X' ? 'O' : 'X';
    }

    return {
      move,
      winner: this.winner,
      winningLine: this.winningLine,
      nextPlayer: this.currentPlayer,
      moveCount: this.history.length,
    };
  }

  undo() {
    if (this.history.length === 0) return null;
    const last = this.history.pop();
    this.grid[last.r][last.c] = null;
    this.winner = null;
    this.winningLine = [];
    this.currentPlayer = last.player;
    return last;
  }

  getLastMove() {
    return this.history.length > 0 ? this.history[this.history.length - 1] : null;
  }

  getMoveCount() {
    return this.history.length;
  }

  _findWinningLine(r, c, player) {
    for (const [dr, dc] of DIRECTIONS) {
      const cells = [[r, c]];

      // Forward
      let nr = r + dr;
      let nc = c + dc;
      while (this.isInside(nr, nc) && this.grid[nr][nc] === player) {
        cells.push([nr, nc]);
        nr += dr;
        nc += dc;
      }

      // Backward
      nr = r - dr;
      nc = c - dc;
      while (this.isInside(nr, nc) && this.grid[nr][nc] === player) {
        cells.unshift([nr, nc]);
        nr -= dr;
        nc -= dc;
      }

      if (cells.length >= WIN_LENGTH) {
        return cells;
      }
    }
    return null;
  }
}
