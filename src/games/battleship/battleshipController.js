import {
  BOT_DIFFICULTIES,
  FLEET_SHIPS,
  ORIENTATIONS,
  SHIP_BY_ID,
  coordToLabel,
} from './battleshipConstants.js';
import { BattleshipModel } from './battleshipModel.js';
import { chooseBattleshipShot } from './battleshipAi.js';
import { BattleshipView } from './battleshipView.js';
import {
  BattleshipRoomService,
  normalizeRoomCode,
  sanitizePlayerName,
} from './battleshipRoomService.js';
import { sound } from '../../core/sound.js';

const NICKNAME_STORAGE_KEY = 'gameclassic_nickname';

/**
 * BattleshipController — Coordinates Setup/Waiting Room, Phase 1 Ship Placement (10x10),
 * and Phase 2 Dual-Board Battle Arena for Bot (3 levels) and Online (2 players).
 */
export class BattleshipController {
  constructor({ onToast }) {
    this.model = new BattleshipModel();
    this.view = new BattleshipView();
    this.roomService = new BattleshipRoomService();
    this.onToast = onToast || (() => {});

    this.mode = 'bot'; // 'bot' | 'online'
    this.botDifficulty = 'medium';
    this.screen = 'setup'; // 'setup' | 'place' | 'battle'

    this.myRole = 'p1';
    this.enemyRole = 'p2';
    this.playerNames = { p1: 'Bạn', p2: 'Bot (Trung bình)' };

    // Placement state
    this.selectedShipId = FLEET_SHIPS[0].id;
    this.orientation = ORIENTATIONS.H;
    this.hoverCoord = null;
    this.placementLocked = false;

    // Bot & Online battle state
    this.botTimerId = null;
    this.isBotThinking = false;
    this.onlineState = {
      roomCode: null,
      role: null,
      status: 'idle',
      round: 1,
      players: {},
      appliedShotKeys: new Set(),
      pendingShot: false,
      rematchTriggered: false,
      winner: '',
      endReason: '',
    };

    this._loadSavedNickname();
    this._bindEvents();
    this.setMode('bot', true);
    this.view.showScreen('setup');
  }

