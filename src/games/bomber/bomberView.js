import {
  BASE_PLAYER_SPEED,
  BOMB_FUSE_MS,
  COLOR_BY_ID,
  EXPLOSION_DURATION_MS,
  GRID_COLS,
  GRID_ROWS,
  MAX_PLAYERS,
  PLAYER_COLORS,
  POWERUP_TYPES,
  SPEED_STEP,
  TILE_TYPES,
} from './bomberConstants.js';

const TILE_PX = 60;
const CANVAS_W = GRID_COLS * TILE_PX; // 780
const CANVAS_H = GRID_ROWS * TILE_PX; // 660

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

/**
 * BomberView — Manages Setup Screen, Online Waiting Lobby, 13x11 Canvas Arena,
 * Mobile D-Pad + Bomb Controls, Live Standings, and Podium Leaderboard.
 */
export class BomberView {
  constructor() {
    this.rootEl = document.getElementById('bomber-view');

    // 3 screens inside #bomber-view
    this.setupScreenEl = document.getElementById('bomber-setup-screen');
    this.playScreenEl = document.getElementById('bomber-play-screen');
    this.resultScreenEl = document.getElementById('bomber-result-screen');

    // Mode tabs (Bot & Online ONLY)
    this.modeBotBtn = document.getElementById('bomber-mode-bot-btn');
    this.modeOnlineBtn = document.getElementById('bomber-mode-online-btn');

    // Shared setup controls
    this.nicknameInput = document.getElementById('bomber-nickname-input');
    this.colorPaletteEl = document.getElementById('bomber-color-palette');
    this.durationBtns = Array.from(this.rootEl.querySelectorAll('.bomber-duration-btn'));
    this.setBtns = Array.from(this.rootEl.querySelectorAll('.bomber-set-btn'));

    // Bot-specific setup
    this.botOptionsEl = document.getElementById('bomber-bot-options');
    this.botCountBtns = Array.from(this.rootEl.querySelectorAll('.bomber-bot-count-btn'));
    this.botDiffBtns = Array.from(this.rootEl.querySelectorAll('.bomber-bot-diff-btn'));
    this.startBotBtn = document.getElementById('bomber-start-bot-btn');

    // Online-specific setup & waiting room
    this.onlineOptionsEl = document.getElementById('bomber-online-options');
    this.firebaseNoticeEl = document.getElementById('bomber-firebase-notice');
    this.onlineJoinBoxEl = document.getElementById('bomber-online-join-box');
    this.createRoomBtn = document.getElementById('bomber-create-room-btn');
    this.joinForm = document.getElementById('bomber-join-form');
    this.roomCodeInput = document.getElementById('bomber-room-code-input');
    this.joinRoomBtn = document.getElementById('bomber-join-room-btn');

    this.waitingLobbyEl = document.getElementById('bomber-waiting-lobby');
    this.activeRoomCodeEl = document.getElementById('bomber-active-room-code');
    this.roomCountBadgeEl = document.getElementById('bomber-room-count-badge');
    this.copyInviteBtn = document.getElementById('bomber-copy-invite-btn');
    this.waitingConfigSummaryEl = document.getElementById('bomber-waiting-config-summary');
    this.waitingColorPaletteEl = document.getElementById('bomber-waiting-color-palette');
    this.waitingPlayersListEl = document.getElementById('bomber-waiting-players');
    this.onlineReadyBtn = document.getElementById('bomber-online-ready-btn');
    this.onlineStartBtn = document.getElementById('bomber-online-start-btn');
    this.onlineWaitHostMsgEl = document.getElementById('bomber-wait-host-msg');
    this.leaveRoomBtn = document.getElementById('bomber-leave-room-btn');
    this.feedbackMsgEl = document.getElementById('bomber-feedback-msg');

    // Play Arena elements
    this.setBadgeEl = document.getElementById('bomber-set-badge');
    this.suddenBadgeEl = document.getElementById('bomber-sudden-badge');
    this.statBombsEl = document.getElementById('bomber-stat-bombs');
    this.statRangeEl = document.getElementById('bomber-stat-range');
    this.statSpeedEl = document.getElementById('bomber-stat-speed');
    this.timerEl = document.getElementById('bomber-timer');

    this.arenaStageEl = document.getElementById('bomber-arena-stage');
    this.canvasEl = document.getElementById('bomber-canvas');
    this.ctx = this.canvasEl ? this.canvasEl.getContext('2d') : null;
    this.arenaOverlayEl = document.getElementById('bomber-arena-overlay');
    this.arenaOverlayTitleEl = document.getElementById('bomber-overlay-title');
    this.arenaOverlaySubEl = document.getElementById('bomber-overlay-sub');
    this.liveScoresEl = document.getElementById('bomber-live-scores');
    this.exitPlayBtn = document.getElementById('bomber-exit-play-btn');

    // Mobile touch controls
    this.dpadUpBtn = document.getElementById('bomber-dpad-up');
    this.dpadDownBtn = document.getElementById('bomber-dpad-down');
    this.dpadLeftBtn = document.getElementById('bomber-dpad-left');
    this.dpadRightBtn = document.getElementById('bomber-dpad-right');
    this.touchBombBtn = document.getElementById('bomber-touch-bomb-btn');

    // Result / Podium elements
    this.championBannerEl = document.getElementById('bomber-champion-banner');
    this.leaderboardListEl = document.getElementById('bomber-leaderboard-list');
    this.rematchBtn = document.getElementById('bomber-rematch-btn');
    this.rematchStatusEl = document.getElementById('bomber-rematch-status');
    this.exitResultBtn = document.getElementById('bomber-exit-result-btn');

    this._lastLiveScoreSig = '';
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

  updateConfigUI({ duration, totalSets, botCount, botDifficulty }) {
    this.durationBtns.forEach((btn) => {
      const active = Number(btn.dataset.duration) === duration;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    this.setBtns.forEach((btn) => {
      const active = Number(btn.dataset.sets) === totalSets;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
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

  updateOnlineWaitingRoom({ inRoom, roomCode, isHost, myUid, hostUid, players, config, usedColors }) {
    this.onlineJoinBoxEl.hidden = inRoom;
    this.waitingLobbyEl.hidden = !inRoom;

    if (!inRoom) return;

    const playerList = Object.entries(players || {})
      .map(([uid, p]) => ({ uid, ...p }))
      .sort((a, b) => (a.joinedAt || 0) - (b.joinedAt || 0));

    this.activeRoomCodeEl.textContent = roomCode;
    this.roomCountBadgeEl.textContent = `${playerList.length}/${MAX_PLAYERS} người`;
    this.waitingConfigSummaryEl.textContent = `${config?.totalSets || 3} hiệp · ${config?.duration || 90}s/hiệp`;

    const myColor = players?.[myUid]?.color || '';
    const takenByOthers = new Set(
      Object.entries(usedColors || {})
        .filter(([, ownerUid]) => ownerUid !== myUid)
        .map(([cid]) => cid)
    );
    this.updateColorPalette(myColor, takenByOthers);

    this.waitingPlayersListEl.innerHTML = '';
    playerList.forEach((p) => {
      const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
      const row = document.createElement('div');
      row.className = `waiting-player-row${p.ready ? ' is-ready' : ''}`;
      row.innerHTML = `
        <span class="player-color-dot" style="background:${colorInfo.hex}" aria-hidden="true"></span>
        <span class="waiting-player-name">${this._escape(p.name)}${p.uid === hostUid ? ' <em>(Chủ phòng)</em>' : ''}</span>
        <span class="ready-pill${p.ready ? ' ready-pill--yes' : ''}">${p.ready ? 'Đã sẵn sàng' : 'Chưa sẵn sàng'}</span>
      `;
      this.waitingPlayersListEl.appendChild(row);
    });

    const myReady = Boolean(players?.[myUid]?.ready);
    this.onlineReadyBtn.textContent = myReady ? 'Hủy sẵn sàng' : 'Sẵn sàng';
    this.onlineReadyBtn.classList.toggle('btn--ghost', myReady);
    this.onlineReadyBtn.classList.toggle('btn--gold', !myReady);

    const allReady = playerList.length >= 2 && playerList.every((p) => p.ready);
    if (isHost) {
      this.onlineStartBtn.hidden = false;
      this.onlineStartBtn.disabled = !allReady;
      this.onlineWaitHostMsgEl.hidden = true;
    } else {
      this.onlineStartBtn.hidden = true;
      this.onlineWaitHostMsgEl.hidden = !allReady;
    }
  }

  updateHud(state, myId) {
    this.setBadgeEl.textContent = `Hiệp ${state.currentSet}/${state.totalSets}`;
    const timeLeftSec = Math.max(0, Math.ceil((state.timeRemainingMs || 0) / 1000));
    this.timerEl.textContent = `${timeLeftSec}s`;
    this.timerEl.classList.toggle('shooter-timer--urgent', Boolean(state.suddenDeathActive) || (timeLeftSec <= 10 && timeLeftSec > 0));
    this.suddenBadgeEl.hidden = !state.suddenDeathActive;

    const me = state.players.find((p) => p.id === myId);
    if (me) {
      this.statBombsEl.textContent = String(me.maxBombs);
      this.statRangeEl.textContent = String(me.range);
      const speedLv = Math.max(1, Math.round((me.speed - BASE_PLAYER_SPEED) / SPEED_STEP) + 1);
      this.statSpeedEl.textContent = String(speedLv);
    }
  }

  renderLiveScores(rankedPlayers, myId) {
    const sig = rankedPlayers
      .map((p) => `${p.id}:${p.wins}:${p.kills}:${p.alive ? 1 : 0}:${p.color}:${p.name}`)
      .join('|');
    if (sig === this._lastLiveScoreSig) return;
    this._lastLiveScoreSig = sig;

    this.liveScoresEl.innerHTML = '';
    rankedPlayers.forEach((p, idx) => {
      const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
      const row = document.createElement('div');
      row.className = `live-score-row bomber-live-row${p.id === myId ? ' is-me' : ''}${p.alive ? '' : ' is-dead'}`;
      row.innerHTML = `
        <span class="live-rank">#${idx + 1}</span>
        <span class="player-color-dot" style="background:${colorInfo.hex}" aria-hidden="true"></span>
        <span class="live-name">${this._escape(p.name)}</span>
        <span class="bomber-live-status" aria-label="${p.alive ? 'Còn sống' : 'Đã bị loại'}">${p.alive ? '●' : '✕'}</span>
        <strong class="live-pts" title="Số hiệp thắng">${p.wins}W</strong>
      `;
      this.liveScoresEl.appendChild(row);
    });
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

  triggerShake() {
    if (!this.arenaStageEl) return;
    this.arenaStageEl.classList.remove('bomber-is-shaking');
    void this.arenaStageEl.offsetWidth;
    this.arenaStageEl.classList.add('bomber-is-shaking');
    setTimeout(() => this.arenaStageEl.classList.remove('bomber-is-shaking'), 260);
  }

  renderFrame(state, myId, nowMs = performance.now()) {
    const ctx = this.ctx;
    if (!ctx || !state || !state.grid) return;

    ctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    // 1. Draw 13x11 tile map
    for (let y = 0; y < GRID_ROWS; y += 1) {
      for (let x = 0; x < GRID_COLS; x += 1) {
        const tile = state.grid[y][x];
        const px = x * TILE_PX;
        const py = y * TILE_PX;

        // Base checkerboard grass/floor
        ctx.fillStyle = (x + y) % 2 === 0 ? '#e6f4d3' : '#d9ecc0';
        ctx.fillRect(px, py, TILE_PX, TILE_PX);

        if (tile === TILE_TYPES.HARD) {
          this._drawHardWall(ctx, px, py);
        } else if (tile === TILE_TYPES.SOFT) {
          this._drawSoftBrick(ctx, px, py);
        } else if (tile === TILE_TYPES.SUDDEN) {
          this._drawSuddenWall(ctx, px, py);
        }
      }
    }

    // 2. Draw Powerups
    const bob = Math.sin(nowMs / 220) * 3;
    (state.powerups || []).forEach((pu) => {
      this._drawPowerup(ctx, pu, bob);
    });

    // 3. Draw Bombs
    (state.bombs || []).forEach((bomb) => {
      this._drawBomb(ctx, bomb, nowMs);
    });

    // 4. Draw Explosions
    (state.explosions || []).forEach((exp) => {
      this._drawExplosion(ctx, exp);
    });

    // 5. Draw Alive Players (sorted by y for natural depth overlap)
    const alivePlayers = (state.players || [])
      .filter((p) => p.alive)
      .sort((a, b) => a.y - b.y);
    alivePlayers.forEach((p) => {
      this._drawPlayer(ctx, p, p.id === myId, nowMs);
    });
  }

  _drawHardWall(ctx, px, py) {
    const pad = 2;
    drawRoundedRect(ctx, px + pad, py + pad, TILE_PX - pad * 2, TILE_PX - pad * 2, 9);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Top bevel highlight
    drawRoundedRect(ctx, px + 7, py + 7, TILE_PX - 14, 10, 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.fill();

    // Rivets
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(px + 12, py + TILE_PX - 12, 2.5, 0, Math.PI * 2);
    ctx.arc(px + TILE_PX - 12, py + TILE_PX - 12, 2.5, 0, Math.PI * 2);
    ctx.fill();
  }

  _drawSoftBrick(ctx, px, py) {
    const pad = 3;
    drawRoundedRect(ctx, px + pad, py + pad, TILE_PX - pad * 2, TILE_PX - pad * 2, 8);
    ctx.fillStyle = '#e07a5f';
    ctx.fill();
    ctx.lineWidth = 2.6;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Mortar brick lines
    ctx.strokeStyle = 'rgba(22, 33, 62, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(px + 5, py + TILE_PX * 0.5);
    ctx.lineTo(px + TILE_PX - 5, py + TILE_PX * 0.5);
    ctx.moveTo(px + TILE_PX * 0.5, py + 5);
    ctx.lineTo(px + TILE_PX * 0.5, py + TILE_PX * 0.5);
    ctx.moveTo(px + TILE_PX * 0.28, py + TILE_PX * 0.5);
    ctx.lineTo(px + TILE_PX * 0.28, py + TILE_PX - 5);
    ctx.moveTo(px + TILE_PX * 0.72, py + TILE_PX * 0.5);
    ctx.lineTo(px + TILE_PX * 0.72, py + TILE_PX - 5);
    ctx.stroke();

    // Highlight strip
    ctx.fillStyle = 'rgba(255, 245, 230, 0.28)';
    ctx.fillRect(px + 7, py + 7, TILE_PX - 14, 6);
  }

  _drawSuddenWall(ctx, px, py) {
    const pad = 2;
    drawRoundedRect(ctx, px + pad, py + pad, TILE_PX - pad * 2, TILE_PX - pad * 2, 8);
    ctx.fillStyle = '#9f1239';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Hazard diagonal stripe
    ctx.save();
    ctx.beginPath();
    ctx.rect(px + 6, py + 6, TILE_PX - 12, TILE_PX - 12);
    ctx.clip();
    ctx.strokeStyle = '#ffd23f';
    ctx.lineWidth = 6;
    for (let i = -TILE_PX; i < TILE_PX * 2; i += 18) {
      ctx.beginPath();
      ctx.moveTo(px + i, py + TILE_PX);
      ctx.lineTo(px + i + TILE_PX, py);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawPowerup(ctx, pu, bob) {
    const cx = (pu.x + 0.5) * TILE_PX;
    const cy = (pu.y + 0.5) * TILE_PX + bob;
    const r = 19;

    let bg = '#ffd23f';
    let glyph = '+B';
    if (pu.type === POWERUP_TYPES.RANGE) {
      bg = '#ff7a00';
      glyph = '+🔥';
    } else if (pu.type === POWERUP_TYPES.SPEED) {
      bg = '#3ddc97';
      glyph = '⚡';
    } else if (pu.type === POWERUP_TYPES.BOMB) {
      bg = '#56ccf2';
      glyph = '+1';
    }

    // Shadow
    ctx.fillStyle = 'rgba(22, 33, 62, 0.22)';
    ctx.beginPath();
    ctx.ellipse(cx, (pu.y + 0.84) * TILE_PX, 15, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Badge circle
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Label
    ctx.fillStyle = '#16213e';
    ctx.font = '800 15px "Baloo 2", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyph, cx, cy + 1);
  }

  _drawBomb(ctx, bomb, nowMs) {
    const cx = (bomb.x + 0.5) * TILE_PX;
    const cy = (bomb.y + 0.54) * TILE_PX;
    const ratio = Math.max(0, Math.min(1, (bomb.fuseMs ?? BOMB_FUSE_MS) / BOMB_FUSE_MS));
    const freq = ratio < 0.3 ? 65 : 140;
    const pulse = 1 + Math.sin(nowMs / freq) * (ratio < 0.3 ? 0.13 : 0.06);
    const radius = 19 * pulse;

    // Ground shadow
    ctx.fillStyle = 'rgba(22, 33, 62, 0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 16, 17, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bomb body
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.fillStyle = ratio < 0.25 && Math.floor(nowMs / 80) % 2 === 0 ? '#dc2626' : '#1e293b';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Specular dot
    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.beginPath();
    ctx.arc(cx - 6, cy - 6, 4.5, 0, Math.PI * 2);
    ctx.fill();

    // Cap
    drawRoundedRect(ctx, cx - 5, cy - radius - 4, 10, 6, 2);
    ctx.fillStyle = '#475569';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Fuse spark
    const sparkX = cx + 9;
    const sparkY = cy - radius - 9;
    ctx.strokeStyle = '#ff7a00';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy - radius - 4);
    ctx.quadraticCurveTo(cx + 4, cy - radius - 12, sparkX, sparkY);
    ctx.stroke();

    ctx.fillStyle = '#ffd23f';
    ctx.beginPath();
    ctx.arc(sparkX, sparkY, 4.5 + Math.sin(nowMs / 45) * 1.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#ef4444';
    ctx.stroke();
  }

  _drawExplosion(ctx, exp) {
    const px = exp.x * TILE_PX;
    const py = exp.y * TILE_PX;
    const alpha = Math.max(0.15, Math.min(1, (exp.remainingMs ?? EXPLOSION_DURATION_MS) / EXPLOSION_DURATION_MS));

    ctx.save();
    ctx.globalAlpha = alpha;

    // Outer fiery orange beam
    drawRoundedRect(ctx, px + 3, py + 3, TILE_PX - 6, TILE_PX - 6, 12);
    ctx.fillStyle = '#ff5a1f';
    ctx.fill();

    // Inner gold-yellow flame
    drawRoundedRect(ctx, px + 10, py + 10, TILE_PX - 20, TILE_PX - 20, 9);
    ctx.fillStyle = '#ffd23f';
    ctx.fill();

    // Hot white core
    drawRoundedRect(ctx, px + 18, py + 18, TILE_PX - 36, TILE_PX - 36, 6);
    ctx.fillStyle = '#fffbeb';
    ctx.fill();

    ctx.restore();
  }

  _drawPlayer(ctx, p, isMe, nowMs) {
    const cx = (p.x + 0.5) * TILE_PX;
    const cy = (p.y + 0.5) * TILE_PX;
    const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];

    // Ground shadow
    ctx.fillStyle = 'rgba(22, 33, 62, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 19, 17, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Highlight ring for local player
    if (isMe) {
      ctx.beginPath();
      ctx.arc(cx, cy + 2, 23 + Math.sin(nowMs / 260) * 1.5, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }

    // Character body (chunky rounded sticker character)
    ctx.beginPath();
    ctx.arc(cx, cy, 20, 0, Math.PI * 2);
    ctx.fillStyle = colorInfo.hex;
    ctx.fill();
    ctx.lineWidth = 3.2;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Visor face plate oriented by p.dir
    let ox = 0;
    let oy = 2;
    if (p.dir === 'up') oy = -5;
    else if (p.dir === 'down') oy = 5;
    else if (p.dir === 'left') ox = -5;
    else if (p.dir === 'right') ox = 5;

    drawRoundedRect(ctx, cx - 11 + ox, cy - 6 + oy, 22, 12, 6);
    ctx.fillStyle = '#fff7ed';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Eyes
    ctx.fillStyle = '#16213e';
    ctx.beginPath();
    ctx.arc(cx - 4 + ox * 1.15, cy + oy, 2.3, 0, Math.PI * 2);
    ctx.arc(cx + 4 + ox * 1.15, cy + oy, 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Compact name pill above head
    const shortName = String(p.name || '').slice(0, 10);
    ctx.font = '800 11px "Nunito", sans-serif';
    const tw = Math.min(74, ctx.measureText(shortName).width + 10);
    const pillY = cy - 35;
    drawRoundedRect(ctx, cx - tw / 2, pillY, tw, 16, 8);
    ctx.fillStyle = isMe ? '#ffd23f' : 'rgba(255, 255, 255, 0.92)';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    ctx.fillStyle = '#16213e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(shortName, cx, pillY + 8.5);
  }

  renderLeaderboard({ rankedPlayers, mode, myUid }) {
    const top1 = rankedPlayers[0];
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
        <span class="champion-score">${top1.wins} thắng · ${top1.score}đ</span>
      `;
    }

    this.leaderboardListEl.innerHTML = '';
    rankedPlayers.forEach((p, idx) => {
      const rank = p.rank || idx + 1;
      const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
      // ONLY Top 1, 2, 3 get gold/silver/bronze highlight; Top 4 stays neutral!
      const rankClass = rank <= 3 ? ` podium-row--rank-${rank}` : '';
      const rankLabel = rank === 1 ? 'TOP 1' : rank === 2 ? 'TOP 2' : rank === 3 ? 'TOP 3' : `#${rank}`;

      const row = document.createElement('div');
      row.className = `podium-row${rankClass}`;
      row.innerHTML = `
        <span class="podium-rank">${rankLabel}</span>
        <span class="player-color-dot" style="background:${colorInfo.hex}" aria-hidden="true"></span>
        <span class="podium-name">${this._escape(p.name)}</span>
        <strong class="podium-score">${p.wins}W · ${p.score}đ</strong>
      `;
      this.leaderboardListEl.appendChild(row);
    });

    if (mode === 'bot') {
      this.rematchBtn.textContent = 'Chơi lại ngay';
      this.rematchBtn.classList.add('btn--primary');
      this.rematchBtn.classList.remove('btn--ghost');
      this.rematchStatusEl.hidden = true;
      return;
    }

    const total = rankedPlayers.length;
    const voted = rankedPlayers.filter((p) => p.rematch).length;
    const myVoted = Boolean(rankedPlayers.find((p) => p.id === myUid)?.rematch);

    this.rematchBtn.textContent = myVoted
      ? `Đã đồng ý chơi lại (${voted}/${total})`
      : `Chơi lại (${voted}/${total})`;
    this.rematchBtn.classList.toggle('btn--ghost', myVoted);
    this.rematchBtn.classList.toggle('btn--primary', !myVoted);

    const waitingNames = rankedPlayers.filter((p) => !p.rematch).map((p) => p.name);
    if (voted > 0 && voted < total) {
      this.rematchStatusEl.hidden = false;
      this.rematchStatusEl.textContent = `Cần đủ ${total}/${total} người đồng ý (đang chờ: ${waitingNames.join(', ')})`;
    } else {
      this.rematchStatusEl.hidden = false;
      this.rematchStatusEl.textContent = `Tất cả ${total}/${total} người chơi phải bấm Chơi lại để bắt đầu trận mới.`;
    }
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
