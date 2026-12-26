import {
  BASE_PLAYER_SPEED,
  BOMB_FUSE_MS,
  COLOR_BY_ID,
  EXPLOSION_DURATION_MS,
  GRID_COLS,
  GRID_ROWS,
  MAP_THEMES,
  MAX_PLAYERS,
  PLAYER_COLORS,
  POWERUP_META,
  POWERUP_TYPES,
  SPEED_STEP,
  TILE_TYPES,
} from './bomberConstants.js';

const TILE_PX = 60;
const CANVAS_W = GRID_COLS * TILE_PX; // 780
const CANVAS_H = GRID_ROWS * TILE_PX; // 660

const DEFAULT_PALETTE = {
  floorA: '#e6f4d3',
  floorB: '#d9ecc0',
  hardTop: '#475569',
  hardSide: '#334155',
  softTop: '#e07a5f',
  softSide: '#b85d43',
  border: '#16213e',
  sudden: '#9f1239',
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

function tileHash(x, y) {
  return ((x * 73856093) ^ (y * 19349663)) >>> 0;
}

/**
 * BomberView — Manages Setup Screen, Online Waiting Lobby, 5-Theme 13x11 Canvas Arena,
 * 60fps Particle / Game Feel Effects, Mobile D-Pad + Bomb Controls, Live Standings, and Podium.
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
    this.mapBtns = Array.from(this.rootEl.querySelectorAll('.bomber-map-btn'));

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

    // Play Arena HUD elements
    this.setBadgeEl = document.getElementById('bomber-set-badge');
    this.mapBadgeEl = document.getElementById('bomber-map-badge');
    this.netBadgeEl = document.getElementById('bomber-net-badge');
    this.suddenBadgeEl = document.getElementById('bomber-sudden-badge');
    this.statBombsEl = document.getElementById('bomber-stat-bombs');
    this.statRangeEl = document.getElementById('bomber-stat-range');
    this.statSpeedEl = document.getElementById('bomber-stat-speed');
    this.skillShieldEl = document.getElementById('bomber-skill-shield');
    this.skillKickEl = document.getElementById('bomber-skill-kick');
    this.skillPierceEl = document.getElementById('bomber-skill-pierce');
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

    // Visual effects & cached state
    this._lastLiveScoreSig = '';
    this._lastAppliedMapId = '';
    this._hudCache = {};
    this._staticCanvas = null;
    this._staticCacheKey = '';
    this._spriteMapId = '';
    this._softSprite = null;
    this._suddenSprite = null;
    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];
    this.deathMarkers = [];
    this.killFeed = [];
    this.shakeTrauma = 0;
    this.shakeTime = 0;
    this.damageFlashAlpha = 0;
    this.reducedMotion =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    this._renderColorSwatches(this.colorPaletteEl, 'setup');
    this._renderColorSwatches(this.waitingColorPaletteEl, 'waiting');
  }

  _createOffscreenCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  _ensureStaticCaches(state, theme) {
    const pal = theme.palette;

    // 1. Soft brick & sudden death 60x60 tile sprites per map theme
    if (this._spriteMapId !== theme.id) {
      this._spriteMapId = theme.id;
      this._softSprite = this._createOffscreenCanvas(TILE_PX, TILE_PX);
      this._drawSoftBrick(this._softSprite.getContext('2d'), theme.id, pal, 0, 0);

      this._suddenSprite = this._createOffscreenCanvas(TILE_PX, TILE_PX);
      this._drawSuddenWall(this._suddenSprite.getContext('2d'), pal, 0, 0);
    }

    // 2. Static floor + procedural patterns + HARD walls offscreen canvas
    let hardSig = theme.id;
    for (let y = 0; y < GRID_ROWS; y += 1) {
      const row = state.grid[y];
      for (let x = 0; x < GRID_COLS; x += 1) {
        if (row[x] === TILE_TYPES.HARD) {
          hardSig += `,${x}:${y}`;
        }
      }
    }

    if (this._staticCacheKey === hardSig && this._staticCanvas) return;
    this._staticCacheKey = hardSig;
    if (!this._staticCanvas) {
      this._staticCanvas = this._createOffscreenCanvas(CANVAS_W, CANVAS_H);
    }
    const sctx = this._staticCanvas.getContext('2d');
    sctx.clearRect(0, 0, CANVAS_W, CANVAS_H);

    for (let y = 0; y < GRID_ROWS; y += 1) {
      for (let x = 0; x < GRID_COLS; x += 1) {
        const px = x * TILE_PX;
        const py = y * TILE_PX;
        sctx.fillStyle = (x + y) % 2 === 0 ? pal.floorA : pal.floorB;
        sctx.fillRect(px, py, TILE_PX, TILE_PX);

        if (state.grid[y][x] === TILE_TYPES.HARD) {
          this._drawHardWall(sctx, theme.id, pal, px, py);
        } else {
          this._drawFloorPattern(sctx, theme.id, x, y, px, py);
        }
      }
    }
  }

  _getTheme(mapId) {
    const t = (MAP_THEMES && MAP_THEMES[mapId]) || (MAP_THEMES && MAP_THEMES.meadow) || null;
    return {
      id: t?.id || mapId || 'meadow',
      name: t?.name || 'Cỏ Xanh Cổ Điển',
      badge: t?.badge || 'Cỏ Xanh',
      accentHex: t?.accentHex || '#3ddc97',
      bgSoft: t?.bgSoft || '#e8fff4',
      palette: { ...DEFAULT_PALETTE, ...(t?.palette || {}) },
    };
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

  updateConfigUI({ duration, totalSets, botCount, botDifficulty, mapMode = 'random' }) {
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
    this.mapBtns.forEach((btn) => {
      const active = btn.dataset.map === mapMode;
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
    const mapLabel =
      config?.mapMode && config.mapMode !== 'random'
        ? this._getTheme(config.mapMode).badge
        : 'Đổi map mỗi hiệp';
    this.waitingConfigSummaryEl.textContent = `${config?.totalSets || 3} hiệp · ${config?.duration || 90}s · ${mapLabel}`;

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
    const cache = this._hudCache;
    const setText = `Hiệp ${state.currentSet}/${state.totalSets}`;
    if (cache.setText !== setText) {
      cache.setText = setText;
      this.setBadgeEl.textContent = setText;
    }

    const theme = this._getTheme(state.mapId);
    if (this._lastAppliedMapId !== theme.id) {
      this._lastAppliedMapId = theme.id;
      if (this.mapBadgeEl) {
        this.mapBadgeEl.textContent = state.mapName || theme.name;
        this.mapBadgeEl.style.setProperty('--bomber-map-bg', theme.bgSoft);
      }
      if (this.arenaStageEl) {
        this.arenaStageEl.style.setProperty('--bomber-stage-border', theme.palette.border || '#16213e');
        this.arenaStageEl.style.setProperty('--bomber-stage-bg', theme.palette.floorB);
      }
    }

    const timeLeftSec = Math.max(0, Math.ceil((state.timeRemainingMs || 0) / 1000));
    const timeText = `${timeLeftSec}s`;
    if (cache.timeText !== timeText) {
      cache.timeText = timeText;
      this.timerEl.textContent = timeText;
    }

    const isUrgent = Boolean(state.suddenDeathActive) || (timeLeftSec <= 10 && timeLeftSec > 0);
    if (cache.isUrgent !== isUrgent) {
      cache.isUrgent = isUrgent;
      this.timerEl.classList.toggle('shooter-timer--urgent', isUrgent);
    }

    const isSudden = Boolean(state.suddenDeathActive);
    if (cache.isSudden !== isSudden) {
      cache.isSudden = isSudden;
      this.suddenBadgeEl.hidden = !isSudden;
    }

    const me = state.players.find((p) => p.id === myId);
    if (me) {
      const bombsStr = String(me.maxBombs);
      if (cache.bombs !== bombsStr) {
        cache.bombs = bombsStr;
        this.statBombsEl.textContent = bombsStr;
      }
      const rangeStr = String(me.range);
      if (cache.range !== rangeStr) {
        cache.range = rangeStr;
        this.statRangeEl.textContent = rangeStr;
      }
      const speedStr = String(Math.max(1, Math.round((me.speed - BASE_PLAYER_SPEED) / SPEED_STEP) + 1));
      if (cache.speed !== speedStr) {
        cache.speed = speedStr;
        this.statSpeedEl.textContent = speedStr;
      }
      const hasShield = Boolean(me.hasShield);
      if (cache.hasShield !== hasShield) {
        cache.hasShield = hasShield;
        this.skillShieldEl?.classList.toggle('is-owned', hasShield);
      }
      const canKick = Boolean(me.canKick);
      if (cache.canKick !== canKick) {
        cache.canKick = canKick;
        this.skillKickEl?.classList.toggle('is-owned', canKick);
      }
      const hasPierce = Boolean(me.hasPierce);
      if (cache.hasPierce !== hasPierce) {
        cache.hasPierce = hasPierce;
        this.skillPierceEl?.classList.toggle('is-owned', hasPierce);
      }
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

  renderLiveScores(rankedPlayers, myId) {
    const sig = rankedPlayers
      .map((p) => `${p.id}:${p.wins}:${p.kills}:${p.alive ? 1 : 0}:${p.hasShield ? 1 : 0}:${p.color}:${p.name}`)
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
        <span class="bomber-live-status" aria-label="${p.alive ? 'Còn sống' : 'Đã bị loại'}">${p.alive ? (p.hasShield ? '🛡' : '●') : '✕'}</span>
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

  triggerShake(amount = 0.45) {
    if (this.reducedMotion) return;
    this.shakeTrauma = Math.min(1, this.shakeTrauma + Math.max(0.1, amount));
  }

  // ==================== 60FPS PARTICLES & GAME FEEL ====================

  clearEffects() {
    this.particles = [];
    this.shockwaves = [];
    this.floatingTexts = [];
    this.deathMarkers = [];
    this.killFeed = [];
    this.shakeTrauma = 0;
    this.shakeTime = 0;
    this.damageFlashAlpha = 0;
    if (this._playerAnim) this._playerAnim.clear();
  }

  spawnDeathBurst(gx, gy, colorId, playerName = '', isMe = false) {
    const cx = (gx + 0.5) * TILE_PX;
    const cy = (gy + 0.5) * TILE_PX;
    const colorHex = (COLOR_BY_ID[colorId] || PLAYER_COLORS[0]).hex;

    this.deathMarkers.push({
      x: cx,
      y: cy,
      color: colorHex,
      name: String(playerName || '').slice(0, 12),
      life: 2400,
      maxLife: 2400,
    });

    if (isMe && !this.reducedMotion) {
      this.damageFlashAlpha = 0.45;
    }

    if (this.reducedMotion) return;

    this.shockwaves.push({
      x: cx,
      y: cy,
      radius: 16,
      maxRadius: 96,
      color: '#ef4444',
      life: 420,
      maxLife: 420,
    });
    this.shockwaves.push({
      x: cx,
      y: cy,
      radius: 10,
      maxRadius: 64,
      color: colorHex,
      life: 320,
      maxLife: 320,
    });

    const burstColors = [colorHex, '#ef4444', '#ffd23f', '#ffffff'];
    for (let i = 0; i < 22; i += 1) {
      const angle = (Math.PI * 2 * i) / 22 + (Math.random() - 0.5) * 0.25;
      const speed = 90 + Math.random() * 190;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 65,
        size: 6 + Math.random() * 7,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 14,
        color: burstColors[i % burstColors.length],
        life: 520 + Math.random() * 260,
        maxLife: 780,
      });
    }
  }

  pushKillFeed(text, accentHex = '#ef4444') {
    if (!text) return;
    this.killFeed.push({
      text: String(text),
      color: accentHex,
      life: 3500,
      maxLife: 3500,
    });
    if (this.killFeed.length > 2) {
      this.killFeed.shift();
    }
  }

  spawnBrickDebris(gx, gy, mapId) {
    if (this.reducedMotion) return;
    const theme = this._getTheme(mapId);
    const cx = (gx + 0.5) * TILE_PX;
    const cy = (gy + 0.5) * TILE_PX;
    const colors = [theme.palette.softTop, theme.palette.softSide, '#ffd23f'];

    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI * 2 * i) / 8 + (Math.random() - 0.5) * 0.5;
      const speed = 75 + Math.random() * 140;
      this.particles.push({
        x: cx + (Math.random() - 0.5) * 14,
        y: cy + (Math.random() - 0.5) * 14,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 45,
        size: 6 + Math.random() * 6,
        rot: Math.random() * Math.PI,
        vrot: (Math.random() - 0.5) * 10,
        color: colors[i % colors.length],
        life: 440 + Math.random() * 160,
        maxLife: 600,
      });
    }
  }

  spawnShockwave(gx, gy, isPierce = false) {
    if (this.reducedMotion) return;
    this.shockwaves.push({
      x: (gx + 0.5) * TILE_PX,
      y: (gy + 0.5) * TILE_PX,
      radius: 14,
      maxRadius: isPierce ? 105 : 82,
      color: isPierce ? '#f43f5e' : '#ff7a00',
      life: 260,
      maxLife: 260,
    });
  }

  spawnShieldBurst(gx, gy) {
    if (this.reducedMotion) return;
    const cx = (gx + 0.5) * TILE_PX;
    const cy = (gy + 0.5) * TILE_PX;
    this.shockwaves.push({
      x: cx,
      y: cy,
      radius: 18,
      maxRadius: 68,
      color: '#38bdf8',
      life: 320,
      maxLife: 320,
    });
    for (let i = 0; i < 10; i += 1) {
      const angle = (Math.PI * 2 * i) / 10;
      const speed = 90 + Math.random() * 90;
      this.particles.push({
        x: cx,
        y: cy,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: 5 + Math.random() * 4,
        rot: 0,
        vrot: 6,
        color: i % 2 === 0 ? '#7dd3fc' : '#ffffff',
        life: 360,
        maxLife: 360,
      });
    }
  }

  spawnFloatingText(gx, gy, text, colorHex = '#ffd23f') {
    this.floatingTexts.push({
      x: (gx + 0.5) * TILE_PX,
      y: (gy + 0.25) * TILE_PX,
      text: String(text || ''),
      color: colorHex,
      life: 820,
      maxLife: 820,
    });
  }

  updateEffects(dtMs) {
    const dt = dtMs / 1000;

    // Trauma-based camera shake decay (real time, squared falloff)
    if (this.shakeTrauma > 0) {
      this.shakeTrauma = Math.max(0, this.shakeTrauma - 1.9 * dt);
      this.shakeTime += dt * 36;
    }
    if (this.damageFlashAlpha > 0) {
      this.damageFlashAlpha = Math.max(0, this.damageFlashAlpha - 1.15 * dt);
    }

    for (let i = this.deathMarkers.length - 1; i >= 0; i -= 1) {
      this.deathMarkers[i].life -= dtMs;
      if (this.deathMarkers[i].life <= 0) {
        this.deathMarkers.splice(i, 1);
      }
    }

    for (let i = this.killFeed.length - 1; i >= 0; i -= 1) {
      this.killFeed[i].life -= dtMs;
      if (this.killFeed[i].life <= 0) {
        this.killFeed.splice(i, 1);
      }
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
      p.vy += 320 * dt;
      p.rot += p.vrot * dt;
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i -= 1) {
      const s = this.shockwaves[i];
      s.life -= dtMs;
      if (s.life <= 0) {
        this.shockwaves.splice(i, 1);
        continue;
      }
      const progress = 1 - s.life / s.maxLife;
      s.radius = 14 + (s.maxRadius - 14) * progress;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i -= 1) {
      const f = this.floatingTexts[i];
      f.life -= dtMs;
      if (f.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      f.y -= 42 * dt;
    }
  }

  // ==================== CANVAS RENDERER ====================

  renderFrame(state, myId, nowMs = performance.now()) {
    const ctx = this.ctx;
    if (!ctx || !state || !state.grid) return;

    const theme = this._getTheme(state.mapId);
    this._ensureStaticCaches(state, theme);

    ctx.save();
    if (!this.reducedMotion && this.shakeTrauma > 0) {
      const mag = this.shakeTrauma * this.shakeTrauma * 11;
      const ox = Math.sin(this.shakeTime * 1.7) * mag;
      const oy = Math.sin(this.shakeTime * 2.3) * mag * 0.8;
      ctx.translate(ox, oy);
    }

    // 1. Blit cached static floor + patterns + HARD walls in 1 call
    ctx.drawImage(this._staticCanvas, 0, 0);

    // 1b. Blit dynamic SOFT bricks & SUDDEN walls from cached sprites
    for (let y = 0; y < GRID_ROWS; y += 1) {
      const row = state.grid[y];
      const py = y * TILE_PX;
      for (let x = 0; x < GRID_COLS; x += 1) {
        const tile = row[x];
        if (tile === TILE_TYPES.SOFT) {
          ctx.drawImage(this._softSprite, x * TILE_PX, py);
        } else if (tile === TILE_TYPES.SUDDEN) {
          ctx.drawImage(this._suddenSprite, x * TILE_PX, py);
        }
      }
    }

    // 2. Draw Powerups (6 items with soft aura)
    const bob = this.reducedMotion ? 0 : Math.sin(nowMs / 210) * 3;
    (state.powerups || []).forEach((pu) => {
      this._drawPowerup(ctx, pu, bob, nowMs);
    });

    // 3. Draw Bombs (with sliding trails & pierce highlight)
    (state.bombs || []).forEach((bomb) => {
      this._drawBomb(ctx, bomb, nowMs);
    });

    // 4. Draw Explosions (normal & pierce)
    (state.explosions || []).forEach((exp) => {
      this._drawExplosion(ctx, exp);
    });

    // 5. Draw Shockwaves
    this.shockwaves.forEach((s) => {
      const alpha = Math.max(0, s.life / s.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha * 0.72;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 5 * alpha + 1.5;
      ctx.stroke();
      ctx.restore();
    });

    // 6. Draw Alive Players (sorted by y)
    const alivePlayers = (state.players || [])
      .filter((p) => p.alive)
      .sort((a, b) => a.y - b.y);
    const inCountdown = state.status === 'playing' && (state.countdownMs || 0) > 0;
    alivePlayers.forEach((p) => {
      this._drawPlayer(ctx, p, p.id === myId, nowMs, inCountdown);
    });

    // 6b. Draw Persistent Death Tile Markers & Rising Spirit
    this.deathMarkers.forEach((m) => {
      const progress = 1 - m.life / m.maxLife;
      const alpha = Math.max(0, Math.min(1, (m.life / m.maxLife) * 1.6));
      ctx.save();
      ctx.globalAlpha = alpha;

      // Crimson danger scorch ring on death tile
      ctx.beginPath();
      ctx.arc(m.x, m.y, 22, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.28)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ef4444';
      ctx.stroke();

      // Rising ghost/skull badge
      const riseY = m.y - 8 - Math.min(34, progress * 46);
      ctx.font = '800 22px "Baloo 2", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#16213e';
      ctx.strokeText('💀', m.x, riseY);
      ctx.fillText('💀', m.x, riseY);

      if (m.name) {
        ctx.font = '800 11px "Nunito", sans-serif';
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#16213e';
        ctx.strokeText(m.name, m.x, riseY + 18);
        ctx.fillStyle = '#fecaca';
        ctx.fillText(m.name, m.x, riseY + 18);
      }
      ctx.restore();
    });

    // 7. Draw Brick Debris & Spark Particles
    this.particles.forEach((p) => {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#16213e';
      ctx.lineWidth = 1.6;
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.strokeRect(-p.size / 2, -p.size / 2, p.size, p.size);
      ctx.restore();
    });

    // 8. Draw Floating Callout Texts
    this.floatingTexts.forEach((f) => {
      const alpha = Math.max(0, Math.min(1, (f.life / f.maxLife) * 1.35));
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = '800 16px "Baloo 2", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#16213e';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    });

    ctx.restore(); // End trauma camera shake transform

    // 9. Local-player elimination vignette flash (screen-space, gentle)
    if (this.damageFlashAlpha > 0) {
      ctx.save();
      ctx.strokeStyle = `rgba(239, 68, 68, ${this.damageFlashAlpha.toFixed(3)})`;
      ctx.lineWidth = 26;
      ctx.strokeRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.restore();
    }

    // 10. Top-center Kill Feed Pills (always legible even when sound is muted)
    if (this.killFeed.length > 0) {
      ctx.save();
      ctx.font = '800 14px "Nunito", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      this.killFeed.forEach((item, idx) => {
        const alpha = Math.max(0, Math.min(1, (item.life / item.maxLife) * 2.2));
        const textW = ctx.measureText(item.text).width;
        const pillW = Math.min(CANVAS_W - 40, textW + 28);
        const pillH = 30;
        const px = (CANVAS_W - pillW) / 2;
        const py = 12 + idx * 36;
        ctx.globalAlpha = alpha;
        drawRoundedRect(ctx, px, py, pillW, pillH, 15);
        ctx.fillStyle = 'rgba(22, 33, 62, 0.9)';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = item.color || '#ef4444';
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(item.text, CANVAS_W / 2, py + pillH / 2 + 0.5);
      });
      ctx.restore();
    }
  }

  _drawFloorPattern(ctx, mapId, x, y, px, py) {
    const h = tileHash(x, y);
    if (mapId === 'meadow') {
      if (h % 3 === 0) {
        ctx.strokeStyle = 'rgba(34, 139, 34, 0.22)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px + 16, py + 44);
        ctx.lineTo(px + 13, py + 34);
        ctx.moveTo(px + 20, py + 44);
        ctx.lineTo(px + 23, py + 35);
        ctx.stroke();
      }
    } else if (mapId === 'desert') {
      ctx.strokeStyle = 'rgba(180, 115, 45, 0.16)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + 10, py + 24 + (h % 14));
      ctx.quadraticCurveTo(px + 30, py + 18 + (h % 14), px + 50, py + 24 + (h % 14));
      ctx.stroke();
    } else if (mapId === 'glacier') {
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + 12, py + 16);
      ctx.lineTo(px + 26, py + 30);
      if (h % 2 === 0) {
        ctx.moveTo(px + 36, py + 34);
        ctx.lineTo(px + 48, py + 46);
      }
      ctx.stroke();
    } else if (mapId === 'volcano') {
      if (h % 3 === 0) {
        ctx.strokeStyle = 'rgba(255, 102, 26, 0.34)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(px + 10, py + 18);
        ctx.lineTo(px + 26, py + 28);
        ctx.lineTo(px + 42, py + 22);
        ctx.stroke();
      }
    } else if (mapId === 'jungle') {
      ctx.strokeStyle = 'rgba(22, 65, 45, 0.14)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(px + 5, py + 5, TILE_PX - 10, TILE_PX - 10);
      if (h % 4 === 0) {
        ctx.fillStyle = 'rgba(34, 197, 94, 0.25)';
        ctx.beginPath();
        ctx.arc(px + 16, py + 16, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  _drawHardWall(ctx, mapId, pal, px, py) {
    const pad = 2;
    // Drop shadow base
    drawRoundedRect(ctx, px + pad, py + pad + 4, TILE_PX - pad * 2, TILE_PX - pad * 2 - 4, 9);
    ctx.fillStyle = pal.hardSide;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Top raised face
    drawRoundedRect(ctx, px + pad, py + pad, TILE_PX - pad * 2, TILE_PX - pad * 2 - 8, 9);
    ctx.fillStyle = pal.hardTop;
    ctx.fill();
    ctx.stroke();

    // Specular highlight strip
    drawRoundedRect(ctx, px + 8, py + 7, TILE_PX - 16, 8, 4);
    ctx.fillStyle = mapId === 'glacier' ? 'rgba(255, 255, 255, 0.55)' : 'rgba(255, 255, 255, 0.24)';
    ctx.fill();

    // Theme detail accent
    if (mapId === 'volcano') {
      ctx.strokeStyle = 'rgba(255, 122, 0, 0.55)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px + 14, py + 32);
      ctx.lineTo(px + 28, py + 24);
      ctx.lineTo(px + 44, py + 34);
      ctx.stroke();
    } else if (mapId === 'jungle') {
      ctx.fillStyle = 'rgba(61, 220, 151, 0.45)';
      ctx.beginPath();
      ctx.arc(px + 14, py + 14, 4, 0, Math.PI * 2);
      ctx.arc(px + 22, py + 12, 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(22, 33, 62, 0.42)';
      ctx.beginPath();
      ctx.arc(px + 12, py + TILE_PX - 17, 2.4, 0, Math.PI * 2);
      ctx.arc(px + TILE_PX - 12, py + TILE_PX - 17, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawSoftBrick(ctx, mapId, pal, px, py) {
    const pad = 3;
    // Lower depth lip
    drawRoundedRect(ctx, px + pad, py + pad + 4, TILE_PX - pad * 2, TILE_PX - pad * 2 - 4, 8);
    ctx.fillStyle = pal.softSide;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Top face
    drawRoundedRect(ctx, px + pad, py + pad, TILE_PX - pad * 2, TILE_PX - pad * 2 - 6, 8);
    ctx.fillStyle = pal.softTop;
    ctx.fill();
    ctx.stroke();

    // Mortar / crate lines
    ctx.strokeStyle = 'rgba(22, 33, 62, 0.32)';
    ctx.lineWidth = 2;
    if (mapId === 'desert' || mapId === 'jungle') {
      // Wooden crate cross
      ctx.beginPath();
      ctx.moveTo(px + 9, py + 9);
      ctx.lineTo(px + TILE_PX - 9, py + TILE_PX - 14);
      ctx.moveTo(px + TILE_PX - 9, py + 9);
      ctx.lineTo(px + 9, py + TILE_PX - 14);
      ctx.stroke();
    } else {
      // Classic brick mortar
      ctx.beginPath();
      ctx.moveTo(px + 5, py + TILE_PX * 0.46);
      ctx.lineTo(px + TILE_PX - 5, py + TILE_PX * 0.46);
      ctx.moveTo(px + TILE_PX * 0.5, py + 5);
      ctx.lineTo(px + TILE_PX * 0.5, py + TILE_PX * 0.46);
      ctx.moveTo(px + TILE_PX * 0.28, py + TILE_PX * 0.46);
      ctx.lineTo(px + TILE_PX * 0.28, py + TILE_PX - 10);
      ctx.moveTo(px + TILE_PX * 0.72, py + TILE_PX * 0.46);
      ctx.lineTo(px + TILE_PX * 0.72, py + TILE_PX - 10);
      ctx.stroke();
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.fillRect(px + 8, py + 7, TILE_PX - 16, 5);
  }

  _drawSuddenWall(ctx, pal, px, py) {
    const pad = 2;
    drawRoundedRect(ctx, px + pad, py + pad, TILE_PX - pad * 2, TILE_PX - pad * 2, 8);
    ctx.fillStyle = pal.sudden || '#9f1239';
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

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

  _drawPowerup(ctx, pu, bob, nowMs) {
    const cx = (pu.x + 0.5) * TILE_PX;
    const cy = (pu.y + 0.5) * TILE_PX + bob;
    const r = 19;
    const meta = POWERUP_META?.[pu.type];
    const bg = meta?.hex || '#ffd23f';

    let glyph = '+1';
    if (pu.type === POWERUP_TYPES.RANGE) glyph = '🔥';
    else if (pu.type === POWERUP_TYPES.SPEED) glyph = '⚡';
    else if (pu.type === POWERUP_TYPES.SHIELD) glyph = '🛡';
    else if (pu.type === POWERUP_TYPES.KICK) glyph = '🥾';
    else if (pu.type === POWERUP_TYPES.PIERCE) glyph = '💥';

    // Soft glowing aura
    const glowR = r + 5 + (this.reducedMotion ? 0 : Math.sin(nowMs / 180) * 2.2);
    ctx.save();
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.restore();

    // Ground shadow
    ctx.fillStyle = 'rgba(22, 33, 62, 0.22)';
    ctx.beginPath();
    ctx.ellipse(cx, (pu.y + 0.85) * TILE_PX, 15, 5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Sticker badge circle
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // White inner gloss arc
    ctx.beginPath();
    ctx.arc(cx - 5, cy - 6, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.fill();

    // Glyph
    ctx.fillStyle = '#16213e';
    ctx.font = '800 16px "Baloo 2", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(glyph, cx, cy + 1);
  }

  _drawBomb(ctx, bomb, nowMs) {
    const cx = (bomb.x + 0.5) * TILE_PX;
    const cy = (bomb.y + 0.54) * TILE_PX;
    const isSliding = Boolean(bomb.vx || bomb.vy);
    const ratio = Math.max(0, Math.min(1, (bomb.fuseMs ?? BOMB_FUSE_MS) / BOMB_FUSE_MS));
    const freq = ratio < 0.3 ? 65 : 140;
    const pulse = this.reducedMotion ? 1 : 1 + Math.sin(nowMs / freq) * (ratio < 0.3 ? 0.13 : 0.06);
    const radius = 19 * pulse;

    // Speed trail when kicked & sliding!
    if (isSliding) {
      ctx.save();
      ctx.strokeStyle = 'rgba(168, 85, 247, 0.65)';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      for (let i = -1; i <= 1; i += 1) {
        const offX = bomb.vy ? i * 10 : 0;
        const offY = bomb.vx ? i * 10 : 0;
        ctx.beginPath();
        ctx.moveTo(cx - bomb.vx * 18 + offX, cy - bomb.vy * 18 + offY);
        ctx.lineTo(cx - bomb.vx * 36 + offX, cy - bomb.vy * 36 + offY);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Ground shadow
    ctx.fillStyle = 'rgba(22, 33, 62, 0.28)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 16, 17, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Bomb body (pierce bombs glow crimson-rimmed!)
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    const flash = ratio < 0.25 && Math.floor(nowMs / 80) % 2 === 0;
    ctx.fillStyle = flash ? '#dc2626' : bomb.pierce ? '#450a0a' : '#1e293b';
    ctx.fill();
    ctx.lineWidth = bomb.pierce ? 3.6 : 3;
    ctx.strokeStyle = bomb.pierce ? '#f43f5e' : '#16213e';
    ctx.stroke();

    // Pierce core star badge
    if (bomb.pierce) {
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.arc(cx, cy + 1, 5.5, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.beginPath();
      ctx.arc(cx - 6, cy - 6, 4.5, 0, Math.PI * 2);
      ctx.fill();
    }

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
    ctx.arc(sparkX, sparkY, 4.5 + (this.reducedMotion ? 0 : Math.sin(nowMs / 45) * 1.5), 0, Math.PI * 2);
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

    // Outer beam (pierce explosions have fiery crimson-magenta outer aura)
    drawRoundedRect(ctx, px + 3, py + 3, TILE_PX - 6, TILE_PX - 6, 12);
    ctx.fillStyle = exp.pierce ? '#e11d48' : '#ff5a1f';
    ctx.fill();

    // Inner gold flame
    drawRoundedRect(ctx, px + 10, py + 10, TILE_PX - 20, TILE_PX - 20, 9);
    ctx.fillStyle = '#ffd23f';
    ctx.fill();

    // Hot white core
    drawRoundedRect(ctx, px + 18, py + 18, TILE_PX - 36, TILE_PX - 36, 6);
    ctx.fillStyle = '#fffbeb';
    ctx.fill();

    ctx.restore();
  }

  _drawPlayer(ctx, p, isMe, nowMs, inCountdown = false) {
    const cx = (p.x + 0.5) * TILE_PX;
    const cy = (p.y + 0.5) * TILE_PX;
    const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];

    // Game-feel walk cycle: subtle squash-and-stretch, bouncy stride & tiny dust puffs (visual only)
    if (!this._playerAnim) this._playerAnim = new Map();
    let anim = this._playerAnim.get(p.id);
    if (!anim) {
      anim = {
        lastX: p.x,
        lastY: p.y,
        lastTime: nowMs,
        lastMovedAt: -9999,
        walkPhase: 0,
        moveBlend: 0,
        dustAccum: 0,
      };
      this._playerAnim.set(p.id, anim);
    }
    const dtSec = Math.min(0.05, Math.max(0.001, (nowMs - anim.lastTime) / 1000));
    anim.lastTime = nowMs;

    const moved = Math.hypot(p.x - anim.lastX, p.y - anim.lastY);
    anim.lastX = p.x;
    anim.lastY = p.y;
    const movedThisFrame = moved > 0.002 && moved < 1.2;
    if (movedThisFrame) {
      anim.lastMovedAt = nowMs;
      anim.walkPhase += moved * 12.5;
      anim.dustAccum += moved;
      if (!this.reducedMotion && anim.dustAccum >= 0.65 && this.particles.length < 70) {
        anim.dustAccum = 0;
        this.particles.push({
          x: cx + (Math.random() - 0.5) * 10,
          y: cy + 16,
          vx: (Math.random() - 0.5) * 24,
          vy: -12 - Math.random() * 14,
          size: 4 + Math.random() * 3,
          rot: Math.random() * Math.PI,
          vrot: (Math.random() - 0.5) * 4,
          color: 'rgba(255, 255, 255, 0.75)',
          life: 220,
          maxLife: 220,
        });
      }
    }
    // 85ms grace window bridges decoupled Host 60Hz setInterval vs 60/120/144Hz rAF frames
    const isWalking = nowMs - anim.lastMovedAt < 85;
    if (isWalking) {
      anim.moveBlend = Math.min(1, anim.moveBlend + dtSec * 14);
    } else {
      anim.moveBlend = Math.max(0, anim.moveBlend - dtSec * 11);
    }

    const bobY = this.reducedMotion ? 0 : -Math.abs(Math.sin(anim.walkPhase)) * 3.2 * anim.moveBlend;
    const stride = this.reducedMotion ? 0 : Math.sin(anim.walkPhase * 2) * 0.055 * anim.moveBlend;
    const scaleX = 1 + (p.dir === 'left' || p.dir === 'right' ? 0.04 * anim.moveBlend : 0) - stride;
    const scaleY = 1 + (p.dir === 'up' || p.dir === 'down' ? 0.04 * anim.moveBlend : 0) + stride;

    ctx.save();

    // Invulnerability blink after shield break
    if (p.invulnMs > 0 && Math.floor(nowMs / 75) % 2 === 0) {
      ctx.globalAlpha = 0.42;
    }

    // Ground shadow (subtly shrinks on bounce peak)
    const shadowScale = 1 - Math.abs(bobY) * 0.04;
    ctx.fillStyle = 'rgba(22, 33, 62, 0.24)';
    ctx.beginPath();
    ctx.ellipse(cx, cy + 18, 16 * shadowScale, 6 * shadowScale, 0, 0, Math.PI * 2);
    ctx.fill();

    // Local player gold indicator ring (fits strictly inside 60x60 tile block)
    if (isMe) {
      ctx.beginPath();
      ctx.arc(cx, cy + 1, 22.5 + (this.reducedMotion ? 0 : Math.sin(nowMs / 260) * 1.2), 0, Math.PI * 2);
      ctx.strokeStyle = '#ffd23f';
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Apply lively bounce + squash-and-stretch to character body
    ctx.save();
    ctx.translate(cx, cy + bobY);
    ctx.scale(scaleX, scaleY);

    // Character body (fits strictly inside 60x60 tile block without clipping neighbor walls)
    ctx.beginPath();
    ctx.arc(0, 0, 19, 0, Math.PI * 2);
    ctx.fillStyle = colorInfo.hex;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Visor face plate oriented by p.dir
    let ox = 0;
    let oy = 2;
    if (p.dir === 'up') oy = -4.5;
    else if (p.dir === 'down') oy = 4.5;
    else if (p.dir === 'left') ox = -4.5;
    else if (p.dir === 'right') ox = 4.5;

    drawRoundedRect(ctx, -10.5 + ox, -5.5 + oy, 21, 11, 5.5);
    ctx.fillStyle = '#fff7ed';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#16213e';
    ctx.stroke();

    // Eyes
    ctx.fillStyle = '#16213e';
    ctx.beginPath();
    ctx.arc(-3.8 + ox * 1.12, oy, 2.2, 0, Math.PI * 2);
    ctx.arc(3.8 + ox * 1.12, oy, 2.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Energy Shield Aura Bubble when p.hasShield === true
    if (p.hasShield) {
      const shieldR = 23.8 + (this.reducedMotion ? 0 : Math.sin(nowMs / 190) * 1.4);
      ctx.beginPath();
      ctx.arc(cx, cy + bobY * 0.5, shieldR, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(56, 189, 248, 0.22)';
      ctx.fill();
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = '#38bdf8';
      ctx.stroke();
    }

    // Compact name pill above head
    const shortName = String(p.name || '').slice(0, 10);
    ctx.font = '800 11px "Nunito", sans-serif';
    const tw = Math.min(74, ctx.measureText(shortName).width + 10);
    const pillY = cy - 36 + bobY * 0.6;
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

    // Clear "BẠN ↓" spawn locator during 3-2-1 countdown
    if (isMe && inCountdown) {
      const bounce = this.reducedMotion ? 0 : Math.sin(nowMs / 130) * 4;
      const tipY = pillY - 12 + bounce;
      ctx.font = '800 13px "Baloo 2", sans-serif';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#16213e';
      ctx.strokeText('BẠN ↓', cx, tipY);
      ctx.fillStyle = '#ffd23f';
      ctx.fillText('BẠN ↓', cx, tipY);
    }

    ctx.restore();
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
