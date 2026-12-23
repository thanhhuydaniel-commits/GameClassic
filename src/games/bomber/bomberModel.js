import {
  GRID_COLS,
  GRID_ROWS,
  BOMB_FUSE_MS,
  EXPLOSION_DURATION_MS,
  SUDDEN_DEATH_START_SEC,
  SUDDEN_DEATH_INTERVAL_MS,
  INTERMISSION_DURATION_MS,
  BASE_PLAYER_SPEED,
  SPEED_STEP,
  MAX_PLAYER_SPEED,
  BASE_MAX_BOMBS,
  MAX_BOMBS_CAP,
  BASE_BOMB_RANGE,
  MAX_BOMB_RANGE,
  POWERUP_DROP_CHANCE,
  TILE_TYPES,
  POWERUP_TYPES,
  SPAWN_CORNERS,
} from './bomberConstants.js';

const PLAYER_HALF = 0.33;
const CORNER_SLIDE_TOLERANCE = 0.38;
const DIRS = [
  { dx: 1, dy: 0, axis: 'h' },
  { dx: -1, dy: 0, axis: 'h' },
  { dx: 0, dy: 1, axis: 'v' },
  { dx: 0, dy: -1, axis: 'v' },
];

const POWERUP_LIST = [POWERUP_TYPES.BOMB, POWERUP_TYPES.RANGE, POWERUP_TYPES.SPEED];

/**
 * Precompute clockwise inward spiral of non-pillar interior tiles for Sudden Death.
 */
function buildSuddenDeathSpiral() {
  const path = [];
  let left = 1;
  let right = GRID_COLS - 2;
  let top = 1;
  let bottom = GRID_ROWS - 2;

  const pushIfValid = (x, y) => {
    if (x % 2 === 0 && y % 2 === 0) return; // Already permanent hard pillar
    path.push({ x, y });
  };

  while (left <= right && top <= bottom) {
    for (let x = left; x <= right; x += 1) pushIfValid(x, top);
    top += 1;
    for (let y = top; y <= bottom; y += 1) pushIfValid(right, y);
    right -= 1;
    if (top <= bottom) {
      for (let x = right; x >= left; x -= 1) pushIfValid(x, bottom);
      bottom -= 1;
    }
    if (left <= right) {
      for (let y = bottom; y >= top; y -= 1) pushIfValid(left, y);
      left += 1;
    }
  }
  return path;
}

export const SUDDEN_DEATH_SPIRAL = buildSuddenDeathSpiral();

function isSafeCornerTile(x, y) {
  for (let i = 0; i < SPAWN_CORNERS.length; i += 1) {
    const corner = SPAWN_CORNERS[i];
    const dist = Math.abs(x - corner.x) + Math.abs(y - corner.y);
    if (dist <= 1) return true;
  }
  return false;
}

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function overlapsTile(px, py, tx, ty, half = PLAYER_HALF) {
  return (
    px + half > tx - 0.5 &&
    px - half < tx + 0.5 &&
    py + half > ty - 0.5 &&
    py - half < ty + 0.5
  );
}

/**
 * BomberModel — Authoritative game simulation for Boom Arena (2–4 players, 13x11 grid).
 */
export class BomberModel {
  constructor() {
    this.status = 'waiting'; // 'waiting' | 'playing' | 'intermission' | 'finished'
    this.currentSet = 1;
    this.totalSets = 3;
    this.duration = 90;
    this.timeRemainingMs = 90000;
    this.intermissionRemainingMs = 0;
    this.suddenDeathActive = false;
    this.suddenDeathIndex = 0;
    this._suddenDeathAccumMs = 0;
    this.roundWinnerId = null;
    this.roundEndReason = '';
    this.grid = [];
    this.players = [];
    this.bombs = [];
    this.explosions = [];
    this.powerups = [];
    this._inputs = new Map();
    this._idSeq = 1;
    this._tickSeq = 0;
  }

