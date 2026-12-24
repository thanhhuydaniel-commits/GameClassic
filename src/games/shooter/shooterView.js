import { COLOR_BY_ID, PLAYER_COLORS, TARGET_TYPES } from './shooterConstants.js';

function createTargetMarkup(type, points) {
  if (type === 'bomb') {
    return `
      <svg class="target-svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
        <circle cx="32" cy="36" r="21" fill="#1e293b" stroke="#16213e" stroke-width="3.5" />
        <circle cx="25" cy="29" r="5" fill="rgba(255,255,255,0.22)" />
        <rect x="27" y="12" width="10" height="7" rx="2" fill="#475569" stroke="#16213e" stroke-width="2.5" />
        <path d="M32 12c2-5 7-7 12-5" stroke="#ff7a00" stroke-width="3" stroke-linecap="round" />
        <circle cx="46" cy="8" r="4.5" fill="#ffd23f" stroke="#ef4444" stroke-width="2" />
        <path d="M24 31l16 12M40 31L24 43" stroke="#ff5c8a" stroke-width="3.2" stroke-linecap="round" />
      </svg>
      <span class="target-points target-points--bomb">${points}</span>
    `;
  }

  const palettes = {
    bronze: { outer: '#d97706', mid: '#fff7ed', core: '#b45309' },
    silver: { outer: '#64748b', mid: '#f8fafc', core: '#334155' },
    gold: { outer: '#eab308', mid: '#fefce8', core: '#ca8a04' },
  };
  const p = palettes[type] || palettes.bronze;

  return `
    <svg class="target-svg" viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <circle cx="32" cy="32" r="28" fill="${p.outer}" stroke="#16213e" stroke-width="3.5" />
      <circle cx="32" cy="32" r="19" fill="${p.mid}" stroke="#16213e" stroke-width="2.2" />
      <circle cx="32" cy="32" r="10" fill="${p.core}" stroke="#16213e" stroke-width="2" />
      <circle cx="32" cy="32" r="3.5" fill="#ffffff" />
    </svg>
    <span class="target-points target-points--${type}">+${points}</span>
  `;
}

function createCrownSvg() {
  return `
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4L3 18z" fill="#ffd23f" stroke="#16213e" stroke-width="2.2" stroke-linejoin="round" />
    </svg>
  `;
}

