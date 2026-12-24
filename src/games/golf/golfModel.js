import {
  BALL_RADIUS,
  CUP_RADIUS,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  STOP_SPEED_THRESHOLD,
  CUP_CAPTURE_SPEED,
  PHYSICS_SUBSTEPS,
  HOLE_TIME_LIMIT_SEC,
  INTERMISSION_MS,
  MAX_STROKES_OVER_PAR,
  HARD_MAX_STROKES,
  HOLE_COUNT_OPTIONS,
  TEAM_MODES,
  TEAMS,
  getStrokeCallout,
} from './golfConstants.js';
import { getCoursesForCount, getCoursesByIds, evaluateMoverGeometry } from './golfCourses.js';

const GRASS_DAMPING = 1.55;
const GRASS_LINEAR_DRAG = 22;
const SAND_DAMPING = 5.8;
const SAND_LINEAR_DRAG = 95;
const WALL_RESTITUTION = 0.78;
const SEGMENT_RESTITUTION = 0.82;
const MOVER_RESTITUTION = 0.85;
const BALL_RESTITUTION = 0.88;
const PORTAL_COOLDOWN_MS = 450;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function pointInRect(px, py, rect) {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

function resolveCircleVsRect(ball, rect, restitution, mvx = 0, mvy = 0) {
  const closestX = clamp(ball.x, rect.x, rect.x + rect.w);
  const closestY = clamp(ball.y, rect.y, rect.y + rect.h);
  let dx = ball.x - closestX;
  let dy = ball.y - closestY;
  let distSq = dx * dx + dy * dy;

  if (distSq >= BALL_RADIUS * BALL_RADIUS) return false;

  let nx = 0;
  let ny = 0;
  let overlap = 0;

  if (distSq < 1e-8) {
    // Ball center inside rect — push out along shallowest axis
    const leftPen = Math.abs(ball.x - rect.x);
    const rightPen = Math.abs(rect.x + rect.w - ball.x);
    const topPen = Math.abs(ball.y - rect.y);
    const botPen = Math.abs(rect.y + rect.h - ball.y);
    const minPen = Math.min(leftPen, rightPen, topPen, botPen);
    if (minPen === leftPen) { nx = -1; ny = 0; overlap = leftPen + BALL_RADIUS; }
    else if (minPen === rightPen) { nx = 1; ny = 0; overlap = rightPen + BALL_RADIUS; }
    else if (minPen === topPen) { nx = 0; ny = -1; overlap = topPen + BALL_RADIUS; }
    else { nx = 0; ny = 1; overlap = botPen + BALL_RADIUS; }
  } else {
    const dist = Math.sqrt(distSq);
    nx = dx / dist;
    ny = dy / dist;
    overlap = BALL_RADIUS - dist;
  }

  ball.x += nx * (overlap + 0.02);
  ball.y += ny * (overlap + 0.02);

  const rvx = ball.vx - mvx;
  const rvy = ball.vy - mvy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;
  }
  return true;
}

function resolveCircleVsSegment(ball, x1, y1, x2, y2, halfThick, restitution, tipVx = 0, tipVy = 0) {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const lenSq = sx * sx + sy * sy;
  if (lenSq < 1e-6) return false;

  const t = clamp(((ball.x - x1) * sx + (ball.y - y1) * sy) / lenSq, 0, 1);
  const px = x1 + t * sx;
  const py = y1 + t * sy;
  const dx = ball.x - px;
  const dy = ball.y - py;
  const minDist = BALL_RADIUS + halfThick;
  const distSq = dx * dx + dy * dy;

  if (distSq >= minDist * minDist) return false;

  let nx = 0;
  let ny = 0;
  let overlap = 0;

  if (distSq < 1e-8) {
    const len = Math.sqrt(lenSq);
    nx = -sy / len;
    ny = sx / len;
    overlap = minDist;
  } else {
    const dist = Math.sqrt(distSq);
    nx = dx / dist;
    ny = dy / dist;
    overlap = minDist - dist;
  }

  ball.x += nx * (overlap + 0.02);
  ball.y += ny * (overlap + 0.02);

  const rvx = ball.vx - tipVx;
  const rvy = ball.vy - tipVy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    const impulse = -(1 + restitution) * vn;
    ball.vx += impulse * nx;
    ball.vy += impulse * ny;
  }
  return true;
}