  _nextId(prefix) {
    const id = `${prefix}_${this._idSeq}`;
    this._idSeq += 1;
    return id;
  }

  initMatch({ players = [], duration = 90, totalSets = 3 }) {
    this.duration = duration;
    this.totalSets = totalSets;
    this.currentSet = 1;
    this._tickSeq = 0;

    this.players = players.slice(0, 4).map((p, idx) => {
      const spawn = SPAWN_CORNERS[idx % SPAWN_CORNERS.length];
      return {
        id: String(p.id),
        name: p.name || `Người chơi ${idx + 1}`,
        color: p.color || 'red',
        isBot: Boolean(p.isBot),
        botDifficulty: p.isBot ? (p.botDifficulty || 'medium') : null,
        x: spawn.x,
        y: spawn.y,
        dir: idx % 2 === 0 ? 'right' : 'left',
        alive: true,
        maxBombs: BASE_MAX_BOMBS,
        activeBombs: 0,
        range: BASE_BOMB_RANGE,
        speed: BASE_PLAYER_SPEED,
        wins: 0,
        kills: 0,
        score: 0,
        rematch: false,
      };
    });

    this.startRound(1);
    return this.getState();
  }

  startRound(setNumber = this.currentSet) {
    this.currentSet = setNumber;
    this.status = 'playing';
    this.timeRemainingMs = this.duration * 1000;
    this.intermissionRemainingMs = 0;
    this.suddenDeathActive = false;
    this.suddenDeathIndex = 0;
    this._suddenDeathAccumMs = 0;
    this.roundWinnerId = null;
    this.roundEndReason = '';
    this.bombs = [];
    this.explosions = [];
    this.powerups = [];
    this._inputs.clear();

    this._generateGrid();

    this.players.forEach((p, idx) => {
      const spawn = SPAWN_CORNERS[idx % SPAWN_CORNERS.length];
      p.x = spawn.x;
      p.y = spawn.y;
      p.dir = idx % 2 === 0 ? 'right' : 'left';
      p.alive = true;
      p.maxBombs = BASE_MAX_BOMBS;
      p.activeBombs = 0;
      p.range = BASE_BOMB_RANGE;
      p.speed = BASE_PLAYER_SPEED;
    });

    return this.getState();
  }

  _generateGrid(softDensity = 0.68) {
    this.grid = Array.from({ length: GRID_ROWS }, (_, y) =>
      Array.from({ length: GRID_COLS }, (__, x) => {
        if (x === 0 || x === GRID_COLS - 1 || y === 0 || y === GRID_ROWS - 1) {
          return TILE_TYPES.HARD;
        }
        if (x % 2 === 0 && y % 2 === 0) {
          return TILE_TYPES.HARD;
        }
        if (isSafeCornerTile(x, y)) {
          return TILE_TYPES.EMPTY;
        }
        return Math.random() < softDensity ? TILE_TYPES.SOFT : TILE_TYPES.EMPTY;
      })
    );
  }

  getTile(x, y) {
    if (x < 0 || x >= GRID_COLS || y < 0 || y >= GRID_ROWS) {
      return TILE_TYPES.HARD;
    }
    return this.grid[y]?.[x] ?? TILE_TYPES.HARD;
  }

  setPlayerInput(playerId, { dx = 0, dy = 0, placeBomb = false } = {}) {
    const id = String(playerId);
    const prev = this._inputs.get(id) || { dx: 0, dy: 0, queuedBomb: false };
    this._inputs.set(id, {
      dx: clamp(Math.round(dx), -1, 1),
      dy: clamp(Math.round(dy), -1, 1),
      queuedBomb: prev.queuedBomb || Boolean(placeBomb),
    });
  }

