import { BOARD_SIZE } from './caroModel.js';

// Hoshi (star point) coordinates for a 15x15 board
const STAR_POINTS = new Set(['3,3', '3,11', '7,7', '11,3', '11,11']);

function createPieceSvg(player) {
  if (player === 'X') {
    return (
      '<svg class="piece-svg piece-svg--x" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<path d="M5.5 5.5L18.5 18.5M18.5 5.5L5.5 18.5" stroke="currentColor" stroke-width="3.8" stroke-linecap="round" /></svg>'
    );
  }
  return (
    '<svg class="piece-svg piece-svg--o" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="7" stroke="currentColor" stroke-width="3.8" /></svg>'
  );
}

/**
 * CaroView — Manages Setup Screen, Online Waiting Room, and Active 15x15 Play Arena.
 */
export class CaroView {
  constructor() {
    // Two-stage screens
    this.setupScreenEl = document.getElementById('caro-setup-screen');
    this.playScreenEl = document.getElementById('caro-play-screen');

    // Mode switcher & setup panels
    this.modeBotBtn = document.getElementById('mode-bot-btn');
    this.modeOfflineBtn = document.getElementById('mode-offline-btn');
    this.modeOnlineBtn = document.getElementById('mode-online-btn');

    this.setupBotPanelEl = document.getElementById('setup-bot-panel');
    this.setupOfflinePanelEl = document.getElementById('setup-offline-panel');
    this.setupOnlinePanelEl = document.getElementById('setup-online-panel');

    // Bot & Offline setup inputs
    this.botPlayerNameInput = document.getElementById('bot-player-name');
    this.difficultyBtns = Array.from(document.querySelectorAll('.difficulty-btn'));
    this.startBotBtn = document.getElementById('start-bot-btn');

    this.offlineNameXInput = document.getElementById('offline-name-x');
    this.offlineNameOInput = document.getElementById('offline-name-o');
    this.startOfflineBtn = document.getElementById('start-offline-btn');

    // Online setup & waiting room
    this.firebaseMissingNoticeEl = document.getElementById('firebase-missing-notice');
    this.roomSetupControlsEl = document.getElementById('room-setup-controls');
    this.onlineNicknameInput = document.getElementById('online-nickname-input');
    this.createRoomBtn = document.getElementById('create-room-btn');
    this.joinRoomForm = document.getElementById('join-room-form');
    this.roomCodeInput = document.getElementById('room-code-input');
    this.joinRoomBtn = document.getElementById('join-room-btn');

    this.roomWaitingLobbyEl = document.getElementById('room-waiting-lobby');
    this.activeRoomCodeEl = document.getElementById('active-room-code');
    this.roomStateBadgeEl = document.getElementById('room-state-badge');
    this.copyInviteBtn = document.getElementById('copy-invite-btn');
    this.waitingSlotXEl = document.getElementById('waiting-slot-x');
    this.waitingSlotOEl = document.getElementById('waiting-slot-o');
    this.waitingNameXEl = document.getElementById('waiting-name-x');
    this.waitingNameOEl = document.getElementById('waiting-name-o');
    this.waitingReadyXEl = document.getElementById('waiting-ready-x');
    this.waitingReadyOEl = document.getElementById('waiting-ready-o');
    this.onlineReadyBtn = document.getElementById('online-ready-btn');
    this.onlineStartBtn = document.getElementById('online-start-btn');
    this.onlineWaitHostMsgEl = document.getElementById('online-wait-host-msg');
    this.leaveRoomBtn = document.getElementById('leave-room-btn');
    this.roomFeedbackMsgEl = document.getElementById('room-feedback-msg');

    // Play screen elements
    this.playModeBadgeEl = document.getElementById('play-mode-badge');
    this.turnBannerEl = document.getElementById('caro-turn-banner');
    this.turnIndicatorEl = document.getElementById('caro-turn-indicator');
    this.statusTextEl = document.getElementById('caro-status-text');
    this.moveCounterEl = document.getElementById('caro-move-counter');

    this.boardEl = document.getElementById('caro-board');
    this.winLineEl = document.getElementById('caro-win-line');
    this.winLineSegments = this.winLineEl ? Array.from(this.winLineEl.querySelectorAll('line')) : [];

    this.scoreXEl = document.getElementById('score-x');
    this.scoreOEl = document.getElementById('score-o');
    this.scoreBoxXEl = document.getElementById('score-box-x');
    this.scoreBoxOEl = document.getElementById('score-box-o');
    this.roleLabelXEl = document.getElementById('role-label-x');
    this.roleLabelOEl = document.getElementById('role-label-o');

    this.rematchBtn = document.getElementById('caro-rematch-btn');
    this.undoBtn = document.getElementById('caro-undo-btn');
    this.surrenderBtn = document.getElementById('caro-surrender-btn');
    this.exitBtn = document.getElementById('caro-exit-btn');

    this.cells = [];
    this.lastMoveCell = null;
    this._buildGrid(BOARD_SIZE);
  }

