import { CaroModel } from './caroModel.js';
import { CaroView } from './caroView.js';
import { chooseCaroMove } from './caroAi.js';
import { RoomService, normalizeRoomCode, sanitizePlayerName } from '../../core/roomService.js';
import { sound } from '../../core/sound.js';

const NICKNAME_STORAGE_KEY = 'gameclassic_nickname';

const DIFFICULTY_LABELS = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
};

/**
 * CaroController — Two-stage Caro experience:
 *   1. Setup Screen / Online 2-Player Waiting Room (nicknames + Ready check)
 *   2. Active Play Arena (centered board, Surrender, Rematch, Exit back to Setup)
 */
export class CaroController {
  constructor({ onToast }) {
    this.model = new CaroModel();
    this.view = new CaroView();
    this.roomService = new RoomService();
    this.onToast = onToast || (() => {});

    this.mode = 'bot'; // 'bot' | 'offline' | 'online'
    this.botDifficulty = 'medium';
    this.screen = 'setup'; // 'setup' | 'play'
    this.matchActive = false;
    this.surrenderSummary = '';

    this.playerNames = { X: 'Bạn', O: 'Bot (TB)' };
    this.scores = { X: 0, O: 0 };

    this.botTimerId = null;
    this.isBotThinking = false;

    this.onlineState = {
      roomCode: null,
      role: null,
      status: 'idle',
      round: 1,
      players: {},
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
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
        this.view.onlineNicknameInput.value = saved;
        this.view.botPlayerNameInput.value = saved;
      }
    } catch {
      // Ignore storage restrictions
    }
  }

  _saveNickname(name) {
    const clean = sanitizePlayerName(name, '');
    if (!clean) return;
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, clean);
    } catch {
      // Ignore
    }
  }

  _bindEvents() {
    this.view.onCellClick((r, c) => this._handleCellClick(r, c));

    // Setup mode tabs
    this.view.modeBotBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('bot');
    });
    this.view.modeOfflineBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('offline');
    });
    this.view.modeOnlineBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('online');
    });

    // Bot difficulty
    this.view.difficultyBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        sound.playUiTap();
        this.botDifficulty = btn.dataset.difficulty;
        this.view.updateBotDifficultyUI(this.botDifficulty);
      });
    });

    // Start buttons (Setup -> Play Arena)
    this.view.startBotBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._startLocalMatch('bot');
    });
    this.view.startOfflineBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._startLocalMatch('offline');
    });

    // Online room creation / join
    this.view.createRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleCreateRoom();
    });
    this.view.joinRoomForm.addEventListener('submit', (event) => {
      event.preventDefault();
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
      this._handleOnlineStartMatch();
    });
    this.view.leaveRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.leaveOnlineRoom();
    });

    // Play screen actions
    this.view.rematchBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleRematch();
    });
    this.view.undoBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleLocalUndo();
    });
    this.view.surrenderBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleSurrender();
    });
    this.view.exitBtn.addEventListener('click', () => {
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
      return; // Must click Rời phòng first
    }

    this._cancelBotTurn();
    this.mode = nextMode;
    this.view.setRoomFeedback('');
    this.view.setModeTab(this.mode, {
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
    this.matchActive = false;
    this.screen = 'setup';
    this.view.showScreen('setup');
    this.view.setModeTab(this.mode, {
      firebaseReady: this.roomService.isAvailable(),
      botDifficulty: this.botDifficulty,
      inOnlineRoom: Boolean(this.onlineState.roomCode),
    });
  }

  async exitToSetup() {
    this._cancelBotTurn();
    this.matchActive = false;
    this.surrenderSummary = '';

    if (this.mode === 'online' && this.onlineState.roomCode) {
      await this.leaveOnlineRoom(true);
    }

    this.screen = 'setup';
    this.view.showScreen('setup');
    this.view.setModeTab(this.mode, {
      firebaseReady: this.roomService.isAvailable(),
      botDifficulty: this.botDifficulty,
      inOnlineRoom: false,
    });
  }

  _startLocalMatch(mode) {
    this._cancelBotTurn();
    this.mode = mode;
    this.scores = { X: 0, O: 0 };
    this.surrenderSummary = '';
    this.matchActive = true;

    if (mode === 'bot') {
      const rawName = this.view.botPlayerNameInput.value;
      this._saveNickname(rawName);
      const playerName = sanitizePlayerName(rawName, 'Bạn');
      const botLabel = `Bot (${DIFFICULTY_LABELS[this.botDifficulty]})`;
      this.playerNames = { X: playerName, O: botLabel };
      this.view.setPlayMeta({
        badgeText: `Đấu Bot · ${DIFFICULTY_LABELS[this.botDifficulty]}`,
        nameX: playerName,
        nameO: botLabel,
      });
    } else {
      const nameX = sanitizePlayerName(this.view.offlineNameXInput.value, 'Người chơi 1');
      const nameO = sanitizePlayerName(this.view.offlineNameOInput.value, 'Người chơi 2');
      this.playerNames = { X: nameX, O: nameO };
      this.view.setPlayMeta({
        badgeText: 'Chung máy',
        nameX,
        nameO,
      });
    }

    this.model.reset('X');
    this.view.clearBoard();
    this.view.updateScores(0, 0);
    this.view.updatePlayActions({ mode: this.mode, matchActive: true });

    this.screen = 'play';
    this.view.showScreen('play');
    this._syncPlayStatus();
  }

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
    const nickname = sanitizePlayerName(rawName, 'Người chơi X');

    this.view.createRoomBtn.disabled = true;
    try {
      const { roomCode, role } = await this.roomService.createRoom('caro', nickname);
      this._enterOnlineWaitingRoom(roomCode, role);
      this.onToast(`Đã tạo phòng ${roomCode}! Copy link gửi cho bạn bè.`);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Tạo phòng thất bại.');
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
    const nickname = sanitizePlayerName(rawName, 'Người chơi O');

    try {
      const { roomCode, role } = await this.roomService.joinRoom(code, 'caro', nickname);
      this._enterOnlineWaitingRoom(roomCode, role);
      this.onToast(`Đã vào phòng ${roomCode} (Quân ${role}).`);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể vào phòng.');
    }
  }

  _enterOnlineWaitingRoom(roomCode, role) {
    this.scores = { X: 0, O: 0 };
    this.onlineState = {
      roomCode,
      role,
      status: 'waiting',
      round: 1,
      players: {},
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
    };

    this.model.reset('X');
    this.view.clearBoard();
    this.view.updateScores(0, 0);
    this.view.setModeTab('online', {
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
    url.searchParams.set('room', roomCode);
    window.history.replaceState({}, '', url.toString());

    this.roomService.subscribeRoom(roomCode, {
      onRoomMeta: (meta) => this._handleRoomMeta(meta),
      onMoveAdded: (move, key) => this._handleRemoteMove(move, key),
      onRoomDeleted: () => {
        this.onToast('Chủ phòng đã đóng phòng.');
        this.leaveOnlineRoom(true);
      },
    });
  }

  async _handleToggleReady() {
    if (!this.onlineState.roomCode || !this.onlineState.role) return;
    const currentReady = Boolean(this.onlineState.players?.[this.onlineState.role]?.ready);
    try {
      await this.roomService.setReady(!currentReady);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể cập nhật trạng thái Sẵn sàng.');
    }
  }

  async _handleOnlineStartMatch() {
    if (!this.onlineState.roomCode || this.onlineState.role !== 'X') return;
    const { players } = this.onlineState;
    if (!(players?.X?.ready && players?.O?.ready)) {
      this.onToast('Cả 2 người chơi cần bấm Sẵn sàng trước!');
      return;
    }
    try {
      await this.roomService.startMatch();
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể bắt đầu trận.');
    }
  }

  _handleRoomMeta(meta) {
    this.onlineState.players = meta.players || {};
    this.onlineState.status = meta.status;

    const nameX = meta.players?.X?.name || 'Người chơi X';
    const nameO = meta.players?.O?.name || 'Người chơi O';
    this.playerNames = { X: nameX, O: nameO };

    // Waiting room state (before host starts match)
    if (meta.status === 'waiting') {
      this.matchActive = false;
      if (this.screen !== 'setup') {
        this.screen = 'setup';
        this.view.showScreen('setup');
      }
      this.view.updateOnlineWaitingRoom({
        inRoom: true,
        roomCode: this.onlineState.roomCode,
        role: this.onlineState.role,
        players: meta.players || {},
        statusText: meta.players?.O ? 'Đủ 2 người' : 'Chờ đối thủ',
      });
      return;
    }

    // New round reset (rematch)
    if (meta.round > this.onlineState.round) {
      this.onlineState.round = meta.round;
      this.onlineState.appliedMoveKeys.clear();
      const startingPlayer = meta.round % 2 === 1 ? 'X' : 'O';
      this.model.reset(startingPlayer);
      this.view.clearBoard();
      this.surrenderSummary = '';
    }

    // Enter Play Arena when match transitions to 'playing'
    if (meta.status === 'playing' && this.screen !== 'play') {
      this.screen = 'play';
      this.view.setPlayMeta({
        badgeText: `Phòng ${this.onlineState.roomCode}`,
        nameX,
        nameO,
      });
      this.view.showScreen('play');
    } else if (this.screen === 'play') {
      this.view.setPlayMeta({
        badgeText: `Phòng ${this.onlineState.roomCode}`,
        nameX,
        nameO,
      });
    }

    this.matchActive = meta.status === 'playing';

    if (meta.winner && meta.winner !== 'DRAW' && this.onlineState.scoredRound !== meta.round) {
      this.onlineState.scoredRound = meta.round;
      if (this.scores[meta.winner] !== undefined) {
        this.scores[meta.winner] += 1;
        this.view.updateScores(this.scores.X, this.scores.O);
      }
    }

    this.view.updatePlayActions({ mode: 'online', matchActive: this.matchActive });
    this._syncPlayStatus(meta.winner);
  }

  _handleRemoteMove(move, key) {
    if (this.onlineState.appliedMoveKeys.has(String(key))) return;
    this.onlineState.appliedMoveKeys.add(String(key));

    const result = this.model.place(move.r, move.c, move.player);
    if (!result) return;

    this.view.renderMove(move.r, move.c, move.player);
    if (result.winner && result.winner !== 'DRAW') {
      this.view.highlightWinningLine(result.winningLine);
      sound.playWin();
    } else if (result.winner === 'DRAW') {
      sound.playDraw();
    } else {
      sound.playCaroPlace(move.player);
    }

    this._syncPlayStatus();
  }

  async _handleCellClick(r, c) {
    if (this.screen !== 'play' || !this.matchActive) return;

    if (this.mode === 'bot') {
      this._handleBotModeClick(r, c);
      return;
    }

    if (this.mode === 'offline') {
      const result = this.model.place(r, c);
      if (!result) return;
      this.view.renderMove(r, c, result.move.player);

      if (result.winner) {
        this.matchActive = false;
        if (result.winner !== 'DRAW') {
          this.scores[result.winner] += 1;
          this.view.updateScores(this.scores.X, this.scores.O);
          this.view.highlightWinningLine(result.winningLine);
          sound.playWin();
        } else {
          sound.playDraw();
        }
        this.view.updatePlayActions({ mode: 'offline', matchActive: false });
      } else {
        sound.playCaroPlace(result.move.player);
      }

      this._syncPlayStatus();
      return;
    }

    // Online mode
    if (this.onlineState.pendingMove) return;
    if (this.model.currentPlayer !== this.onlineState.role) {
      this.onToast('Chưa tới lượt của bạn.');
      return;
    }
    if (!this.model.canPlace(r, c)) return;

    const moveIndex = this.model.getMoveCount();
    const player = this.onlineState.role;
    const result = this.model.place(r, c, player);
    if (!result) return;

    this.onlineState.appliedMoveKeys.add(String(moveIndex));
    this.onlineState.pendingMove = true;
    this.view.renderMove(r, c, player);

    if (result.winner && result.winner !== 'DRAW') {
      this.view.highlightWinningLine(result.winningLine);
      sound.playWin();
    } else if (result.winner === 'DRAW') {
      sound.playDraw();
    } else {
      sound.playCaroPlace(player);
    }

    try {
      await this.roomService.pushMove({
        moveIndex,
        r,
        c,
        player,
        nextTurn: result.winner ? player : result.nextPlayer,
        winner: result.winner || '',
      });
    } catch (err) {
      this.model.undo();
      this.onlineState.appliedMoveKeys.delete(String(moveIndex));
      this.view.clearCell(r, c, this.model.getLastMove());
      this.onToast(err.message || 'Không thể gửi nước đi.');
    } finally {
      this.onlineState.pendingMove = false;
      this._syncPlayStatus();
    }
  }

  _handleBotModeClick(r, c) {
    if (this.isBotThinking || this.model.winner || this.model.currentPlayer !== 'X') return;

    const result = this.model.place(r, c, 'X');
    if (!result) return;
    this.view.renderMove(r, c, 'X');

    if (result.winner) {
      this.matchActive = false;
      if (result.winner !== 'DRAW') {
        this.scores.X += 1;
        this.view.updateScores(this.scores.X, this.scores.O);
        this.view.highlightWinningLine(result.winningLine);
        sound.playWin();
      } else {
        sound.playDraw();
      }
      this.view.updatePlayActions({ mode: 'bot', matchActive: false });
      this._syncPlayStatus();
      return;
    }

    sound.playCaroPlace('X');
    this.isBotThinking = true;
    this._syncPlayStatus();

    const difficulty = this.botDifficulty;
    this.botTimerId = setTimeout(() => {
      this.botTimerId = null;
      if (this.mode !== 'bot' || !this.matchActive || this.model.winner) {
        this.isBotThinking = false;
        return;
      }

      const aiMove = chooseCaroMove(this.model.grid, 'O', difficulty);
      this.isBotThinking = false;

      if (!aiMove) {
        this._syncPlayStatus();
        return;
      }

      const botResult = this.model.place(aiMove.r, aiMove.c, 'O');
      if (botResult) {
        this.view.renderMove(aiMove.r, aiMove.c, 'O');
        if (botResult.winner) {
          this.matchActive = false;
          if (botResult.winner !== 'DRAW') {
            this.scores.O += 1;
            this.view.updateScores(this.scores.X, this.scores.O);
            this.view.highlightWinningLine(botResult.winningLine);
            sound.playWin();
          } else {
            sound.playDraw();
          }
          this.view.updatePlayActions({ mode: 'bot', matchActive: false });
        } else {
          sound.playCaroPlace('O');
        }
      }

      this._syncPlayStatus();
    }, 240);
  }

  _handleLocalUndo() {
    if (this.mode === 'online' || !this.matchActive) return;

    if (this.mode === 'bot') {
      const wasThinking = this.isBotThinking;
      this._cancelBotTurn();
      if (this.model.getMoveCount() === 0) {
        this.onToast('Chưa có nước đi nào để hoàn tác.');
        return;
      }
      const last = this.model.getLastMove();
      const steps = !wasThinking && last?.player === 'O' && this.model.getMoveCount() >= 2 ? 2 : 1;
      for (let i = 0; i < steps; i += 1) {
        const undone = this.model.undo();
        if (undone) this.view.clearCell(undone.r, undone.c, this.model.getLastMove());
      }
      this._syncPlayStatus();
      return;
    }

    const undone = this.model.undo();
    if (!undone) {
      this.onToast('Chưa có nước đi nào để hoàn tác.');
      return;
    }
    this.view.clearCell(undone.r, undone.c, this.model.getLastMove());
    this._syncPlayStatus();
  }

  async _handleSurrender() {
    if (!this.matchActive) return;
    this._cancelBotTurn();

    if (this.mode === 'bot') {
      this.matchActive = false;
      this.scores.O += 1;
      this.view.updateScores(this.scores.X, this.scores.O);
      this.surrenderSummary = `${this.playerNames.O} thắng (${this.playerNames.X} đầu hàng)`;
      this.view.updatePlayActions({ mode: 'bot', matchActive: false });
      this._syncPlayStatus();
      return;
    }

    if (this.mode === 'offline') {
      const loser = this.model.currentPlayer;
      const winner = loser === 'X' ? 'O' : 'X';
      this.matchActive = false;
      this.scores[winner] += 1;
      this.view.updateScores(this.scores.X, this.scores.O);
      this.surrenderSummary = `${this.playerNames[winner]} thắng (${this.playerNames[loser]} đầu hàng)`;
      this.view.updatePlayActions({ mode: 'offline', matchActive: false });
      this._syncPlayStatus();
      return;
    }

    if (this.onlineState.roomCode && this.onlineState.role) {
      const opponentRole = this.onlineState.role === 'X' ? 'O' : 'X';
      try {
        await this.roomService.surrender(opponentRole);
        this.onToast('Bạn đã đầu hàng ván này.');
      } catch (err) {
        this.onToast(err.message || 'Không thể gửi lệnh đầu hàng.');
      }
    }
  }

  async _handleRematch() {
    this._cancelBotTurn();
    this.surrenderSummary = '';

    if (this.mode === 'bot' || this.mode === 'offline') {
      this.matchActive = true;
      this.model.reset('X');
      this.view.clearBoard();
      this.view.updatePlayActions({ mode: this.mode, matchActive: true });
      this._syncPlayStatus();
      return;
    }

    if (this.onlineState.roomCode) {
      try {
        await this.roomService.resetRound(this.onlineState.round + 1);
      } catch (err) {
        this.onToast(err.message || 'Không thể tạo ván mới.');
      }
    }
  }

  async leaveOnlineRoom(silent = false) {
    this._cancelBotTurn();
    const hadRoom = Boolean(this.onlineState.roomCode);
    await this.roomService.leaveRoom();

    this.matchActive = false;
    this.onlineState = {
      roomCode: null,
      role: null,
      status: 'idle',
      round: 1,
      players: {},
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
    };

    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }

    if (this.screen === 'play' && this.mode === 'online') {
      this.screen = 'setup';
      this.view.showScreen('setup');
    }

    this.view.setModeTab(this.mode, {
      firebaseReady: this.roomService.isAvailable(),
      botDifficulty: this.botDifficulty,
      inOnlineRoom: false,
    });
    this.view.updateOnlineWaitingRoom({ inRoom: false });

    if (hadRoom && !silent) {
      this.onToast('Đã rời phòng Online.');
    }
  }

  async _copyInviteLink() {
    if (!this.onlineState.roomCode) return;
    const url = new URL(window.location.href);
    url.searchParams.set('room', this.onlineState.roomCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      this.onToast('Đã copy link mời phòng!');
    } catch {
      this.onToast(`Mã phòng của bạn: ${this.onlineState.roomCode}`);
    }
  }

  _syncPlayStatus(remoteWinner = '') {
    const moveCount = this.model.getMoveCount();
    const winner = this.model.winner || remoteWinner;

    if (this.surrenderSummary) {
      this.view.updateStatus({ text: this.surrenderSummary, indicator: 'win', moveCount, isWin: true });
      return;
    }

    if (this.mode === 'online' && this.onlineState.status === 'abandoned') {
      this.view.updateStatus({ text: 'Đối thủ đã rời phòng.', indicator: 'o', moveCount, isWin: false });
      return;
    }

    if (winner === 'DRAW') {
      this.view.updateStatus({ text: 'Hòa cờ! Bàn cờ đã kín.', indicator: 'win', moveCount, isWin: true });
      return;
    }

    if (winner) {
      const winnerName = this.playerNames[winner] || `Quân ${winner}`;
      this.view.updateStatus({ text: `${winnerName} chiến thắng!`, indicator: 'win', moveCount, isWin: true });
      return;
    }

    if (this.mode === 'bot' && this.isBotThinking) {
      this.view.updateStatus({
        text: `${this.playerNames.O} đang suy nghĩ...`,
        indicator: 'o',
        moveCount,
        activeTurn: null,
      });
      return;
    }

    const turn = this.model.currentPlayer;
    const turnName = this.playerNames[turn] || `Quân ${turn}`;

    if (this.mode === 'online') {
      const isMyTurn = turn === this.onlineState.role;
      this.view.updateStatus({
        text: isMyTurn ? `Đến lượt bạn (${turnName})` : `Chờ ${turnName} đánh...`,
        indicator: turn.toLowerCase(),
        moveCount,
        activeTurn: isMyTurn ? turn : null,
      });
      return;
    }

    this.view.updateStatus({
      text: `Lượt của ${turnName} (${turn})`,
      indicator: turn.toLowerCase(),
      moveCount,
      activeTurn: turn,
    });
  }
}