  placeBomb(playerId) {
    if (this.status !== 'playing') return null;
    const player = this.players.find((p) => p.id === String(playerId));
    if (!player || !player.alive) return null;
    if (player.activeBombs >= player.maxBombs) return null;

    const tx = clamp(Math.round(player.x), 1, GRID_COLS - 2);
    const ty = clamp(Math.round(player.y), 1, GRID_ROWS - 2);

    if (this.getTile(tx, ty) !== TILE_TYPES.EMPTY) return null;
    if (this.bombs.some((b) => b.x === tx && b.y === ty)) return null;

    const passableBy = this.players
      .filter((p) => p.alive && overlapsTile(p.x, p.y, tx, ty))
      .map((p) => p.id);

    const bomb = {
      id: this._nextId('b'),
      ownerId: player.id,
      x: tx,
      y: ty,
      range: player.range,
      fuseMs: BOMB_FUSE_MS,
      placedAt: Date.now(),
      passableBy,
    };

    this.bombs.push(bomb);
    player.activeBombs += 1;
    return bomb;
  }

  step(rawDtMs) {
    const dtMs = clamp(Number(rawDtMs) || 0, 0, 100);
    const events = [];
    if (dtMs <= 0) return { events };

    this._tickSeq += 1;

    if (this.status === 'intermission') {
      this.intermissionRemainingMs = Math.max(0, this.intermissionRemainingMs - dtMs);
      if (this.intermissionRemainingMs <= 0) {
        this.startRound(this.currentSet + 1);
      }
      return { events };
    }

    if (this.status !== 'playing') {
      return { events };
    }

    const dtSec = dtMs / 1000;

    // 1. Process queued bomb placements & player movement
    for (let i = 0; i < this.players.length; i += 1) {
      const p = this.players[i];
      if (!p.alive) continue;

      const inp = this._inputs.get(p.id);
      if (!inp) continue;

      if (inp.queuedBomb) {
        inp.queuedBomb = false;
        const placed = this.placeBomb(p.id);
        if (placed) {
          events.push({ type: 'bomb_placed', playerId: p.id, x: placed.x, y: placed.y });
        }
      }

      let { dx, dy } = inp;
      // Prefer single-axis cardinal motion when both pressed? Allow diagonal by moving X then Y smoothly
      if (dx !== 0 || dy !== 0) {
        if (Math.abs(dx) >= Math.abs(dy) && dx !== 0) {
          p.dir = dx > 0 ? 'right' : 'left';
        } else if (dy !== 0) {
          p.dir = dy > 0 ? 'down' : 'up';
        }
        this._movePlayer(p, dx, dy, dtSec);
      }
    }

    // 2. Prune bomb passableBy lists once players walk off the bomb tile
    for (let i = 0; i < this.bombs.length; i += 1) {
      const b = this.bombs[i];
      if (!b.passableBy || b.passableBy.length === 0) continue;
      b.passableBy = b.passableBy.filter((pid) => {
        const pl = this.players.find((x) => x.id === pid);
        return pl && pl.alive && overlapsTile(pl.x, pl.y, b.x, b.y);
      });
    }

    // 3. Powerup pickups
    for (let i = this.powerups.length - 1; i >= 0; i -= 1) {
      const pu = this.powerups[i];
      const picker = this.players.find(
        (p) => p.alive && Math.hypot(p.x - pu.x, p.y - pu.y) < 0.62
      );
      if (picker) {
        if (pu.type === POWERUP_TYPES.BOMB) {
          picker.maxBombs = Math.min(MAX_BOMBS_CAP, picker.maxBombs + 1);
        } else if (pu.type === POWERUP_TYPES.RANGE) {
          picker.range = Math.min(MAX_BOMB_RANGE, picker.range + 1);
        } else if (pu.type === POWERUP_TYPES.SPEED) {
          picker.speed = Math.min(MAX_PLAYER_SPEED, Number((picker.speed + SPEED_STEP).toFixed(2)));
        }
        picker.score += 5;
        this.powerups.splice(i, 1);
        events.push({ type: 'pickup', playerId: picker.id, powerupType: pu.type, x: pu.x, y: pu.y });
      }
    }

    // 4. Update bomb fuses & detonate (with chain reactions)
    const toDetonate = [];
    for (let i = 0; i < this.bombs.length; i += 1) {
      this.bombs[i].fuseMs -= dtMs;
      if (this.bombs[i].fuseMs <= 0) {
        toDetonate.push(this.bombs[i]);
      }
    }
    if (toDetonate.length > 0) {
      const detonatedIds = new Set();
      for (let i = 0; i < toDetonate.length; i += 1) {
        this._detonateBomb(toDetonate[i], detonatedIds, events);
      }
    }

    // 5. Update active explosions & check lethal hits
    for (let i = this.explosions.length - 1; i >= 0; i -= 1) {
      const ex = this.explosions[i];
      ex.remainingMs -= dtMs;

      for (let j = 0; j < this.players.length; j += 1) {
        const p = this.players[j];
        if (!p.alive) continue;
        if (overlapsTile(p.x, p.y, ex.x, ex.y, PLAYER_HALF * 0.85)) {
          this._eliminatePlayer(p, ex.ownerId, events);
        }
      }

      if (ex.remainingMs <= 0) {
        this.explosions.splice(i, 1);
      }
    }

    // 6. Countdown timer & Sudden Death shrinking walls (last 20s)
    this.timeRemainingMs = Math.max(0, this.timeRemainingMs - dtMs);
    if (this.timeRemainingMs <= SUDDEN_DEATH_START_SEC * 1000) {
      this.suddenDeathActive = true;
      this._suddenDeathAccumMs += dtMs;
      while (
        this._suddenDeathAccumMs >= SUDDEN_DEATH_INTERVAL_MS &&
        this.suddenDeathIndex < SUDDEN_DEATH_SPIRAL.length
      ) {
        this._suddenDeathAccumMs -= SUDDEN_DEATH_INTERVAL_MS;
        const tile = SUDDEN_DEATH_SPIRAL[this.suddenDeathIndex];
        this.suddenDeathIndex += 1;
        this._dropSuddenDeathTile(tile.x, tile.y, events);
      }
    }

    // 7. Check round end conditions
    const alivePlayers = this.players.filter((p) => p.alive);
    if (alivePlayers.length <= 1 || this.timeRemainingMs <= 0) {
      this._concludeRound(alivePlayers, events);
    }

    return { events };
  }

