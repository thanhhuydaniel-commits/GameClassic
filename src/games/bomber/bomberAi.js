import {
  GRID_COLS,
  GRID_ROWS,
  TILE_TYPES,
  POWERUP_META,
  BOT_PROFILES,
} from './bomberConstants.js';

const CARDINALS = [
  { dx: 1, dy: 0 },
  { dx: -1, dy: 0 },
  { dx: 0, dy: 1 },
  { dx: 0, dy: -1 },
];

const botMemory = new Map();

export function resetBomberAiMemory() {
  botMemory.clear();
}

function tileKey(x, y) {
  return `${x},${y}`;
}

function isWalkable(model, x, y, extraBombKey = null) {
  if (x <= 0 || x >= GRID_COLS - 1 || y <= 0 || y >= GRID_ROWS - 1) return false;
  if (model.getTile(x, y) !== TILE_TYPES.EMPTY) return false;
  if (extraBombKey && tileKey(x, y) === extraBombKey) return false;
  if (model.bombs.some((b) => Math.round(b.x) === x && Math.round(b.y) === y)) return false;
  return true;
}

function getHypotheticalBlastSet(model, bx, by, range, pierce = false) {
  const blast = new Set([tileKey(bx, by)]);
  for (let d = 0; d < CARDINALS.length; d += 1) {
    const { dx, dy } = CARDINALS[d];
    for (let step = 1; step <= range; step += 1) {
      const nx = bx + dx * step;
      const ny = by + dy * step;
      const tile = model.getTile(nx, ny);
      if (tile === TILE_TYPES.HARD || tile === TILE_TYPES.SUDDEN) break;
      blast.add(tileKey(nx, ny));
      if (tile === TILE_TYPES.SOFT && !pierce) break;
    }
  }
  return blast;
}

function bfsFirstStep(model, startX, startY, goalFn, { avoidDanger = null, maxDist = 14, extraBombKey = null } = {}) {
  const startKey = tileKey(startX, startY);
  if (goalFn(startX, startY, 0)) {
    return { x: startX, y: startY, dist: 0 };
  }

  const visited = new Set([startKey]);
  const queue = [{ x: startX, y: startY, firstX: null, firstY: null, dist: 0 }];
  let head = 0;

  while (head < queue.length) {
    const cur = queue[head];
    head += 1;
    if (cur.dist >= maxDist) continue;

    for (let i = 0; i < CARDINALS.length; i += 1) {
      const nx = cur.x + CARDINALS[i].dx;
      const ny = cur.y + CARDINALS[i].dy;
      const key = tileKey(nx, ny);
      if (visited.has(key)) continue;
      if (!isWalkable(model, nx, ny, extraBombKey)) continue;
      if (avoidDanger && avoidDanger.has(key)) continue;

      visited.add(key);
      const firstX = cur.firstX !== null ? cur.firstX : nx;
      const firstY = cur.firstY !== null ? cur.firstY : ny;
      const dist = cur.dist + 1;

      if (goalFn(nx, ny, dist)) {
        return { x: firstX, y: firstY, dist };
      }

      queue.push({ x: nx, y: ny, firstX, firstY, dist });
    }
  }

  return null;
}

function hasEscapeAfterBomb(model, bx, by, range, pierce, existingDanger) {
  const hypotheticalBlast = getHypotheticalBlastSet(model, bx, by, range, pierce);
  const startKey = tileKey(bx, by);
  const visited = new Set([startKey]);
  const queue = [{ x: bx, y: by, dist: 0 }];
  let head = 0;

  while (head < queue.length) {
    const cur = queue[head];
    head += 1;
    if (cur.dist >= 6) continue;

    for (let i = 0; i < CARDINALS.length; i += 1) {
      const nx = cur.x + CARDINALS[i].dx;
      const ny = cur.y + CARDINALS[i].dy;
      const key = tileKey(nx, ny);
      if (visited.has(key)) continue;
      if (!isWalkable(model, nx, ny, startKey)) continue;
      if (existingDanger.get(key) === 0) continue;

      visited.add(key);
      if (!hypotheticalBlast.has(key) && !existingDanger.has(key)) {
        return true;
      }
      queue.push({ x: nx, y: ny, dist: cur.dist + 1 });
    }
  }

  return false;
}

