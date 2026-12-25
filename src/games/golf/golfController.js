import {
  BOT_FUN_NAMES,
  MAX_DRAG_DISTANCE,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  PLAYER_COLORS,
  TEAM_MODES,
  WORLD_H,
  WORLD_W,
  getStrokeCallout,
} from './golfConstants.js';
import { GolfModel, predictAimPath } from './golfModel.js';
import { chooseGolfShot } from './golfAi.js';
import { GolfView } from './golfView.js';
import { GolfRoomService, normalizeRoomCode, sanitizePlayerName } from './golfRoomService.js';
import { sound } from '../../core/sound.js';

const NICKNAME_STORAGE_KEY = 'gameclassic_nickname';
const FIXED_SIM_DT_MS = 1000 / 60;
const MAX_SIM_FRAME_DT_MS = 100;
const MAX_SIM_STEPS_PER_TICK = 4;
const P2P_BROADCAST_INTERVAL_MS = 33; // ~30Hz
const MIN_CANCEL_DRAG_PX = 10;

/**
 * GolfController — Coordinates Mini Golf (2–6 players, Solo / 2v2 / 3v3)
 * with slingshot aiming + 1-bounce preview, Fixed-Timestep 60Hz Host loop,
 * 30Hz WebRTC P2P sync + Firebase fallback, and Scorecard rematch.
 */