  _isTileBlockedForPlayer(tx, ty, playerId) {
    const tile = this.getTile(tx, ty);
    if (tile !== TILE_TYPES.EMPTY) return true;
    const bomb = this.bombs.find((b) => b.x === tx && b.y === ty);
    if (!bomb) return false;
    return !(bomb.passableBy && bomb.passableBy.includes(playerId));
  }

  _canOccupy(px, py, playerId) {
    const minX = Math.floor(px - PLAYER_HALF + 0.5);
    const maxX = Math.floor(px + PLAYER_HALF + 0.5);
    const minY = Math.floor(py - PLAYER_HALF + 0.5);
    const maxY = Math.floor(py + PLAYER_HALF + 0.5);

    for (let ty = minY; ty <= maxY; ty += 1) {
      for (let tx = minX; tx <= maxX; tx += 1) {
        if (this._isTileBlockedForPlayer(tx, ty, playerId)) {
          return false;
        }
      }
    }
    return true;
  }

  _movePlayer(player, dx, dy, dtSec) {
    const dist = player.speed * dtSec;

    // Horizontal step + vertical corner-sliding
    if (dx !== 0) {
      const targetX = player.x + dx * dist;
      if (this._canOccupy(targetX, player.y, player.id)) {
        player.x = targetX;
      } else {
        // Snap gently toward nearest tile center on Y axis if corridor ahead is open
        const snapY = Math.round(player.y);
        const diffY = snapY - player.y;
        const aheadX = Math.round(player.x) + dx;
        if (
          Math.abs(diffY) > 0.01 &&
          Math.abs(diffY) <= CORNER_SLIDE_TOLERANCE &&
          !this._isTileBlockedForPlayer(aheadX, snapY, player.id)
        ) {
          const nudge = Math.sign(diffY) * Math.min(Math.abs(diffY), dist * 1.15);
          if (this._canOccupy(player.x, player.y + nudge, player.id)) {
            player.y += nudge;
          }
        } else {
          // Slide flush against wall edge inside current tile
          const curTileX = Math.round(player.x);
          const edgeX = dx > 0
            ? curTileX + 0.5 - PLAYER_HALF - 0.001
            : curTileX - 0.5 + PLAYER_HALF + 0.001;
          if ((dx > 0 && edgeX > player.x) || (dx < 0 && edgeX < player.x)) {
            if (this._canOccupy(edgeX, player.y, player.id)) {
              player.x = edgeX;
            }
          }
        }
      }
    }

    // Vertical step + horizontal corner-sliding
    if (dy !== 0) {
      const targetY = player.y + dy * dist;
      if (this._canOccupy(player.x, targetY, player.id)) {
        player.y = targetY;
      } else {
        const snapX = Math.round(player.x);
        const diffX = snapX - player.x;
        const aheadY = Math.round(player.y) + dy;
        if (
          Math.abs(diffX) > 0.01 &&
          Math.abs(diffX) <= CORNER_SLIDE_TOLERANCE &&
          !this._isTileBlockedForPlayer(snapX, aheadY, player.id)
        ) {
          const nudge = Math.sign(diffX) * Math.min(Math.abs(diffX), dist * 1.15);
          if (this._canOccupy(player.x + nudge, player.y, player.id)) {
            player.x += nudge;
          }
        } else {
          const curTileY = Math.round(player.y);
          const edgeY = dy > 0
            ? curTileY + 0.5 - PLAYER_HALF - 0.001
            : curTileY - 0.5 + PLAYER_HALF + 0.001;
          if ((dy > 0 && edgeY > player.y) || (dy < 0 && edgeY < player.y)) {
            if (this._canOccupy(player.x, edgeY, player.id)) {
              player.y = edgeY;
            }
          }
        }
      }
    }
  }

