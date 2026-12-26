import {
  WORLD_W,
  WORLD_H,
  TOTAL_LEVELS,
  PLAYER_W,
  PLAYER_H,
  MOVE_SPEED,
  JUMP_VEL,
  GRAVITY,
  MAX_FALL_SPEED,
  SPRING_VEL,
  BOX_SPEED,
  COYOTE_MS,
  JUMP_BUFFER_MS,
  CRUMBLE_BREAK_MS,
  CRUMBLE_RESPAWN_MS,
  RESET_DELAY_MS,
  LEVEL_CLEAR_DELAY_MS,
} from './parkConstants.js';
import { getParkLevel } from './parkLevels.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

/**
 * ParkModel — Fixed-timestep 60Hz co-op puzzle platformer physics (Pico Park style, 2–6 players).
 * Core mechanics: Player Stacking + Carry Velocity, Numbered Push Boxes, Hold/Toggle Buttons,
 * Gates/Bridges/Elevators/Retractable Spikes, Springs, Crumble Floors, Conveyors, Key + Shared Door.
 */
export class ParkModel {
  constructor() {
    this.status = 'waiting'; // 'waiting' | 'playing' | 'resetting' | 'level_clear' | 'finished'
    this.levelIndex = 0;
    this.elapsedTotalMs = 0;
    this.totalResets = 0;
    this.tickSeq = 0;
    this._stateTimerMs = 0;
    this._inputs = new Map();

    this.players = [];
    this.boxes = [];
    this.buttons = [];
    this.gates = [];
    this.bridges = [];
    this.elevators = [];
    this.crumbles = [];
    this.spikes = [];
    this.linkStates = {};
    this.key = { x: 0, y: 0, holderId: null, used: false };
    this.door = { x: 0, y: 0, w: 42, h: 56, open: false };
  }

  getCurrentLevel() {
    return getParkLevel(this.levelIndex);
  }

  initMatch({ players = [], startLevel = 0 } = {}) {
    this.elapsedTotalMs = 0;
    this.totalResets = 0;
    this.tickSeq = 0;
    this._inputs.clear();

    this.players = players.slice(0, 6).map((p, idx) => ({
      id: String(p.id),
      name: p.name || `Mèo ${idx + 1}`,
      color: p.color || 'red',
      x: 60,
      y: 440,
      vx: 0,
      vy: 0,
      w: PLAYER_W,
      h: PLAYER_H,
      facing: 1,
      onGround: false,
      enteredDoor: false,
      coyoteMs: 0,
      jumpBufferMs: 0,
      prevJump: false,
      standingOnId: null,
    }));

    this.loadLevel(startLevel);
    return this.getState();
  }

  loadLevel(index = this.levelIndex) {
    this.levelIndex = clamp(Math.floor(index) || 0, 0, TOTAL_LEVELS - 1);
    const lvl = this.getCurrentLevel();
    this.status = 'playing';
    this._stateTimerMs = 0;
    this._inputs.clear();

    // Place 2–6 players evenly inside spawnArea (guaranteed no overlap)
    const count = Math.max(1, this.players.length);
    const span = Math.max(0, (lvl.spawnArea.w || 180) - PLAYER_W);
    const step = count > 1 ? Math.min(34, span / (count - 1)) : 0;
    this.players.forEach((p, idx) => {
      p.x = lvl.spawnArea.x + idx * step;
      p.y = lvl.spawnArea.y - PLAYER_H;
      p.vx = 0;
      p.vy = 0;
      p.facing = 1;
      p.onGround = true;
      p.enteredDoor = false;
      p.coyoteMs = COYOTE_MS;
      p.jumpBufferMs = 0;
      p.prevJump = false;
      p.standingOnId = null;
    });

    this.boxes = lvl.boxes.map((b) => ({
      id: b.id,
      x: b.x,
      y: b.y,
      w: b.w,
      h: b.h,
      req: b.req || 2,
      effectiveReq: Math.min(b.req || 2, count),
      pushers: 0,
      vx: 0,
      vy: 0,
    }));

    this.buttons = lvl.buttons.map((b) => ({
      ...b,
      pressed: false,
      active: false,
    }));

    this.gates = lvl.gates.map((g) => ({
      ...g,
      open: Boolean(g.invert),
    }));

    this.bridges = lvl.bridges.map((b) => ({
      ...b,
      active: Boolean(b.invert),
    }));

    this.elevators = lvl.elevators.map((e) => ({
      ...e,
      baseX: e.x,
      baseY: e.y,
      active: false,
      stepDx: 0,
      stepDy: 0,
    }));

    this.crumbles = lvl.crumbles.map((c) => ({
      ...c,
      state: 'solid', // 'solid' | 'shaking' | 'gone'
      timerMs: 0,
    }));

    this.spikes = lvl.spikes.map((s) => ({
      ...s,
      active: true,
    }));

    this.linkStates = {};
    this.key = { x: lvl.key.x, y: lvl.key.y, holderId: null, used: false };
    this.door = { ...lvl.door, open: false };

    return this.getState();
  }

