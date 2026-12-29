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
import { RealtimeRoom } from '../../core/realtimeRoom.js';
import { MIN_PLAYERS, MAX_PLAYERS, TOTAL_LEVELS, PLAYER_COLORS } from './parkConstants.js';

export { normalizeRoomCode, sanitizePlayerName };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOT_PATH = 'parkRooms';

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
    this.transport = null;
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
    return this.transport?.mesh.getStatus() || {
      mode: 'firebase', connectedPeers: 0, totalPeers: 0, rttMs: null, allPeersP2P: false,
    };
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

    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentLevel`]: initialSnapshot?.levelIndex ?? 0,
      [`${base}/inputs`]: null,
    };
    if (initialSnapshot) {
      updates[`${base}/state`] = initialSnapshot;
    }
    await update(ref(db), updates);
  }

  sendInput(input) {
    if (!this.isHost) this.transport?.sendInput(input);
  }

  publishState(snapshot, options) {
    if (!this.isHost || !this.transport) return Promise.resolve();
    return this.transport.publish(snapshot, options).catch(error => {
      console.warn('Game Bui: không thể đồng bộ trạng thái', error.code);
    });
  }

  async setRematch(wantRematch) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/rematch`), Boolean(wantRematch));
  }

  async startRematch({ matchSeq, initialSnapshot, playerUids = [] }) {
    if (!this.activeRoomCode || !this.isHost) return;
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
    }
    playerUids.forEach((uid) => {
      updates[`${base}/players/${uid}/rematch`] = false;
    });
    await update(ref(db), updates);
  }

  subscribeRoom(roomCode, { onRoomUpdate, onInput, onStateUpdate, onRoomDeleted, onNetworkStatusChange } = {}) {
    const db = this._requireDb();
    this._clearListeners();
    this.transport?.mesh.destroy();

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
    const base = `${ROOT_PATH}/${roomCode}`;
    this.transport = new RealtimeRoom(this, base, roomMeta, { onInput, onStateUpdate, onNetworkStatusChange });
    let roomDeleted = false;
    this.unsubscribers.push(() => { roomDeleted = true; });
    let roomReady = false;
    let emitQueued = false;

    const emitRoomMeta = () => {
      if (roomDeleted || !roomReady || emitQueued) return;
      emitQueued = true;
      queueMicrotask(() => {
        emitQueued = false;
        if (roomDeleted) return;
        if (this.isHost && this.transport) {
          const guestUids = Object.keys(roomMeta.players || {}).filter((uid) => uid !== this.myUid);
          this.transport.mesh.syncPeers(guestUids);
        }
        if (onRoomUpdate) onRoomUpdate({ ...roomMeta });
      });
    };

    const metaKeys = ['status', 'config', 'currentLevel', 'matchSeq', 'players', 'usedColors'];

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
  }

  async leaveRoom() {
    this._clearListeners();
    this.transport?.mesh.destroy();
    this.transport = null;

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