  _detonateBomb(bomb, detonatedIds, events) {
    if (!bomb || detonatedIds.has(bomb.id)) return;
    detonatedIds.add(bomb.id);

    // Remove bomb from active list & refund owner's activeBombs
    const idx = this.bombs.findIndex((b) => b.id === bomb.id);
    if (idx !== -1) {
      this.bombs.splice(idx, 1);
    }
    const owner = this.players.find((p) => p.id === bomb.ownerId);
    if (owner && owner.activeBombs > 0) {
      owner.activeBombs -= 1;
    }

    events.push({ type: 'explode', bombId: bomb.id, ownerId: bomb.ownerId, x: bomb.x, y: bomb.y, range: bomb.range });

    const chainQueue = [];
    const addFlame = (x, y, kind) => {
      this.explosions.push({
        id: this._nextId('ex'),
        x,
        y,
        ownerId: bomb.ownerId,
        remainingMs: EXPLOSION_DURATION_MS,
        kind,
      });

      // Destroy powerup on flame tile (except freshly spawned ones from soft brick handled below)
      const puIdx = this.powerups.findIndex((pu) => pu.x === x && pu.y === y);
      if (puIdx !== -1) {
        this.powerups.splice(puIdx, 1);
      }

      // Check players on this flame tile immediately
      for (let i = 0; i < this.players.length; i += 1) {
        const p = this.players[i];
        if (p.alive && overlapsTile(p.x, p.y, x, y, PLAYER_HALF * 0.85)) {
          this._eliminatePlayer(p, bomb.ownerId, events);
        }
      }

      // Chain-detonate any other bomb caught in this flame
      const hitBomb = this.bombs.find((b) => b.x === x && b.y === y && !detonatedIds.has(b.id));
      if (hitBomb) {
        chainQueue.push(hitBomb);
      }
    };

    // Center flame
    addFlame(bomb.x, bomb.y, 'center');

    // 4 cardinal directions
    for (let d = 0; d < DIRS.length; d += 1) {
      const { dx, dy, axis } = DIRS[d];
      for (let step = 1; step <= bomb.range; step += 1) {
        const nx = bomb.x + dx * step;
        const ny = bomb.y + dy * step;
        const tile = this.getTile(nx, ny);

        if (tile === TILE_TYPES.HARD || tile === TILE_TYPES.SUDDEN) {
          break;
        }

        if (tile === TILE_TYPES.SOFT) {
          this.grid[ny][nx] = TILE_TYPES.EMPTY;
          if (owner) owner.score += 2;
          addFlame(nx, ny, 'end');
          // Random powerup drop after soft brick breaks
          if (Math.random() < POWERUP_DROP_CHANCE) {
            const puType = POWERUP_LIST[Math.floor(Math.random() * POWERUP_LIST.length)];
            this.powerups.push({
              id: this._nextId('pu'),
              x: nx,
              y: ny,
              type: puType,
            });
          }
          break;
        }

        addFlame(nx, ny, step === bomb.range ? 'end' : axis);
      }
    }

    // Trigger chain reactions immediately in same tick
    for (let i = 0; i < chainQueue.length; i += 1) {
      this._detonateBomb(chainQueue[i], detonatedIds, events);
    }
  }

