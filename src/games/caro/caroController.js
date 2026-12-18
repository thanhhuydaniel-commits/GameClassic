import { CaroModel } from './caroModel.js';
import { CaroView } from './caroView.js';
import { chooseCaroMove } from './caroAi.js';
import { RoomService, normalizeRoomCode } from '../../core/roomService.js';
import { sound } from '../../core/sound.js';

const DIFFICULTY_LABELS = {
  easy: 'Dễ',
  medium: 'Trung bình',
  hard: 'Khó',
};

/**
 * CaroController — Coordinates CaroModel, CaroView, CaroAI, Sound, and RoomService.
 * Supports 3 modes: 'bot' (Easy/Medium/Hard), 'offline' (2P same device), and 'online' (Firebase rooms),
 * with explicit Start / Surrender lifecycle and mode locking during active matches.
 */
export class CaroController {
  constructor({ onToast }) {
    this.model = new CaroModel();
    this.view = new CaroView();
    this.roomService = new RoomService();
    this.onToast = onToast || (() => {});

    this.mode = 'bot'; // 'bot' | 'offline' | 'online'
    this.botDifficulty = 'medium'; // 'easy' | 'medium' | 'hard'
    this.matchActive = false;
    this.hasPlayedOnce = false;
    this.surrenderSummary = '';

    this.botTimerId = null;
    this.isBotThinking = false;

    this.scores = { X: 0, O: 0 };
    this.onlineState = {
      roomCode: null,
      role: null,
      status: 'idle',
      round: 1,
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
    };

    this._bindEvents();
    this.setMode('bot', true);
  }

