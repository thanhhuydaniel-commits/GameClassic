import {
  COLOR_BY_ID,
  PLAYER_COLORS,
  SPAWN_TIMING,
  randomBetween,
} from './shooterConstants.js';
import { ShooterModel } from './shooterModel.js';
import { ShooterAi } from './shooterAi.js';
import { ShooterView } from './shooterView.js';
import { ShooterRoomService } from './shooterRoomService.js';
import { normalizeRoomCode, sanitizePlayerName } from '../../core/roomService.js';
import { sound } from '../../core/sound.js';

const NICKNAME_STORAGE_KEY = 'gameclassic_nickname';

/**
 * ShooterController — Coordinates 2–6 player Target Shootout (Bot & Online modes).
 */
export class ShooterController {
  constructor({ onToast }) {
    this.model = new ShooterModel();
    this.view = new ShooterView();
    this.roomService = new ShooterRoomService();
    this.onToast = onToast || (() => {});

    this.mode = 'bot'; // 'bot' | 'online' (NO same-device mode)
    this.screen = 'setup'; // 'setup' | 'play' | 'result'
    this.selectedColor = PLAYER_COLORS[0].id;
    this.duration = 30;
    this.totalSets = 3;
    this.botCount = 3; // Total 4 players default (1 human + 3 bots)
    this.botDifficulty = 'medium';

    this.ai = new ShooterAi({
      difficulty: this.botDifficulty,
      onBotShoot: (targetId, botId) => this._handleLocalClaim(targetId, botId),
    });

    // Timers
    this.spawnTimerId = null;
    this.tickTimerId = null;
    this.intermissionTimerId = null;
    this.expiryTimers = new Map();
    this.setEndsAt = 0;

    // Online state
    this.onlineRoomData = null;
    this.knownClaimedTargets = new Set();
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this.lastCursorPushAt = 0;

    this._loadSavedNickname();
    this._bindEvents();
    this._syncSetupUI();
  }

