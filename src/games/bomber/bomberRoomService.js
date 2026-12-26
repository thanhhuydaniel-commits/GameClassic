import {
  ref,
  set,
  get,
  update,
  remove,
  onValue,
  onDisconnect,
  runTransaction,
} from 'firebase/database';
import { ensureAnonymousUser, getFirebaseServices, isFirebaseConfigured } from '../../core/firebase.js';
import { normalizeRoomCode, sanitizePlayerName } from '../../core/roomService.js';
import { RtcStarMesh } from '../../core/rtcMesh.js';
import { MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS } from './bomberConstants.js';

export { normalizeRoomCode, sanitizePlayerName };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOT_PATH = 'bomberRooms';
const FB_STATE_THROTTLE_MS = 65;
const FB_INPUT_THROTTLE_MS = 35;
const FULL_GRID_REFRESH_MS = 1000;

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

/**
 * BomberRoomService — Dedicated Firebase RTDB + WebRTC P2P Star-Mesh service for Boom Arena (`bomberRooms/$roomId`).
 * P2P DataChannel handles 30Hz state snapshots & instant (<5ms) Guest inputs;
 * Firebase RTDB handles signaling, lobby/config/rematch, and non-blocking automatic fallback.
 */
export class BomberRoomService {
  constructor() {
    this.activeRoomCode = null;
    this.myUid = null;
    this.hostUid = null;
    this.isHost = false;
    this.myColor = null;
    this.unsubscribers = [];
    this.disconnectRefs = [];
    this.rtcMesh = null;

    this._onInputsUpdate = null;
    this._onStateUpdate = null;
    this._onNetworkStatusChange = null;
    this._latestInputs = {};
    this._lastSentGrid = '';
    this._lastFullGridSentAt = 0;
    this._lastReceivedGrid = '';
    this._lastFbStateAt = 0;
    this._lastFbStatus = '';
    this._lastFbSet = 0;
    this._lastFbInputAt = 0;
    this._lastInputKey = '';
  }

  isAvailable() {
    return isFirebaseConfigured();
  }

  _requireDb() {
    const services = getFirebaseServices();
    if (!services) {
      throw new Error('Chưa cấu hình Firebase (.env).');
    }
    return services.db;
  }

  getNetworkStatus() {
    if (!this.rtcMesh) {
      return {
        mode: 'firebase',
        connectedPeers: 0,
        totalPeers: 0,
        rttMs: null,
        allPeersP2P: false,
      };
    }
    return this.rtcMesh.getStatus();
  }

  _initRtcMesh(roomCode) {
    if (this.rtcMesh || !this.myUid || !roomCode) return;
    const db = this._requireDb();
    this.rtcMesh = new RtcStarMesh({
      db,
      rtcBasePath: `${ROOT_PATH}/${roomCode}/rtc`,
      myUid: this.myUid,
      isHost: this.isHost,
      hostUid: this.hostUid,
      onMessage: (fromUid, msg) => this._handleRtcMessage(fromUid, msg),
      onStatusChange: (status) => {
        if (this._onNetworkStatusChange) this._onNetworkStatusChange(status);
      },
    });
    this.rtcMesh.start();
  }

  _handleRtcMessage(fromUid, msg) {
    if (!msg || typeof msg !== 'object') return;

    if (this.isHost && msg.t === 'input') {
      const uid = fromUid;
      const prev = this._latestInputs[uid];
      const nextSeq = Math.max(prev?.bombSeq || 0, Math.floor(Number(msg.bombSeq) || 0));
      this._latestInputs[uid] = {
        dx: Math.max(-1, Math.min(1, Math.round(Number(msg.dx) || 0))),
        dy: Math.max(-1, Math.min(1, Math.round(Number(msg.dy) || 0))),
        bombSeq: nextSeq,
        ts: Date.now(),
      };
      if (this._onInputsUpdate) {
        this._onInputsUpdate({ ...this._latestInputs });
      }
      return;
    }

    if (!this.isHost && msg.t === 'state' && msg.s) {
      const snap = { ...msg.s };
      if (typeof snap.grid === 'string' && snap.grid.length > 0) {
        this._lastReceivedGrid = snap.grid;
      } else if (this._lastReceivedGrid) {
        snap.grid = this._lastReceivedGrid;
      }
      if (this._onStateUpdate) {
        this._onStateUpdate(snap);
      }
    }
  }