  _dropSuddenDeathTile(x, y, events) {
    this.grid[y][x] = TILE_TYPES.SUDDEN;

    // Remove powerup or bomb on crushed tile
    const puIdx = this.powerups.findIndex((pu) => pu.x === x && pu.y === y);
    if (puIdx !== -1) this.powerups.splice(puIdx, 1);

    const bIdx = this.bombs.findIndex((b) => b.x === x && b.y === y);
    if (bIdx !== -1) {
      const removed = this.bombs.splice(bIdx, 1)[0];
      const owner = this.players.find((p) => p.id === removed.ownerId);
      if (owner && owner.activeBombs > 0) owner.activeBombs -= 1;
    }

    // Crush any player standing on the falling wall
    for (let i = 0; i < this.players.length; i += 1) {
      const p = this.players[i];
      if (p.alive && overlapsTile(p.x, p.y, x, y, PLAYER_HALF * 0.9)) {
        this._eliminatePlayer(p, null, events);
      }
    }

    events.push({ type: 'sudden_tile', x, y });
  }

  _eliminatePlayer(victim, killerId, events) {
    if (!victim.alive) return;
    victim.alive = false;
    if (killerId && killerId !== victim.id) {
      const killer = this.players.find((p) => p.id === killerId);
      if (killer) {
        killer.kills += 1;
        killer.score += 25;
      }
    }
    events.push({ type: 'kill', victimId: victim.id, killerId: killerId || null });
  }

  _concludeRound(alivePlayers, events) {
    if (alivePlayers.length === 1) {
      const winner = alivePlayers[0];
      winner.wins += 1;
      winner.score += 100;
      this.roundWinnerId = winner.id;
      this.roundEndReason = 'last_standing';
    } else if (alivePlayers.length === 0) {
      this.roundWinnerId = null;
      this.roundEndReason = 'mutual_ko';
    } else {
      // Timeout with multiple survivors -> draw round
      this.roundWinnerId = null;
      this.roundEndReason = 'timeout_draw';
    }

    events.push({
      type: 'round_end',
      currentSet: this.currentSet,
      winnerId: this.roundWinnerId,
      reason: this.roundEndReason,
    });

    if (this.currentSet >= this.totalSets) {
      this.status = 'finished';
      this.intermissionRemainingMs = 0;
      events.push({ type: 'match_end', leaderboard: this.getLeaderboard() });
    } else {
      this.status = 'intermission';
      this.intermissionRemainingMs = INTERMISSION_DURATION_MS;
    }
  }