function stepDirectionToward(player, targetX, targetY) {
  const dx = targetX - player.x;
  const dy = targetY - player.y;
  if (Math.abs(dx) < 0.08 && Math.abs(dy) < 0.08) {
    return { dx: 0, dy: 0 };
  }
  if (Math.abs(dx) >= Math.abs(dy)) {
    return { dx: dx > 0 ? 1 : -1, dy: 0 };
  }
  return { dx: 0, dy: dy > 0 ? 1 : -1 };
}

function isAdjacentToTarget(model, x, y, player) {
  for (let i = 0; i < CARDINALS.length; i += 1) {
    const nx = x + CARDINALS[i].dx;
    const ny = y + CARDINALS[i].dy;
    if (model.getTile(nx, ny) === TILE_TYPES.SOFT) {
      return { hitEnemy: false, hitSoft: true };
    }
  }

  const enemies = model.players.filter((p) => p.alive && p.id !== player.id);
  const engageDist = player.hasPierce ? Math.min(player.range, 4) : 2;
  for (let i = 0; i < enemies.length; i += 1) {
    const e = enemies[i];
    const ex = Math.round(e.x);
    const ey = Math.round(e.y);
    if (Math.abs(ex - x) + Math.abs(ey - y) <= engageDist) {
      return { hitEnemy: true, hitSoft: false };
    }
  }

  return { hitEnemy: false, hitSoft: false };
}

/**
 * Choose input `{ dx, dy, placeBomb }` for a Bot player at difficulty 'easy' | 'medium' | 'hard'.
 * Aware of sliding bombs, piercing blast rays, Sudden Death, and prioritizes special skills.
 */
