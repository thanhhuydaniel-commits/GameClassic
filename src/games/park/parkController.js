import { PLAYER_COLORS } from './parkConstants.js';
import { ParkModel } from './parkModel.js';
import { ParkView } from './parkView.js';
import { ParkRoomService, normalizeRoomCode, sanitizePlayerName } from './parkRoomService.js';
import { sound } from '../../core/sound.js';

const NICKNAME_STORAGE_KEY = 'gameclassic_nickname';
const FIXED_SIM_DT_MS = 1000 / 60; // 60Hz fixed-timestep Host simulation
const MAX_SIM_FRAME_DT_MS = 100;
const MAX_SIM_STEPS_PER_TICK = 4;
const P2P_BROADCAST_INTERVAL_MS = 22; // ~45Hz P2P broadcast

/**
 * ParkController — Manages Bui Park Local (2p) & Online (2-6p Host-Authoritative P2P) flows.
 */
export class ParkController {
  constructor({ onToast }) {
    this.model = new ParkModel();
    this.view = new ParkView();
    this.roomService = new ParkRoomService();
    this.onToast = onToast || (() => {});

    this.mode = 'local'; // 'local' | 'online'
    this.screen = 'setup'; // 'setup' | 'play' | 'result'
    this.startLevel = 0;
    this.selectedColor = PLAYER_COLORS[0].id;

    // Input state
    this.keys = new Set();
    this.touchInput = { left: false, right: false, jump: false };
    this.localResetSeq = 0;

    // Loops
    this.rafId = null;
    this.hostSimTimerId = null;
    this.hostLastSimTime = 0;
    this.hostSimAccumulator = 0;
    this.lastRenderTime = 0;

    // Online state
    this.onlineRoomData = null;
    this.remoteInputs = {};
    this.lastAppliedResetSeq = new Map();
    this.lastSnapshotPushAt = 0;
    this.lastSentInputSig = '';
    this.lastSentInputAt = 0;
    this.lastOnlineMatchSeq = 0;
    this.rematchTriggered = false;
    this.lastAcceptedTickSeq = -1;
    this.guestRenderState = null;
    this._prevOverlayStatus = null;

    this._loadSavedNickname();
    this._bindEvents();
    this._syncSetupUI();
  }

  _loadSavedNickname() {
    try {
      const saved = localStorage.getItem(NICKNAME_STORAGE_KEY) || '';
      if (saved) this.view.nicknameInput.value = saved;
    } catch {
      // Ignore storage restrictions
    }
  }

  _saveNickname(raw) {
    const clean = sanitizePlayerName(raw, '');
    if (!clean) return;
    try {
      localStorage.setItem(NICKNAME_STORAGE_KEY, clean);
    } catch {
      // Ignore
    }
  }

