import { GRID_SIZE, CELL_STATE } from './battleshipConstants.js';

const ORTHO_DIRS = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];

function isInside(r, c) {
  return r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;
}

function getUnfiredCells(grid) {
  const cells = [];
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      if (grid[r][c] === CELL_STATE.EMPTY) {
        cells.push({ r, c });
      }
    }
  }
  return cells;
}

function getUnsunkHits(grid) {
  const hits = [];
  for (let r = 0; r < GRID_SIZE; r += 1) {
    for (let c = 0; c < GRID_SIZE; c += 1) {
      if (grid[r][c] === CELL_STATE.HIT) {
        hits.push({ r, c });
      }
    }
  }
  return hits;
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)] || null;
}

/**
 * Easy AI: Mostly random un-fired cells with light adjacent follow-up (~35% chance).
 */
function chooseEasyShot(grid, unfired) {
  const hits = getUnsunkHits(grid);
  if (hits.length > 0 && Math.random() < 0.35) {
    const adj = [];
    for (let i = 0; i < hits.length; i += 1) {
      for (let d = 0; d < ORTHO_DIRS.length; d += 1) {
        const nr = hits[i].r + ORTHO_DIRS[d][0];
        const nc = hits[i].c + ORTHO_DIRS[d][1];
        if (isInside(nr, nc) && grid[nr][nc] === CELL_STATE.EMPTY) {
          adj.push({ r: nr, c: nc });
        }
      }
    }
    if (adj.length > 0) return pickRandom(adj);
  }
  return pickRandom(unfired);
}

/**
 * Medium AI: Hunt & Target (locks onto collinear axis when >= 2 hits align, hunts 4 neighbors otherwise).
 */
function chooseMediumShot(grid, unfired) {
  const hits = getUnsunkHits(grid);
  if (hits.length > 0) {
    const axisTargets = [];
    const seen = new Set();

    // Check if any two hits share a row or column (axis lock)
    for (let i = 0; i < hits.length; i += 1) {
      for (let j = i + 1; j < hits.length; j += 1) {
        const a = hits[i];
        const b = hits[j];
        if (a.r === b.r && Math.abs(a.c - b.c) <= 4) {
          // Horizontal line: extend left & right from both hits
          for (const dc of [-1, 1]) {
            let nc = a.c + dc;
            while (isInside(a.r, nc) && grid[a.r][nc] === CELL_STATE.HIT) nc += dc;
            if (isInside(a.r, nc) && grid[a.r][nc] === CELL_STATE.EMPTY) {
              const key = `${a.r},${nc}`;
              if (!seen.has(key)) {
                seen.add(key);
                axisTargets.push({ r: a.r, c: nc });
              }
            }
          }
        } else if (a.c === b.c && Math.abs(a.r - b.r) <= 4) {
          // Vertical line: extend up & down
          for (const dr of [-1, 1]) {
            let nr = a.r + dr;
            while (isInside(nr, a.c) && grid[nr][a.c] === CELL_STATE.HIT) nr += dr;
            if (isInside(nr, a.c) && grid[nr][a.c] === CELL_STATE.EMPTY) {
              const key = `${nr},${a.c}`;
              if (!seen.has(key)) {
                seen.add(key);
                axisTargets.push({ r: nr, c: a.c });
              }
            }
          }
        }
      }
    }

    if (axisTargets.length > 0) return pickRandom(axisTargets);

    // Otherwise try any orthogonal neighbor of an unsunk hit
    const neighbors = [];
    for (let i = 0; i < hits.length; i += 1) {
      for (let d = 0; d < ORTHO_DIRS.length; d += 1) {
        const nr = hits[i].r + ORTHO_DIRS[d][0];
        const nc = hits[i].c + ORTHO_DIRS[d][1];
        const key = `${nr},${nc}`;
        if (isInside(nr, nc) && grid[nr][nc] === CELL_STATE.EMPTY && !seen.has(key)) {
          seen.add(key);
          neighbors.push({ r: nr, c: nc });
        }
      }
    }
    if (neighbors.length > 0) return pickRandom(neighbors);
  }

  // Hunt mode with checkerboard parity (every ship has length >= 2)
  const parity = unfired.filter((cell) => (cell.r + cell.c) % 2 === 0);
  return pickRandom(parity.length > 0 ? parity : unfired);
}