export function chooseBomberInput(model, playerId, difficulty = 'medium', nowMs = Date.now()) {
  if (!model || model.status !== 'playing') {
    return { dx: 0, dy: 0, placeBomb: false };
  }

  const player = model.players.find((p) => p.id === String(playerId));
  if (!player || !player.alive) {
    return { dx: 0, dy: 0, placeBomb: false };
  }

  const profile = BOT_PROFILES[difficulty] || BOT_PROFILES.medium;
  const tx = Math.round(player.x);
  const ty = Math.round(player.y);
  const curKey = tileKey(tx, ty);
  const dangerMap = model.getDangerMap();

  const mem = botMemory.get(player.id) || {
    nextThinkAt: 0,
    targetX: tx,
    targetY: ty,
  };

  // Priority 1: Always dodge immediately if standing in danger (including sliding bombs & piercing rays)
  const currentDangerMs = dangerMap.get(curKey);
  if (currentDangerMs !== undefined && currentDangerMs <= profile.dodgeLookaheadMs) {
    const flameOnly = new Set();
    dangerMap.forEach((ms, key) => {
      if (ms === 0) flameOnly.add(key);
    });

    const escapeStep = bfsFirstStep(
      model,
      tx,
      ty,
      (x, y) => !dangerMap.has(tileKey(x, y)),
      { avoidDanger: flameOnly, maxDist: 10 }
    );

    if (escapeStep) {
      mem.targetX = escapeStep.x;
      mem.targetY = escapeStep.y;
      mem.nextThinkAt = nowMs + Math.min(90, profile.thinkIntervalMs);
      botMemory.set(player.id, mem);
      const move = stepDirectionToward(player, escapeStep.x, escapeStep.y);
      return { dx: move.dx, dy: move.dy, placeBomb: false };
    }
  }

  if (nowMs < mem.nextThinkAt) {
    const targetDanger = dangerMap.get(tileKey(mem.targetX, mem.targetY));
    if (targetDanger === undefined) {
      const move = stepDirectionToward(player, mem.targetX, mem.targetY);
      return { dx: move.dx, dy: move.dy, placeBomb: false };
    }
  }

  mem.nextThinkAt = nowMs + profile.thinkIntervalMs;

  const unsafeSet = new Set();
  dangerMap.forEach((ms, key) => {
    if (ms <= profile.dodgeLookaheadMs) unsafeSet.add(key);
  });

  // Priority 2: Collect nearby safe power-ups (prefer special skills: Shield, Pierce, Kick!)
  if (model.powerups.length > 0) {
    const skillSet = new Set(
      model.powerups
        .filter((pu) => POWERUP_META[pu.type]?.isSkill)
        .map((pu) => tileKey(pu.x, pu.y))
    );
    if (skillSet.size > 0) {
      const skillStep = bfsFirstStep(
        model,
        tx,
        ty,
        (x, y) => skillSet.has(tileKey(x, y)),
        { avoidDanger: unsafeSet, maxDist: 8 }
      );
      if (skillStep && skillStep.dist > 0) {
        mem.targetX = skillStep.x;
        mem.targetY = skillStep.y;
        botMemory.set(player.id, mem);
        const move = stepDirectionToward(player, skillStep.x, skillStep.y);
        return { dx: move.dx, dy: move.dy, placeBomb: false };
      }
    }

    const puSet = new Set(model.powerups.map((pu) => tileKey(pu.x, pu.y)));
    const puStep = bfsFirstStep(
      model,
      tx,
      ty,
      (x, y) => puSet.has(tileKey(x, y)),
      { avoidDanger: unsafeSet, maxDist: 6 }
    );
    if (puStep && puStep.dist > 0) {
      mem.targetX = puStep.x;
      mem.targetY = puStep.y;
      botMemory.set(player.id, mem);
      const move = stepDirectionToward(player, puStep.x, puStep.y);
      return { dx: move.dx, dy: move.dy, placeBomb: false };
    }
  }

  // Occasional wander on Easy/Medium so lower difficulties feel natural and beatable
  if (Math.random() < profile.mistakeChance) {
    const safeNeighbors = CARDINALS.map((d) => ({ x: tx + d.dx, y: ty + d.dy })).filter(
      (n) => isWalkable(model, n.x, n.y) && !unsafeSet.has(tileKey(n.x, n.y))
    );
    if (safeNeighbors.length > 0) {
      const pick = safeNeighbors[Math.floor(Math.random() * safeNeighbors.length)];
      mem.targetX = pick.x;
      mem.targetY = pick.y;
      botMemory.set(player.id, mem);
      const move = stepDirectionToward(player, pick.x, pick.y);
      return { dx: move.dx, dy: move.dy, placeBomb: false };
    }
  }

  // Priority 3: Place bomb if adjacent to enemy/soft brick AND safe escape exists
  if (
    player.activeBombs < player.maxBombs &&
    !model.bombs.some((b) => Math.round(b.x) === tx && Math.round(b.y) === ty)
  ) {
    const targetInfo = isAdjacentToTarget(model, tx, ty, player);
    if (
      (targetInfo.hitEnemy || targetInfo.hitSoft) &&
      Math.random() < (targetInfo.hitEnemy ? Math.min(1, profile.bombChance + 0.15) : profile.bombChance) &&
      hasEscapeAfterBomb(model, tx, ty, player.range, Boolean(player.hasPierce), dangerMap)
    ) {
      botMemory.set(player.id, mem);
      return { dx: 0, dy: 0, placeBomb: true };
    }
  }

  // Priority 4: Move toward nearest enemy or soft brick
  const enemyTiles = new Set(
    model.players
      .filter((p) => p.alive && p.id !== player.id)
      .map((p) => tileKey(Math.round(p.x), Math.round(p.y)))
  );

  const chaseStep = bfsFirstStep(
    model,
    tx,
    ty,
    (x, y, dist) => {
      if (dist === 0) return false;
      if (enemyTiles.has(tileKey(x, y))) return true;
      for (let i = 0; i < CARDINALS.length; i += 1) {
        const nx = x + CARDINALS[i].dx;
        const ny = y + CARDINALS[i].dy;
        if (enemyTiles.has(tileKey(nx, ny))) return true;
        if (model.getTile(nx, ny) === TILE_TYPES.SOFT) return true;
      }
      return false;
    },
    { avoidDanger: unsafeSet, maxDist: 14 }
  );

  if (chaseStep && chaseStep.dist > 0) {
    mem.targetX = chaseStep.x;
    mem.targetY = chaseStep.y;
    botMemory.set(player.id, mem);
    const move = stepDirectionToward(player, chaseStep.x, chaseStep.y);
    return { dx: move.dx, dy: move.dy, placeBomb: false };
  }

  mem.targetX = tx;
  mem.targetY = ty;
  botMemory.set(player.id, mem);
  const move = stepDirectionToward(player, tx, ty);
  return { dx: move.dx, dy: move.dy, placeBomb: false };
}
