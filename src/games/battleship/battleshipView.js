import {
  CELL_STATE,
  FLEET_SHIPS,
  GRID_SIZE,
  ORIENTATIONS,
  SHIP_BY_ID,
  coordToLabel,
} from './battleshipConstants.js';

/**
 * 5 distinct top-down naval SVG silhouettes in Sticker-Book Neo-Brutalist style.
 * Oriented horizontally in viewBox (size*40 x 40) and rotated cleanly when vertical.
 */
function createWarshipSvg(ship) {
  const spec = SHIP_BY_ID[ship.id] || { color: '#334155', size: ship.size };
  const isVertical = ship.orientation === ORIENTATIONS.V;
  const L = ship.size * 40;
  const w = isVertical ? 40 : L;
  const h = isVertical ? L : 40;
  const stroke = '#16213e';
  const hullColor = ship.sunk ? '#475569' : spec.color;
  const deckColor = ship.sunk ? '#1e293b' : '#f8fafc';
  const accentColor = ship.sunk ? '#e11d48' : '#ffd23f';
  const transform = isVertical ? `translate(40, 0) rotate(90)` : '';

  let body = '';

  if (ship.id === 'carrier') {
    // Flat-top Aircraft Carrier: angled flight deck, dashed runway, offset island
    body = `
      <path d="M10 6 H${L - 18} L${L - 6} 11 V29 L${L - 18} 34 H10 Q4 34 4 27 V13 Q4 6 10 6 Z"
        fill="${hullColor}" stroke="${stroke}" stroke-width="2.8" stroke-linejoin="round" />
      <path d="M12 10 H${L - 19} L${L - 10} 13.5 V26.5 L${L - 19} 30 H12 Z"
        fill="rgba(15,23,42,0.22)" />
      <line x1="18" y1="21" x2="${L - 20}" y2="21" stroke="${accentColor}" stroke-width="2.4" stroke-dasharray="8 6" stroke-linecap="round" />
      <line x1="18" y1="14" x2="${L - 32}" y2="14" stroke="rgba(255,255,255,0.45)" stroke-width="1.4" stroke-dasharray="5 7" />
      <rect x="${L * 0.56}" y="7" width="32" height="9" rx="2.5" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <circle cx="${L * 0.56 + 9}" cy="11.5" r="2" fill="${stroke}" />
      <rect x="${L * 0.56 + 16}" y="9.5" width="11" height="4" rx="1" fill="${accentColor}" stroke="${stroke}" stroke-width="1.2" />
    `;
  } else if (ship.id === 'battleship') {
    // Armored Battleship: pointed bow, twin heavy turrets fore & aft, tiered bridge
    body = `
      <path d="M14 7 H${L - 30} Q${L - 14} 7 ${L - 4} 20 Q${L - 14} 33 ${L - 30} 33 H14 Q5 33 5 20 Q5 7 14 7 Z"
        fill="${hullColor}" stroke="${stroke}" stroke-width="2.8" stroke-linejoin="round" />
      <path d="M16 11 H${L - 32} Q${L - 18} 11 ${L - 10} 20 Q${L - 18} 29 ${L - 32} 29 H16 Z"
        fill="rgba(255,255,255,0.18)" />
      <rect x="64" y="10.5" width="32" height="19" rx="4" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <rect x="72" y="14" width="16" height="12" rx="2.5" fill="${hullColor}" stroke="${stroke}" stroke-width="1.6" />
      <circle cx="38" cy="20" r="6" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <line x1="34" y1="18" x2="21" y2="18" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" />
      <line x1="34" y1="22" x2="21" y2="22" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" />
      <circle cx="${L - 38}" cy="20" r="6" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <line x1="${L - 34}" y1="18" x2="${L - 21}" y2="18" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" />
      <line x1="${L - 34}" y1="22" x2="${L - 21}" y2="22" stroke="${stroke}" stroke-width="2.2" stroke-linecap="round" />
    `;
  } else if (ship.id === 'submarine') {
    // Teardrop Submarine: rounded nose, conning tower sail, dive planes & tail fins
    body = `
      <rect x="11" y="5" width="7" height="30" rx="2.5" fill="${hullColor}" stroke="${stroke}" stroke-width="2.2" />
      <rect x="${L - 33}" y="4" width="8" height="32" rx="3" fill="${hullColor}" stroke="${stroke}" stroke-width="2.2" />
      <path d="M16 9 H${L - 28} Q${L - 5} 9 ${L - 5} 20 Q${L - 5} 31 ${L - 28} 31 H16 Q4 31 4 20 Q4 9 16 9 Z"
        fill="${hullColor}" stroke="${stroke}" stroke-width="2.8" stroke-linejoin="round" />
      <path d="M18 13 H${L - 30} Q${L - 14} 13 ${L - 12} 17 H18 Z"
        fill="rgba(255,255,255,0.22)" />
      <rect x="${L * 0.44}" y="14" width="24" height="12" rx="6" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <circle cx="${L * 0.44 + 16}" cy="20" r="2.6" fill="${accentColor}" stroke="${stroke}" stroke-width="1.4" />
    `;
  } else if (ship.id === 'cruiser') {
    // Sleek Cruiser: sharp bow, fore turret, bridge & circular radar dome
    body = `
      <path d="M12 8 H${L - 26} Q${L - 10} 8 ${L - 4} 20 Q${L - 10} 32 ${L - 26} 32 H12 Q5 32 5 20 Q5 8 12 8 Z"
        fill="${hullColor}" stroke="${stroke}" stroke-width="2.8" stroke-linejoin="round" />
      <path d="M14 12 H${L - 28} Q${L - 14} 12 ${L - 10} 20 Q${L - 14} 28 ${L - 28} 28 H14 Z"
        fill="rgba(255,255,255,0.18)" />
      <rect x="44" y="12" width="24" height="16" rx="3.5" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <circle cx="28" cy="20" r="5" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <line x1="25" y1="20" x2="14" y2="20" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" />
      <circle cx="${L - 28}" cy="20" r="6" fill="${accentColor}" stroke="${stroke}" stroke-width="2" />
      <circle cx="${L - 28}" cy="20" r="2" fill="${stroke}" />
    `;
  } else {
    // Compact Destroyer: agile hull, bow gun & bridge
    body = `
      <path d="M10 8 H${L - 22} Q${L - 8} 8 ${L - 4} 20 Q${L - 8} 32 ${L - 22} 32 H10 Q4 32 4 20 Q4 8 10 8 Z"
        fill="${hullColor}" stroke="${stroke}" stroke-width="2.8" stroke-linejoin="round" />
      <path d="M12 12 H${L - 24} Q${L - 13} 12 ${L - 10} 20 Q${L - 13} 28 ${L - 24} 28 H12 Z"
        fill="rgba(255,255,255,0.2)" />
      <rect x="14" y="13" width="22" height="14" rx="3.5" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <circle cx="${L - 24}" cy="20" r="5" fill="${deckColor}" stroke="${stroke}" stroke-width="2" />
      <line x1="${L - 20}" y1="20" x2="${L - 10}" y2="20" stroke="${stroke}" stroke-width="2.4" stroke-linecap="round" />
    `;
  }

  return `
    <svg class="bs-ship-svg${ship.sunk ? ' is-sunk' : ''}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" fill="none" aria-hidden="true">
      <g transform="${transform}">${body}</g>
    </svg>
  `;
}

