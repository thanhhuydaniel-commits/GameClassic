import { BOARD_SIZE } from './chessModel.js';

const PIECE_VALUE = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-Square Tables (White's perspective: row 0 = rank 8, row 7 = rank 1)
const PST = {
  p: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [50, 50, 50, 50, 50, 50, 50, 50],
    [10, 10, 20, 30, 30, 20, 10, 10],
    [5, 5, 10, 27, 27, 10, 5, 5],
    [0, 0, 0, 24, 24, 0, 0, 0],
    [5, -5, -10, 0, 0, -10, -5, 5],
    [5, 10, 10, -20, -20, 10, 10, 5],
    [0, 0, 0, 0, 0, 0, 0, 0],
  ],
  n: [
    [-50, -40, -30, -30, -30, -30, -40, -50],
    [-40, -20, 0, 0, 0, 0, -20, -40],
    [-30, 0, 10, 15, 15, 10, 0, -30],
    [-30, 5, 15, 20, 20, 15, 5, -30],
    [-30, 0, 15, 20, 20, 15, 0, -30],
    [-30, 5, 10, 15, 15, 10, 5, -30],
    [-40, -20, 0, 5, 5, 0, -20, -40],
    [-50, -40, -30, -30, -30, -30, -40, -50],
  ],
  b: [
    [-20, -10, -10, -10, -10, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 8, 12, 12, 8, 0, -10],
    [-10, 5, 8, 12, 12, 8, 5, -10],
    [-10, 0, 12, 12, 12, 12, 0, -10],
    [-10, 10, 10, 10, 10, 10, 10, -10],
    [-10, 5, 0, 0, 0, 0, 5, -10],
    [-20, -10, -10, -10, -10, -10, -10, -20],
  ],
  r: [
    [0, 0, 0, 0, 0, 0, 0, 0],
    [5, 10, 10, 10, 10, 10, 10, 5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [-5, 0, 0, 0, 0, 0, 0, -5],
    [0, 0, 0, 5, 5, 0, 0, 0],
  ],
  q: [
    [-20, -10, -10, -5, -5, -10, -10, -20],
    [-10, 0, 0, 0, 0, 0, 0, -10],
    [-10, 0, 5, 5, 5, 5, 0, -10],
    [-5, 0, 5, 5, 5, 5, 0, -5],
    [0, 0, 5, 5, 5, 5, 0, -5],
    [-10, 5, 5, 5, 5, 5, 0, -10],
    [-10, 0, 5, 0, 0, 0, 0, -10],
    [-20, -10, -10, -5, -5, -10, -10, -20],
  ],
  k: [
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-30, -40, -40, -50, -50, -40, -40, -30],
    [-20, -30, -30, -40, -40, -30, -30, -20],
    [-10, -20, -20, -20, -20, -20, -20, -10],
    [20, 20, 0, 0, 0, 0, 20, 20],
    [20, 30, 10, 0, 0, 10, 30, 20],
  ],
  kEndgame: [
    [-50, -40, -30, -20, -20, -30, -40, -50],
    [-30, -20, -10, 0, 0, -10, -20, -30],
    [-30, -10, 20, 30, 30, 20, -10, -30],
    [-30, -10, 30, 40, 40, 30, -10, -30],
    [-30, -10, 30, 40, 40, 30, -10, -30],
    [-30, -10, 20, 30, 30, 20, -10, -30],
    [-30, -30, 0, 0, 0, 0, -30, -30],
    [-50, -30, -30, -30, -30, -30, -30, -50],
  ],
};

const MATE_SCORE = 100000;

function evaluateBoard(model, perspectiveColor) {
  if (model.status === 'checkmate') {
    return model.winner === perspectiveColor ? MATE_SCORE : -MATE_SCORE;
  }
  if (model.status === 'stalemate' || model.status === 'draw') {
    return 0;
  }

  let nonPawnMaterial = 0;
  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const p = model.board[r][c];
      if (p && p.type !== 'p' && p.type !== 'k') {
        nonPawnMaterial += PIECE_VALUE[p.type];
      }
    }
  }
  const isEndgame = nonPawnMaterial <= 2600;

  let score = 0;
  let whiteBishops = 0;
  let blackBishops = 0;

  for (let r = 0; r < BOARD_SIZE; r += 1) {
    for (let c = 0; c < BOARD_SIZE; c += 1) {
      const p = model.board[r][c];
      if (!p) continue;
      const pstRow = p.color === 'w' ? r : 7 - r;
      const table = p.type === 'k' && isEndgame ? PST.kEndgame : PST[p.type];
      const val = PIECE_VALUE[p.type] + table[pstRow][c];

      if (p.type === 'b') {
        if (p.color === 'w') whiteBishops += 1;
        else blackBishops += 1;
      }

      score += p.color === perspectiveColor ? val : -val;
    }
  }

  if (whiteBishops >= 2) score += perspectiveColor === 'w' ? 30 : -30;
  if (blackBishops >= 2) score += perspectiveColor === 'b' ? 30 : -30;

  return score;
}

