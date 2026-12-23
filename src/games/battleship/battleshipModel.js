import {
  GRID_SIZE,
  ORIENTATIONS,
  CELL_STATE,
  FLEET_SHIPS,
  SHIP_BY_ID,
} from './battleshipConstants.js';

function opponentOf(role) {
  return role === 'p1' ? 'p2' : 'p1';
}

function isValidRole(role) {
  return role === 'p1' || role === 'p2';
}

function isInside(r, c) {
  return Number.isInteger(r) && Number.isInteger(c) && r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE;
}

function createEmptyGrid() {
  return Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(CELL_STATE.EMPTY));
}

function cloneShip(ship) {
  return {
    id: ship.id,
    name: ship.name,
    size: ship.size,
    r: ship.r,
    c: ship.c,
    orientation: ship.orientation,
    cells: ship.cells.map((cell) => ({ r: cell.r, c: cell.c })),
    hits: ship.hits,
    sunk: ship.sunk,
  };
}

/**
 * BattleshipModel — Pure JS 10x10 Battleship rules engine (2 players: 'p1' & 'p2').
 * Features 5 standard ships (17 cells), placement validation, bonus-turn on hit/sunk with combo tracking,
 * fleet serialization for Online sync, and deterministic shot replay.
 */
export class BattleshipModel {
  constructor() {
    this.reset();
  }

  reset() {
    this.phase = 'placing'; // 'placing' | 'playing' | 'finished'
    this.turn = 'p1';
    this.winner = null; // 'p1' | 'p2' | null
    this.endReason = null; // null | 'all_sunk' | 'surrender'
    this.fleets = {
      p1: [],
      p2: [],
    };
    this.grids = {
      p1: createEmptyGrid(), // Shots received on p1's board
      p2: createEmptyGrid(), // Shots received on p2's board
    };
    this.shots = [];
    this.combo = { p1: 0, p2: 0 };
    this.maxCombo = { p1: 0, p2: 0 };
    this.stats = {
      p1: { shots: 0, hits: 0, misses: 0, sunk: 0 },
      p2: { shots: 0, hits: 0, misses: 0, sunk: 0 },
    };
    return this.getState();
  }

  canPlaceShip(role, { shipId, r, c, orientation = ORIENTATIONS.H } = {}) {
    if (!isValidRole(role)) {
      return { valid: false, cells: [], reason: 'invalid_role' };
    }
    const spec = SHIP_BY_ID[shipId];
    if (!spec) {
      return { valid: false, cells: [], reason: 'invalid_ship' };
    }
    const dir = orientation === ORIENTATIONS.V ? ORIENTATIONS.V : ORIENTATIONS.H;
    const dr = dir === ORIENTATIONS.V ? 1 : 0;
    const dc = dir === ORIENTATIONS.H ? 1 : 0;

    const cells = [];
    let outOfBounds = false;
    for (let i = 0; i < spec.size; i += 1) {
      const nr = r + dr * i;
      const nc = c + dc * i;
      cells.push({ r: nr, c: nc });
      if (!isInside(nr, nc)) {
        outOfBounds = true;
      }
    }

    if (outOfBounds) {
      return { valid: false, cells, reason: 'out_of_bounds' };
    }

    // Check overlap against other ships (ignore previous placement of the same shipId)
    const occupied = new Set();
    const fleet = this.fleets[role];
    for (let i = 0; i < fleet.length; i += 1) {
      if (fleet[i].id === shipId) continue;
      for (let j = 0; j < fleet[i].cells.length; j += 1) {
        const cell = fleet[i].cells[j];
        occupied.add(`${cell.r},${cell.c}`);
      }
    }

    for (let i = 0; i < cells.length; i += 1) {
      if (occupied.has(`${cells[i].r},${cells[i].c}`)) {
        return { valid: false, cells, reason: 'overlap' };
      }
    }

    return { valid: true, cells, reason: '' };
  }

  placeShip(role, { shipId, r, c, orientation = ORIENTATIONS.H } = {}) {
    const check = this.canPlaceShip(role, { shipId, r, c, orientation });
    if (!check.valid) return null;

    const spec = SHIP_BY_ID[shipId];
    const dir = orientation === ORIENTATIONS.V ? ORIENTATIONS.V : ORIENTATIONS.H;
    const ship = {
      id: spec.id,
      name: spec.name,
      size: spec.size,
      r,
      c,
      orientation: dir,
      cells: check.cells.map((cell) => ({ r: cell.r, c: cell.c })),
      hits: 0,
      sunk: false,
    };

    this.fleets[role] = this.fleets[role].filter((s) => s.id !== spec.id);
    this.fleets[role].push(ship);
    return cloneShip(ship);
  }