function formatReticleName(rawName) {
  const words = String(rawName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return words.slice(0, 3).join(' ');
}

/**
 * ShooterView — Manages Setup Screen, Online Waiting Room, Shooting Arena, and Podium Leaderboard.
 */
export class ShooterView {
  constructor() {
    // 3 screens inside #shooter-view
    this.setupScreenEl = document.getElementById('shooter-setup-screen');
    this.playScreenEl = document.getElementById('shooter-play-screen');
    this.resultScreenEl = document.getElementById('shooter-result-screen');

    // Mode tabs (Bot & Online ONLY)
    this.modeBotBtn = document.getElementById('shooter-mode-bot-btn');
    this.modeOnlineBtn = document.getElementById('shooter-mode-online-btn');

    // Shared setup controls
    this.nicknameInput = document.getElementById('shooter-nickname-input');
    this.colorPaletteEl = document.getElementById('shooter-color-palette');
    this.durationBtns = Array.from(document.querySelectorAll('.shooter-duration-btn'));
    this.setBtns = Array.from(document.querySelectorAll('.shooter-set-btn'));

    // Bot-specific setup
    this.botOptionsEl = document.getElementById('shooter-bot-options');
    this.botCountBtns = Array.from(document.querySelectorAll('.shooter-bot-count-btn'));
    this.botDiffBtns = Array.from(document.querySelectorAll('.shooter-bot-diff-btn'));
    this.startBotBtn = document.getElementById('shooter-start-bot-btn');

    // Online-specific setup & waiting room
    this.onlineOptionsEl = document.getElementById('shooter-online-options');
    this.firebaseNoticeEl = document.getElementById('shooter-firebase-notice');
    this.onlineJoinBoxEl = document.getElementById('shooter-online-join-box');
    this.createRoomBtn = document.getElementById('shooter-create-room-btn');
    this.joinForm = document.getElementById('shooter-join-form');
    this.roomCodeInput = document.getElementById('shooter-room-code-input');
    this.joinRoomBtn = document.getElementById('shooter-join-room-btn');

    this.waitingLobbyEl = document.getElementById('shooter-waiting-lobby');
    this.activeRoomCodeEl = document.getElementById('shooter-active-room-code');
    this.roomCountBadgeEl = document.getElementById('shooter-room-count-badge');
    this.copyInviteBtn = document.getElementById('shooter-copy-invite-btn');
    this.waitingConfigSummaryEl = document.getElementById('shooter-waiting-config-summary');
    this.waitingColorPaletteEl = document.getElementById('shooter-waiting-color-palette');
    this.waitingPlayersListEl = document.getElementById('shooter-waiting-players');
    this.onlineReadyBtn = document.getElementById('shooter-online-ready-btn');
    this.onlineStartBtn = document.getElementById('shooter-online-start-btn');
    this.onlineWaitHostMsgEl = document.getElementById('shooter-wait-host-msg');
    this.leaveRoomBtn = document.getElementById('shooter-leave-room-btn');
    this.feedbackMsgEl = document.getElementById('shooter-feedback-msg');

    // Play Arena elements
    this.setBadgeEl = document.getElementById('shooter-set-badge');
    this.netBadgeEl = document.getElementById('shooter-net-badge');
    this.timerEl = document.getElementById('shooter-timer');
    this.arenaStageEl = document.getElementById('shooter-arena-stage');
    this.arenaOverlayEl = document.getElementById('shooter-arena-overlay');
    this.arenaOverlayTitleEl = document.getElementById('shooter-overlay-title');
    this.arenaOverlaySubEl = document.getElementById('shooter-overlay-sub');
    this.liveScoresEl = document.getElementById('shooter-live-scores');
    this.exitPlayBtn = document.getElementById('shooter-exit-play-btn');

    // Result / Podium elements
    this.championBannerEl = document.getElementById('shooter-champion-banner');
    this.leaderboardListEl = document.getElementById('shooter-leaderboard-list');
    this.rematchBtn = document.getElementById('shooter-rematch-btn');
    this.rematchStatusEl = document.getElementById('shooter-rematch-status');
    this.exitResultBtn = document.getElementById('shooter-exit-result-btn');

    this.targetElements = new Map();
    this.cursorElements = new Map();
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

  onTargetClick(handler) {
    this.arenaStageEl.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const targetBtn = event.target.closest('.shooter-target');
      if (!targetBtn) return;
      event.preventDefault();
      handler(targetBtn.dataset.id);
    });
  }

  onArenaPointer({ onMove, onLeave, onShootPulse }) {
    const getPercentCoords = (event) => {
      const rect = this.arenaStageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const x = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
      const y = Math.max(0, Math.min(100, ((event.clientY - rect.top) / rect.height) * 100));
      return { x, y };
    };

    this.arenaStageEl.addEventListener('pointermove', (event) => {
      const coords = getPercentCoords(event);
      if (coords && onMove) onMove(coords);
    });

    this.arenaStageEl.addEventListener('pointerleave', () => {
      if (onLeave) onLeave();
    });

    this.arenaStageEl.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 && event.pointerType === 'mouse') return;
      const coords = getPercentCoords(event);
      if (coords && onMove) onMove(coords);
      if (onShootPulse) onShootPulse();
    });
  }

  updatePlayerCursor({ id, name, colorHex, x, y, active, isMe = false }) {
    if (!active) {
      this.removePlayerCursor(id);
      return;
    }

    let el = this.cursorElements.get(id);
    if (!el) {
      el = document.createElement('div');
      el.className = `shooter-reticle${isMe ? ' shooter-reticle--me' : ''}`;
      el.dataset.playerId = id;
      el.setAttribute('aria-hidden', 'true');
      el.innerHTML = `
        <svg class="reticle-svg" viewBox="0 0 36 36" fill="none">
          <circle cx="18" cy="18" r="13" stroke="currentColor" stroke-width="2.6" />
          <path d="M18 2v6M18 28v6M2 18h6M28 18h6" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
          <circle cx="18" cy="18" r="2.4" fill="currentColor" />
        </svg>
        <span class="reticle-name"></span>
      `;
      this.arenaStageEl.appendChild(el);
      this.cursorElements.set(id, el);
    }

    el.style.left = `${x}%`;
    el.style.top = `${y}%`;
    el.style.setProperty('--reticle-color', colorHex);
    const nameEl = el.querySelector('.reticle-name');
    const shortName = formatReticleName(name);
    if (nameEl && nameEl.textContent !== shortName) {
      nameEl.textContent = shortName;
    }
  }

  pulseReticle(id) {
    const el = this.cursorElements.get(id);
    if (!el) return;
    el.classList.remove('is-firing');
    void el.offsetWidth;
    el.classList.add('is-firing');
  }

  removePlayerCursor(id) {
    const el = this.cursorElements.get(id);
    if (el) {
      el.remove();
      this.cursorElements.delete(id);
    }
  }

  clearAllCursors() {
    this.cursorElements.forEach((el) => el.remove());
    this.cursorElements.clear();
  }

  /**
   * Show 'setup' | 'play' | 'result'. Locks desktop viewport during 'play'.
   */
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
        // Hide colors already taken by other players in the room!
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
    this.roomCountBadgeEl.textContent = `${playerList.length}/6 người`;
    this.waitingConfigSummaryEl.textContent = `${config?.totalSets || 3} set · ${config?.duration || 30}s / set`;

    // Hide colors already claimed by OTHER players in this room
    const myColor = players?.[myUid]?.color || '';
    const takenByOthers = new Set(
      Object.entries(usedColors || {})
        .filter(([, ownerUid]) => ownerUid !== myUid)
        .map(([cid]) => cid)
    );
    this.updateColorPalette(myColor, takenByOthers);

    // Render 2–6 player roster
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

  updateHud({ currentSet, totalSets, timeLeftSec }) {
    this.setBadgeEl.textContent = `Set ${currentSet}/${totalSets}`;
    this.timerEl.textContent = `${Math.max(0, Math.ceil(timeLeftSec))}s`;
    this.timerEl.classList.toggle('shooter-timer--urgent', timeLeftSec <= 5 && timeLeftSec > 0);
  }

  updateNetworkBadge(status, visible = true) {
    if (!this.netBadgeEl) return;
    if (!visible || !status) {
      this.netBadgeEl.hidden = true;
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

    this.netBadgeEl.hidden = false;
    this.netBadgeEl.textContent = label;
    this.netBadgeEl.className = `net-badge net-badge--${mode}`;
  }

  renderLiveScores(rankedPlayers, myId) {
    this.liveScoresEl.innerHTML = '';
    rankedPlayers.forEach((p, idx) => {
      const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
      const row = document.createElement('div');
      row.className = `live-score-row${p.id === myId ? ' is-me' : ''}`;
      row.innerHTML = `
        <span class="live-rank">#${idx + 1}</span>
        <span class="player-color-dot" style="background:${colorInfo.hex}" aria-hidden="true"></span>
        <span class="live-name">${this._escape(p.name)}</span>
        <strong class="live-pts">${p.score}</strong>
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

  clearArenaTargets() {
    this.targetElements.forEach((el) => el.remove());
    this.targetElements.clear();
    this.arenaStageEl.querySelectorAll('.shooter-popup, .shooter-burst').forEach((el) => el.remove());
  }

  renderTarget(target) {
    if (this.targetElements.has(target.id)) return;
    const spec = TARGET_TYPES[target.type] || TARGET_TYPES.bronze;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `shooter-target shooter-target--${target.type}`;
    btn.dataset.id = target.id;
    btn.style.left = `${target.x}%`;
    btn.style.top = `${target.y}%`;
    btn.style.setProperty('--target-size', `${spec.sizePx}px`);
    btn.setAttribute('aria-label', `${spec.label} ${target.points > 0 ? `+${target.points}` : target.points} điểm`);
    btn.innerHTML = createTargetMarkup(target.type, target.points);
    this.arenaStageEl.appendChild(btn);
    this.targetElements.set(target.id, btn);
  }

  removeTargetElement(targetId) {
    const el = this.targetElements.get(targetId);
    if (el) {
      el.remove();
      this.targetElements.delete(targetId);
    }
  }

  spawnHitEffect({ x, y, points, colorHex, isBomb }) {
    const popup = document.createElement('span');
    popup.className = `shooter-popup${isBomb ? ' shooter-popup--bomb' : ''}`;
    popup.style.left = `${x}%`;
    popup.style.top = `${y}%`;
    popup.style.setProperty('--popup-color', isBomb ? '#ef4444' : colorHex);
    popup.textContent = points > 0 ? `+${points}` : String(points);
    this.arenaStageEl.appendChild(popup);
    setTimeout(() => popup.remove(), 650);

    const burst = document.createElement('span');
    burst.className = 'shooter-burst';
    burst.style.left = `${x}%`;
    burst.style.top = `${y}%`;
    burst.style.setProperty('--burst-color', isBomb ? '#ef4444' : colorHex);
    this.arenaStageEl.appendChild(burst);
    setTimeout(() => burst.remove(), 360);

    if (isBomb) {
      this.arenaStageEl.classList.remove('is-shaking');
      void this.arenaStageEl.offsetWidth;
      this.arenaStageEl.classList.add('is-shaking');
      setTimeout(() => this.arenaStageEl.classList.remove('is-shaking'), 300);
    }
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
        <span class="champion-score">${top1.score} điểm</span>
      `;
    }

    this.leaderboardListEl.innerHTML = '';
    rankedPlayers.forEach((p, idx) => {
      const rank = idx + 1;
      const colorInfo = COLOR_BY_ID[p.color] || PLAYER_COLORS[0];
      // ONLY Top 1, 2, 3 get special rank colors; Top 4, 5, 6 stay plain neutral!
      const rankClass = rank <= 3 ? ` podium-row--rank-${rank}` : '';
      const rankLabel = rank === 1 ? 'TOP 1' : rank === 2 ? 'TOP 2' : rank === 3 ? 'TOP 3' : `#${rank}`;

      const row = document.createElement('div');
      row.className = `podium-row${rankClass}`;
      row.innerHTML = `
        <span class="podium-rank">${rankLabel}</span>
        <span class="player-color-dot" style="background:${colorInfo.hex}" aria-hidden="true"></span>
        <span class="podium-name">${this._escape(p.name)}</span>
        <strong class="podium-score">${p.score} đ</strong>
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

    // Online unanimous N/N rematch counter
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