function scoreMoveForOrdering(move) {
  let score = 0;
  if (move.isCapture && move.captured) {
    score += 10 * PIECE_VALUE[move.captured.type] - PIECE_VALUE[move.piece.type] + 1000;
  }
  if (move.requiresPromotion) {
    score += 900;
  }
  if (move.isCastle) {
    score += 120;
  }
  const centerDist = Math.abs(move.to.r - 3.5) + Math.abs(move.to.c - 3.5);
  score += Math.round((7 - centerDist) * 4);
  return score;
}

function getOrderedMoves(model) {
  const moves = model.getAllLegalMoves(model.turn);
  moves.sort((a, b) => scoreMoveForOrdering(b) - scoreMoveForOrdering(a));
  return moves;
}

function toResultMove(move) {
  return {
    from: { r: move.from.r, c: move.from.c },
    to: { r: move.to.r, c: move.to.c },
    promotion: move.requiresPromotion ? 'q' : null,
  };
}

/**
 * Iterative-deepening Alpha-Beta search with quiescence and immediate mate-in-1 detection.
 */
function searchBestMove(sim, botColor, { maxDepth, quiescenceDepth, nodeBudget, timeBudgetMs, noiseCp = 0 }) {
  const rootMoves = getOrderedMoves(sim);
  if (rootMoves.length === 0) return null;

  // Immediate checkmate-in-1 short-circuit (for medium/hard)
  if (maxDepth >= 2) {
    for (let i = 0; i < rootMoves.length; i += 1) {
      const m = rootMoves[i];
      sim.makeMove({ from: m.from, to: m.to, promotion: 'q' });
      const isMate = sim.status === 'checkmate' && sim.winner === botColor;
      sim.undo();
      if (isMate) {
        return [{ move: m, rawVal: MATE_SCORE + 1000, sortVal: MATE_SCORE + 1000 }];
      }
    }
  }

  const startTime = Date.now();
  let nodes = 0;
  let timedOut = false;

  function checkBudget() {
    nodes += 1;
    if (nodes >= nodeBudget || (nodes % 128 === 0 && Date.now() - startTime >= timeBudgetMs)) {
      timedOut = true;
    }
    return timedOut;
  }

  function quiescence(alpha, beta, qDepth, isMaximizing) {
    if (checkBudget()) {
      return evaluateBoard(sim, botColor);
    }

    const standPat = evaluateBoard(sim, botColor);
    if (sim.status !== 'playing' || qDepth <= 0) {
      return standPat;
    }

    if (isMaximizing) {
      if (standPat >= beta) return beta;
      if (standPat > alpha) alpha = standPat;
    } else {
      if (standPat <= alpha) return alpha;
      if (standPat < beta) beta = standPat;
    }

    const tacticalMoves = getOrderedMoves(sim).filter((m) => m.isCapture || m.requiresPromotion);
    if (tacticalMoves.length === 0) return standPat;

    if (isMaximizing) {
      let best = standPat;
      for (let i = 0; i < tacticalMoves.length; i += 1) {
        const m = tacticalMoves[i];
        sim.makeMove({ from: m.from, to: m.to, promotion: 'q' });
        const val = quiescence(alpha, beta, qDepth - 1, false);
        sim.undo();
        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (beta <= alpha || timedOut) break;
      }
      return best;
    }

    let best = standPat;
    for (let i = 0; i < tacticalMoves.length; i += 1) {
      const m = tacticalMoves[i];
      sim.makeMove({ from: m.from, to: m.to, promotion: 'q' });
      const val = quiescence(alpha, beta, qDepth - 1, true);
      sim.undo();
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha || timedOut) break;
    }
    return best;
  }

  function alphabeta(depth, alpha, beta, isMaximizing) {
    if (checkBudget()) {
      return evaluateBoard(sim, botColor);
    }

    if (sim.status !== 'playing') {
      const evalScore = evaluateBoard(sim, botColor);
      if (evalScore >= MATE_SCORE) return evalScore + depth * 100;
      if (evalScore <= -MATE_SCORE) return evalScore - depth * 100;
      return evalScore;
    }

    if (depth === 0) {
      if (quiescenceDepth > 0) {
        return quiescence(alpha, beta, quiescenceDepth, isMaximizing);
      }
      return evaluateBoard(sim, botColor);
    }

    const moves = getOrderedMoves(sim);
    if (moves.length === 0) {
      return evaluateBoard(sim, botColor);
    }

    if (isMaximizing) {
      let best = -Infinity;
      for (let i = 0; i < moves.length; i += 1) {
        const m = moves[i];
        sim.makeMove({ from: m.from, to: m.to, promotion: 'q' });
        const val = alphabeta(depth - 1, alpha, beta, false);
        sim.undo();
        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (beta <= alpha || timedOut) break;
      }
      return best;
    }

    let best = Infinity;
    for (let i = 0; i < moves.length; i += 1) {
      const m = moves[i];
      sim.makeMove({ from: m.from, to: m.to, promotion: 'q' });
      const val = alphabeta(depth - 1, alpha, beta, true);
      sim.undo();
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha || timedOut) break;
    }
    return best;
  }

  let orderedRoot = rootMoves.slice();
  let bestCompleted = null;

  for (let currentDepth = 1; currentDepth <= maxDepth; currentDepth += 1) {
    const scored = [];
    let alpha = -Infinity;
    const beta = Infinity;

    for (let i = 0; i < orderedRoot.length; i += 1) {
      const m = orderedRoot[i];
      sim.makeMove({ from: m.from, to: m.to, promotion: 'q' });
      const val = alphabeta(currentDepth - 1, alpha, beta, false);
      sim.undo();

      if (timedOut && currentDepth > 1) {
        break;
      }

      const jitter = noiseCp > 0 ? (Math.random() * 2 - 1) * noiseCp : 0;
      scored.push({ move: m, rawVal: val, sortVal: val + jitter });

      if (noiseCp === 0 && val > alpha) {
        alpha = val;
      }
    }

    if (!timedOut || !bestCompleted) {
      scored.sort((a, b) => b.sortVal - a.sortVal);
      if (scored.length > 0) {
        bestCompleted = scored;
        orderedRoot = scored.map((s) => s.move);
      }
    }

    if (timedOut) break;
  }

  return bestCompleted;
}