  async createRoom({ playerName, colorId, duration = 90, totalSets = 3, mapMode = 'random' } = {}) {
    const db = this._requireDb();
    const user = await ensureAnonymousUser();
    await this.leaveRoom();

    let roomCode = '';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = generateRoomCode();
      const snap = await get(ref(db, `${ROOT_PATH}/${candidate}`));
      if (!snap.exists()) {
        roomCode = candidate;
        break;
      }
    }
    if (!roomCode) {
      throw new Error('Không thể tạo mã phòng lúc này, hãy thử lại.');
    }

    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, 'Chủ phòng');
    const safeColor = PLAYER_COLORS.some((c) => c.id === colorId) ? colorId : PLAYER_COLORS[0].id;
    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);

    await set(roomRef, {
      hostUid: user.uid,
      status: 'waiting',
      config: { duration, totalSets, mapMode: mapMode || 'random' },
      currentSet: 1,
      matchSeq: 1,
      createdAt: now,
      usedColors: {
        [safeColor]: user.uid,
      },
      players: {
        [user.uid]: {
          name: safeName,
          color: safeColor,
          ready: false,
          wins: 0,
          kills: 0,
          score: 0,
          rematch: false,
          joinedAt: now,
        },
      },
    });

    const dRoom = onDisconnect(roomRef);
    await dRoom.remove();
    this.disconnectRefs.push(dRoom);

    this.activeRoomCode = roomCode;
    this.myUid = user.uid;
    this.hostUid = user.uid;
    this.isHost = true;
    this.myColor = safeColor;

    return { roomCode, uid: user.uid, isHost: true, colorId: safeColor };
  }

  async joinRoom(rawCode, { playerName, preferredColorId } = {}) {
    const db = this._requireDb();
    const user = await ensureAnonymousUser();
    const roomCode = normalizeRoomCode(rawCode);

    if (roomCode.length < 4) {
      throw new Error('Mã phòng không hợp lệ (4–6 ký tự).');
    }

    await this.leaveRoom();

    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    const snap = await get(roomRef);
    if (!snap.exists()) {
      throw new Error(`Không tìm thấy phòng Đặt Bom ${roomCode}.`);
    }

    const data = snap.val();
    const existingPlayers = data.players || {};
    const existingCount = Object.keys(existingPlayers).length;

    if (existingPlayers[user.uid]) {
      this.activeRoomCode = roomCode;
      this.myUid = user.uid;
      this.hostUid = data.hostUid;
      this.isHost = data.hostUid === user.uid;
      this.myColor = existingPlayers[user.uid].color;
      return { roomCode, uid: user.uid, isHost: this.isHost, colorId: this.myColor };
    }

    if (data.status !== 'waiting') {
      throw new Error(`Phòng ${roomCode} đang trong trận, không thể vào giữa chừng.`);
    }
    if (existingCount >= MAX_PLAYERS) {
      throw new Error(`Phòng ${roomCode} đã đủ tối đa ${MAX_PLAYERS} người chơi.`);
    }

    const usedColors = data.usedColors || {};
    const candidateColors = [
      preferredColorId,
      ...PLAYER_COLORS.map((c) => c.id).filter((id) => id !== preferredColorId),
    ].filter(Boolean);

    let claimedColor = null;
    for (const cid of candidateColors) {
      if (usedColors[cid]) continue;
      const colorRef = ref(db, `${ROOT_PATH}/${roomCode}/usedColors/${cid}`);
      const tx = await runTransaction(colorRef, (cur) => (cur === null ? user.uid : undefined));
      if (tx.committed) {
        claimedColor = cid;
        break;
      }
    }

    if (!claimedColor) {
      throw new Error('Không còn màu trống trong phòng này.');
    }

    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, `Người chơi ${existingCount + 1}`);
    const playerRef = ref(db, `${ROOT_PATH}/${roomCode}/players/${user.uid}`);
    await set(playerRef, {
      name: safeName,
      color: claimedColor,
      ready: false,
      wins: 0,
      kills: 0,
      score: 0,
      rematch: false,
      joinedAt: now,
    });

    const dPlayer = onDisconnect(playerRef);
    const dColor = onDisconnect(ref(db, `${ROOT_PATH}/${roomCode}/usedColors/${claimedColor}`));
    const dInput = onDisconnect(ref(db, `${ROOT_PATH}/${roomCode}/inputs/${user.uid}`));
    await dPlayer.remove();
    await dColor.remove();
    await dInput.remove();
    this.disconnectRefs.push(dPlayer, dColor, dInput);

    this.activeRoomCode = roomCode;
    this.myUid = user.uid;
    this.hostUid = data.hostUid;
    this.isHost = data.hostUid === user.uid;
    this.myColor = claimedColor;

    return { roomCode, uid: user.uid, isHost: this.isHost, colorId: claimedColor };
  }

  async changeColor(newColorId) {
    if (!this.activeRoomCode || !this.myUid || newColorId === this.myColor) return false;
    if (!PLAYER_COLORS.some((c) => c.id === newColorId)) return false;

    const db = this._requireDb();
    const roomCode = this.activeRoomCode;
    const oldColor = this.myColor;

    const newColorRef = ref(db, `${ROOT_PATH}/${roomCode}/usedColors/${newColorId}`);
    const tx = await runTransaction(newColorRef, (cur) => (cur === null ? this.myUid : undefined));
    if (!tx.committed) {
      return false;
    }

    await set(ref(db, `${ROOT_PATH}/${roomCode}/players/${this.myUid}/color`), newColorId);

    if (oldColor) {
      try {
        await remove(ref(db, `${ROOT_PATH}/${roomCode}/usedColors/${oldColor}`));
      } catch {
        // Ignore
      }
    }

    if (!this.isHost) {
      const dColor = onDisconnect(newColorRef);
      await dColor.remove();
      this.disconnectRefs.push(dColor);
    }

    this.myColor = newColorId;
    return true;
  }

  async updateConfig({ duration, totalSets, mapMode = 'random' }) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/config`), {
      duration,
      totalSets,
      mapMode: mapMode || 'random',
    });
  }

  async setReady(isReady) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(
      ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/ready`),
      Boolean(isReady)
    );
  }

  async startMatch({ initialSnapshot } = {}) {
    if (!this.activeRoomCode || !this.isHost) {
      throw new Error('Chỉ chủ phòng mới có thể bắt đầu trận.');
    }
    const db = this._requireDb();
    const roomSnap = await get(ref(db, `${ROOT_PATH}/${this.activeRoomCode}`));
    if (!roomSnap.exists()) throw new Error('Phòng không tồn tại.');

    const players = Object.values(roomSnap.val().players || {});
    if (players.length < MIN_PLAYERS) {
      throw new Error(`Cần tối thiểu ${MIN_PLAYERS} người chơi để bắt đầu.`);
    }
    if (!players.every((p) => p.ready === true)) {
      throw new Error('Tất cả người chơi phải bấm Sẵn sàng trước khi bắt đầu.');
    }

    this._latestInputs = {};
    this._lastSentGrid = '';
    this._lastFullGridSentAt = 0;

    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentSet`]: 1,
      [`${base}/inputs`]: null,
    };
    if (initialSnapshot) {
      updates[`${base}/state`] = initialSnapshot;
      this._lastSentGrid = initialSnapshot.grid || '';
      this._lastFullGridSentAt = Date.now();
      this._lastFbStatus = initialSnapshot.status || 'playing';
      this._lastFbSet = initialSnapshot.currentSet || 1;
      if (this.rtcMesh) {
        this.rtcMesh.broadcast({ t: 'state', s: initialSnapshot });
      }
    }
    await update(ref(db), updates);
  }

  /**
   * Sends Guest movement/bomb input.
   * Uses P2P DataChannel immediately (<5ms) when open; otherwise non-blocking Firebase fallback.
   */
  sendInput({ dx = 0, dy = 0, bombSeq = 0 } = {}) {
    if (!this.activeRoomCode || !this.myUid) return Promise.resolve();
    const clampedDx = Math.max(-1, Math.min(1, Math.round(dx)));
    const clampedDy = Math.max(-1, Math.min(1, Math.round(dy)));
    const cleanSeq = Math.max(0, Math.floor(bombSeq));

    // Fast path: WebRTC P2P DataChannel (<5ms, zero Firebase latency)
    if (!this.isHost && this.rtcMesh?.sendToHost({
      t: 'input',
      dx: clampedDx,
      dy: clampedDy,
      bombSeq: cleanSeq,
      ts: Date.now(),
    }, { reliable: true })) {
      return Promise.resolve();
    }

    // Fallback path: non-blocking fire-and-forget Firebase write (no await bottleneck!)
    const now = Date.now();
    const key = `${clampedDx},${clampedDy},${cleanSeq}`;
    const changed = key !== this._lastInputKey;
    if (!changed && now - this._lastFbInputAt < FB_INPUT_THROTTLE_MS) {
      return Promise.resolve();
    }
    this._lastInputKey = key;
    this._lastFbInputAt = now;

    const db = this._requireDb();
    set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/inputs/${this.myUid}`), {
      dx: clampedDx,
      dy: clampedDy,
      bombSeq: cleanSeq,
      ts: now,
    }).catch(() => {});

    return Promise.resolve();
  }

  /**
   * Host publishes simulation snapshot at 30Hz.
   * Sends ultra-compact delta packet over P2P DataChannel; uses non-blocking throttled Firebase
   * fallback ONLY when any guest isn't on P2P or on critical status/round transitions.
   */
  publishState(snapshot, { forceFirebase = false, getFirebaseSnapshot = null } = {}) {
    if (!this.activeRoomCode || !this.isHost || !snapshot) return Promise.resolve();
    const now = Date.now();
    const statusChanged = snapshot.status !== this._lastFbStatus || snapshot.currentSet !== this._lastFbSet;

    // 1. P2P broadcast (45Hz, omit unchanged grid except periodic 1s full-grid refresh)
    let p2pResult = { sentCount: 0, totalPeers: 0, allSent: false };
    if (this.rtcMesh) {
      const needFullGrid =
        forceFirebase ||
        statusChanged ||
        snapshot.grid !== this._lastSentGrid ||
        now - this._lastFullGridSentAt >= FULL_GRID_REFRESH_MS;

      let p2pSnap = snapshot;
      if (!needFullGrid) {
        const { grid, ...rest } = snapshot;
        p2pSnap = rest;
      } else {
        this._lastSentGrid = snapshot.grid || '';
        this._lastFullGridSentAt = now;
      }
      p2pResult = this.rtcMesh.broadcast({ t: 'state', s: p2pSnap }, { reliable: statusChanged });
    }

    // 2. Non-blocking Firebase fallback (never await-blocks the Host tick loop!)
    const needFirebaseFallback =
      forceFirebase ||
      statusChanged ||
      (!p2pResult.allSent && now - this._lastFbStateAt >= FB_STATE_THROTTLE_MS);

    if (needFirebaseFallback) {
      this._lastFbStateAt = now;
      this._lastFbStatus = snapshot.status;
      this._lastFbSet = snapshot.currentSet;
      const fbSnap = typeof getFirebaseSnapshot === 'function' ? getFirebaseSnapshot() : snapshot;
      const db = this._requireDb();
      const base = `${ROOT_PATH}/${this.activeRoomCode}`;
      update(ref(db), {
        [`${base}/state`]: fbSnap,
        [`${base}/status`]: fbSnap.status,
        [`${base}/currentSet`]: fbSnap.currentSet,
      }).catch(() => {});
    }

    return Promise.resolve();
  }

  async updatePlayerStats(statsByUid = {}) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {};
    Object.entries(statsByUid).forEach(([uid, stats]) => {
      if (!stats) return;
      if (typeof stats.wins === 'number') updates[`${base}/players/${uid}/wins`] = stats.wins;
      if (typeof stats.kills === 'number') updates[`${base}/players/${uid}/kills`] = stats.kills;
      if (typeof stats.score === 'number') updates[`${base}/players/${uid}/score`] = stats.score;
    });
    if (Object.keys(updates).length > 0) {
      await update(ref(db), updates);
    }
  }

  async setRematch(wantRematch) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(
      ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/rematch`),
      Boolean(wantRematch)
    );
  }

  async startRematch({ matchSeq, initialSnapshot, playerUids = [] }) {
    if (!this.activeRoomCode || !this.isHost) return;
    this._latestInputs = {};
    this._lastSentGrid = '';
    this._lastFullGridSentAt = 0;

    const db = this._requireDb();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentSet`]: 1,
      [`${base}/matchSeq`]: matchSeq,
      [`${base}/inputs`]: null,
    };
    if (initialSnapshot) {
      updates[`${base}/state`] = initialSnapshot;
      this._lastSentGrid = initialSnapshot.grid || '';
      this._lastFullGridSentAt = Date.now();
      this._lastFbStatus = initialSnapshot.status || 'playing';
      this._lastFbSet = initialSnapshot.currentSet || 1;
      if (this.rtcMesh) {
        this.rtcMesh.broadcast({ t: 'state', s: initialSnapshot });
      }
    }
    playerUids.forEach((uid) => {
      updates[`${base}/players/${uid}/wins`] = 0;
      updates[`${base}/players/${uid}/kills`] = 0;
      updates[`${base}/players/${uid}/score`] = 0;
      updates[`${base}/players/${uid}/rematch`] = false;
    });
    await update(ref(db), updates);
  }

  subscribeRoom(roomCode, { onRoomUpdate, onInputsUpdate, onStateUpdate, onRoomDeleted, onNetworkStatusChange } = {}) {
    const db = this._requireDb();
    this._clearListeners();

    this._onInputsUpdate = onInputsUpdate || null;
    this._onStateUpdate = onStateUpdate || null;
    this._onNetworkStatusChange = onNetworkStatusChange || null;
    this._initRtcMesh(roomCode);

    // Listen only to lightweight room metadata keys (never root room node, which contains high-freq state/inputs/rtc!)
    const roomMeta = {
      hostUid: null,
      status: 'waiting',
      config: { duration: 90, totalSets: 3, mapMode: 'random' },
      currentSet: 1,
      matchSeq: 1,
      players: {},
      usedColors: {},
      state: null,
    };
    let roomDeleted = false;
    let roomReady = false;
    let emitQueued = false;

    const emitRoomMeta = () => {
      if (roomDeleted || !roomReady || emitQueued) return;
      emitQueued = true;
      queueMicrotask(() => {
        emitQueued = false;
        if (roomDeleted) return;
        if (this.isHost && this.rtcMesh) {
          const guestUids = Object.keys(roomMeta.players || {}).filter((uid) => uid !== this.myUid);
          this.rtcMesh.syncPeers(guestUids);
        }
        if (onRoomUpdate) onRoomUpdate({ ...roomMeta });
      });
    };

    const metaKeys = ['status', 'config', 'currentSet', 'matchSeq', 'players', 'usedColors'];
    const base = `${ROOT_PATH}/${roomCode}`;

    const unsubHost = onValue(ref(db, `${base}/hostUid`), (snap) => {
      if (!snap.exists()) {
        roomDeleted = true;
        if (onRoomDeleted) onRoomDeleted();
        return;
      }
      roomMeta.hostUid = snap.val();
      if (!roomReady) {
        get(ref(db, base))
          .then((fullSnap) => {
            if (roomDeleted) return;
            if (!fullSnap.exists()) {
              roomDeleted = true;
              if (onRoomDeleted) onRoomDeleted();
              return;
            }
            const data = fullSnap.val();
            metaKeys.forEach((k) => {
              if (data[k] !== undefined) roomMeta[k] = data[k];
            });
            roomMeta.state = data.state || null;
            roomReady = true;
            emitRoomMeta();
          })
          .catch(() => {});
      } else {
        emitRoomMeta();
      }
    });
    this.unsubscribers.push(unsubHost);

    metaKeys.forEach((key) => {
      const unsub = onValue(ref(db, `${base}/${key}`), (snap) => {
        roomMeta[key] = snap.exists() ? snap.val() : (key === 'players' || key === 'usedColors' ? {} : roomMeta[key]);
        emitRoomMeta();
      });
      this.unsubscribers.push(unsub);
    });

    if (onInputsUpdate) {
      const unsubInputs = onValue(ref(db, `${ROOT_PATH}/${roomCode}/inputs`), (snap) => {
        const fbInputs = snap.exists() ? snap.val() : {};
        // Merge Firebase fallback inputs with P2P inputs (keep newer/higher bombSeq)
        Object.entries(fbInputs).forEach(([uid, inp]) => {
          if (!inp) return;
          if (this.rtcMesh?.isPeerOpen(uid)) return; // Prefer real-time P2P when open
          const prev = this._latestInputs[uid];
          this._latestInputs[uid] = {
            ...inp,
            bombSeq: Math.max(prev?.bombSeq || 0, inp.bombSeq || 0),
          };
        });
        // Remove disconnected players
        Object.keys(this._latestInputs).forEach((uid) => {
          if (!fbInputs[uid] && !this.rtcMesh?.isPeerOpen(uid)) {
            delete this._latestInputs[uid];
          }
        });
        onInputsUpdate({ ...this._latestInputs });
      });
      this.unsubscribers.push(unsubInputs);
    }

    if (onStateUpdate) {
      const unsubState = onValue(ref(db, `${ROOT_PATH}/${roomCode}/state`), (snap) => {
        if (!snap.exists()) return;
        const val = snap.val();
        roomMeta.state = val;
        if (val?.grid) this._lastReceivedGrid = val.grid;
        const isCritical =
          val?.status === 'finished' ||
          val?.status === 'intermission' ||
          val?.currentSet !== this._lastFbSet;
        if (!this.isHost && this.rtcMesh?.isP2PReady() && !isCritical) {
          return;
        }
        this._lastFbSet = val?.currentSet ?? this._lastFbSet;
        onStateUpdate(val);
      });
      this.unsubscribers.push(unsubState);
    }
  }

  async leaveRoom() {
    this._clearListeners();
    if (this.rtcMesh) {
      this.rtcMesh.destroy();
      this.rtcMesh = null;
    }
    this._onInputsUpdate = null;
    this._onStateUpdate = null;
    this._onNetworkStatusChange = null;
    this._latestInputs = {};
    this._lastSentGrid = '';
    this._lastReceivedGrid = '';
    this._lastFbStateAt = 0;
    this._lastFbInputAt = 0;
    this._lastInputKey = '';

    for (const dRef of this.disconnectRefs) {
      try {
        await dRef.cancel();
      } catch {
        // Ignore
      }
    }
    this.disconnectRefs = [];

    if (this.activeRoomCode && isFirebaseConfigured()) {
      const db = this._requireDb();
      const code = this.activeRoomCode;
      try {
        if (this.isHost) {
          await remove(ref(db, `${ROOT_PATH}/${code}`));
        } else if (this.myUid) {
          await remove(ref(db, `${ROOT_PATH}/${code}/players/${this.myUid}`));
          await remove(ref(db, `${ROOT_PATH}/${code}/inputs/${this.myUid}`));
          if (this.myColor) {
            await remove(ref(db, `${ROOT_PATH}/${code}/usedColors/${this.myColor}`));
          }
        }
      } catch {
        // Ignore cleanup errors
      }
    }

    this.activeRoomCode = null;
    this.hostUid = null;
    this.isHost = false;
    this.myColor = null;
  }

  _clearListeners() {
    this.unsubscribers.forEach((fn) => {
      try {
        fn();
      } catch {
        // Ignore
      }
    });
    this.unsubscribers = [];
  }
}
