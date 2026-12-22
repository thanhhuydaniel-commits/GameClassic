import { BOARD_SIZE, PROMOTION_PIECES } from './chessModel.js';

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const PIECE_SORT_ORDER = { q: 0, r: 1, b: 2, n: 3, p: 4 };
const PIECE_NAMES_VI = {
  p: 'Tốt',
  n: 'Mã',
  b: 'Tượng',
  r: 'Xe',
  q: 'Hậu',
  k: 'Vua',
};

/**
 * Crisp Staunton-style SVG chess pieces tuned for Sticker-Book Neo-Brutalist contrast
 * on both light (#f3dfb8) and dark (#b87c4c) squares.
 */
function createChessPieceSvg(color, type, extraClass = '') {
  const isWhite = color === 'w';
  const fill = isWhite ? '#ffffff' : '#1e293b';
  const stroke = '#16213e';
  const detail = isWhite ? '#16213e' : '#e2e8f0';
  const cls = `chess-piece-svg chess-piece-svg--${color}${extraClass ? ` ${extraClass}` : ''}`;

  let body = '';
  switch (type) {
    case 'p':
      body = `
        <path d="M22.5 9c-2.21 0-4 1.79-4 4 0 .89.29 1.71.78 2.38C17.33 16.5 16 18.59 16 21c0 2.03.94 3.84 2.41 5.03-3 1.06-7.41 5.55-7.41 13.47h23c0-7.92-4.41-12.41-7.41-13.47 1.47-1.19 2.41-3 2.41-5.03 0-2.41-1.33-4.5-3.28-5.62.49-.67.78-1.49.78-2.38 0-2.21-1.79-4-4-4z"
          fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
        ${!isWhite ? `<path d="M15.5 36.5h14" stroke="${detail}" stroke-width="1.6" stroke-linecap="round" />` : ''}
      `;
      break;
    case 'r':
      body = `
        <g fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 39h27v-3H9v3zM12 36v-4h21v4H12zM11 14V9h4v2h5V9h5v2h5V9h4v5" />
          <path d="M34 14l-3 3H14l-3-3" />
          <path d="M31 17v12.5H14V17" />
          <path d="M31 29.5l1.5 2.5h-20l1.5-2.5" />
        </g>
        <path d="M14 17h17M14 29.5h17M12.5 32h20" stroke="${detail}" stroke-width="1.5" stroke-linecap="round" fill="none" />
      `;
      break;
    case 'n':
      body = `
        <g fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22 10c10.5 1 16.5 8 16 29H15c0-9 10-6.5 8-21" />
          <path d="M24 18c.38 2.91-5.55 7.37-8 9-3 2-2.82 4.34-5 4-1.042-.94 1.41-3.04 0-3-1 0 .19 1.23-1 2-1 0-4.003 1-4-4 0-2 6-12 6-12s1.89-1.9 2-3.5c-.73-.994-.5-2-.5-3 1-1 3 2.5 3 2.5h2s.78-1.992 2.5-3c1 0 1 3 1 3" />
        </g>
        <circle cx="15" cy="15.5" r="1.4" fill="${detail}" />
        <path d="M24.55 10.4l-.45 1.45.5.15c3.15 1 5.65 2.49 7.9 6.75S35.75 29.06 35.25 39" stroke="${detail}" stroke-width="1.5" stroke-linecap="round" fill="none" />
      `;
      break;
    case 'b':
      body = `
        <g fill="${fill}" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M9 36c3.39-.97 10.11.43 13.5-2 3.39 2.43 10.11 1.03 13.5 2 0 0 1.65.54 3 2-.68.97-1.65.99-3 .5-3.39-.97-10.11.46-13.5-1-3.39 1.46-10.11.03-13.5 1-1.354.49-2.323.47-3-.5 1.354-1.94 3-2 3-2z" />
          <path d="M15 32c2.5 2.5 12.5 2.5 15 0 .5-1.5 0-2 0-2 0-2.5-2.5-4-2.5-4 5.5-1.5 6-11.5-5-15.5-11 4-10.5 14-5 15.5 0 0-2.5 1.5-2.5 4 0 0-.5.5 0 2z" />
          <circle cx="22.5" cy="8" r="2.6" />
        </g>
        <path d="M17.5 26h10M15 30h15M22.5 15.5v5M20 18h5" stroke="${detail}" stroke-width="1.7" stroke-linecap="round" fill="none" />
      `;
      break;
    case 'q':
      body = `
        <g fill="${fill}" stroke="${stroke}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="6" cy="12" r="2.4" />
          <circle cx="14" cy="9" r="2.4" />
          <circle cx="22.5" cy="8" r="2.4" />
          <circle cx="31" cy="9" r="2.4" />
          <circle cx="39" cy="12" r="2.4" />
          <path d="M9 26c8.5-1.5 21-1.5 27 0l2.5-12.5L31 25l-.3-14.1-5.2 13.6-3-14.5-3 14.5-5.2-13.6L14 25 6.5 13.5 9 26z" />
          <path d="M9 26c0 2 1.5 2 2.5 4 1 1.5 1 1 .5 3.5-1.5 1-1.5 2.5-1.5 2.5-1.5 1.5.5 2.5.5 2.5 6.5 1 16.5 1 23 0 0 0 1.5-1 0-2.5 0 0 .5-1.5-1-2.5-.5-2.5-.5-2 .5-3.5 1-2 2.5-2 2.5-4-8.5-1.5-18.5-1.5-27 0z" />
        </g>
        <path d="M11.5 30c3.5-1 18.5-1 22 0M12 33.5c6-1 15-1 21 0" stroke="${detail}" stroke-width="1.5" stroke-linecap="round" fill="none" />
      `;
      break;
    case 'k':
      body = `
        <g stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M22.5 11.63V6M20 8h5" fill="none" />
          <path d="M22.5 25s4.5-7.5 3-10.5c0 0-1-2.5-3-2.5s-3 2.5-3 2.5c-1.5 3 3 10.5 3 10.5" fill="${fill}" />
          <path d="M11.5 37c5.5 3.5 15.5 3.5 21 0v-7s9-4.5 6-10.5c-4-6.5-13.5-3.5-16 4V27v-3.5c-3.5-7.5-13-10.5-16-4-3 6 5 10 5 10V37z" fill="${fill}" />
        </g>
        <path d="M11.5 30c5.5-3 15.5-3 21 0M11.5 33.5c5.5-3 15.5-3 21 0M11.5 37c5.5-3 15.5-3 21 0" stroke="${detail}" stroke-width="1.5" stroke-linecap="round" fill="none" />
      `;
      break;
    default:
      break;
  }

  return `<svg class="${cls}" viewBox="0 0 45 45" fill="none" aria-hidden="true">${body}</svg>`;
}

