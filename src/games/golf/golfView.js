import {
  BALL_RADIUS,
  COLOR_BY_ID,
  CUP_RADIUS,
  MAX_DRAG_DISTANCE,
  MAX_PLAYERS,
  PLAYER_COLORS,
  TEAM_META,
  TEAM_MODES,
  WORLD_H,
  WORLD_W,
} from './golfConstants.js';
import { evaluateMoverGeometry } from './golfCourses.js';

const THEME_PALETTES = {
  meadow: {
    surround: '#a7f3d0',
    turfA: '#4ade80',
    turfB: '#22c55e',
    wallTop: '#f8fafc',
    wallSide: '#94a3b8',
    sand: '#fde68a',
    sandBorder: '#d97706',
    water: '#38bdf8',
    waterDeep: '#0284c7',
  },
  desert: {
    surround: '#fed7aa',
    turfA: '#bef264',
    turfB: '#a3e635',
    wallTop: '#fef3c7',
    wallSide: '#d97706',
    sand: '#fcd34d',
    sandBorder: '#b45309',
    water: '#38bdf8',
    waterDeep: '#0369a1',
  },
  glacier: {
    surround: '#bae6fd',
    turfA: '#6ee7b7',
    turfB: '#34d399',
    wallTop: '#e0f2fe',
    wallSide: '#60a5fa',
    sand: '#fde68a',
    sandBorder: '#d97706',
    water: '#0ea5e9',
    waterDeep: '#0369a1',
  },
  volcano: {
    surround: '#475569',
    turfA: '#86efac',
    turfB: '#4ade80',
    wallTop: '#fca5a5',
    wallSide: '#991b1b',
    sand: '#fdba74',
    sandBorder: '#c2410c',
    water: '#f97316',
    waterDeep: '#b91c1c',
  },
  sunset: {
    surround: '#fbcfe8',
    turfA: '#6ee7b7',
    turfB: '#34d399',
    wallTop: '#fef08a',
    wallSide: '#db2777',
    sand: '#fde68a',
    sandBorder: '#ca8a04',
    water: '#38bdf8',
    waterDeep: '#0284c7',
  },
  jungle: {
    surround: '#86efac',
    turfA: '#22c55e',
    turfB: '#16a34a',
    wallTop: '#dcfce7',
    wallSide: '#15803d',
    sand: '#fde68a',
    sandBorder: '#b45309',
    water: '#0284c7',
    waterDeep: '#075985',
  },
  neon: {
    surround: '#312e81',
    turfA: '#10b981',
    turfB: '#059669',
    wallTop: '#e0e7ff',
    wallSide: '#6366f1',
    sand: '#fcd34d',
    sandBorder: '#d97706',
    water: '#06b6d4',
    waterDeep: '#0e7490',
  },
};

function createCrownSvg() {
  return `
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18z" fill="#ffd23f" stroke="#16213e" stroke-width="2.2" stroke-linejoin="round" />
    </svg>
  `;
}

function drawRoundedRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function formatDiffToPar(diff) {
  if (diff === 0) return 'E';
  return diff > 0 ? `+${diff}` : String(diff);
}

/**
 * GolfView — Manages Setup Screen (Solo / 2v2 / 3v3), Online Waiting Room,
 * 60fps Offscreen-Cached Canvas Mini Golf Arena with Slingshot Aiming & Particles,
 * and Detailed Scorecard Result Screen.
 */
