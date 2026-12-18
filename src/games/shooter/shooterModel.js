import {
  BOT_FUN_NAMES,
  PLAYER_COLORS,
  TARGET_TYPES,
  pickWeightedTargetType,
  randomBetween,
} from './shooterConstants.js';

let targetCounter = 0;

/**
 * ShooterModel — Pure match state for 2–6 players, targets, sets, and leaderboard ranking.
 */
export class ShooterModel {
  constructor() {
    this.players = []; // [{ id, name, color, score, isBot, ready, rematch }]
    this.targets = new Map(); // id -> { id, type, x, y, points, createdAt, expiresAt, claimedBy }
    this.duration = 30;
    this.totalSets = 3;
    this.currentSet = 1;
  }

  initBotMatch({ humanName, humanColor, botCount, duration, totalSets }) {
    this.duration = duration;
    this.totalSets = totalSets;
    this.currentSet = 1;
    this.targets.clear();

    const availableColors = PLAYER_COLORS.map((c) => c.id).filter((id) => id !== humanColor);
    const shuffledBots = [...BOT_FUN_NAMES].sort(() => Math.random() - 0.5);

    this.players = [
      {
        id: 'human',
        name: humanName,
        color: humanColor,
        score: 0,
        isBot: false,
        ready: true,
        rematch: false,
      },
    ];

    for (let i = 0; i < botCount; i += 1) {
      this.players.push({
        id: `bot_${i + 1}`,
        name: shuffledBots[i] || `Bot ${i + 1}`,
        color: availableColors[i] || PLAYER_COLORS[(i + 1) % PLAYER_COLORS.length].id,
        score: 0,
        isBot: true,
        ready: true,
        rematch: true,
      });
    }
  }

  resetScoresForRematch() {
    this.currentSet = 1;
    this.targets.clear();
    this.players.forEach((p) => {
      p.score = 0;
    });
  }

  setPlayersFromOnline(playersObj = {}) {
    this.players = Object.entries(playersObj)
      .map(([uid, data]) => ({
        id: uid,
        name: data.name || 'Người chơi',
        color: data.color || 'red',
        score: typeof data.score === 'number' ? data.score : 0,
        isBot: false,
        ready: Boolean(data.ready),
        rematch: Boolean(data.rematch),
        joinedAt: data.joinedAt || 0,
      }))
      .sort((a, b) => a.joinedAt - b.joinedAt);
  }

  createTarget() {
    const type = pickWeightedTargetType();
    const spec = TARGET_TYPES[type];
    const now = Date.now();
    const lifetime = randomBetween(spec.minLifetimeMs, spec.maxLifetimeMs);

    // Pick a position with comfortable padding from arena walls and avoid overlapping existing targets
    let x = randomBetween(10, 90);
    let y = randomBetween(14, 86);
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const cx = randomBetween(10, 90);
      const cy = randomBetween(14, 86);
      let tooClose = false;
      for (const existing of this.targets.values()) {
        if (existing.claimedBy) continue;
        const dist = Math.hypot(existing.x - cx, existing.y - cy);
        if (dist < 16) {
          tooClose = true;
          break;
        }
      }
      if (!tooClose) {
        x = cx;
        y = cy;
        break;
      }
    }

    targetCounter += 1;
    const target = {
      id: `t_${now}_${targetCounter}`,
      type,
      x,
      y,
      points: spec.points,
      createdAt: now,
      expiresAt: now + lifetime,
      claimedBy: '',
    };

    this.targets.set(target.id, target);
    return target;
  }

  claimLocalTarget(targetId, playerId) {
    const target = this.targets.get(targetId);
    if (!target || target.claimedBy) return null;

    target.claimedBy = playerId;
    const player = this.players.find((p) => p.id === playerId);
    if (player) {
      player.score += target.points;
    }
    this.targets.delete(targetId);
    return { target, player };
  }

  removeTarget(targetId) {
    this.targets.delete(targetId);
  }

  clearTargets() {
    this.targets.clear();
  }

  getRankedPlayers() {
    return [...this.players].sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
  }
}