export class GolfController {
  constructor({ onToast }) {
    this.model = new GolfModel();
    this.view = new GolfView();
    this.roomService = new GolfRoomService();
    this.onToast = onToast || (() => {});

    this.mode = 'bot'; // 'bot' | 'online'
    this.screen = 'setup'; // 'setup' | 'play' | 'result'
    this.selectedColor = PLAYER_COLORS[0].id;
    this.teamMode = TEAM_MODES.SOLO; // 'solo' | '2v2' | '3v3'
    this.myTeam = 'red';
    this.holeCount = 6;
    this.collision = true;
    this.botCount = 3;
    this.botDifficulty = 'medium';

    // Loop & fixed-timestep state
    this.rafId = null;
    this.lastFrameTime = 0;
    this.hostSimTimerId = null;
    this.hostLastSimTime = 0;
    this.hostSimAccumulator = 0;
    this.botNextShotAt = new Map();

    // Slingshot aiming state
    this.dragState = {
      active: false,
      pointerId: null,
      startX: 0,
      startY: 0,
      curX: 0,
      curY: 0,
    };
    this.localShotSeq = 0;

    // Online sync state
    this.onlineRoomData = null;
    this.lastAppliedShotSeq = new Map();
    this.lastSnapshotPushAt = 0;
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this.lastAcceptedTickSeq = -1;
    this._prevGuestState = null;
    this.guestTargetPlayers = new Map();
    this.guestRenderPlayers = new Map();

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
    // Mode tabs
    this.view.modeBotBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('bot');
    });
    this.view.modeOnlineBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('online');
    });

    // Color picker
    this.view.onColorSelect((colorId, scope) => {
      sound.playUiTap();
      this._handleColorSelect(colorId, scope);
    });

    // Team mode & Team pickers
    this.view.teamModeBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.teamMode = btn.dataset.teamMode || TEAM_MODES.SOLO;
        this._syncSetupUI();
        this._syncHostConfig();
      });
    });

    [this.view.pickRedBtn, this.view.pickBlueBtn].forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.myTeam = btn.dataset.team || 'red';
        this._syncSetupUI();
      });
    });

    [this.view.waitRedBtn, this.view.waitBlueBtn].forEach((btn) => {
      btn.addEventListener('click', async () => {
        sound.playUiTap();
        const team = btn.dataset.team || 'red';
        if (this.roomService.activeRoomCode) {
          const ok = await this.roomService.changeTeam(team);
          if (!ok) this.onToast('Đội này đã đầy!');
          else this.myTeam = team;
        }
      });
    });

    // Holes & Collision
    this.view.holesBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.holeCount = Number(btn.dataset.holes) || 6;
        this._syncSetupUI();
        this._syncHostConfig();
      });
    });

    this.view.collisionBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.collision = btn.dataset.collision === 'true';
        this._syncSetupUI();
        this._syncHostConfig();
      });
    });

    // Bot options
    this.view.botCountBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.botCount = Number(btn.dataset.bots) || 3;
        this._syncSetupUI();
      });
    });

    this.view.botDiffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.botDifficulty = btn.dataset.difficulty || 'medium';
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

    // Play & Result buttons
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

    // Slingshot Canvas pointer controls
    const canvas = this.view.canvasEl;
    if (canvas) {
      canvas.addEventListener('pointerdown', (e) => this._onCanvasPointerDown(e));
      window.addEventListener('pointermove', (e) => this._onCanvasPointerMove(e));
      window.addEventListener('pointerup', (e) => this._onCanvasPointerUp(e));
      window.addEventListener('pointercancel', () => this._cancelDrag());
      canvas.addEventListener('contextmenu', (e) => {
        if (this.dragState.active) {
          e.preventDefault();
          this._cancelDrag();
        }
      });
    }

    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.dragState.active) {
        this._cancelDrag();
      }
    });
  }

  _syncHostConfig() {
    if (this.mode === 'online' && this.roomService.isHost) {
      this.roomService.updateConfig({
        teamMode: this.teamMode,
        holeCount: this.holeCount,
        collision: this.collision,
      });
    }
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
    this.botNextShotAt.clear();
    this._cancelDrag();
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
      teamMode: this.teamMode,
      myTeam: this.myTeam,
      holeCount: this.holeCount,
      collision: this.collision,
      botCount: this.botCount,
      botDifficulty: this.botDifficulty,
    });
    if (!this.roomService.activeRoomCode) {
      this.view.updateColorPalette(this.selectedColor, new Set());
    }
  }

  async _handleColorSelect(colorId, scope) {
    if (scope === 'waiting' && this.roomService.activeRoomCode) {
      const ok = await this.roomService.changeColor(colorId);
      if (!ok) this.onToast('Màu này vừa có người khác chọn!');
      else this.selectedColor = colorId;
      return;
    }
    this.selectedColor = colorId;
    this.view.updateColorPalette(this.selectedColor, new Set());
  }

  // ==================== SLINGSHOT AIMING ====================

  _clientToWorld(clientX, clientY) {
    const rect = this.view.canvasEl.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    return {
      x: ((clientX - rect.left) / rect.width) * WORLD_W,
      y: ((clientY - rect.top) / rect.height) * WORLD_H,
    };
  }

  _getMyId() {
    return this.mode === 'online' ? this.roomService.myUid : 'human';
  }

  _onCanvasPointerDown(event) {
    if (this.screen !== 'play') return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;

    const myId = this._getMyId();
    const state = this.model.getState();
    if (state.status !== 'playing') return;

    const me = state.players.find((p) => p.id === myId);
    if (!me || me.holed || !me.isStopped) return;

    event.preventDefault();
    const pos = this._clientToWorld(event.clientX, event.clientY);
    this.dragState = {
      active: true,
      pointerId: event.pointerId,
      startX: me.x,
      startY: me.y,
      curX: pos.x,
      curY: pos.y,
    };
  }

  _onCanvasPointerMove(event) {
    if (!this.dragState.active || event.pointerId !== this.dragState.pointerId) return;
    const pos = this._clientToWorld(event.clientX, event.clientY);
    this.dragState.curX = pos.x;
    this.dragState.curY = pos.y;
  }

  _onCanvasPointerUp(event) {
    if (!this.dragState.active || event.pointerId !== this.dragState.pointerId) return;
    const aim = this._computeCurrentAim(this.model.getState(), this._getMyId());
    this._cancelDrag();

    if (!aim || !aim.valid) return;

    const myId = this._getMyId();
    if (this.mode === 'bot' || this.roomService.isHost) {
      const ok = this.model.shootBall(myId, aim.vx, aim.vy);
      if (ok) {
        sound.playGolfPutt(aim.powerRatio);
      }
    } else {
      // Online Guest sends shot immediately via P2P DataChannel (<5ms) or Firebase fallback
      this.localShotSeq += 1;
      sound.playGolfPutt(aim.powerRatio);
      this.roomService.sendShot({
        holeIndex: this.model.getState().holeIndex,
        shotSeq: this.localShotSeq,
        vx: Math.round(aim.vx * 10) / 10,
        vy: Math.round(aim.vy * 10) / 10,
      });
    }
  }

  _cancelDrag() {
    this.dragState.active = false;
    this.dragState.pointerId = null;
    this.view.updatePowerMeter(0);
  }

  _computeCurrentAim(state, myId) {
    if (!this.dragState.active || state.status !== 'playing') {
      this.view.updatePowerMeter(0);
      return null;
    }

    const me = state.players.find((p) => p.id === myId);
    if (!me || me.holed || !me.isStopped) {
      this._cancelDrag();
      return null;
    }

    const rawDx = me.x - this.dragState.curX;
    const rawDy = me.y - this.dragState.curY;
    const rawDist = Math.hypot(rawDx, rawDy);

    if (rawDist < MIN_CANCEL_DRAG_PX) {
      this.view.updatePowerMeter(0);
      return {
        active: true,
        valid: false,
        ballX: me.x,
        ballY: me.y,
        pullX: this.dragState.curX,
        pullY: this.dragState.curY,
        powerRatio: 0,
        path: { points: [], bounced: false, bouncePoint: null },
      };
    }

    const clampedDist = Math.min(MAX_DRAG_DISTANCE, rawDist);
    const powerRatio = clampedDist / MAX_DRAG_DISTANCE;
    const speed = MIN_SHOT_SPEED + powerRatio * (MAX_SHOT_SPEED - MIN_SHOT_SPEED);
    const nx = rawDx / rawDist;
    const ny = rawDy / rawDist;
    const vx = nx * speed;
    const vy = ny * speed;

    const pullX = me.x - nx * clampedDist;
    const pullY = me.y - ny * clampedDist;
    const path = predictAimPath(state.hole, me.x, me.y, vx, vy, state.elapsedMs || 0);

    this.view.updatePowerMeter(powerRatio);
    return {
      active: true,
      valid: true,
      ballX: me.x,
      ballY: me.y,
      pullX,
      pullY,
      powerRatio,
      vx,
      vy,
      path,
    };
  }

  // ==================== BOT MODE ====================

  _startBotMatch() {
    this._stopLoop();
    this.view.clearEffects();
    this.view.hideCallout();

    const rawName = this.view.nicknameInput.value;
    this._saveNickname(rawName);
    const humanName = sanitizePlayerName(rawName, 'Bạn');

    const usedColors = new Set([this.selectedColor]);
    const availableColors = PLAYER_COLORS.filter((c) => !usedColors.has(c.id));
    const shuffledNames = [...BOT_FUN_NAMES].sort(() => Math.random() - 0.5);

    const isTeamMode = this.teamMode !== TEAM_MODES.SOLO;
    const totalPlayers =
      this.teamMode === TEAM_MODES.TEAM_2V2
        ? 4
        : this.teamMode === TEAM_MODES.TEAM_3V3
          ? 6
          : 1 + this.botCount;
    const perTeam = totalPlayers / 2;

    const players = [
      {
        id: 'human',
        name: humanName,
        color: this.selectedColor,
        team: isTeamMode ? this.myTeam : 'solo',
        isBot: false,
      },
    ];

    let redCount = isTeamMode && this.myTeam === 'red' ? 1 : 0;
    let blueCount = isTeamMode && this.myTeam === 'blue' ? 1 : 0;

    for (let i = 0; i < totalPlayers - 1; i += 1) {
      let botTeam = 'solo';
      if (isTeamMode) {
        if (redCount < perTeam) {
          botTeam = 'red';
          redCount += 1;
        } else {
          botTeam = 'blue';
          blueCount += 1;
        }
      }
      const botColor =
        availableColors[i % availableColors.length]?.id ||
        PLAYER_COLORS[(i + 1) % PLAYER_COLORS.length].id;
      players.push({
        id: `bot_${i + 1}`,
        name: shuffledNames[i % shuffledNames.length] || `Bot ${i + 1}`,
        color: botColor,
        team: botTeam,
        isBot: true,
        botDifficulty: this.botDifficulty,
      });
    }

    this.model.initMatch({
      players,
      teamMode: this.teamMode,
      holeCount: this.holeCount,
      collision: this.collision,
    });

    this.screen = 'play';
    this.view.showScreen('play');
    this.view.showArenaOverlay('');
    this.view.updateNetworkBadge(null, false);
    this._startGameLoop();
  }

  _startGameLoop() {
    this._stopLoop();
    this.lastFrameTime = performance.now();

    // Online Host runs Fixed-Timestep 60Hz simulation loop decoupled from rAF
    if (this.mode === 'online' && this.roomService.isHost) {
      this.hostLastSimTime = performance.now();
      this.hostSimAccumulator = 0;
      this.hostSimTimerId = setInterval(() => this._tickHostFixedSim(), 16);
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

  _stepBotFrame(dtMs, nowMs) {
    const preState = this.model.getState();
    if (preState.status === 'playing') {
      preState.players.forEach((p) => {
        if (!p.isBot || p.holed || !p.isStopped) return;
        const readyAt = this.botNextShotAt.get(p.id);
        if (!readyAt) {
          this.botNextShotAt.set(p.id, nowMs + 650 + Math.random() * 450);
          return;
        }
        if (nowMs >= readyAt) {
          this.botNextShotAt.delete(p.id);
          const shot = chooseGolfShot(this.model, p.id, p.botDifficulty || this.botDifficulty);
          if (shot) {
            this.model.shootBall(p.id, shot.vx, shot.vy);
          }
        }
      });
    }

    const { events } = this.model.step(dtMs);
    this._handleModelEvents(events, 'human');

    const state = this.model.getState();
    const aim = this._computeCurrentAim(state, 'human');
    this._renderPlayState(state, 'human', aim, nowMs);

    if (state.status === 'finished') {
      this._showResultScreen();
    }
  }

  _tickHostFixedSim() {
    if (this.screen !== 'play' || this.mode !== 'online' || !this.roomService.isHost) return;

    const nowMs = performance.now();
    const elapsed = Math.min(MAX_SIM_FRAME_DT_MS, Math.max(0, nowMs - this.hostLastSimTime));
    this.hostLastSimTime = nowMs;
    this.hostSimAccumulator += elapsed;

    const myUid = this.roomService.myUid;
    let steps = 0;
    let hasImportantEvent = false;

    while (this.hostSimAccumulator >= FIXED_SIM_DT_MS && steps < MAX_SIM_STEPS_PER_TICK) {
      this.hostSimAccumulator -= FIXED_SIM_DT_MS;
      steps += 1;

      const { events } = this.model.step(FIXED_SIM_DT_MS);
      this._handleModelEvents(events, myUid);

      if (events.some((ev) => ev.type === 'hole_end' || ev.type === 'match_end')) {
        hasImportantEvent = true;
      }
      if (this.model.getState().status === 'finished') break;
    }

    const state = this.model.getState();

    if (hasImportantEvent || nowMs - this.lastSnapshotPushAt >= P2P_BROADCAST_INTERVAL_MS) {
      this.lastSnapshotPushAt = nowMs;
      this.roomService.publishState(this.model.exportSnapshot(), {
        forceFirebase: hasImportantEvent,
      });
    }

    if (state.status === 'finished') {
      this._showResultScreen();
    }
  }

  _renderOnlineFrame(dtMs, nowMs) {
    const myUid = this.roomService.myUid;
    if (this.roomService.isHost) {
      const state = this.model.getState();
      const aim = this._computeCurrentAim(state, myUid);
      this._renderPlayState(state, myUid, aim, nowMs);
      if (state.status === 'finished') {
        this._showResultScreen();
      }
    } else {
      const rawState = this.model.getState();
      const smoothState = this._stepGuestInterpolation(rawState, dtMs);
      const aim = this._computeCurrentAim(smoothState, myUid);
      this._renderPlayState(smoothState, myUid, aim, nowMs);
      if (rawState.status === 'finished') {
        this._showResultScreen();
      }
    }
  }

  _handleModelEvents(events = [], myId) {
    events.forEach((ev) => {
      if (ev.type === 'bounce' || ev.type === 'ball_hit') {
        if (ev.x != null && ev.y != null) this.view.spawnBounceSparks(ev.x, ev.y);
        if (ev.playerId === myId || ev.type === 'ball_hit') {
          sound.playGolfBounce(ev.type === 'ball_hit');
          this.view.addTrauma(0.14);
        }
      } else if (ev.type === 'boost') {
        if (ev.playerId === myId) sound.playGolfBoost();
      } else if (ev.type === 'water') {
        this.view.spawnSplash(ev.x, ev.y);
        if (ev.playerId === myId) {
          sound.playGolfWater();
          this.view.addTrauma(0.32);
          this.view.showCallout('RƠI NƯỚC! +1 GẬY', 'warn');
        }
      } else if (ev.type === 'portal') {
        this.view.spawnPortalBurst(ev.x, ev.y, ev.color);
        if (ev.playerId === myId) sound.playGolfPortal();
      } else if (ev.type === 'holed') {
        this.view.spawnConfetti(ev.x, ev.y);
        if (ev.playerId === myId) {
          const callout = getStrokeCallout(ev.strokes, ev.par);
          sound.playGolfCup(callout.tier);
          this.view.showCallout(callout.label, callout.tier);
        }
      } else if (ev.type === 'match_end') {
        setTimeout(() => sound.playWin(), 280);
      }
    });
  }

  _renderPlayState(state, myId, aim, nowMs) {
    this.view.updateHud(state, myId);
    this.view.renderLiveScores(state, myId);
    this.view.renderFrame({ state, myId, aimState: aim, nowMs });

    if (state.status === 'intermission') {
      const sec = Math.max(1, Math.ceil((state.intermissionRemainingMs || 0) / 1000));
      this.view.showArenaOverlay(
        `Hoàn thành Hố ${state.holeIndex + 1}/${state.holeCount}!`,
        `Sang hố tiếp theo sau ${sec}s...`
      );
    } else {
      this.view.showArenaOverlay('');
    }
  }

  _showResultScreen() {
    this._stopLoop();
    this.view.showArenaOverlay('');
    this.screen = 'result';
    this.view.showScreen('result');

    this.view.renderScorecard({
      scorecard: this.model.getScorecard(),
      mode: this.mode,
      myUid: this._getMyId(),
      onlinePlayers: this.onlineRoomData?.players || null,
    });
  }

  // ==================== ONLINE SYNC & INTERPOLATION ====================

  _resetGuestInterpolation() {
    this.guestTargetPlayers.clear();
    this.guestRenderPlayers.clear();
  }

  _syncGuestTargets(nextState, isHoleChanged) {
    if (isHoleChanged) {
      this._resetGuestInterpolation();
      this.view.clearEffects();
    }
    (nextState.players || []).forEach((p) => {
      this.guestTargetPlayers.set(p.id, { x: p.x, y: p.y, vx: p.vx, vy: p.vy });
      const cur = this.guestRenderPlayers.get(p.id);
      if (!cur || Math.hypot(cur.x - p.x, cur.y - p.y) > 130) {
        this.guestRenderPlayers.set(p.id, { x: p.x, y: p.y });
      }
    });
  }

  _stepGuestInterpolation(rawState, dtMs) {
    const dtSec = dtMs / 1000;
    const isP2P = this.roomService.getNetworkStatus?.().mode === 'p2p';
    const blend = 1 - Math.exp(-(isP2P ? 22 : 14) * dtSec);

    const smoothPlayers = (rawState.players || []).map((p) => {
      const target = this.guestTargetPlayers.get(p.id) || p;
      let cur = this.guestRenderPlayers.get(p.id);
      if (!cur) {
        cur = { x: target.x, y: target.y };
        this.guestRenderPlayers.set(p.id, cur);
      } else {
        cur.x += (target.x - cur.x) * blend;
        cur.y += (target.y - cur.y) * blend;
      }
      return { ...p, x: cur.x, y: cur.y };
    });

    return { ...rawState, players: smoothPlayers };
  }

  _emitGuestVisualDiffs(prevState, nextState, myUid) {
    if (!prevState || !nextState || prevState.holeIndex !== nextState.holeIndex) return;
    const prevById = new Map((prevState.players || []).map((p) => [p.id, p]));
    (nextState.players || []).forEach((p) => {
      const prev = prevById.get(p.id);
      if (!prev) return;
      if (!prev.holed && p.holed && nextState.hole?.cup) {
        this.view.spawnConfetti(nextState.hole.cup.x, nextState.hole.cup.y);
        if (p.id === myUid) {
          const callout = getStrokeCallout(p.strokes, nextState.hole.par);
          sound.playGolfCup(callout.tier);
          this.view.showCallout(callout.label, callout.tier);
        }
      }
    });
  }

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
        teamMode: this.teamMode,
        holeCount: this.holeCount,
        collision: this.collision,
      });
      this.selectedColor = res.colorId;
      this.myTeam = res.team || 'solo';
      this._enterOnlineRoom(res.roomCode);
      this.onToast(`Đã tạo phòng Mini Golf ${res.roomCode}!`);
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
    const playerName = sanitizePlayerName(rawName, 'Tay golf');

    try {
      const res = await this.roomService.joinRoom(code, {
        playerName,
        preferredColorId: this.selectedColor,
      });
      this.selectedColor = res.colorId;
      this.myTeam = res.team || 'solo';
      this._enterOnlineRoom(res.roomCode);
      this.onToast(`Đã vào phòng ${res.roomCode}!`);
    } catch (err) {
      this.view.setFeedback(err.message || 'Không thể vào phòng.');
    }
  }

  _enterOnlineRoom(roomCode) {
    this.onlineRoomData = null;
    this.lastAppliedShotSeq.clear();
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this.localShotSeq = 0;
    this.lastAcceptedTickSeq = -1;
    this._prevGuestState = null;
    this._resetGuestInterpolation();

    const url = new URL(window.location.href);
    url.searchParams.set('game', 'golf');
    url.searchParams.set('room', roomCode);
    window.history.replaceState({}, '', url.toString());

    this._syncSetupUI();

    this.roomService.subscribeRoom(roomCode, {
      onRoomUpdate: (data) => this._handleOnlineRoomUpdate(data),
      onShotReceived: (uid, shot) => {
        if (!this.roomService.isHost || !shot) return;
        const state = this.model.getState();
        if (shot.holeIndex !== state.holeIndex) return;
        const prevSeq = this.lastAppliedShotSeq.get(uid) || 0;
        const curSeq = Number(shot.shotSeq) || 0;
        if (curSeq <= prevSeq) return;
        this.lastAppliedShotSeq.set(uid, curSeq);
        this.model.shootBall(uid, Number(shot.vx) || 0, Number(shot.vy) || 0);
      },
      onStateUpdate: (snapshot) => {
        if (!snapshot || this.roomService.isHost) return;
        const prev = this._prevGuestState;
        const isJump =
          !prev || prev.holeIndex !== snapshot.holeIndex || prev.status !== snapshot.status;
        if (!isJump && typeof snapshot.tickSeq === 'number' && snapshot.tickSeq <= this.lastAcceptedTickSeq) {
          return;
        }
        if (typeof snapshot.tickSeq === 'number') {
          this.lastAcceptedTickSeq = snapshot.tickSeq;
        }

        this.model.applySnapshot(snapshot);
        const next = this.model.getState();
        const isHoleChanged = Boolean(!prev || prev.holeIndex !== next.holeIndex);
        this._syncGuestTargets(next, isHoleChanged);
        this._emitGuestVisualDiffs(prev, next, this.roomService.myUid);
        this._prevGuestState = {
          holeIndex: next.holeIndex,
          status: next.status,
          players: (next.players || []).map((p) => ({ ...p })),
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
    const config = data.config || { teamMode: 'solo', holeCount: 6, collision: true };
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
        canStart: this.roomService.canStartMatch(data),
      });
      return;
    }

    if (status === 'playing' || status === 'intermission') {
      const matchSeq = Number(data.matchSeq || 1);
      if (matchSeq !== this.lastOnlineMatchSeq || this.screen !== 'play') {
        this.lastOnlineMatchSeq = matchSeq;
        this.rematchTriggered = false;
        this.lastAppliedShotSeq.clear();
        this.lastAcceptedTickSeq = -1;
        this._prevGuestState = null;
        this._resetGuestInterpolation();
        this.view.clearEffects();
        if (data.state && !this.roomService.isHost) {
          this.model.applySnapshot(data.state);
          this._syncGuestTargets(this.model.getState(), true);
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
        this.view.renderScorecard({
          scorecard: this.model.getScorecard(),
          mode: 'online',
          myUid: this.roomService.myUid,
          onlinePlayers: players,
        });
      }

      const entries = Object.entries(players);
      const allVoted = entries.length >= 2 && entries.every(([, p]) => Boolean(p.rematch));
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
        team: p.team || 'solo',
        isBot: false,
        joinedAt: p.joinedAt || 0,
      }))
      .sort((a, b) => a.joinedAt - b.joinedAt);

    const cfg = this.onlineRoomData.config || {
      teamMode: this.teamMode,
      holeCount: this.holeCount,
      collision: this.collision,
    };

    this.view.clearEffects();
    this.model.initMatch({
      players: playerList,
      teamMode: cfg.teamMode || 'solo',
      holeCount: cfg.holeCount || 6,
      collision: cfg.collision !== false,
    });
    this.lastAppliedShotSeq.clear();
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
    this.lastAppliedShotSeq.clear();
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this.lastAcceptedTickSeq = -1;
    this._prevGuestState = null;
    this._resetGuestInterpolation();
    this.view.updateNetworkBadge(null, false);

    const url = new URL(window.location.href);
    let urlChanged = false;
    if (url.searchParams.get('game') === 'golf') {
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
      this.onToast('Đã rời phòng Mini Golf.');
    }
  }

  async _copyInviteLink() {
    if (!this.roomService.activeRoomCode) return;
    const url = new URL(window.location.href);
    url.searchParams.set('game', 'golf');
    url.searchParams.set('room', this.roomService.activeRoomCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      this.onToast('Đã copy link mời phòng Mini Golf!');
    } catch {
      this.onToast(`Mã phòng của bạn: ${this.roomService.activeRoomCode}`);
    }
  }
}