  setPlayerInput(playerId, { left = false, right = false, jump = false } = {}) {
    this._inputs.set(String(playerId), {
      left: Boolean(left),
      right: Boolean(right),
      jump: Boolean(jump),
    });
  }

  requestReset() {
    if (this.status !== 'playing') return false;
    this.status = 'resetting';
    this._stateTimerMs = RESET_DELAY_MS;
    this.totalResets += 1;
    return true;
  }

  _getStaticSolids(lvl) {
    const list = [];
    for (let i = 0; i < lvl.solids.length; i += 1) list.push(lvl.solids[i]);
    for (let i = 0; i < lvl.conveyors.length; i += 1) list.push(lvl.conveyors[i]);
    for (let i = 0; i < this.gates.length; i += 1) {
      if (!this.gates[i].open) list.push(this.gates[i]);
    }
    for (let i = 0; i < this.bridges.length; i += 1) {
      if (this.bridges[i].active) list.push(this.bridges[i]);
    }
    for (let i = 0; i < this.crumbles.length; i += 1) {
      if (this.crumbles[i].state !== 'gone') list.push(this.crumbles[i]);
    }
    for (let i = 0; i < this.elevators.length; i += 1) {
      list.push(this.elevators[i]);
    }
    return list;
  }

  step(rawDtMs) {
    const dtMs = clamp(Number(rawDtMs) || 0, 0, 50);
    const events = [];
    if (dtMs <= 0) return { events };

    this.tickSeq += 1;

    if (this.status === 'resetting') {
      this._stateTimerMs -= dtMs;
      if (this._stateTimerMs <= 0) {
        this.loadLevel(this.levelIndex);
      }
      return { events };
    }

    if (this.status === 'level_clear') {
      this._stateTimerMs -= dtMs;
      if (this._stateTimerMs <= 0) {
        this.loadLevel(this.levelIndex + 1);
      }
      return { events };
    }

    if (this.status !== 'playing') {
      return { events };
    }

    const dtSec = dtMs / 1000;
    this.elapsedTotalMs += dtMs;
    const lvl = this.getCurrentLevel();
    const activePlayers = this.players.filter((p) => !p.enteredDoor);

    // 1. Update crumble floor timers
    for (let i = 0; i < this.crumbles.length; i += 1) {
      const cr = this.crumbles[i];
      if (cr.state === 'shaking') {
        cr.timerMs -= dtMs;
        if (cr.timerMs <= 0) {
          cr.state = 'gone';
          cr.timerMs = CRUMBLE_RESPAWN_MS;
        }
      } else if (cr.state === 'gone') {
        cr.timerMs -= dtMs;
        if (cr.timerMs <= 0) {
          const blocked = activePlayers.some((p) => rectsOverlap(p, cr));
          if (!blocked) {
            cr.state = 'solid';
            cr.timerMs = 0;
          }
        }
      }
    }

    // 2. Move elevators and carry riders (players & boxes)
    for (let i = 0; i < this.elevators.length; i += 1) {
      const el = this.elevators[i];
      const prevX = el.x;
      const prevY = el.y;
      const targetX = el.active ? el.baseX + (el.dx || 0) : el.baseX;
      const targetY = el.active ? el.baseY + (el.dy || 0) : el.baseY;
      const spd = (el.speed || 120) * dtSec;

      const ddx = targetX - el.x;
      const ddy = targetY - el.y;
      const dist = Math.hypot(ddx, ddy);
      if (dist <= spd) {
        el.x = targetX;
        el.y = targetY;
      } else if (dist > 0) {
        el.x += (ddx / dist) * spd;
        el.y += (ddy / dist) * spd;
      }
      el.stepDx = el.x - prevX;
      el.stepDy = el.y - prevY;

      if (el.stepDx !== 0 || el.stepDy !== 0) {
        const prevRect = { x: prevX, y: prevY - 2, w: el.w, h: 4 };
        for (let j = 0; j < activePlayers.length; j += 1) {
          const p = activePlayers[j];
          const feet = { x: p.x + 2, y: p.y + p.h - 2, w: p.w - 4, h: 4 };
          if (rectsOverlap(feet, prevRect)) {
            p.x += el.stepDx;
            p.y += el.stepDy;
          }
        }
        for (let j = 0; j < this.boxes.length; j += 1) {
          const b = this.boxes[j];
          const feet = { x: b.x + 2, y: b.y + b.h - 2, w: b.w - 4, h: 4 };
          if (rectsOverlap(feet, prevRect)) {
            b.x += el.stepDx;
            b.y += el.stepDy;
          }
        }
      }
    }

    const solids = this._getStaticSolids(lvl);

    // 3. Detect standing-on relationships for Player Stacking carry velocity
    for (let i = 0; i < activePlayers.length; i += 1) {
      const p = activePlayers[i];
      p.standingOnId = null;
      for (let j = 0; j < activePlayers.length; j += 1) {
        if (i === j) continue;
        const other = activePlayers[j];
        if (
          Math.abs(p.y + p.h - other.y) <= 2.5 &&
          p.x + p.w > other.x + 2 &&
          p.x < other.x + other.w - 2
        ) {
          p.standingOnId = other.id;
          break;
        }
      }
    }

    // 4. Read player inputs, conveyor boost, coyote & jump buffer
    for (let i = 0; i < activePlayers.length; i += 1) {
      const p = activePlayers[i];
      const inp = this._inputs.get(p.id) || { left: false, right: false, jump: false };
      const moveDir = (inp.right ? 1 : 0) - (inp.left ? 1 : 0);
      if (moveDir !== 0) p.facing = moveDir;

      // Conveyor surface velocity
      let convVx = 0;
      for (let c = 0; c < lvl.conveyors.length; c += 1) {
        const cv = lvl.conveyors[c];
        if (
          Math.abs(p.y + p.h - cv.y) <= 2.5 &&
          p.x + p.w > cv.x &&
          p.x < cv.x + cv.w
        ) {
          convVx = cv.speed || 0;
          break;
        }
      }

      p.vx = moveDir * MOVE_SPEED + convVx;

      if (p.onGround) p.coyoteMs = COYOTE_MS;
      else p.coyoteMs = Math.max(0, p.coyoteMs - dtMs);

      if (inp.jump && !p.prevJump) p.jumpBufferMs = JUMP_BUFFER_MS;
      else p.jumpBufferMs = Math.max(0, p.jumpBufferMs - dtMs);
      p.prevJump = inp.jump;

      if (p.jumpBufferMs > 0 && p.coyoteMs > 0) {
        p.vy = JUMP_VEL;
        p.onGround = false;
        p.coyoteMs = 0;
        p.jumpBufferMs = 0;
        p.standingOnId = null;
        events.push({ type: 'jump', playerId: p.id, x: p.x + p.w / 2, y: p.y + p.h });
      }
    }

    // 5. Push Boxes (count pushers including chain-pushing, move boxes, carry riders on boxes)
    const aliveCount = Math.max(1, activePlayers.length);
    for (let i = 0; i < this.boxes.length; i += 1) {
      const box = this.boxes[i];
      box.effectiveReq = Math.min(box.req, aliveCount);

      const rightPushers = this._countPushers(box, 1, activePlayers);
      const leftPushers = this._countPushers(box, -1, activePlayers);

      let pushDir = 0;
      let pusherCount = 0;
      if (rightPushers > leftPushers) {
        pushDir = 1;
        pusherCount = rightPushers;
      } else if (leftPushers > rightPushers) {
        pushDir = -1;
        pusherCount = leftPushers;
      }
      box.pushers = pusherCount;

      // Conveyor under box
      let boxConvVx = 0;
      for (let c = 0; c < lvl.conveyors.length; c += 1) {
        const cv = lvl.conveyors[c];
        if (Math.abs(box.y + box.h - cv.y) <= 2.5 && box.x + box.w > cv.x && box.x < cv.x + cv.w) {
          boxConvVx = cv.speed * 0.55;
          break;
        }
      }

      const prevX = box.x;
      const moveVx = (pusherCount >= box.effectiveReq ? pushDir * BOX_SPEED : 0) + boxConvVx;
      box.vx = moveVx;
      if (moveVx !== 0) {
        box.x += moveVx * dtSec;
        for (let s = 0; s < solids.length; s += 1) {
          if (rectsOverlap(box, solids[s])) {
            box.x = moveVx > 0 ? solids[s].x - box.w : solids[s].x + solids[s].w;
          }
        }
        for (let ob = 0; ob < this.boxes.length; ob += 1) {
          if (ob === i) continue;
          if (rectsOverlap(box, this.boxes[ob])) {
            box.x = moveVx > 0 ? this.boxes[ob].x - box.w : this.boxes[ob].x + this.boxes[ob].w;
          }
        }
        const boxDx = box.x - prevX;
        if (boxDx !== 0) {
          // Carry players standing on top of this box
          for (let j = 0; j < activePlayers.length; j += 1) {
            const p = activePlayers[j];
            if (Math.abs(p.y + p.h - box.y) <= 2.5 && p.x + p.w > prevX + 1 && p.x < prevX + box.w - 1) {
              p.x += boxDx;
            }
          }
        }
      }

      // Box gravity
      box.vy = Math.min(MAX_FALL_SPEED, box.vy + GRAVITY * dtSec);
      box.y += box.vy * dtSec;
      for (let s = 0; s < solids.length; s += 1) {
        if (rectsOverlap(box, solids[s])) {
          if (box.vy >= 0) {
            box.y = solids[s].y - box.h;
            box.vy = 0;
          } else {
            box.y = solids[s].y + solids[s].h;
            box.vy = 0;
          }
        }
      }
      for (let ob = 0; ob < this.boxes.length; ob += 1) {
        if (ob === i) continue;
        if (rectsOverlap(box, this.boxes[ob])) {
          if (box.vy >= 0) {
            box.y = this.boxes[ob].y - box.h;
            box.vy = 0;
          }
        }
      }
    }

    // 6. Horizontal player motion (bottom-to-top with recursive carry velocity!)
    const bottomUp = activePlayers.slice().sort((a, b) => b.y - a.y);
    const actualDxById = new Map();

    for (let i = 0; i < bottomUp.length; i += 1) {
      const p = bottomUp[i];
      const prevX = p.x;
      const carryDx = p.standingOnId ? (actualDxById.get(p.standingOnId) || 0) : 0;
      const totalDx = p.vx * dtSec + carryDx;
      p.x += totalDx;

      for (let s = 0; s < solids.length; s += 1) {
        if (rectsOverlap(p, solids[s])) {
          p.x = totalDx >= 0 ? solids[s].x - p.w : solids[s].x + solids[s].w;
        }
      }
      for (let b = 0; b < this.boxes.length; b += 1) {
        if (rectsOverlap(p, this.boxes[b])) {
          p.x = totalDx >= 0 ? this.boxes[b].x - p.w : this.boxes[b].x + this.boxes[b].w;
        }
      }
      actualDxById.set(p.id, p.x - prevX);
    }

    // Horizontal player-vs-player separation (solid bodies, no passing through teammates!)
    for (let pass = 0; pass < 2; pass += 1) {
      for (let i = 0; i < activePlayers.length; i += 1) {
        for (let j = i + 1; j < activePlayers.length; j += 1) {
          const a = activePlayers[i];
          const b = activePlayers[j];
          // Skip if clearly stacked vertically
          if (Math.abs(a.y + a.h - b.y) <= 2.5 || Math.abs(b.y + b.h - a.y) <= 2.5) continue;
          if (!rectsOverlap(a, b)) continue;
          const overlapX = Math.min(a.x + a.w - b.x, b.x + b.w - a.x);
          const overlapY = Math.min(a.y + a.h - b.y, b.y + b.h - a.y);
          if (overlapX < overlapY) {
            const half = overlapX * 0.5;
            if (a.x < b.x) {
              a.x -= half;
              b.x += half;
            } else {
              a.x += half;
              b.x -= half;
            }
            // Clamp against solids & boxes
            this._clampPlayerHorizontal(a, solids);
            this._clampPlayerHorizontal(b, solids);
          }
        }
      }
    }

    // 7. Vertical player motion & stacking resolution (bottom-to-top so towers stand rock-solid!)
    for (let i = 0; i < bottomUp.length; i += 1) {
      const p = bottomUp[i];
      p.onGround = false;
      p.vy = Math.min(MAX_FALL_SPEED, p.vy + GRAVITY * dtSec);
      const prevBottom = p.y + p.h;
      p.y += p.vy * dtSec;

      for (let s = 0; s < solids.length; s += 1) {
        if (rectsOverlap(p, solids[s])) {
          if (p.vy >= 0) {
            p.y = solids[s].y - p.h;
            p.vy = 0;
            p.onGround = true;
          } else {
            p.y = solids[s].y + solids[s].h;
            p.vy = 0;
          }
        }
      }

      for (let b = 0; b < this.boxes.length; b += 1) {
        if (rectsOverlap(p, this.boxes[b])) {
          if (p.vy >= 0) {
            p.y = this.boxes[b].y - p.h;
            p.vy = 0;
            p.onGround = true;
          } else {
            p.y = this.boxes[b].y + this.boxes[b].h;
            p.vy = 0;
          }
        }
      }

      // Player-on-player vertical stacking
      for (let j = 0; j < bottomUp.length; j += 1) {
        if (i === j) continue;
        const other = bottomUp[j];
        if (!rectsOverlap(p, other)) continue;
        if (p.vy >= 0 && prevBottom <= other.y + 10) {
          p.y = other.y - p.h;
          p.vy = 0;
          p.onGround = true;
          p.standingOnId = other.id;
        } else if (p.vy < 0 && p.y >= other.y + other.h - 10) {
          p.y = other.y + other.h;
          p.vy = 0;
        }
      }

      // Trigger crumble floor shake when standing on it
      if (p.onGround) {
        for (let c = 0; c < this.crumbles.length; c += 1) {
          const cr = this.crumbles[c];
          if (
            cr.state === 'solid' &&
            Math.abs(p.y + p.h - cr.y) <= 2.5 &&
            p.x + p.w > cr.x + 1 &&
            p.x < cr.x + cr.w - 1
          ) {
            cr.state = 'shaking';
            cr.timerMs = CRUMBLE_BREAK_MS;
          }
        }
      }
    }

    // 8. Springs
    for (let i = 0; i < activePlayers.length; i += 1) {
      const p = activePlayers[i];
      for (let s = 0; s < lvl.springs.length; s += 1) {
        const sp = lvl.springs[s];
        if (rectsOverlap(p, sp) && p.vy >= -80) {
          p.vy = sp.vel || SPRING_VEL;
          p.onGround = false;
          p.standingOnId = null;
          events.push({ type: 'spring', playerId: p.id, x: sp.x + sp.w / 2, y: sp.y });
        }
      }
    }

    // 9. Buttons -> linkStates -> gates, bridges, elevators, spikes
    const linkBtnCount = {};
    const linkActiveCount = {};
    for (let i = 0; i < this.buttons.length; i += 1) {
      const btn = this.buttons[i];
      const wasPressed = btn.pressed;
      const sensor = { x: btn.x - 2, y: btn.y - 4, w: btn.w + 4, h: btn.h + 4 };
      const pressed =
        activePlayers.some((p) => rectsOverlap(p, sensor)) ||
        this.boxes.some((b) => rectsOverlap(b, sensor));
      btn.pressed = pressed;

      if (btn.mode === 'toggle') {
        if (pressed && !wasPressed) {
          btn.active = !btn.active;
          events.push({ type: 'button', linkId: btn.linkId, active: btn.active, x: btn.x + btn.w / 2, y: btn.y });
        }
      } else {
        if (pressed !== btn.active) {
          btn.active = pressed;
          events.push({ type: 'button', linkId: btn.linkId, active: btn.active, x: btn.x + btn.w / 2, y: btn.y });
        }
      }

      linkBtnCount[btn.linkId] = (linkBtnCount[btn.linkId] || 0) + 1;
      if (btn.active) {
        linkActiveCount[btn.linkId] = (linkActiveCount[btn.linkId] || 0) + 1;
      }
    }

    this.linkStates = {};
    Object.keys(linkBtnCount).forEach((linkId) => {
      this.linkStates[linkId] = (linkActiveCount[linkId] || 0) === linkBtnCount[linkId];
    });

    this.gates.forEach((g) => {
      const on = Boolean(this.linkStates[g.linkId]);
      g.open = g.invert ? !on : on;
    });
    this.bridges.forEach((b) => {
      const on = Boolean(this.linkStates[b.linkId]);
      b.active = b.invert ? !on : on;
    });
    this.elevators.forEach((e) => {
      e.active = Boolean(this.linkStates[e.linkId]);
    });
    this.spikes.forEach((s) => {
      s.active = s.linkId ? !this.linkStates[s.linkId] : true;
    });

    // 10. Hazards (spikes & falling off screen -> 0.4s level reset!)
    for (let i = 0; i < activePlayers.length; i += 1) {
      const p = activePlayers[i];
      if (p.y > WORLD_H + 35) {
        this._triggerReset(events, 'fall');
        return { events };
      }
      for (let s = 0; s < this.spikes.length; s += 1) {
        const sp = this.spikes[s];
        if (!sp.active) continue;
        const hitbox = { x: sp.x + 3, y: sp.y + 4, w: Math.max(2, sp.w - 6), h: Math.max(2, sp.h - 4) };
        if (rectsOverlap(p, hitbox)) {
          this._triggerReset(events, 'spike');
          return { events };
        }
      }
    }

    // 11. Key pickup, floating follow, door unlock & 100% players enter door
    if (!this.key.used) {
      if (!this.key.holderId) {
        const keyRect = { x: this.key.x - 14, y: this.key.y - 14, w: 28, h: 28 };
        const picker = activePlayers.find((p) => rectsOverlap(p, keyRect));
        if (picker) {
          this.key.holderId = picker.id;
          events.push({ type: 'key', playerId: picker.id, x: this.key.x, y: this.key.y });
        }
      }
      if (this.key.holderId) {
        const holder = activePlayers.find((p) => p.id === this.key.holderId);
        if (holder) {
          const targetX = holder.x + holder.w / 2 - holder.facing * 20;
          const targetY = holder.y - 8;
          this.key.x += (targetX - this.key.x) * Math.min(1, dtSec * 12);
          this.key.y += (targetY - this.key.y) * Math.min(1, dtSec * 12);

          if (!this.door.open && rectsOverlap(holder, this.door)) {
            this.key.used = true;
            this.door.open = true;
            events.push({ type: 'door_open', playerId: holder.id, x: this.door.x + this.door.w / 2, y: this.door.y });
          }
        }
      }
    }

    if (this.door.open) {
      for (let i = 0; i < activePlayers.length; i += 1) {
        const p = activePlayers[i];
        if (rectsOverlap(p, this.door)) {
          p.enteredDoor = true;
          p.vx = 0;
          p.vy = 0;
          events.push({ type: 'player_enter', playerId: p.id, x: this.door.x + this.door.w / 2, y: this.door.y + this.door.h / 2 });
        }
      }

      if (this.players.length > 0 && this.players.every((p) => p.enteredDoor)) {
        if (this.levelIndex + 1 >= TOTAL_LEVELS) {
          this.status = 'finished';
          events.push({
            type: 'match_clear',
            elapsedTotalMs: Math.round(this.elapsedTotalMs),
            totalResets: this.totalResets,
          });
        } else {
          this.status = 'level_clear';
          this._stateTimerMs = LEVEL_CLEAR_DELAY_MS;
          events.push({ type: 'level_clear', levelIndex: this.levelIndex });
        }
      }
    }

    return { events };
  }

