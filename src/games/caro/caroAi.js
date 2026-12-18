const DIRECTIONS = [
  [0, 1], // horizontal
  [1, 0], // vertical
  [1, 1], // diagonal down-right
  [1, -1], // diagonal down-left
];

const SCORE = {
  FIVE: 10_000_000,
  LIVE_FOUR: 1_200_000,
  DOUBLE_FOUR: 1_100_000,
  FOUR_THREE: 950_000,
  DOUBLE_THREE: 420_000,
  DEAD_FOUR: 65_000,
  LIVE_THREE: 55_000,
  DEAD_THREE: 4_500,
  LIVE_TWO: 3_200,
  DEAD_TWO: 450,
  LIVE_ONE: 120,
};

function isInside(size, r, c) {
  return r >= 0 && r < size && c >= 0 && c < size;
}

function getOpponent(player) {
  return player === 'X' ? 'O' : 'X';
}

/**
 * Extract a 9-cell pattern string centered at (r, c) along (dr, dc)
 * assuming (r, c) is placed with `player`:
 * '1' = player, '0' = empty, '2' = opponent or wall
 */
function getLinePattern(grid, r, c, dr, dc, player) {
  const size = grid.length;
  let str = '';
  for (let offset = -4; offset <= 4; offset += 1) {
    if (offset === 0) {
      str += '1';
      continue;
    }
    const nr = r + dr * offset;
    const nc = c + dc * offset;
    if (!isInside(size, nr, nc)) {
      str += '2';
    } else {
      const v = grid[nr][nc];
      str += v === player ? '1' : v === null ? '0' : '2';
    }
  }
  return str;
}

/**
 * Classify a 9-cell line pattern (including broken 4s like 11011 / 10111 and broken open-3s like 010110).
 */
function classifyLinePattern(line) {
  if (line.includes('11111')) {
    return { score: SCORE.FIVE, five: true, liveFour: false, deadFour: false, liveThree: false };
  }
  if (line.includes('011110')) {
    return { score: SCORE.LIVE_FOUR, five: false, liveFour: true, deadFour: false, liveThree: false };
  }

  // Dead four or broken four (any 1-move win threat next turn!)
  const isDeadFour =
    line.includes('211110') ||
    line.includes('011112') ||
    line.includes('10111') ||
    line.includes('11011') ||
    line.includes('11101');
  if (isDeadFour) {
    return { score: SCORE.DEAD_FOUR, five: false, liveFour: false, deadFour: true, liveThree: false };
  }

  // Live three (contiguous 01110 or broken 010110 / 011010)
  const isLiveThree =
    line.includes('001110') ||
    line.includes('011100') ||
    line.includes('010110') ||
    line.includes('011010');
  if (isLiveThree) {
    return { score: SCORE.LIVE_THREE, five: false, liveFour: false, deadFour: false, liveThree: true };
  }

  // Dead / sleepy three
  const isDeadThree =
    line.includes('211100') ||
    line.includes('001112') ||
    line.includes('211010') ||
    line.includes('010112') ||
    line.includes('210110') ||
    line.includes('011012') ||
    line.includes('10011') ||
    line.includes('11001') ||
    line.includes('10101');
  if (isDeadThree) {
    return { score: SCORE.DEAD_THREE, five: false, liveFour: false, deadFour: false, liveThree: false };
  }

  // Live two (contiguous or 1-gap)
  const isLiveTwo =
    line.includes('001100') ||
    line.includes('00110') ||
    line.includes('01100') ||
    line.includes('01010') ||
    line.includes('010010');
  if (isLiveTwo) {
    return { score: SCORE.LIVE_TWO, five: false, liveFour: false, deadFour: false, liveThree: false };
  }

  if (line.includes('211000') || line.includes('000112') || line.includes('0112') || line.includes('2110')) {
    return { score: SCORE.DEAD_TWO, five: false, liveFour: false, deadFour: false, liveThree: false };
  }

  if (line.includes('00100')) {
    return { score: SCORE.LIVE_ONE, five: false, liveFour: false, deadFour: false, liveThree: false };
  }

  return { score: 0, five: false, liveFour: false, deadFour: false, liveThree: false };
}