/**
 * Hard AI: Probability Density Map based on remaining alive opponent ships + axis lock + parity.
 */
function chooseHardShot(grid, remainingShipSizes, unfired) {
  const hits = getUnsunkHits(grid);
  const density = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(0));
  const minShipSize = remainingShipSizes.length > 0 ? Math.min(...remainingShipSizes) : 2;

  for (let s = 0; s < remainingShipSizes.length; s += 1) {
    const size = remainingShipSizes[s];

    // Horizontal placements
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c <= GRID_SIZE - size; c += 1) {
        let valid = true;
        let hitOverlap = 0;
        for (let k = 0; k < size; k += 1) {
          const st = grid[r][c + k];
          if (st === CELL_STATE.MISS || st === CELL_STATE.SUNK) {
            valid = false;
            break;
          }
          if (st === CELL_STATE.HIT) hitOverlap += 1;
        }
        if (!valid) continue;

        // If we are in target mode (active unsunk hits), heavily weight placements covering hits
        if (hits.length > 0) {
          if (hitOverlap === 0) continue;
          const weight = Math.pow(12, hitOverlap);
          for (let k = 0; k < size; k += 1) {
            if (grid[r][c + k] === CELL_STATE.EMPTY) {
              density[r][c + k] += weight;
            }
          }
        } else {
          for (let k = 0; k < size; k += 1) {
            density[r][c + k] += 1;
          }
        }
      }
    }

    // Vertical placements
    for (let c = 0; c < GRID_SIZE; c += 1) {
      for (let r = 0; r <= GRID_SIZE - size; r += 1) {
        let valid = true;
        let hitOverlap = 0;
        for (let k = 0; k < size; k += 1) {
          const st = grid[r + k][c];
          if (st === CELL_STATE.MISS || st === CELL_STATE.SUNK) {
            valid = false;
            break;
          }
          if (st === CELL_STATE.HIT) hitOverlap += 1;
        }
        if (!valid) continue;

        if (hits.length > 0) {
          if (hitOverlap === 0) continue;
          const weight = Math.pow(12, hitOverlap);
          for (let k = 0; k < size; k += 1) {
            if (grid[r + k][c] === CELL_STATE.EMPTY) {
              density[r + k][c] += weight;
            }
          }
        } else {
          for (let k = 0; k < size; k += 1) {
            density[r + k][c] += 1;
          }
        }
      }
    }
  }

  // Find maximum probability cell (with checkerboard parity tie-breaker in hunt mode)
  let bestScore = -1;
  let bestCells = [];

  for (let i = 0; i < unfired.length; i += 1) {
    const { r, c } = unfired[i];
    let score = density[r][c];
    if (hits.length === 0 && score > 0 && (r + c) % minShipSize === 0) {
      score *= 1.18;
    }
    if (score > bestScore + 1e-6) {
      bestScore = score;
      bestCells = [{ r, c }];
    } else if (Math.abs(score - bestScore) <= 1e-6) {
      bestCells.push({ r, c });
    }
  }

  if (bestCells.length > 0 && bestScore > 0) {
    return pickRandom(bestCells);
  }

  // Fallback to Medium Hunt & Target if density map yields 0 (e.g. disconnected hits)
  return chooseMediumShot(grid, unfired);
}

/**
 * Choose next Battleship shot `{ r, c }` for `aiRole` ('p1'|'p2') at difficulty 'easy' | 'medium' | 'hard'.
 */
export function chooseBattleshipShot(model, aiRole = 'p2', difficulty = 'medium') {
  if (!model || model.phase !== 'playing') return null;
  const targetRole = aiRole === 'p1' ? 'p2' : 'p1';
  const grid = model.grids[targetRole];
  const unfired = getUnfiredCells(grid);
  if (unfired.length === 0) return null;

  if (difficulty === 'easy') {
    return chooseEasyShot(grid, unfired);
  }

  if (difficulty === 'hard') {
    const remainingSizes = model.fleets[targetRole]
      .filter((ship) => !ship.sunk)
      .map((ship) => ship.size);
    return chooseHardShot(grid, remainingSizes, unfired);
  }

  return chooseMediumShot(grid, unfired);
}
