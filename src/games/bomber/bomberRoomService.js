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
import { MAX_PLAYERS, MIN_PLAYERS, PLAYER_COLORS } from './bomberConstants.js';

export { normalizeRoomCode, sanitizePlayerName };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOT_PATH = 'bomberRooms';

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

/**
 * BomberRoomService — Dedicated Firebase RTDB + WebRTC P2P Star-Mesh service for Boom Arena (`bomberRooms/$roomId`).
 * P2P DataChannel handles 30Hz state snapshots & binary Guest inputs;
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
    this.transport = null;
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
    return this.transport?.mesh.getStatus() || {
      mode: 'firebase', connectedPeers: 0, totalPeers: 0, rttMs: null, allPeersP2P: false,
    };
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

    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentSet`]: 1,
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
    }
    playerUids.forEach((uid) => {
      updates[`${base}/players/${uid}/wins`] = 0;
      updates[`${base}/players/${uid}/kills`] = 0;
      updates[`${base}/players/${uid}/score`] = 0;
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
      config: { duration: 90, totalSets: 3, mapMode: 'random' },
      currentSet: 1,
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

    const metaKeys = ['status', 'config', 'currentSet', 'matchSeq', 'players', 'usedColors'];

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