function resolveBounds(ball, bounds) {
  let bounced = false;
  const minX = bounds.x + BALL_RADIUS;
  const maxX = bounds.x + bounds.w - BALL_RADIUS;
  const minY = bounds.y + BALL_RADIUS;
  const maxY = bounds.y + bounds.h - BALL_RADIUS;

  if (ball.x < minX) {
    ball.x = minX;
    if (ball.vx < 0) ball.vx = -ball.vx * WALL_RESTITUTION;
    bounced = true;
  } else if (ball.x > maxX) {
    ball.x = maxX;
    if (ball.vx > 0) ball.vx = -ball.vx * WALL_RESTITUTION;
    bounced = true;
  }

  if (ball.y < minY) {
    ball.y = minY;
    if (ball.vy < 0) ball.vy = -ball.vy * WALL_RESTITUTION;
    bounced = true;
  } else if (ball.y > maxY) {
    ball.y = maxY;
    if (ball.vy > 0) ball.vy = -ball.vy * WALL_RESTITUTION;
    bounced = true;
  }

  return bounced;
}

/**
 * Pure helper for UI slingshot dotted aim line with up to 1 wall/segment/mover bounce.
 */
export function predictAimPath(hole, startX, startY, vx, vy, elapsedMs = 0) {
  if (!hole) return { points: [], bounced: false, bouncePoint: null };

  const speed = Math.hypot(vx, vy);
  if (speed < MIN_SHOT_SPEED * 0.5) {
    return { points: [{ x: startX, y: startY }], bounced: false, bouncePoint: null };
  }

  const clampedScale = speed > MAX_SHOT_SPEED ? MAX_SHOT_SPEED / speed : 1;
  const sim = { x: startX, y: startY, vx: vx * clampedScale, vy: vy * clampedScale };
  const movers = (hole.movers || []).map((m) => evaluateMoverGeometry(m, elapsedMs));

  const points = [{ x: startX, y: startY }];
  let bounced = false;
  let bouncePoint = null;
  let totalDist = 0;
  const maxPreviewDist = clamp(speed * 0.42, 70, 320);
  const dt = 0.008;

  for (let step = 0; step < 90; step += 1) {
    const prevX = sim.x;
    const prevY = sim.y;
    sim.x += sim.vx * dt;
    sim.y += sim.vy * dt;

    let hit = resolveBounds(sim, hole.bounds);
    for (let i = 0; i < (hole.walls || []).length; i += 1) {
      if (resolveCircleVsRect(sim, hole.walls[i], WALL_RESTITUTION)) hit = true;
    }
    for (let i = 0; i < (hole.segments || []).length; i += 1) {
      const seg = hole.segments[i];
      if (resolveCircleVsSegment(sim, seg.x1, seg.y1, seg.x2, seg.y2, 2, SEGMENT_RESTITUTION)) hit = true;
    }
    for (let i = 0; i < movers.length; i += 1) {
      const mg = movers[i];
      if (mg.type === 'slider') {
        if (resolveCircleVsRect(sim, mg, MOVER_RESTITUTION)) hit = true;
      } else if (mg.type === 'spinner') {
        if (resolveCircleVsSegment(sim, mg.x1, mg.y1, mg.x2, mg.y2, mg.thickness / 2, MOVER_RESTITUTION)) hit = true;
      }
    }

    totalDist += Math.hypot(sim.x - prevX, sim.y - prevY);
    if (hit) {
      if (!bounced) {
        bounced = true;
        bouncePoint = { x: Math.round(sim.x * 10) / 10, y: Math.round(sim.y * 10) / 10 };
        points.push(bouncePoint);
      } else {
        points.push({ x: Math.round(sim.x * 10) / 10, y: Math.round(sim.y * 10) / 10 });
        break;
      }
    } else if (step % 3 === 0) {
      points.push({ x: Math.round(sim.x * 10) / 10, y: Math.round(sim.y * 10) / 10 });
    }

    if (totalDist >= maxPreviewDist) break;
  }

  return { points, bounced, bouncePoint };
}