  _countPushers(box, dir, activePlayers) {
    // Find players pushing directly against box face, then propagate chain-pushers behind them
    const pushing = new Set();
    let added = true;

    while (added) {
      added = false;
      for (let i = 0; i < activePlayers.length; i += 1) {
        const p = activePlayers[i];
        if (pushing.has(p.id)) continue;
        const inp = this._inputs.get(p.id);
        if (!inp) continue;
        if (dir === 1 && !inp.right) continue;
        if (dir === -1 && !inp.left) continue;

        // Vertical overlap with box
        if (p.y + p.h <= box.y + 4 || p.y >= box.y + box.h - 4) continue;

        // Check direct contact with box
        const touchesBox = dir === 1
          ? (p.x + p.w >= box.x - 4 && p.x + p.w <= box.x + 8)
          : (p.x <= box.x + box.w + 4 && p.x >= box.x + box.w - 8);

        if (touchesBox) {
          pushing.add(p.id);
          added = true;
          continue;
        }

        // Check chain contact with a player already pushing this box
        for (const otherId of pushing) {
          const other = activePlayers.find((pl) => pl.id === otherId);
          if (!other) continue;
          const touchesChain = dir === 1
            ? (p.x + p.w >= other.x - 4 && p.x + p.w <= other.x + 6)
            : (p.x <= other.x + other.w + 4 && p.x >= other.x + other.w - 6);
          if (touchesChain && Math.abs(p.y - other.y) < 16) {
            pushing.add(p.id);
            added = true;
            break;
          }
        }
      }
    }

    return pushing.size;
  }

