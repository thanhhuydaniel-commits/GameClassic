import { BOT_PROFILES, randomBetween } from './shooterConstants.js';

/**
 * ShooterAi — Schedules realistic human-like reaction shots for 1–5 Bots
 * based on difficulty (Easy / Medium / Hard), without 0ms instant cheating.
 */
export class ShooterAi {
  constructor({ difficulty = 'medium', onBotShoot }) {
    this.difficulty = difficulty;
    this.onBotShoot = onBotShoot;
    this.timers = new Set();
  }

  setDifficulty(difficulty) {
    this.difficulty = difficulty;
  }

  /**
   * When a new target spawns, decide if any bot notices and attempts to shoot it
   * after a natural reaction delay.
   */
  onTargetSpawned(target, botPlayers) {
    if (!botPlayers || botPlayers.length === 0) return;
    const profile = BOT_PROFILES[this.difficulty] || BOT_PROFILES.medium;

    botPlayers.forEach((bot) => {
      const isBomb = target.type === 'bomb';
      const willShoot = isBomb
        ? Math.random() < profile.bombMistakeChance
        : Math.random() < profile.hitChance;

      if (!willShoot) return;

      // Higher-value gold targets attract slightly faster focus on Hard
      const valueBoost = !isBomb && target.type === 'gold' && this.difficulty === 'hard' ? 0.85 : 1;
      const reactionMs = Math.round(
        randomBetween(profile.minReactionMs, profile.maxReactionMs) * valueBoost
      );

      // Ensure bot only fires before target expires
      const maxDelay = Math.max(180, target.expiresAt - Date.now() - 120);
      if (reactionMs > maxDelay) return;

      const timerId = setTimeout(() => {
        this.timers.delete(timerId);
        this.onBotShoot(target.id, bot.id);
      }, reactionMs);
      this.timers.add(timerId);
    });
  }

  clearAll() {
    this.timers.forEach((id) => clearTimeout(id));
    this.timers.clear();
  }
}