/**
 * GolfModel — Authoritative 2D Mini Golf physics & match state engine (2–6 players, Solo / 2v2 / 3v3).
 */
export class GolfModel {
  constructor() {
    this.status = 'waiting'; // 'waiting' | 'playing' | 'intermission' | 'finished'
    this.teamMode = TEAM_MODES.SOLO;
    this.collision = true;
    this.holeCount = 6;
    this.courses = getCoursesForCount(6);
    this.holeIndex = 0;
    this.elapsedMs = 0;
    this.timeRemainingMs = HOLE_TIME_LIMIT_SEC * 1000;
    this.intermissionRemainingMs = 0;
    this.players = [];
    this.tickSeq = 0;
  }

  getCurrentHole() {
    return this.courses[this.holeIndex] || this.courses[0];
  }

  getMaxStrokesForHole(hole = this.getCurrentHole()) {
    return Math.min(HARD_MAX_STROKES, (hole?.par || 3) + MAX_STROKES_OVER_PAR);
  }

  initMatch({ players = [], teamMode = TEAM_MODES.SOLO, holeCount = 6, collision = true, courseIds = null } = {}) {
    this.teamMode = Object.values(TEAM_MODES).includes(teamMode) ? teamMode : TEAM_MODES.SOLO;
    this.holeCount = HOLE_COUNT_OPTIONS.includes(holeCount) ? holeCount : 6;
    this.collision = Boolean(collision);
    this.courses = courseIds
      ? getCoursesByIds(courseIds)
      : getCoursesForCount(this.holeCount, { randomize: true });
    this.holeCount = this.courses.length;
    this.holeIndex = 0;
    this.tickSeq = 0;

    this.players = players.slice(0, 6).map((p, idx) => ({
      id: String(p.id),
      name: p.name || `Người chơi ${idx + 1}`,
      color: p.color || 'red',
      team: this.teamMode === TEAM_MODES.SOLO
        ? TEAMS.SOLO
        : (p.team === TEAMS.BLUE ? TEAMS.BLUE : TEAMS.RED),
      isBot: Boolean(p.isBot),
      botDifficulty: p.isBot ? (p.botDifficulty || 'medium') : null,
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      isStopped: true,
      holed: false,
      strokes: 0,
      totalStrokes: 0,
      holeScores: Array(this.holeCount).fill(null),
      lastSafeX: 0,
      lastSafeY: 0,
      lastCallout: null,
      portalCooldownMs: 0,
      _boostEventCooldownMs: 0,
    }));

    this.startHole(0);
    return this.getState();
  }

  startHole(index = this.holeIndex) {
    this.holeIndex = clamp(index, 0, this.courses.length - 1);
    const hole = this.getCurrentHole();
    this.status = 'playing';
    this.elapsedMs = 0;
    this.timeRemainingMs = HOLE_TIME_LIMIT_SEC * 1000;
    this.intermissionRemainingMs = 0;

    this.players.forEach((p) => {
      p.x = hole.tee.x;
      p.y = hole.tee.y;
      p.vx = 0;
      p.vy = 0;
      p.isStopped = true;
      p.holed = false;
      p.strokes = 0;
      p.lastSafeX = hole.tee.x;
      p.lastSafeY = hole.tee.y;
      p.lastCallout = null;
      p.portalCooldownMs = 0;
      p._boostEventCooldownMs = 0;
    });

    return this.getState();
  }