  _loadSavedNickname() {
    try {
      const saved = localStorage.getItem(NICKNAME_STORAGE_KEY) || '';
      if (saved) this.view.nicknameInput.value = saved;
    } catch {
      // Ignore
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
        if (this.mode === 'online' && this.roomService.isHost) {
          this.roomService.updateConfig({ duration: this.duration, totalSets: this.totalSets });
        }
      });
    });

    this.view.setBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.totalSets = Number(btn.dataset.sets);
        this._syncSetupUI();
        if (this.mode === 'online' && this.roomService.isHost) {
          this.roomService.updateConfig({ duration: this.duration, totalSets: this.totalSets });
        }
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
        this.ai.setDifficulty(this.botDifficulty);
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
    this.view.onTargetClick((targetId) => this._handlePlayerClickTarget(targetId));
    this.view.onArenaPointer({
      onMove: ({ x, y }) => this._handleLocalPointerMove(x, y),
      onLeave: () => this._handleLocalPointerLeave(),
      onShootPulse: () => {
        const myId = this.mode === 'online' ? this.roomService.myUid : 'human';
        if (myId) this.view.pulseReticle(myId);
      },
    });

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
  }

  openSetupScreen() {
    this._stopAllTimers();
    this.screen = 'setup';
    this.view.showScreen('setup');
    this._syncSetupUI();
  }

  async exitToSetup() {
    this._stopAllTimers();
    this.view.clearArenaTargets();
    this.view.clearAllCursors();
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
    this._stopAllTimers();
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
    });
    if (!this.roomService.activeRoomCode) {
      this.view.updateColorPalette(this.selectedColor, new Set());
    }
  }

  async _handleColorSelect(colorId, scope) {
    if (scope === 'waiting' && this.roomService.activeRoomCode) {
      const ok = await this.roomService.selectColor(colorId);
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

  _stopAllTimers() {
    if (this.spawnTimerId) clearTimeout(this.spawnTimerId);
    if (this.tickTimerId) clearInterval(this.tickTimerId);
    if (this.intermissionTimerId) clearTimeout(this.intermissionTimerId);
    this.spawnTimerId = null;
    this.tickTimerId = null;
    this.intermissionTimerId = null;
    this.expiryTimers.forEach((id) => clearTimeout(id));
    this.expiryTimers.clear();
    this.ai.clearAll();
  }

  // ==================== BOT MODE ====================

  _startBotMatch() {
    this._stopAllTimers();
    const rawName = this.view.nicknameInput.value;
    this._saveNickname(rawName);
    const humanName = sanitizePlayerName(rawName, 'Bạn');

    this.model.initBotMatch({
      humanName,
      humanColor: this.selectedColor,
      botCount: this.botCount,
      duration: this.duration,
      totalSets: this.totalSets,
    });
    this.ai.setDifficulty(this.botDifficulty);

    this.screen = 'play';
    this.view.showScreen('play');
    this.view.updateNetworkBadge(null, false);
    this._beginBotSet(1);
  }

  _beginBotSet(setNumber) {
    this._stopAllTimers();
    this.model.currentSet = setNumber;
    this.model.clearTargets();
    this.view.clearArenaTargets();
    this.view.showArenaOverlay('');

    this.setEndsAt = Date.now() + this.duration * 1000;
    this.view.updateHud({
      currentSet: setNumber,
      totalSets: this.totalSets,
      timeLeftSec: this.duration,
    });
    this.view.renderLiveScores(this.model.getRankedPlayers(), 'human');

    // Spawn first target immediately so arena feels alive right away
    this._spawnBotTarget();
    this._scheduleNextBotSpawn();

    this.tickTimerId = setInterval(() => {
      const remaining = (this.setEndsAt - Date.now()) / 1000;
      this.view.updateHud({
        currentSet: this.model.currentSet,
        totalSets: this.totalSets,
        timeLeftSec: remaining,
      });
      if (remaining <= 0) {
        this._finishBotSet();
      }
    }, 150);
  }

  _scheduleNextBotSpawn() {
    const delay = randomBetween(SPAWN_TIMING.minIntervalMs, SPAWN_TIMING.maxIntervalMs);
    this.spawnTimerId = setTimeout(() => {
      if (this.screen !== 'play' || this.mode !== 'bot') return;
      if (Date.now() >= this.setEndsAt) return;

      if (this.model.targets.size < SPAWN_TIMING.maxActiveTargets) {
        this._spawnBotTarget();
        if (
          Math.random() < SPAWN_TIMING.doubleSpawnChance &&
          this.model.targets.size < SPAWN_TIMING.maxActiveTargets
        ) {
          this._spawnBotTarget();
        }
      }
      this._scheduleNextBotSpawn();
    }, delay);
  }

  _spawnBotTarget() {
    const target = this.model.createTarget();
    this.view.renderTarget(target);

    const bots = this.model.players.filter((p) => p.isBot);
    this.ai.onTargetSpawned(target, bots);

    const ttl = Math.max(200, target.expiresAt - Date.now());
    const expId = setTimeout(() => {
      this.expiryTimers.delete(target.id);
      this.model.removeTarget(target.id);
      this.view.removeTargetElement(target.id);
    }, ttl);
    this.expiryTimers.set(target.id, expId);
  }

  _handleLocalPointerMove(x, y) {
    if (this.screen !== 'play') return;
    const isOnline = this.mode === 'online';
    const myId = isOnline ? this.roomService.myUid : 'human';
    if (!myId) return;

    const me = this.model.players.find((p) => p.id === myId);
    const colorId = me?.color || this.selectedColor;
    const colorHex = (COLOR_BY_ID[colorId] || PLAYER_COLORS[0]).hex;
    const myName = me?.name || sanitizePlayerName(this.view.nicknameInput.value, 'Bạn');

    // Update own reticle at 60fps locally
    this.view.updatePlayerCursor({
      id: myId,
      name: myName,
      colorHex,
      x,
      y,
      active: true,
      isMe: true,
    });

    // Broadcast live cursor: ~55Hz via WebRTC P2P DataChannel, or ~16Hz fallback Firebase
    if (isOnline && this.onlineRoomData?.status === 'playing') {
      const now = Date.now();
      const isP2P = this.roomService.getNetworkStatus?.().mode === 'p2p';
      const minIntervalMs = isP2P ? 18 : 65;
      if (now - this.lastCursorPushAt >= minIntervalMs) {
        this.lastCursorPushAt = now;
        this.roomService.updateCursor({ x, y, active: true });
      }
    }
  }

  _handleLocalPointerLeave() {
    const isOnline = this.mode === 'online';
    const myId = isOnline ? this.roomService.myUid : 'human';
    if (myId) {
      this.view.removePlayerCursor(myId);
    }
    if (isOnline && this.roomService.activeRoomCode) {
      this.roomService.updateCursor({ x: 50, y: 50, active: false });
    }
  }

  _handleLocalClaim(targetId, playerId) {
    if (this.screen !== 'play' || this.mode !== 'bot') return;
    const res = this.model.claimLocalTarget(targetId, playerId);
    if (!res) return;

    const expId = this.expiryTimers.get(targetId);
    if (expId) {
      clearTimeout(expId);
      this.expiryTimers.delete(targetId);
    }

    this.view.removeTargetElement(targetId);
    const { target, player } = res;
    const colorHex = (COLOR_BY_ID[player?.color] || PLAYER_COLORS[0]).hex;
    const isBomb = target.type === 'bomb';

    // Show Bot reticle snapping to target and pulsing on shot
    if (player?.isBot) {
      this.view.updatePlayerCursor({
        id: player.id,
        name: player.name,
        colorHex,
        x: target.x,
        y: target.y,
        active: true,
        isMe: false,
      });
      this.view.pulseReticle(player.id);
    }

    this.view.spawnHitEffect({
      x: target.x,
      y: target.y,
      points: target.points,
      colorHex,
      isBomb: isBomb && playerId === 'human',
    });

    if (playerId === 'human') {
      if (isBomb) sound.playBombHit();
      else sound.playTargetHit(target.points);
    }

    this.view.renderLiveScores(this.model.getRankedPlayers(), 'human');
  }

  _finishBotSet() {
    this._stopAllTimers();
    this.model.clearTargets();
    this.view.clearArenaTargets();

    if (this.model.currentSet < this.totalSets) {
      const nextSet = this.model.currentSet + 1;
      const leader = this.model.getRankedPlayers()[0];
      this.view.showArenaOverlay(
        `Hết Set ${this.model.currentSet}/${this.totalSets}!`,
        `Đang dẫn đầu: ${leader.name} (${leader.score} điểm) — Chuẩn bị Set ${nextSet}...`
      );
      this.intermissionTimerId = setTimeout(() => {
        if (this.screen === 'play' && this.mode === 'bot') {
          this._beginBotSet(nextSet);
        }
      }, 2400);
      return;
    }

    // All sets completed -> Leaderboard
    this.view.clearAllCursors();
    sound.playWin();
    this.screen = 'result';
    this.view.showScreen('result');
    this.view.renderLeaderboard({
      rankedPlayers: this.model.getRankedPlayers(),
      mode: 'bot',
      myUid: 'human',
    });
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

    this.view.createRoomBtn.disabled = true;
    try {
      const { roomCode, colorId } = await this.roomService.createRoom({
        playerName: rawName,
        colorId: this.selectedColor,
        duration: this.duration,
        totalSets: this.totalSets,
      });
      this.selectedColor = colorId;
      this._subscribeOnlineRoom(roomCode);
      this.onToast(`Đã tạo phòng Bắn Bia ${roomCode}!`);
    } catch (err) {
      this.view.setFeedback(err.message || 'Không thể tạo phòng.');
    } finally {
      this.view.createRoomBtn.disabled = !this.roomService.isAvailable();
    }
  }

  async _handleJoinRoom(rawCode) {
    this.view.setFeedback('');
    const rawName = this.view.nicknameInput.value;
    this._saveNickname(rawName);
    const code = normalizeRoomCode(rawCode);
    if (code.length < 4) {
      this.view.setFeedback('Vui lòng nhập mã phòng gồm 4 chữ số.');
      return;
    }

    try {
      const { roomCode, colorId } = await this.roomService.joinRoom(code, {
        playerName: rawName,
        preferredColorId: this.selectedColor,
      });
      this.selectedColor = colorId;
      this._subscribeOnlineRoom(roomCode);
      this.onToast(`Đã vào phòng ${roomCode}!`);
    } catch (err) {
      this.view.setFeedback(err.message || 'Không thể vào phòng.');
    }
  }

  _subscribeOnlineRoom(roomCode) {
    this.onlineRoomData = null;
    this.knownClaimedTargets.clear();
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;

    const url = new URL(window.location.href);
    url.searchParams.set('game', 'shooter');
    url.searchParams.set('room', roomCode);
    window.history.replaceState({}, '', url.toString());

    this.view.setModeUI({
      mode: 'online',
      firebaseReady: true,
      inOnlineRoom: true,
    });

    this.roomService.subscribeRoom(roomCode, {
      onRoomUpdate: (data) => this._handleOnlineRoomUpdate(data),
      onCursorsUpdate: (cursorsMap) => {
        if (this.screen === 'play' && this.onlineRoomData?.status === 'playing') {
          this._syncRemoteCursors(cursorsMap || {}, this.onlineRoomData.players || {});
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

  async _handleToggleReady() {
    if (!this.onlineRoomData || !this.roomService.myUid) return;
    const cur = Boolean(this.onlineRoomData.players?.[this.roomService.myUid]?.ready);
    try {
      await this.roomService.setReady(!cur);
    } catch (err) {
      this.view.setFeedback(err.message || 'Không thể cập nhật trạng thái Sẵn sàng.');
    }
  }

  async _handleHostStartOnlineMatch() {
    if (!this.roomService.isHost || !this.onlineRoomData) return;
    const players = this.onlineRoomData.players || {};
    const list = Object.values(players);
    if (list.length < 2 || !list.every((p) => p.ready)) {
      this.onToast('Cần tối thiểu 2 người và tất cả cùng Sẵn sàng!');
      return;
    }
    const cfg = this.onlineRoomData.config || { duration: this.duration, totalSets: this.totalSets };
    await this.roomService.hostStartSet({
      currentSet: 1,
      duration: cfg.duration,
      matchSeq: (this.onlineRoomData.matchSeq || 1) + 1,
      resetPlayerUids: Object.keys(players),
    });
  }

  _handleOnlineRoomUpdate(data) {
    this.onlineRoomData = data;
    this.model.setPlayersFromOnline(data.players || {});
    this.model.duration = data.config?.duration || 30;
    this.model.totalSets = data.config?.totalSets || 3;
    this.model.currentSet = data.currentSet || 1;

    // 1. Waiting room
    if (data.status === 'waiting') {
      this._stopAllTimers();
      this.rematchTriggered = false;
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
        players: data.players || {},
        config: data.config,
        usedColors: data.usedColors || {},
      });
      return;
    }

    // 2. Playing or Intermission
    if (data.status === 'playing' || data.status === 'intermission') {
      this.rematchTriggered = false;
      if (data.matchSeq !== this.lastOnlineMatchSeq) {
        this.lastOnlineMatchSeq = data.matchSeq;
        this.knownClaimedTargets.clear();
        this.view.clearArenaTargets();
      }
      if (this.screen !== 'play') {
        this.screen = 'play';
        this.view.showScreen('play');
        this.view.updateNetworkBadge(this.roomService.getNetworkStatus?.(), true);
      }

      this.view.renderLiveScores(this.model.getRankedPlayers(), this.roomService.myUid);

      if (data.status === 'intermission') {
        this._stopAllTimers();
        this.view.clearArenaTargets();
        const leader = this.model.getRankedPlayers()[0];
        this.view.showArenaOverlay(
          `Hết Set ${data.currentSet}/${this.model.totalSets}!`,
          leader ? `Đang dẫn đầu: ${leader.name} (${leader.score} điểm)` : 'Chuẩn bị set tiếp theo...'
        );
        return;
      }

      // Active playing set
      this.view.showArenaOverlay('');
      this.setEndsAt = data.setEndsAt || Date.now() + this.model.duration * 1000;
      this._syncOnlineTargets(data.targets || {});
      this._syncRemoteCursors(data.cursors || {}, data.players || {});

      if (!this.tickTimerId) {
        this._startOnlineSetLoop();
      }
      return;
    }

    // 3. Finished -> Podium + Unanimous N/N Rematch check
    if (data.status === 'finished') {
      this._stopAllTimers();
      this.view.clearArenaTargets();
      this.view.clearAllCursors();
      if (this.screen !== 'result') {
        sound.playWin();
        this.screen = 'result';
        this.view.showScreen('result');
      }

      const ranked = this.model.getRankedPlayers();
      this.view.renderLeaderboard({
        rankedPlayers: ranked,
        mode: 'online',
        myUid: this.roomService.myUid,
      });

      // Unanimous N/N rematch: ONLY start when 100% of players in room voted rematch!
      const allVotedRematch = ranked.length >= 2 && ranked.every((p) => p.rematch);
      if (allVotedRematch && this.roomService.isHost && !this.rematchTriggered) {
        this.rematchTriggered = true;
        this.roomService.hostStartSet({
          currentSet: 1,
          duration: this.model.duration,
          matchSeq: (data.matchSeq || 1) + 1,
          resetPlayerUids: ranked.map((p) => p.id),
        });
      }
    }
  }

  _syncOnlineTargets(targetsObj) {
    const activeIds = new Set();
    const now = Date.now();

    Object.entries(targetsObj).forEach(([id, t]) => {
      if (t.claimedBy) {
        if (!this.knownClaimedTargets.has(id)) {
          this.knownClaimedTargets.add(id);
          const claimer = this.onlineRoomData?.players?.[t.claimedBy];
          const colorHex = (COLOR_BY_ID[claimer?.color] || PLAYER_COLORS[0]).hex;
          this.view.spawnHitEffect({
            x: t.x,
            y: t.y,
            points: t.points,
            colorHex,
            isBomb: t.type === 'bomb' && t.claimedBy === this.roomService.myUid,
          });
        }
        this.view.removeTargetElement(id);
        return;
      }

      if (t.expiresAt && now > t.expiresAt + 150) {
        this.view.removeTargetElement(id);
        return;
      }

      activeIds.add(id);
      this.view.renderTarget({ id, ...t });
    });

    // Clean up removed targets
    for (const existingId of Array.from(this.view.targetElements.keys())) {
      if (!activeIds.has(existingId)) {
        this.view.removeTargetElement(existingId);
      }
    }
  }

  _syncRemoteCursors(cursorsObj, playersObj) {
    const myUid = this.roomService.myUid;
    const activeRemoteIds = new Set();

    Object.entries(cursorsObj).forEach(([uid, cursor]) => {
      if (uid === myUid || !cursor?.active) return;
      const p = playersObj[uid];
      if (!p) return;
      activeRemoteIds.add(uid);
      const colorHex = (COLOR_BY_ID[p.color] || PLAYER_COLORS[0]).hex;
      this.view.updatePlayerCursor({
        id: uid,
        name: p.name,
        colorHex,
        x: cursor.x,
        y: cursor.y,
        active: true,
        isMe: false,
      });
    });

    for (const existingId of Array.from(this.view.cursorElements.keys())) {
      if (existingId !== myUid && !activeRemoteIds.has(existingId)) {
        this.view.removePlayerCursor(existingId);
      }
    }
  }

  _startOnlineSetLoop() {
    this.tickTimerId = setInterval(() => {
      if (this.screen !== 'play' || this.mode !== 'online') return;
      const remaining = (this.setEndsAt - Date.now()) / 1000;
      this.view.updateHud({
        currentSet: this.model.currentSet,
        totalSets: this.model.totalSets,
        timeLeftSec: remaining,
      });

      if (remaining <= 0 && this.roomService.isHost) {
        this._hostFinishOnlineSet();
      }
    }, 150);

    if (this.roomService.isHost) {
      this._hostSpawnOnlineTarget();
      this._scheduleNextOnlineSpawn();
    }
  }

  _scheduleNextOnlineSpawn() {
    const delay = randomBetween(SPAWN_TIMING.minIntervalMs, SPAWN_TIMING.maxIntervalMs);
    this.spawnTimerId = setTimeout(() => {
      if (!this.roomService.isHost || this.onlineRoomData?.status !== 'playing') return;
      if (Date.now() >= this.setEndsAt) return;

      const currentCount = this.view.targetElements.size;
      if (currentCount < SPAWN_TIMING.maxActiveTargets) {
        this._hostSpawnOnlineTarget();
      }
      this._scheduleNextOnlineSpawn();
    }, delay);
  }

  async _hostSpawnOnlineTarget() {
    const target = this.model.createTarget();
    try {
      await this.roomService.hostSpawnTarget(target);
      const ttl = Math.max(200, target.expiresAt - Date.now());
      const expId = setTimeout(() => {
        this.expiryTimers.delete(target.id);
        this.roomService.hostRemoveTarget(target.id);
      }, ttl);
      this.expiryTimers.set(target.id, expId);
    } catch {
      // Ignore transient spawn error
    }
  }

  async _hostFinishOnlineSet() {
    this._stopAllTimers();
    const curSet = this.model.currentSet;
    const totalSets = this.model.totalSets;

    if (curSet < totalSets) {
      await this.roomService.hostSetStatus('intermission');
      this.intermissionTimerId = setTimeout(() => {
        if (this.roomService.isHost && this.roomService.activeRoomCode) {
          this.roomService.hostStartSet({
            currentSet: curSet + 1,
            duration: this.model.duration,
          });
        }
      }, 2500);
      return;
    }

    await this.roomService.hostSetStatus('finished');
  }

  // ==================== SHARED PLAYER INPUT ====================

  async _handlePlayerClickTarget(targetId) {
    if (this.screen !== 'play') return;

    if (this.mode === 'bot') {
      this._handleLocalClaim(targetId, 'human');
      return;
    }

    // Online atomic claim
    const target = this.onlineRoomData?.targets?.[targetId];
    if (!target || target.claimedBy) return;

    this.view.removeTargetElement(targetId);
    const won = await this.roomService.claimTarget(targetId, target.points);
    if (won) {
      if (target.type === 'bomb') sound.playBombHit();
      else sound.playTargetHit(target.points);
    }
  }

  async _handleRematchClick() {
    if (this.mode === 'bot') {
      this.model.resetScoresForRematch();
      this.screen = 'play';
      this.view.showScreen('play');
      this._beginBotSet(1);
      return;
    }

    if (!this.onlineRoomData || !this.roomService.myUid) return;
    const curVote = Boolean(this.onlineRoomData.players?.[this.roomService.myUid]?.rematch);
    try {
      await this.roomService.setRematchVote(!curVote);
    } catch (err) {
      this.onToast(err.message || 'Không thể gửi yêu cầu chơi lại.');
    }
  }

  async leaveOnlineRoom(silent = false) {
    this._stopAllTimers();
    const hadRoom = Boolean(this.roomService.activeRoomCode);
    await this.roomService.leaveRoom();
    this.onlineRoomData = null;

    const url = new URL(window.location.href);
    if (url.searchParams.get('game') === 'shooter') {
      url.searchParams.delete('game');
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }

    if (this.screen !== 'setup') {
      this.screen = 'setup';
      this.view.showScreen('setup');
    }
    this.view.updateOnlineWaitingRoom({ inRoom: false });
    this.view.updateNetworkBadge(null, false);
    this._syncSetupUI();

    if (hadRoom && !silent) {
      this.onToast('Đã rời phòng Bắn Bia.');
    }
  }
}