/**
 * Evaluate placing `player` at empty cell (r, c) across all 4 directions,
 * including fork/double-threat detection.
 */
function analyzeCellFor(grid, r, c, player) {
  let total = 0;
  let hasFive = false;
  let liveFours = 0;
  let deadFours = 0;
  let liveThrees = 0;

  for (const [dr, dc] of DIRECTIONS) {
    const line = getLinePattern(grid, r, c, dr, dc, player);
    const info = classifyLinePattern(line);
    total += info.score;
    if (info.five) hasFive = true;
    if (info.liveFour) liveFours += 1;
    if (info.deadFour) deadFours += 1;
    if (info.liveThree) liveThrees += 1;
  }

  // Compound unstoppable threats (forks)
  if (hasFive) {
    total = SCORE.FIVE;
  } else if (liveFours >= 1) {
    total = Math.max(total, SCORE.LIVE_FOUR);
  } else if (deadFours >= 2) {
    total = Math.max(total, SCORE.DOUBLE_FOUR);
  } else if (deadFours >= 1 && liveThrees >= 1) {
    total = Math.max(total, SCORE.FOUR_THREE);
  } else if (liveThrees >= 2) {
    total = Math.max(total, SCORE.DOUBLE_THREE);
  }

  const center = Math.floor(grid.length / 2);
  const dist = Math.max(Math.abs(r - center), Math.abs(c - center));
  total += (center - dist) * 12;

  return {
    score: total,
    hasFive,
    isUnstoppable: liveFours >= 1 || deadFours >= 2 || (deadFours >= 1 && liveThrees >= 1),
    isDoubleThree: liveThrees >= 2,
    deadFours,
    liveThrees,
  };
}

function getCandidateMoves(grid, radius = 2) {
  const size = grid.length;
  const seen = new Set();
  const candidates = [];
  let hasPiece = false;

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (grid[r][c] === null) continue;
      hasPiece = true;
      const rMin = Math.max(0, r - radius);
      const rMax = Math.min(size - 1, r + radius);
      const cMin = Math.max(0, c - radius);
      const cMax = Math.min(size - 1, c + radius);

      for (let nr = rMin; nr <= rMax; nr += 1) {
        for (let nc = cMin; nc <= cMax; nc += 1) {
          if (grid[nr][nc] !== null) continue;
          const key = nr * size + nc;
          if (!seen.has(key)) {
            seen.add(key);
            candidates.push({ r: nr, c: nc });
          }
        }
      }
    }
  }

  if (!hasPiece) {
    const mid = Math.floor(size / 2);
    return [{ r: mid, c: mid }];
  }

  return candidates;
}

function rankCandidates(grid, candidates, player, defenseWeight = 1.05) {
  const opponent = getOpponent(player);
  const ranked = candidates.map(({ r, c }) => {
    const atk = analyzeCellFor(grid, r, c, player);
    const def = analyzeCellFor(grid, r, c, opponent);
    return {
      r,
      c,
      atk,
      def,
      score: atk.score * 1.05 + def.score * defenseWeight,
    };
  });
  ranked.sort((a, b) => b.score - a.score);
  return ranked;
}

function checkWinAt(grid, r, c, player) {
  const size = grid.length;
  for (const [dr, dc] of DIRECTIONS) {
    let count = 1;
    let nr = r + dr;
    let nc = c + dc;
    while (isInside(size, nr, nc) && grid[nr][nc] === player) {
      count += 1;
      nr += dr;
      nc += dc;
    }
    nr = r - dr;
    nc = c - dc;
    while (isInside(size, nr, nc) && grid[nr][nc] === player) {
      count += 1;
      nr -= dr;
      nc -= dc;
    }
    if (count >= 5) return true;
  }
  return false;
}