export class GolfView {
  constructor() {
    this.rootEl = document.getElementById('golf-view');

    // 3 screens
    this.setupScreenEl = document.getElementById('golf-setup-screen');
    this.playScreenEl = document.getElementById('golf-play-screen');
    this.resultScreenEl = document.getElementById('golf-result-screen');

    // Mode tabs
    this.modeBotBtn = document.getElementById('golf-mode-bot-btn');
    this.modeOnlineBtn = document.getElementById('golf-mode-online-btn');

    // Shared setup controls
    this.nicknameInput = document.getElementById('golf-nickname-input');
    this.colorPaletteEl = document.getElementById('golf-color-palette');
    this.teamModeBtns = Array.from(this.rootEl.querySelectorAll('.golf-team-mode-btn'));
    this.teamPickerGroupEl = document.getElementById('golf-team-picker-group');
    this.pickRedBtn = document.getElementById('golf-pick-red-btn');
    this.pickBlueBtn = document.getElementById('golf-pick-blue-btn');
    this.holesBtns = Array.from(this.rootEl.querySelectorAll('.golf-holes-btn'));
    this.collisionBtns = Array.from(this.rootEl.querySelectorAll('.golf-collision-btn'));

    // Bot setup
    this.botOptionsEl = document.getElementById('golf-bot-options');
    this.botCountGroupEl = document.getElementById('golf-bot-count-group');
    this.botCountBtns = Array.from(this.rootEl.querySelectorAll('.golf-bot-count-btn'));
    this.botDiffBtns = Array.from(this.rootEl.querySelectorAll('.golf-bot-diff-btn'));
    this.teamAutoNoteEl = document.getElementById('golf-team-auto-note');
    this.startBotBtn = document.getElementById('golf-start-bot-btn');

    // Online setup & waiting room
    this.onlineOptionsEl = document.getElementById('golf-online-options');
    this.firebaseNoticeEl = document.getElementById('golf-firebase-notice');
    this.onlineJoinBoxEl = document.getElementById('golf-online-join-box');
    this.createRoomBtn = document.getElementById('golf-create-room-btn');
    this.joinForm = document.getElementById('golf-join-form');
    this.roomCodeInput = document.getElementById('golf-room-code-input');
    this.joinRoomBtn = document.getElementById('golf-join-room-btn');

    this.waitingLobbyEl = document.getElementById('golf-waiting-lobby');
    this.activeRoomCodeEl = document.getElementById('golf-active-room-code');
    this.roomCountBadgeEl = document.getElementById('golf-room-count-badge');
    this.copyInviteBtn = document.getElementById('golf-copy-invite-btn');
    this.waitingConfigSummaryEl = document.getElementById('golf-waiting-config-summary');
    this.waitingColorPaletteEl = document.getElementById('golf-waiting-color-palette');
    this.waitingTeamSwitchEl = document.getElementById('golf-waiting-team-switch');
    this.waitRedBtn = document.getElementById('golf-wait-red-btn');
    this.waitBlueBtn = document.getElementById('golf-wait-blue-btn');
    this.waitingPlayersListEl = document.getElementById('golf-waiting-players');
    this.onlineReadyBtn = document.getElementById('golf-online-ready-btn');
    this.onlineStartBtn = document.getElementById('golf-online-start-btn');
    this.onlineWaitHostMsgEl = document.getElementById('golf-wait-host-msg');
    this.leaveRoomBtn = document.getElementById('golf-leave-room-btn');
    this.feedbackMsgEl = document.getElementById('golf-feedback-msg');

    // Play Arena HUD & Canvas
    this.holeBadgeEl = document.getElementById('golf-hole-badge');
    this.holeNameEl = document.getElementById('golf-hole-name');
    this.parBadgeEl = document.getElementById('golf-par-badge');
    this.netBadgeEl = document.getElementById('golf-net-badge');
    this.strokeValEl = document.getElementById('golf-stroke-val');
    this.maxStrokeValEl = document.getElementById('golf-max-stroke-val');
    this.timerEl = document.getElementById('golf-timer');

    this.stageEl = document.getElementById('golf-stage');
    this.canvasEl = document.getElementById('golf-canvas');
    this.ctx = this.canvasEl ? this.canvasEl.getContext('2d') : null;
    this.calloutBannerEl = document.getElementById('golf-callout-banner');
    this.arenaOverlayEl = document.getElementById('golf-arena-overlay');
    this.arenaOverlayTitleEl = document.getElementById('golf-overlay-title');
    this.arenaOverlaySubEl = document.getElementById('golf-overlay-sub');

    this.aimHintEl = document.getElementById('golf-aim-hint');
    this.powerFillEl = document.getElementById('golf-power-fill');

    this.teamScoresCardEl = document.getElementById('golf-team-scores-card');
    this.redTotalEl = document.getElementById('golf-red-total');
    this.blueTotalEl = document.getElementById('golf-blue-total');
    this.liveScoresEl = document.getElementById('golf-live-scores');
    this.exitPlayBtn = document.getElementById('golf-exit-play-btn');

    // Result / Scorecard elements
    this.championBannerEl = document.getElementById('golf-champion-banner');
    this.scorecardTableEl = document.getElementById('golf-scorecard-table');
    this.rematchBtn = document.getElementById('golf-rematch-btn');
    this.rematchStatusEl = document.getElementById('golf-rematch-status');
    this.exitResultBtn = document.getElementById('golf-exit-result-btn');

    // Offscreen course cache & Game Feel effects
    this._staticCanvas = null;
    this._staticHoleId = null;
    this._hudCache = {};
    this._lastLiveScoreSig = '';
    this._calloutTimer = null;
    this.particles = [];
    this.shakeTrauma = 0;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this._renderColorSwatches(this.colorPaletteEl, 'setup');
    this._renderColorSwatches(this.waitingColorPaletteEl, 'waiting');
  }