/**
 * ChessView — Manages Chess Setup Screen, Online Waiting Room, 8x8 Play Arena,
 * Captured Pieces Tray, and Pawn Promotion Picker.
 */
export class ChessView {
  constructor() {
    this.rootEl = document.getElementById('chess-view');

    // Two-stage screens
    this.setupScreenEl = document.getElementById('chess-setup-screen');
    this.playScreenEl = document.getElementById('chess-play-screen');

    // Mode switcher & setup panels
    this.modeBotBtn = document.getElementById('chess-mode-bot-btn');
    this.modeOfflineBtn = document.getElementById('chess-mode-offline-btn');
    this.modeOnlineBtn = document.getElementById('chess-mode-online-btn');

    this.setupBotPanelEl = document.getElementById('chess-setup-bot-panel');
    this.setupOfflinePanelEl = document.getElementById('chess-setup-offline-panel');
    this.setupOnlinePanelEl = document.getElementById('chess-setup-online-panel');

    // Bot & Offline inputs
    this.botPlayerNameInput = document.getElementById('chess-bot-player-name');
    this.difficultyBtns = Array.from(this.rootEl.querySelectorAll('.chess-difficulty-btn'));
    this.startBotBtn = document.getElementById('chess-start-bot-btn');

    this.offlineNameWInput = document.getElementById('chess-offline-name-w');
    this.offlineNameBInput = document.getElementById('chess-offline-name-b');
    this.startOfflineBtn = document.getElementById('chess-start-offline-btn');

    // Online setup & waiting room
    this.firebaseMissingNoticeEl = document.getElementById('chess-firebase-missing-notice');
    this.roomSetupControlsEl = document.getElementById('chess-room-setup-controls');
    this.onlineNicknameInput = document.getElementById('chess-online-nickname-input');
    this.createRoomBtn = document.getElementById('chess-create-room-btn');
    this.joinRoomForm = document.getElementById('chess-join-room-form');
    this.roomCodeInput = document.getElementById('chess-room-code-input');
    this.joinRoomBtn = document.getElementById('chess-join-room-btn');

    this.roomWaitingLobbyEl = document.getElementById('chess-room-waiting-lobby');
    this.activeRoomCodeEl = document.getElementById('chess-active-room-code');
    this.roomStateBadgeEl = document.getElementById('chess-room-state-badge');
    this.copyInviteBtn = document.getElementById('chess-copy-invite-btn');
    this.waitingSlotWEl = document.getElementById('chess-waiting-slot-w');
    this.waitingSlotBEl = document.getElementById('chess-waiting-slot-b');
    this.waitingNameWEl = document.getElementById('chess-waiting-name-w');
    this.waitingNameBEl = document.getElementById('chess-waiting-name-b');
    this.waitingReadyWEl = document.getElementById('chess-waiting-ready-w');
    this.waitingReadyBEl = document.getElementById('chess-waiting-ready-b');
    this.onlineReadyBtn = document.getElementById('chess-online-ready-btn');
    this.onlineStartBtn = document.getElementById('chess-online-start-btn');
    this.onlineWaitHostMsgEl = document.getElementById('chess-online-wait-host-msg');
    this.leaveRoomBtn = document.getElementById('chess-leave-room-btn');
    this.roomFeedbackMsgEl = document.getElementById('chess-room-feedback-msg');

    // Play screen elements
    this.playModeBadgeEl = document.getElementById('chess-play-mode-badge');
    this.turnBannerEl = document.getElementById('chess-turn-banner');
    this.turnIndicatorEl = document.getElementById('chess-turn-indicator');
    this.statusTextEl = document.getElementById('chess-status-text');
    this.moveCounterEl = document.getElementById('chess-move-counter');

    this.capturedWEl = document.getElementById('chess-captured-w');
    this.capturedBEl = document.getElementById('chess-captured-b');

    this.boardEl = document.getElementById('chess-board');
    this.promotionModalEl = document.getElementById('chess-promotion-modal');
    this.promoOptionsEl = document.getElementById('chess-promo-options');
    this.promoCancelBtn = document.getElementById('chess-promo-cancel-btn');

    this.scoreWEl = document.getElementById('chess-score-w');
    this.scoreBEl = document.getElementById('chess-score-b');
    this.scoreBoxWEl = document.getElementById('chess-score-box-w');
    this.scoreBoxBEl = document.getElementById('chess-score-box-b');
    this.roleLabelWEl = document.getElementById('chess-role-label-w');
    this.roleLabelBEl = document.getElementById('chess-role-label-b');

    this.rematchBtn = document.getElementById('chess-rematch-btn');
    this.undoBtn = document.getElementById('chess-undo-btn');
    this.surrenderBtn = document.getElementById('chess-surrender-btn');
    this.exitBtn = document.getElementById('chess-exit-btn');

    this.flipped = false;
    this.cells = [];
    this._promoResolver = null;

    this._buildGrid();
    this._bindPromotionCancel();
  }