  canShoot(playerId) {
    if (this.status !== 'playing') return false;
    const p = this.players.find((pl) => pl.id === String(playerId));
    return Boolean(p && !p.holed && p.isStopped);
  }

  shootBall(playerId, vx, vy) {
    if (this.status !== 'playing') return null;
    const p = this.players.find((pl) => pl.id === String(playerId));
    if (!p || p.holed || !p.isStopped) return null;

    const rawSpeed = Math.hypot(vx, vy);
    if (!Number.isFinite(rawSpeed) || rawSpeed < MIN_SHOT_SPEED * 0.5) return null;

    const clampedSpeed = clamp(rawSpeed, MIN_SHOT_SPEED, MAX_SHOT_SPEED);
    const scale = clampedSpeed / rawSpeed;

    p.lastSafeX = p.x;
    p.lastSafeY = p.y;
    p.vx = vx * scale;
    p.vy = vy * scale;
    p.isStopped = false;
    p.strokes += 1;

    return {
      type: 'shot',
      playerId: p.id,
      vx: p.vx,
      vy: p.vy,
      strokes: p.strokes,
      x: p.x,
      y: p.y,
    };
  }

  step(rawDtMs) {
    const dtMs = clamp(Number(rawDtMs) || 0, 0, 100);
    const events = [];
    if (dtMs <= 0) return { events };

    this.tickSeq += 1;

    if (this.status === 'intermission') {
      this.intermissionRemainingMs = Math.max(0, this.intermissionRemainingMs - dtMs);
      if (this.intermissionRemainingMs <= 0) {
        this.startHole(this.holeIndex + 1);
      }
      return { events };
    }

    if (this.status !== 'playing') {
      return { events };
    }

    const hole = this.getCurrentHole();
    const maxStrokes = this.getMaxStrokesForHole(hole);
    const subDtMs = dtMs / PHYSICS_SUBSTEPS;
    const subDtSec = subDtMs / 1000;
    const bouncedPlayers = new Set();
    const ballHitPairs = new Set();

    for (let s = 0; s < PHYSICS_SUBSTEPS; s += 1) {
      this.elapsedMs += subDtMs;
      const moverGeoms = (hole.movers || []).map((m) => evaluateMoverGeometry(m, this.elapsedMs));

      // 1. Step each ball
      for (let i = 0; i < this.players.length; i += 1) {
        const p = this.players[i];
        if (p.holed) continue;

        if (p.portalCooldownMs > 0) p.portalCooldownMs = Math.max(0, p.portalCooldownMs - subDtMs);
        if (p._boostEventCooldownMs > 0) p._boostEventCooldownMs = Math.max(0, p._boostEventCooldownMs - subDtMs);

        // Even a stopped ball can be nudged by a moving obstacle if overlapping
        if (!p.isStopped) {
          p.x += p.vx * subDtSec;
          p.y += p.vy * subDtSec;
        }

        // Surface friction (sand vs grass)
        const inSand = (hole.sand || []).some((rect) => pointInRect(p.x, p.y, rect));
        if (!p.isStopped) {
          const damp = inSand ? SAND_DAMPING : GRASS_DAMPING;
          const linear = inSand ? SAND_LINEAR_DRAG : GRASS_LINEAR_DRAG;
          const factor = Math.exp(-damp * subDtSec);
          p.vx *= factor;
          p.vy *= factor;
          const sp = Math.hypot(p.vx, p.vy);
          if (sp > 0) {
            const nextSp = Math.max(0, sp - linear * subDtSec);
            p.vx = (p.vx / sp) * nextSp;
            p.vy = (p.vy / sp) * nextSp;
          }
        }

        // Boost strips
        for (let b = 0; b < (hole.boosts || []).length; b += 1) {
          const pad = hole.boosts[b];
          if (pointInRect(p.x, p.y, pad)) {
            p.vx += pad.vx * 4.5 * subDtSec;
            p.vy += pad.vy * 4.5 * subDtSec;
            const sp = Math.hypot(p.vx, p.vy);
            const maxBoostSp = MAX_SHOT_SPEED * 1.15;
            if (sp > maxBoostSp) {
              p.vx = (p.vx / sp) * maxBoostSp;
              p.vy = (p.vy / sp) * maxBoostSp;
            }
            p.isStopped = false;
            if (p._boostEventCooldownMs <= 0) {
              p._boostEventCooldownMs = 260;
              events.push({ type: 'boost', playerId: p.id, x: p.x, y: p.y });
            }
          }
        }

        // Portals (paired A <-> B, preserves velocity!)
        if (p.portalCooldownMs <= 0 && (hole.portals || []).length > 0) {
          for (let pt = 0; pt < hole.portals.length; pt += 1) {
            const portal = hole.portals[pt];
            const r = portal.r || 21;
            const dA = Math.hypot(p.x - portal.ax, p.y - portal.ay);
            const dB = Math.hypot(p.x - portal.bx, p.y - portal.by);
            if (dA <= r) {
              p.x = portal.bx;
              p.y = portal.by;
              p.portalCooldownMs = PORTAL_COOLDOWN_MS;
              events.push({ type: 'portal', playerId: p.id, fromX: portal.ax, fromY: portal.ay, x: p.x, y: p.y, color: portal.color });
              break;
            } else if (dB <= r) {
              p.x = portal.ax;
              p.y = portal.ay;
              p.portalCooldownMs = PORTAL_COOLDOWN_MS;
              events.push({ type: 'portal', playerId: p.id, fromX: portal.bx, fromY: portal.by, x: p.x, y: p.y, color: portal.color });
              break;
            }
          }
        }

        // Water hazard (+1 stroke & reset to lastSafe)
        const inWater = (hole.water || []).some((rect) => pointInRect(p.x, p.y, rect));
        if (inWater) {
          const splashX = p.x;
          const splashY = p.y;
          p.strokes = Math.min(maxStrokes, p.strokes + 1);
          p.x = p.lastSafeX;
          p.y = p.lastSafeY;
          p.vx = 0;
          p.vy = 0;
          p.isStopped = true;
          events.push({ type: 'water', playerId: p.id, x: splashX, y: splashY, strokes: p.strokes });
          if (p.strokes >= maxStrokes) {
            this._finishPlayerHole(p, hole, maxStrokes, events, true);
          }
          continue;
        }

        // Collisions: bounds, static walls, angled segments, dynamic movers
        let bounced = resolveBounds(p, hole.bounds);
        for (let w = 0; w < (hole.walls || []).length; w += 1) {
          if (resolveCircleVsRect(p, hole.walls[w], WALL_RESTITUTION)) bounced = true;
        }
        for (let sg = 0; sg < (hole.segments || []).length; sg += 1) {
          const seg = hole.segments[sg];
          if (resolveCircleVsSegment(p, seg.x1, seg.y1, seg.x2, seg.y2, 2, SEGMENT_RESTITUTION)) bounced = true;
        }
        for (let m = 0; m < moverGeoms.length; m += 1) {
          const mg = moverGeoms[m];
          if (mg.type === 'slider') {
            if (resolveCircleVsRect(p, mg, MOVER_RESTITUTION, mg.vx, mg.vy)) {
              bounced = true;
              if (Math.hypot(p.vx, p.vy) >= STOP_SPEED_THRESHOLD) p.isStopped = false;
            }
          } else if (mg.type === 'spinner') {
            // Compute tangential velocity of spinner at contact point
            const rx = p.x - mg.cx;
            const ry = p.y - mg.cy;
            const omega = mg.angularSpeed * 1000;
            const tipVx = -omega * ry;
            const tipVy = omega * rx;
            if (resolveCircleVsSegment(p, mg.x1, mg.y1, mg.x2, mg.y2, mg.thickness / 2, MOVER_RESTITUTION, tipVx, tipVy)) {
              bounced = true;
              if (Math.hypot(p.vx, p.vy) >= STOP_SPEED_THRESHOLD) p.isStopped = false;
            }
          }
        }

        if (bounced && !bouncedPlayers.has(p.id)) {
          const sp = Math.hypot(p.vx, p.vy);
          if (sp > 35) {
            bouncedPlayers.add(p.id);
            events.push({ type: 'bounce', playerId: p.id, x: p.x, y: p.y, speed: Math.round(sp) });
          }
        }

        // Cup gravity lip & capture
        const distToCup = Math.hypot(p.x - hole.cup.x, p.y - hole.cup.y);
        const speed = Math.hypot(p.vx, p.vy);
        if (distToCup <= CUP_RADIUS + 4 && speed <= CUP_CAPTURE_SPEED * 1.15 && distToCup > 0.5) {
          const pull = 280 * subDtSec;
          p.vx += ((hole.cup.x - p.x) / distToCup) * pull;
          p.vy += ((hole.cup.y - p.y) / distToCup) * pull;
        }
        if (distToCup <= CUP_RADIUS && speed <= CUP_CAPTURE_SPEED) {
          this._finishPlayerHole(p, hole, Math.max(1, p.strokes), events, false);
          continue;
        }

        // Stop threshold check
        if (!p.isStopped && Math.hypot(p.vx, p.vy) < STOP_SPEED_THRESHOLD) {
          p.vx = 0;
          p.vy = 0;
          p.isStopped = true;
          if (p.strokes >= maxStrokes) {
            this._finishPlayerHole(p, hole, maxStrokes, events, true);
          }
        }
      }

      // 2. Ball-to-ball elastic collision (when enabled & both balls off tee)
      if (this.collision && this.players.length > 1) {
        this._resolveBallCollisions(events, ballHitPairs);
      }
    }

    // 3. Hole countdown timer & hole completion
    this.timeRemainingMs = Math.max(0, this.timeRemainingMs - dtMs);
    if (this.timeRemainingMs <= 0) {
      for (let i = 0; i < this.players.length; i += 1) {
        if (!this.players[i].holed) {
          this._finishPlayerHole(this.players[i], hole, maxStrokes, events, true);
        }
      }
    }

    if (this.players.length > 0 && this.players.every((p) => p.holed)) {
      this._concludeHole(events);
    }

    return { events };
  }