  _renderColorSwatches(container, scope) {
    if (!container) return;
    container.innerHTML = '';
    PLAYER_COLORS.forEach((c) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'color-swatch';
      btn.dataset.color = c.id;
      btn.dataset.scope = scope;
      btn.style.setProperty('--swatch-color', c.hex);
      btn.setAttribute('aria-label', `Chọn màu ${c.label}`);
      btn.setAttribute('title', c.label);
      container.appendChild(btn);
    });
  }

  onColorSelect(handler) {
    [this.colorPaletteEl, this.waitingColorPaletteEl].forEach((el) => {
      el?.addEventListener('click', (event) => {
        const btn = event.target.closest('.color-swatch');
        if (!btn || btn.hidden || btn.disabled) return;
        handler(btn.dataset.color, btn.dataset.scope);
      });
    });
  }

  showScreen(screen) {
    this.setupScreenEl.hidden = screen !== 'setup';
    this.playScreenEl.hidden = screen !== 'play';
    this.resultScreenEl.hidden = screen !== 'result';
    document.body.classList.toggle('is-playing-game', screen === 'play');
    if (screen !== 'play') {
      this.clearEffects();
      this.hideCallout();
    }
    window.scrollTo({ top: 0 });
  }

  setModeUI({ mode, firebaseReady, inOnlineRoom }) {
    const isBot = mode === 'bot';
    const isOnline = mode === 'online';

    this.modeBotBtn.classList.toggle('is-active', isBot);
    this.modeBotBtn.setAttribute('aria-selected', String(isBot));
    this.modeOnlineBtn.classList.toggle('is-active', isOnline);
    this.modeOnlineBtn.setAttribute('aria-selected', String(isOnline));

    this.modeBotBtn.disabled = isOnline && inOnlineRoom;
    this.botOptionsEl.hidden = !isBot;
    this.onlineOptionsEl.hidden = !isOnline;

    if (isOnline) {
      this.firebaseNoticeEl.hidden = firebaseReady;
      this.createRoomBtn.disabled = !firebaseReady;
      this.roomCodeInput.disabled = !firebaseReady;
      this.joinRoomBtn.disabled = !firebaseReady;
    }
  }

  updateColorPalette(selectedColorId, takenByOthersSet = new Set()) {
    [this.colorPaletteEl, this.waitingColorPaletteEl].forEach((container) => {
      if (!container) return;
      container.querySelectorAll('.color-swatch').forEach((btn) => {
        const cid = btn.dataset.color;
        const isTaken = takenByOthersSet.has(cid);
        const isSelected = cid === selectedColorId;
        btn.hidden = isTaken && !isSelected;
        btn.classList.toggle('is-selected', isSelected);
        btn.setAttribute('aria-pressed', String(isSelected));
      });
    });
  }

  updateConfigUI({ teamMode, myTeam, holeCount, collision, botCount, botDifficulty }) {
    const isTeamMode = teamMode === TEAM_MODES.TEAM_2V2 || teamMode === TEAM_MODES.TEAM_3V3;

    this.teamModeBtns.forEach((btn) => {
      const active = btn.dataset.teamMode === teamMode;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    this.teamPickerGroupEl.hidden = !isTeamMode;
    this.pickRedBtn.classList.toggle('is-active', myTeam === 'red');
    this.pickRedBtn.setAttribute('aria-pressed', String(myTeam === 'red'));
    this.pickBlueBtn.classList.toggle('is-active', myTeam === 'blue');
    this.pickBlueBtn.setAttribute('aria-pressed', String(myTeam === 'blue'));

    this.holesBtns.forEach((btn) => {
      const active = Number(btn.dataset.holes) === holeCount;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    this.collisionBtns.forEach((btn) => {
      const active = (btn.dataset.collision === 'true') === Boolean(collision);
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    this.botCountGroupEl.hidden = isTeamMode;
    this.teamAutoNoteEl.hidden = !isTeamMode;

    this.botCountBtns.forEach((btn) => {
      const active = Number(btn.dataset.bots) === botCount;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    this.botDiffBtns.forEach((btn) => {
      const active = btn.dataset.difficulty === botDifficulty;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  }

  updateOnlineWaitingRoom({
    inRoom,
    roomCode,
    isHost,
    myUid,
    hostUid,
    players,
    config,
    usedColors,
    canStart,
  }) {
    this.onlineJoinBoxEl.hidden = inRoom;
    this.waitingLobbyEl.hidden = !inRoom;
    if (!inRoom) return;

    const playerList = Object.entries(players || {})
      .map(([uid, p]) => ({ uid, ...p }))
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));

    const teamMode = config?.teamMode || TEAM_MODES.SOLO;
    const isTeamMode = teamMode !== TEAM_MODES.SOLO;
    const maxSlots = teamMode === TEAM_MODES.TEAM_2V2 ? 4 : MAX_PLAYERS;
    const modeLabel = teamMode === TEAM_MODES.TEAM_2V2 ? '2v2' : teamMode === TEAM_MODES.TEAM_3V3 ? '3v3' : 'Solo';

    this.activeRoomCodeEl.textContent = roomCode;
    this.roomCountBadgeEl.textContent = `${playerList.length}/${maxSlots} người`;
    this.waitingConfigSummaryEl.textContent = `${modeLabel} · ${config?.holeCount || 6} hố · ${config?.collision === false ? 'Không va chạm' : 'Va chạm'}`;

    const myColor = players?.[myUid]?.color || '';
    const myTeam = players?.[myUid]?.team || 'solo';
    const takenByOthers = new Set(
      Object.entries(usedColors || {})
        .filter(([, ownerUid]) => ownerUid !== myUid)
        .map(([cid]) => cid)
    );
    this.updateColorPalette(myColor, takenByOthers);

    this.waitingTeamSwitchEl.hidden = !isTeamMode;
    if (isTeamMode) {
      this.waitRedBtn.classList.toggle('is-active', myTeam === 'red');
      this.waitBlueBtn.classList.toggle('is-active', myTeam === 'blue');
    }

    this.waitingPlayersListEl.innerHTML = '';
    const renderRow = (p) => {
      const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
      const teamTag =
        isTeamMode && TEAM_META[p.team]
          ? `<span class="golf-team-tag golf-team-tag--${p.team}">${TEAM_META[p.team].label}</span>`
          : '';
      const row = document.createElement('div');
      row.className = `waiting-player-row${p.ready ? ' is-ready' : ''}`;
      row.innerHTML = `
        <span class="player-color-dot" style="background:${colorInfo.hex}" aria-hidden="true"></span>
        ${teamTag}
        <span class="waiting-player-name">${this._escape(p.name)}${p.uid === hostUid ? ' <em>(Chủ phòng)</em>' : ''}</span>
        <span class="ready-pill${p.ready ? ' ready-pill--yes' : ''}">${p.ready ? 'Đã sẵn sàng' : 'Chưa sẵn sàng'}</span>
      `;
      this.waitingPlayersListEl.appendChild(row);
    };

    if (isTeamMode) {
      playerList.filter((p) => p.team === 'red').forEach(renderRow);
      playerList.filter((p) => p.team === 'blue').forEach(renderRow);
      playerList.filter((p) => p.team !== 'red' && p.team !== 'blue').forEach(renderRow);
    } else {
      playerList.forEach(renderRow);
    }

    const myReady = Boolean(players?.[myUid]?.ready);
    this.onlineReadyBtn.textContent = myReady ? 'Hủy sẵn sàng' : 'Sẵn sàng';
    this.onlineReadyBtn.classList.toggle('btn--ghost', myReady);
    this.onlineReadyBtn.classList.toggle('btn--gold', !myReady);

    const startOk = Boolean(canStart?.ok);
    if (isHost) {
      this.onlineStartBtn.hidden = false;
      this.onlineStartBtn.disabled = !startOk;
      this.onlineWaitHostMsgEl.hidden = startOk;
      if (!startOk && canStart?.reason) {
        this.onlineWaitHostMsgEl.textContent = canStart.reason;
      }
    } else {
      this.onlineStartBtn.hidden = true;
      this.onlineWaitHostMsgEl.hidden = false;
      this.onlineWaitHostMsgEl.textContent = startOk
        ? 'Đã đủ người & sẵn sàng — chờ chủ phòng bấm Bắt đầu...'
        : canStart?.reason || 'Đang chờ đủ người & sẵn sàng...';
    }
  }

  updateNetworkBadge(status, visible = true) {
    if (!this.netBadgeEl) return;
    if (!visible || !status) {
      if (!this.netBadgeEl.hidden) this.netBadgeEl.hidden = true;
      this._hudCache.netSig = '';
      return;
    }

    const mode = status.mode || 'firebase';
    const rtt = typeof status.rttMs === 'number' && Number.isFinite(status.rttMs) ? Math.round(status.rttMs) : null;
    const label =
      mode === 'p2p'
        ? rtt !== null
          ? `⚡ P2P ${rtt}ms`
          : '⚡ P2P'
        : mode === 'connecting'
          ? '⏳ Đang nối'
          : '☁ Relay';
    const sig = `${mode}:${label}`;
    if (this._hudCache.netSig === sig && !this.netBadgeEl.hidden) return;
    this._hudCache.netSig = sig;

    this.netBadgeEl.hidden = false;
    this.netBadgeEl.textContent = label;
    this.netBadgeEl.className = `net-badge net-badge--${mode}`;
  }

  updateHud(state, myId) {
    const cache = this._hudCache;
    const holeText = `Hố ${state.holeIndex + 1}/${state.holeCount}`;
    if (cache.holeText !== holeText) {
      cache.holeText = holeText;
      this.holeBadgeEl.textContent = holeText;
    }

    const holeName = state.hole?.name || '';
    if (cache.holeName !== holeName) {
      cache.holeName = holeName;
      this.holeNameEl.textContent = holeName;
    }

    const parText = `Par ${state.hole?.par ?? 3}`;
    if (cache.parText !== parText) {
      cache.parText = parText;
      this.parBadgeEl.textContent = parText;
    }

    const timeSec = Math.max(0, Math.ceil((state.timeRemainingMs || 0) / 1000));
    const timeText = `${timeSec}s`;
    if (cache.timeText !== timeText) {
      cache.timeText = timeText;
      this.timerEl.textContent = timeText;
    }
    const urgent = timeSec <= 10 && timeSec > 0;
    if (cache.urgent !== urgent) {
      cache.urgent = urgent;
      this.timerEl.classList.toggle('shooter-timer--urgent', urgent);
    }

    const me = state.players?.find((p) => p.id === myId);
    const strokesStr = String(me?.strokes ?? 0);
    const maxStr = String(state.maxStrokes ?? 12);
    if (cache.strokesStr !== strokesStr) {
      cache.strokesStr = strokesStr;
      this.strokeValEl.textContent = strokesStr;
    }
    if (cache.maxStr !== maxStr) {
      cache.maxStr = maxStr;
      this.maxStrokeValEl.textContent = maxStr;
    }

    const hint = me?.holed
      ? 'Bóng đã vào lỗ! Đang chờ các tay golf khác...'
      : me?.isStopped
        ? 'Kéo ngược từ bóng để chỉnh hướng & lực · Kéo về tâm để hủy'
        : 'Bóng đang lăn...';
    if (cache.hint !== hint) {
      cache.hint = hint;
      this.aimHintEl.textContent = hint;
    }
  }

  updatePowerMeter(powerRatio = 0) {
    const pct = Math.max(0, Math.min(100, Math.round(powerRatio * 100)));
    if (this._hudCache.powerPct === pct) return;
    this._hudCache.powerPct = pct;
    this.powerFillEl.style.width = `${pct}%`;
    this.powerFillEl.style.background =
      pct > 75 ? '#ef4444' : pct > 45 ? '#f59e0b' : '#22c55e';
  }

  renderLiveScores(state, myId) {
    const isTeamMode = state.teamMode === TEAM_MODES.TEAM_2V2 || state.teamMode === TEAM_MODES.TEAM_3V3;
    this.teamScoresCardEl.hidden = !isTeamMode;

    if (isTeamMode) {
      const redSum = state.players
        .filter((p) => p.team === 'red')
        .reduce((acc, p) => acc + p.totalStrokes + (p.holed ? 0 : p.strokes), 0);
      const blueSum = state.players
        .filter((p) => p.team === 'blue')
        .reduce((acc, p) => acc + p.totalStrokes + (p.holed ? 0 : p.strokes), 0);
      this.redTotalEl.textContent = String(redSum);
      this.blueTotalEl.textContent = String(blueSum);
    }

    const ranked = [...(state.players || [])].sort(
      (a, b) => a.totalStrokes + (a.holed ? 0 : a.strokes) - (b.totalStrokes + (b.holed ? 0 : b.strokes))
    );
    const sig = ranked
      .map((p) => `${p.id}:${p.totalStrokes}:${p.strokes}:${p.holed ? 1 : 0}:${p.team}`)
      .join('|');
    if (sig === this._lastLiveScoreSig) return;
    this._lastLiveScoreSig = sig;

    this.liveScoresEl.innerHTML = '';
    ranked.forEach((p, idx) => {
      const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
      const liveTotal = p.totalStrokes + (p.holed ? 0 : p.strokes);
      const teamDot =
        isTeamMode && TEAM_META[p.team]
          ? `<span class="golf-mini-team golf-mini-team--${p.team}">${p.team === 'red' ? 'Đ' : 'X'}</span>`
          : '';
      const row = document.createElement('div');
      row.className = `live-score-row${p.id === myId ? ' is-me' : ''}${p.holed ? ' golf-row--holed' : ''}`;
      row.innerHTML = `
        <span class="live-rank">#${idx + 1}</span>
        <span class="player-color-dot" style="background:${colorInfo.hex}" aria-hidden="true"></span>
        ${teamDot}
        <span class="live-name">${this._escape(p.name)}</span>
        <span class="golf-row-hole">${p.holed ? '✓' : `${p.strokes}g`}</span>
        <strong class="live-pts" title="Tổng gậy">${liveTotal}</strong>
      `;
      this.liveScoresEl.appendChild(row);
    });
  }

  showCallout(label, tier = 'good') {
    if (this._calloutTimer) clearTimeout(this._calloutTimer);
    this.calloutBannerEl.textContent = label;
    this.calloutBannerEl.className = `golf-callout-banner golf-callout-banner--${tier}`;
    this.calloutBannerEl.hidden = false;
    this._calloutTimer = setTimeout(() => {
      this.calloutBannerEl.hidden = true;
      this._calloutTimer = null;
    }, 2100);
  }

  hideCallout() {
    if (this._calloutTimer) {
      clearTimeout(this._calloutTimer);
      this._calloutTimer = null;
    }
    this.calloutBannerEl.hidden = true;
  }

  showArenaOverlay(title = '', subtitle = '') {
    if (!title) {
      this.arenaOverlayEl.hidden = true;
      return;
    }
    this.arenaOverlayTitleEl.textContent = title;
    this.arenaOverlaySubEl.textContent = subtitle;
    this.arenaOverlayEl.hidden = false;
  }

  // ==================== GAME FEEL PARTICLES & TRAUMA ====================

  clearEffects() {
    this.particles = [];
    this.shakeTrauma = 0;
  }

  addTrauma(amount = 0.25) {
    if (this.reducedMotion) return;
    this.shakeTrauma = Math.min(1, this.shakeTrauma + amount);
  }

  spawnConfetti(x, y) {
    if (this.reducedMotion) return;
    const colors = ['#ffd23f', '#ff5c8a', '#3ddc97', '#38bdf8', '#ff7a00', '#a855f7'];
    for (let i = 0; i < 28; i += 1) {
      const a = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.35;
      const spd = 85 + Math.random() * 195;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 65,
        size: 5 + Math.random() * 5,
        color: colors[i % colors.length],
        life: 680 + Math.random() * 340,
        maxLife: 1020,
        gravity: 240,
      });
    }
  }

  spawnSplash(x, y) {
    if (this.reducedMotion) return;
    for (let i = 0; i < 14; i += 1) {
      const a = (Math.PI * 2 * i) / 14 + (Math.random() - 0.5) * 0.4;
      const spd = 60 + Math.random() * 110;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 35,
        size: 4 + Math.random() * 4,
        color: i % 2 === 0 ? '#bae6fd' : '#38bdf8',
        life: 440 + Math.random() * 180,
        maxLife: 620,
        gravity: 190,
      });
    }
  }

  spawnPortalBurst(x, y, colorHex = '#a855f7') {
    if (this.reducedMotion) return;
    for (let i = 0; i < 12; i += 1) {
      const a = (Math.PI * 2 * i) / 12;
      const spd = 75 + Math.random() * 75;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 4.5,
        color: i % 2 === 0 ? colorHex : '#ffffff',
        life: 360,
        maxLife: 360,
        gravity: 0,
      });
    }
  }

  spawnBounceSparks(x, y) {
    if (this.reducedMotion) return;
    for (let i = 0; i < 5; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const spd = 45 + Math.random() * 65;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        size: 3.5,
        color: '#ffd23f',
        life: 220,
        maxLife: 220,
        gravity: 0,
      });
    }
  }

  updateEffects(dtMs) {
    const dt = dtMs / 1000;
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - 2.4 * dt);
    }

    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.life -= dtMs;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += p.gravity * dt;
    }
  }

  // ==================== 60FPS CANVAS RENDERER ====================

  _ensureStaticCourseCache(hole) {
    if (!hole) return;
    if (this._staticHoleId === hole.id && this._staticCanvas) return;
    this._staticHoleId = hole.id;

    if (!this._staticCanvas) {
      this._staticCanvas = document.createElement('canvas');
      this._staticCanvas.width = WORLD_W;
      this._staticCanvas.height = WORLD_H;
    }
    const sctx = this._staticCanvas.getContext('2d');
    const pal = THEME_PALETTES[hole.theme] || THEME_PALETTES.meadow;

    // 1. Surround background
    sctx.fillStyle = pal.surround;
    sctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Subtle polka dot pattern outside course
    sctx.fillStyle = 'rgba(22, 33, 62, 0.06)';
    for (let y = 16; y < WORLD_H; y += 32) {
      for (let x = 16; x < WORLD_W; x += 32) {
        sctx.beginPath();
        sctx.arc(x, y, 2.5, 0, Math.PI * 2);
        sctx.fill();
      }
    }

    // 2. Fairway turf with mowing stripes inside hole.bounds
    const b = hole.bounds || { x: 40, y: 40, w: WORLD_W - 80, h: WORLD_H - 80 };
    sctx.save();
    drawRoundedRect(sctx, b.x, b.y, b.w, b.h, 16);
    sctx.fillStyle = pal.turfA;
    sctx.fill();
    sctx.clip();

    const stripeW = 48;
    sctx.fillStyle = pal.turfB;
    for (let sx = b.x; sx < b.x + b.w; sx += stripeW * 2) {
      sctx.fillRect(sx, b.y, stripeW, b.h);
    }
    sctx.restore();

    // Fairway bold outline
    drawRoundedRect(sctx, b.x, b.y, b.w, b.h, 16);
    sctx.lineWidth = 4;
    sctx.strokeStyle = '#16213e';
    sctx.stroke();

    // 3. Sand traps
    (hole.sand || []).forEach((s) => {
      drawRoundedRect(sctx, s.x, s.y, s.w, s.h, 12);
      sctx.fillStyle = pal.sand;
      sctx.fill();
      sctx.lineWidth = 2.6;
      sctx.strokeStyle = pal.sandBorder;
      sctx.stroke();

      sctx.fillStyle = 'rgba(180, 83, 9, 0.25)';
      for (let sy = s.y + 10; sy < s.y + s.h - 6; sy += 14) {
        for (let sx = s.x + 10; sx < s.x + s.w - 6; sx += 16) {
          sctx.beginPath();
          sctx.arc(sx + ((sy * 3) % 7), sy, 1.8, 0, Math.PI * 2);
          sctx.fill();
        }
      }
    });

    // 4. Water hazards (static base)
    (hole.water || []).forEach((w) => {
      drawRoundedRect(sctx, w.x, w.y, w.w, w.h, 12);
      sctx.fillStyle = pal.water;
      sctx.fill();
      sctx.lineWidth = 3;
      sctx.strokeStyle = '#16213e';
      sctx.stroke();

      drawRoundedRect(sctx, w.x + 5, w.y + 5, Math.max(2, w.w - 10), Math.max(2, w.h - 10), 8);
      sctx.strokeStyle = pal.waterDeep;
      sctx.lineWidth = 2;
      sctx.stroke();
    });

    // 5. Tee pad
    if (hole.tee) {
      drawRoundedRect(sctx, hole.tee.x - 22, hole.tee.y - 22, 44, 44, 10);
      sctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
      sctx.fill();
      sctx.strokeStyle = '#16213e';
      sctx.lineWidth = 2;
      sctx.setLineDash([4, 4]);
      sctx.stroke();
      sctx.setLineDash([]);
    }

    // 6. Static rectangular walls with 3D Neo-Brutalist bevel
    (hole.walls || []).forEach((w) => {
      drawRoundedRect(sctx, w.x + 3, w.y + 4, w.w, w.h, 6);
      sctx.fillStyle = 'rgba(22, 33, 62, 0.25)';
      sctx.fill();

      drawRoundedRect(sctx, w.x, w.y, w.w, w.h, 6);
      sctx.fillStyle = pal.wallSide;
      sctx.fill();
      sctx.lineWidth = 2.8;
      sctx.strokeStyle = '#16213e';
      sctx.stroke();

      if (w.w > 10 && w.h > 10) {
        drawRoundedRect(sctx, w.x + 2, w.y + 2, w.w - 4, Math.max(4, w.h - 7), 4);
        sctx.fillStyle = pal.wallTop;
        sctx.fill();
      }
    });

    // 7. Angled wall segments
    (hole.segments || []).forEach((seg) => {
      sctx.lineCap = 'round';
      sctx.strokeStyle = '#16213e';
      sctx.lineWidth = 14;
      sctx.beginPath();
      sctx.moveTo(seg.x1, seg.y1);
      sctx.lineTo(seg.x2, seg.y2);
      sctx.stroke();

      sctx.strokeStyle = pal.wallTop;
      sctx.lineWidth = 8;
      sctx.beginPath();
      sctx.moveTo(seg.x1, seg.y1);
      sctx.lineTo(seg.x2, seg.y2);
      sctx.stroke();
    });
  }

  renderFrame({ state, myId, aimState = null, nowMs = performance.now() }) {
    const ctx = this.ctx;
    if (!ctx || !state || !state.hole) return;

    const hole = state.hole;
    this._ensureStaticCourseCache(hole);

    ctx.save();
    if (this.shakeTrauma > 0) {
      const mag = this.shakeTrauma * this.shakeTrauma * 9;
      ctx.translate(Math.sin(nowMs * 0.06) * mag, Math.cos(nowMs * 0.07) * mag);
    }

    // 1. Blit cached static course
    ctx.drawImage(this._staticCanvas, 0, 0);

    // 2. Animated water ripples
    const waveOff = (nowMs * 0.025) % 24;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 2;
    (hole.water || []).forEach((w) => {
      ctx.save();
      drawRoundedRect(ctx, w.x + 4, w.y + 4, Math.max(2, w.w - 8), Math.max(2, w.h - 8), 8);
      ctx.clip();
      for (let wy = w.y + 14; wy < w.y + w.h - 8; wy += 22) {
        ctx.beginPath();
        ctx.moveTo(w.x - 24 + waveOff, wy);
        ctx.lineTo(w.x + w.w + 24, wy);
        ctx.stroke();
      }
      ctx.restore();
    });

    // 3. Boost pads with animated chevron arrows
    (hole.boosts || []).forEach((b) => {
      drawRoundedRect(ctx, b.x, b.y, b.w, b.h, 8);
      ctx.fillStyle = 'rgba(255, 122, 0, 0.28)';
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#ff7a00';
      ctx.stroke();

      const angle = Math.atan2(b.vy || 0, b.vx || 1);
      const cx = b.x + b.w / 2;
      const cy = b.y + b.h / 2;
      const shift = ((nowMs * 0.04) % 18) - 9;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(angle);
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = -1; i <= 1; i += 1) {
        const ox = i * 16 + shift;
        ctx.beginPath();
        ctx.moveTo(ox - 5, -8);
        ctx.lineTo(ox + 4, 0);
        ctx.lineTo(ox - 5, 8);
        ctx.stroke();
      }
      ctx.restore();
    });

    // 4. Paired glowing portals
    const spin = nowMs * 0.004;
    (hole.portals || []).forEach((pt) => {
      const r = pt.r || 18;
      const color = pt.color || '#a855f7';
      [
        [pt.ax, pt.ay],
        [pt.bx, pt.by],
      ].forEach(([px, py]) => {
        ctx.save();
        ctx.translate(px, py);
        ctx.beginPath();
        ctx.arc(0, 0, r + 4, 0, Math.PI * 2);
        ctx.fillStyle = `${color}33`;
        ctx.fill();

        ctx.rotate(spin);
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fillStyle = color;
        ctx.fill();
        ctx.lineWidth = 2.8;
        ctx.strokeStyle = '#16213e';
        ctx.stroke();

        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.55, 0, Math.PI * 1.35);
        ctx.stroke();
        ctx.restore();
      });
    });

    // 5. Moving obstacles (sliders & spinners via Contract evaluateMoverGeometry)
    const elapsedMs = state.elapsedMs || 0;
    (hole.movers || []).forEach((m) => {
      const geo = evaluateMoverGeometry(m, elapsedMs);
      if (geo.type === 'slider') {
        drawRoundedRect(ctx, geo.x, geo.y, geo.w, geo.h, 7);
        ctx.fillStyle = '#fb923c';
        ctx.fill();
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#16213e';
        ctx.stroke();
      } else if (geo.type === 'spinner') {
        ctx.save();
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#16213e';
        ctx.lineWidth = (geo.thickness || 14) + 5;
        ctx.beginPath();
        ctx.moveTo(geo.x1, geo.y1);
        ctx.lineTo(geo.x2, geo.y2);
        ctx.stroke();

        ctx.strokeStyle = '#f43f5e';
        ctx.lineWidth = geo.thickness || 14;
        ctx.beginPath();
        ctx.moveTo(geo.x1, geo.y1);
        ctx.lineTo(geo.x2, geo.y2);
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(geo.cx, geo.cy, 8, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd23f';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#16213e';
        ctx.stroke();
        ctx.restore();
      }
    });

    // 6. Cup hole & flag
    if (hole.cup) {
      const { x: cx, y: cy } = hole.cup;
      ctx.beginPath();
      ctx.arc(cx, cy, CUP_RADIUS, 0, Math.PI * 2);
      ctx.fillStyle = '#16213e';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // Inner shadow ring
      ctx.beginPath();
      ctx.arc(cx, cy, CUP_RADIUS - 4, 0, Math.PI * 2);
      ctx.fillStyle = '#0f172a';
      ctx.fill();
    }

    // 7. Slingshot aim preview (dotted 1-bounce trajectory + pull-back band)
    if (aimState && aimState.active && aimState.path) {
      this._drawAimPreview(ctx, aimState);
    }

    // 8. Golf balls (2–6 players)
    const isTeamMode = state.teamMode === TEAM_MODES.TEAM_2V2 || state.teamMode === TEAM_MODES.TEAM_3V3;
    const activeBalls = (state.players || []).filter((p) => !p.holed);
    // Draw local player last so it's always on top
    activeBalls.sort((a, b) => (a.id === myId ? 1 : b.id === myId ? -1 : 0));
    activeBalls.forEach((p) => {
      this._drawBall(ctx, p, p.id === myId, isTeamMode, nowMs);
    });

    // 9. Flagstick on top (fades slightly if a ball is very close to cup)
    if (hole.cup) {
      const { x: cx, y: cy } = hole.cup;
      const nearCup = activeBalls.some((p) => Math.hypot(p.x - cx, p.y - cy) < 42);
      ctx.save();
      ctx.globalAlpha = nearCup ? 0.32 : 1;
      const wave = this.reducedMotion ? 0 : Math.sin(nowMs / 180) * 3;
      ctx.strokeStyle = '#16213e';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, cy - 48);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx, cy - 47);
      ctx.lineTo(cx + 28, cy - 37 + wave);
      ctx.lineTo(cx, cy - 27);
      ctx.closePath();
      ctx.fillStyle = '#ef4444';
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#16213e';
      ctx.stroke();
      ctx.restore();
    }

    // 10. Particles
    this.particles.forEach((p) => {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#16213e';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    });

    ctx.restore();
  }

  _drawAimPreview(ctx, aim) {
    const { ballX, ballY, pullX, pullY, powerRatio, path } = aim;
    const color = powerRatio > 0.75 ? '#ef4444' : powerRatio > 0.45 ? '#f59e0b' : '#22c55e';

    // Pull-back elastic slingshot line
    ctx.save();
    ctx.strokeStyle = '#16213e';
    ctx.lineWidth = 6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ballX, ballY);
    ctx.lineTo(pullX, pullY);
    ctx.stroke();

    ctx.strokeStyle = color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(ballX, ballY);
    ctx.lineTo(pullX, pullY);
    ctx.stroke();

    // Handle knob
    ctx.beginPath();
    ctx.arc(pullX, pullY, 7, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // 1-bounce predicted dotted trajectory
    const pts = path.points || [];
    if (pts.length >= 2) {
      ctx.strokeStyle = 'rgba(22, 33, 62, 0.75)';
      ctx.lineWidth = 5;
      ctx.setLineDash([7, 9]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i += 1) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 2.6;
      ctx.stroke();
      ctx.setLineDash([]);

      if (path.bounced && path.bouncePoint) {
        ctx.beginPath();
        ctx.arc(path.bouncePoint.x, path.bouncePoint.y, 6, 0, Math.PI * 2);
        ctx.fillStyle = '#ffd23f';
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#16213e';
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  _drawBall(ctx, p, isMe, isTeamMode, nowMs) {
    const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];

    // Shadow
    ctx.fillStyle = 'rgba(22, 33, 62, 0.25)';
    ctx.beginPath();
    ctx.ellipse(p.x + 2, p.y + 4, BALL_RADIUS, BALL_RADIUS * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();

    // Ready-to-shoot golden pulse ring on local player
    if (isMe && p.isStopped) {
      const pulseR = BALL_RADIUS + 5 + (this.reducedMotion ? 0 : Math.sin(nowMs / 220) * 2);
      ctx.beginPath();
      ctx.arc(p.x, p.y, pulseR, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Team ring in 2v2 / 3v3
    if (isTeamMode && TEAM_META[p.team]) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, BALL_RADIUS + 3, 0, Math.PI * 2);
      ctx.strokeStyle = TEAM_META[p.team].hex;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }

    // Ball body
    ctx.beginPath();
    ctx.arc(p.x, p.y, BALL_RADIUS, 0, Math.PI * 2);
    ctx.fillStyle = colorInfo.hex;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Specular dimple shine
    ctx.beginPath();
    ctx.arc(p.x - 3.5, p.y - 3.5, 3, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fill();

    // Compact floating name tag
    const shortName = String(p.name || '').slice(0, 9);
    ctx.font = '800 10.5px "Nunito", sans-serif';
    const tw = Math.min(72, ctx.measureText(shortName).width + 10);
    const pillY = p.y - BALL_RADIUS - 20;
    drawRoundedRect(ctx, p.x - tw / 2, pillY, tw, 15, 7.5);
    ctx.fillStyle = isMe ? '#ffd23f' : 'rgba(255, 255, 255, 0.9)';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    ctx.fillStyle = '#16213e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortName, p.x, pillY + 8);
  }

  // ==================== SCORECARD & PODIUM ====================

  renderScorecard({ scorecard, mode, myUid, onlinePlayers = null }) {
    const isTeamMode =
      scorecard.teamMode === TEAM_MODES.TEAM_2V2 || scorecard.teamMode === TEAM_MODES.TEAM_3V3;

    if (isTeamMode && scorecard.teams) {
      const winnerTeam = scorecard.teams.winnerTeam;
      const winLabel =
        winnerTeam === 'red'
          ? 'Đội Đỏ Chiến Thắng!'
          : winnerTeam === 'blue'
            ? 'Đội Xanh Chiến Thắng!'
            : 'Hai Đội Hòa Nhau!';
      const badgeDot =
        winnerTeam === 'red'
          ? '#ef4444'
          : winnerTeam === 'blue'
            ? '#2563eb'
            : '#ffd23f';
      this.championBannerEl.innerHTML = `
        <div class="champion-crown">${createCrownSvg()}</div>
        <div class="champion-copy">
          <span class="champion-eyebrow">Vinh danh Chiến thắng · ${scorecard.teamMode.toUpperCase()}</span>
          <strong class="champion-name">
            <span class="player-color-dot" style="background:${badgeDot}" aria-hidden="true"></span>
            ${winLabel}
          </strong>
        </div>
        <span class="champion-score">Đỏ ${scorecard.teams.red.totalStrokes} · Xanh ${scorecard.teams.blue.totalStrokes}</span>
      `;
    } else {
      const top1 = scorecard.players[0];
      if (top1) {
        const c1 = COLOR_BY_ID[top1.color] || PLAYER_COLORS[0];
        this.championBannerEl.innerHTML = `
          <div class="champion-crown">${createCrownSvg()}</div>
          <div class="champion-copy">
            <span class="champion-eyebrow">Vinh danh Quán quân · Top 1</span>
            <strong class="champion-name">
              <span class="player-color-dot" style="background:${c1.hex}" aria-hidden="true"></span>
              ${this._escape(top1.name)}
            </strong>
          </div>
          <span class="champion-score">${top1.totalStrokes} gậy (${formatDiffToPar(top1.diffToPar)})</span>
        `;
      }
    }

    // Build Scorecard table (Player / H1..HN / Total / Par)
    const holeCols = scorecard.holes.map((h, i) => `<th>H${i + 1}<br><small>P${h.par}</small></th>`).join('');
    const rows = scorecard.players
      .map((p, idx) => {
        const rank = p.rank || idx + 1;
        const c = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
        const rowClass = !isTeamMode && rank <= 3 ? `golf-sc-row--rank-${rank}` : '';
        const teamPill =
          isTeamMode && TEAM_META[p.team]
            ? `<span class="golf-mini-team golf-mini-team--${p.team}">${p.team === 'red' ? 'Đỏ' : 'Xanh'}</span>`
            : '';
        const cells = scorecard.holes
          .map((_, i) => `<td>${p.holeScores?.[i] ?? '-'}</td>`)
          .join('');
        return `
          <tr class="${rowClass}">
            <td class="golf-sc-player">
              <span class="golf-sc-rank">#${rank}</span>
              <span class="player-color-dot" style="background:${c.hex}" aria-hidden="true"></span>
              ${teamPill}
              <span>${this._escape(p.name)}</span>
            </td>
            ${cells}
            <td class="golf-sc-total">${p.totalStrokes}</td>
            <td class="golf-sc-diff">${formatDiffToPar(p.diffToPar)}</td>
          </tr>
        `;
      })
      .join('');

    this.scorecardTableEl.innerHTML = `
      <thead>
        <tr>
          <th class="golf-sc-player-head">Tay golf</th>
          ${holeCols}
          <th>Tổng</th>
          <th>Par</th>
        </tr>
      </thead>
      <tbody>${rows}</tbody>
    `;

    if (mode === 'bot') {
      this.rematchBtn.textContent = 'Chơi lại ngay';
      this.rematchBtn.classList.add('btn--primary');
      this.rematchBtn.classList.remove('btn--ghost');
      this.rematchStatusEl.hidden = true;
      return;
    }

    const total = scorecard.players.length;
    const voted = scorecard.players.filter((p) => Boolean(onlinePlayers?.[p.id]?.rematch)).length;
    const myVoted = Boolean(onlinePlayers?.[myUid]?.rematch);

    this.rematchBtn.textContent = myVoted
      ? `Đã đồng ý chơi lại (${voted}/${total})`
      : `Chơi lại (${voted}/${total})`;
    this.rematchBtn.classList.toggle('btn--ghost', myVoted);
    this.rematchBtn.classList.toggle('btn--primary', !myVoted);

    const waitingNames = scorecard.players
      .filter((p) => !onlinePlayers?.[p.id]?.rematch)
      .map((p) => p.name);
    this.rematchStatusEl.hidden = false;
    this.rematchStatusEl.textContent =
      voted > 0 && voted < total
        ? `Cần đủ ${total}/${total} người đồng ý (đang chờ: ${waitingNames.join(', ')})`
        : `Tất cả ${total}/${total} người chơi phải bấm Chơi lại để bắt đầu trận mới.`;
  }

  setFeedback(msg = '') {
    if (!msg) {
      this.feedbackMsgEl.hidden = true;
      this.feedbackMsgEl.textContent = '';
      return;
    }
    this.feedbackMsgEl.hidden = false;
    this.feedbackMsgEl.textContent = msg;
  }

  _escape(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }
}
