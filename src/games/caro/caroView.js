import { BOARD_SIZE } from './caroModel.js';

// Hoshi (star point) coordinates for a 15x15 board
const STAR_POINTS = new Set(['3,3', '3,11', '7,7', '11,3', '11,11']);

function createPieceSvg(player) {
  if (player === 'X') {
    return '<svg class="piece-svg piece-svg--x" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
      '<path d="M5.5 5.5L18.5 18.5M18.5 5.5L5.5 18.5" stroke="currentColor" stroke-width="3.8" stroke-linecap="round" /></svg>';
  }
  return '<svg class="piece-svg piece-svg--o" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<circle cx="12" cy="12" r="7" stroke="currentColor" stroke-width="3.8" /></svg>';
}

/**
 * CaroView — DOM rendering & visual feedback for the 15x15 Caro board.
 */
export class CaroView {
  constructor() {
    this.boardEl = document.getElementById('caro-board');
    this.turnBannerEl = document.getElementById('caro-turn-banner');
    this.turnIndicatorEl = document.getElementById('caro-turn-indicator');
    this.statusTextEl = document.getElementById('caro-status-text');
    this.moveCounterEl = document.getElementById('caro-move-counter');

    this.scoreXEl = document.getElementById('score-x');
    this.scoreOEl = document.getElementById('score-o');
    this.scoreBoxXEl = document.getElementById('score-box-x');
    this.scoreBoxOEl = document.getElementById('score-box-o');
    this.roleLabelXEl = document.getElementById('role-label-x');
    this.roleLabelOEl = document.getElementById('role-label-o');

    this.modeBotBtn = document.getElementById('mode-bot-btn');
    this.modeOfflineBtn = document.getElementById('mode-offline-btn');
    this.modeOnlineBtn = document.getElementById('mode-online-btn');
    this.botDifficultyPanelEl = document.getElementById('bot-difficulty-panel');
    this.difficultyBtns = Array.from(document.querySelectorAll('.difficulty-btn'));
    this.onlinePanelEl = document.getElementById('online-panel');
    this.firebaseMissingNoticeEl = document.getElementById('firebase-missing-notice');
    this.roomSetupControlsEl = document.getElementById('room-setup-controls');
    this.roomActiveInfoEl = document.getElementById('room-active-info');
    this.roomStateBadgeEl = document.getElementById('room-state-badge');
    this.activeRoomCodeEl = document.getElementById('active-room-code');
    this.roomRoleInfoEl = document.getElementById('room-role-info');
    this.roomFeedbackMsgEl = document.getElementById('room-feedback-msg');

    this.createRoomBtn = document.getElementById('create-room-btn');
    this.joinRoomForm = document.getElementById('join-room-form');
    this.roomCodeInput = document.getElementById('room-code-input');
    this.copyInviteBtn = document.getElementById('copy-invite-btn');
    this.leaveRoomBtn = document.getElementById('leave-room-btn');

    this.startBtn = document.getElementById('caro-start-btn');
    this.startBtnLabel = document.getElementById('caro-start-label');
    this.undoBtn = document.getElementById('caro-undo-btn');
    this.surrenderBtn = document.getElementById('caro-surrender-btn');

    this.winLineEl = document.getElementById('caro-win-line');
    this.winLineSegments = this.winLineEl ? Array.from(this.winLineEl.querySelectorAll('line')) : [];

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
    // Restart the draw animation on every win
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

    // Drives the ghost-piece hover preview; empty when no one can move
    this.boardEl.dataset.turn = !isWin && activeTurn ? activeTurn : '';

    this.scoreBoxXEl.classList.toggle('is-turn', !isWin && activeTurn === 'X');
    this.scoreBoxOEl.classList.toggle('is-turn', !isWin && activeTurn === 'O');
  }

  updateScores(scoreX, scoreO) {
    this.scoreXEl.textContent = String(scoreX);
    this.scoreOEl.textContent = String(scoreO);
  }

