import { GuestSync, HostInputs, STEP_MS as FIXED_SIM_DT_MS } from '../../core/realtimeSync.js';
import { BOT_FUN_NAMES, MAP_THEMES, PLAYER_COLORS, POWERUP_META, TILE_TYPES } from './bomberConstants.js';
import { BomberModel } from './bomberModel.js';
import { chooseBomberInput, resetBomberAiMemory } from './bomberAi.js';
import { BomberView } from './bomberView.js';
import { BomberRoomService, normalizeRoomCode, sanitizePlayerName } from './bomberRoomService.js';
import { sound } from '../../core/sound.js';

const NICKNAME_STORAGE_KEY = 'gameclassic_nickname';
const MAX_SIM_FRAME_DT_MS = 100; // Clamp against spiral-of-death on background tab resume
const MAX_SIM_STEPS_PER_TICK = 4;
const SNAPSHOT_TICKS = 2; // 30 Hz at 60 simulation steps/s

const KEY_TO_DIR = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

/**
 * BomberController — Coordinates 2–4 player Boom Arena v2 (5 rotating maps, 6 powerups,
 * Bot & Online Host-Authoritative modes, 60fps Game Feel).
 */
export class BomberController {
  constructor({ onToast }) {
    this.model = new BomberModel();
    this.view = new BomberView();
    this.roomService = new BomberRoomService();
    this.onToast = onToast || (() => {});

    this.mode = 'bot'; // 'bot' | 'online'
    this.screen = 'setup'; // 'setup' | 'play' | 'result'
    this.selectedColor = PLAYER_COLORS[0].id;
    this.duration = 90;
    this.totalSets = 3;
    this.mapMode = 'random'; // 'random' | 'meadow' | 'desert' | 'glacier' | 'volcano' | 'jungle'
    this.botCount = 3; // 1 human + 3 bots = 4 players default
    this.botDifficulty = 'medium';

    // Animation loop & fixed-timestep Host simulation state
    this.rafId = null;
    this.lastFrameTime = 0;
    this.hostSimTimerId = null;
    this.hostLastSimTime = 0;
    this.hostSimAccumulator = 0;
    this.pressedDirs = [];
    this.touchDir = null;
    this.pendingPlaceBomb = false;
    this.localBombSeq = 0;

    // Online sync state
    this.onlineRoomData = null;
    this.hostInputs = null;
    this.guest = null;
    this.lastAppliedBombSeq = new Map();
    this.lastSnapshotTick = -1;
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this._prevGuestSnapshotMeta = null;
    this._prevCountdownDigit = 0;

    this._loadSavedNickname();
    this._bindEvents();
    this._syncSetupUI();
  }

  _loadSavedNickname() {
    try {
      const saved = localStorage.getItem(NICKNAME_STORAGE_KEY) || '';
      if (saved) this.view.nicknameInput.value = saved;
    } catch {
      // Ignore storage restrictions
    }
  }

