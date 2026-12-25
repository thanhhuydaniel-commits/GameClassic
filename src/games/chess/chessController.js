import { ChessModel, COLORS } from './chessModel.js';
import { ChessView } from './chessView.js';
import { chooseChessMove } from './chessAi.js';
import { ChessRoomService, normalizeRoomCode, sanitizePlayerName } from './chessRoomService.js';
import { sound } from '../../core/sound.js';

const NICKNAME_STORAGE_KEY = 'gameclassic_nickname';

const DIFFICULTY_LABELS = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
};

const DRAW_REASON_LABELS = {
  stalemate: 'Hòa cờ (Hết nước đi hợp lệ)!',
  threefold: 'Hòa cờ (Lặp lại thế cờ 3 lần)!',
  insufficient: 'Hòa cờ (Không đủ lực lượng chiếu bí)!',
  'fifty-move': 'Hòa cờ (Luật 50 nước đi)!',
};

/**
 * ChessController — Two-stage Chess experience:
 *   1. Setup Screen / Online 2-Player Waiting Room (Bot / Offline / Online)
 *   2. Active 8x8 Play Arena (legal highlights, promotion picker, undo, surrender, rematch)
 */
export class ChessController {
  constructor({ onToast }) {
    this.model = new ChessModel();
    this.view = new ChessView();
    this.roomService = new ChessRoomService();
    this.onToast = onToast || (() => {});

    this.mode = 'bot'; // 'bot' | 'offline' | 'online'
    this.botDifficulty = 'medium';
    this.screen = 'setup'; // 'setup' | 'play'
    this.matchActive = false;
    this.surrenderSummary = '';

    this.playerNames = { w: 'Bạn', b: 'Bot (Trung bình)' };
    this.scores = { w: 0, b: 0 };

    this.selected = null; // { r, c } | null
    this.legalMoves = [];
    this.isPromotionOpen = false;

    this.botTimerId = null;
    this.isBotThinking = false;

    this.onlineState = {
      roomCode: null,
      role: null, // 'w' | 'b'
      status: 'idle',
      round: 1,
      players: {},
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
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
    this.view.onSquareClick((r, c) => this._handleSquareClick(r, c));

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

    // Local start buttons
    this.view.startBotBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._startLocalMatch('bot');
    });
    this.view.startOfflineBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._startLocalMatch('offline');
    });

    // Online controls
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

  _clearSelection() {
    this.selected = null;
    this.legalMoves = [];
  }

  async setMode(nextMode, force = false) {
    if (!force && this.mode === nextMode) return;
    if (this.mode === 'online' && this.onlineState.roomCode && nextMode !== 'online') {
      return;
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
    this._clearSelection();
    this.isPromotionOpen = false;
    this.view.hidePromotionPicker();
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
    this._clearSelection();
    this.isPromotionOpen = false;
    this.view.hidePromotionPicker();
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
    this._clearSelection();
    this.isPromotionOpen = false;
    this.view.hidePromotionPicker();
    this.mode = mode;
    this.scores = { w: 0, b: 0 };
    this.surrenderSummary = '';
    this.matchActive = true;

    if (mode === 'bot') {
      const rawName = this.view.botPlayerNameInput.value;
      this._saveNickname(rawName);
      const playerName = sanitizePlayerName(rawName, 'Bạn');
      const botLabel = `Bot (${DIFFICULTY_LABELS[this.botDifficulty]})`;
      this.playerNames = { w: playerName, b: botLabel };
      this.view.setPlayMeta({
        badgeText: `Đấu Bot · ${DIFFICULTY_LABELS[this.botDifficulty]}`,
        nameW: playerName,
        nameB: botLabel,
      });
    } else {
      const nameW = sanitizePlayerName(this.view.offlineNameWInput.value, 'Người chơi 1');
      const nameB = sanitizePlayerName(this.view.offlineNameBInput.value, 'Người chơi 2');
      this.playerNames = { w: nameW, b: nameB };
      this.view.setPlayMeta({
        badgeText: 'Chung máy',
        nameW,
        nameB,
      });
    }

    this.view.setFlipped(false);
    this.model.reset();
    this.view.updateScores(0, 0);

    this.screen = 'play';
    this.view.showScreen('play');
    this._renderAll();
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
    const nickname = sanitizePlayerName(rawName, 'Quân Trắng');

    this.view.createRoomBtn.disabled = true;
    try {
      const { roomCode, role } = await this.roomService.createRoom(nickname);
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
    const nickname = sanitizePlayerName(rawName, 'Quân Đen');

    try {
      const { roomCode, role } = await this.roomService.joinRoom(code, nickname);
      this._enterOnlineWaitingRoom(roomCode, role);
      const roleLabel = role === COLORS.WHITE ? 'Quân Trắng' : 'Quân Đen';
      this.onToast(`Đã vào phòng ${roomCode} (${roleLabel}).`);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể vào phòng.');
    }
  }

  _enterOnlineWaitingRoom(roomCode, role) {
    this.scores = { w: 0, b: 0 };
    this._clearSelection();
    this.surrenderSummary = '';
    this.onlineState = {
      roomCode,
      role,
      status: 'waiting',
      round: 1,
      players: {},
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
      winner: '',
      endReason: '',
    };

    this.model.reset();
    this.view.setFlipped(role === COLORS.BLACK);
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
    url.searchParams.set('game', 'chess');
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
    if (!this.onlineState.roomCode || this.onlineState.role !== COLORS.WHITE) return;
    const { players } = this.onlineState;
    if (!(players?.w?.ready && players?.b?.ready)) {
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
    this.onlineState.winner = meta.winner || '';
    this.onlineState.endReason = meta.endReason || '';

    const nameW = meta.players?.w?.name || 'Quân Trắng';
    const nameB = meta.players?.b?.name || 'Quân Đen';
    this.playerNames = { w: nameW, b: nameB };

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
        statusText: meta.players?.b ? 'Đủ 2 người' : 'Chờ đối thủ',
      });
      return;
    }

    // New round reset (rematch)
    if (meta.round > this.onlineState.round) {
      this.onlineState.round = meta.round;
      this.onlineState.appliedMoveKeys.clear();
      this._clearSelection();
      this.isPromotionOpen = false;
      this.view.hidePromotionPicker();
      this.model.reset();
      this.surrenderSummary = '';
    }

    if (meta.status === 'playing' && this.screen !== 'play') {
      this.screen = 'play';
      this.view.setFlipped(this.onlineState.role === COLORS.BLACK);
      this.view.setPlayMeta({
        badgeText: `Phòng ${this.onlineState.roomCode}`,
        nameW,
        nameB,
      });
      this.view.showScreen('play');
    } else if (this.screen === 'play') {
      this.view.setPlayMeta({
        badgeText: `Phòng ${this.onlineState.roomCode}`,
        nameW,
        nameB,
      });
    }

    this.matchActive = meta.status === 'playing';

    if (meta.endReason === 'surrender' && (meta.winner === 'w' || meta.winner === 'b')) {
      const loser = meta.winner === 'w' ? 'b' : 'w';
      this.surrenderSummary = `${this.playerNames[meta.winner]} thắng (${this.playerNames[loser]} đầu hàng)`;
    }

    if ((meta.winner === 'w' || meta.winner === 'b') && this.onlineState.scoredRound !== meta.round) {
      this.onlineState.scoredRound = meta.round;
      this.scores[meta.winner] += 1;
      this.view.updateScores(this.scores.w, this.scores.b);
    }

    this._renderAll();
  }

  _handleRemoteMove(move, key) {
    if (this.onlineState.appliedMoveKeys.has(String(key))) return;
    this.onlineState.appliedMoveKeys.add(String(key));

    const result = this.model.makeMove({
      from: { r: move.fromR, c: move.fromC },
      to: { r: move.toR, c: move.toC },
      promotion: move.promotion || 'q',
    });
    if (!result) return;

    this._clearSelection();
    this._playMoveSound(result);
    if (result.state.status !== 'playing') {
      this.matchActive = false;
    }
    this._renderAll();
  }

  _playMoveSound(result) {
    const { move, state } = result;
    if (state.status === 'checkmate') {
      sound.playChessCheckmate();
      return;
    }
    if (state.status === 'stalemate' || state.status === 'draw') {
      sound.playDraw();
      return;
    }
    if (state.inCheckColor) {
      sound.playChessCheck();
      return;
    }
    if (move.promotion) {
      sound.playChessPromote();
      return;
    }
    if (move.isCastle) {
      sound.playChessCastle();
      return;
    }
    if (move.isCapture || move.isEnPassant) {
      sound.playChessCapture();
      return;
    }
    sound.playChessMove(move.color);
  }

  _getInteractiveTurn(state) {
    if (!this.matchActive || state.status !== 'playing') return null;
    if (this.mode === 'bot') {
      return !this.isBotThinking && state.turn === COLORS.WHITE ? COLORS.WHITE : null;
    }
    if (this.mode === 'online') {
      return !this.onlineState.pendingMove && state.turn === this.onlineState.role
        ? this.onlineState.role
        : null;
    }
    return state.turn;
  }

  async _handleSquareClick(r, c) {
    if (this.screen !== 'play' || !this.matchActive || this.isPromotionOpen) return;

    const state = this.model.getState();
    const interactiveTurn = this._getInteractiveTurn(state);
    if (!interactiveTurn) {
      if (this.mode === 'online' && state.turn !== this.onlineState.role) {
        this.onToast('Chưa tới lượt của bạn.');
      }
      return;
    }

    // Check if clicking a legal destination for currently selected piece
    if (this.selected) {
      const targetMove = this.legalMoves.find((m) => m.to.r === r && m.to.c === c);
      if (targetMove) {
        let promotion = 'q';
        if (targetMove.requiresPromotion) {
          this.isPromotionOpen = true;
          const picked = await this.view.showPromotionPicker(interactiveTurn);
          this.isPromotionOpen = false;
          if (!picked) {
            return;
          }
          promotion = picked;
        }
        await this._executePlayerMove(targetMove.from, targetMove.to, promotion);
        return;
      }

      // Clicking the same selected square deselects it
      if (this.selected.r === r && this.selected.c === c) {
        this._clearSelection();
        this._renderAll();
        return;
      }
    }

    // Select an own piece
    const piece = this.model.getPiece(r, c);
    if (piece && piece.color === interactiveTurn) {
      sound.playUiTap();
      this.selected = { r, c };
      this.legalMoves = this.model.getLegalMoves(r, c);
      this._renderAll();
      return;
    }

    // Otherwise clear selection
    if (this.selected) {
      this._clearSelection();
      this._renderAll();
    }
  }

  async _executePlayerMove(from, to, promotion) {
    const moveIndex = this.model.getState().moveCount;
    const result = this.model.makeMove({ from, to, promotion });
    if (!result) return;

    this._clearSelection();
    this._playMoveSound(result);

    const { state } = result;
    const isGameOver = state.status !== 'playing';

    if (this.mode === 'online') {
      const player = this.onlineState.role;
      this.onlineState.appliedMoveKeys.add(String(moveIndex));
      this.onlineState.pendingMove = true;
      if (isGameOver) {
        this.matchActive = false;
      }
      this._renderAll();

      try {
        await this.roomService.pushMove({
          moveIndex,
          from,
          to,
          promotion: result.move.promotion || '',
          player,
          nextTurn: isGameOver ? player : state.turn,
          winner: state.winner || '',
          endReason: state.endReason || '',
        });
      } catch (err) {
        this.model.undo();
        this.onlineState.appliedMoveKeys.delete(String(moveIndex));
        this.matchActive = true;
        this.onToast(err.message || 'Không thể gửi nước đi.');
      } finally {
        this.onlineState.pendingMove = false;
        this._renderAll();
      }
      return;
    }

    // Bot or Offline mode
    if (isGameOver) {
      this.matchActive = false;
      if (state.winner === 'w' || state.winner === 'b') {
        this.scores[state.winner] += 1;
        this.view.updateScores(this.scores.w, this.scores.b);
      }
      this._renderAll();
      return;
    }

    if (this.mode === 'bot' && state.turn === COLORS.BLACK) {
      this.isBotThinking = true;
      this._renderAll();
      this._scheduleBotMove();
      return;
    }

    this._renderAll();
  }

  _scheduleBotMove() {
    const difficulty = this.botDifficulty;
    this.botTimerId = setTimeout(() => {
      this.botTimerId = null;
      if (this.mode !== 'bot' || !this.matchActive) {
        this.isBotThinking = false;
        return;
      }

      const aiMove = chooseChessMove(this.model, difficulty);
      this.isBotThinking = false;

      if (!aiMove) {
        this._renderAll();
        return;
      }

      const botResult = this.model.makeMove({
        from: aiMove.from,
        to: aiMove.to,
        promotion: aiMove.promotion || 'q',
      });

      if (botResult) {
        this._playMoveSound(botResult);
        const nextState = botResult.state;
        if (nextState.status !== 'playing') {
          this.matchActive = false;
          if (nextState.winner === 'w' || nextState.winner === 'b') {
            this.scores[nextState.winner] += 1;
            this.view.updateScores(this.scores.w, this.scores.b);
          }
        }
      }

      this._renderAll();
    }, 280);
  }

  _handleLocalUndo() {
    if (this.mode === 'online' || !this.matchActive) return;

    this.isPromotionOpen = false;
    this.view.hidePromotionPicker();
    this._clearSelection();

    if (this.mode === 'bot') {
      const wasThinking = this.isBotThinking;
      this._cancelBotTurn();
      const state = this.model.getState();
      if (!state.canUndo) {
        this.onToast('Chưa có nước đi nào để hoàn tác.');
        return;
      }
      const steps =
        !wasThinking && state.lastMove?.color === COLORS.BLACK && state.moveCount >= 2 ? 2 : 1;
      for (let i = 0; i < steps; i += 1) {
        this.model.undo();
      }
      this._renderAll();
      return;
    }

    const undone = this.model.undo();
    if (!undone) {
      this.onToast('Chưa có nước đi nào để hoàn tác.');
      return;
    }
    this._renderAll();
  }

  async _handleSurrender() {
    if (!this.matchActive) return;
    this._cancelBotTurn();
    this._clearSelection();
    this.isPromotionOpen = false;
    this.view.hidePromotionPicker();

    if (this.mode === 'bot') {
      this.matchActive = false;
      this.scores.b += 1;
      this.view.updateScores(this.scores.w, this.scores.b);
      this.surrenderSummary = `${this.playerNames.b} thắng (${this.playerNames.w} đầu hàng)`;
      this._renderAll();
      return;
    }

    if (this.mode === 'offline') {
      const loser = this.model.getState().turn;
      const winner = loser === COLORS.WHITE ? COLORS.BLACK : COLORS.WHITE;
      this.matchActive = false;
      this.scores[winner] += 1;
      this.view.updateScores(this.scores.w, this.scores.b);
      this.surrenderSummary = `${this.playerNames[winner]} thắng (${this.playerNames[loser]} đầu hàng)`;
      this._renderAll();
      return;
    }

    if (this.onlineState.roomCode && this.onlineState.role) {
      const opponentColor = this.onlineState.role === COLORS.WHITE ? COLORS.BLACK : COLORS.WHITE;
      try {
        await this.roomService.surrender(opponentColor);
        this.onToast('Bạn đã đầu hàng ván này.');
      } catch (err) {
        this.onToast(err.message || 'Không thể gửi lệnh đầu hàng.');
      }
    }
  }

  async _handleRematch() {
    this._cancelBotTurn();
    this._clearSelection();
    this.isPromotionOpen = false;
    this.view.hidePromotionPicker();
    this.surrenderSummary = '';

    if (this.mode === 'bot' || this.mode === 'offline') {
      this.matchActive = true;
      this.model.reset();
      this._renderAll();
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
    this._clearSelection();
    this.isPromotionOpen = false;
    this.view.hidePromotionPicker();

    const hadRoom = Boolean(this.onlineState.roomCode);
    await this.roomService.leaveRoom();

    this.matchActive = false;
    this.surrenderSummary = '';
    this.onlineState = {
      roomCode: null,
      role: null,
      status: 'idle',
      round: 1,
      players: {},
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
      winner: '',
      endReason: '',
    };

    const url = new URL(window.location.href);
    let urlChanged = false;
    if (url.searchParams.get('game') === 'chess') {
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

    this.view.setFlipped(false);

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
    url.searchParams.set('game', 'chess');
    url.searchParams.set('room', this.onlineState.roomCode);
    try {
      await navigator.clipboard.writeText(url.toString());
      this.onToast('Đã copy link mời phòng Cờ Vua!');
    } catch {
      this.onToast(`Mã phòng của bạn: ${this.onlineState.roomCode}`);
    }
  }

  _renderAll() {
    const state = this.model.getState();
    const interactiveTurn = this._getInteractiveTurn(state);

    this.view.renderBoard(state, {
      selected: this.selected,
      legalMoves: this.legalMoves,
      interactiveTurn,
    });

    this.view.updatePlayActions({
      mode: this.mode,
      matchActive: this.matchActive,
      canUndo: state.canUndo && !this.isPromotionOpen,
    });

    this._syncPlayStatus(state);
  }

  _syncPlayStatus(state) {
    const moveCount = state.moveCount;
    const winner = state.winner || (this.mode === 'online' ? this.onlineState.winner : '');
    const endReason = state.endReason || (this.mode === 'online' ? this.onlineState.endReason : '');

    if (this.surrenderSummary) {
      this.view.updateStatus({
        text: this.surrenderSummary,
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }

    if (this.mode === 'online' && this.onlineState.status === 'abandoned') {
      this.view.updateStatus({
        text: 'Đối thủ đã rời phòng.',
        indicator: 'b',
        moveCount,
        isWin: false,
      });
      return;
    }

    if (winner === 'DRAW' || state.status === 'stalemate' || state.status === 'draw') {
      const drawText = DRAW_REASON_LABELS[endReason] || 'Hòa cờ!';
      this.view.updateStatus({
        text: drawText,
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }

    if (winner === 'w' || winner === 'b') {
      const winnerName = this.playerNames[winner] || (winner === 'w' ? 'Quân Trắng' : 'Quân Đen');
      const prefix = endReason === 'checkmate' ? 'Chiếu bí! ' : '';
      this.view.updateStatus({
        text: `${prefix}${winnerName} chiến thắng!`,
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }

    if (this.mode === 'bot' && this.isBotThinking) {
      this.view.updateStatus({
        text: `${this.playerNames.b} đang suy nghĩ...`,
        indicator: 'b',
        moveCount,
        isCheck: Boolean(state.inCheckColor),
        activeTurn: null,
      });
      return;
    }

    const turn = state.turn;
    const turnName = this.playerNames[turn] || (turn === 'w' ? 'Quân Trắng' : 'Quân Đen');
    const checkSuffix = state.inCheckColor === turn ? ' · Đang bị chiếu!' : '';

    if (this.mode === 'online') {
      const isMyTurn = turn === this.onlineState.role;
      this.view.updateStatus({
        text: isMyTurn
          ? `Đến lượt bạn (${turnName})${checkSuffix}`
          : `Chờ ${turnName} đi...${checkSuffix}`,
        indicator: turn,
        moveCount,
        isCheck: Boolean(state.inCheckColor),
        activeTurn: isMyTurn ? turn : null,
      });
      return;
    }

    const sideLabel = turn === 'w' ? 'Trắng' : 'Đen';
    this.view.updateStatus({
      text: `Lượt của ${turnName} (${sideLabel})${checkSuffix}`,
      indicator: turn,
      moveCount,
      isCheck: Boolean(state.inCheckColor),
      activeTurn: turn,
    });
  }
}