  _bindEvents() {
    this.view.modeLocalBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('local');
    });
    this.view.modeOnlineBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.setMode('online');
    });

    this.view.onColorSelect((colorId, scope) => {
      sound.playUiTap();
      this._handleColorSelect(colorId, scope);
    });

    this.view.onLevelPick((levelIndex) => {
      sound.playUiTap();
      this.startLevel = levelIndex;
      this._syncSetupUI();
      if (this.roomService.activeRoomCode && this.roomService.isHost) {
        this.roomService.updateConfig({ startLevel: this.startLevel }).catch(() => {});
      }
    });

    this.view.startLocalBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._startLocalMatch();
    });

    // Online room buttons
    this.view.createRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleCreateRoom();
    });
    this.view.joinForm.addEventListener('submit', (e) => {
      e.preventDefault();
      sound.playUiTap();
      this._handleJoinRoom(this.view.roomCodeInput.value);
    });
    this.view.copyInviteBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._copyInviteLink();
    });
    this.view.onlineReadyBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleToggleReady();
    });
    this.view.onlineStartBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleHostStartOnlineMatch();
    });
    this.view.leaveRoomBtn.addEventListener('click', () => {
      sound.playUiTap();
      this.leaveOnlineRoom(false);
    });

    // Play HUD controls
    this.view.levelSelect.addEventListener('change', () => {
      const nextIdx = Number(this.view.levelSelect.value) || 0;
      if (this.mode === 'local' || (this.mode === 'online' && this.roomService.isHost)) {
        sound.playUiTap();
        this.model.loadLevel(nextIdx);
        if (this.mode === 'online' && this.roomService.isHost) {
          this._pushSnapshotNow(true);
        }
      }
    });

    this.view.resetBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._triggerReset();
    });

    this.view.exitPlayBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._exitToSetup();
    });

    // Result screen controls
    this.view.rematchBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._handleRematchClick();
    });
    this.view.exitResultBtn.addEventListener('click', () => {
      sound.playUiTap();
      this._exitToSetup();
    });

    // Keyboard controls
    window.addEventListener('keydown', (e) => this._onKeyDown(e));
    window.addEventListener('keyup', (e) => this._onKeyUp(e));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.touchInput = { left: false, right: false, jump: false };
    });

    // Mobile touch buttons
    this._bindHoldTouch(this.view.touchLeftBtn, 'left');
    this._bindHoldTouch(this.view.touchRightBtn, 'right');
    this._bindHoldTouch(this.view.touchJumpBtn, 'jump');
    this.view.touchResetBtn?.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      sound.playUiTap();
      this._triggerReset();
    });
  }

  _bindHoldTouch(btn, key) {
    if (!btn) return;
    const setDown = (down) => {
      this.touchInput[key] = down;
      btn.classList.toggle('is-pressed', down);
    };
    btn.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      setDown(true);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((ev) => {
      btn.addEventListener(ev, () => setDown(false));
    });
  }

  openSetupScreen() {
    this._stopLoops();
    this.screen = 'setup';
    this.view.showScreen('setup');
    this._syncSetupUI();
  }

  setMode(mode) {
    if (this.mode === mode) return;
    if (this.roomService.activeRoomCode) {
      this.leaveOnlineRoom(true);
    }
    this.mode = mode;
    this.view.setFeedback('');
    this._syncSetupUI();
  }

  _syncSetupUI() {
    this.view.setModeUI(this.mode);
    const inRoomAsGuest = Boolean(this.roomService.activeRoomCode && !this.roomService.isHost);
    this.view.renderLevelPicker(this.startLevel, inRoomAsGuest);
    this.view.renderColorPalette(this.view.colorPalette, this.selectedColor);
    this.view.setFirebaseAvailability(this.roomService.isAvailable());
  }

  async _handleColorSelect(colorId, scope) {
    this.selectedColor = colorId;
    if (scope === 'waiting' && this.roomService.activeRoomCode) {
      try {
        await this.roomService.changeColor(colorId);
      } catch (err) {
        this.view.setFeedback(err?.message || 'Màu này đã có người chọn.', true);
      }
      return;
    }
    this.view.renderColorPalette(this.view.colorPalette, this.selectedColor);
  }

  // ==================== LOCAL 2-PLAYER MODE ====================
  _startLocalMatch() {
    this._stopLoops();
    this.keys.clear();
    this.touchInput = { left: false, right: false, jump: false };
    this._prevOverlayStatus = null;

    this.model.initMatch({
      players: [
        { id: 'p1', name: 'P1', color: PLAYER_COLORS[0].id },
        { id: 'p2', name: 'P2', color: PLAYER_COLORS[1].id },
      ],
      startLevel: this.startLevel,
    });

    this.screen = 'play';
    this.view.showScreen('play');
    this.view.renderNetBadge(null);
    this.view.hideOverlay();
    this._startSimulationAndRenderLoops();
  }

  // ==================== ONLINE 2-6P MODE ====================
  async joinRoomFromUrl(rawCode) {
    this.setMode('online');
    const code = normalizeRoomCode(rawCode);
    if (!code) return;
    this.view.roomCodeInput.value = code;
    await this._handleJoinRoom(code);
  }

  async _handleCreateRoom() {
    if (!this.roomService.isAvailable()) {
      this.view.setFeedback('Chưa cấu hình Firebase để chơi Online.', true);
      return;
    }
    const playerName = sanitizePlayerName(this.view.nicknameInput.value, 'Chủ phòng');
    this._saveNickname(playerName);
    this.view.setFeedback('');
    try {
      const res = await this.roomService.createRoom({
        playerName,
        colorId: this.selectedColor,
        startLevel: this.startLevel,
      });
      this.selectedColor = res.colorId;
      this._subscribeActiveRoom(res.roomCode);
      this.onToast(`Đã tạo phòng ${res.roomCode}`);
    } catch (err) {
      this.view.setFeedback(err?.message || 'Không thể tạo phòng.', true);
    }
  }

  async _handleJoinRoom(rawCode) {
    if (!this.roomService.isAvailable()) {
      this.view.setFeedback('Chưa cấu hình Firebase để chơi Online.', true);
      return;
    }
    const code = normalizeRoomCode(rawCode);
    if (code.length < 4) {
      this.view.setFeedback('Nhập mã phòng 5 ký tự để vào.', true);
      return;
    }
    const playerName = sanitizePlayerName(this.view.nicknameInput.value, 'Đồng đội');
    this._saveNickname(playerName);
    this.view.setFeedback('');
    try {
      const res = await this.roomService.joinRoom(code, {
        playerName,
        preferredColorId: this.selectedColor,
      });
      this.selectedColor = res.colorId;
      this._subscribeActiveRoom(res.roomCode);
      this.onToast(`Đã vào phòng ${res.roomCode}`);
    } catch (err) {
      this.view.setFeedback(err?.message || 'Không thể vào phòng.', true);
    }
  }

  _subscribeActiveRoom(roomCode) {
    this.remoteInputs = {};
    this.lastAppliedResetSeq.clear();
    this.lastAcceptedTickSeq = -1;
    this.guestRenderState = null;

    this.roomService.subscribeRoom(roomCode, {
      onRoomUpdate: (roomData) => this._onOnlineRoomUpdate(roomData),
      onInputsUpdate: (inputs) => {
        this.remoteInputs = inputs || {};
      },
      onStateUpdate: (snapshot) => this._onGuestSnapshot(snapshot),
      onRoomDeleted: () => {
        this.onToast('Phòng đã đóng.');
        this.leaveOnlineRoom(true);
      },
      onNetworkStatusChange: (status) => {
        if (this.screen === 'play' && this.mode === 'online') {
          this.view.renderNetBadge(status);
        }
      },
    });
  }

  _onOnlineRoomUpdate(roomData) {
    if (!roomData) return;
    this.onlineRoomData = roomData;
    const myUid = this.roomService.myUid;
    const isHost = roomData.hostUid === myUid;

    if (typeof roomData.config?.startLevel === 'number' && !isHost) {
      this.startLevel = roomData.config.startLevel;
      this.view.renderLevelPicker(this.startLevel, true);
    }

    if (roomData.status === 'waiting') {
      if (this.screen !== 'setup') {
        this._stopLoops();
        this.screen = 'setup';
        this.view.showScreen('setup');
      }
      this.view.renderWaitingRoom({
        roomCode: this.roomService.activeRoomCode,
        roomData,
        localUid: myUid,
        isHost,
      });
      return;
    }

    if (roomData.status === 'playing') {
      const matchSeq = Number(roomData.matchSeq) || 1;
      if (this.screen !== 'play' || matchSeq !== this.lastOnlineMatchSeq) {
        this.lastOnlineMatchSeq = matchSeq;
        this.rematchTriggered = false;
        this.lastAcceptedTickSeq = -1;
        this.guestRenderState = null;
        this._prevOverlayStatus = null;

        if (!isHost && roomData.state) {
          this.model.applySnapshot(roomData.state);
        }

        this.screen = 'play';
        this.view.showScreen('play');
        this.view.renderNetBadge(this.roomService.getNetworkStatus());
        this.view.hideOverlay();
        this._startSimulationAndRenderLoops();
      }
      return;
    }

    if (roomData.status === 'finished') {
      const playersMap = roomData.players || {};
      const players = Object.keys(playersMap);
      const votes = Object.values(playersMap).filter((p) => Boolean(p?.rematch)).length;
      const myVoted = Boolean(playersMap[myUid]?.rematch);
      if (this.screen !== 'result') {
        this._stopLoops();
        this.screen = 'result';
        this.view.showScreen('result');
      }
      this.view.renderResult(this.model.getState(), {
        isOnline: true,
        rematchVotes: votes,
        totalPlayers: players.length,
        myVoted,
      });

      if (isHost && players.length >= 2 && votes >= players.length && !this.rematchTriggered) {
        this.rematchTriggered = true;
        this._hostStartRematch(players, (Number(roomData.matchSeq) || 1) + 1);
      }
    }
  }

  async _handleToggleReady() {
    const me = this.onlineRoomData?.players?.[this.roomService.myUid];
    if (!me) return;
    try {
      await this.roomService.setReady(!me.ready);
    } catch (err) {
      this.view.setFeedback(err?.message || 'Không thể cập nhật trạng thái.', true);
    }
  }

  async _handleHostStartOnlineMatch() {
    if (!this.onlineRoomData || !this.roomService.isHost) return;
    const players = Object.entries(this.onlineRoomData.players || {})
      .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0))
      .map(([uid, p]) => ({ id: uid, name: p.name, color: p.color }));

    if (players.length < 2) {
      this.view.setFeedback('Cần tối thiểu 2 người để bắt đầu.', true);
      return;
    }

    this.model.initMatch({ players, startLevel: this.startLevel });
    const initialSnapshot = this.model.exportSnapshot();
    try {
      await this.roomService.startMatch({ initialSnapshot });
    } catch (err) {
      this.view.setFeedback(err?.message || 'Không thể bắt đầu trận.', true);
    }
  }

  async _hostStartRematch(playerUids, nextMatchSeq) {
    const players = Object.entries(this.onlineRoomData?.players || {})
      .sort((a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0))
      .map(([uid, p]) => ({ id: uid, name: p.name, color: p.color }));

    this.model.initMatch({ players, startLevel: 0 });
    const initialSnapshot = this.model.exportSnapshot();
    try {
      await this.roomService.startRematch({
        matchSeq: nextMatchSeq,
        initialSnapshot,
        playerUids,
      });
    } catch {
      this.rematchTriggered = false;
    }
  }

  async _copyInviteLink() {
    const code = this.roomService.activeRoomCode;
    if (!code) return;
    const url = `${window.location.origin}${window.location.pathname}?game=park&room=${code}`;
    try {
      await navigator.clipboard.writeText(url);
      this.onToast('Đã copy link mời Bui Park!');
    } catch {
      this.onToast(`Mã phòng: ${code}`);
    }
  }

  leaveOnlineRoom(silent = false) {
    this._stopLoops();
    const hadRoom = Boolean(this.roomService.activeRoomCode);
    this.roomService.leaveRoom().catch(() => {});
    this.onlineRoomData = null;
    this.remoteInputs = {};
    this.lastAppliedResetSeq.clear();
    this.view.renderWaitingRoom({ roomCode: null, roomData: null });
    this._syncSetupUI();
    if (hadRoom && !silent) {
      this.onToast('Đã rời phòng Bui Park.');
    }
  }

  // ==================== SIMULATION & RENDER LOOPS ====================
  _startSimulationAndRenderLoops() {
    this._stopLoops();
    const isHostOrLocal = this.mode === 'local' || this.roomService.isHost;

    if (isHostOrLocal) {
      this.hostLastSimTime = performance.now();
      this.hostSimAccumulator = 0;
      // Background-tab fallback ONLY; when tab is visible, rAF drives simulation in lockstep (zero judder!)
      this.hostSimTimerId = window.setInterval(() => {
        if (document.visibilityState === 'hidden') {
          this._hostSimTick();
        }
      }, 50);
    }

    this.lastRenderTime = performance.now();
    const renderFrame = (now) => {
      if (this.screen !== 'play') return;
      const dtMs = Math.min(50, Math.max(1, now - this.lastRenderTime));
      this.lastRenderTime = now;

      if (this.mode === 'online' && !this.roomService.isHost) {
        this._sendGuestInputIfChanged();
        const renderState = this._stepGuestInterpolation(dtMs);
        this.view.renderCanvas(renderState, now);
        this.view.updateHud(renderState, { canSwitchLevel: false, isOnline: true });
        this._syncOverlayFromState(renderState);
      } else {
        this._hostSimTick(now);
        if (this.screen !== 'play') return;
        const state = this.model.getState();
        this.view.renderCanvas(state, now);
        this.view.updateHud(state, {
          canSwitchLevel: true,
          isOnline: this.mode === 'online',
        });
        this._syncOverlayFromState(state);
      }

      this.rafId = window.requestAnimationFrame(renderFrame);
    };
    this.rafId = window.requestAnimationFrame(renderFrame);
  }

  _stopLoops() {
    if (this.hostSimTimerId) {
      clearInterval(this.hostSimTimerId);
      this.hostSimTimerId = null;
    }
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  _hostSimTick(now = performance.now()) {
    if (this.screen !== 'play') return;
    const elapsed = Math.min(MAX_SIM_FRAME_DT_MS, Math.max(0, now - this.hostLastSimTime));
    this.hostLastSimTime = now;
    this.hostSimAccumulator += elapsed;

    this._applyInputsToModel();

    let steps = 0;
    let importantEvent = false;
    while (this.hostSimAccumulator >= FIXED_SIM_DT_MS && steps < MAX_SIM_STEPS_PER_TICK) {
      const { events } = this.model.step(FIXED_SIM_DT_MS) || { events: [] };
      if (events?.length) {
        this._playEventsAudio(events);
        for (const ev of events) {
          if (
            ev.type === 'key' ||
            ev.type === 'door_open' ||
            ev.type === 'player_enter' ||
            ev.type === 'level_clear' ||
            ev.type === 'reset' ||
            ev.type === 'match_clear'
          ) {
            importantEvent = true;
          }
        }
      }
      this.hostSimAccumulator -= FIXED_SIM_DT_MS;
      steps += 1;
    }

    const state = this.model.getState();
    if (this.mode === 'online' && this.roomService.isHost) {
      const due = now - this.lastSnapshotPushAt >= P2P_BROADCAST_INTERVAL_MS;
      if (importantEvent || due) {
        this._pushSnapshotNow(importantEvent || state.status === 'finished');
      }
    }

    if (state.status === 'finished') {
      this._handleMatchFinished();
    }
  }

  _pushSnapshotNow(forceFirebase = false) {
    this.lastSnapshotPushAt = performance.now();
    const p2pSnapshot = this.model.exportP2PSnapshot();
    this.roomService
      .publishState(p2pSnapshot, {
        forceFirebase,
        getFirebaseSnapshot: () => this.model.exportSnapshot(),
      })
      .catch(() => {});
  }

  _applyInputsToModel() {
    if (this.mode === 'local') {
      const p1Left = this.keys.has('KeyA') || this.touchInput.left;
      const p1Right = this.keys.has('KeyD') || this.touchInput.right;
      const p1Jump = this.keys.has('KeyW') || this.keys.has('Space') || this.touchInput.jump;
      this.model.setPlayerInput('p1', { left: p1Left, right: p1Right, jump: p1Jump });

      const p2Left = this.keys.has('ArrowLeft');
      const p2Right = this.keys.has('ArrowRight');
      const p2Jump = this.keys.has('ArrowUp');
      this.model.setPlayerInput('p2', { left: p2Left, right: p2Right, jump: p2Jump });
      return;
    }

    // Online Host: own input + all remote guest inputs
    const myUid = this.roomService.myUid;
    this.model.setPlayerInput(myUid, this._readSingleOnlineInput());

    for (const [uid, inp] of Object.entries(this.remoteInputs || {})) {
      if (uid === myUid || !inp) continue;
      this.model.setPlayerInput(uid, {
        left: Boolean(inp.left),
        right: Boolean(inp.right),
        jump: Boolean(inp.jump),
      });
      const resetSeq = Number(inp.resetSeq) || 0;
      const prevSeq = this.lastAppliedResetSeq.get(uid) || 0;
      if (resetSeq > prevSeq) {
        this.lastAppliedResetSeq.set(uid, resetSeq);
        this.model.requestReset();
      }
    }
  }

  _readSingleOnlineInput() {
    return {
      left: this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchInput.left,
      right: this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchInput.right,
      jump:
        this.keys.has('KeyW') ||
        this.keys.has('ArrowUp') ||
        this.keys.has('Space') ||
        this.touchInput.jump,
    };
  }

  _sendGuestInputIfChanged() {
    const inp = this._readSingleOnlineInput();
    const sig = `${inp.left ? 1 : 0}${inp.right ? 1 : 0}${inp.jump ? 1 : 0}:${this.localResetSeq}`;
    const now = performance.now();
    const active = inp.left || inp.right || inp.jump;
    if (sig === this.lastSentInputSig && (!active || now - this.lastSentInputAt < 180)) return;
    this.lastSentInputSig = sig;
    this.lastSentInputAt = now;
    this.roomService
      .sendInput({
        left: inp.left,
        right: inp.right,
        jump: inp.jump,
        resetSeq: this.localResetSeq,
      })
      .catch(() => {});
  }

  _onGuestSnapshot(snapshot) {
    if (!snapshot || this.roomService.isHost) return;
    const seq = Number(snapshot.tickSeq);
    if (Number.isFinite(seq) && seq <= this.lastAcceptedTickSeq) return;
    if (Number.isFinite(seq)) this.lastAcceptedTickSeq = seq;

    const prevState = this.model.getState();
    this.model.applySnapshot(snapshot);
    const nextState = this.model.getState();

    // Subtle guest audio cues on major state transitions
    if (prevState && nextState) {
      if (!prevState.key?.holderId && nextState.key?.holderId) sound.playParkKey();
      if (!prevState.door?.open && nextState.door?.open) sound.playParkDoorOpen();
      if (nextState.status === 'level_clear' && prevState.status !== 'level_clear') sound.playParkLevelClear();
      if (nextState.status === 'resetting' && prevState.status !== 'resetting') sound.playParkReset();
    }

    if (nextState.status === 'finished') {
      this._handleMatchFinished();
    }
  }

  _stepGuestInterpolation(dtMs) {
    const target = this.model.getState();
    if (!this.guestRenderState || this.guestRenderState.levelIndex !== target.levelIndex) {
      this.guestRenderState = structuredClone(target);
      return this.guestRenderState;
    }

    const dtSec = dtMs / 1000;
    const isP2P = this.roomService.getNetworkStatus?.().mode === 'p2p';
    const alpha = 1 - Math.exp(-(isP2P ? 26 : 16) * dtSec);
    const myUid = this.roomService.myUid;
    const myInp = this._readSingleOnlineInput();
    const isMoving = myInp.left || myInp.right || myInp.jump;
    const prevPlayers = new Map((this.guestRenderState.players || []).map((p) => [p.id, p]));
    const prevBoxes = new Map((this.guestRenderState.boxes || []).map((b) => [b.id, b]));
    const prevElevators = new Map((this.guestRenderState.elevators || []).map((e) => [e.id, e]));

    const nextRender = {
      ...target,
      players: (target.players || []).map((p) => {
        const old = prevPlayers.get(p.id);
        if (!old || Math.hypot(p.x - old.x, p.y - old.y) > 140) return { ...p };

        // Client-side prediction for local Guest cat + gentle authoritative reconciliation
        if (p.id === myUid && target.status === 'playing' && !p.enteredDoor) {
          const pred = {
            ...old,
            w: p.w,
            h: p.h,
            enteredDoor: p.enteredDoor,
          };
          this.model.predictLocalPlayer(pred, myInp, dtMs);
          const dxErr = p.x - pred.x;
          const dyErr = p.y - pred.y;
          const err = Math.hypot(dxErr, dyErr);
          if (err > 85) {
            // Major divergence (spring, stacking carry, reset): snap to authoritative Host
            return { ...p };
          }
          const pullRate = isMoving ? (isP2P ? 9 : 6) : (isP2P ? 18 : 13);
          const pull = 1 - Math.exp(-pullRate * dtSec);
          pred.x += dxErr * pull;
          pred.y += dyErr * pull;
          if (!isMoving) {
            pred.vy = p.vy;
            pred.onGround = p.onGround;
          }
          return pred;
        }

        return {
          ...p,
          x: old.x + (p.x - old.x) * alpha,
          y: old.y + (p.y - old.y) * alpha,
        };
      }),
      boxes: (target.boxes || []).map((b) => {
        const old = prevBoxes.get(b.id);
        if (!old || Math.hypot(b.x - old.x, b.y - old.y) > 140) return { ...b };
        return {
          ...b,
          x: old.x + (b.x - old.x) * alpha,
          y: old.y + (b.y - old.y) * alpha,
        };
      }),
      elevators: (target.elevators || []).map((el) => {
        const old = prevElevators.get(el.id);
        if (!old) return { ...el };
        return {
          ...el,
          x: old.x + (el.x - old.x) * alpha,
          y: old.y + (el.y - old.y) * alpha,
        };
      }),
    };

    this.guestRenderState = nextRender;
    return nextRender;
  }

  _syncOverlayFromState(state) {
    if (!state) return;
    if (state.status === this._prevOverlayStatus) return;
    this._prevOverlayStatus = state.status;

    if (state.status === 'resetting') {
      this.view.showOverlay('Thử lại nào!', 'Đang đặt lại màn hiện tại...');
    } else if (state.status === 'level_clear') {
      const nextNum = (state.levelIndex || 0) + 2;
      this.view.showOverlay('Qua màn!', nextNum <= state.totalLevels ? `Chuẩn bị sang Màn ${nextNum}...` : 'Hoàn thành!');
    } else {
      this.view.hideOverlay();
    }
  }

  _playEventsAudio(events) {
    for (const ev of events) {
      if (ev.type === 'jump') sound.playParkJump();
      else if (ev.type === 'spring') sound.playParkSpring();
      else if (ev.type === 'button') sound.playParkButton();
      else if (ev.type === 'key') sound.playParkKey();
      else if (ev.type === 'door_open') sound.playParkDoorOpen();
      else if (ev.type === 'player_enter') sound.playParkEnterDoor();
      else if (ev.type === 'level_clear') sound.playParkLevelClear();
      else if (ev.type === 'match_clear') sound.playWin();
      else if (ev.type === 'reset') sound.playParkReset();
    }
  }

  _handleMatchFinished() {
    this._stopLoops();
    this.screen = 'result';
    this.view.showScreen('result');
    const state = this.model.getState();

    if (this.mode === 'online') {
      const playersMap = this.onlineRoomData?.players || {};
      const players = Object.keys(playersMap);
      const votes = Object.values(playersMap).filter((p) => Boolean(p?.rematch)).length;
      const myVoted = Boolean(playersMap[this.roomService.myUid]?.rematch);
      this.view.renderResult(state, {
        isOnline: true,
        rematchVotes: votes,
        totalPlayers: players.length || state.players.length,
        myVoted,
      });
    } else {
      this.view.renderResult(state, { isOnline: false, rematchVotes: 0, totalPlayers: 2, myVoted: false });
    }
  }

  async _handleRematchClick() {
    if (this.mode === 'local') {
      this.startLevel = 0;
      this._startLocalMatch();
      return;
    }
    const myVoted = Boolean(this.onlineRoomData?.players?.[this.roomService.myUid]?.rematch);
    try {
      await this.roomService.setRematch(!myVoted);
    } catch (err) {
      this.onToast(err?.message || 'Không thể gửi yêu cầu chơi lại.');
    }
  }

  _triggerReset() {
    if (this.screen !== 'play') return;
    if (this.mode === 'local' || this.roomService.isHost) {
      this.model.requestReset();
      if (this.mode === 'online') this._pushSnapshotNow(true);
    } else {
      this.localResetSeq += 1;
      this._sendGuestInputIfChanged();
    }
  }

  _exitToSetup() {
    this._stopLoops();
    if (this.mode === 'online' && this.roomService.activeRoomCode) {
      this.leaveOnlineRoom(false);
    }
    this.openSetupScreen();
  }

  _onKeyDown(e) {
    if (this.screen !== 'play') return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

    if (
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'Space'
    ) {
      e.preventDefault();
    }

    if (e.code === 'KeyR' && !e.repeat) {
      e.preventDefault();
      sound.playUiTap();
      this._triggerReset();
      return;
    }

    this.keys.add(e.code);
  }

  _onKeyUp(e) {
    this.keys.delete(e.code);
  }
}