/**
 * BattleshipView — Manages Setup/Waiting Room, Phase 1 Ship Placement (10x10),
 * and Phase 2 Dual-Board Ocean Battle Arena (Enemy Radar + Own Fleet).
 */
export class BattleshipView {
  constructor() {
    this.rootEl = document.getElementById('battleship-view');

    // 3 screens
    this.setupScreenEl = document.getElementById('bs-setup-screen');
    this.placeScreenEl = document.getElementById('bs-place-screen');
    this.battleScreenEl = document.getElementById('bs-battle-screen');

    // Setup mode tabs
    this.modeBotBtn = document.getElementById('bs-mode-bot-btn');
    this.modeOnlineBtn = document.getElementById('bs-mode-online-btn');
    this.setupBotPanelEl = document.getElementById('bs-setup-bot-panel');
    this.setupOnlinePanelEl = document.getElementById('bs-setup-online-panel');

    // Bot setup
    this.botPlayerNameInput = document.getElementById('bs-bot-player-name');
    this.diffBtns = Array.from(this.rootEl.querySelectorAll('.bs-diff-btn'));
    this.startBotBtn = document.getElementById('bs-start-bot-btn');

    // Online setup & waiting room
    this.firebaseNoticeEl = document.getElementById('bs-firebase-notice');
    this.roomSetupControlsEl = document.getElementById('bs-room-setup-controls');
    this.onlineNicknameInput = document.getElementById('bs-online-nickname-input');
    this.createRoomBtn = document.getElementById('bs-create-room-btn');
    this.joinRoomForm = document.getElementById('bs-join-room-form');
    this.roomCodeInput = document.getElementById('bs-room-code-input');
    this.joinRoomBtn = document.getElementById('bs-join-room-btn');

    this.roomWaitingLobbyEl = document.getElementById('bs-room-waiting-lobby');
    this.activeRoomCodeEl = document.getElementById('bs-active-room-code');
    this.roomStateBadgeEl = document.getElementById('bs-room-state-badge');
    this.copyInviteBtn = document.getElementById('bs-copy-invite-btn');
    this.waitingSlotP1El = document.getElementById('bs-waiting-slot-p1');
    this.waitingSlotP2El = document.getElementById('bs-waiting-slot-p2');
    this.waitingNameP1El = document.getElementById('bs-waiting-name-p1');
    this.waitingNameP2El = document.getElementById('bs-waiting-name-p2');
    this.waitingReadyP1El = document.getElementById('bs-waiting-ready-p1');
    this.waitingReadyP2El = document.getElementById('bs-waiting-ready-p2');
    this.onlineReadyBtn = document.getElementById('bs-online-ready-btn');
    this.onlineStartBtn = document.getElementById('bs-online-start-btn');
    this.onlineWaitHostMsgEl = document.getElementById('bs-online-wait-host-msg');
    this.leaveRoomBtn = document.getElementById('bs-leave-room-btn');
    this.roomFeedbackMsgEl = document.getElementById('bs-room-feedback-msg');

    // Phase 1: Placement elements
    this.placeModeBadgeEl = document.getElementById('bs-place-mode-badge');
    this.placeGridEl = document.getElementById('bs-place-grid');
    this.placeShipsLayerEl = document.getElementById('bs-place-ships-layer');
    this.shipDockEl = document.getElementById('bs-ship-dock');
    this.rotateBtn = document.getElementById('bs-rotate-btn');
    this.randomBtn = document.getElementById('bs-random-btn');
    this.clearBtn = document.getElementById('bs-clear-btn');
    this.readyFireBtn = document.getElementById('bs-ready-fire-btn');
    this.placeWaitMsgEl = document.getElementById('bs-place-wait-msg');
    this.placeExitBtn = document.getElementById('bs-place-exit-btn');

    // Phase 2: Battle elements
    this.turnBannerEl = document.getElementById('bs-turn-banner');
    this.turnIndicatorEl = document.getElementById('bs-turn-indicator');
    this.statusTextEl = document.getElementById('bs-status-text');
    this.comboPillEl = document.getElementById('bs-combo-pill');
    this.rematchBtn = document.getElementById('bs-rematch-btn');
    this.surrenderBtn = document.getElementById('bs-surrender-btn');
    this.exitBattleBtn = document.getElementById('bs-exit-battle-btn');

    this.tabEnemyBtn = document.getElementById('bs-tab-enemy');
    this.tabOwnBtn = document.getElementById('bs-tab-own');
    this.enemyBoardCardEl = document.getElementById('bs-enemy-board-card');
    this.ownBoardCardEl = document.getElementById('bs-own-board-card');

    this.enemyNameEl = document.getElementById('bs-enemy-name');
    this.ownNameEl = document.getElementById('bs-own-name');
    this.enemyShipsLeftEl = document.getElementById('bs-enemy-ships-left');
    this.ownShipsLeftEl = document.getElementById('bs-own-ships-left');
    this.enemyOceanWrapEl = document.getElementById('bs-enemy-ocean-wrap');
    this.ownOceanWrapEl = document.getElementById('bs-own-ocean-wrap');
    this.enemyShipsLayerEl = document.getElementById('bs-enemy-ships-layer');
    this.ownShipsLayerEl = document.getElementById('bs-own-ships-layer');
    this.enemyGridEl = document.getElementById('bs-enemy-grid');
    this.ownGridEl = document.getElementById('bs-own-grid');
    this.enemyFleetStripEl = document.getElementById('bs-enemy-fleet-strip');
    this.ownFleetStripEl = document.getElementById('bs-own-fleet-strip');

    this.sunkBannerEl = document.getElementById('bs-sunk-banner');
    this.resultOverlayEl = document.getElementById('bs-result-overlay');
    this.resultTitleEl = document.getElementById('bs-result-title');
    this.resultSubEl = document.getElementById('bs-result-sub');
    this.resultStatsEl = document.getElementById('bs-result-stats');
    this.resultRematchStatusEl = document.getElementById('bs-result-rematch-status');
    this.resultRematchBtn = document.getElementById('bs-result-rematch-btn');
    this.resultExitBtn = document.getElementById('bs-result-exit-btn');

    this.placeCells = [];
    this.enemyCells = [];
    this.ownCells = [];
    this._sunkTimer = null;

    this._buildGrid(this.placeGridEl, this.placeCells, 'place');
    this._buildGrid(this.enemyGridEl, this.enemyCells, 'enemy');
    this._buildGrid(this.ownGridEl, this.ownCells, 'own');
  }