  _saveNickname(raw) {
    const clean = sanitizePlayerName(raw, '');
    if (!clean) return;
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, clean);
    } catch {
      // Ignore
    }
  }

  _bindEvents() {
    this.view.modeBotBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('bot');
    });
    this.view.modeOnlineBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('online');
    });

    this.view.onColorSelect((colorId, scope) => {
      sound.playUiTap();
      this._handleColorSelect(colorId, scope);
    });

    this.view.durationBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.duration = Number(btn.dataset.duration);
        this._syncSetupUI();
        this._syncHostConfig();
      });
    });

    this.view.setBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.totalSets = Number(btn.dataset.sets);
        this._syncSetupUI();
        this._syncHostConfig();
      });
    });

    this.view.mapBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.mapMode = btn.dataset.map || 'random';
        this._syncSetupUI();
        this._syncHostConfig();
      });
    });

    this.view.botCountBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.botCount = Number(btn.dataset.bots);
        this._syncSetupUI();
      });
    });

    this.view.botDiffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.botDifficulty = btn.dataset.difficulty;
        this._syncSetupUI();
      });
    });

    this.view.startBotBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._startBotMatch();
    });

    // Online controls
    this.view.createRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleCreateRoom();
    });
    this.view.joinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      sound.playUiTap();
      this._handleJoinRoom(this.view.roomCodeInput.value);
    });
    this.view.copyInviteBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._copyInviteLink();
    });
    this.view.onlineReadyBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleToggleReady();
    });
    this.view.onlineStartBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleHostStartOnlineMatch();
    });
    this.view.leaveRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.leaveOnlineRoom();
    });

    // Arena & Result controls
    this.view.exitPlayBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.exitToSetup();
    });
    this.view.rematchBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleRematchClick();
    });
    this.view.exitResultBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.exitToSetup();
    });

    // Keyboard controls (WASD / Arrow keys + Space)
    window.addEventListener('keydown', (e) => this._handleKeyDown(e));
    window.addEventListener('keyup', (e) => this._handleKeyUp(e));
    window.addEventListener('blur', () => {
      this.pressedDirs = [];
      this.touchDir = null;
      if (this.guest && this.screen === 'play') {
        this.guest.advance(FIXED_SIM_DT_MS, { ...this._getCurrentDirectionVector(), bombSeq: this.localBombSeq },
          frame => this.roomService.sendInput(frame));
      }
    });

    // Mobile Touch D-Pad + Place Bomb
    const dpadBtns = [
      this.view.dpadUpBtn,
      this.view.dpadDownBtn,
      this.view.dpadLeftBtn,
      this.view.dpadRightBtn,
    ];
    dpadBtns.forEach((btn) => {
      if (!btn) return;
      const dir = btn.dataset.dir;
      const startMove = (e) => {
        e.preventDefault();
        this.touchDir = dir;
        btn.classList.add('is-pressed');
      };
      const endMove = () => {
        if (this.touchDir === dir) this.touchDir = null;
        btn.classList.remove('is-pressed');
      };
      btn.addEventListener('pointerdown', startMove);
      btn.addEventListener('pointerup', endMove);
      btn.addEventListener('pointercancel', endMove);
      btn.addEventListener('pointerleave', endMove);
    });

    this.view.touchBombBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this._triggerPlaceBomb();
    });
  }

  _syncHostConfig() {
    if (this.mode === 'online' && this.roomService.isHost) {
      this.roomService.updateConfig({
        duration: this.duration,
        totalSets: this.totalSets,
        mapMode: this.mapMode,
      });
    }
  }

  _isPlayActive() {
    return this.screen === 'play' && this.view.rootEl && !this.view.rootEl.hidden;
  }

  _handleKeyDown(event) {
    if (!this._isPlayActive()) return;
    if (event.code === 'Space') {
      event.preventDefault();
      if (!event.repeat) {
        this._triggerPlaceBomb();
      }
      return;
    }

    const dir = KEY_TO_DIR[event.code];
    if (!dir) return;
    event.preventDefault();
    if (!this.pressedDirs.includes(dir)) {
      this.pressedDirs.push(dir);
    }
  }

  _handleKeyUp(event) {
    const dir = KEY_TO_DIR[event.code];
    if (!dir) return;
    this.pressedDirs = this.pressedDirs.filter((d) => d !== dir);
  }

  _triggerPlaceBomb() {
    if (!this._isPlayActive()) return;
    // Block bomb queueing during 3-2-1 countdown or intermission so no accidental bomb drops on spawn
    if (this.model.status !== 'playing' || (this.model.countdownMs || 0) > 0) return;
    this.pendingPlaceBomb = true;
    this.localBombSeq += 1;
  }

  _getCurrentDirectionVector() {
    if (this.touchDir) {
      if (this.touchDir === 'up') return { dx: 0, dy: -1, preferAxis: 'y' };
      if (this.touchDir === 'down') return { dx: 0, dy: 1, preferAxis: 'y' };
      if (this.touchDir === 'left') return { dx: -1, dy: 0, preferAxis: 'x' };
      if (this.touchDir === 'right') return { dx: 1, dy: 0, preferAxis: 'x' };
    }

    // Support smooth 2-key corner pre-turning with zero oscillation:
    // preserve both held axes and mark the most recently pressed axis as `preferAxis`.
    let dx = 0;
    let dy = 0;
    let preferAxis = null;
    for (let i = 0; i < this.pressedDirs.length; i += 1) {
      const d = this.pressedDirs[i];
      if (d === 'left') {
        dx = -1;
        preferAxis = 'x';
      } else if (d === 'right') {
        dx = 1;
        preferAxis = 'x';
      } else if (d === 'up') {
        dy = -1;
        preferAxis = 'y';
      } else if (d === 'down') {
        dy = 1;
        preferAxis = 'y';
      }
    }
    return { dx, dy, preferAxis };
  }

  _stopLoop() {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.hostSimTimerId !== null) {
      clearInterval(this.hostSimTimerId);
      this.hostSimTimerId = null;
    }
    this.hostSimAccumulator = 0;
    this.pressedDirs = [];
    this.touchDir = null;
    this.pendingPlaceBomb = false;
  }

  openSetupScreen() {
    this._stopLoop();
    this.screen = 'setup';
    this.view.showScreen('setup');
    this._syncSetupUI();
  }

  async exitToSetup() {
    this._stopLoop();
    this.view.showArenaOverlay('');
    if (this.mode === 'online' && this.roomService.activeRoomCode) {
      await this.leaveOnlineRoom(true);
    }
    this.screen = 'setup';
    this.view.showScreen('setup');
    this._syncSetupUI();
  }

  async setMode(nextMode) {
    if (this.mode === nextMode) return;
    if (this.mode === 'online' && this.roomService.activeRoomCode && nextMode !== 'online') {
      return;
    }
    this._stopLoop();
    this.mode = nextMode;
    this.view.setFeedback('');
    this._syncSetupUI();
  }

  _syncSetupUI() {
    this.view.setModeUI({
      mode: this.mode,
      firebaseReady: this.roomService.isAvailable(),
      inOnlineRoom: Boolean(this.roomService.activeRoomCode),
    });
    this.view.updateConfigUI({
      duration: this.duration,
      totalSets: this.totalSets,
      botCount: this.botCount,
      botDifficulty: this.botDifficulty,
      mapMode: this.mapMode,
    });
    if (!this.roomService.activeRoomCode) {
      this.view.updateColorPalette(this.selectedColor, new Set());
    }
  }

  async _handleColorSelect(colorId, scope) {
    if (scope === 'waiting' && this.roomService.activeRoomCode) {
      const ok = await this.roomService.changeColor(colorId);
      if (!ok) {
        this.onToast('Màu này vừa có người khác chọn!');
      } else {
        this.selectedColor = colorId;
      }
      return;
    }
    this.selectedColor = colorId;
    this.view.updateColorPalette(this.selectedColor, new Set());
  }

  // ==================== BOT MODE ====================

  _startBotMatch() {
    this._stopLoop();
    resetBomberAiMemory();
    this.view.clearEffects();

    const rawName = this.view.nicknameInput.value;
    this._saveNickname(rawName);
    const humanName = sanitizePlayerName(rawName, 'Bạn');

    const usedColors = new Set([this.selectedColor]);
    const availableColors = PLAYER_COLORS.filter((c) => !usedColors.has(c.id));
    const shuffledNames = [...BOT_FUN_NAMES].sort(() => Math.random() - 0.5);

    const players = [
      {
        id: 'human',
        name: humanName,
        color: this.selectedColor,
        isBot: false,
      },
    ];

    for (let i = 0; i < this.botCount; i += 1) {
      const botColor =
        availableColors[i % availableColors.length]?.id ||
        PLAYER_COLORS[(i + 1) % PLAYER_COLORS.length].id;
      players.push({
        id: `bot_${i + 1}`,
        name: shuffledNames[i % shuffledNames.length] || `Bot ${i + 1}`,
        color: botColor,
        isBot: true,
        botDifficulty: this.botDifficulty,
      });
    }

    this.model.initMatch({
      players,
      duration: this.duration,
      totalSets: this.totalSets,
      mapMode: this.mapMode,
    });

    this.screen = 'play';
    this.view.showScreen('play');
    this.view.showArenaOverlay('');
    this.view.updateNetworkBadge(null, false);
    this.lastFrameTime = performance.now();
    this._startGameLoop();
  }

  _startGameLoop() {
    this._stopLoop();
    this.lastFrameTime = performance.now();

    // Online Host runs Fixed-Timestep 60Hz locked to rAF when visible (zero judder!),
    // with a lightweight setInterval fallback ONLY when tab is hidden.
    if (this.mode === 'online' && this.roomService.isHost) {
      this.hostLastSimTime = performance.now();
      this.hostSimAccumulator = 0;
      this.hostSimTimerId = setInterval(() => {
        if (document.visibilityState === 'hidden') {
          this._tickHostFixedSim();
        }
      }, 50);
    }

    const tick = (nowMs) => {
      if (this.screen !== 'play') {
        this.rafId = null;
        return;
      }

      const dtMs = Math.min(50, Math.max(0, nowMs - this.lastFrameTime));
      this.lastFrameTime = nowMs;

      this.view.updateEffects(dtMs);

      if (this.mode === 'bot') {
        this._stepBotFrame(dtMs, nowMs);
      } else if (this.mode === 'online') {
        this._renderOnlineFrame(dtMs, nowMs);
      }

      if (this.screen === 'play') {
        this.rafId = requestAnimationFrame(tick);
      }
    };

    this.rafId = requestAnimationFrame(tick);
  }

  _tickHostFixedSim(nowMs = performance.now()) {
    if (this.screen !== 'play' || this.mode !== 'online' || !this.roomService.isHost) {
      return;
    }

    const elapsed = Math.min(MAX_SIM_FRAME_DT_MS, Math.max(0, nowMs - this.hostLastSimTime));
    this.hostLastSimTime = nowMs;
    this.hostSimAccumulator += elapsed;

    const myUid = this.roomService.myUid;
    let steps = 0;
    let hasImportantEvent = false;

    while (this.hostSimAccumulator >= FIXED_SIM_DT_MS && steps < MAX_SIM_STEPS_PER_TICK) {
      this.hostSimAccumulator -= FIXED_SIM_DT_MS;
      steps += 1;

      const canAct = this.model.status === 'playing' && (this.model.countdownMs || 0) <= 0;
      const dir = this._getCurrentDirectionVector();
      const placeBomb = canAct && this.pendingPlaceBomb;
      this.pendingPlaceBomb = false;

      if (myUid) {
        this.model.setPlayerInput(myUid, {
          dx: canAct ? dir.dx : 0,
          dy: canAct ? dir.dy : 0,
          preferAxis: dir.preferAxis,
          placeBomb,
        });
      }

      this.model.players.forEach((player) => {
        const uid = player.id;
        if (uid === myUid) return;
        const inp = this.hostInputs.consume(player);
        const prevSeq = this.lastAppliedBombSeq.get(uid) || 0;
        const curSeq = Number(inp.bombSeq) || 0;
        // During countdown / intermission, absorb any stale bombSeq from prior rounds without placing a bomb!
        if (!canAct) {
          if (curSeq > prevSeq) this.lastAppliedBombSeq.set(uid, curSeq);
          this.model.setPlayerInput(uid, { dx: 0, dy: 0, placeBomb: false });
          return;
        }
        const shouldBomb = curSeq > prevSeq;
        if (shouldBomb) this.lastAppliedBombSeq.set(uid, curSeq);
        this.model.setPlayerInput(uid, {
          dx: Number(inp.dx) || 0,
          dy: Number(inp.dy) || 0,
          preferAxis: inp.preferAxis,
          placeBomb: shouldBomb,
        });
      });

      const { events } = this.model.step(FIXED_SIM_DT_MS);
      this._handleModelEvents(events);

      if (events.some((ev) => ev.type === 'round_end' || ev.type === 'match_end')) {
        hasImportantEvent = true;
      }

      if (this.model.status === 'finished') {
        break;
      }
    }

    const state = this.model;

    if (hasImportantEvent || this.model.tickSeq - this.lastSnapshotTick >= SNAPSHOT_TICKS) {
      this.lastSnapshotTick = this.model.tickSeq;
      this.roomService.publishState(this.model.exportP2PSnapshot(), {
        forceFirebase: hasImportantEvent,
        getFirebaseSnapshot: () => this.model.exportSnapshot(),
      });
    }

    if (hasImportantEvent) {
      const statsByUid = {};
      state.players.forEach((p) => {
        statsByUid[p.id] = { wins: p.wins, kills: p.kills, score: p.score };
      });
      this.roomService.updatePlayerStats(statsByUid).catch(() => {});
    }

    if (state.status === 'finished') {
      this._showResultScreen();
    }
  }

  _stepBotFrame(dtMs, nowMs) {
    const dir = this._getCurrentDirectionVector();
    const placeBomb = this.pendingPlaceBomb;
    this.pendingPlaceBomb = false;

    this.model.setPlayerInput('human', {
      dx: dir.dx,
      dy: dir.dy,
      preferAxis: dir.preferAxis,
      placeBomb,
    });

    const preState = this.model.getState();
    if (preState.status === 'playing') {
      preState.players.forEach((p) => {
        if (p.isBot && p.alive) {
          const aiInput = chooseBomberInput(
            this.model,
            p.id,
            p.botDifficulty || this.botDifficulty,
            nowMs
          );
          this.model.setPlayerInput(p.id, aiInput);
        }
      });
    }

    const { events } = this.model.step(dtMs);
    this._handleModelEvents(events);

    const state = this.model.getState();
    this._renderPlayState(state, 'human', nowMs);

    if (state.status === 'finished') {
      this._showResultScreen();
    }
  }

  _renderOnlineFrame(dtMs, nowMs) {
    const myUid = this.roomService.myUid;

    if (this.roomService.isHost) {
      // Advance Host simulation in lockstep with rAF when visible for zero-judder motion
      this._tickHostFixedSim(nowMs);
      if (this.screen !== 'play') return;
      const state = this.model.getState();
      this._renderPlayState(state, myUid, nowMs);
      if (state.status === 'finished') {
        this._showResultScreen();
      }
    } else {
      const dir = this._getCurrentDirectionVector();
      this.pendingPlaceBomb = false;

      if (!this.guest.predicted) return;
      this.guest.advance(dtMs, { ...dir, bombSeq: this.localBombSeq },
        frame => this.roomService.sendInput(frame));
      const state = this.guest.render(dtMs, this.roomService.getNetworkStatus());
      this._renderPlayState(state, myUid, nowMs);
      if (state.status === 'finished') this._showResultScreen();
    }
  }

  _onGuestSnapshot(snapshot) {
    if (!this.guest) return;
    const state = this.guest.accept(snapshot, this.roomService.getNetworkStatus());
    if (!state) return;
    this._emitGuestVisualDiffs(this._prevGuestSnapshotMeta, state);
    this._prevGuestSnapshotMeta = state;
    if (state.status === 'finished' && this.screen === 'play') this._showResultScreen();
  }

  _formatDeathFeed(victimName, deathReason, killedByName) {
    const name = victimName || 'Người chơi';
    if (deathReason === 'self') return `💀 ${name} tự nổ bom của mình!`;
    if (deathReason === 'sudden') return `🧱 ${name} bị tường Sudden Death ép!`;
    if (killedByName) return `💥 ${name} bị bom của ${killedByName} hạ gục!`;
    return `💀 ${name} đã bị hạ gục!`;
  }

  _handleModelEvents(events = []) {
    const myId = this.mode === 'online' ? this.roomService.myUid : 'human';
    events.forEach((ev) => {
      if (ev.type === 'countdown_tick') {
        if (ev.value > 0) sound.playUiTap();
        else sound.playPowerup(false);
      } else if (ev.type === 'bomb_placed') {
        sound.playBombPlace();
      } else if (ev.type === 'brick_break') {
        sound.playBrickBreak();
        this.view.spawnBrickDebris(ev.x, ev.y, ev.mapId);
      } else if (ev.type === 'explode') {
        sound.playExplosion(Boolean(ev.pierce));
        this.view.triggerShake(ev.pierce ? 0.65 : 0.42);
        this.view.spawnShockwave(ev.x, ev.y, Boolean(ev.pierce));
      } else if (ev.type === 'pickup') {
        const itemType = ev.powerupType || ev.itemType;
        const isSkill = itemType === 'shield' || itemType === 'kick' || itemType === 'pierce';
        sound.playPowerup(isSkill);
        const meta = POWERUP_META?.[itemType];
        this.view.spawnFloatingText(
          ev.x,
          ev.y,
          meta?.short || '+VẬT PHẨM',
          meta?.hex || '#ffd23f'
        );
      } else if (ev.type === 'shield_break') {
        sound.playShieldBreak();
        this.view.spawnShieldBurst(ev.x, ev.y);
        this.view.spawnFloatingText(ev.x, ev.y, 'VỠ KHIÊN!', '#38bdf8');
      } else if (ev.type === 'bomb_kicked') {
        sound.playBombKick();
        this.view.spawnFloatingText(ev.x, ev.y, 'ĐÁ BOM!', '#d8b4fe');
      } else if (ev.type === 'kill') {
        sound.playPlayerEliminated();
        const isMe = ev.victimId === myId;
        this.view.triggerShake(isMe ? 1.0 : 0.78);
        this.view.spawnDeathBurst(ev.x, ev.y, ev.victimColor, ev.victimName, isMe);
        const feedText = this._formatDeathFeed(ev.victimName, ev.deathReason, ev.killedByName);
        this.view.pushKillFeed(feedText, isMe ? '#ef4444' : '#f59e0b');
        if (isMe) {
          this.view.spawnFloatingText(ev.x, ev.y, 'BẠN ĐÃ BỊ HẠ!', '#ef4444');
        } else {
          this.view.spawnFloatingText(ev.x, ev.y, 'HẠ GỤC!', '#ffd23f');
        }
      } else if (ev.type === 'round_end' || ev.type === 'match_end') {
        sound.playWin();
      }
    });
  }

  _emitGuestVisualDiffs(prevState, nextState) {
    if (!prevState || !nextState || prevState.currentSet !== nextState.currentSet) {
      this.view.clearEffects();
      return;
    }

    // Detect broken soft bricks
    let brokeBrick = false;
    if (prevState.grid && nextState.grid) {
      for (let y = 0; y < prevState.grid.length; y += 1) {
        for (let x = 0; x < prevState.grid[y].length; x += 1) {
          if (
            prevState.grid[y][x] === TILE_TYPES.SOFT &&
            nextState.grid[y][x] === TILE_TYPES.EMPTY
          ) {
            brokeBrick = true;
            this.view.spawnBrickDebris(x, y, nextState.mapId);
          }
        }
      }
    }
    if (brokeBrick) {
      sound.playBrickBreak();
    }

    // Detect newly placed bombs
    if ((nextState.bombs?.length || 0) > (prevState.bombs?.length || 0)) {
      sound.playBombPlace();
    }

    // Detect new explosions
    const prevExpCount = prevState.explosions?.length || 0;
    const nextExpCount = nextState.explosions?.length || 0;
    if (nextExpCount > prevExpCount && nextState.explosions?.length) {
      const center = nextState.explosions.find((e) => e.kind === 'center') || nextState.explosions[0];
      sound.playExplosion(Boolean(center.pierce));
      this.view.triggerShake(center.pierce ? 0.65 : 0.42);
      this.view.spawnShockwave(center.x, center.y, Boolean(center.pierce));
    }

    // Detect shield breaks, new skills, upgrades & eliminations on players
    const myUid = this.roomService.myUid;
    const prevById = new Map((prevState.players || []).map((p) => [p.id, p]));
    (nextState.players || []).forEach((p) => {
      const prev = prevById.get(p.id);
      if (!prev) return;
      if (prev.alive && !p.alive) {
        sound.playPlayerEliminated();
        const isMe = p.id === myUid;
        this.view.triggerShake(isMe ? 1.0 : 0.78);
        this.view.spawnDeathBurst(p.x, p.y, p.color, p.name, isMe);
        const feedText = this._formatDeathFeed(p.name, p.deathReason, p.killedByName);
        this.view.pushKillFeed(feedText, isMe ? '#ef4444' : '#f59e0b');
        this.view.spawnFloatingText(p.x, p.y, isMe ? 'BẠN ĐÃ BỊ HẠ!' : 'HẠ GỤC!', isMe ? '#ef4444' : '#ffd23f');
      } else if (prev.hasShield && !p.hasShield && p.alive) {
        sound.playShieldBreak();
        this.view.spawnShieldBurst(p.x, p.y);
        this.view.spawnFloatingText(p.x, p.y, 'VỠ KHIÊN!', '#38bdf8');
      } else if (!prev.hasShield && p.hasShield) {
        sound.playPowerup(true);
        this.view.spawnFloatingText(p.x, p.y, '+KHIÊN!', '#38bdf8');
      } else if (!prev.canKick && p.canKick) {
        sound.playPowerup(true);
        this.view.spawnFloatingText(p.x, p.y, 'ĐÁ BOM!', '#d8b4fe');
      } else if (!prev.hasPierce && p.hasPierce) {
        sound.playPowerup(true);
        this.view.spawnFloatingText(p.x, p.y, 'XUYÊN PHÁ!', '#fda4af');
      } else if (p.maxBombs > prev.maxBombs || p.range > prev.range || p.speed > prev.speed) {
        sound.playPowerup(false);
      }
    });
  }

  _renderPlayState(state, myId, nowMs) {
    this.view.updateHud(state, myId);
    this.view.renderLiveScores(this.model.getLeaderboard(), myId);
    this.view.renderFrame(state, myId, nowMs);

    if (state.status === 'playing' && (state.countdownMs || 0) > 0) {
      const digit = Math.max(1, Math.min(3, Math.ceil(state.countdownMs / 800)));
      if (this.mode === 'online' && !this.roomService.isHost && digit !== this._prevCountdownDigit) {
        sound.playUiTap();
      }
      this._prevCountdownDigit = digit;
      const mapLabel = state.mapName || MAP_THEMES?.[state.mapId]?.name || '';
      this.view.showArenaOverlay(
        `${digit}`,
        `Hiệp ${state.currentSet}/${state.totalSets} · ${mapLabel} · Chuẩn bị né bom!`
      );
    } else if (state.status === 'intermission') {
      this._prevCountdownDigit = 0;
      const winner = state.players.find((p) => p.id === state.roundWinnerId);
      const isFinalSet = state.currentSet >= state.totalSets;
      const reasonLabel =
        state.roundEndReason === 'mutual_ko'
          ? 'Cả hai cùng nổ!'
          : state.roundEndReason === 'timeout_draw'
            ? 'Hết giờ — hòa hiệp!'
            : 'Sống sót cuối cùng!';

      if (isFinalSet) {
        const top1 = this.model.getLeaderboard()[0];
        const title = winner
          ? `🏆 ${winner.name} thắng hiệp cuối!`
          : `💥 Hiệp cuối hòa!`;
        const sub = top1
          ? `${reasonLabel} · Quán quân: ${top1.name} · Đang mở bảng xếp hạng...`
          : `${reasonLabel} · Đang mở bảng xếp hạng...`;
        this.view.showArenaOverlay(title, sub);
      } else {
        const title = winner
          ? `🏆 ${winner.name} thắng Hiệp ${state.currentSet}!`
          : `💥 Hiệp ${state.currentSet} hòa!`;
        const sec = Math.max(1, Math.ceil((state.intermissionRemainingMs || 0) / 1000));
        this.view.showArenaOverlay(title, `${reasonLabel} · Hiệp tiếp theo sau ${sec}s...`);
      }
    } else {
      if (this.mode === 'online' && !this.roomService.isHost && this._prevCountdownDigit > 0) {
        sound.playPowerup(false);
      }
      this._prevCountdownDigit = 0;
      this.view.showArenaOverlay('');
    }
  }

  _showResultScreen() {
    this._stopLoop();
    this.view.showArenaOverlay('');
    this.screen = 'result';
    this.view.showScreen('result');

    const ranked = this.model.getLeaderboard();
    if (this.mode === 'online' && this.onlineRoomData?.players) {
      const merged = ranked.map((p) => ({
        ...p,
        rematch: Boolean(this.onlineRoomData.players[p.id]?.rematch),
      }));
      this.view.renderLeaderboard({
        rankedPlayers: merged,
        mode: 'online',
        myUid: this.roomService.myUid,
      });
    } else {
      this.view.renderLeaderboard({
        rankedPlayers: ranked,
        mode: 'bot',
        myUid: 'human',
      });
    }
  }

  // ==================== ONLINE MODE ====================

  async joinRoomFromUrl(roomCode) {
    await this.setMode('online');
    this.screen = 'setup';
    this.view.showScreen('setup');

    if (!this.roomService.isAvailable()) {
      this.view.setFeedback('Cần cấu hình Firebase (.env) để vào phòng Online.');
      return;
    }
    this.view.roomCodeInput.value = normalizeRoomCode(roomCode);
    await this._handleJoinRoom(roomCode);
  }

  async _handleCreateRoom() {
    this.view.setFeedback('');
    const rawName = this.view.nicknameInput.value;
    this._saveNickname(rawName);
    const playerName = sanitizePlayerName(rawName, 'Chủ phòng');

    this.view.createRoomBtn.disabled = true;
    try {
      const res = await this.roomService.createRoom({
        playerName,
        colorId: this.selectedColor,
        duration: this.duration,
        totalSets: this.totalSets,
        mapMode: this.mapMode,
      });
      this.selectedColor = res.colorId;
      this._enterOnlineRoom(res.roomCode);
      this.onToast(`Đã tạo phòng ${res.roomCode}! Chia sẻ link để bạn bè vào đấu.`);
    } catch (err) {
      this.view.setFeedback(err.message || 'Không thể tạo phòng.');
    } finally {
      this.view.createRoomBtn.disabled = !this.roomService.isAvailable();
    }
  }

  async _handleJoinRoom(rawCode) {
    this.view.setFeedback('');
    const code = normalizeRoomCode(rawCode);
    if (code.length < 4) {
      this.view.setFeedback('Vui lòng nhập mã phòng gồm 4–6 ký tự.');
      return;
    }

    const rawName = this.view.nicknameInput.value;
    this._saveNickname(rawName);
    const playerName = sanitizePlayerName(rawName, 'Đấu sĩ');

    try {
      const res = await this.roomService.joinRoom(code, {
        playerName,
        preferredColorId: this.selectedColor,
      });
      this.selectedColor = res.colorId;
      this._enterOnlineRoom(res.roomCode);
      this.onToast(`Đã vào phòng ${res.roomCode}!`);
    } catch (err) {
      this.view.setFeedback(err.message || 'Không thể vào phòng.');
    }
  }

  _enterOnlineRoom(roomCode) {
    this.onlineRoomData = null;
    this.hostInputs = null;
    this.guest = null;
    this.lastAppliedBombSeq.clear();
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this.localBombSeq = 0;
    this._prevGuestSnapshotMeta = null;
    this._prevCountdownDigit = 0;

    const url = new URL(window.location.href);
    url.searchParams.set('game', 'bomber');
    url.searchParams.set('room', roomCode);
    window.history.replaceState({}, '', url.toString());

    this._syncSetupUI();

    this.roomService.subscribeRoom(roomCode, {
      onRoomUpdate: (data) => this._handleOnlineRoomUpdate(data),
      onInput: (uid, input) => {
        if (this.onlineRoomData?.players?.[uid]) this.hostInputs?.receive(uid, input);
      },
      onStateUpdate: (snapshot) => this._onGuestSnapshot(snapshot),
      onNetworkStatusChange: (status) => {
        this.view.updateNetworkBadge(status, this.mode === 'online');
      },
      onRoomDeleted: () => {
        this.onToast('Chủ phòng đã đóng phòng.');
        this.leaveOnlineRoom(true);
      },
    });
  }

  _handleOnlineRoomUpdate(data) {
    this.onlineRoomData = data;
    const players = data.players || {};
    const config = data.config || { duration: 90, totalSets: 3, mapMode: 'random' };
    const status = data.status || 'waiting';

    if (status === 'waiting') {
      this._stopLoop();
      if (this.screen !== 'setup') {
        this.screen = 'setup';
        this.view.showScreen('setup');
      }
      this.view.updateOnlineWaitingRoom({
        inRoom: true,
        roomCode: this.roomService.activeRoomCode,
        isHost: this.roomService.isHost,
        myUid: this.roomService.myUid,
        hostUid: data.hostUid,
        players,
        config,
        usedColors: data.usedColors || {},
      });
      return;
    }

    if (status === 'playing' || status === 'intermission') {
      const matchSeq = Number(data.matchSeq || 1);
      if (matchSeq !== this.lastOnlineMatchSeq || this.screen !== 'play') {
        this.lastOnlineMatchSeq = matchSeq;
        this.lastSnapshotTick = -1;
        this.hostInputs = this.roomService.isHost ? new HostInputs(matchSeq) : null;
        this.guest = this.roomService.isHost ? null : new GuestSync(this.model, this.roomService.myUid, matchSeq);
        this.rematchTriggered = false;
        this.lastAppliedBombSeq.clear();
        this.localBombSeq = 0;
        this.pendingPlaceBomb = false;
        this._prevCountdownDigit = 0;
        this._prevGuestSnapshotMeta = null;
        this.view.clearEffects();
        if (data.state && !this.roomService.isHost) {
          this._onGuestSnapshot(data.state);
        }
        this.screen = 'play';
        this.view.showScreen('play');
        this.view.showArenaOverlay('');
        this.view.updateNetworkBadge(this.roomService.getNetworkStatus?.(), true);
        this._startGameLoop();
      }
      return;
    }

    if (status === 'finished') {
      if (data.state && !this.roomService.isHost) {
        this._onGuestSnapshot(data.state);
      }
      if (this.screen !== 'result') {
        this._showResultScreen();
      } else {
        const ranked = this.model.getLeaderboard().map((p) => ({
          ...p,
          rematch: Boolean(players[p.id]?.rematch),
        }));
        this.view.renderLeaderboard({
          rankedPlayers: ranked,
          mode: 'online',
          myUid: this.roomService.myUid,
        });
      }

      const playerEntries = Object.entries(players);
      const allVoted = playerEntries.length >= 2 && playerEntries.every(([, p]) => Boolean(p.rematch));
      if (allVoted && this.roomService.isHost && !this.rematchTriggered) {
        this.rematchTriggered = true;
        this._hostStartOnlineMatch(Number(data.matchSeq || 1) + 1, true);
      }
    }
  }

  async _handleToggleReady() {
    if (!this.onlineRoomData || !this.roomService.myUid) return;
    const cur = Boolean(this.onlineRoomData.players?.[this.roomService.myUid]?.ready);
    try {
      await this.roomService.setReady(!cur);
    } catch (err) {
      this.view.setFeedback(err.message || 'Không thể cập nhật trạng thái.');
    }
  }

  async _handleHostStartOnlineMatch() {
    await this._hostStartOnlineMatch(1, false);
  }

  async _hostStartOnlineMatch(nextMatchSeq, isRematch) {
    if (!this.roomService.isHost || !this.onlineRoomData) return;
    const playersObj = this.onlineRoomData.players || {};
    const playerList = Object.entries(playersObj)
      .map(([uid, p]) => ({
        id: uid,
        name: p.name,
        color: p.color,
        isBot: false,
        joinedAt: p.joinedAt || 0,
      }))
      .sort((a, b) => a.joinedAt - b.joinedAt);

    if (playerList.length < 2) {
      this.onToast('Cần ít nhất 2 người chơi để bắt đầu!');
      return;
    }

    const cfg = this.onlineRoomData.config || {
      duration: this.duration,
      totalSets: this.totalSets,
      mapMode: this.mapMode,
    };
    this.view.clearEffects();
    this.model.initMatch({
      players: playerList,
      duration: cfg.duration || 90,
      totalSets: cfg.totalSets || 3,
      mapMode: cfg.mapMode || 'random',
    });
    this.lastAppliedBombSeq.clear();
    this.model.matchSeq = nextMatchSeq;
    const initialSnapshot = this.model.exportSnapshot();

    try {
      if (isRematch) {
        await this.roomService.startRematch({
          matchSeq: nextMatchSeq,
          initialSnapshot,
          playerUids: playerList.map((p) => p.id),
        });
      } else {
        await this.roomService.startMatch({ initialSnapshot });
      }
    } catch (err) {
      this.rematchTriggered = false;
      this.view.setFeedback(err.message || 'Không thể bắt đầu trận.');
    }
  }

  async _handleRematchClick() {
    if (this.mode === 'bot') {
      this._startBotMatch();
      return;
    }
    if (!this.onlineRoomData || !this.roomService.myUid) return;
    const cur = Boolean(this.onlineRoomData.players?.[this.roomService.myUid]?.rematch);
    try {
      await this.roomService.setRematch(!cur);
    } catch (err) {
      this.onToast(err.message || 'Không thể gửi yêu cầu chơi lại.');
    }
  }

  async leaveOnlineRoom(silent = false) {
    this._stopLoop();
    const hadRoom = Boolean(this.roomService.activeRoomCode);
    await this.roomService.leaveRoom();

    this.onlineRoomData = null;
    this.hostInputs = null;
    this.guest = null;
    this.lastAppliedBombSeq.clear();
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this._prevGuestSnapshotMeta = null;
    this._prevCountdownDigit = 0;
    this.view.updateNetworkBadge(null, false);

    const url = new URL(window.location.href);
    let urlChanged = false;
    if (url.searchParams.get('game') === 'bomber') {
      url.searchParams.delete('game');
      urlChanged = true;
    }
    if (url.searchParams.has('room') && hadRoom) {
      url.searchParams.delete('room');
      urlChanged = true;
    }
    if (urlChanged) {
      window.history.replaceState({}, '', url.toString());
    }

    if (this.screen !== 'setup' && this.mode === 'online') {
      this.screen = 'setup';
      this.view.showScreen('setup');
    }

    this.view.updateOnlineWaitingRoom({ inRoom: false });
    this._syncSetupUI();

    if (hadRoom && !silent) {
      this.onToast('Đã rời phòng Đặt Bom.');
    }
  }

  async _copyInviteLink() {
    if (!this.roomService.activeRoomCode) return;
    const url = new URL(window.location.href);
    url.searchParams.set('game', 'bomber');
    url.searchParams.set('room', this.roomService.activeRoomCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      this.onToast('Đã copy link mời phòng Đặt Bom!');
    } catch {
      this.onToast(`Mã phòng của bạn: ${this.roomService.activeRoomCode}`);
    }
  }
}