  _resolveBallCollisions(events, ballHitPairs) {
    const minDist = BALL_RADIUS * 2;
    const minDistSq = minDist * minDist;

    for (let i = 0; i < this.players.length; i += 1) {
      const a = this.players[i];
      if (a.holed || a.strokes <= 0) continue;

      for (let j = i + 1; j < this.players.length; j += 1) {
        const b = this.players[j];
        if (b.holed || b.strokes <= 0) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDistSq || distSq < 1e-8) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = (minDist - dist) * 0.5 + 0.02;

        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const vn = rvx * nx + rvy * ny;
        if (vn < 0) {
          const impulse = -(1 + BALL_RESTITUTION) * vn * 0.5;
          a.vx -= impulse * nx;
          a.vy -= impulse * ny;
          b.vx += impulse * nx;
          b.vy += impulse * ny;
          if (Math.hypot(a.vx, a.vy) >= STOP_SPEED_THRESHOLD) a.isStopped = false;
          if (Math.hypot(b.vx, b.vy) >= STOP_SPEED_THRESHOLD) b.isStopped = false;
          const pairKey = `${a.id}|${b.id}`;
          if (!ballHitPairs.has(pairKey) && Math.abs(vn) > 25) {
            ballHitPairs.add(pairKey);
            events.push({ type: 'ball_hit', aId: a.id, bId: b.id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
          }
        }
      }
    }
  }

  _finishPlayerHole(player, hole, finalStrokes, events, capped) {
    if (player.holed) return;
    player.holed = true;
    player.isStopped = true;
    player.vx = 0;
    player.vy = 0;
    if (!capped) {
      player.x = hole.cup.x;
      player.y = hole.cup.y;
    }
    player.strokes = finalStrokes;
    player.holeScores[this.holeIndex] = finalStrokes;
    player.totalStrokes = player.holeScores.reduce((sum, s) => sum + (s || 0), 0);
    const callout = capped
      ? { label: `TỐI ĐA (${finalStrokes})`, tier: 'over' }
      : getStrokeCallout(finalStrokes, hole.par);
    player.lastCallout = callout;

    events.push({
      type: 'holed',
      playerId: player.id,
      strokes: finalStrokes,
      par: hole.par,
      callout,
      capped,
      x: hole.cup.x,
      y: hole.cup.y,
    });
  }

  _concludeHole(events) {
    events.push({
      type: 'hole_end',
      holeIndex: this.holeIndex,
      holeCount: this.holeCount,
    });

    if (this.holeIndex + 1 >= this.holeCount) {
      this.status = 'finished';
      this.intermissionRemainingMs = 0;
      events.push({
        type: 'match_end',
        scorecard: this.getScorecard(),
      });
    } else {
      this.status = 'intermission';
      this.intermissionRemainingMs = INTERMISSION_MS;
    }
  }

  getScorecard() {
    const holes = this.courses.map((c) => ({ id: c.id, name: c.name, par: c.par }));
    const completedPar = this.courses.reduce((sum, c, idx) => {
      const anyScored = this.players.some((p) => p.holeScores[idx] !== null);
      return sum + (anyScored ? c.par : 0);
    }, 0);

    const rankedPlayers = this.players
      .map((p) => {
        const total = p.holeScores.reduce((sum, s) => sum + (s || 0), 0);
        return {
          id: p.id,
          name: p.name,
          color: p.color,
          team: p.team,
          isBot: p.isBot,
          holeScores: p.holeScores.slice(),
          totalStrokes: total,
          diffToPar: total - completedPar,
        };
      })
      .sort((a, b) => {
        if (a.totalStrokes !== b.totalStrokes) return a.totalStrokes - b.totalStrokes;
        return a.name.localeCompare(b.name);
      })
      .map((p, idx) => ({ ...p, rank: idx + 1 }));

    const buildTeamSummary = (teamId) => {
      const members = rankedPlayers.filter((p) => p.team === teamId);
      const totalStrokes = members.reduce((sum, m) => sum + m.totalStrokes, 0);
      const teamPar = completedPar * members.length;
      return {
        totalStrokes,
        diffToPar: totalStrokes - teamPar,
        members,
      };
    };

    const red = buildTeamSummary(TEAMS.RED);
    const blue = buildTeamSummary(TEAMS.BLUE);
    let winnerTeam = null;
    if (this.teamMode !== TEAM_MODES.SOLO) {
      if (red.totalStrokes < blue.totalStrokes) winnerTeam = TEAMS.RED;
      else if (blue.totalStrokes < red.totalStrokes) winnerTeam = TEAMS.BLUE;
      else winnerTeam = 'draw';
    }

    return {
      teamMode: this.teamMode,
      holeCount: this.holeCount,
      holes,
      players: rankedPlayers,
      teams: {
        red,
        blue,
        winnerTeam,
      },
    };
  }

  getState() {
    const hole = this.getCurrentHole();
    return {
      status: this.status,
      teamMode: this.teamMode,
      collision: this.collision,
      holeIndex: this.holeIndex,
      holeCount: this.holeCount,
      hole,
      elapsedMs: Math.round(this.elapsedMs),
      timeRemainingMs: Math.round(this.timeRemainingMs),
      intermissionRemainingMs: Math.round(this.intermissionRemainingMs),
      maxStrokes: this.getMaxStrokesForHole(hole),
      players: this.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        team: p.team,
        isBot: p.isBot,
        botDifficulty: p.botDifficulty,
        x: Math.round(p.x * 10) / 10,
        y: Math.round(p.y * 10) / 10,
        vx: Math.round(p.vx * 10) / 10,
        vy: Math.round(p.vy * 10) / 10,
        isStopped: p.isStopped,
        holed: p.holed,
        strokes: p.strokes,
        totalStrokes: p.totalStrokes,
        holeScores: p.holeScores.slice(),
        lastSafeX: p.lastSafeX,
        lastSafeY: p.lastSafeY,
        lastCallout: p.lastCallout,
        portalCooldownMs: Math.round(p.portalCooldownMs),
      })),
      tickSeq: this.tickSeq,
    };
  }

  exportSnapshot() {
    const compactPlayers = this.players.map((p) => ({
      id: p.id,
      name: p.name,
      color: p.color,
      team: p.team,
      isBot: p.isBot,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      vx: Math.round(p.vx * 10) / 10,
      vy: Math.round(p.vy * 10) / 10,
      isStopped: p.isStopped,
      holed: p.holed,
      strokes: p.strokes,
      totalStrokes: p.totalStrokes,
      holeScores: p.holeScores,
      lastCallout: p.lastCallout,
    }));

    return {
      status: this.status,
      teamMode: this.teamMode,
      collision: Boolean(this.collision),
      holeIndex: this.holeIndex,
      holeCount: this.holeCount,
      courseIds: this.courses.map((c) => c.id).join(','),
      elapsedMs: Math.round(this.elapsedMs),
      timeRemainingMs: Math.round(this.timeRemainingMs),
      intermissionRemainingMs: Math.round(this.intermissionRemainingMs),
      playersJson: JSON.stringify(compactPlayers),
      tickSeq: this.tickSeq,
    };
  }

  applySnapshot(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return this.getState();

    this.status = snapshot.status || 'playing';
    this.teamMode = Object.values(TEAM_MODES).includes(snapshot.teamMode) ? snapshot.teamMode : TEAM_MODES.SOLO;
    this.collision = Boolean(snapshot.collision);
    const nextHoleCount = HOLE_COUNT_OPTIONS.includes(Number(snapshot.holeCount)) ? Number(snapshot.holeCount) : 6;
    const curIds = this.courses.map((c) => c.id).join(',');
    if (snapshot.courseIds && snapshot.courseIds !== curIds) {
      this.courses = getCoursesByIds(snapshot.courseIds);
      this.holeCount = this.courses.length;
    } else if (!snapshot.courseIds && (nextHoleCount !== this.holeCount || this.courses.length !== nextHoleCount)) {
      this.holeCount = nextHoleCount;
      this.courses = getCoursesForCount(nextHoleCount, { randomize: false });
    }
    this.holeIndex = clamp(Number(snapshot.holeIndex) || 0, 0, this.courses.length - 1);
    this.elapsedMs = Number(snapshot.elapsedMs) || 0;
    this.timeRemainingMs = Number(snapshot.timeRemainingMs) || 0;
    this.intermissionRemainingMs = Number(snapshot.intermissionRemainingMs) || 0;
    this.tickSeq = Number(snapshot.tickSeq) || 0;

    try {
      this.players = JSON.parse(snapshot.playersJson || '[]').map((p) => ({
        ...p,
        botDifficulty: p.botDifficulty || null,
        holeScores: Array.isArray(p.holeScores) ? p.holeScores : Array(this.holeCount).fill(null),
        lastSafeX: p.x,
        lastSafeY: p.y,
        lastCallout: p.lastCallout || null,
        portalCooldownMs: 0,
        _boostEventCooldownMs: 0,
      }));
    } catch {
      this.players = [];
    }

    return this.getState();
  }
}