  /**
   * Returns a Map<"x,y", minMsUntilBlast> for active flames (0ms) and ticking bombs.
   */
  getDangerMap() {
    const danger = new Map();
    const mark = (x, y, ms) => {
      const key = `${x},${y}`;
      const prev = danger.get(key);
      if (prev === undefined || ms < prev) {
        danger.set(key, ms);
      }
    };

    for (let i = 0; i < this.explosions.length; i += 1) {
      mark(this.explosions[i].x, this.explosions[i].y, 0);
    }

    for (let i = 0; i < this.bombs.length; i += 1) {
      const b = this.bombs[i];
      const ms = Math.max(1, b.fuseMs);
      mark(b.x, b.y, ms);
      for (let d = 0; d < DIRS.length; d += 1) {
        const { dx, dy } = DIRS[d];
        for (let step = 1; step <= b.range; step += 1) {
          const nx = b.x + dx * step;
          const ny = b.y + dy * step;
          const tile = this.getTile(nx, ny);
          if (tile === TILE_TYPES.HARD || tile === TILE_TYPES.SUDDEN) break;
          mark(nx, ny, ms);
          if (tile === TILE_TYPES.SOFT) break;
        }
      }
    }

    // Mark upcoming 2 Sudden Death tiles as imminent danger
    if (this.suddenDeathActive) {
      for (let k = 0; k < 2; k += 1) {
        const idx = this.suddenDeathIndex + k;
        if (idx < SUDDEN_DEATH_SPIRAL.length) {
          const t = SUDDEN_DEATH_SPIRAL[idx];
          mark(t.x, t.y, Math.max(100, (k + 1) * SUDDEN_DEATH_INTERVAL_MS));
        }
      }
    }

    return danger;
  }

  getLeaderboard() {
    const sorted = this.players
      .map((p) => ({ ...p }))
      .sort((a, b) => {
        if (b.wins !== a.wins) return b.wins - a.wins;
        if (b.kills !== a.kills) return b.kills - a.kills;
        if (b.score !== a.score) return b.score - a.score;
        return a.name.localeCompare(b.name);
      });

    return sorted.map((p, idx) => ({
      ...p,
      rank: idx + 1,
    }));
  }

  getState() {
    return {
      status: this.status,
      currentSet: this.currentSet,
      totalSets: this.totalSets,
      duration: this.duration,
      timeRemainingMs: Math.round(this.timeRemainingMs),
      intermissionRemainingMs: Math.round(this.intermissionRemainingMs),
      suddenDeathActive: this.suddenDeathActive,
      suddenDeathIndex: this.suddenDeathIndex,
      roundWinnerId: this.roundWinnerId,
      roundEndReason: this.roundEndReason,
      grid: this.grid.map((row) => row.slice()),
      players: this.players.map((p) => ({ ...p })),
      bombs: this.bombs.map((b) => ({
        id: b.id,
        ownerId: b.ownerId,
        x: b.x,
        y: b.y,
        range: b.range,
        fuseMs: Math.round(b.fuseMs),
        placedAt: b.placedAt,
      })),
      explosions: this.explosions.map((e) => ({
        id: e.id,
        x: e.x,
        y: e.y,
        ownerId: e.ownerId,
        remainingMs: Math.round(e.remainingMs),
        kind: e.kind,
      })),
      powerups: this.powerups.map((pu) => ({ ...pu })),
    };
  }