  _buildGrid(container, targetMatrix, kind) {
    container.innerHTML = '';
    const fragment = document.createDocumentFragment();
    for (let r = 0; r < GRID_SIZE; r += 1) {
      targetMatrix[r] = [];
      for (let c = 0; c < GRID_SIZE; c += 1) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `bs-cell bs-cell--${kind}`;
        btn.dataset.r = String(r);
        btn.dataset.c = String(c);
        btn.setAttribute('role', 'gridcell');
        btn.setAttribute('aria-label', `Ô ${coordToLabel(r, c)}`);
        fragment.appendChild(btn);
        targetMatrix[r][c] = btn;
      }
    }
    container.appendChild(fragment);
  }

  showScreen(screen) {
    this.setupScreenEl.hidden = screen !== 'setup';
    this.placeScreenEl.hidden = screen !== 'place';
    this.battleScreenEl.hidden = screen !== 'battle';
    document.body.classList.toggle('is-playing-game', screen === 'place' || screen === 'battle');
    if (screen !== 'battle') {
      this.hideResultOverlay();
      this.hideSunkBanner();
    }
    window.scrollTo({ top: 0 });
  }

  setModeUI({ mode, firebaseReady, botDifficulty = 'medium', inOnlineRoom = false }) {
    const isBot = mode === 'bot';
    const isOnline = mode === 'online';

    this.modeBotBtn.classList.toggle('is-active', isBot);
    this.modeBotBtn.setAttribute('aria-selected', String(isBot));
    this.modeOnlineBtn.classList.toggle('is-active', isOnline);
    this.modeOnlineBtn.setAttribute('aria-selected', String(isOnline));

    this.modeBotBtn.disabled = isOnline && inOnlineRoom;
    this.setupBotPanelEl.hidden = !isBot;
    this.setupOnlinePanelEl.hidden = !isOnline;

    if (isBot) {
      this.updateDifficultyUI(botDifficulty);
    }
    if (isOnline) {
      this.firebaseNoticeEl.hidden = firebaseReady;
      this.createRoomBtn.disabled = !firebaseReady;
      this.roomCodeInput.disabled = !firebaseReady;
      this.joinRoomBtn.disabled = !firebaseReady;
      this.onlineNicknameInput.disabled = !firebaseReady;
    }
  }

  updateDifficultyUI(difficulty) {
    this.diffBtns.forEach((btn) => {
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
    this.roomStateBadgeEl.classList.toggle('room-badge--live', Boolean(players.p1 && players.p2));

    const p1 = players.p1 || null;
    const p2 = players.p2 || null;
    const p1Ready = Boolean(p1?.ready);
    const p2Ready = Boolean(p2?.ready);

    this.waitingNameP1El.textContent = p1?.name || 'Hạm đội 1';
    this.waitingReadyP1El.textContent = p1Ready ? 'Đã sẵn sàng' : 'Chưa sẵn sàng';
    this.waitingReadyP1El.classList.toggle('ready-pill--yes', p1Ready);
    this.waitingSlotP1El.classList.toggle('is-ready', p1Ready);

    if (p2) {
      this.waitingNameP2El.textContent = p2.name || 'Hạm đội 2';
      this.waitingReadyP2El.textContent = p2Ready ? 'Đã sẵn sàng' : 'Chưa sẵn sàng';
      this.waitingReadyP2El.classList.toggle('ready-pill--yes', p2Ready);
      this.waitingSlotP2El.classList.toggle('is-ready', p2Ready);
    } else {
      this.waitingNameP2El.textContent = 'Đang chờ đối thủ...';
      this.waitingReadyP2El.textContent = 'Đang chờ';
      this.waitingReadyP2El.classList.remove('ready-pill--yes');
      this.waitingSlotP2El.classList.remove('is-ready');
    }

    const myReady = role === 'p1' ? p1Ready : p2Ready;
    this.onlineReadyBtn.textContent = myReady ? 'Hủy sẵn sàng' : 'Sẵn sàng';
    this.onlineReadyBtn.classList.toggle('btn--ghost', myReady);
    this.onlineReadyBtn.classList.toggle('btn--gold', !myReady);

    const bothReady = Boolean(p1 && p2 && p1Ready && p2Ready);
    if (role === 'p1') {
      this.onlineStartBtn.hidden = false;
      this.onlineStartBtn.disabled = !bothReady;
      this.onlineWaitHostMsgEl.hidden = true;
    } else {
      this.onlineStartBtn.hidden = true;
      this.onlineWaitHostMsgEl.hidden = !bothReady;
    }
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

  // ==================== PHASE 1: PLACEMENT ====================

  onPlacementGridEvents({ onHover, onLeave, onClick, onRightClick }) {
    this.placeGridEl.addEventListener('pointerover', (e) => {
      const cell = e.target.closest('.bs-cell');
      if (!cell) return;
      onHover(Number(cell.dataset.r), Number(cell.dataset.c));
    });
    this.placeGridEl.addEventListener('pointerleave', () => onLeave());
    this.placeGridEl.addEventListener('click', (e) => {
      const cell = e.target.closest('.bs-cell');
      if (!cell) return;
      onClick(Number(cell.dataset.r), Number(cell.dataset.c));
    });
    this.placeGridEl.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      onRightClick();
    });
  }

  onShipDockSelect(handler) {
    this.shipDockEl.addEventListener('click', (e) => {
      const item = e.target.closest('.bs-dock-item');
      if (!item) return;
      handler(item.dataset.shipId);
    });
  }

  renderPlacement({
    badgeText,
    fleet,
    selectedShipId,
    orientation,
    preview,
    isComplete,
    locked = false,
  }) {
    this.placeModeBadgeEl.textContent = badgeText;
    this.rotateBtn.textContent =
      orientation === ORIENTATIONS.H ? 'Xoay: Ngang (R)' : 'Xoay: Dọc (R)';
    this.rotateBtn.disabled = locked;
    this.randomBtn.disabled = locked;
    this.clearBtn.disabled = locked;
    this.readyFireBtn.disabled = !isComplete || locked;
    this.readyFireBtn.textContent = locked ? 'Đã sẵn sàng...' : 'Sẵn sàng khai hỏa';
    this.placeWaitMsgEl.hidden = !locked;

    // Render 5-ship dock with clear progress badge
    const placedIds = new Set((fleet || []).map((s) => s.id));
    this.readyFireBtn.textContent = locked
      ? 'Đã sẵn sàng...'
      : isComplete
        ? 'Sẵn sàng khai hỏa'
        : `Đặt đủ tàu (${placedIds.size}/${FLEET_SHIPS.length})`;
    this.shipDockEl.innerHTML = FLEET_SHIPS.map((s) => {
      const isPlaced = placedIds.has(s.id);
      const isSelected = selectedShipId === s.id;
      const dots = Array.from({ length: s.size }, () => '<span class="bs-size-dot"></span>').join('');
      return `
        <button type="button" class="bs-dock-item${isSelected ? ' is-selected' : ''}${isPlaced ? ' is-placed' : ''}" data-ship-id="${s.id}" ${locked ? 'disabled' : ''}>
          <span class="bs-dock-name">${s.name}</span>
          <span class="bs-dock-meta">
            <span class="bs-size-dots" style="--ship-color:${s.color}">${dots}</span>
            <span class="bs-dock-state">${isPlaced ? '✓ Xong' : `${s.size} ô`}</span>
          </span>
        </button>
      `;
    }).join('');

    // Clear preview classes
    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        const cell = this.placeCells[r][c];
        cell.classList.remove('bs-cell--preview-ok', 'bs-cell--preview-bad');
      }
    }

    if (preview && preview.cells && !locked) {
      const cls = preview.valid ? 'bs-cell--preview-ok' : 'bs-cell--preview-bad';
      preview.cells.forEach(({ r, c }) => {
        if (r >= 0 && r < GRID_SIZE && c >= 0 && c < GRID_SIZE) {
          this.placeCells[r][c].classList.add(cls);
        }
      });
    }

    // Render placed ships SVG overlay
    this._renderShipsLayer(this.placeShipsLayerEl, fleet || []);
  }

  _renderShipsLayer(layerEl, ships) {
    layerEl.innerHTML = '';
    ships.forEach((ship) => {
      const el = document.createElement('div');
      el.className = `bs-ship-overlay${ship.sunk ? ' is-sunk' : ''}`;
      const isH = ship.orientation === ORIENTATIONS.H;
      el.style.left = `${ship.c * 10}%`;
      el.style.top = `${ship.r * 10}%`;
      el.style.width = `${(isH ? ship.size : 1) * 10}%`;
      el.style.height = `${(isH ? 1 : ship.size) * 10}%`;
      el.innerHTML = createWarshipSvg(ship);
      layerEl.appendChild(el);
    });
  }

  // ==================== PHASE 2: BATTLE ====================

  onEnemyCellClick(handler) {
    this.enemyGridEl.addEventListener('click', (e) => {
      const cell = e.target.closest('.bs-cell');
      if (!cell || cell.disabled) return;
      handler(Number(cell.dataset.r), Number(cell.dataset.c));
    });
  }

  setMobileBoardTab(tab) {
    const isEnemy = tab === 'enemy';
    this.tabEnemyBtn.classList.toggle('is-active', isEnemy);
    this.tabEnemyBtn.setAttribute('aria-selected', String(isEnemy));
    this.tabOwnBtn.classList.toggle('is-active', !isEnemy);
    this.tabOwnBtn.setAttribute('aria-selected', String(!isEnemy));
    this.enemyBoardCardEl.classList.toggle('is-mobile-active', isEnemy);
    this.ownBoardCardEl.classList.toggle('is-mobile-active', !isEnemy);
  }

  renderBattle({
    state,
    myRole,
    enemyRole,
    myName,
    enemyName,
    canFire,
  }) {
    this.ownNameEl.textContent = myName;
    this.enemyNameEl.textContent = enemyName;

    const myRemaining = state.remainingShips?.[myRole] ?? 5;
    const enemyRemaining = state.remainingShips?.[enemyRole] ?? 5;
    this.ownShipsLeftEl.textContent = `Còn ${myRemaining}/5 tàu`;
    this.enemyShipsLeftEl.textContent = `Còn ${enemyRemaining}/5 tàu`;

    // Render Own Fleet (all 5 ships visible) + Enemy Sunk Ships ONLY (or all enemy ships when finished)
    const ownFleet = state.fleets?.[myRole] || [];
    const enemyFleet = state.fleets?.[enemyRole] || [];
    const visibleEnemyShips =
      state.phase === 'finished' ? enemyFleet : enemyFleet.filter((s) => s.sunk);

    this._renderShipsLayer(this.ownShipsLayerEl, ownFleet);
    this._renderShipsLayer(this.enemyShipsLayerEl, visibleEnemyShips);

    // Render grids
    const ownGrid = state.grids?.[myRole];
    const enemyGrid = state.grids?.[enemyRole];
    const lastShot = state.lastShot;

    this.enemyGridEl.classList.toggle('is-my-turn', Boolean(canFire));
    this.enemyBoardCardEl.classList.toggle('is-active-board', state.phase === 'playing' && Boolean(canFire));
    this.ownBoardCardEl.classList.toggle('is-active-board', state.phase === 'playing' && !canFire);

    for (let r = 0; r < GRID_SIZE; r += 1) {
      for (let c = 0; c < GRID_SIZE; c += 1) {
        // Enemy Radar cell
        const eState = enemyGrid?.[r]?.[c] || CELL_STATE.EMPTY;
        const eCell = this.enemyCells[r][c];
        const isLastEnemy =
          Boolean(lastShot && lastShot.defender === enemyRole && lastShot.r === r && lastShot.c === c);
        this._applyCellState(eCell, eState, isLastEnemy, !canFire || eState !== CELL_STATE.EMPTY);

        // Own Ocean cell
        const oState = ownGrid?.[r]?.[c] || CELL_STATE.EMPTY;
        const oCell = this.ownCells[r][c];
        const isLastOwn =
          Boolean(lastShot && lastShot.defender === myRole && lastShot.r === r && lastShot.c === c);
        this._applyCellState(oCell, oState, isLastOwn, true);
      }
    }

    // Render fleet status strips
    this._renderFleetStrip(this.enemyFleetStripEl, enemyFleet);
    this._renderFleetStrip(this.ownFleetStripEl, ownFleet);

    // Combo badge
    const myCombo = state.combo?.[myRole] || 0;
    const enemyCombo = state.combo?.[enemyRole] || 0;
    const activeCombo = state.turn === myRole ? myCombo : enemyCombo;
    if (state.phase === 'playing' && activeCombo >= 2) {
      this.comboPillEl.hidden = false;
      this.comboPillEl.textContent =
        state.turn === myRole ? `COMBO x${activeCombo}!` : `Địch COMBO x${activeCombo}!`;
    } else {
      this.comboPillEl.hidden = true;
    }

    // Action buttons
    const isFinished = state.phase === 'finished';
    this.surrenderBtn.hidden = isFinished;
    this.rematchBtn.hidden = !isFinished;
  }

  _applyCellState(cell, cellState, isLast, disabled) {
    cell.classList.toggle('bs-cell--miss', cellState === CELL_STATE.MISS);
    cell.classList.toggle('bs-cell--hit', cellState === CELL_STATE.HIT);
    cell.classList.toggle('bs-cell--sunk', cellState === CELL_STATE.SUNK);
    cell.classList.toggle('bs-cell--last', Boolean(isLast));
    cell.disabled = Boolean(disabled);
  }

  _renderFleetStrip(el, ships) {
    el.innerHTML = FLEET_SHIPS.map((spec) => {
      const ship = ships.find((s) => s.id === spec.id);
      const isSunk = Boolean(ship?.sunk);
      const pips = Array.from({ length: spec.size }, () => '<span class="bs-chip-pip"></span>').join('');
      return `
        <span class="bs-fleet-chip${isSunk ? ' is-sunk' : ''}" style="--ship-color:${spec.color}">
          <span class="bs-chip-pips" aria-hidden="true">${pips}</span>
          <span>${spec.short}</span>
        </span>
      `;
    }).join('');
  }

  updateBattleStatus({ text, tone = 'my', isWin = false }) {
    this.statusTextEl.textContent = text;
    this.turnBannerEl.classList.toggle('turn-banner--win', Boolean(isWin));
    this.turnBannerEl.classList.toggle('bs-turn-banner--my', !isWin && tone === 'my');
    this.turnBannerEl.classList.toggle('bs-turn-banner--enemy', !isWin && tone === 'enemy');
    this.turnIndicatorEl.className = `turn-indicator bs-turn-dot bs-turn-dot--${tone}`;
  }

  triggerBoardShake(target = 'enemy') {
    const el = target === 'own' ? this.ownOceanWrapEl : this.enemyOceanWrapEl;
    if (!el) return;
    el.classList.remove('bs-is-shaking');
    void el.offsetWidth;
    el.classList.add('bs-is-shaking');
    setTimeout(() => el.classList.remove('bs-is-shaking'), 260);
  }

  showSunkBanner(shipName, byMe = true) {
    if (this._sunkTimer) clearTimeout(this._sunkTimer);
    this.sunkBannerEl.textContent = byMe
      ? `ĐÃ ĐÁNH CHÌM ${shipName.toUpperCase()}!`
      : `ĐỊCH ĐÃ ĐÁNH CHÌM ${shipName.toUpperCase()} CỦA BẠN!`;
    this.sunkBannerEl.classList.toggle('bs-sunk-banner--enemy', !byMe);
    this.sunkBannerEl.hidden = false;
    this._sunkTimer = setTimeout(() => {
      this.sunkBannerEl.hidden = true;
      this._sunkTimer = null;
    }, 2400);
  }

  hideSunkBanner() {
    if (this._sunkTimer) {
      clearTimeout(this._sunkTimer);
      this._sunkTimer = null;
    }
    this.sunkBannerEl.hidden = true;
  }

  showResultOverlay({
    isWin,
    title,
    subtitle,
    myStats,
    myMaxCombo,
    mode,
    rematchCount = 0,
    myRematchVoted = false,
  }) {
    this.resultTitleEl.textContent = title;
    this.resultTitleEl.classList.toggle('is-win', Boolean(isWin));
    this.resultSubEl.textContent = subtitle;

    const acc = myStats?.accuracy ?? 0;
    const shots = myStats?.shots ?? 0;
    const hits = myStats?.hits ?? 0;
    this.resultStatsEl.innerHTML = `
      <div class="bs-stat-box"><span>Phát bắn</span><strong>${shots}</strong></div>
      <div class="bs-stat-box"><span>Chính xác</span><strong>${acc}% (${hits})</strong></div>
      <div class="bs-stat-box"><span>Combo tối đa</span><strong>x${myMaxCombo || 0}</strong></div>
    `;

    if (mode === 'online') {
      this.resultRematchBtn.textContent = myRematchVoted
        ? `Đã đồng ý chơi lại (${rematchCount}/2)`
        : `Chơi ván mới (${rematchCount}/2)`;
      this.resultRematchBtn.classList.toggle('btn--ghost', myRematchVoted);
      this.resultRematchBtn.classList.toggle('btn--primary', !myRematchVoted);
      this.resultRematchStatusEl.hidden = false;
      this.resultRematchStatusEl.textContent =
        rematchCount === 1
          ? 'Đang chờ người chơi còn lại đồng ý chơi ván mới (1/2)...'
          : 'Cần cả 2 người bấm Chơi ván mới để dàn trận lại.';
    } else {
      this.resultRematchBtn.textContent = 'Chơi ván mới';
      this.resultRematchBtn.classList.add('btn--primary');
      this.resultRematchBtn.classList.remove('btn--ghost');
      this.resultRematchStatusEl.hidden = true;
    }

    this.resultOverlayEl.hidden = false;
  }

  hideResultOverlay() {
    this.resultOverlayEl.hidden = true;
  }
}
