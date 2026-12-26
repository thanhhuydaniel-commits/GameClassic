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
import { MIN_PLAYERS, MAX_PLAYERS, TOTAL_LEVELS, PLAYER_COLORS } from './parkConstants.js';

export { normalizeRoomCode, sanitizePlayerName };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOT_PATH = 'parkRooms';
const FB_STATE_THROTTLE_MS = 65;
const FB_INPUT_THROTTLE_MS = 35;

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

/**
 * ParkRoomService — Firebase RTDB + WebRTC P2P Star-Mesh service for Bui Park (`parkRooms/$roomId`).
 */
export class ParkRoomService {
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
    this._lastFbStateAt = 0;
    this._lastFbStatus = '';
    this._lastFbLevel = -1;
    this._lastFbInputAt = 0;
    this._lastInputKey = '';
  }

  isAvailable() {
    return isFirebaseConfigured();
  }

  _requireDb() {
    const services = getFirebaseServices();
    if (!services) throw new Error('Chưa cấu hình Firebase (.env).');
    return services.db;
  }

  getNetworkStatus() {
    if (!this.rtcMesh) {
      return { mode: 'firebase', connectedPeers: 0, totalPeers: 0, rttMs: null, allPeersP2P: false };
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
      const prev = this._latestInputs[fromUid];
      this._latestInputs[fromUid] = {
        left: Boolean(msg.left),
        right: Boolean(msg.right),
        jump: Boolean(msg.jump),
        resetSeq: Math.max(prev?.resetSeq || 0, Math.floor(Number(msg.resetSeq) || 0)),
        ts: Date.now(),
      };
      if (this._onInputsUpdate) this._onInputsUpdate({ ...this._latestInputs });
      return;
    }
    if (!this.isHost && msg.t === 'state' && msg.s && this._onStateUpdate) {
      this._onStateUpdate(msg.s);
    }
  }

  async createRoom({ playerName, colorId, startLevel = 0 } = {}) {
    const db = this._requireDb();
    const user = await ensureAnonymousUser();
    await this.leaveRoom();

    let roomCode = '';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = generateRoomCode();
      const snap = await get(ref(db, `${ROOT_PATH}/${candidate}`));
      if (!snap.exists()) { roomCode = candidate; break; }
    }
    if (!roomCode) throw new Error('Không thể tạo mã phòng lúc này, hãy thử lại.');

    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, 'Chủ phòng');
    const safeColor = PLAYER_COLORS.some((c) => c.id === colorId) ? colorId : PLAYER_COLORS[0].id;
    const safeStart = Math.max(0, Math.min(TOTAL_LEVELS - 1, Math.floor(Number(startLevel) || 0)));
    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);

    await set(roomRef, {
      hostUid: user.uid,
      status: 'waiting',
      config: { startLevel: safeStart },
      currentLevel: safeStart,
      matchSeq: 1,
      createdAt: now,
      usedColors: { [safeColor]: user.uid },
      players: {
        [user.uid]: {
          name: safeName,
          color: safeColor,
          ready: false,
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
    if (roomCode.length < 4) throw new Error('Mã phòng không hợp lệ (4–6 ký tự).');

    await this.leaveRoom();

    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    const snap = await get(roomRef);
    if (!snap.exists()) throw new Error(`Không tìm thấy phòng Bui Park ${roomCode}.`);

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

    if (data.status !== 'waiting') throw new Error(`Phòng ${roomCode} đang trong trận.`);
    if (existingCount >= MAX_PLAYERS) throw new Error(`Phòng ${roomCode} đã đủ ${MAX_PLAYERS} người.`);

    const usedColors = data.usedColors || {};
    const candidates = [
      preferredColorId,
      ...PLAYER_COLORS.map((c) => c.id).filter((id) => id !== preferredColorId),
    ].filter(Boolean);

    let claimedColor = null;
    for (const cid of candidates) {
      if (usedColors[cid]) continue;
      const tx = await runTransaction(
        ref(db, `${ROOT_PATH}/${roomCode}/usedColors/${cid}`),
        (cur) => (cur === null ? user.uid : undefined)
      );
      if (tx.committed) { claimedColor = cid; break; }
    }
    if (!claimedColor) throw new Error('Không còn màu trống trong phòng này.');

    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, `Mèo ${existingCount + 1}`);
    const playerRef = ref(db, `${ROOT_PATH}/${roomCode}/players/${user.uid}`);
    await set(playerRef, {
      name: safeName,
      color: claimedColor,
      ready: false,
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
    const code = this.activeRoomCode;
    const oldColor = this.myColor;

    const newColorRef = ref(db, `${ROOT_PATH}/${code}/usedColors/${newColorId}`);
    const tx = await runTransaction(newColorRef, (cur) => (cur === null ? this.myUid : undefined));
    if (!tx.committed) return false;

    await set(ref(db, `${ROOT_PATH}/${code}/players/${this.myUid}/color`), newColorId);
    if (oldColor) {
      try { await remove(ref(db, `${ROOT_PATH}/${code}/usedColors/${oldColor}`)); } catch { /* ignore */ }
    }
    if (!this.isHost) {
      const dColor = onDisconnect(newColorRef);
      await dColor.remove();
      this.disconnectRefs.push(dColor);
    }
    this.myColor = newColorId;
    return true;
  }

  async updateConfig({ startLevel = 0 }) {
    if (!this.activeRoomCode || !this.isHost) return;
    const safeStart = Math.max(0, Math.min(TOTAL_LEVELS - 1, Math.floor(Number(startLevel) || 0)));
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/config`), { startLevel: safeStart });
  }

  async setReady(isReady) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/ready`), Boolean(isReady));
  }

  async startMatch({ initialSnapshot } = {}) {
    if (!this.activeRoomCode || !this.isHost) throw new Error('Chỉ chủ phòng mới có thể bắt đầu.');
    const db = this._requireDb();
    const snap = await get(ref(db, `${ROOT_PATH}/${this.activeRoomCode}`));
    if (!snap.exists()) throw new Error('Phòng không tồn tại.');
    const players = Object.values(snap.val().players || {});
    if (players.length < MIN_PLAYERS) throw new Error(`Cần tối thiểu ${MIN_PLAYERS} người chơi.`);
    if (!players.every((p) => p.ready === true)) throw new Error('Tất cả phải bấm Sẵn sàng.');

    this._latestInputs = {};
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentLevel`]: initialSnapshot?.levelIndex ?? 0,
      [`${base}/inputs`]: null,
    };
    if (initialSnapshot) {
      updates[`${base}/state`] = initialSnapshot;
      this._lastFbStatus = initialSnapshot.status;
      this._lastFbLevel = initialSnapshot.levelIndex;
      if (this.rtcMesh) this.rtcMesh.broadcast({ t: 'state', s: initialSnapshot });
    }
    await update(ref(db), updates);
  }

  sendInput({ left = false, right = false, jump = false, resetSeq = 0 } = {}) {
    if (!this.activeRoomCode || !this.myUid) return Promise.resolve();
    const payload = {
      left: Boolean(left),
      right: Boolean(right),
      jump: Boolean(jump),
      resetSeq: Math.max(0, Math.floor(resetSeq)),
      ts: Date.now(),
    };

    if (!this.isHost && this.rtcMesh?.sendToHost({ t: 'input', ...payload }, { reliable: true })) {
      return Promise.resolve();
    }

    const now = Date.now();
    const key = `${payload.left ? 1 : 0}${payload.right ? 1 : 0}${payload.jump ? 1 : 0}_${payload.resetSeq}`;
    if (key === this._lastInputKey && now - this._lastFbInputAt < FB_INPUT_THROTTLE_MS) {
      return Promise.resolve();
    }
    this._lastInputKey = key;
    this._lastFbInputAt = now;

    const db = this._requireDb();
    set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/inputs/${this.myUid}`), payload).catch(() => {});
    return Promise.resolve();
  }

  publishState(snapshot, { forceFirebase = false, getFirebaseSnapshot = null } = {}) {
    if (!this.activeRoomCode || !this.isHost || !snapshot) return Promise.resolve();
    const now = Date.now();

    const important = snapshot.status !== this._lastFbStatus || snapshot.levelIndex !== this._lastFbLevel;
    let p2pResult = { sentCount: 0, totalPeers: 0, allSent: false };
    if (this.rtcMesh) {
      p2pResult = this.rtcMesh.broadcast({ t: 'state', s: snapshot }, { reliable: important });
    }
    const needFb = forceFirebase || important || (!p2pResult.allSent && now - this._lastFbStateAt >= FB_STATE_THROTTLE_MS);

    if (needFb) {
      this._lastFbStateAt = now;
      this._lastFbStatus = snapshot.status;
      this._lastFbLevel = snapshot.levelIndex;
      const fbSnap = typeof getFirebaseSnapshot === 'function' ? getFirebaseSnapshot() : snapshot;
      const db = this._requireDb();
      const base = `${ROOT_PATH}/${this.activeRoomCode}`;
      update(ref(db), {
        [`${base}/state`]: fbSnap,
        [`${base}/status`]: fbSnap.status,
        [`${base}/currentLevel`]: fbSnap.levelIndex,
      }).catch(() => {});
    }

    return Promise.resolve();
  }

  async setRematch(wantRematch) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/rematch`), Boolean(wantRematch));
  }

  async startRematch({ matchSeq, initialSnapshot, playerUids = [] }) {
    if (!this.activeRoomCode || !this.isHost) return;
    this._latestInputs = {};
    const db = this._requireDb();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentLevel`]: initialSnapshot?.levelIndex ?? 0,
      [`${base}/matchSeq`]: matchSeq,
      [`${base}/inputs`]: null,
    };
    if (initialSnapshot) {
      updates[`${base}/state`] = initialSnapshot;
      this._lastFbStatus = initialSnapshot.status;
      this._lastFbLevel = initialSnapshot.levelIndex;
      if (this.rtcMesh) this.rtcMesh.broadcast({ t: 'state', s: initialSnapshot });
    }
    playerUids.forEach((uid) => {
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
      config: { startLevel: 0 },
      currentLevel: 0,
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

    const metaKeys = ['status', 'config', 'currentLevel', 'matchSeq', 'players', 'usedColors'];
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
        Object.entries(fbInputs).forEach(([uid, inp]) => {
          if (!inp || this.rtcMesh?.isPeerOpen(uid)) return;
          const prev = this._latestInputs[uid];
          this._latestInputs[uid] = {
            ...inp,
            resetSeq: Math.max(prev?.resetSeq || 0, inp.resetSeq || 0),
          };
        });
        Object.keys(this._latestInputs).forEach((uid) => {
          if (!fbInputs[uid] && !this.rtcMesh?.isPeerOpen(uid)) delete this._latestInputs[uid];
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
        // Skip routine Firebase state snapshots when P2P is active to prevent rubber-banding
        const isCritical =
          val?.status === 'finished' ||
          val?.status === 'level_clear' ||
          val?.status === 'resetting' ||
          val?.levelIndex !== this._lastFbLevel;
        if (!this.isHost && this.rtcMesh?.isP2PReady() && !isCritical) {
          return;
        }
        this._lastFbLevel = val?.levelIndex ?? this._lastFbLevel;
        onStateUpdate(val);
      });
      this.unsubscribers.push(unsubState);
    }
  }

  async leaveRoom() {
    this._clearListeners();
    if (this.rtcMesh) { this.rtcMesh.destroy(); this.rtcMesh = null; }
    this._onInputsUpdate = null;
    this._onStateUpdate = null;
    this._onNetworkStatusChange = null;
    this._latestInputs = {};
    this._lastFbStateAt = 0;
    this._lastFbInputAt = 0;
    this._lastInputKey = '';

    for (const dRef of this.disconnectRefs) {
      try { await dRef.cancel(); } catch { /* ignore */ }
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
          if (this.myColor) await remove(ref(db, `${ROOT_PATH}/${code}/usedColors/${this.myColor}`));
        }
      } catch { /* ignore */ }
    }

    this.activeRoomCode = null;
    this.hostUid = null;
    this.isHost = false;
    this.myColor = null;
  }

  _clearListeners() {
    this.unsubscribers.forEach((fn) => {
      try { fn(); } catch { /* ignore */ }
    });
    this.unsubscribers = [];
  }
}