  exportSnapshot() {
    let flatGrid = '';
    for (let y = 0; y < GRID_ROWS; y += 1) {
      for (let x = 0; x < GRID_COLS; x += 1) {
        flatGrid += String(this.grid[y]?.[x] ?? TILE_TYPES.HARD);
      }
    }

    const compactPlayers = this.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      isBot: p.isBot,
      x: Math.round(p.x * 100) / 100,
      y: Math.round(p.y * 100) / 100,
      dir: p.dir,
      alive: p.alive,
      maxBombs: p.maxBombs,
      activeBombs: p.activeBombs,
      range: p.range,
      speed: p.speed,
      wins: p.wins,
      kills: p.kills,
      score: p.score,
    }));

    const compactBombs = this.bombs.map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      x: b.x,
      y: b.y,
      range: b.range,
      fuseMs: Math.round(b.fuseMs),
    }));

    const compactExplosions = this.explosions.map((e) => ({
      id: e.id,
      x: e.x,
      y: e.y,
      ownerId: e.ownerId,
      remainingMs: Math.round(e.remainingMs),
      kind: e.kind,
    }));

    const compactPowerups = this.powerups.map((pu) => ({
      id: pu.id,
      x: pu.x,
      y: pu.y,
      type: pu.type,
    }));

    return {
      status: this.status,
      currentSet: this.currentSet,
      totalSets: this.totalSets,
      duration: this.duration,
      timeRemainingMs: Math.round(this.timeRemainingMs),
      intermissionRemainingMs: Math.round(this.intermissionRemainingMs),
      suddenDeathActive: Boolean(this.suddenDeathActive),
      suddenDeathIndex: this.suddenDeathIndex,
      roundWinnerId: this.roundWinnerId || '',
      roundEndReason: this.roundEndReason || '',
      grid: flatGrid,
      playersJson: JSON.stringify(compactPlayers),
      bombsJson: JSON.stringify(compactBombs),
      explosionsJson: JSON.stringify(compactExplosions),
      powerupsJson: JSON.stringify(compactPowerups),
      tickSeq: this._tickSeq,
    };
  }

  applySnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return this.getState();

    this.status = snapshot.status || 'playing';
    this.currentSet = Number(snapshot.currentSet) || 1;
    this.totalSets = Number(snapshot.totalSets) || 3;
    this.duration = Number(snapshot.duration) || 90;
    this.timeRemainingMs = Number(snapshot.timeRemainingMs) || 0;
    this.intermissionRemainingMs = Number(snapshot.intermissionRemainingMs) || 0;
    this.suddenDeathActive = Boolean(snapshot.suddenDeathActive);
    this.suddenDeathIndex = Number(snapshot.suddenDeathIndex) || 0;
    this.roundWinnerId = snapshot.roundWinnerId || null;
    this.roundEndReason = snapshot.roundEndReason || '';
    this._tickSeq = Number(snapshot.tickSeq) || 0;

    if (typeof snapshot.grid === 'string' && snapshot.grid.length === GRID_COLS * GRID_ROWS) {
      this.grid = Array.from({ length: GRID_ROWS }, (_, y) =>
        Array.from({ length: GRID_COLS }, (__, x) => Number(snapshot.grid[y * GRID_COLS + x]) || 0)
      );
    }

    try {
      this.players = JSON.parse(snapshot.playersJson || '[]').map((p) => ({
        ...p,
        botDifficulty: p.botDifficulty || null,
        rematch: Boolean(p.rematch),
      }));
    } catch {
      this.players = [];
    }

    try {
      this.bombs = JSON.parse(snapshot.bombsJson || '[]').map((b) => ({
        ...b,
        placedAt: b.placedAt || 0,
        passableBy: [],
      }));
    } catch {
      this.bombs = [];
    }

    try {
      this.explosions = JSON.parse(snapshot.explosionsJson || '[]');
    } catch {
      this.explosions = [];
    }

    try {
      this.powerups = JSON.parse(snapshot.powerupsJson || '[]');
    } catch {
      this.powerups = [];
    }

    return this.getState();
  }
}