  updateModeUI({ mode, firebaseReady, botDifficulty = 'medium' }) {
    const isBot = mode === 'bot';
    const isOffline = mode === 'offline';
    const isOnline = mode === 'online';

    this.modeBotBtn?.classList.toggle('is-active', isBot);
    this.modeBotBtn?.setAttribute('aria-selected', String(isBot));
    this.modeOfflineBtn.classList.toggle('is-active', isOffline);
    this.modeOfflineBtn.setAttribute('aria-selected', String(isOffline));
    this.modeOnlineBtn.classList.toggle('is-active', isOnline);
    this.modeOnlineBtn.setAttribute('aria-selected', String(isOnline));

    if (this.botDifficultyPanelEl) {
      this.botDifficultyPanelEl.hidden = !isBot;
    }
    this.onlinePanelEl.hidden = !isOnline;
    this.undoBtn.hidden = isOnline;

    if (isBot) {
      this.updateBotDifficultyUI(botDifficulty);
      const labelMap = { easy: 'Bot (Dễ)', medium: 'Bot (TB)', hard: 'Bot (Khó)' };
      this.roleLabelXEl.textContent = 'Bạn';
      this.roleLabelOEl.textContent = labelMap[botDifficulty] || 'Bot';
    } else if (isOnline) {
      this.firebaseMissingNoticeEl.hidden = firebaseReady;
      this.createRoomBtn.disabled = !firebaseReady;
      this.roomCodeInput.disabled = !firebaseReady;
      this.joinRoomForm.querySelector('button[type="submit"]').disabled = !firebaseReady;
    } else {
      this.roleLabelXEl.textContent = 'Người chơi 1';
      this.roleLabelOEl.textContent = 'Người chơi 2';
    }
  }

  updateBotDifficultyUI(difficulty) {
    this.difficultyBtns.forEach((btn) => {
      const active = btn.dataset.difficulty === difficulty;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    const labelMap = { easy: 'Bot (Dễ)', medium: 'Bot (TB)', hard: 'Bot (Khó)' };
    this.roleLabelOEl.textContent = labelMap[difficulty] || 'Bot';
  }

  updateRoomUI({ inRoom, roomCode = '', role = '', statusText = 'Chưa vào phòng', isLive = false }) {
    this.roomSetupControlsEl.hidden = inRoom;
    this.roomActiveInfoEl.hidden = !inRoom;
    this.roomStateBadgeEl.textContent = statusText;
    this.roomStateBadgeEl.classList.toggle('room-badge--live', isLive);

    if (inRoom) {
      this.activeRoomCodeEl.textContent = roomCode;
      this.roomRoleInfoEl.textContent = `Bạn đang cầm quân ${role}`;
      this.roleLabelXEl.textContent = role === 'X' ? 'Bạn' : 'Đối thủ';
      this.roleLabelOEl.textContent = role === 'O' ? 'Bạn' : 'Đối thủ';
    }
  }

  updateMatchControls({ mode, matchActive, hasPlayedOnce, inOnlineRoom, onlineStatus }) {
    const isBot = mode === 'bot';
    const isOffline = mode === 'offline';
    const isOnline = mode === 'online';

    // Lock the other 2 mode tabs while a match is actively in progress
    this.modeBotBtn.disabled = matchActive && !isBot;
    this.modeOfflineBtn.disabled = matchActive && !isOffline;
    this.modeOnlineBtn.disabled = matchActive && !isOnline;

    // Lock Bot difficulty buttons during an active Bot match
    this.difficultyBtns.forEach((btn) => {
      btn.disabled = isBot && matchActive;
    });

    if (isBot || isOffline) {
      this.startBtn.hidden = matchActive;
      this.startBtnLabel.textContent = hasPlayedOnce ? 'Chơi ván mới' : 'Bắt đầu trận';
      this.undoBtn.hidden = !matchActive;
      this.surrenderBtn.hidden = !matchActive;
      return;
    }

    // Online mode
    const showRematch = inOnlineRoom && (onlineStatus === 'finished' || onlineStatus === 'abandoned');
    this.startBtn.hidden = !showRematch;
    this.startBtnLabel.textContent = 'Chơi ván mới';
    this.undoBtn.hidden = true;
    this.surrenderBtn.hidden = !(inOnlineRoom && onlineStatus === 'playing');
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