  _buildGrid(size) {
    this.boardEl.style.setProperty('--board-size', String(size));
    this.boardEl.innerHTML = '';
    const fragment = document.createDocumentFragment();
    this.cells = Array.from({ length: size }, () => Array(size).fill(null));

    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = STAR_POINTS.has(`${r},${c}`) ? 'caro-cell caro-cell--star' : 'caro-cell';
        btn.dataset.r = String(r);
        btn.dataset.c = String(c);
        btn.setAttribute('role', 'gridcell');
        btn.setAttribute('aria-label', `Hàng ${r + 1}, Cột ${c + 1}, trống`);
        fragment.appendChild(btn);
        this.cells[r][c] = btn;
      }
    }

    this.boardEl.appendChild(fragment);
  }

  onCellClick(handler) {
    this.boardEl.addEventListener('click', (event) => {
      const cell = event.target.closest('.caro-cell');
      if (!cell) return;
      const r = Number(cell.dataset.r);
      const c = Number(cell.dataset.c);
      handler(r, c);
    });
  }

  /**
   * Toggle between 'setup' (mode picker / Online waiting room) and 'play' (locked full board arena).
   */
  showScreen(screen) {
    const isPlay = screen === 'play';
    this.setupScreenEl.hidden = isPlay;
    this.playScreenEl.hidden = !isPlay;
    document.body.classList.toggle('is-playing-game', isPlay);
    window.scrollTo({ top: 0 });
  }

  setModeTab(mode, { firebaseReady, botDifficulty = 'medium', inOnlineRoom = false }) {
    const isBot = mode === 'bot';
    const isOffline = mode === 'offline';
    const isOnline = mode === 'online';

    this.modeBotBtn.classList.toggle('is-active', isBot);
    this.modeBotBtn.setAttribute('aria-selected', String(isBot));
    this.modeOfflineBtn.classList.toggle('is-active', isOffline);
    this.modeOfflineBtn.setAttribute('aria-selected', String(isOffline));
    this.modeOnlineBtn.classList.toggle('is-active', isOnline);
    this.modeOnlineBtn.setAttribute('aria-selected', String(isOnline));

    // Lock switching away from Online while inside a waiting room
    this.modeBotBtn.disabled = isOnline && inOnlineRoom;
    this.modeOfflineBtn.disabled = isOnline && inOnlineRoom;
    this.modeOnlineBtn.disabled = false;

    this.setupBotPanelEl.hidden = !isBot;
    this.setupOfflinePanelEl.hidden = !isOffline;
    this.setupOnlinePanelEl.hidden = !isOnline;

    if (isBot) {
      this.updateBotDifficultyUI(botDifficulty);
    }

    if (isOnline) {
      this.firebaseMissingNoticeEl.hidden = firebaseReady;
      this.createRoomBtn.disabled = !firebaseReady;
      this.roomCodeInput.disabled = !firebaseReady;
      this.joinRoomBtn.disabled = !firebaseReady;
      this.onlineNicknameInput.disabled = !firebaseReady;
    }
  }

  updateBotDifficultyUI(difficulty) {
    this.difficultyBtns.forEach((btn) => {
      const active = btn.dataset.difficulty === difficulty;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  updateOnlineWaitingRoom({ inRoom, roomCode = '', role = '', players = {}, statusText = 'Phòng chờ' }) {
    this.roomSetupControlsEl.hidden = inRoom;
    this.roomWaitingLobbyEl.hidden = !inRoom;

    if (!inRoom) return;

    this.activeRoomCodeEl.textContent = roomCode;
    this.roomStateBadgeEl.textContent = statusText;
    this.roomStateBadgeEl.classList.toggle('room-badge--live', Boolean(players.X && players.O));

    const playerX = players.X || null;
    const playerO = players.O || null;
    const xReady = Boolean(playerX?.ready);
    const oReady = Boolean(playerO?.ready);

    // Slot X
    this.waitingNameXEl.textContent = playerX?.name || 'Người chơi X';
    this.waitingReadyXEl.textContent = xReady ? 'Đã sẵn sàng' : 'Chưa sẵn sàng';
    this.waitingReadyXEl.classList.toggle('ready-pill--yes', xReady);
    this.waitingSlotXEl.classList.toggle('is-ready', xReady);

    // Slot O
    if (playerO) {
      this.waitingNameOEl.textContent = playerO.name || 'Người chơi O';
      this.waitingReadyOEl.textContent = oReady ? 'Đã sẵn sàng' : 'Chưa sẵn sàng';
      this.waitingReadyOEl.classList.toggle('ready-pill--yes', oReady);
      this.waitingSlotOEl.classList.toggle('is-ready', oReady);
    } else {
      this.waitingNameOEl.textContent = 'Đang chờ đối thủ...';
      this.waitingReadyOEl.textContent = 'Đang chờ';
      this.waitingReadyOEl.classList.remove('ready-pill--yes');
      this.waitingSlotOEl.classList.remove('is-ready');
    }

    // My ready button
    const myReady = role === 'X' ? xReady : oReady;
    this.onlineReadyBtn.textContent = myReady ? 'Hủy sẵn sàng' : 'Sẵn sàng';
    this.onlineReadyBtn.classList.toggle('btn--ghost', myReady);
    this.onlineReadyBtn.classList.toggle('btn--gold', !myReady);

    // Start button (Host X only, enabled ONLY when both X & O are present and Ready)
    const bothReady = Boolean(playerX && playerO && xReady && oReady);
    if (role === 'X') {
      this.onlineStartBtn.hidden = false;
      this.onlineStartBtn.disabled = !bothReady;
      this.onlineWaitHostMsgEl.hidden = true;
    } else {
      this.onlineStartBtn.hidden = true;
      this.onlineWaitHostMsgEl.hidden = !bothReady;
    }
  }

  setPlayMeta({ badgeText, nameX, nameO }) {
    this.playModeBadgeEl.textContent = badgeText;
    this.roleLabelXEl.textContent = nameX;
    this.roleLabelOEl.textContent = nameO;
  }

  updatePlayActions({ mode, matchActive }) {
    this.rematchBtn.hidden = matchActive;
    this.surrenderBtn.hidden = !matchActive;
    this.undoBtn.hidden = !matchActive || mode === 'online';
    this.exitBtn.hidden = false;
  }

  clearBoard() {
    this.lastMoveCell = null;
    this.clearWinningHighlight();
    for (let r = 0; r < this.cells.length; r += 1) {
      for (let c = 0; c < this.cells[r].length; c += 1) {
        const cell = this.cells[r][c];
        cell.innerHTML = '';
        cell.classList.remove('caro-cell--last', 'caro-cell--win');
        cell.disabled = false;
        cell.setAttribute('aria-label', `Hàng ${r + 1}, Cột ${c + 1}, trống`);
      }
    }
  }

  renderMove(r, c, player) {
    if (this.lastMoveCell) {
      this.lastMoveCell.classList.remove('caro-cell--last');
    }
    const cell = this.cells[r]?.[c];
    if (!cell) return;
    cell.innerHTML = createPieceSvg(player);
    cell.classList.add('caro-cell--last');
    cell.disabled = true;
    cell.setAttribute('aria-label', `Hàng ${r + 1}, Cột ${c + 1}, quân ${player}`);
    this.lastMoveCell = cell;
  }

  clearCell(r, c, newLastMove) {
    const cell = this.cells[r]?.[c];
    if (cell) {
      cell.innerHTML = '';
      cell.classList.remove('caro-cell--last', 'caro-cell--win');
      cell.disabled = false;
      cell.setAttribute('aria-label', `Hàng ${r + 1}, Cột ${c + 1}, trống`);
    }
    this.clearWinningHighlight();
    this.lastMoveCell = null;
    if (newLastMove) {
      const prev = this.cells[newLastMove.r]?.[newLastMove.c];
      if (prev) {
        prev.classList.add('caro-cell--last');
        this.lastMoveCell = prev;
      }
    }
  }

  highlightWinningLine(coords) {
    coords.forEach(([r, c], i) => {
      const cell = this.cells[r]?.[c];
      if (cell) {
        cell.style.setProperty('--i', String(i));
        cell.classList.add('caro-cell--win');
      }
    });

    if (!this.winLineEl || coords.length < 2) return;
    const [r1, c1] = coords[0];
    const [r2, c2] = coords[coords.length - 1];
    this.winLineSegments.forEach((line) => {
      line.setAttribute('x1', String(c1 + 0.5));
      line.setAttribute('y1', String(r1 + 0.5));
      line.setAttribute('x2', String(c2 + 0.5));
      line.setAttribute('y2', String(r2 + 0.5));
    });
    this.winLineEl.classList.remove('is-visible');
    void this.winLineEl.getBoundingClientRect();
    this.winLineEl.classList.add('is-visible');
  }

  clearWinningHighlight() {
    this.boardEl.querySelectorAll('.caro-cell--win').forEach((el) => {
      el.classList.remove('caro-cell--win');
      el.style.removeProperty('--i');
    });
    if (this.winLineEl) {
      this.winLineEl.classList.remove('is-visible');
    }
  }

  updateStatus({ text, indicator = 'x', moveCount = 0, isWin = false, activeTurn = null }) {
    this.statusTextEl.textContent = text;
    this.moveCounterEl.textContent = `Nước: ${moveCount}`;

    this.turnBannerEl.classList.toggle('turn-banner--win', Boolean(isWin));
    this.turnIndicatorEl.className = `turn-indicator turn-indicator--${indicator}`;

    this.boardEl.dataset.turn = !isWin && activeTurn ? activeTurn : '';

    this.scoreBoxXEl.classList.toggle('is-turn', !isWin && activeTurn === 'X');
    this.scoreBoxOEl.classList.toggle('is-turn', !isWin && activeTurn === 'O');
  }

  updateScores(scoreX, scoreO) {
    this.scoreXEl.textContent = String(scoreX);
    this.scoreOEl.textContent = String(scoreO);
  }

  setRoomFeedback(message = '') {
    if (!message) {
      this.roomFeedbackMsgEl.hidden = true;
      this.roomFeedbackMsgEl.textContent = '';
      return;
    }
    this.roomFeedbackMsgEl.hidden = false;
    this.roomFeedbackMsgEl.textContent = message;
  }
}
