import {
  BALL_RADIUS,
  CUP_RADIUS,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  STOP_SPEED_THRESHOLD,
  CUP_CAPTURE_SPEED,
  BOT_PROFILES,
} from './golfConstants.js';
import { evaluateMoverGeometry } from './golfCourses.js';

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function pointInRect(px, py, rect) {
  return px >= rect.x && px <= rect.x + rect.w && py >= rect.y && py <= rect.y + rect.h;
}

function bounceRect(sim, rect, rest = 0.78) {
  const cx = clamp(sim.x, rect.x, rect.x + rect.w);
  const cy = clamp(sim.y, rect.y, rect.y + rect.h);
  const dx = sim.x - cx;
  const dy = sim.y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= BALL_RADIUS * BALL_RADIUS || d2 < 1e-8) return false;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  sim.x += nx * (BALL_RADIUS - d + 0.02);
  sim.y += ny * (BALL_RADIUS - d + 0.02);
  const vn = sim.vx * nx + sim.vy * ny;
  if (vn < 0) {
    sim.vx -= (1 + rest) * vn * nx;
    sim.vy -= (1 + rest) * vn * ny;
  }
  return true;
}

function bounceSeg(sim, x1, y1, x2, y2, halfThick, rest = 0.82) {
  const sx = x2 - x1;
  const sy = y2 - y1;
  const l2 = sx * sx + sy * sy;
  if (l2 < 1e-6) return false;
  const t = clamp(((sim.x - x1) * sx + (sim.y - y1) * sy) / l2, 0, 1);
  const dx = sim.x - (x1 + t * sx);
  const dy = sim.y - (y1 + t * sy);
  const minD = BALL_RADIUS + halfThick;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minD * minD || d2 < 1e-8) return false;
  const d = Math.sqrt(d2);
  const nx = dx / d;
  const ny = dy / d;
  sim.x += nx * (minD - d + 0.02);
  sim.y += ny * (minD - d + 0.02);
  const vn = sim.vx * nx + sim.vy * ny;
  if (vn < 0) {
    sim.vx -= (1 + rest) * vn * nx;
    sim.vy -= (1 + rest) * vn * ny;
  }
  return true;
}

/**
 * Lightweight 1-ball rollout (coarse 30Hz step, max 55 steps = ~1.8s) to score a candidate shot fast (<0.1ms).
 */
function simulateCandidateShot(hole, startX, startY, vx, vy, elapsedMs) {
  const sim = { x: startX, y: startY, vx, vy, portalCd: 0 };
  const dt = 0.032;
  let minCupDist = Math.hypot(startX - hole.cup.x, startY - hole.cup.y);
  let simTime = elapsedMs;

  for (let i = 0; i < 55; i += 1) {
    simTime += dt * 1000;
    if (sim.portalCd > 0) sim.portalCd -= dt * 1000;

    sim.x += sim.vx * dt;
    sim.y += sim.vy * dt;

    const inSand = (hole.sand || []).some((r) => pointInRect(sim.x, sim.y, r));
    const damp = Math.exp(-(inSand ? 5.8 : 1.55) * dt);
    sim.vx *= damp;
    sim.vy *= damp;

    for (let b = 0; b < (hole.boosts || []).length; b += 1) {
      const pad = hole.boosts[b];
      if (pointInRect(sim.x, sim.y, pad)) {
        sim.vx += pad.vx * 4.5 * dt;
        sim.vy += pad.vy * 4.5 * dt;
      }
    }

    if (sim.portalCd <= 0 && (hole.portals || []).length > 0) {
      for (let pt = 0; pt < hole.portals.length; pt += 1) {
        const portal = hole.portals[pt];
        const r = portal.r || 21;
        if (Math.hypot(sim.x - portal.ax, sim.y - portal.ay) <= r) {
          sim.x = portal.bx;
          sim.y = portal.by;
          sim.portalCd = 450;
          break;
        } else if (Math.hypot(sim.x - portal.bx, sim.y - portal.by) <= r) {
          sim.x = portal.ax;
          sim.y = portal.ay;
          sim.portalCd = 450;
          break;
        }
      }
    }

    if ((hole.water || []).some((r) => pointInRect(sim.x, sim.y, r))) {
      return { score: 99999, holed: false }; // Avoid water hazard
    }

    // Bounds
    const b = hole.bounds;
    if (sim.x < b.x + BALL_RADIUS) { sim.x = b.x + BALL_RADIUS; sim.vx = Math.abs(sim.vx) * 0.78; }
    else if (sim.x > b.x + b.w - BALL_RADIUS) { sim.x = b.x + b.w - BALL_RADIUS; sim.vx = -Math.abs(sim.vx) * 0.78; }
    if (sim.y < b.y + BALL_RADIUS) { sim.y = b.y + BALL_RADIUS; sim.vy = Math.abs(sim.vy) * 0.78; }
    else if (sim.y > b.y + b.h - BALL_RADIUS) { sim.y = b.y + b.h - BALL_RADIUS; sim.vy = -Math.abs(sim.vy) * 0.78; }

    for (let w = 0; w < (hole.walls || []).length; w += 1) bounceRect(sim, hole.walls[w]);
    for (let sg = 0; sg < (hole.segments || []).length; sg += 1) {
      const seg = hole.segments[sg];
      bounceSeg(sim, seg.x1, seg.y1, seg.x2, seg.y2, 2);
    }
    for (let m = 0; m < (hole.movers || []).length; m += 1) {
      const mg = evaluateMoverGeometry(hole.movers[m], simTime);
      if (mg.type === 'slider') bounceRect(sim, mg, 0.85);
      else if (mg.type === 'spinner') bounceSeg(sim, mg.x1, mg.y1, mg.x2, mg.y2, mg.thickness / 2, 0.85);
    }

    const cupDist = Math.hypot(sim.x - hole.cup.x, sim.y - hole.cup.y);
    if (cupDist < minCupDist) minCupDist = cupDist;
    const sp = Math.hypot(sim.vx, sim.vy);

    if (cupDist <= CUP_RADIUS && sp <= CUP_CAPTURE_SPEED) {
      return { score: -1000 + i, holed: true }; // Direct sink!
    }
    if (sp < STOP_SPEED_THRESHOLD) break;
  }

  const endDist = Math.hypot(sim.x - hole.cup.x, sim.y - hole.cup.y);
  const inSandEnd = (hole.sand || []).some((r) => pointInRect(sim.x, sim.y, r)) ? 45 : 0;
  return { score: endDist + minCupDist * 0.15 + inSandEnd, holed: false };
}