  _buildGrid() {
    this.boardEl.innerHTML = '';
    const fragment = document.createDocumentFragment();
    this.cells = Array.from({ length: BOARD_SIZE }, () => Array(BOARD_SIZE).fill(null));

    for (let vr = 0; vr < BOARD_SIZE; vr += 1) {
      for (let vc = 0; vc < BOARD_SIZE; vc += 1) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'chess-cell';
        btn.setAttribute('role', 'gridcell');

        const pieceSlot = document.createElement('span');
        pieceSlot.className = 'chess-piece-slot';
        btn.appendChild(pieceSlot);

        if (vc === 0) {
          const rankEl = document.createElement('span');
          rankEl.className = 'chess-coord chess-coord--rank';
          rankEl.setAttribute('aria-hidden', 'true');
          btn.appendChild(rankEl);
        }
        if (vr === BOARD_SIZE - 1) {
          const fileEl = document.createElement('span');
          fileEl.className = 'chess-coord chess-coord--file';
          fileEl.setAttribute('aria-hidden', 'true');
          btn.appendChild(fileEl);
        }

        fragment.appendChild(btn);
        this.cells[vr][vc] = {
          btn,
          pieceSlot,
          pieceKey: '',
        };
      }
    }

    this.boardEl.appendChild(fragment);
    this._applyOrientationCoords();
  }

  _applyOrientationCoords() {
    for (let vr = 0; vr < BOARD_SIZE; vr += 1) {
      for (let vc = 0; vc < BOARD_SIZE; vc += 1) {
        const r = this.flipped ? BOARD_SIZE - 1 - vr : vr;
        const c = this.flipped ? BOARD_SIZE - 1 - vc : vc;
        const entry = this.cells[vr][vc];
        const isLight = (r + c) % 2 === 0;

        entry.btn.dataset.r = String(r);
        entry.btn.dataset.c = String(c);
        entry.btn.classList.toggle('chess-cell--light', isLight);
        entry.btn.classList.toggle('chess-cell--dark', !isLight);

        const rankEl = entry.btn.querySelector('.chess-coord--rank');
        if (rankEl) rankEl.textContent = String(8 - r);
        const fileEl = entry.btn.querySelector('.chess-coord--file');
        if (fileEl) fileEl.textContent = FILES[c];
      }
    }
  }

  setFlipped(flipped) {
    const next = Boolean(flipped);
    if (this.flipped === next) return;
    this.flipped = next;
    this._applyOrientationCoords();
  }

  onSquareClick(handler) {
    this.boardEl.addEventListener('click', (event) => {
      const cell = event.target.closest('.chess-cell');
      if (!cell) return;
      const r = Number(cell.dataset.r);
      const c = Number(cell.dataset.c);
      handler(r, c);
    });
  }

  _bindPromotionCancel() {
    this.promoCancelBtn.addEventListener('click', () => {
      this._resolvePromotion(null);
    });
    this.promotionModalEl.addEventListener('click', (event) => {
      if (event.target === this.promotionModalEl) {
        this._resolvePromotion(null);
      }
    });
  }

  _resolvePromotion(choice) {
    const resolver = this._promoResolver;
    this._promoResolver = null;
    this.promotionModalEl.hidden = true;
    this.promoOptionsEl.innerHTML = '';
    if (resolver) resolver(choice);
  }

  showPromotionPicker(color) {
    this.hidePromotionPicker();
    this.promoOptionsEl.innerHTML = '';

    PROMOTION_PIECES.forEach((type) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chess-promo-btn';
      btn.dataset.piece = type;
      btn.setAttribute('aria-label', `Phong cấp thành ${PIECE_NAMES_VI[type]}`);
      btn.innerHTML = `${createChessPieceSvg(color, type)}<span>${PIECE_NAMES_VI[type]}</span>`;
      btn.addEventListener('click', () => {
        this._resolvePromotion(type);
      });
      this.promoOptionsEl.appendChild(btn);
    });

    this.promotionModalEl.hidden = false;

    return new Promise((resolve) => {
      this._promoResolver = resolve;
    });
  }

  hidePromotionPicker() {
    if (this._promoResolver) {
      this._resolvePromotion(null);
    } else {
      this.promotionModalEl.hidden = true;
      this.promoOptionsEl.innerHTML = '';
    }
  }

  showScreen(screen) {
    const isPlay = screen === 'play';
    this.setupScreenEl.hidden = isPlay;
    this.playScreenEl.hidden = !isPlay;
    document.body.classList.toggle('is-playing-game', isPlay);
    if (!isPlay) {
      this.hidePromotionPicker();
    }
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
    this.roomStateBadgeEl.classList.toggle('room-badge--live', Boolean(players.w && players.b));

    const playerW = players.w || null;
    const playerB = players.b || null;
    const wReady = Boolean(playerW?.ready);
    const bReady = Boolean(playerB?.ready);

    // Slot White (Host)
    this.waitingNameWEl.textContent = playerW?.name || 'Quân Trắng';
    this.waitingReadyWEl.textContent = wReady ? 'Đã sẵn sàng' : 'Chưa sẵn sàng';
    this.waitingReadyWEl.classList.toggle('ready-pill--yes', wReady);
    this.waitingSlotWEl.classList.toggle('is-ready', wReady);

    // Slot Black (Guest)
    if (playerB) {
      this.waitingNameBEl.textContent = playerB.name || 'Quân Đen';
      this.waitingReadyBEl.textContent = bReady ? 'Đã sẵn sàng' : 'Chưa sẵn sàng';
      this.waitingReadyBEl.classList.toggle('ready-pill--yes', bReady);
      this.waitingSlotBEl.classList.toggle('is-ready', bReady);
    } else {
      this.waitingNameBEl.textContent = 'Đang chờ đối thủ...';
      this.waitingReadyBEl.textContent = 'Đang chờ';
      this.waitingReadyBEl.classList.remove('ready-pill--yes');
      this.waitingSlotBEl.classList.remove('is-ready');
    }

    const myReady = role === 'w' ? wReady : bReady;
    this.onlineReadyBtn.textContent = myReady ? 'Hủy sẵn sàng' : 'Sẵn sàng';
    this.onlineReadyBtn.classList.toggle('btn--ghost', myReady);
    this.onlineReadyBtn.classList.toggle('btn--gold', !myReady);

    const bothReady = Boolean(playerW && playerB && wReady && bReady);
    if (role === 'w') {
      this.onlineStartBtn.hidden = false;
      this.onlineStartBtn.disabled = !bothReady;
      this.onlineWaitHostMsgEl.hidden = true;
    } else {
      this.onlineStartBtn.hidden = true;
      this.onlineWaitHostMsgEl.hidden = !bothReady;
    }
  }

  setPlayMeta({ badgeText, nameW, nameB }) {
    this.playModeBadgeEl.textContent = badgeText;
    this.roleLabelWEl.textContent = nameW;
    this.roleLabelBEl.textContent = nameB;
  }

  updatePlayActions({ mode, matchActive, canUndo = false }) {
    this.rematchBtn.hidden = matchActive;
    this.surrenderBtn.hidden = !matchActive;
    this.undoBtn.hidden = !matchActive || mode === 'online';
    this.undoBtn.disabled = !canUndo;
    this.exitBtn.hidden = false;
  }

  renderBoard(state, { selected = null, legalMoves = [], interactiveTurn = null } = {}) {
    const { board, lastMove, kingInCheckPos } = state;

    const legalMap = new Map();
    legalMoves.forEach((m) => {
      legalMap.set(`${m.to.r},${m.to.c}`, Boolean(m.isCapture || m.isEnPassant));
    });

    for (let vr = 0; vr < BOARD_SIZE; vr += 1) {
      for (let vc = 0; vc < BOARD_SIZE; vc += 1) {
        const r = this.flipped ? BOARD_SIZE - 1 - vr : vr;
        const c = this.flipped ? BOARD_SIZE - 1 - vc : vc;
        const entry = this.cells[vr][vc];
        const piece = board[r][c];
        const pieceKey = piece ? `${piece.color}-${piece.type}` : '';

        const isSelected = Boolean(selected && selected.r === r && selected.c === c);
        const key = `${r},${c}`;
        const isLegalTarget = legalMap.has(key);
        const isCaptureTarget = isLegalTarget && legalMap.get(key);
        const isLastFrom = Boolean(lastMove && lastMove.from.r === r && lastMove.from.c === c);
        const isLastTo = Boolean(lastMove && lastMove.to.r === r && lastMove.to.c === c);
        const isCheck = Boolean(kingInCheckPos && kingInCheckPos.r === r && kingInCheckPos.c === c);
        const isSelectableOwn = Boolean(interactiveTurn && piece && piece.color === interactiveTurn);

        if (entry.pieceKey !== pieceKey) {
          entry.pieceKey = pieceKey;
          entry.pieceSlot.innerHTML = piece
            ? createChessPieceSvg(piece.color, piece.type, isLastTo ? 'chess-piece-svg--pop' : '')
            : '';
        }

        const btn = entry.btn;
        btn.classList.toggle('chess-cell--selected', isSelected);
        btn.classList.toggle('chess-cell--legal', isLegalTarget && !isCaptureTarget);
        btn.classList.toggle('chess-cell--capture', isCaptureTarget);
        btn.classList.toggle('chess-cell--last-from', isLastFrom);
        btn.classList.toggle('chess-cell--last-to', isLastTo);
        btn.classList.toggle('chess-cell--check', isCheck);
        btn.classList.toggle('chess-cell--clickable', isSelectableOwn || isLegalTarget);

        const sqLabel = `${FILES[c]}${8 - r}`;
        const pieceDesc = piece
          ? `${PIECE_NAMES_VI[piece.type]} ${piece.color === 'w' ? 'Trắng' : 'Đen'}`
          : 'trống';
        btn.setAttribute('aria-label', `Ô ${sqLabel}, ${pieceDesc}`);
      }
    }

    this.renderCaptured(state.captured || { w: [], b: [] });
  }

  renderCaptured(captured) {
    const renderTray = (el, types, pieceColor) => {
      if (!types || types.length === 0) {
        el.innerHTML = '<span class="chess-captured-empty">—</span>';
        return;
      }
      const sorted = [...types].sort(
        (a, b) => (PIECE_SORT_ORDER[a] ?? 9) - (PIECE_SORT_ORDER[b] ?? 9)
      );
      el.innerHTML = sorted
        .map((t) => `<span class="chess-captured-icon">${createChessPieceSvg(pieceColor, t)}</span>`)
        .join('');
    };

    // captured.w holds Black pieces captured by White; captured.b holds White pieces captured by Black
    renderTray(this.capturedWEl, captured.w, 'b');
    renderTray(this.capturedBEl, captured.b, 'w');
  }

  updateStatus({ text, indicator = 'w', moveCount = 0, isWin = false, isCheck = false, activeTurn = null }) {
    this.statusTextEl.textContent = text;
    this.moveCounterEl.textContent = `Nước: ${moveCount}`;

    this.turnBannerEl.classList.toggle('turn-banner--win', Boolean(isWin));
    this.turnBannerEl.classList.toggle('turn-banner--check', Boolean(isCheck && !isWin));

    const indClass =
      indicator === 'win'
        ? 'turn-indicator--win'
        : indicator === 'b'
          ? 'turn-indicator--chess-b'
          : 'turn-indicator--chess-w';
    this.turnIndicatorEl.className = `turn-indicator ${indClass}`;

    this.scoreBoxWEl.classList.toggle('is-turn', !isWin && activeTurn === 'w');
    this.scoreBoxBEl.classList.toggle('is-turn', !isWin && activeTurn === 'b');
  }

  updateScores(scoreW, scoreB) {
    this.scoreWEl.textContent = String(scoreW);
    this.scoreBEl.textContent = String(scoreB);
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