  _bindEvents() {
    this.view.onCellClick((r, c) => this._handleCellClick(r, c));

    this.view.modeBotBtn?.addEventListener('click', () => {
      if (this.matchActive) return;
      sound.playUiTap();
      this.setMode('bot');
    });

    this.view.modeOfflineBtn.addEventListener('click', () => {
      if (this.matchActive) return;
      sound.playUiTap();
      this.setMode('offline');
    });

    this.view.modeOnlineBtn.addEventListener('click', () => {
      if (this.matchActive) return;
      sound.playUiTap();
      this.setMode('online');
    });

    this.view.difficultyBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        if (this.matchActive) return;
        sound.playUiTap();
        this.setBotDifficulty(btn.dataset.difficulty);
      });
    });

    this.view.startBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleStartOrRematch();
    });

    this.view.undoBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleLocalUndo();
    });

    this.view.surrenderBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleSurrender();
    });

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

    this.view.leaveRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.leaveOnlineRoom();
    });
  }

  _cancelBotTurn() {
    if (this.botTimerId !== null) {
      clearTimeout(this.botTimerId);
      this.botTimerId = null;
    }
    this.isBotThinking = false;
  }

  _syncControls() {
    this.view.updateMatchControls({
      mode: this.mode,
      matchActive: this.matchActive,
      hasPlayedOnce: this.hasPlayedOnce,
      inOnlineRoom: Boolean(this.onlineState.roomCode),
      onlineStatus: this.onlineState.status,
    });
  }

  setBotDifficulty(level) {
    if (this.matchActive) return;
    if (!DIFFICULTY_LABELS[level] || level === this.botDifficulty) return;

    this._cancelBotTurn();
    this.botDifficulty = level;
    this.view.updateBotDifficultyUI(level);

    if (this.mode === 'bot') {
      this.scores = { X: 0, O: 0 };
      this.view.updateScores(0, 0);
      this.hasPlayedOnce = false;
      this.surrenderSummary = '';
      this.model.reset('X');
      this.view.clearBoard();
      this._syncControls();
      this._syncBotStatus();
      this.onToast(`Đã chọn Bot độ khó ${DIFFICULTY_LABELS[level]}.`);
    }
  }

  async setMode(nextMode, force = false) {
    if (!force && (this.mode === nextMode || this.matchActive)) {
      return;
    }

    this._cancelBotTurn();
    if (this.mode === 'online' && nextMode !== 'online') {
      await this.leaveOnlineRoom(true);
    }

    this.mode = nextMode;
    this.matchActive = false;
    this.hasPlayedOnce = false;
    this.surrenderSummary = '';
    this.scores = { X: 0, O: 0 };
    this.view.updateScores(0, 0);
    this.view.setRoomFeedback('');
    this.view.updateModeUI({
      mode: this.mode,
      firebaseReady: this.roomService.isAvailable(),
      botDifficulty: this.botDifficulty,
    });

    this.model.reset('X');
    this.view.clearBoard();
    this._syncControls();

    if (this.mode === 'bot') {
      this._syncBotStatus();
    } else if (this.mode === 'offline') {
      this._syncOfflineStatus();
    } else {
      this.view.updateRoomUI({ inRoom: false, statusText: 'Chưa vào phòng', isLive: false });
      this.view.updateStatus({
        text: this.roomService.isAvailable()
          ? 'Tạo phòng mới hoặc nhập mã để đấu Online'
          : 'Chưa có cấu hình Firebase (.env)',
        indicator: 'x',
        moveCount: 0,
      });
    }
  }

  async joinRoomFromUrl(roomCode) {
    this.matchActive = false;
    await this.setMode('online', true);
    if (!this.roomService.isAvailable()) {
      this.view.setRoomFeedback('Cần cấu hình Firebase (.env) để vào phòng Online.');
      return;
    }
    this.view.roomCodeInput.value = normalizeRoomCode(roomCode);
    await this._handleJoinRoom(roomCode);
  }

  async _handleStartOrRematch() {
    this._cancelBotTurn();

    if (this.mode === 'bot' || this.mode === 'offline') {
      this.matchActive = true;
      this.hasPlayedOnce = true;
      this.surrenderSummary = '';
      this.model.reset('X');
      this.view.clearBoard();
      this._syncControls();
      if (this.mode === 'bot') {
        this._syncBotStatus();
      } else {
        this._syncOfflineStatus();
      }
      this.onToast(
        this.mode === 'bot'
          ? `Bắt đầu đấu Bot (${DIFFICULTY_LABELS[this.botDifficulty]})!`
          : 'Bắt đầu ván đấu mới!'
      );
      return;
    }

    // Online rematch
    if (!this.onlineState.roomCode) {
      this.onToast('Bạn chưa ở trong phòng Online.');
      return;
    }
    try {
      const nextRound = this.onlineState.round + 1;
      await this.roomService.resetRound(nextRound);
      this.onToast(`Đã bắt đầu ván #${nextRound}.`);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể tạo ván mới.');
    }
  }

  async _handleSurrender() {
    if (!this.matchActive) return;
    this._cancelBotTurn();

    if (this.mode === 'bot') {
      this.matchActive = false;
      this.scores.O += 1;
      this.view.updateScores(this.scores.X, this.scores.O);
      this.surrenderSummary = `Bot (${DIFFICULTY_LABELS[this.botDifficulty]}) thắng (Bạn đầu hàng)`;
      this._syncControls();
      this._syncBotStatus();
      this.onToast('Bạn đã đầu hàng. Có thể đổi chế độ hoặc chơi ván mới.');
      return;
    }

    if (this.mode === 'offline') {
      const loser = this.model.currentPlayer;
      const winner = loser === 'X' ? 'O' : 'X';
      this.matchActive = false;
      this.scores[winner] += 1;
      this.view.updateScores(this.scores.X, this.scores.O);
      this.surrenderSummary = `Quân ${winner} thắng (${loser} đầu hàng)`;
      this._syncControls();
      this._syncOfflineStatus();
      this.onToast(`Quân ${loser} đã đầu hàng!`);
      return;
    }

    // Online surrender
    if (this.onlineState.roomCode && this.onlineState.role) {
      const opponentRole = this.onlineState.role === 'X' ? 'O' : 'X';
      try {
        await this.roomService.surrender(opponentRole);
        this.onToast('Bạn đã đầu hàng ván này.');
      } catch (err) {
        this.view.setRoomFeedback(err.message || 'Không thể gửi lệnh đầu hàng.');
      }
    }
  }

  async _handleCellClick(r, c) {
    if (this.mode === 'bot') {
      if (!this.matchActive) {
        this.onToast('Bấm "Bắt đầu trận" để vào ván chơi!');
        return;
      }
      this._handleBotModeClick(r, c);
      return;
    }

    if (this.mode === 'offline') {
      if (!this.matchActive) {
        this.onToast('Bấm "Bắt đầu trận" để vào ván chơi!');
        return;
      }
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
          sound.playMove(result.move.player);
        }
        this._syncControls();
      } else {
        sound.playMove(result.move.player);
      }

      this._syncOfflineStatus();
      return;
    }

    // Online mode
    if (!this.onlineState.roomCode) {
      this.onToast('Hãy tạo phòng hoặc vào phòng trước khi đánh.');
      return;
    }
    if (this.onlineState.status !== 'playing') {
      this.onToast(
        this.onlineState.status === 'waiting'
          ? 'Đang chờ đối thủ vào phòng...'
          : 'Ván đấu đã kết thúc. Bấm Chơi ván mới.'
      );
      return;
    }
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
    } else {
      sound.playMove(player);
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
      this.view.setRoomFeedback(err.message || 'Không thể gửi nước đi.');
    } finally {
      this.onlineState.pendingMove = false;
      this._syncOnlineStatus();
    }
  }

  _handleBotModeClick(r, c) {
    if (this.isBotThinking || this.model.winner || this.model.currentPlayer !== 'X') {
      return;
    }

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
        sound.playMove('X');
      }
      this._syncControls();
      this._syncBotStatus();
      return;
    }

    sound.playMove('X');
    this.isBotThinking = true;
    this._syncBotStatus();

    const difficulty = this.botDifficulty;
    const delayMs = difficulty === 'hard' ? 240 : 220;

    this.botTimerId = setTimeout(() => {
      this.botTimerId = null;
      if (this.mode !== 'bot' || !this.matchActive || this.model.winner) {
        this.isBotThinking = false;
        return;
      }

      const aiMove = chooseCaroMove(this.model.grid, 'O', difficulty);
      this.isBotThinking = false;

      if (!aiMove) {
        this._syncBotStatus();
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
            sound.playMove('O');
          }
          this._syncControls();
        } else {
          sound.playMove('O');
        }
      }

      this._syncBotStatus();
    }, delayMs);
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
      const stepsToUndo = !wasThinking && last?.player === 'O' && this.model.getMoveCount() >= 2 ? 2 : 1;
      for (let i = 0; i < stepsToUndo; i += 1) {
        const undone = this.model.undo();
        if (undone) {
          this.view.clearCell(undone.r, undone.c, this.model.getLastMove());
        }
      }

      this._syncBotStatus();
      return;
    }

    const undone = this.model.undo();
    if (!undone) {
      this.onToast('Chưa có nước đi nào để hoàn tác.');
      return;
    }
    this.view.clearCell(undone.r, undone.c, this.model.getLastMove());
    this._syncOfflineStatus();
  }

  async _handleCreateRoom() {
    this.view.setRoomFeedback('');
    this.view.createRoomBtn.disabled = true;
    try {
      const { roomCode, role } = await this.roomService.createRoom('caro');
      this._enterOnlineRoom(roomCode, role);
      this.onToast(`Đã tạo phòng ${roomCode}. Gửi link cho bạn bè để chơi!`);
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
    try {
      const { roomCode, role } = await this.roomService.joinRoom(code, 'caro');
      this._enterOnlineRoom(roomCode, role);
      this.onToast(`Đã vào phòng ${roomCode} (Quân ${role}).`);
    } catch (err) {
      this.view.setRoomFeedback(err.message || 'Không thể vào phòng.');
    }
  }

  _enterOnlineRoom(roomCode, role) {
    this.onlineState = {
      roomCode,
      role,
      status: 'waiting',
      round: 1,
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
    };

    this.matchActive = false;
    this.model.reset('X');
    this.view.clearBoard();
    this.view.updateRoomUI({
      inRoom: true,
      roomCode,
      role,
      statusText: 'Đang kết nối...',
      isLive: true,
    });
    this._syncControls();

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

  _handleRoomMeta(meta) {
    if (meta.round > this.onlineState.round) {
      this.onlineState.round = meta.round;
      this.onlineState.appliedMoveKeys.clear();
      const startingPlayer = meta.round % 2 === 1 ? 'X' : 'O';
      this.model.reset(startingPlayer);
      this.view.clearBoard();
    }

    this.onlineState.status = meta.status;
    this.matchActive = meta.status === 'playing';

    if (meta.winner && meta.winner !== 'DRAW' && this.onlineState.scoredRound !== meta.round) {
      this.onlineState.scoredRound = meta.round;
      if (this.scores[meta.winner] !== undefined) {
        this.scores[meta.winner] += 1;
        this.view.updateScores(this.scores.X, this.scores.O);
      }
    }

    const badgeMap = {
      waiting: 'Chờ đối thủ',
      playing: 'Đang đấu',
      finished: 'Đã kết thúc',
      abandoned: 'Đối thủ đã rời',
    };

    this.view.updateRoomUI({
      inRoom: true,
      roomCode: this.onlineState.roomCode,
      role: this.onlineState.role,
      statusText: badgeMap[meta.status] || meta.status,
      isLive: meta.status === 'playing' || meta.status === 'waiting',
    });

    this._syncControls();
    this._syncOnlineStatus(meta.winner);
  }

  _handleRemoteMove(move, key) {
    if (this.onlineState.appliedMoveKeys.has(String(key))) {
      return;
    }
    this.onlineState.appliedMoveKeys.add(String(key));
    const result = this.model.place(move.r, move.c, move.player);
    if (!result) return;

    this.view.renderMove(move.r, move.c, move.player);
    if (result.winner && result.winner !== 'DRAW') {
      this.view.highlightWinningLine(result.winningLine);
      sound.playWin();
    } else {
      sound.playMove(move.player);
    }

    this._syncOnlineStatus();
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
      appliedMoveKeys: new Set(),
      pendingMove: false,
      scoredRound: 0,
    };

    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState({}, '', url.toString());
    }

    if (this.mode === 'online') {
      this.model.reset('X');
      this.view.clearBoard();
      this.view.updateRoomUI({ inRoom: false, statusText: 'Chưa vào phòng', isLive: false });
      this.view.updateStatus({
        text: 'Tạo phòng mới hoặc nhập mã để đấu Online',
        indicator: 'x',
        moveCount: 0,
      });
    }

    this._syncControls();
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

  _syncBotStatus() {
    const moveCount = this.model.getMoveCount();
    if (this.surrenderSummary) {
      this.view.updateStatus({
        text: this.surrenderSummary,
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }
    if (this.model.winner === 'DRAW') {
      this.view.updateStatus({
        text: 'Hòa cờ! Bàn cờ đã kín.',
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }
    if (this.model.winner === 'X') {
      this.view.updateStatus({
        text: 'Bạn chiến thắng!',
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }
    if (this.model.winner === 'O') {
      this.view.updateStatus({
        text: `Bot (${DIFFICULTY_LABELS[this.botDifficulty]}) chiến thắng!`,
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }

    if (!this.matchActive) {
      this.view.updateStatus({
        text: 'Chọn độ khó rồi bấm Bắt đầu trận',
        indicator: 'x',
        moveCount,
        isWin: false,
        activeTurn: null,
      });
      return;
    }

    if (this.isBotThinking) {
      this.view.updateStatus({
        text: 'Bot đang suy nghĩ...',
        indicator: 'o',
        moveCount,
        isWin: false,
        activeTurn: null,
      });
      return;
    }

    this.view.updateStatus({
      text: 'Lượt của bạn (Quân X)',
      indicator: 'x',
      moveCount,
      isWin: false,
      activeTurn: 'X',
    });
  }

  _syncOfflineStatus() {
    const moveCount = this.model.getMoveCount();
    if (this.surrenderSummary) {
      this.view.updateStatus({
        text: this.surrenderSummary,
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }
    if (this.model.winner === 'DRAW') {
      this.view.updateStatus({
        text: 'Hòa cờ! Bàn cờ đã kín.',
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }
    if (this.model.winner) {
      this.view.updateStatus({
        text: `Quân ${this.model.winner} chiến thắng!`,
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }
    if (!this.matchActive) {
      this.view.updateStatus({
        text: 'Bấm Bắt đầu trận để vào ván chơi',
        indicator: 'x',
        moveCount,
        isWin: false,
        activeTurn: null,
      });
      return;
    }

    const turn = this.model.currentPlayer;
    this.view.updateStatus({
      text: `Lượt của quân ${turn}`,
      indicator: turn.toLowerCase(),
      moveCount,
      isWin: false,
      activeTurn: turn,
    });
  }

  _syncOnlineStatus(remoteWinner = '') {
    const moveCount = this.model.getMoveCount();
    const winner = this.model.winner || remoteWinner;

    if (this.onlineState.status === 'waiting') {
      this.view.updateStatus({
        text: `Phòng ${this.onlineState.roomCode} — Đang chờ đối thủ vào...`,
        indicator: 'x',
        moveCount,
      });
      return;
    }
    if (this.onlineState.status === 'abandoned') {
      this.view.updateStatus({
        text: 'Đối thủ đã rời phòng.',
        indicator: 'o',
        moveCount,
      });
      return;
    }
    if (winner === 'DRAW') {
      this.view.updateStatus({
        text: 'Hòa cờ! Bấm Chơi ván mới.',
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }
    if (winner) {
      const iWon = winner === this.onlineState.role;
      this.view.updateStatus({
        text: iWon ? `Bạn (${winner}) chiến thắng!` : `Đối thủ (${winner}) chiến thắng!`,
        indicator: 'win',
        moveCount,
        isWin: true,
      });
      return;
    }

    const turn = this.model.currentPlayer;
    const isMyTurn = turn === this.onlineState.role;
    this.view.updateStatus({
      text: isMyTurn ? `Đến lượt bạn (Quân ${turn})` : `Đang chờ đối thủ (Quân ${turn})...`,
      indicator: turn.toLowerCase(),
      moveCount,
      isWin: false,
      activeTurn: turn,
    });
  }
}