  _clampPlayerHorizontal(p, solids) {
    for (let s = 0; s < solids.length; s += 1) {
      if (rectsOverlap(p, solids[s])) {
        const leftPen = p.x + p.w - solids[s].x;
        const rightPen = solids[s].x + solids[s].w - p.x;
        p.x += leftPen < rightPen ? -leftPen : rightPen;
      }
    }
    for (let b = 0; b < this.boxes.length; b += 1) {
      if (rectsOverlap(p, this.boxes[b])) {
        const leftPen = p.x + p.w - this.boxes[b].x;
        const rightPen = this.boxes[b].x + this.boxes[b].w - p.x;
        p.x += leftPen < rightPen ? -leftPen : rightPen;
      }
    }
  }

  _triggerReset(events, reason) {
    this.status = 'resetting';
    this._stateTimerMs = RESET_DELAY_MS;
    this.totalResets += 1;
    events.push({ type: 'reset', reason, levelIndex: this.levelIndex });
  }

  getState() {
    const level = this.getCurrentLevel();
    const enteredCount = this.players.filter((p) => p.enteredDoor).length;

    return {
      status: this.status,
      levelIndex: this.levelIndex,
      totalLevels: TOTAL_LEVELS,
      level,
      elapsedTotalMs: Math.round(this.elapsedTotalMs),
      totalResets: this.totalResets,
      linkStates: { ...this.linkStates },
      key: { ...this.key, x: Math.round(this.key.x), y: Math.round(this.key.y) },
      door: {
        ...this.door,
        enteredCount,
        totalPlayers: this.players.length,
      },
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        vx: Math.round(p.vx),
        vy: Math.round(p.vy),
        w: p.w,
        h: p.h,
        facing: p.facing,
        onGround: p.onGround,
        enteredDoor: p.enteredDoor,
      })),
      boxes: this.boxes.map((b) => ({
        id: b.id,
        x: Math.round(b.x * 10) / 10,
        y: Math.round(b.y * 10) / 10,
        w: b.w,
        h: b.h,
        req: b.req,
        effectiveReq: b.effectiveReq,
        pushers: b.pushers,
      })),
      buttons: this.buttons.map((b) => ({ ...b })),
      gates: this.gates.map((g) => ({ ...g })),
      bridges: this.bridges.map((b) => ({ ...b })),
      elevators: this.elevators.map((e) => ({
        id: e.id,
        x: Math.round(e.x * 10) / 10,
        y: Math.round(e.y * 10) / 10,
        w: e.w,
        h: e.h,
        baseX: e.baseX,
        baseY: e.baseY,
        dx: e.dx,
        dy: e.dy,
        linkId: e.linkId,
        active: e.active,
      })),
      crumbles: this.crumbles.map((c) => ({ ...c, timerMs: Math.round(c.timerMs) })),
      spikes: this.spikes.map((s) => ({ ...s })),
      tickSeq: this.tickSeq,
    };
  }

  _buildCompactState() {
    const compactPlayers = this.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      vx: Math.round(p.vx),
      vy: Math.round(p.vy),
      facing: p.facing,
      onGround: p.onGround,
      enteredDoor: p.enteredDoor,
    }));

    const dyn = {
      boxes: this.boxes.map((b) => [b.id, Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, b.effectiveReq, b.pushers]),
      buttons: this.buttons.map((b) => [b.id, b.pressed ? 1 : 0, b.active ? 1 : 0]),
      gates: this.gates.map((g) => [g.id, g.open ? 1 : 0]),
      bridges: this.bridges.map((b) => [b.id, b.active ? 1 : 0]),
      elevators: this.elevators.map((e) => [e.id, Math.round(e.x * 10) / 10, Math.round(e.y * 10) / 10, e.active ? 1 : 0]),
      crumbles: this.crumbles.map((c) => [c.id, c.state, Math.round(c.timerMs)]),
      spikes: this.spikes.map((s) => [s.id, s.active ? 1 : 0]),
      links: this.linkStates,
    };

    const key = {
      x: Math.round(this.key.x),
      y: Math.round(this.key.y),
      holderId: this.key.holderId || '',
      used: Boolean(this.key.used),
    };

    return { compactPlayers, dyn, key };
  }

  /**
   * Raw compact snapshot for WebRTC P2P DataChannel (zero double-JSON overhead).
   */
  exportP2PSnapshot() {
    const { compactPlayers, dyn, key } = this._buildCompactState();
    return {
      status: this.status,
      levelIndex: this.levelIndex,
      elapsedTotalMs: Math.round(this.elapsedTotalMs),
      totalResets: this.totalResets,
      key,
      doorOpen: Boolean(this.door.open),
      players: compactPlayers,
      dyn,
      tickSeq: this.tickSeq,
    };
  }

  exportSnapshot() {
    const { compactPlayers, dyn, key } = this._buildCompactState();
    return {
      status: this.status,
      levelIndex: this.levelIndex,
      elapsedTotalMs: Math.round(this.elapsedTotalMs),
      totalResets: this.totalResets,
      keyJson: JSON.stringify(key),
      doorOpen: Boolean(this.door.open),
      playersJson: JSON.stringify(compactPlayers),
      dynJson: JSON.stringify(dyn),
      tickSeq: this.tickSeq,
    };
  }

  applySnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return this.getState();

    const nextIdx = clamp(Number(snapshot.levelIndex) || 0, 0, TOTAL_LEVELS - 1);
    if (nextIdx !== this.levelIndex || this.gates.length !== getParkLevel(nextIdx).gates.length) {
      this.loadLevel(nextIdx);
    }

    this.status = snapshot.status || 'playing';
    this.elapsedTotalMs = Number(snapshot.elapsedTotalMs) || 0;
    this.totalResets = Number(snapshot.totalResets) || 0;
    this.door.open = Boolean(snapshot.doorOpen);
    this.tickSeq = Number(snapshot.tickSeq) || 0;

    try {
      const k = snapshot.key && typeof snapshot.key === 'object'
        ? snapshot.key
        : JSON.parse(snapshot.keyJson || '{}');
      this.key = {
        x: Number(k.x) || this.key.x,
        y: Number(k.y) || this.key.y,
        holderId: k.holderId || null,
        used: Boolean(k.used),
      };
    } catch {
      // Keep current key
    }

    try {
      const rawPlayers = Array.isArray(snapshot.players)
        ? snapshot.players
        : JSON.parse(snapshot.playersJson || '[]');
      this.players = rawPlayers.map((p) => ({
        ...p,
        w: PLAYER_W,
        h: PLAYER_H,
        coyoteMs: 0,
        jumpBufferMs: 0,
        prevJump: false,
        standingOnId: null,
      }));
    } catch {
      this.players = [];
    }

    try {
      const dyn = snapshot.dyn && typeof snapshot.dyn === 'object'
        ? snapshot.dyn
        : JSON.parse(snapshot.dynJson || '{}');
      if (Array.isArray(dyn.boxes)) {
        dyn.boxes.forEach(([id, x, y, eff, pushers]) => {
          const b = this.boxes.find((item) => item.id === id);
          if (b) { b.x = x; b.y = y; b.effectiveReq = eff; b.pushers = pushers; }
        });
      }
      if (Array.isArray(dyn.buttons)) {
        dyn.buttons.forEach(([id, pr, ac]) => {
          const b = this.buttons.find((item) => item.id === id);
          if (b) { b.pressed = Boolean(pr); b.active = Boolean(ac); }
        });
      }
      if (Array.isArray(dyn.gates)) {
        dyn.gates.forEach(([id, op]) => {
          const g = this.gates.find((item) => item.id === id);
          if (g) g.open = Boolean(op);
        });
      }
      if (Array.isArray(dyn.bridges)) {
        dyn.bridges.forEach(([id, ac]) => {
          const b = this.bridges.find((item) => item.id === id);
          if (b) b.active = Boolean(ac);
        });
      }
      if (Array.isArray(dyn.elevators)) {
        dyn.elevators.forEach(([id, x, y, ac]) => {
          const e = this.elevators.find((item) => item.id === id);
          if (e) { e.x = x; e.y = y; e.active = Boolean(ac); }
        });
      }
      if (Array.isArray(dyn.crumbles)) {
        dyn.crumbles.forEach(([id, st, t]) => {
          const c = this.crumbles.find((item) => item.id === id);
          if (c) { c.state = st; c.timerMs = t; }
        });
      }
      if (Array.isArray(dyn.spikes)) {
        dyn.spikes.forEach(([id, ac]) => {
          const s = this.spikes.find((item) => item.id === id);
          if (s) s.active = Boolean(ac);
        });
      }
      if (dyn.links && typeof dyn.links === 'object') {
        this.linkStates = dyn.links;
      }
    } catch {
      // Ignore malformed dyn
    }

    return this.getState();
  }

  /**
   * Lightweight local client-side prediction for Online Guests.
   * Advances a single local player copy against static solids, boxes, and other players
   * so keyboard/touch movement & jumps respond with 0ms local latency.
   */
  predictLocalPlayer(localP, { left = false, right = false, jump = false } = {}, rawDtMs = 16) {
    if (!localP || this.status !== 'playing' || localP.enteredDoor) return localP;
    const dtMs = clamp(Number(rawDtMs) || 16, 1, 50);
    const dtSec = dtMs / 1000;
    const lvl = this.getCurrentLevel();
    const solids = this._getStaticSolids(lvl);
    for (let i = 0; i < this.boxes.length; i += 1) {
      solids.push(this.boxes[i]);
    }
    for (let i = 0; i < this.players.length; i += 1) {
      const other = this.players[i];
      if (other.id !== localP.id && !other.enteredDoor) {
        solids.push(other);
      }
    }

    const moveDir = (right ? 1 : 0) - (left ? 1 : 0);
    if (moveDir !== 0) localP.facing = moveDir;
    localP.vx = moveDir * MOVE_SPEED;

    if (jump && localP.onGround) {
      localP.vy = JUMP_VEL;
      localP.onGround = false;
    }

    // Horizontal move & collide
    localP.x = clamp(localP.x + localP.vx * dtSec, 0, WORLD_W - localP.w);
    for (let i = 0; i < solids.length; i += 1) {
      const s = solids[i];
      if (rectsOverlap(localP, s)) {
        if (localP.vx > 0) localP.x = s.x - localP.w;
        else if (localP.vx < 0) localP.x = s.x + s.w;
      }
    }

    // Vertical gravity & collide
    localP.vy = Math.min(MAX_FALL_SPEED, (localP.vy || 0) + GRAVITY * dtSec);
    localP.y += localP.vy * dtSec;
    localP.onGround = false;
    for (let i = 0; i < solids.length; i += 1) {
      const s = solids[i];
      if (rectsOverlap(localP, s)) {
        if (localP.vy >= 0) {
          localP.y = s.y - localP.h;
          localP.vy = 0;
          localP.onGround = true;
        } else {
          localP.y = s.y + s.h;
          localP.vy = 0;
        }
      }
    }
    if (localP.y < 0) {
      localP.y = 0;
      if (localP.vy < 0) localP.vy = 0;
    }
    return localP;
  }
}