/**
 * Choose next Mini Golf shot `{ vx, vy }` for `playerId` at difficulty 'easy' | 'medium' | 'hard'.
 * Tests direct shots, bank shots, and portal entries in <4ms without blocking the UI.
 */
export function chooseGolfShot(model, playerId, difficulty = 'medium') {
  if (!model || !model.canShoot(playerId)) return null;
  const player = model.players.find((p) => p.id === String(playerId));
  if (!player) return null;

  const hole = model.getCurrentHole();
  const profile = BOT_PROFILES[difficulty] || BOT_PROFILES.medium;

  const dxCup = hole.cup.x - player.x;
  const dyCup = hole.cup.y - player.y;
  const distCup = Math.hypot(dxCup, dyCup);
  const directAngle = Math.atan2(dyCup, dxCup);

  const candidates = [];
  const pushCandidate = (angle, speed) => {
    const clamped = clamp(speed, MIN_SHOT_SPEED, MAX_SHOT_SPEED);
    candidates.push({ vx: Math.cos(angle) * clamped, vy: Math.sin(angle) * clamped });
  };

  // 1. Direct shots at tuned speeds
  const idealSpeed = clamp(distCup * 1.95 + 55, MIN_SHOT_SPEED + 25, MAX_SHOT_SPEED);
  pushCandidate(directAngle, idealSpeed);
  pushCandidate(directAngle, idealSpeed * 0.78);
  pushCandidate(directAngle, idealSpeed * 1.18);

  // 2. Bank shot angles (fan around direct line + wall mirrors)
  const fanOffsets = [-0.22, 0.22, -0.45, 0.45, -0.78, 0.78, -1.15, 1.15, Math.PI * 0.5, -Math.PI * 0.5];
  for (let i = 0; i < fanOffsets.length && candidates.length < profile.sampleCount; i += 1) {
    pushCandidate(directAngle + fanOffsets[i], Math.min(MAX_SHOT_SPEED, idealSpeed * 1.05));
    if (candidates.length < profile.sampleCount) {
      pushCandidate(directAngle + fanOffsets[i], MAX_SHOT_SPEED * 0.82);
    }
  }

  // 3. Portal shortcuts if hole has portals
  for (let pt = 0; pt < (hole.portals || []).length; pt += 1) {
    const portal = hole.portals[pt];
    const angA = Math.atan2(portal.ay - player.y, portal.ax - player.x);
    const distA = Math.hypot(portal.ax - player.x, portal.ay - player.y);
    if (distA > 30) {
      pushCandidate(angA, clamp(distA * 2.2 + 180, 260, MAX_SHOT_SPEED));
    }
  }

  let best = candidates[0];
  let bestScore = Infinity;

  for (let i = 0; i < candidates.length; i += 1) {
    const c = candidates[i];
    const res = simulateCandidateShot(hole, player.x, player.y, c.vx, c.vy, model.elapsedMs);
    if (res.score < bestScore) {
      bestScore = res.score;
      best = c;
      if (res.holed && difficulty === 'hard') break;
    }
  }

  // Apply difficulty-scaled human-like aim & power noise
  const baseAngle = Math.atan2(best.vy, best.vx);
  const baseSpeed = Math.hypot(best.vx, best.vy);
  const finalAngle = baseAngle + (Math.random() * 2 - 1) * profile.aimNoiseRad;
  const finalSpeed = clamp(
    baseSpeed * (1 + (Math.random() * 2 - 1) * profile.powerNoise),
    MIN_SHOT_SPEED,
    MAX_SHOT_SPEED
  );

  return {
    vx: Math.round(Math.cos(finalAngle) * finalSpeed * 10) / 10,
    vy: Math.round(Math.sin(finalAngle) * finalSpeed * 10) / 10,
  };
}
