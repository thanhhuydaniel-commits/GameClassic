import {
  COLOR_BY_ID,
  LINK_COLORS,
  MAX_PLAYERS,
  PLAYER_COLORS,
  TOTAL_LEVELS,
  WORLD_H,
  WORLD_W,
} from './parkConstants.js';
import { PARK_LEVELS } from './parkLevels.js';

const TIER_LABEL = { easy: 'Dễ', medium: 'Vừa', hard: 'Khó' };

function formatDuration(ms) {
  const sec = Math.max(0, Math.floor((ms || 0) / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/**
 * ParkView — Clean flat Pico Park-style renderer & DOM bindings for Bui Park.
 */
export class ParkView {
  constructor() {
    this.rootEl = document.getElementById('park-view');
    this.setupScreen = document.getElementById('park-setup-screen');
    this.playScreen = document.getElementById('park-play-screen');
    this.resultScreen = document.getElementById('park-result-screen');

    // Setup controls
    this.modeLocalBtn = document.getElementById('park-mode-local-btn');
    this.modeOnlineBtn = document.getElementById('park-mode-online-btn');
    this.localControlsBox = document.getElementById('park-local-controls-box');
    this.onlineProfileBox = document.getElementById('park-online-profile-box');
    this.nicknameInput = document.getElementById('park-nickname-input');
    this.colorPalette = document.getElementById('park-color-palette');
    this.levelPicker = document.getElementById('park-level-picker');
    this.levelPreview = document.getElementById('park-level-preview');

    this.localPanel = document.getElementById('park-local-panel');
    this.startLocalBtn = document.getElementById('park-start-local-btn');

    this.onlinePanel = document.getElementById('park-online-panel');
    this.firebaseNotice = document.getElementById('park-firebase-notice');
    this.onlineJoinBox = document.getElementById('park-online-join-box');
    this.createRoomBtn = document.getElementById('park-create-room-btn');
    this.joinForm = document.getElementById('park-join-form');
    this.roomCodeInput = document.getElementById('park-room-code-input');
    this.joinRoomBtn = document.getElementById('park-join-room-btn');

    this.waitingLobby = document.getElementById('park-waiting-lobby');
    this.waitingConfigSummary = document.getElementById('park-waiting-config-summary');
    this.activeRoomCode = document.getElementById('park-active-room-code');
    this.roomCountBadge = document.getElementById('park-room-count-badge');
    this.copyInviteBtn = document.getElementById('park-copy-invite-btn');
    this.waitingColorPalette = document.getElementById('park-waiting-color-palette');
    this.waitingPlayers = document.getElementById('park-waiting-players');
    this.onlineReadyBtn = document.getElementById('park-online-ready-btn');
    this.onlineStartBtn = document.getElementById('park-online-start-btn');
    this.waitHostMsg = document.getElementById('park-wait-host-msg');
    this.leaveRoomBtn = document.getElementById('park-leave-room-btn');
    this.feedbackMsg = document.getElementById('park-feedback-msg');

    // Play HUD & Stage
    this.levelBadge = document.getElementById('park-level-badge');
    this.levelNameEl = document.getElementById('park-level-name');
    this.netBadge = document.getElementById('park-net-badge');
    this.doorBadge = document.getElementById('park-door-badge');
    this.resetsBadge = document.getElementById('park-resets-badge');
    this.timerEl = document.getElementById('park-timer');
    this.levelSelect = document.getElementById('park-level-select');
    this.resetBtn = document.getElementById('park-reset-btn');
    this.exitPlayBtn = document.getElementById('park-exit-play-btn');

    this.stageEl = document.getElementById('park-stage');
    this.canvas = document.getElementById('park-canvas');
    this.ctx = this.canvas ? this.canvas.getContext('2d') : null;
    this.overlay = document.getElementById('park-overlay');
    this.overlayTitle = document.getElementById('park-overlay-title');
    this.overlaySub = document.getElementById('park-overlay-sub');
    this.hintText = document.getElementById('park-hint-text');
    this.controlsHint = document.getElementById('park-controls-hint');

    // Mobile touch buttons
    this.touchLeftBtn = document.getElementById('park-touch-left');
    this.touchRightBtn = document.getElementById('park-touch-right');
    this.touchJumpBtn = document.getElementById('park-touch-jump');
    this.touchResetBtn = document.getElementById('park-touch-reset');

    // Result screen
    this.resultBanner = document.getElementById('park-result-banner');
    this.resultStats = document.getElementById('park-result-stats');
    this.resultPlayers = document.getElementById('park-result-players');
    this.rematchStatus = document.getElementById('park-rematch-status');
    this.rematchBtn = document.getElementById('park-rematch-btn');
    this.exitResultBtn = document.getElementById('park-exit-result-btn');

    this._colorHandler = null;
    this._levelSelectHandler = null;
    this._hudCache = {};

    this._buildLevelPickers();
  }

  _buildLevelPickers() {
    if (this.levelPicker) {
      this.levelPicker.innerHTML = PARK_LEVELS.map(
        (lvl, idx) =>
          `<button type="button" class="park-pill-btn park-lvl-btn" data-level="${idx}" aria-pressed="false">${lvl.id}</button>`
      ).join('');
      this.levelPicker.addEventListener('click', (e) => {
        const btn = e.target.closest('.park-lvl-btn');
        if (!btn || btn.disabled) return;
        this._levelSelectHandler?.(Number(btn.dataset.level));
      });
    }

    if (this.levelSelect) {
      this.levelSelect.innerHTML = PARK_LEVELS.map(
        (lvl, idx) => `<option value="${idx}">Màn ${lvl.id}: ${escapeHtml(lvl.name)}</option>`
      ).join('');
    }
  }

  onColorSelect(handler) {
    this._colorHandler = handler;
    [
      [this.colorPalette, 'setup'],
      [this.waitingColorPalette, 'waiting'],
    ].forEach(([el, scope]) => {
      el?.addEventListener('click', (e) => {
        const btn = e.target.closest('.color-swatch');
        if (!btn || btn.disabled) return;
        this._colorHandler?.(btn.dataset.color, scope);
      });
    });
  }

  onLevelPick(handler) {
    this._levelSelectHandler = handler;
  }

  showScreen(name) {
    this.setupScreen.hidden = name !== 'setup';
    this.playScreen.hidden = name !== 'play';
    this.resultScreen.hidden = name !== 'result';
    document.body.classList.toggle('is-playing-game', name === 'play');
    if (name !== 'play') this.hideOverlay();
  }

  setModeUI(mode) {
    const isOnline = mode === 'online';
    this.modeLocalBtn.classList.toggle('is-active', !isOnline);
    this.modeLocalBtn.setAttribute('aria-selected', String(!isOnline));
    this.modeOnlineBtn.classList.toggle('is-active', isOnline);
    this.modeOnlineBtn.setAttribute('aria-selected', String(isOnline));

    this.localControlsBox.hidden = isOnline;
    this.onlineProfileBox.hidden = !isOnline;
    this.localPanel.hidden = isOnline;
    this.onlinePanel.hidden = !isOnline;
  }

  renderLevelPicker(selectedIndex, disabled = false) {
    if (!this.levelPicker) return;
    this.levelPicker.querySelectorAll('.park-lvl-btn').forEach((btn) => {
      const idx = Number(btn.dataset.level);
      const active = idx === selectedIndex;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
      btn.disabled = disabled;
    });
    const lvl = PARK_LEVELS[selectedIndex] || PARK_LEVELS[0];
    if (lvl && this.levelPreview) {
      const tier = TIER_LABEL[lvl.tier] || 'Vừa';
      this.levelPreview.textContent = `Màn ${lvl.id} · ${lvl.name} (${tier})`;
    }
  }

  renderColorPalette(container, selectedId, takenIds = new Set()) {
    if (!container) return;
    container.innerHTML = PLAYER_COLORS.filter(
      (c) => !takenIds.has(c.id) || c.id === selectedId
    )
      .map((c) => {
        const active = c.id === selectedId;
        return `<button type="button" class="color-swatch${active ? ' is-selected' : ''}" data-color="${c.id}" title="${escapeHtml(c.label)}" aria-label="${escapeHtml(c.label)}" aria-pressed="${active}" style="--swatch-color:${c.hex}"></button>`;
      })
      .join('');
  }

  setFeedback(msg, isError = false) {
    if (!msg) {
      this.feedbackMsg.hidden = true;
      this.feedbackMsg.textContent = '';
      return;
    }
    this.feedbackMsg.hidden = false;
    this.feedbackMsg.textContent = msg;
    this.feedbackMsg.classList.toggle('is-error', isError);
  }

  setFirebaseAvailability(available) {
    this.firebaseNotice.hidden = available;
    this.createRoomBtn.disabled = !available;
    this.joinRoomBtn.disabled = !available;
  }

  renderWaitingRoom({ roomCode, roomData, localUid, isHost }) {
    const inRoom = Boolean(roomCode && roomData);
    this.onlineJoinBox.hidden = inRoom;
    this.waitingLobby.hidden = !inRoom;
    if (!inRoom) return;

    const players = Object.entries(roomData.players || {}).map(([uid, p]) => ({
      uid,
      ...p,
    }));
    players.sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));

    const startLevel = Number(roomData.config?.startLevel) || 0;
    const lvl = PARK_LEVELS[startLevel] || PARK_LEVELS[0];
    this.waitingConfigSummary.textContent = `Bắt đầu Màn ${lvl.id}`;
    this.activeRoomCode.textContent = roomCode;
    this.roomCountBadge.textContent = `${players.length}/${MAX_PLAYERS} người`;

    const me = players.find((p) => p.uid === localUid);
    const taken = new Set(players.filter((p) => p.uid !== localUid).map((p) => p.color));
    this.renderColorPalette(this.waitingColorPalette, me?.color || PLAYER_COLORS[0].id, taken);

    this.waitingPlayers.innerHTML = players
      .map((p) => {
        const color = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
        const roleTag = p.uid === roomData.hostUid ? 'Chủ phòng' : 'Đồng đội';
        const youTag = p.uid === localUid ? ' (Bạn)' : '';
        const readyText = p.ready ? 'Sẵn sàng' : 'Chưa sẵn sàng';
        return `<div class="waiting-player-row">
          <span class="player-color-dot" style="background:${color.hex}"></span>
          <span class="waiting-player-name">${escapeHtml(p.name)}${youTag} <small class="park-role-tag">${roleTag}</small></span>
          <span class="ready-pill${p.ready ? ' is-ready' : ''}">${readyText}</span>
        </div>`;
      })
      .join('');

    const myReady = Boolean(me?.ready);
    this.onlineReadyBtn.textContent = myReady ? 'Hủy sẵn sàng' : 'Sẵn sàng';
    this.onlineReadyBtn.classList.toggle('btn--mint', myReady);
    this.onlineReadyBtn.classList.toggle('btn--gold', !myReady);

    const allReady = players.length >= 2 && players.every((p) => Boolean(p.ready));
    this.onlineStartBtn.hidden = !isHost;
    this.onlineStartBtn.disabled = !allReady;
    this.waitHostMsg.hidden = isHost && allReady;
    if (!this.waitHostMsg.hidden) {
      this.waitHostMsg.textContent =
        players.length < 2
          ? 'Cần tối thiểu 2 người để bắt đầu...'
          : allReady
            ? 'Tất cả đã sẵn sàng — đang chờ chủ phòng bấm Bắt đầu...'
            : 'Chờ tất cả đồng đội bấm Sẵn sàng...';
    }
  }

  renderNetBadge(status) {
    if (!this.netBadge) return;
    if (!status) {
      this.netBadge.hidden = true;
      return;
    }
    this.netBadge.hidden = false;
    const mode = status.mode || 'firebase';
    this.netBadge.classList.remove('net-badge--p2p', 'net-badge--connecting', 'net-badge--firebase');
    if (mode === 'p2p') {
      this.netBadge.classList.add('net-badge--p2p');
      this.netBadge.textContent = status.rttMs ? `P2P ${status.rttMs}ms` : 'P2P';
    } else if (mode === 'connecting') {
      this.netBadge.classList.add('net-badge--connecting');
      this.netBadge.textContent = 'Đang nối P2P...';
    } else {
      this.netBadge.classList.add('net-badge--firebase');
      this.netBadge.textContent = 'Relay';
    }
  }

  updateHud(state, { canSwitchLevel = true, isOnline = false } = {}) {
    if (!state) return;
    const lvlNum = (state.levelIndex || 0) + 1;
    const lvlBadgeText = `Màn ${lvlNum}/${state.totalLevels || TOTAL_LEVELS}`;
    if (this._hudCache.lvlBadge !== lvlBadgeText) {
      this._hudCache.lvlBadge = lvlBadgeText;
      this.levelBadge.textContent = lvlBadgeText;
    }

    const lvlName = state.level?.name || `Màn ${lvlNum}`;
    if (this._hudCache.lvlName !== lvlName) {
      this._hudCache.lvlName = lvlName;
      this.levelNameEl.textContent = lvlName;
    }

    const doorText = `Cửa: ${state.door?.enteredCount || 0}/${state.door?.totalPlayers || state.players?.length || 2}`;
    if (this._hudCache.doorText !== doorText) {
      this._hudCache.doorText = doorText;
      this.doorBadge.textContent = doorText;
    }

    const resetText = `Reset: ${state.totalResets || 0}`;
    if (this._hudCache.resetText !== resetText) {
      this._hudCache.resetText = resetText;
      this.resetsBadge.textContent = resetText;
    }

    const timeText = formatDuration(state.elapsedTotalMs);
    if (this._hudCache.timeText !== timeText) {
      this._hudCache.timeText = timeText;
      this.timerEl.textContent = timeText;
    }

    const hint = state.level?.hint || 'Phối hợp lấy chìa và cùng vào cửa đích!';
    if (this._hudCache.hint !== hint) {
      this._hudCache.hint = hint;
      this.hintText.textContent = `Gợi ý: ${hint}`;
    }

    const ctrlHint = isOnline
      ? 'A/D hoặc ←/→: Chạy · W/↑/Space: Nhảy · R: Chơi lại màn'
      : 'P1: A/D + W/Space · P2: ←/→ + ↑ · R: Chơi lại màn';
    if (this._hudCache.ctrlHint !== ctrlHint) {
      this._hudCache.ctrlHint = ctrlHint;
      this.controlsHint.textContent = ctrlHint;
    }

    this.levelSelect.hidden = !canSwitchLevel;
    if (canSwitchLevel && Number(this.levelSelect.value) !== state.levelIndex) {
      this.levelSelect.value = String(state.levelIndex);
    }
  }

  showOverlay(title, sub) {
    this.overlayTitle.textContent = title;
    this.overlaySub.textContent = sub || '';
    this.overlay.hidden = false;
  }

  hideOverlay() {
    this.overlay.hidden = true;
  }

  renderResult(state, { isOnline, rematchVotes, totalPlayers, myVoted }) {
    const timeStr = formatDuration(state?.elapsedTotalMs || 0);
    const resets = state?.totalResets || 0;
    const players = state?.players || [];

    this.resultBanner.innerHTML = `
      <span class="sticker sticker--yellow">HOÀN THÀNH 15/15 MÀN</span>
      <h2 class="champion-title">Cả đội phá đảo Bui Park!</h2>
    `;

    this.resultStats.innerHTML = `
      <div class="park-stat-card">
        <span class="park-stat-label">Tổng thời gian</span>
        <strong class="park-stat-value">${timeStr}</strong>
      </div>
      <div class="park-stat-card">
        <span class="park-stat-label">Số lần Reset</span>
        <strong class="park-stat-value">${resets}</strong>
      </div>
      <div class="park-stat-card">
        <span class="park-stat-label">Đồng đội</span>
        <strong class="park-stat-value">${players.length} người</strong>
      </div>
    `;

    this.resultPlayers.innerHTML = players
      .map((p) => {
        const c = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
        return `<span class="park-result-chip"><span class="player-color-dot" style="background:${c.hex}"></span>${escapeHtml(p.name)}</span>`;
      })
      .join('');

    if (isOnline) {
      this.rematchStatus.hidden = false;
      this.rematchStatus.textContent = `Đồng thuận chơi lại: ${rematchVotes}/${totalPlayers}`;
      this.rematchBtn.textContent = myVoted
        ? `Đã sẵn sàng chơi lại (${rematchVotes}/${totalPlayers})`
        : 'Chơi lại từ Màn 1';
    } else {
      this.rematchStatus.hidden = true;
      this.rematchBtn.textContent = 'Chơi lại từ Màn 1';
    }
  }

  /**
   * Draw clean flat Pico Park 960x540 arena frame.
   */
  renderCanvas(state, nowMs = performance.now()) {
    const ctx = this.ctx;
    if (!ctx || !state) return;

    // 1. Bright clean Pico Park background
    ctx.fillStyle = '#fffdf7';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // Subtle soft grid dots so movement feels crisp
    ctx.fillStyle = 'rgba(22, 33, 62, 0.045)';
    for (let x = 30; x < WORLD_W; x += 60) {
      for (let y = 30; y < WORLD_H; y += 60) {
        ctx.fillRect(x, y, 2, 2);
      }
    }

    const level = state.level || {};
    const solids = level.solids || [];
    const conveyors = level.conveyors || [];
    const springs = level.springs || [];

    // 2. Solids (iconic Pico Park warm orange blocks with dark outline)
    for (const s of solids) {
      roundRectPath(ctx, s.x, s.y, s.w, s.h, 5);
      ctx.fillStyle = '#fb923c';
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
      ctx.fillRect(s.x + 3, s.y + 3, Math.max(0, s.w - 6), Math.min(6, s.h - 4));
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#16213e';
      roundRectPath(ctx, s.x, s.y, s.w, s.h, 5);
      ctx.stroke();
    }

    // 3. Conveyors (animated directional belt)
    const beltShift = ((nowMs * 0.06) % 18 + 18) % 18;
    for (const c of conveyors) {
      const dir = (c.vx || c.speed || 1) >= 0 ? 1 : -1;
      roundRectPath(ctx, c.x, c.y, c.w, c.h, 5);
      ctx.fillStyle = '#334155';
      ctx.fill();
      ctx.save();
      ctx.beginPath();
      ctx.rect(c.x + 2, c.y + 2, c.w - 4, c.h - 4);
      ctx.clip();
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4;
      const offset = dir > 0 ? beltShift : -beltShift;
      for (let cx = c.x - 18 + offset; cx < c.x + c.w + 18; cx += 18) {
        const midY = c.y + c.h / 2;
        ctx.beginPath();
        ctx.moveTo(cx - 4 * dir, midY - 4);
        ctx.lineTo(cx + 3 * dir, midY);
        ctx.lineTo(cx - 4 * dir, midY + 4);
        ctx.stroke();
      }
      ctx.restore();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#16213e';
      roundRectPath(ctx, c.x, c.y, c.w, c.h, 5);
      ctx.stroke();
    }

    // 4. Crumbling tiles
    for (const cr of state.crumbles || []) {
      if (cr.state === 'gone') {
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = 'rgba(22, 33, 62, 0.25)';
        ctx.lineWidth = 2;
        ctx.strokeRect(cr.x + 1, cr.y + 1, cr.w - 2, cr.h - 2);
        ctx.restore();
        continue;
      }
      const shakeX = cr.state === 'shaking' ? Math.sin(nowMs * 0.09) * 3 : 0;
      const x = cr.x + shakeX;
      roundRectPath(ctx, x, cr.y, cr.w, cr.h, 4);
      ctx.fillStyle = cr.state === 'shaking' ? '#fca5a5' : '#fde68a';
      ctx.fill();
      ctx.strokeStyle = '#16213e';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      // Crack lines
      ctx.beginPath();
      ctx.moveTo(x + cr.w * 0.35, cr.y + 2);
      ctx.lineTo(x + cr.w * 0.45, cr.y + cr.h * 0.55);
      ctx.lineTo(x + cr.w * 0.3, cr.y + cr.h - 2);
      ctx.moveTo(x + cr.w * 0.68, cr.y + 2);
      ctx.lineTo(x + cr.w * 0.6, cr.y + cr.h * 0.6);
      ctx.strokeStyle = 'rgba(22, 33, 62, 0.5)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // 5. Bridges (linked by linkId)
    for (const br of state.bridges || []) {
      const col = LINK_COLORS[br.linkId] || '#2563eb';
      if (br.active) {
        roundRectPath(ctx, br.x, br.y, br.w, br.h, 4);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = '#16213e';
        ctx.stroke();
      } else {
        ctx.save();
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.45;
        ctx.lineWidth = 2.2;
        ctx.strokeRect(br.x + 1, br.y + 1, br.w - 2, br.h - 2);
        ctx.restore();
      }
    }

    // 6. Gates (linked by linkId)
    for (const g of state.gates || []) {
      const col = LINK_COLORS[g.linkId] || '#ef4444';
      if (g.open) {
        ctx.save();
        ctx.setLineDash([5, 5]);
        ctx.strokeStyle = col;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 2;
        ctx.strokeRect(g.x + 1, g.y + 1, g.w - 2, g.h - 2);
        ctx.restore();
      } else {
        roundRectPath(ctx, g.x, g.y, g.w, g.h, 4);
        ctx.fillStyle = col;
        ctx.fill();
        ctx.strokeStyle = '#16213e';
        ctx.lineWidth = 2.5;
        ctx.stroke();
        // Vertical bar stripes
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.fillRect(g.x + g.w * 0.35, g.y + 4, Math.max(2, g.w * 0.16), g.h - 8);
      }
    }

    // 7. Elevators (linked by linkId)
    for (const el of state.elevators || []) {
      const col = LINK_COLORS[el.linkId] || '#16a34a';
      // Track guide line from base to target
      if (typeof el.baseX === 'number' && typeof el.baseY === 'number') {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(22, 33, 62, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(el.baseX + el.w / 2, el.baseY + el.h / 2);
        ctx.lineTo(el.baseX + (el.dx || 0) + el.w / 2, el.baseY + (el.dy || 0) + el.h / 2);
        ctx.stroke();
        ctx.restore();
      }
      roundRectPath(ctx, el.x, el.y, el.w, el.h, 5);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.25)';
      ctx.fillRect(el.x + 4, el.y + 3, Math.max(0, el.w - 8), 4);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#16213e';
      roundRectPath(ctx, el.x, el.y, el.w, el.h, 5);
      ctx.stroke();
    }

    // 8. Springs
    for (const sp of springs) {
      // Base
      ctx.fillStyle = '#475569';
      ctx.fillRect(sp.x + 4, sp.y + sp.h - 5, sp.w - 8, 5);
      // Zigzag coil
      ctx.strokeStyle = '#16213e';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(sp.x + 8, sp.y + sp.h - 5);
      ctx.lineTo(sp.x + sp.w - 8, sp.y + sp.h * 0.55);
      ctx.lineTo(sp.x + 8, sp.y + 5);
      ctx.stroke();
      // Top bouncy cap
      roundRectPath(ctx, sp.x, sp.y, sp.w, 7, 3);
      ctx.fillStyle = '#facc15';
      ctx.fill();
      ctx.strokeStyle = '#16213e';
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    // 9. Spikes
    for (const sk of state.spikes || []) {
      const linkCol = sk.linkId ? LINK_COLORS[sk.linkId] : null;
      if (!sk.active) {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(sk.x, sk.y + sk.h - 4, sk.w, 4);
        if (linkCol) {
          ctx.fillStyle = linkCol;
          ctx.fillRect(sk.x + 2, sk.y + sk.h - 4, 8, 4);
        }
        continue;
      }
      const toothW = 14;
      const count = Math.max(1, Math.round(sk.w / toothW));
      const step = sk.w / count;
      ctx.fillStyle = '#e11d48';
      ctx.strokeStyle = '#16213e';
      ctx.lineWidth = 2;
      for (let i = 0; i < count; i += 1) {
        const sx = sk.x + i * step;
        ctx.beginPath();
        ctx.moveTo(sx, sk.y + sk.h);
        ctx.lineTo(sx + step / 2, sk.y);
        ctx.lineTo(sx + step, sk.y + sk.h);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
      if (linkCol) {
        ctx.fillStyle = linkCol;
        ctx.fillRect(sk.x, sk.y + sk.h - 4, sk.w, 4);
      }
    }

    // 10. Buttons (hold / toggle)
    for (const btn of state.buttons || []) {
      const col = LINK_COLORS[btn.linkId] || '#ef4444';
      const capH = btn.pressed ? 4 : Math.max(6, btn.h - 4);
      const capY = btn.y + btn.h - 4 - capH;
      // Cap
      roundRectPath(ctx, btn.x + 3, capY, btn.w - 6, capH + 2, 3);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#16213e';
      ctx.stroke();
      // Base plate
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(btn.x, btn.y + btn.h - 5, btn.w, 5);
      // Toggle indicator dot
      if (btn.mode === 'toggle') {
        ctx.fillStyle = btn.active ? '#fde047' : '#ffffff';
        ctx.beginPath();
        ctx.arc(btn.x + btn.w / 2, btn.y + btn.h - 2.5, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 11. Goal Door
    if (state.door) {
      const d = state.door;
      const archR = d.w / 2;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y + d.h);
      ctx.lineTo(d.x, d.y + archR);
      ctx.arc(d.x + archR, d.y + archR, archR, Math.PI, 0, false);
      ctx.lineTo(d.x + d.w, d.y + d.h);
      ctx.closePath();
      ctx.fillStyle = d.open ? '#16213e' : '#fef3c7';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#16213e';
      ctx.stroke();

      if (d.open) {
        // Warm glow doorway
        ctx.fillStyle = 'rgba(250, 204, 21, 0.22)';
        ctx.fillRect(d.x + 6, d.y + archR, d.w - 12, d.h - archR - 2);
      } else {
        // Padlock icon
        ctx.fillStyle = '#f59e0b';
        ctx.fillRect(d.x + d.w / 2 - 7, d.y + d.h * 0.5, 14, 12);
        ctx.strokeStyle = '#16213e';
        ctx.lineWidth = 2;
        ctx.strokeRect(d.x + d.w / 2 - 7, d.y + d.h * 0.5, 14, 12);
        ctx.beginPath();
        ctx.arc(d.x + d.w / 2, d.y + d.h * 0.5, 4.5, Math.PI, 0);
        ctx.stroke();
      }

      // Entered counter pill above door
      const doorLabel = `${d.enteredCount || 0}/${d.totalPlayers || (state.players?.length || 2)}`;
      ctx.font = '800 12px "Fredoka", "Nunito", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = d.open ? '#16a34a' : '#475569';
      ctx.fillText(doorLabel, d.x + d.w / 2, d.y - 10);
    }

    // 12. Push Boxes (high contrast numbered)
    for (const box of state.boxes || []) {
      const req = box.effectiveReq || box.req || 1;
      const pushers = box.pushers || 0;
      const moving = pushers >= req;
      roundRectPath(ctx, box.x, box.y, box.w, box.h, 6);
      ctx.fillStyle = moving ? '#86efac' : '#fde047';
      ctx.fill();
      ctx.lineWidth = 2.8;
      ctx.strokeStyle = '#16213e';
      ctx.stroke();

      // Inner frame
      ctx.strokeStyle = 'rgba(22, 33, 62, 0.2)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(box.x + 5, box.y + 5, box.w - 10, box.h - 10);

      // Bold number label
      ctx.fillStyle = '#16213e';
      ctx.font = '800 15px "Fredoka", "Nunito", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = pushers > 0 ? `${pushers}/${req}` : String(req);
      ctx.fillText(label, box.x + box.w / 2, box.y + box.h / 2 + 1);
    }

    // 13. Players (blocky Pico Park cats)
    for (const p of state.players || []) {
      if (p.enteredDoor) continue;
      this._drawCatPlayer(ctx, p);
    }

    // 14. Key (golden key bobbing or following carrier)
    if (state.key && !state.key.used) {
      const bob = Math.sin(nowMs * 0.006) * 3;
      this._drawKey(ctx, state.key.x, state.key.y + bob);
    }
  }

  _drawCatPlayer(ctx, p) {
    const color = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
    const x = p.x;
    const y = p.y;
    const w = p.w || 28;
    const h = p.h || 30;
    const earH = 6;
    const bodyTop = y + earH;
    const bodyH = h - earH;

    // Subtle ground shadow
    if (p.onGround) {
      ctx.fillStyle = 'rgba(22, 33, 62, 0.14)';
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h, w * 0.42, 3, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Cat silhouette (ears + blocky body)
    ctx.beginPath();
    ctx.moveTo(x + 2, bodyTop);
    ctx.lineTo(x + 5, y);
    ctx.lineTo(x + 11, bodyTop);
    ctx.lineTo(x + w - 11, bodyTop);
    ctx.lineTo(x + w - 5, y);
    ctx.lineTo(x + w - 2, bodyTop);
    ctx.lineTo(x + w, bodyTop + 3);
    ctx.lineTo(x + w, y + h - 3);
    ctx.quadraticCurveTo(x + w, y + h, x + w - 3, y + h);
    ctx.lineTo(x + 3, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - 3);
    ctx.lineTo(x, bodyTop + 3);
    ctx.closePath();

    ctx.fillStyle = color.hex;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Eyes facing direction
    const faceOffset = (p.facing || 1) * 3;
    const eyeY = bodyTop + bodyH * 0.42;
    ctx.fillStyle = '#16213e';
    ctx.beginPath();
    ctx.arc(x + w * 0.36 + faceOffset, eyeY, 2.3, 0, Math.PI * 2);
    ctx.arc(x + w * 0.64 + faceOffset, eyeY, 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Tiny white eye glint
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + w * 0.36 + faceOffset - 0.8, eyeY - 1.2, 1.2, 1.2);
    ctx.fillRect(x + w * 0.64 + faceOffset - 0.8, eyeY - 1.2, 1.2, 1.2);

    // Short name label above head
    if (p.name) {
      const shortName = p.name.length > 8 ? `${p.name.slice(0, 7)}…` : p.name;
      ctx.font = '700 10.5px "Fredoka", "Nunito", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#16213e';
      ctx.fillText(shortName, x + w / 2, y - 3);
    }
  }

  _drawKey(ctx, cx, cy) {
    ctx.save();
    ctx.translate(cx, cy);
    // Shaft
    ctx.strokeStyle = '#16213e';
    ctx.lineWidth = 4.6;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.lineTo(0, 14);
    ctx.moveTo(0, 9);
    ctx.lineTo(6, 9);
    ctx.moveTo(0, 13);
    ctx.lineTo(4.5, 13);
    ctx.stroke();

    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // Key ring
    ctx.beginPath();
    ctx.arc(0, -4, 7, 0, Math.PI * 2);
    ctx.fillStyle = '#facc15';
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, -4, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = '#fffdf7';
    ctx.fill();
    ctx.restore();
  }
}