/**
 * Full-board static evaluation for Minimax leaf nodes (from `botPlayer`'s perspective).
 * Uses the top candidate threats for both sides so broken 3s/4s and forks are accurately valued.
 */
function evaluateBoard(grid, botPlayer) {
  const candidates = getCandidateMoves(grid, 2);
  if (candidates.length === 0) return 0;

  const humanPlayer = getOpponent(botPlayer);
  let botTotal = 0;
  let humanTotal = 0;
  let botMax = 0;
  let humanMax = 0;

  for (const { r, c } of candidates) {
    const b = analyzeCellFor(grid, r, c, botPlayer);
    const h = analyzeCellFor(grid, r, c, humanPlayer);
    botTotal += b.score;
    humanTotal += h.score;
    if (b.score > botMax) botMax = b.score;
    if (h.score > humanMax) humanMax = h.score;
  }

  // Emphasize immediate peak threats (next-turn win / live-4) plus overall positional control
  return botMax * 2.4 + botTotal * 0.28 - (humanMax * 2.8 + humanTotal * 0.32);
}

function chooseEasyMove(grid, botPlayer) {
  const candidates = getCandidateMoves(grid, 1);
  const ranked = rankCandidates(grid, candidates, botPlayer, 0.85);
  if (ranked.length === 0) return null;

  if (ranked[0].atk.hasFive && Math.random() < 0.75) {
    return { r: ranked[0].r, c: ranked[0].c };
  }

  const urgentBlock = ranked.find((m) => m.def.hasFive);
  if (urgentBlock && Math.random() < 0.5) {
    return { r: urgentBlock.r, c: urgentBlock.c };
  }

  const poolSize = Math.min(7, ranked.length);
  const picked = ranked[Math.floor(Math.random() * poolSize)];
  return { r: picked.r, c: picked.c };
}

function chooseMediumMove(grid, botPlayer) {
  const candidates = getCandidateMoves(grid, 2);
  const ranked = rankCandidates(grid, candidates, botPlayer, 1.05);
  if (ranked.length === 0) return null;

  // Immediate win or mandatory block
  const winMove = ranked.find((m) => m.atk.hasFive);
  if (winMove) return { r: winMove.r, c: winMove.c };

  const blockWin = ranked.find((m) => m.def.hasFive);
  if (blockWin) return { r: blockWin.r, c: blockWin.c };

  // Block opponent unstoppable Live-4
  const blockLiveFour = ranked.find((m) => m.def.isUnstoppable);
  if (blockLiveFour) return { r: blockLiveFour.r, c: blockLiveFour.c };

  const bestScore = ranked[0].score;
  const topBand = ranked.filter((m, idx) => idx < 3 && m.score >= bestScore * 0.88);
  const picked = topBand[Math.floor(Math.random() * topBand.length)] || ranked[0];
  return { r: picked.r, c: picked.c };
}