  removeShip(role, shipId) {
    if (!isValidRole(role)) return null;
    const idx = this.fleets[role].findIndex((s) => s.id === shipId);
    if (idx === -1) return null;
    const [removed] = this.fleets[role].splice(idx, 1);
    return cloneShip(removed);
  }

  clearFleet(role) {
    if (!isValidRole(role)) return;
    this.fleets[role] = [];
  }

  randomizeFleet(role) {
    if (!isValidRole(role)) return [];
    this.clearFleet(role);

    for (let i = 0; i < FLEET_SHIPS.length; i += 1) {
      const spec = FLEET_SHIPS[i];
      let placed = null;
      for (let attempt = 0; attempt < 250; attempt += 1) {
        const orientation = Math.random() < 0.5 ? ORIENTATIONS.H : ORIENTATIONS.V;
        const maxR = orientation === ORIENTATIONS.V ? GRID_SIZE - spec.size : GRID_SIZE - 1;
        const maxC = orientation === ORIENTATIONS.H ? GRID_SIZE - spec.size : GRID_SIZE - 1;
        const r = Math.floor(Math.random() * (maxR + 1));
        const c = Math.floor(Math.random() * (maxC + 1));
        placed = this.placeShip(role, { shipId: spec.id, r, c, orientation });
        if (placed) break;
      }

      // Deterministic fallback scan if random attempts missed
      if (!placed) {
        outer:
        for (const orientation of [ORIENTATIONS.H, ORIENTATIONS.V]) {
          for (let r = 0; r < GRID_SIZE; r += 1) {
            for (let c = 0; c < GRID_SIZE; c += 1) {
              placed = this.placeShip(role, { shipId: spec.id, r, c, orientation });
              if (placed) break outer;
            }
          }
        }
      }
    }

    return this.fleets[role].map(cloneShip);
  }

  isFleetComplete(role) {
    if (!isValidRole(role)) return false;
    return this.fleets[role].length === FLEET_SHIPS.length;
  }

  setFleet(role, ships) {
    if (!isValidRole(role) || !Array.isArray(ships) || ships.length !== FLEET_SHIPS.length) {
      return false;
    }
    const backup = this.fleets[role].map(cloneShip);
    this.clearFleet(role);

    const seenIds = new Set();
    for (let i = 0; i < ships.length; i += 1) {
      const item = ships[i];
      const shipId = item?.id || item?.shipId;
      if (!shipId || seenIds.has(shipId)) {
        this.fleets[role] = backup;
        return false;
      }
      const placed = this.placeShip(role, {
        shipId,
        r: Number(item.r),
        c: Number(item.c),
        orientation: item.orientation === ORIENTATIONS.V ? ORIENTATIONS.V : ORIENTATIONS.H,
      });
      if (!placed) {
        this.fleets[role] = backup;
        return false;
      }
      seenIds.add(shipId);
    }

    if (!this.isFleetComplete(role)) {
      this.fleets[role] = backup;
      return false;
    }
    return true;
  }

  serializeFleet(role) {
    if (!isValidRole(role)) return '[]';
    const compact = this.fleets[role].map((s) => ({
      id: s.id,
      r: s.r,
      c: s.c,
      orientation: s.orientation,
    }));
    return JSON.stringify(compact);
  }

  static parseFleet(json) {
    try {
      const parsed = typeof json === 'string' ? JSON.parse(json) : json;
      if (!Array.isArray(parsed) || parsed.length !== FLEET_SHIPS.length) return null;
      const validator = new BattleshipModel();
      if (!validator.setFleet('p1', parsed)) return null;
      return validator.fleets.p1.map(cloneShip);
    } catch {
      return null;
    }
  }

  parseFleet(json) {
    return BattleshipModel.parseFleet(json);
  }

  startBattle(firstTurn = 'p1') {
    if (!this.isFleetComplete('p1') || !this.isFleetComplete('p2')) {
      return null;
    }
    this.phase = 'playing';
    this.turn = firstTurn === 'p2' ? 'p2' : 'p1';
    this.winner = null;
    this.endReason = null;
    this.grids = {
      p1: createEmptyGrid(),
      p2: createEmptyGrid(),
    };
    this.shots = [];
    this.combo = { p1: 0, p2: 0 };
    this.maxCombo = { p1: 0, p2: 0 };
    this.stats = {
      p1: { shots: 0, hits: 0, misses: 0, sunk: 0 },
      p2: { shots: 0, hits: 0, misses: 0, sunk: 0 },
    };
    ['p1', 'p2'].forEach((role) => {
      this.fleets[role].forEach((ship) => {
        ship.hits = 0;
        ship.sunk = false;
      });
    });

    return this.getState();
  }