/**
 * Choose next chess move for the current turn in `model` without mutating `model`.
 * @param {import('./chessModel.js').ChessModel} model
 * @param {'easy'|'medium'|'hard'} difficulty
 * @returns {{ from: { r: number, c: number }, to: { r: number, c: number }, promotion: 'q'|'r'|'b'|'n'|null } | null}
 */
export function chooseChessMove(model, difficulty = 'medium') {
  if (!model || model.status !== 'playing') return null;
  const sim = model.clone();
  const botColor = sim.turn;
  const legalMoves = sim.getAllLegalMoves(botColor);
  if (legalMoves.length === 0) return null;

  if (difficulty === 'easy') {
    const scored = searchBestMove(sim, botColor, {
      maxDepth: 1,
      quiescenceDepth: 0,
      nodeBudget: 800,
      timeBudgetMs: 40,
      noiseCp: 120,
    });
    if (!scored || scored.length === 0) return toResultMove(legalMoves[0]);
    const poolSize = Math.min(4, scored.length);
    const picked = scored[Math.floor(Math.random() * poolSize)];
    return toResultMove(picked.move);
  }

  if (difficulty === 'hard') {
    const scored = searchBestMove(sim, botColor, {
      maxDepth: 3,
      quiescenceDepth: 2,
      nodeBudget: 9000,
      timeBudgetMs: 180,
      noiseCp: 0,
    });
    if (!scored || scored.length === 0) return toResultMove(legalMoves[0]);
    const topVal = scored[0].rawVal;
    const nearBest = scored.filter((s) => s.rawVal >= topVal - 6);
    const picked = nearBest[Math.floor(Math.random() * nearBest.length)] || scored[0];
    return toResultMove(picked.move);
  }

  // Default: 'medium'
  const scored = searchBestMove(sim, botColor, {
    maxDepth: 2,
    quiescenceDepth: 1,
    nodeBudget: 3500,
    timeBudgetMs: 90,
    noiseCp: 22,
  });
  if (!scored || scored.length === 0) return toResultMove(legalMoves[0]);
  return toResultMove(scored[0].move);
}