function chooseHardMove(grid, botPlayer) {
  const candidates = getCandidateMoves(grid, 2);
  const ranked = rankCandidates(grid, candidates, botPlayer, 1.18);
  if (ranked.length === 0) return null;

  // --- Tactical Priority Ladder (Zero-miss sharp defense & offense) ---
  // 1. Bot wins immediately (5-in-a-row)
  const winNow = ranked.find((m) => m.atk.hasFive);
  if (winNow) return { r: winNow.r, c: winNow.c };

  // 2. Opponent wins next turn (contiguous or broken 4) -> MUST block!
  const blockWinNow = ranked.find((m) => m.def.hasFive);
  if (blockWinNow) return { r: blockWinNow.r, c: blockWinNow.c };

  // 3. Bot creates unstoppable Live-4 or Double-4 / 4+3 fork -> PLAY IT!
  const makeUnstoppable = ranked.find((m) => m.atk.isUnstoppable);
  if (makeUnstoppable) return { r: makeUnstoppable.r, c: makeUnstoppable.c };

  // 4. Opponent can create unstoppable Live-4 or 4+3 fork next turn -> block highest-value defense cell!
  const opponentUnstoppables = ranked.filter((m) => m.def.isUnstoppable);
  if (opponentUnstoppables.length > 0) {
    opponentUnstoppables.sort((a, b) => b.def.score + b.atk.score * 0.6 - (a.def.score + a.atk.score * 0.6));
    return { r: opponentUnstoppables[0].r, c: opponentUnstoppables[0].c };
  }

  // 5. Bot creates Double Live-3 fork when opponent has no forcing 4
  const makeDoubleThree = ranked.find((m) => m.atk.isDoubleThree);
  if (makeDoubleThree && !ranked.some((m) => m.def.deadFours >= 1)) {
    return { r: makeDoubleThree.r, c: makeDoubleThree.c };
  }

  // 6. Opponent threatens Double Live-3 fork -> block or counter-force
  const blockDoubleThree = ranked.find((m) => m.def.isDoubleThree);
  if (blockDoubleThree) {
    return { r: blockDoubleThree.r, c: blockDoubleThree.c };
  }

  // --- Depth-4 Alpha-Beta Minimax (Bot -> Human -> Bot -> Human) ---
  const board = grid.map((row) => row.slice());
  const humanPlayer = getOpponent(botPlayer);
  const MAX_DEPTH = 4;
  const BRANCH_LIMIT = 7;
  const NODE_BUDGET = 3200;
  let nodesVisited = 0;

  function minimax(depth, alpha, beta, isMaximizing) {
    nodesVisited += 1;
    if (depth === 0 || nodesVisited >= NODE_BUDGET) {
      return evaluateBoard(board, botPlayer);
    }

    const activePlayer = isMaximizing ? botPlayer : humanPlayer;
    const moves = rankCandidates(board, getCandidateMoves(board, 2), activePlayer, 1.15).slice(0, BRANCH_LIMIT);
    if (moves.length === 0) return 0;

    if (isMaximizing) {
      let best = -Infinity;
      for (const move of moves) {
        board[move.r][move.c] = botPlayer;
        const val = checkWinAt(board, move.r, move.c, botPlayer)
          ? SCORE.FIVE + depth * 100_000
          : minimax(depth - 1, alpha, beta, false);
        board[move.r][move.c] = null;

        if (val > best) best = val;
        if (best > alpha) alpha = best;
        if (beta <= alpha) break;
      }
      return best;
    }

    let best = Infinity;
    for (const move of moves) {
      board[move.r][move.c] = humanPlayer;
      const val = checkWinAt(board, move.r, move.c, humanPlayer)
        ? -(SCORE.FIVE + depth * 100_000)
        : minimax(depth - 1, alpha, beta, true);
      board[move.r][move.c] = null;

      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best;
  }

  const rootMoves = ranked.slice(0, BRANCH_LIMIT);
  let bestMove = rootMoves[0];
  let bestVal = -Infinity;
  let alpha = -Infinity;
  const beta = Infinity;

  for (const move of rootMoves) {
    board[move.r][move.c] = botPlayer;
    const val = minimax(MAX_DEPTH - 1, alpha, beta, false);
    board[move.r][move.c] = null;

    if (val > bestVal) {
      bestVal = val;
      bestMove = move;
    }
    if (bestVal > alpha) alpha = bestVal;
    if (nodesVisited >= NODE_BUDGET) break;
  }

  return { r: bestMove.r, c: bestMove.c };
}

/**
 * Choose next Caro move for `botPlayer` ('X' | 'O') at difficulty 'easy' | 'medium' | 'hard'.
 */
export function chooseCaroMove(grid, botPlayer = 'O', difficulty = 'medium') {
  if (difficulty === 'easy') return chooseEasyMove(grid, botPlayer);
  if (difficulty === 'hard') return chooseHardMove(grid, botPlayer);
  return chooseMediumMove(grid, botPlayer);
}
