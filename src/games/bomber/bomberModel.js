import {
  GRID_COLS,
  GRID_ROWS,
  BOMB_FUSE_MS,
  EXPLOSION_DURATION_MS,
  SUDDEN_DEATH_START_SEC,
  SUDDEN_DEATH_INTERVAL_MS,
  ROUND_COUNTDOWN_MS,
  INTERMISSION_DURATION_MS,
  MATCH_END_DELAY_MS,
  SHIELD_INVULN_MS,
  BOMB_SLIDE_SPEED,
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
  MAP_THEMES,
  MAP_LIST,
  pickWeightedPowerupType,
} from './bomberConstants.js';

const PLAYER_HALF = 0.45;
const CORNER_SLIDE_TOLERANCE = 0.46;
const LANE_SNAP_EPS = 0.015;
const DIRS = [
  { dx: 1, dy: 0, axis: 'h' },
  { dx: -1, dy: 0, axis: 'h' },
  { dx: 0, dy: 1, axis: 'v' },
  { dx: 0, dy: -1, axis: 'v' },
];

/**
 * Precompute clockwise inward spiral covering all interior tiles (1..11, 1..9).
 */
function buildSuddenDeathSpiral() {
  const path = [];
  let left = 1;
  let right = GRID_COLS - 2;
  let top = 1;
  let bottom = GRID_ROWS - 2;

  while (left <= right && top <= bottom) {
    for (let x = left; x <= right; x += 1) path.push({ x, y: top });
    top += 1;
    for (let y = top; y <= bottom; y += 1) path.push({ x: right, y });
    right -= 1;
    if (top <= bottom) {
      for (let x = right; x >= left; x -= 1) path.push({ x, y: bottom });
      bottom -= 1;
    }
    if (left <= right) {
      for (let y = bottom; y >= top; y -= 1) path.push({ x: left, y });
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

/**
 * 5 distinct 13x11 hard-wall layouts (all preserve outer walls & 4 safe L-corners).
 */
function isHardPillarForMap(mapId, x, y) {
  if (x === 0 || x === GRID_COLS - 1 || y === 0 || y === GRID_ROWS - 1) return true;
  if (isSafeCornerTile(x, y)) return false;

  if (mapId === 'desert') {
    // Open central pyramid plaza with single iconic central obelisk at (6, 5)
    if (x === 6 && y === 5) return true;
    if (x >= 4 && x <= 8 && y >= 4 && y <= 6) return false;
    return x % 2 === 0 && y % 2 === 0;
  }

  if (mapId === 'glacier') {
    // Wide icy corridors (great for long Bomb Kick slides!)
    const iceCols = x === 2 || x === 6 || x === 10;
    const iceRows = y === 2 || y === 5 || y === 8;
    return iceCols && iceRows;
  }

  if (mapId === 'volcano') {
    // Obsidian outer pillars + twin inner fortress ribs around lava core
    if ((x === 2 || x === 10) && (y === 2 || y === 4 || y === 6 || y === 8)) return true;
    if ((x === 4 || x === 8) && (y === 3 || y === 7)) return true;
    if (x === 6 && (y === 2 || y === 8)) return true;
    return false;
  }

  if (mapId === 'jungle') {
    // Ancient temple courtyard with 4 wide looping entryways
    if ((y === 2 || y === 8) && (x === 2 || x === 4 || x === 8 || x === 10)) return true;
    if ((x === 4 || x === 8) && (y === 4 || y === 6)) return true;
    if ((x === 2 || x === 10) && y === 5) return true;
    return false;
  }

  // Default 'meadow': Classic Bomberman checkerboard
  return x % 2 === 0 && y % 2 === 0;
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
 * BomberModel — Authoritative game simulation for Boom Arena v2
 * (2–4 players, 5 rotating maps, 6 powerups/skills: bomb/range/speed/shield/kick/pierce).
 */
export class BomberModel {
  constructor() {
    this.status = 'waiting'; // 'waiting' | 'playing' | 'intermission' | 'finished'
    this.currentSet = 1;
    this.totalSets = 3;
    this.duration = 90;
    this.mapMode = 'random'; // 'random' | mapId
    this.mapId = 'meadow';
    this._lastMapId = null;
    this._mapDeck = [];
    this.timeRemainingMs = 90000;
    this.countdownMs = 0;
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

  _pickNextMapId() {
    if (this.mapMode && this.mapMode !== 'random' && MAP_THEMES[this.mapMode]) {
      this._lastMapId = this.mapMode;
      return this.mapMode;
    }

    if (this._mapDeck.length === 0) {
      const ids = MAP_LIST.map((m) => m.id);
      for (let i = ids.length - 1; i > 0; i -= 1) {
        const j = Math.floor(Math.random() * (i + 1));
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      // Guarantee no immediate repeat from previous round/match
      if (this._lastMapId && ids[0] === this._lastMapId && ids.length > 1) {
        const swapIdx = 1 + Math.floor(Math.random() * (ids.length - 1));
        [ids[0], ids[swapIdx]] = [ids[swapIdx], ids[0]];
      }
      this._mapDeck = ids;
    }

    const picked = this._mapDeck.shift();
    this._lastMapId = picked;
    return picked;
  }

  initMatch({ players = [], duration = 90, totalSets = 3, mapMode = 'random' }) {
    this.duration = duration;
    this.totalSets = totalSets;
    this.mapMode = mapMode && (mapMode === 'random' || MAP_THEMES[mapMode]) ? mapMode : 'random';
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
        hasShield: false,
        canKick: false,
        hasPierce: false,
        invulnMs: 0,
        deathReason: '',
        killedByName: '',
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
    this.mapId = this._pickNextMapId();
    this.timeRemainingMs = this.duration * 1000;
    this.countdownMs = ROUND_COUNTDOWN_MS;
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

    this._generateGrid(this.mapId);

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
      p.hasShield = false;
      p.canKick = false;
      p.hasPierce = false;
      p.invulnMs = 0;
      p.deathReason = '';
      p.killedByName = '';
    });

    return this.getState();
  }

  _generateGrid(mapId = 'meadow') {
    const theme = MAP_THEMES[mapId] || MAP_THEMES.meadow;
    const softDensity = theme.softDensity ?? 0.65;

    this.grid = Array.from({ length: GRID_ROWS }, (_, y) =>
      Array.from({ length: GRID_COLS }, (__, x) => {
        if (isHardPillarForMap(mapId, x, y)) {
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

  setPlayerInput(playerId, { dx = 0, dy = 0, placeBomb = false, preferAxis = null } = {}) {
    const id = String(playerId);
    const prev = this._inputs.get(id) || { dx: 0, dy: 0, queuedBomb: false, preferAxis: null };
    this._inputs.set(id, {
      dx: clamp(Math.round(dx), -1, 1),
      dy: clamp(Math.round(dy), -1, 1),
      queuedBomb: prev.queuedBomb || Boolean(placeBomb),
      preferAxis: preferAxis === 'x' || preferAxis === 'y' ? preferAxis : null,
    });
  }

  placeBomb(playerId) {
    if (this.status !== 'playing' || this.countdownMs > 0) return null;
    const player = this.players.find((p) => p.id === String(playerId));
    if (!player || !player.alive) return null;
    if (player.activeBombs >= player.maxBombs) return null;

    const tx = clamp(Math.round(player.x), 1, GRID_COLS - 2);
    const ty = clamp(Math.round(player.y), 1, GRID_ROWS - 2);

    if (this.getTile(tx, ty) !== TILE_TYPES.EMPTY) return null;
    if (this.bombs.some((b) => Math.round(b.x) === tx && Math.round(b.y) === ty)) return null;

    const passableBy = this.players
      .filter((p) => p.alive && overlapsTile(p.x, p.y, tx, ty))
      .map((p) => p.id);

    const bomb = {
      id: this._nextId('b'),
      ownerId: player.id,
      x: tx,
      y: ty,
      vx: 0,
      vy: 0,
      range: player.range,
      pierce: Boolean(player.hasPierce),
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
      // Let active explosions finish animating naturally during the end-of-round pause
      for (let i = this.explosions.length - 1; i >= 0; i -= 1) {
        this.explosions[i].remainingMs -= dtMs;
        if (this.explosions[i].remainingMs <= 0) {
          this.explosions.splice(i, 1);
        }
      }
      this.intermissionRemainingMs = Math.max(0, this.intermissionRemainingMs - dtMs);
      if (this.intermissionRemainingMs <= 0) {
        if (this.currentSet >= this.totalSets) {
          this.status = 'finished';
          events.push({ type: 'match_end', leaderboard: this.getLeaderboard() });
        } else {
          this.startRound(this.currentSet + 1);
        }
      }
      return { events };
    }

    if (this.status !== 'playing') {
      return { events };
    }

    // 3-2-1 round start countdown: lock movement & discard any accidental bomb inputs
    if (this.countdownMs > 0) {
      for (const [, inp] of this._inputs) {
        if (inp) inp.queuedBomb = false;
      }
      const prevDigit = Math.ceil(this.countdownMs / 800);
      this.countdownMs = Math.max(0, this.countdownMs - dtMs);
      const nextDigit = Math.ceil(this.countdownMs / 800);
      if (nextDigit !== prevDigit) {
        events.push({ type: 'countdown_tick', value: nextDigit });
      }
      return { events };
    }

    const dtSec = dtMs / 1000;

    // 0. Tick down post-shield invulnerability timers
    for (let i = 0; i < this.players.length; i += 1) {
      if (this.players[i].invulnMs > 0) {
        this.players[i].invulnMs = Math.max(0, this.players[i].invulnMs - dtMs);
      }
    }

    // 1. Process queued bomb placements & player movement (including Bomb Kick)
    for (let i = 0; i < this.players.length; i += 1) {
      const p = this.players[i];
      if (!p.alive) continue;

      const inp = this._inputs.get(p.id);
      if (!inp) continue;

      if (inp.queuedBomb) {
        inp.queuedBomb = false;
        const placed = this.placeBomb(p.id);
        if (placed) {
          events.push({ type: 'bomb_placed', playerId: p.id, x: placed.x, y: placed.y, pierce: placed.pierce });
        }
      }

      const { dx, dy, preferAxis } = inp;
      if (dx !== 0 || dy !== 0) {
        this._movePlayer(p, dx, dy, dtSec, events, true, preferAxis);
      }
    }

    // 2. Move sliding (kicked) bombs
    this._updateSlidingBombs(dtSec, events);

    // 3. Prune bomb passableBy lists once players walk off the bomb tile
    for (let i = 0; i < this.bombs.length; i += 1) {
      const b = this.bombs[i];
      if (!b.passableBy || b.passableBy.length === 0) continue;
      b.passableBy = b.passableBy.filter((pid) => {
        const pl = this.players.find((x) => x.id === pid);
        return pl && pl.alive && overlapsTile(pl.x, pl.y, Math.round(b.x), Math.round(b.y));
      });
    }

    // 4. Powerup pickups (all 6 types!)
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
        } else if (pu.type === POWERUP_TYPES.SHIELD) {
          picker.hasShield = true;
        } else if (pu.type === POWERUP_TYPES.KICK) {
          picker.canKick = true;
        } else if (pu.type === POWERUP_TYPES.PIERCE) {
          picker.hasPierce = true;
        }
        picker.score += 5;
        this.powerups.splice(i, 1);
        events.push({ type: 'pickup', playerId: picker.id, powerupType: pu.type, x: pu.x, y: pu.y });
      }
    }

    // 5. Update bomb fuses & detonate (with chain reactions)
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

    // 6. Update active explosions & check lethal / shield hits
    for (let i = this.explosions.length - 1; i >= 0; i -= 1) {
      const ex = this.explosions[i];
      ex.remainingMs -= dtMs;

      for (let j = 0; j < this.players.length; j += 1) {
        const p = this.players[j];
        if (!p.alive) continue;
        if (overlapsTile(p.x, p.y, ex.x, ex.y, PLAYER_HALF * 0.85)) {
          this._hitPlayerByExplosion(p, ex.ownerId, events);
        }
      }

      if (ex.remainingMs <= 0) {
        this.explosions.splice(i, 1);
      }
    }

    // 7. Countdown timer & Sudden Death shrinking walls (last 20s)
    this.timeRemainingMs = Math.max(0, this.timeRemainingMs - dtMs);
    if (this.timeRemainingMs <= SUDDEN_DEATH_START_SEC * 1000) {
      this.suddenDeathActive = true;
      this._suddenDeathAccumMs += dtMs;
      while (
        this._suddenDeathAccumMs >= SUDDEN_DEATH_INTERVAL_MS &&
        this.suddenDeathIndex < SUDDEN_DEATH_SPIRAL.length
      ) {
        this._suddenDeathAccumMs -= SUDDEN_DEATH_INTERVAL_MS;
        // Skip permanent hard pillars so every tick drops a real new Sudden Death tile
        while (this.suddenDeathIndex < SUDDEN_DEATH_SPIRAL.length) {
          const tile = SUDDEN_DEATH_SPIRAL[this.suddenDeathIndex];
          this.suddenDeathIndex += 1;
          if (this.getTile(tile.x, tile.y) !== TILE_TYPES.HARD) {
            this._dropSuddenDeathTile(tile.x, tile.y, events);
            break;
          }
        }
      }
    }

    // 8. Check round end conditions
    const alivePlayers = this.players.filter((p) => p.alive);
    if (alivePlayers.length <= 1 || this.timeRemainingMs <= 0) {
      this._concludeRound(alivePlayers, events);
    }

    return { events };
  }

  _tryKickBomb(player, dx, dy, events) {
    if (!player.canKick || (dx === 0 && dy === 0)) return false;
    const tx = Math.round(player.x) + dx;
    const ty = Math.round(player.y) + dy;
    const bomb = this.bombs.find(
      (b) => b.vx === 0 && b.vy === 0 && Math.round(b.x) === tx && Math.round(b.y) === ty
    );
    if (!bomb) return false;

    const nextX = tx + dx;
    const nextY = ty + dy;
    if (!this._canBombSlideInto(nextX, nextY, bomb.id)) return false;

    bomb.vx = dx;
    bomb.vy = dy;
    bomb.passableBy = [];
    events.push({
      type: 'bomb_kicked',
      playerId: player.id,
      bombId: bomb.id,
      x: bomb.x,
      y: bomb.y,
      vx: dx,
      vy: dy,
    });
    return true;
  }

  _canBombSlideInto(tx, ty, ignoreBombId) {
    if (this.getTile(tx, ty) !== TILE_TYPES.EMPTY) return false;
    if (this.bombs.some((b) => b.id !== ignoreBombId && Math.round(b.x) === tx && Math.round(b.y) === ty)) {
      return false;
    }
    if (this.players.some((p) => p.alive && overlapsTile(p.x, p.y, tx, ty, PLAYER_HALF * 0.85))) {
      return false;
    }
    return true;
  }

  _updateSlidingBombs(dtSec, events) {
    const detonateNow = [];

    for (let i = 0; i < this.bombs.length; i += 1) {
      const b = this.bombs[i];
      if (b.vx === 0 && b.vy === 0) continue;

      const stepDist = BOMB_SLIDE_SPEED * dtSec;
      const nextX = b.x + b.vx * stepDist;
      const nextY = b.y + b.vy * stepDist;

      // Check leading tile ahead of bomb center
      const leadX = b.vx > 0 ? Math.floor(nextX + 0.45 + 0.5) : b.vx < 0 ? Math.floor(nextX - 0.45 + 0.5) : Math.round(b.x);
      const leadY = b.vy > 0 ? Math.floor(nextY + 0.45 + 0.5) : b.vy < 0 ? Math.floor(nextY - 0.45 + 0.5) : Math.round(b.y);

      const curTileX = Math.round(b.x);
      const curTileY = Math.round(b.y);

      if ((leadX !== curTileX || leadY !== curTileY) && !this._canBombSlideInto(leadX, leadY, b.id)) {
        b.x = curTileX;
        b.y = curTileY;
        b.vx = 0;
        b.vy = 0;
      } else {
        b.x = nextX;
        b.y = nextY;
      }

      // If sliding bomb enters active flame, detonate immediately!
      const rx = Math.round(b.x);
      const ry = Math.round(b.y);
      if (this.explosions.some((ex) => ex.x === rx && ex.y === ry)) {
        b.x = rx;
        b.y = ry;
        b.vx = 0;
        b.vy = 0;
        detonateNow.push(b);
      }
    }

    if (detonateNow.length > 0) {
      const detonatedIds = new Set();
      for (let i = 0; i < detonateNow.length; i += 1) {
        this._detonateBomb(detonateNow[i], detonatedIds, events);
      }
    }
  }

  _isTileBlockedForPlayer(tx, ty, playerId) {
    const tile = this.getTile(tx, ty);
    if (tile !== TILE_TYPES.EMPTY) return true;
    const bomb = this.bombs.find((b) => Math.round(b.x) === tx && Math.round(b.y) === ty);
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

  /**
   * Local client-side prediction for Online Guests using exact Host movement physics.
   * Mutates only `player.x`, `player.y`, `player.dir` (no timers, bombs, or eliminations).
   */
  predictPlayerMove(playerId, { dx = 0, dy = 0, preferAxis = null } = {}, rawDtMs = 16) {
    if (this.status !== 'playing' || this.countdownMs > 0) return null;
    const player = this.players.find((p) => p.id === String(playerId));
    if (!player || !player.alive) return null;

    const dtMs = clamp(Number(rawDtMs) || 0, 0, 100);
    const cdx = clamp(Math.round(dx), -1, 1);
    const cdy = clamp(Math.round(dy), -1, 1);
    if (dtMs > 0 && (cdx !== 0 || cdy !== 0)) {
      this._movePlayer(player, cdx, cdy, dtMs / 1000, null, false, preferAxis);
    }

    return { x: player.x, y: player.y, dir: player.dir };
  }

  /**
   * Resolve a potentially diagonal input ({ dx, dy, preferAxis }) into a single
   * non-oscillating cardinal direction for both local simulation and Online Guest sync.
   */
  resolveCardinalInput(playerId, { dx = 0, dy = 0, preferAxis = null } = {}) {
    const cdx = clamp(Math.round(dx), -1, 1);
    const cdy = clamp(Math.round(dy), -1, 1);
    if (cdx === 0 || cdy === 0) return { dx: cdx, dy: cdy };
    const player = this.players.find((p) => p.id === String(playerId));
    if (!player || !player.alive) return { dx: cdx, dy: 0 };
    const { mx, my } = this._pickCardinalAxis(player, cdx, cdy, preferAxis);
    return { dx: mx, dy: my };
  }

  _pickCardinalAxis(player, dx, dy, preferAxis = null) {
    if (dx !== 0 && dy === 0) return { mx: dx, my: 0 };
    if (dy !== 0 && dx === 0) return { mx: 0, my: dy };

    const curX = Math.round(player.x);
    const curY = Math.round(player.y);

    const xOpen = !this._isTileBlockedForPlayer(curX + dx, curY, player.id);
    const yOpen = !this._isTileBlockedForPlayer(curX, curY + dy, player.id);

    // If only one axis is open, always take the open corridor!
    if (xOpen && !yOpen) return { mx: dx, my: 0 };
    if (yOpen && !xOpen) return { mx: 0, my: dy };

    // If both are open (intersection) or both blocked:
    // 1. Honor the player's most recently pressed axis (preferAxis) — NEVER oscillates!
    if (preferAxis === 'x') return { mx: dx, my: 0 };
    if (preferAxis === 'y') return { mx: 0, my: dy };

    // 2. Fallback (e.g. without preferAxis): stick to current facing axis — NEVER flips back & forth!
    if (player.dir === 'up' || player.dir === 'down') return { mx: 0, my: dy };
    return { mx: dx, my: 0 };
  }

  _findOpenCornerSlide(curX, curY, dirX, dirY, player) {
    // Check BOTH adjacent lanes when blocked so players never snag at exact tile centers
    if (dirX !== 0) {
      const candidates = [curY - 1, curY + 1]
        .map((altY) => ({ alt: altY, dist: Math.abs(player.y - altY) }))
        .filter(
          (c) =>
            c.dist <= 0.5 + CORNER_SLIDE_TOLERANCE &&
            !this._isTileBlockedForPlayer(curX, c.alt, player.id) &&
            !this._isTileBlockedForPlayer(curX + dirX, c.alt, player.id)
        )
        .sort((a, b) => a.dist - b.dist);
      return candidates[0] || null;
    }
    const candidates = [curX - 1, curX + 1]
      .map((altX) => ({ alt: altX, dist: Math.abs(player.x - altX) }))
      .filter(
        (c) =>
          c.dist <= 0.5 + CORNER_SLIDE_TOLERANCE &&
          !this._isTileBlockedForPlayer(c.alt, curY, player.id) &&
          !this._isTileBlockedForPlayer(c.alt, curY + dirY, player.id)
      )
      .sort((a, b) => a.dist - b.dist);
    return candidates[0] || null;
  }

  _movePlayer(player, rawDx, rawDy, dtSec, events = null, allowKick = true, preferAxis = null) {
    const { mx: dx, my: dy } = this._pickCardinalAxis(player, rawDx, rawDy, preferAxis);
    if (dx === 0 && dy === 0) return;

    if (dx !== 0) {
      player.dir = dx > 0 ? 'right' : 'left';
    } else {
      player.dir = dy > 0 ? 'down' : 'up';
    }

    const dist = player.speed * dtSec;
    const curTileX = Math.round(player.x);
    const curTileY = Math.round(player.y);

    if (dx !== 0) {
      const aheadBlocked = this._isTileBlockedForPlayer(curTileX + dx, curTileY, player.id);
      const movingTowardCenter = (dx > 0 && player.x < curTileX - 0.001) || (dx < 0 && player.x > curTileX + 0.001);

      if (!aheadBlocked || movingTowardCenter) {
        // Fast, silky lane auto-centering onto integer row
        const diffY = curTileY - player.y;
        if (Math.abs(diffY) <= LANE_SNAP_EPS) {
          player.y = curTileY;
        } else {
          const nudge = Math.sign(diffY) * Math.min(Math.abs(diffY), dist * 1.65);
          player.y += nudge;
        }

        // Smooth diagonal corner-glide: advance forward while finishing lane alignment
        const offY = Math.abs(player.y - curTileY);
        const forwardScale = offY <= 0.14 ? 1 : Math.max(0.55, 1 - offY * 0.7);
        let nextX = player.x + dx * dist * forwardScale;
        if (aheadBlocked) {
          nextX = dx > 0 ? Math.min(nextX, curTileX) : Math.max(nextX, curTileX);
        }

        if (offY <= 0.22 || this._canOccupy(nextX, player.y, player.id)) {
          player.x = nextX;
        } else {
          player.x = dx > 0 ? Math.min(nextX, curTileX) : Math.max(nextX, curTileX);
        }
      } else {
        if (allowKick && events) {
          this._tryKickBomb(player, dx, 0, events);
        }

        const slide = this._findOpenCornerSlide(curTileX, curTileY, dx, 0, player);
        if (slide) {
          const nudge = Math.sign(slide.alt - player.y) * Math.min(slide.dist, dist * 1.45);
          player.y += nudge;
        } else {
          player.x = curTileX;
        }
      }
      return;
    }

    if (dy !== 0) {
      const aheadBlocked = this._isTileBlockedForPlayer(curTileX, curTileY + dy, player.id);
      const movingTowardCenter = (dy > 0 && player.y < curTileY - 0.001) || (dy < 0 && player.y > curTileY + 0.001);

      if (!aheadBlocked || movingTowardCenter) {
        // Fast, silky lane auto-centering onto integer column
        const diffX = curTileX - player.x;
        if (Math.abs(diffX) <= LANE_SNAP_EPS) {
          player.x = curTileX;
        } else {
          const nudge = Math.sign(diffX) * Math.min(Math.abs(diffX), dist * 1.65);
          player.x += nudge;
        }

        const offX = Math.abs(player.x - curTileX);
        const forwardScale = offX <= 0.14 ? 1 : Math.max(0.55, 1 - offX * 0.7);
        let nextY = player.y + dy * dist * forwardScale;
        if (aheadBlocked) {
          nextY = dy > 0 ? Math.min(nextY, curTileY) : Math.max(nextY, curTileY);
        }

        if (offX <= 0.22 || this._canOccupy(player.x, nextY, player.id)) {
          player.y = nextY;
        } else {
          player.y = dy > 0 ? Math.min(nextY, curTileY) : Math.max(nextY, curTileY);
        }
      } else {
        if (allowKick && events) {
          this._tryKickBomb(player, 0, dy, events);
        }

        const slide = this._findOpenCornerSlide(curTileX, curTileY, 0, dy, player);
        if (slide) {
          const nudge = Math.sign(slide.alt - player.x) * Math.min(slide.dist, dist * 1.45);
          player.x += nudge;
        } else {
          player.y = curTileY;
        }
      }
    }
  }

  _detonateBomb(bomb, detonatedIds, events) {
    if (!bomb || detonatedIds.has(bomb.id)) return;
    detonatedIds.add(bomb.id);

    const bx = clamp(Math.round(bomb.x), 1, GRID_COLS - 2);
    const by = clamp(Math.round(bomb.y), 1, GRID_ROWS - 2);
    const isPierce = Boolean(bomb.pierce);

    const idx = this.bombs.findIndex((b) => b.id === bomb.id);
    if (idx !== -1) {
      this.bombs.splice(idx, 1);
    }
    const owner = this.players.find((p) => p.id === bomb.ownerId);
    if (owner && owner.activeBombs > 0) {
      owner.activeBombs -= 1;
    }

    events.push({
      type: 'explode',
      bombId: bomb.id,
      ownerId: bomb.ownerId,
      x: bx,
      y: by,
      range: bomb.range,
      pierce: isPierce,
    });

    const chainQueue = [];
    const addFlame = (x, y, kind) => {
      this.explosions.push({
        id: this._nextId('ex'),
        x,
        y,
        ownerId: bomb.ownerId,
        remainingMs: EXPLOSION_DURATION_MS,
        kind,
        pierce: isPierce,
      });

      const puIdx = this.powerups.findIndex((pu) => pu.x === x && pu.y === y);
      if (puIdx !== -1) {
        this.powerups.splice(puIdx, 1);
      }

      for (let i = 0; i < this.players.length; i += 1) {
        const p = this.players[i];
        if (p.alive && overlapsTile(p.x, p.y, x, y, PLAYER_HALF * 0.85)) {
          this._hitPlayerByExplosion(p, bomb.ownerId, events);
        }
      }

      const hitBomb = this.bombs.find(
        (b) => Math.round(b.x) === x && Math.round(b.y) === y && !detonatedIds.has(b.id)
      );
      if (hitBomb) {
        chainQueue.push(hitBomb);
      }
    };

    addFlame(bx, by, 'center');

    for (let d = 0; d < DIRS.length; d += 1) {
      const { dx, dy, axis } = DIRS[d];
      for (let step = 1; step <= bomb.range; step += 1) {
        const nx = bx + dx * step;
        const ny = by + dy * step;
        const tile = this.getTile(nx, ny);

        if (tile === TILE_TYPES.HARD || tile === TILE_TYPES.SUDDEN) {
          break;
        }

        if (tile === TILE_TYPES.SOFT) {
          this.grid[ny][nx] = TILE_TYPES.EMPTY;
          if (owner) owner.score += 2;
          events.push({ type: 'brick_break', x: nx, y: ny, mapId: this.mapId });
          addFlame(nx, ny, isPierce && step < bomb.range ? axis : 'end');
          if (Math.random() < POWERUP_DROP_CHANCE) {
            this.powerups.push({
              id: this._nextId('pu'),
              x: nx,
              y: ny,
              type: pickWeightedPowerupType(),
            });
          }
          if (!isPierce) {
            break;
          }
          continue;
        }

        addFlame(nx, ny, step === bomb.range ? 'end' : axis);
      }
    }

    for (let i = 0; i < chainQueue.length; i += 1) {
      this._detonateBomb(chainQueue[i], detonatedIds, events);
    }
  }

  _dropSuddenDeathTile(x, y, events) {
    this.grid[y][x] = TILE_TYPES.SUDDEN;

    const puIdx = this.powerups.findIndex((pu) => pu.x === x && pu.y === y);
    if (puIdx !== -1) this.powerups.splice(puIdx, 1);

    const bIdx = this.bombs.findIndex((b) => Math.round(b.x) === x && Math.round(b.y) === y);
    if (bIdx !== -1) {
      const removed = this.bombs.splice(bIdx, 1)[0];
      const owner = this.players.find((p) => p.id === removed.ownerId);
      if (owner && owner.activeBombs > 0) owner.activeBombs -= 1;
    }

    // Sudden Death wall crushes players regardless of Shield
    for (let i = 0; i < this.players.length; i += 1) {
      const p = this.players[i];
      if (p.alive && overlapsTile(p.x, p.y, x, y, PLAYER_HALF * 0.9)) {
        this._eliminatePlayer(p, null, events, 'sudden');
      }
    }

    events.push({ type: 'sudden_tile', x, y });
  }

  _hitPlayerByExplosion(victim, killerId, events) {
    if (!victim.alive || victim.invulnMs > 0) return;

    if (victim.hasShield) {
      victim.hasShield = false;
      victim.invulnMs = SHIELD_INVULN_MS;
      events.push({ type: 'shield_break', playerId: victim.id, x: victim.x, y: victim.y });
      return;
    }

    this._eliminatePlayer(victim, killerId, events);
  }

  _eliminatePlayer(victim, killerId, events, cause = 'bomb') {
    if (!victim.alive) return;
    victim.alive = false;
    let killerName = '';
    if (cause === 'sudden') {
      victim.deathReason = 'sudden';
      victim.killedByName = '';
    } else if (killerId && killerId === victim.id) {
      victim.deathReason = 'self';
      victim.killedByName = victim.name;
      killerName = victim.name;
    } else if (killerId) {
      const killer = this.players.find((p) => p.id === killerId);
      if (killer) {
        killer.kills += 1;
        killer.score += 25;
        killerName = killer.name;
      }
      victim.deathReason = 'bomb';
      victim.killedByName = killerName;
    } else {
      victim.deathReason = 'bomb';
      victim.killedByName = '';
    }
    events.push({
      type: 'kill',
      victimId: victim.id,
      victimName: victim.name,
      victimColor: victim.color,
      killerId: killerId || null,
      killedByName: killerName,
      deathReason: victim.deathReason,
      x: victim.x,
      y: victim.y,
    });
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
      this.roundWinnerId = null;
      this.roundEndReason = 'timeout_draw';
    }

    events.push({
      type: 'round_end',
      currentSet: this.currentSet,
      isFinalSet: this.currentSet >= this.totalSets,
      winnerId: this.roundWinnerId,
      reason: this.roundEndReason,
    });

    // Always pause in intermission first so final explosion & death effects read clearly
    this.status = 'intermission';
    this.intermissionRemainingMs =
      this.currentSet >= this.totalSets ? MATCH_END_DELAY_MS : INTERMISSION_DURATION_MS;
  }

  /**
   * Returns Map<"x,y", minMsUntilBlast> including piercing rays, sliding bomb trajectories, and Sudden Death.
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

    const markBombBlastAt = (bx, by, range, pierce, ms) => {
      mark(bx, by, ms);
      for (let d = 0; d < DIRS.length; d += 1) {
        const { dx, dy } = DIRS[d];
        for (let step = 1; step <= range; step += 1) {
          const nx = bx + dx * step;
          const ny = by + dy * step;
          const tile = this.getTile(nx, ny);
          if (tile === TILE_TYPES.HARD || tile === TILE_TYPES.SUDDEN) break;
          mark(nx, ny, ms);
          if (tile === TILE_TYPES.SOFT && !pierce) break;
        }
      }
    };

    for (let i = 0; i < this.bombs.length; i += 1) {
      const b = this.bombs[i];
      const ms = Math.max(1, b.fuseMs);
      const bx = Math.round(b.x);
      const by = Math.round(b.y);
      markBombBlastAt(bx, by, b.range, Boolean(b.pierce), ms);

      // Predict sliding bomb trajectory & landing spot
      if (b.vx !== 0 || b.vy !== 0) {
        let sx = bx;
        let sy = by;
        for (let s = 1; s <= 10; s += 1) {
          const nx = sx + b.vx;
          const ny = sy + b.vy;
          if (this.getTile(nx, ny) !== TILE_TYPES.EMPTY) break;
          sx = nx;
          sy = ny;
          mark(sx, sy, Math.min(ms, 450));
        }
        if (sx !== bx || sy !== by) {
          markBombBlastAt(sx, sy, b.range, Boolean(b.pierce), ms);
        }
      }
    }

    if (this.suddenDeathActive) {
      let marked = 0;
      for (let idx = this.suddenDeathIndex; idx < SUDDEN_DEATH_SPIRAL.length && marked < 2; idx += 1) {
        const t = SUDDEN_DEATH_SPIRAL[idx];
        if (this.getTile(t.x, t.y) !== TILE_TYPES.HARD) {
          marked += 1;
          mark(t.x, t.y, Math.max(100, marked * SUDDEN_DEATH_INTERVAL_MS));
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
    const theme = MAP_THEMES[this.mapId] || MAP_THEMES.meadow;
    return {
      status: this.status,
      currentSet: this.currentSet,
      totalSets: this.totalSets,
      duration: this.duration,
      mapId: this.mapId,
      mapName: theme.name,
      mapMode: this.mapMode,
      timeRemainingMs: Math.round(this.timeRemainingMs),
      countdownMs: Math.round(this.countdownMs),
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
        x: Math.round(b.x * 100) / 100,
        y: Math.round(b.y * 100) / 100,
        vx: b.vx,
        vy: b.vy,
        range: b.range,
        pierce: Boolean(b.pierce),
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
        pierce: Boolean(e.pierce),
      })),
      powerups: this.powerups.map((pu) => ({ ...pu })),
    };
  }

  _buildCompactSnapshotParts() {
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
      hasShield: Boolean(p.hasShield),
      canKick: Boolean(p.canKick),
      hasPierce: Boolean(p.hasPierce),
      invulnMs: Math.round(p.invulnMs || 0),
      deathReason: p.deathReason || '',
      killedByName: p.killedByName || '',
      wins: p.wins,
      kills: p.kills,
      score: p.score,
    }));

    const compactBombs = this.bombs.map((b) => ({
      id: b.id,
      ownerId: b.ownerId,
      x: Math.round(b.x * 100) / 100,
      y: Math.round(b.y * 100) / 100,
      vx: b.vx || 0,
      vy: b.vy || 0,
      range: b.range,
      pierce: Boolean(b.pierce),
      fuseMs: Math.round(b.fuseMs),
    }));

    const compactExplosions = this.explosions.map((e) => ({
      id: e.id,
      x: e.x,
      y: e.y,
      ownerId: e.ownerId,
      remainingMs: Math.round(e.remainingMs),
      kind: e.kind,
      pierce: Boolean(e.pierce),
    }));

    const compactPowerups = this.powerups.map((pu) => ({
      id: pu.id,
      x: pu.x,
      y: pu.y,
      type: pu.type,
    }));

    const base = {
      status: this.status,
      currentSet: this.currentSet,
      totalSets: this.totalSets,
      duration: this.duration,
      mapId: this.mapId,
      mapMode: this.mapMode,
      timeRemainingMs: Math.round(this.timeRemainingMs),
      // Reuse intermissionRemainingMs (0..10000 in Firebase rules) to carry countdownMs while status === 'playing'
      intermissionRemainingMs:
        this.status === 'playing' ? Math.round(this.countdownMs) : Math.round(this.intermissionRemainingMs),
      suddenDeathActive: Boolean(this.suddenDeathActive),
      suddenDeathIndex: this.suddenDeathIndex,
      roundWinnerId: this.roundWinnerId || '',
      roundEndReason: this.roundEndReason || '',
      grid: flatGrid,
      tickSeq: this._tickSeq,
    };

    return { base, compactPlayers, compactBombs, compactExplosions, compactPowerups };
  }

  /**
   * Raw compact snapshot for WebRTC P2P DataChannel (zero double-JSON overhead).
   */
  exportP2PSnapshot() {
    const { base, compactPlayers, compactBombs, compactExplosions, compactPowerups } =
      this._buildCompactSnapshotParts();
    return {
      ...base,
      players: compactPlayers,
      bombs: compactBombs,
      explosions: compactExplosions,
      powerups: compactPowerups,
    };
  }

  exportSnapshot() {
    const { base, compactPlayers, compactBombs, compactExplosions, compactPowerups } =
      this._buildCompactSnapshotParts();
    return {
      ...base,
      playersJson: JSON.stringify(compactPlayers),
      bombsJson: JSON.stringify(compactBombs),
      explosionsJson: JSON.stringify(compactExplosions),
      powerupsJson: JSON.stringify(compactPowerups),
    };
  }

  applySnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return this.getState();

    this.status = snapshot.status || 'playing';
    this.currentSet = Number(snapshot.currentSet) || 1;
    this.totalSets = Number(snapshot.totalSets) || 3;
    this.duration = Number(snapshot.duration) || 90;
    this.mapId = MAP_THEMES[snapshot.mapId] ? snapshot.mapId : 'meadow';
    this.mapMode = snapshot.mapMode || 'random';
    this.timeRemainingMs = Number(snapshot.timeRemainingMs) || 0;
    const rawPhaseMs = Number(snapshot.intermissionRemainingMs) || 0;
    if (this.status === 'playing') {
      this.countdownMs = rawPhaseMs;
      this.intermissionRemainingMs = 0;
    } else {
      this.countdownMs = 0;
      this.intermissionRemainingMs = rawPhaseMs;
    }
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
      const rawPlayers = Array.isArray(snapshot.players)
        ? snapshot.players
        : JSON.parse(snapshot.playersJson || '[]');
      this.players = rawPlayers.map((p) => ({
        ...p,
        hasShield: Boolean(p.hasShield),
        canKick: Boolean(p.canKick),
        hasPierce: Boolean(p.hasPierce),
        invulnMs: Number(p.invulnMs) || 0,
        deathReason: p.deathReason || '',
        killedByName: p.killedByName || '',
        botDifficulty: p.botDifficulty || null,
        rematch: Boolean(p.rematch),
      }));
    } catch {
      this.players = [];
    }

    try {
      const rawBombs = Array.isArray(snapshot.bombs)
        ? snapshot.bombs
        : JSON.parse(snapshot.bombsJson || '[]');
      this.bombs = rawBombs.map((b) => {
        const bx = Math.round(Number(b.x) || 0);
        const by = Math.round(Number(b.y) || 0);
        const passableBy = this.players
          .filter((p) => p.alive && overlapsTile(p.x, p.y, bx, by))
          .map((p) => p.id);
        return {
          ...b,
          vx: Number(b.vx) || 0,
          vy: Number(b.vy) || 0,
          pierce: Boolean(b.pierce),
          placedAt: b.placedAt || 0,
          passableBy,
        };
      });
    } catch {
      this.bombs = [];
    }

    try {
      const rawExplosions = Array.isArray(snapshot.explosions)
        ? snapshot.explosions
        : JSON.parse(snapshot.explosionsJson || '[]');
      this.explosions = rawExplosions.map((e) => ({
        ...e,
        pierce: Boolean(e.pierce),
      }));
    } catch {
      this.explosions = [];
    }

    try {
      this.powerups = Array.isArray(snapshot.powerups)
        ? snapshot.powerups.map((pu) => ({ ...pu }))
        : JSON.parse(snapshot.powerupsJson || '[]');
    } catch {
      this.powerups = [];
    }

    return this.getState();
  }
}