  fireShot(attackerRole, r, c) {
    if (this.phase !== 'playing') return null;
    if (!isValidRole(attackerRole) || attackerRole !== this.turn) return null;
    if (!isInside(r, c)) return null;

    const defenderRole = opponentOf(attackerRole);
    const defenderGrid = this.grids[defenderRole];
    if (defenderGrid[r][c] !== CELL_STATE.EMPTY) {
      return null; // Already fired at this cell
    }

    this.stats[attackerRole].shots += 1;

    // Find if any ship of defender occupies (r, c)
    const hitShip = this.fleets[defenderRole].find((ship) =>
      ship.cells.some((cell) => cell.r === r && cell.c === c)
    );

    let result = CELL_STATE.MISS;
    let sunkShip = null;

    if (!hitShip) {
      defenderGrid[r][c] = CELL_STATE.MISS;
      this.stats[attackerRole].misses += 1;
      this.combo[attackerRole] = 0;
      this.turn = defenderRole;
    } else {
      hitShip.hits += 1;
      this.stats[attackerRole].hits += 1;
      this.combo[attackerRole] += 1;
      if (this.combo[attackerRole] > this.maxCombo[attackerRole]) {
        this.maxCombo[attackerRole] = this.combo[attackerRole];
      }

      if (hitShip.hits >= hitShip.size) {
        hitShip.sunk = true;
        result = CELL_STATE.SUNK;
        sunkShip = cloneShip(hitShip);
        this.stats[attackerRole].sunk += 1;
        hitShip.cells.forEach((cell) => {
          defenderGrid[cell.r][cell.c] = CELL_STATE.SUNK;
        });
      } else {
        defenderGrid[r][c] = CELL_STATE.HIT;
        result = CELL_STATE.HIT;
      }

      // Check victory (all 5 defender ships sunk)
      const remaining = this.fleets[defenderRole].filter((s) => !s.sunk).length;
      if (remaining === 0) {
        this.phase = 'finished';
        this.winner = attackerRole;
        this.endReason = 'all_sunk';
      }
      // Bonus turn: this.turn remains attackerRole!
    }

    const shotRecord = {
      r,
      c,
      attacker: attackerRole,
      defender: defenderRole,
      result,
      sunkShipId: sunkShip ? sunkShip.id : '',
    };
    this.shots.push(shotRecord);

    return {
      r,
      c,
      attacker: attackerRole,
      defender: defenderRole,
      result,
      ship: sunkShip,
      combo: this.combo[attackerRole],
      nextTurn: this.turn,
      gameOver: this.phase === 'finished',
      winner: this.winner,
      state: this.getState(),
    };
  }

  surrender(loserRole) {
    if (!isValidRole(loserRole)) return this.getState();
    this.phase = 'finished';
    this.winner = opponentOf(loserRole);
    this.endReason = 'surrender';
    return this.getState();
  }

  replayShots(shots = [], firstTurn = 'p1') {
    if (!this.startBattle(firstTurn)) return this.getState();
    if (!Array.isArray(shots)) return this.getState();

    for (let i = 0; i < shots.length; i += 1) {
      const s = shots[i];
      if (!s) continue;
      const attacker = s.attacker || this.turn;
      const res = this.fireShot(attacker, Number(s.r), Number(s.c));
      if (!res) break;
    }
    return this.getState();
  }

  getState() {
    const buildStats = (role) => {
      const st = this.stats[role];
      const accuracy = st.shots > 0 ? Math.round((st.hits / st.shots) * 100) : 0;
      return { ...st, accuracy };
    };

    const lastShot = this.shots.length > 0 ? { ...this.shots[this.shots.length - 1] } : null;

    return {
      phase: this.phase,
      turn: this.turn,
      winner: this.winner,
      endReason: this.endReason,
      fleets: {
        p1: this.fleets.p1.map(cloneShip),
        p2: this.fleets.p2.map(cloneShip),
      },
      grids: {
        p1: this.grids.p1.map((row) => row.slice()),
        p2: this.grids.p2.map((row) => row.slice()),
      },
      shots: this.shots.map((s) => ({ ...s })),
      shotCount: this.shots.length,
      remainingShips: {
        p1: this.fleets.p1.filter((s) => !s.sunk).length,
        p2: this.fleets.p2.filter((s) => !s.sunk).length,
      },
      combo: { ...this.combo },
      maxCombo: { ...this.maxCombo },
      stats: {
        p1: buildStats('p1'),
        p2: buildStats('p2'),
      },
      lastShot,
    };
  }
}