  _loadSavedNickname() {
    try {
      const saved = localStorage.getItem(NICKNAME_STORAGE_KEY) || '';
      if (saved) {
        this.view.botPlayerNameInput.value = saved;
        this.view.onlineNicknameInput.value = saved;
      }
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
    // Setup mode tabs
    this.view.modeBotBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('bot');
    });
    this.view.modeOnlineBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('online');
    });

    // Bot difficulty
    this.view.diffBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.botDifficulty = btn.dataset.difficulty;
        this.view.updateDifficultyUI(this.botDifficulty);
      });
    });

    // Bot start -> Phase 1 Placement
    this.view.startBotBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._startBotPlacement();
    });

    // Online setup & waiting room
    this.view.createRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleCreateRoom();
    });
    this.view.joinRoomForm.addEventListener('submit', (e) => {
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
      this._handleOnlineStartPlacement();
    });
    this.view.leaveRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.leaveOnlineRoom();
    });

    // Phase 1: Placement interactions
    this.view.onPlacementGridEvents({
      onHover: (r, c) => this._handlePlaceHover(r, c),
      onLeave: () => {
        this.hoverCoord = null;
        this._renderPlacement();
      },
      onClick: (r, c) => this._handlePlaceClick(r, c),
      onRightClick: () => this._toggleOrientation(),
    });
    this.view.onShipDockSelect((shipId) => {
      if (this.placementLocked) return;
      sound.playUiTap();
      this.selectedShipId = shipId;
      this._renderPlacement();
    });
    this.view.rotateBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._toggleOrientation();
    });
    this.view.randomBtn.addEventListener('click', () => {
      if (this.placementLocked) return;
      sound.playUiTap();
      this.model.randomizeFleet(this.myRole);
      this.selectedShipId = null;
      this._renderPlacement();
    });
    this.view.clearBtn.addEventListener('click', () => {
      if (this.placementLocked) return;
      sound.playUiTap();
      this.model.clearFleet(this.myRole);
      this.selectedShipId = FLEET_SHIPS[0].id;
      this._renderPlacement();
    });
    this.view.readyFireBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleReadyToFire();
    });
    this.view.placeExitBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.exitToSetup();
    });

    // Keyboard 'R' to rotate during placement
    window.addEventListener('keydown', (e) => {
      if (
        this.screen === 'place' &&
        !this.placementLocked &&
        this.view.rootEl &&
        !this.view.rootEl.hidden &&
        (e.key === 'r' || e.key === 'R')
      ) {
        e.preventDefault();
        sound.playUiTap();
        this._toggleOrientation();
      }
    });

    // Phase 2: Battle interactions
    this.view.onEnemyCellClick((r, c) => this._handleEnemyCellClick(r, c));
    this.view.tabEnemyBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.view.setMobileBoardTab('enemy');
    });
    this.view.tabOwnBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.view.setMobileBoardTab('own');
    });
    this.view.surrenderBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleSurrender();
    });
    this.view.rematchBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleRematch();
    });
    this.view.resultRematchBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleRematch();
    });
    this.view.exitBattleBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.exitToSetup();
    });
    this.view.resultExitBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.exitToSetup();
    });
  }

  _cancelBotTurn() {
    if (this.botTimerId !== null) {
      clearTimeout(this.botTimerId);
      this.botTimerId = null;
    }
    this.isBotThinking = false;
  }

  async setMode(nextMode, force = false) {
    if (!force && this.mode === nextMode) return;
    if (this.mode === 'online' && this.onlineState.roomCode && nextMode !== 'online') {
      return;
    }
    this._cancelBotTurn();
    this.mode = nextMode;
    this.view.setRoomFeedback('');
    this.view.setModeUI({
      mode: this.mode,
      firebaseReady: this.roomService.isAvailable(),
      botDifficulty: this.botDifficulty,
      inOnlineRoom: Boolean(this.onlineState.roomCode),
    });
    if (this.mode === 'online' && !this.onlineState.roomCode) {
      this.view.updateOnlineWaitingRoom({ inRoom: false });
    }
  }

  openSetupScreen() {
    this._cancelBotTurn();
    this.screen = 'setup';
    this.view.showScreen('setup');
    this.view.setModeUI({
      mode: this.mode,
      firebaseReady: this.roomService.isAvailable(),
      botDifficulty: this.botDifficulty,
      inOnlineRoom: Boolean(this.onlineState.roomCode),
    });
  }

  async exitToSetup() {
    this._cancelBotTurn();
    if (this.mode === 'online' && this.onlineState.roomCode) {
      await this.leaveOnlineRoom(true);
    }
    this.screen = 'setup';
    this.view.showScreen('setup');
    this.view.setModeUI({
      mode: this.mode,
      firebaseReady: this.roomService.isAvailable(),
      botDifficulty: this.botDifficulty,
      inOnlineRoom: false,
    });
  }

  // ==================== PHASE 1: PLACEMENT ====================

  _startBotPlacement() {
    this._cancelBotTurn();
    this.mode = 'bot';
    this.myRole = 'p1';
    this.enemyRole = 'p2';

    const rawName = this.view.botPlayerNameInput.value;
    this._saveNickname(rawName);
    const playerName = sanitizePlayerName(rawName, 'Bạn');
    const diffLabel = BOT_DIFFICULTIES[this.botDifficulty]?.label || 'Trung bình';
    this.playerNames = { p1: playerName, p2: `Bot (${diffLabel})` };

    this.model.reset();
    this.selectedShipId = FLEET_SHIPS[0].id;
    this.orientation = ORIENTATIONS.H;
    this.hoverCoord = null;
    this.placementLocked = false;

    this.screen = 'place';
    this.view.showScreen('place');
    this._renderPlacement();
  }

  _toggleOrientation() {
    if (this.placementLocked) return;
    this.orientation = this.orientation === ORIENTATIONS.H ? ORIENTATIONS.V : ORIENTATIONS.H;
    this._renderPlacement();
  }

  _handlePlaceHover(r, c) {
    if (this.placementLocked) return;
    this.hoverCoord = { r, c };
    this._renderPlacement();
  }

  _handlePlaceClick(r, c) {
    if (this.placementLocked) return;

    const state = this.model.getState();
    const myFleet = state.fleets[this.myRole] || [];

    // If no ship currently selected, clicking an existing ship picks it up to move!
    if (!this.selectedShipId) {
      const hitShip = myFleet.find((s) => s.cells.some((cell) => cell.r === r && cell.c === c));
      if (hitShip) {
        sound.playUiTap();
        this.orientation = hitShip.orientation;
        this.model.removeShip(this.myRole, hitShip.id);
        this.selectedShipId = hitShip.id;
        this._renderPlacement();
      }
      return;
    }

    const placed = this.model.placeShip(this.myRole, {
      shipId: this.selectedShipId,
      r,
      c,
      orientation: this.orientation,
    });

    if (!placed) {
      this.onToast('Không thể đặt tàu tại vị trí này (trùng hoặc tràn viền).');
      return;
    }

    sound.playShipPlace();

    // Auto-select next unplaced ship
    const updatedFleet = this.model.getState().fleets[this.myRole] || [];
    const placedIds = new Set(updatedFleet.map((s) => s.id));
    const nextShip = FLEET_SHIPS.find((s) => !placedIds.has(s.id));
    this.selectedShipId = nextShip ? nextShip.id : null;
    this._renderPlacement();
  }

  _renderPlacement() {
    const state = this.model.getState();
    const fleet = state.fleets[this.myRole] || [];
    let preview = null;
    if (this.selectedShipId && this.hoverCoord && !this.placementLocked) {
      preview = this.model.canPlaceShip(this.myRole, {
        shipId: this.selectedShipId,
        r: this.hoverCoord.r,
        c: this.hoverCoord.c,
        orientation: this.orientation,
      });
    }

    const diffLabel = BOT_DIFFICULTIES[this.botDifficulty]?.label || 'Trung bình';
    const badgeText =
      this.mode === 'online'
        ? `Phòng ${this.onlineState.roomCode}`
        : `Đấu Bot · ${diffLabel}`;

    this.view.renderPlacement({
      badgeText,
      fleet,
      selectedShipId: this.selectedShipId,
      orientation: this.orientation,
      preview,
      isComplete: this.model.isFleetComplete(this.myRole),
      locked: this.placementLocked,
    });
  }

  async _handleReadyToFire() {
    if (!this.model.isFleetComplete(this.myRole)) {
      this.onToast('Hãy đặt đủ 5 chiến hạm trước khi khai hỏa!');
      return;
    }

    if (this.mode === 'bot') {
      this.model.randomizeFleet('p2');
      this.model.startBattle('p1');
      this.screen = 'battle';
      this.view.showScreen('battle');
      this.view.setMobileBoardTab('enemy');
      this._renderBattle();
      return;
    }

    // Online: submit fleet JSON and lock placement until opponent also submits
    this.placementLocked = true;
    this._renderPlacement();
    try {
      const fleetJson = this.model.serializeFleet(this.myRole);
      await this.roomService.submitFleet(fleetJson);
    } catch (err) {
      this.placementLocked = false;
      this._renderPlacement();
      this.onToast(err.message || 'Không thể gửi đội hình.');
    }
  }

  // ==================== PHASE 2: BATTLE ====================

  async _handleEnemyCellClick(r, c) {
    if (this.screen !== 'battle') return;
    const state = this.model.getState();
    if (state.phase !== 'playing') return;

    if (this.mode === 'bot') {
      if (this.isBotThinking || state.turn !== 'p1') return;
      const res = this.model.fireShot('p1', r, c);
      if (!res) return;
      this._handleShotFeedback(res, true);
      this._renderBattle();

      if (res.gameOver) {
        this._openResultOverlay();
        return;
      }

      if (res.nextTurn === 'p2') {
        this._scheduleBotShot();
      }
      return;
    }

    // Online mode
    if (this.onlineState.pendingShot) return;
    if (state.turn !== this.myRole) {
      this.onToast('Chưa tới lượt khai hỏa của bạn.');
      return;
    }

    const shotIndex = state.shotCount;
    const res = this.model.fireShot(this.myRole, r, c);
    if (!res) return;

    this.onlineState.appliedShotKeys.add(String(shotIndex));
    this.onlineState.pendingShot = true;
    this._handleShotFeedback(res, true);
    this._renderBattle();

    try {
      await this.roomService.pushShot({
        shotIndex,
        r,
        c,
        attacker: this.myRole,
        result: res.result,
        sunkShipId: res.ship?.id || '',
        nextTurn: res.nextTurn,
        winner: res.winner || '',
      });
    } catch (err) {
      this.onToast(err.message || 'Không thể gửi phát bắn.');
    } finally {
      this.onlineState.pendingShot = false;
      this._renderBattle();
      if (res.gameOver) {
        this._openResultOverlay();
      }
    }
  }

  _scheduleBotShot() {
    this._cancelBotTurn();
    this.isBotThinking = true;
    this._renderBattle();

    this.botTimerId = setTimeout(() => {
      this.botTimerId = null;
      if (this.mode !== 'bot' || this.screen !== 'battle') {
        this.isBotThinking = false;
        return;
      }

      const shot = chooseBattleshipShot(this.model, 'p2', this.botDifficulty);
      if (!shot) {
        this.isBotThinking = false;
        this._renderBattle();
        return;
      }

      const res = this.model.fireShot('p2', shot.r, shot.c);
      if (!res) {
        this.isBotThinking = false;
        this._renderBattle();
        return;
      }

      this._handleShotFeedback(res, false);
      this.isBotThinking = false;
      this._renderBattle();

      if (res.gameOver) {
        this._openResultOverlay();
        return;
      }

      if (res.nextTurn === 'p2') {
        // Bot hit or sunk -> fires again!
        this._scheduleBotShot();
      }
    }, 520);
  }

  _handleShotFeedback(res, byMe) {
    if (res.result === 'sunk') {
      sound.playShipSunk();
      if (res.gameOver) {
        setTimeout(() => (res.winner === this.myRole ? sound.playWin() : sound.playLose()), 380);
      }
      this.view.triggerBoardShake(byMe ? 'enemy' : 'own');
      if (res.ship) {
        this.view.showSunkBanner(res.ship.name, byMe);
      }
    } else if (res.result === 'hit') {
      sound.playShipHit();
      this.view.triggerBoardShake(byMe ? 'enemy' : 'own');
    } else {
      sound.playWaterSplash();
    }
  }

  _renderBattle() {
    const state = this.model.getState();
    const isMyTurn =
      state.phase === 'playing' &&
      state.turn === this.myRole &&
      !this.isBotThinking &&
      !this.onlineState.pendingShot;

    this.view.renderBattle({
      state,
      myRole: this.myRole,
      enemyRole: this.enemyRole,
      myName: this.playerNames[this.myRole],
      enemyName: this.playerNames[this.enemyRole],
      canFire: isMyTurn,
    });

    if (state.phase === 'finished') {
      const iWon = state.winner === this.myRole;
      this.view.updateBattleStatus({
        text: iWon
          ? `Chiến thắng! ${this.playerNames[this.myRole]} làm chủ đại dương!`
          : `${this.playerNames[this.enemyRole]} đã chiến thắng!`,
        tone: 'win',
        isWin: true,
      });
      return;
    }

    if (this.mode === 'online' && this.onlineState.status === 'abandoned') {
      this.view.updateBattleStatus({
        text: 'Đối thủ đã rời phòng.',
        tone: 'enemy',
      });
      return;
    }

    const lastShot = state.lastShot;
    let lastNote = '';
    if (lastShot) {
      const sq = coordToLabel(lastShot.r, lastShot.c);
      if (lastShot.result === 'sunk') {
        lastNote = ` (${sq}: Đánh chìm!)`;
      } else if (lastShot.result === 'hit') {
        lastNote = ` (${sq}: Trúng đích!)`;
      } else {
        lastNote = ` (${sq}: Trượt)`;
      }
    }

    if (state.turn === this.myRole) {
      this.view.updateBattleStatus({
        text: `Lượt của bạn — Khai hỏa!${lastNote}`,
        tone: 'my',
      });
    } else {
      this.view.updateBattleStatus({
        text: `Chờ ${this.playerNames[this.enemyRole]} khai hỏa...${lastNote}`,
        tone: 'enemy',
      });
    }
  }

  _openResultOverlay() {
    const state = this.model.getState();
    if (state.phase !== 'finished') return;

    const isWin = state.winner === this.myRole;
    const isSurrender = state.endReason === 'surrender';
    const title = isWin ? 'Chiến Thắng Vang Dội!' : 'Hạm Đội Đã Thất Thủ!';
    const subtitle = isSurrender
      ? isWin
        ? `${this.playerNames[this.enemyRole]} đã đầu hàng.`
        : 'Bạn đã đầu hàng trận này.'
      : isWin
        ? 'Bạn đã đánh chìm toàn bộ 5 chiến hạm của địch!'
        : `${this.playerNames[this.enemyRole]} đã đánh chìm toàn bộ hạm đội của bạn.`;

    const players = this.onlineState.players || {};
    const rematchCount =
      (players.p1?.rematch ? 1 : 0) + (players.p2?.rematch ? 1 : 0);
    const myRematchVoted = Boolean(players[this.myRole]?.rematch);

    this.view.showResultOverlay({
      isWin,
      title,
      subtitle,
      myStats: state.stats?.[this.myRole],
      myMaxCombo: state.maxCombo?.[this.myRole] || 0,
      mode: this.mode,
      rematchCount,
      myRematchVoted,
    });
  }

  async _handleSurrender() {
    const state = this.model.getState();
    if (state.phase !== 'playing') return;
    this._cancelBotTurn();

    if (this.mode === 'bot') {
      this.model.surrender('p1');
      this._renderBattle();
      this._openResultOverlay();
      return;
    }

    if (this.onlineState.roomCode) {
      try {
        await this.roomService.surrender(this.enemyRole);
        this.onToast('Bạn đã đầu hàng trận này.');
      } catch (err) {
        this.onToast(err.message || 'Không thể gửi lệnh đầu hàng.');
      }
    }
  }

  async _handleRematch() {
    this._cancelBotTurn();
    if (this.mode === 'bot') {
      this.view.hideResultOverlay();
      this._startBotPlacement();
      return;
    }

    if (this.onlineState.roomCode) {
      const cur = Boolean(this.onlineState.players?.[this.myRole]?.rematch);
      try {
        await this.roomService.setRematch(!cur);
      } catch (err) {
        this.onToast(err.message || 'Không thể gửi yêu cầu chơi ván mới.');
      }
    }
  }

  // ==================== ONLINE MODE ====================

  async joinRoomFromUrl(roomCode) {
    await this.setMode('online', true);
    this.screen = 'setup';
    this.view.showScreen('setup');

    if (!this.roomService.isAvailable()) {
      this.view.setRoomFeedback('Cần cấu hình Firebase (.env) để vào phòng Online.');
      return;
    }
    this.view.roomCodeInput.value = normalizeRoomCode(roomCode);
    await this._handleJoinRoom(roomCode);
  }

  async _handleCreateRoom() {
    this.view.setRoomFeedback('');
    const rawName = this.view.onlineNicknameInput.value;
    this._saveNickname(rawName);
    const nickname = sanitizePlayerName(rawName, 'Hạm đội 1');

    this.view.createRoomBtn.disabled = true;
    try {
      const { roomCode, role } = await this.roomService.createRoom(nickname);
      this._enterOnlineWaitingRoom(roomCode, role);
      this.onToast(`Đã tạo phòng ${roomCode}! Copy link gửi bạn bè.`);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể tạo phòng.');
    } finally {
      this.view.createRoomBtn.disabled = !this.roomService.isAvailable();
    }
  }

  async _handleJoinRoom(rawCode) {
    this.view.setRoomFeedback('');
    const code = normalizeRoomCode(rawCode);
    if (code.length < 4) {
      this.view.setRoomFeedback('Vui lòng nhập mã phòng gồm 4–6 ký tự.');
      return;
    }

    const rawName = this.view.onlineNicknameInput.value;
    this._saveNickname(rawName);
    const nickname = sanitizePlayerName(rawName, 'Hạm đội 2');

    try {
      const { roomCode, role } = await this.roomService.joinRoom(code, nickname);
      this._enterOnlineWaitingRoom(roomCode, role);
      this.onToast(`Đã vào phòng ${roomCode}!`);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể vào phòng.');
    }
  }

  _enterOnlineWaitingRoom(roomCode, role) {
    this.myRole = role;
    this.enemyRole = role === 'p1' ? 'p2' : 'p1';
    this.onlineState = {
      roomCode,
      role,
      status: 'waiting',
      round: 1,
      players: {},
      appliedShotKeys: new Set(),
      pendingShot: false,
      rematchTriggered: false,
      winner: '',
      endReason: '',
    };

    this.model.reset();
    this.view.setModeUI({
      mode: 'online',
      firebaseReady: this.roomService.isAvailable(),
      inOnlineRoom: true,
    });
    this.view.updateOnlineWaitingRoom({
      inRoom: true,
      roomCode,
      role,
      players: {},
      statusText: 'Đang kết nối...',
    });

    const url = new URL(window.location.href);
    url.searchParams.set('game', 'battleship');
    url.searchParams.set('room', roomCode);
    window.history.replaceState({}, '', url.toString());

    this.roomService.subscribeRoom(roomCode, {
      onRoomMeta: (meta) => this._handleRoomMeta(meta),
      onShotAdded: (shot, key) => this._handleRemoteShot(shot, key),
      onRoomDeleted: () => {
        this.onToast('Chủ phòng đã đóng phòng.');
        this.leaveOnlineRoom(true);
      },
    });
  }

  async _handleToggleReady() {
    if (!this.onlineState.roomCode || !this.onlineState.role) return;
    const cur = Boolean(this.onlineState.players?.[this.onlineState.role]?.ready);
    try {
      await this.roomService.setReady(!cur);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể cập nhật trạng thái Sẵn sàng.');
    }
  }

  async _handleOnlineStartPlacement() {
    if (!this.onlineState.roomCode || this.onlineState.role !== 'p1') return;
    try {
      await this.roomService.startPlacement();
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể bắt đầu dàn trận.');
    }
  }

  _handleRoomMeta(meta) {
    this.onlineState.players = meta.players || {};
    this.onlineState.status = meta.status;
    this.onlineState.winner = meta.winner || '';
    this.onlineState.endReason = meta.endReason || '';

    this.playerNames = {
      p1: meta.players?.p1?.name || 'Hạm đội 1',
      p2: meta.players?.p2?.name || 'Hạm đội 2',
    };

    if (meta.status === 'waiting') {
      if (this.screen !== 'setup') {
        this.screen = 'setup';
        this.view.showScreen('setup');
      }
      this.view.updateOnlineWaitingRoom({
        inRoom: true,
        roomCode: this.onlineState.roomCode,
        role: this.onlineState.role,
        players: meta.players || {},
        statusText: meta.players?.p2 ? 'Đủ 2 người' : 'Chờ đối thủ',
      });
      return;
    }

    // New round (Rematch) -> reset to placement phase!
    if (meta.round > this.onlineState.round) {
      this.onlineState.round = meta.round;
      this.onlineState.appliedShotKeys.clear();
      this.onlineState.rematchTriggered = false;
      this.model.reset();
      this.selectedShipId = FLEET_SHIPS[0].id;
      this.orientation = ORIENTATIONS.H;
      this.placementLocked = false;
      this.view.hideResultOverlay();
    }

    if (meta.status === 'placing') {
      if (this.screen !== 'place') {
        this.model.reset();
        this.selectedShipId = FLEET_SHIPS[0].id;
        this.orientation = ORIENTATIONS.H;
        this.placementLocked = Boolean(meta.players?.[this.myRole]?.fleetReady);
        this.screen = 'place';
        this.view.showScreen('place');
      } else {
        this.placementLocked = Boolean(meta.players?.[this.myRole]?.fleetReady);
      }
      this._renderPlacement();
      return;
    }

    if (meta.status === 'playing' || meta.status === 'finished') {
      // Load both fleets into local model when entering battle
      if (this.model.getState().phase === 'placing') {
        const f1 = this.model.parseFleet(meta.players?.p1?.fleetJson || '');
        const f2 = this.model.parseFleet(meta.players?.p2?.fleetJson || '');
        if (f1 && f2) {
          this.model.setFleet('p1', f1);
          this.model.setFleet('p2', f2);
          this.model.startBattle(meta.turn || 'p1');
        }
      }

      if (meta.status === 'finished' && meta.endReason === 'surrender' && meta.winner) {
        if (this.model.getState().phase !== 'finished') {
          const loser = meta.winner === 'p1' ? 'p2' : 'p1';
          this.model.surrender(loser);
        }
      }

      if (this.screen !== 'battle') {
        this.screen = 'battle';
        this.view.showScreen('battle');
        this.view.setMobileBoardTab('enemy');
      }

      this._renderBattle();

      if (meta.status === 'finished') {
        this._openResultOverlay();
        const bothRematch =
          Boolean(meta.players?.p1?.rematch) && Boolean(meta.players?.p2?.rematch);
        if (bothRematch && this.myRole === 'p1' && !this.onlineState.rematchTriggered) {
          this.onlineState.rematchTriggered = true;
          this.roomService.startRematch(this.onlineState.round + 1).catch(() => {
            this.onlineState.rematchTriggered = false;
          });
        }
      }
    }
  }

  _handleRemoteShot(shot, key) {
    if (this.onlineState.appliedShotKeys.has(String(key))) return;
    this.onlineState.appliedShotKeys.add(String(key));

    // Ensure battle started if shot arrives right after transition
    if (this.model.getState().phase === 'placing') {
      const players = this.onlineState.players || {};
      const f1 = this.model.parseFleet(players.p1?.fleetJson || '');
      const f2 = this.model.parseFleet(players.p2?.fleetJson || '');
      if (f1 && f2) {
        this.model.setFleet('p1', f1);
        this.model.setFleet('p2', f2);
        this.model.startBattle(shot.attacker || 'p1');
      }
    }

    const res = this.model.fireShot(shot.attacker, shot.r, shot.c);
    if (!res) return;

    this._handleShotFeedback(res, shot.attacker === this.myRole);
    this._renderBattle();
    if (res.gameOver) {
      this._openResultOverlay();
    }
  }

  async leaveOnlineRoom(silent = false) {
    this._cancelBotTurn();
    const hadRoom = Boolean(this.onlineState.roomCode);
    await this.roomService.leaveRoom();

    this.onlineState = {
      roomCode: null,
      role: null,
      status: 'idle',
      round: 1,
      players: {},
      appliedShotKeys: new Set(),
      pendingShot: false,
      rematchTriggered: false,
      winner: '',
      endReason: '',
    };

    const url = new URL(window.location.href);
    let urlChanged = false;
    if (url.searchParams.get('game') === 'battleship') {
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

    this.view.setModeUI({
      mode: this.mode,
      firebaseReady: this.roomService.isAvailable(),
      botDifficulty: this.botDifficulty,
      inOnlineRoom: false,
    });
    this.view.updateOnlineWaitingRoom({ inRoom: false });

    if (hadRoom && !silent) {
      this.onToast('Đã rời phòng Bắn Thuyền.');
    }
  }

  async _copyInviteLink() {
    if (!this.onlineState.roomCode) return;
    const url = new URL(window.location.href);
    url.searchParams.set('game', 'battleship');
    url.searchParams.set('room', this.onlineState.roomCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      this.onToast('Đã copy link mời phòng Bắn Thuyền!');
    } catch {
      this.onToast(`Mã phòng của bạn: ${this.onlineState.roomCode}`);
    }
  }
}
