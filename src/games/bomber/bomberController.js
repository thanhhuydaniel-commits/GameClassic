import { BOMB_SLIDE_SPEED, BOT_FUN_NAMES, MAP_THEMES, PLAYER_COLORS, POWERUP_META, TILE_TYPES } from './bomberConstants.js';
import { BomberModel } from './bomberModel.js';
import { chooseBomberInput, resetBomberAiMemory } from './bomberAi.js';
import { BomberView } from './bomberView.js';
import { BomberRoomService, normalizeRoomCode, sanitizePlayerName } from './bomberRoomService.js';
import { sound } from '../../core/sound.js';

const NICKNAME_STORAGE_KEY = 'gameclassic_nickname';
const FIXED_SIM_DT_MS = 1000 / 60; // 60Hz deterministic fixed timestep for Host simulation
const MAX_SIM_FRAME_DT_MS = 100; // Clamp against spiral-of-death on background tab resume
const MAX_SIM_STEPS_PER_TICK = 4;
const P2P_BROADCAST_INTERVAL_MS = 22; // ~45Hz P2P state broadcast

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
    this.remoteInputs = {};
    this.lastAppliedBombSeq = new Map();
    this.lastSnapshotPushAt = 0;
    this.lastSentInputSig = '';
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this._prevGuestSnapshotMeta = null;
    this._prevCountdownDigit = 0;
    this.lastAcceptedTickSeq = -1;
    this._guestIdleMs = 0;
    this.guestTargetPlayers = new Map();
    this.guestRenderPlayers = new Map();
    this.guestTargetBombs = new Map();
    this.guestRenderBombs = new Map();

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

      Object.entries(this.remoteInputs || {}).forEach(([uid, inp]) => {
        if (uid === myUid || !inp) return;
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
          placeBomb: shouldBomb,
        });
      });

      const { events } = this.model.step(FIXED_SIM_DT_MS);
      this._handleModelEvents(events);

      if (events.some((ev) => ev.type === 'round_end' || ev.type === 'match_end')) {
        hasImportantEvent = true;
      }

      if (this.model.getState().status === 'finished') {
        break;
      }
    }

    const state = this.model.getState();

    // Broadcast at 45Hz via compact P2P DataChannel (and non-blocking Firebase fallback when needed)
    if (hasImportantEvent || nowMs - this.lastSnapshotPushAt >= P2P_BROADCAST_INTERVAL_MS) {
      this.lastSnapshotPushAt = nowMs;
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

      // Resolve diagonal 2-key input into a clean non-oscillating cardinal vector for Host
      const resolvedDir =
        myUid && dir.dx !== 0 && dir.dy !== 0
          ? this.model.resolveCardinalInput(myUid, dir)
          : { dx: dir.dx, dy: dir.dy };

      // Online Guest: immediately push any input change (P2P DataChannel <5ms, or non-blocking Firebase fallback)
      const sig = `${resolvedDir.dx},${resolvedDir.dy},${this.localBombSeq}`;
      if (sig !== this.lastSentInputSig) {
        this.lastSentInputSig = sig;
        this.roomService.sendInput({
          dx: resolvedDir.dx,
          dy: resolvedDir.dy,
          bombSeq: this.localBombSeq,
        });
      }

      const rawState = this.model.getState();
      const renderState = this._stepGuestInterpolation(rawState, myUid, dir, dtMs);
      this._renderPlayState(renderState, myUid, nowMs);

      if (rawState.status === 'finished') {
        this._showResultScreen();
      }
    }
  }

  _resetGuestInterpolation() {
    this._guestIdleMs = 0;
    this.guestTargetPlayers.clear();
    this.guestRenderPlayers.clear();
    this.guestTargetBombs.clear();
    this.guestRenderBombs.clear();
  }

  _syncGuestTargetsFromState(nextState, myUid, isRoundChanged) {
    if (isRoundChanged) {
      this._resetGuestInterpolation();
    }

    const activePlayerIds = new Set();
    (nextState.players || []).forEach((p) => {
      activePlayerIds.add(p.id);
      const prevTarget = this.guestTargetPlayers.get(p.id);
      this.guestTargetPlayers.set(p.id, { x: p.x, y: p.y, dir: p.dir, alive: p.alive });

      const curRender = this.guestRenderPlayers.get(p.id);
      const respawned = prevTarget && !prevTarget.alive && p.alive;
      if (!curRender || respawned || !p.alive) {
        this.guestRenderPlayers.set(p.id, { x: p.x, y: p.y, dir: p.dir });
      } else {
        const dist = Math.hypot(curRender.x - p.x, curRender.y - p.y);
        const snapThreshold = p.id === myUid ? 1.85 : 2.2;
        if (dist > snapThreshold) {
          curRender.x = p.x;
          curRender.y = p.y;
          curRender.dir = p.dir;
        }
      }
    });
    for (const id of this.guestRenderPlayers.keys()) {
      if (!activePlayerIds.has(id)) {
        this.guestRenderPlayers.delete(id);
        this.guestTargetPlayers.delete(id);
      }
    }

    const activeBombIds = new Set();
    (nextState.bombs || []).forEach((b) => {
      activeBombIds.add(b.id);
      this.guestTargetBombs.set(b.id, { x: b.x, y: b.y, vx: b.vx || 0, vy: b.vy || 0 });
      const curBomb = this.guestRenderBombs.get(b.id);
      if (!curBomb || Math.hypot(curBomb.x - b.x, curBomb.y - b.y) > 2.2) {
        this.guestRenderBombs.set(b.id, { x: b.x, y: b.y });
      }
    });
    for (const id of this.guestRenderBombs.keys()) {
      if (!activeBombIds.has(id)) {
        this.guestRenderBombs.delete(id);
        this.guestTargetBombs.delete(id);
      }
    }
  }

  _stepGuestInterpolation(rawState, myUid, dir, dtMs) {
    const dtSec = dtMs / 1000;
    const isP2P = this.roomService.getNetworkStatus?.().mode === 'p2p';
    const otherBlend = 1 - Math.exp(-(isP2P ? 18 : 12) * dtSec);
    const bombBlend = 1 - Math.exp(-(isP2P ? 22 : 16) * dtSec);
    const idleSettleDelayMs = isP2P ? 110 : 260;
    const isMoving = dir.dx !== 0 || dir.dy !== 0;

    if (isMoving) {
      this._guestIdleMs = 0;
    } else {
      this._guestIdleMs = Math.min(2000, (this._guestIdleMs || 0) + dtMs);
    }

    // 1. Local prediction + latency-aware reconciliation for the Guest's own character.
    // Never yank backward along the active movement axis due to normal Firebase RTT (~100-250ms).
    const myModelPlayer = this.model.players?.find((p) => p.id === myUid);
    if (myModelPlayer && myModelPlayer.alive && rawState.status === 'playing') {
      let cur = this.guestRenderPlayers.get(myUid);
      if (!cur) {
        cur = { x: myModelPlayer.x, y: myModelPlayer.y, dir: myModelPlayer.dir };
        this.guestRenderPlayers.set(myUid, cur);
      }

      myModelPlayer.x = cur.x;
      myModelPlayer.y = cur.y;
      myModelPlayer.dir = cur.dir;
      const predicted = this.model.predictPlayerMove(myUid, dir, dtMs);
      if (predicted) {
        cur.x = predicted.x;
        cur.y = predicted.y;
        cur.dir = predicted.dir;
      }

      const hostTarget = this.guestTargetPlayers.get(myUid);
      if (hostTarget) {
        const dxErr = hostTarget.x - cur.x;
        const dyErr = hostTarget.y - cur.y;
        const err = Math.hypot(dxErr, dyErr);

        if (err > 1.85) {
          // Real desync / teleport / hard block: snap to authoritative Host
          cur.x = hostTarget.x;
          cur.y = hostTarget.y;
          cur.dir = hostTarget.dir;
        } else if (isMoving) {
          // While actively moving, only softly correct perpendicular lane drift so the
          // stale Host snapshot never sawtooth-pulls the Guest backward along their path.
          const latK = 1 - Math.exp(-4 * dtSec);
          if (dir.dx !== 0 && Math.abs(dyErr) > 0.12) {
            cur.y += dyErr * latK;
          } else if (dir.dy !== 0 && Math.abs(dxErr) > 0.12) {
            cur.x += dxErr * latK;
          }
        } else if (this._guestIdleMs >= idleSettleDelayMs && err > 0.06) {
          // After stopping long enough for the Firebase round-trip echo to catch up,
          // gently settle any tiny remaining drift toward the Host position.
          const settleK = 1 - Math.exp(-8 * dtSec);
          cur.x += dxErr * settleK;
          cur.y += dyErr * settleK;
        }
      }
    }

    // 2. Smooth 60fps interpolation for all other players
    const smoothPlayers = (rawState.players || []).map((p) => {
      if (p.id === myUid) {
        const cur = this.guestRenderPlayers.get(myUid);
        return cur ? { ...p, x: cur.x, y: cur.y, dir: cur.dir } : p;
      }
      const target = this.guestTargetPlayers.get(p.id) || p;
      let cur = this.guestRenderPlayers.get(p.id);
      if (!cur) {
        cur = { x: target.x, y: target.y, dir: target.dir };
        this.guestRenderPlayers.set(p.id, cur);
      } else {
        cur.x += (target.x - cur.x) * otherBlend;
        cur.y += (target.y - cur.y) * otherBlend;
        cur.dir = target.dir;
      }
      return { ...p, x: cur.x, y: cur.y, dir: cur.dir };
    });

    // 3. Smooth 60fps interpolation for sliding bombs
    const smoothBombs = (rawState.bombs || []).map((b) => {
      const target = this.guestTargetBombs.get(b.id) || b;
      let cur = this.guestRenderBombs.get(b.id);
      if (!cur) {
        cur = { x: target.x, y: target.y };
        this.guestRenderBombs.set(b.id, cur);
      } else {
        if (target.vx || target.vy) {
          cur.x += target.vx * BOMB_SLIDE_SPEED * dtSec;
          cur.y += target.vy * BOMB_SLIDE_SPEED * dtSec;
        }
        cur.x += (target.x - cur.x) * bombBlend;
        cur.y += (target.y - cur.y) * bombBlend;
      }
      return { ...b, x: cur.x, y: cur.y };
    });

    return {
      ...rawState,
      players: smoothPlayers,
      bombs: smoothBombs,
    };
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
    this.remoteInputs = {};
    this.lastAppliedBombSeq.clear();
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this.localBombSeq = 0;
    this.lastSentInputSig = '';
    this._prevGuestSnapshotMeta = null;
    this._prevCountdownDigit = 0;
    this.lastAcceptedTickSeq = -1;
    this._resetGuestInterpolation();

    const url = new URL(window.location.href);
    url.searchParams.set('game', 'bomber');
    url.searchParams.set('room', roomCode);
    window.history.replaceState({}, '', url.toString());

    this._syncSetupUI();

    this.roomService.subscribeRoom(roomCode, {
      onRoomUpdate: (data) => this._handleOnlineRoomUpdate(data),
      onInputsUpdate: (inputs) => {
        this.remoteInputs = inputs || {};
      },
      onStateUpdate: (snapshot) => {
        if (!snapshot || this.roomService.isHost) return;
        const prevState = this._prevGuestSnapshotMeta;
        const isPhaseOrRoundJump =
          !prevState ||
          prevState.currentSet !== snapshot.currentSet ||
          prevState.status !== snapshot.status;

        // Guard against out-of-order unreliable P2P packets (anti-rubber-band)
        if (!isPhaseOrRoundJump && typeof snapshot.tickSeq === 'number') {
          if (snapshot.tickSeq <= this.lastAcceptedTickSeq) return;
        }
        if (typeof snapshot.tickSeq === 'number') {
          this.lastAcceptedTickSeq = snapshot.tickSeq;
        }

        this.model.applySnapshot(snapshot);
        const nextState = this.model.getState();
        const isRoundChanged = Boolean(!prevState || prevState.currentSet !== nextState.currentSet);
        this._syncGuestTargetsFromState(nextState, this.roomService.myUid, isRoundChanged);
        this._emitGuestVisualDiffs(prevState, nextState);
        this._prevGuestSnapshotMeta = {
          currentSet: nextState.currentSet,
          status: nextState.status,
          mapId: nextState.mapId,
          grid: nextState.grid.map((row) => [...row]),
          explosions: [...(nextState.explosions || [])],
          players: (nextState.players || []).map((p) => ({ ...p })),
        };
        if (snapshot.status === 'finished' && this.screen === 'play') {
          this._showResultScreen();
        }
      },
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
        this.rematchTriggered = false;
        this.lastAppliedBombSeq.clear();
        this.localBombSeq = 0;
        this.pendingPlaceBomb = false;
        this.lastSentInputSig = '';
        this._prevCountdownDigit = 0;
        this._prevGuestSnapshotMeta = null;
        this.lastAcceptedTickSeq = -1;
        this._resetGuestInterpolation();
        this.view.clearEffects();
        if (data.state && !this.roomService.isHost) {
          this.model.applySnapshot(data.state);
          this._syncGuestTargetsFromState(this.model.getState(), this.roomService.myUid, true);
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
        this.model.applySnapshot(data.state);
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
    this.remoteInputs = {};
    this.lastAppliedBombSeq.clear();
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this._prevGuestSnapshotMeta = null;
    this._prevCountdownDigit = 0;
    this.lastAcceptedTickSeq = -1;
    this._resetGuestInterpolation();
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
