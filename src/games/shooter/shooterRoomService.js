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
import { MAX_PLAYERS, PLAYER_COLORS } from './shooterConstants.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOT_PATH = 'shooterRooms';
const FB_CURSOR_THROTTLE_MS = 65;
const P2P_CURSOR_THROTTLE_MS = 16;

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

/**
 * Firebase Realtime Database + WebRTC P2P Star-Mesh service for 2–6 player Target Shootout (`shooterRooms/$roomId`).
 * Enforces exclusive color selection via `usedColors/$colorId`, atomic target claiming via `runTransaction`,
 * unanimous N/N rematch voting, and 30–60Hz P2P live cursor synchronization with Firebase fallback.
 */
export class ShooterRoomService {
  constructor() {
    this.activeRoomCode = null;
    this.myUid = null;
    this.hostUid = null;
    this.isHost = false;
    this.myColor = null;
    this.unsubscribers = [];
    this.disconnectRefs = [];
    this.rtcMesh = null;

    this._liveCursors = {};
    this._onCursorsUpdate = null;
    this._onNetworkStatusChange = null;
    this._lastFbCursorAt = 0;
    this._lastP2pCursorAt = 0;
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

    if (this.isHost && msg.t === 'cursor') {
      this._liveCursors[fromUid] = {
        x: Math.max(0, Math.min(100, Math.round((Number(msg.x) || 0) * 10) / 10)),
        y: Math.max(0, Math.min(100, Math.round((Number(msg.y) || 0) * 10) / 10)),
        active: Boolean(msg.active),
      };
      // Broadcast merged live cursors to all Guests over P2P
      if (this.rtcMesh) {
        this.rtcMesh.broadcast({ t: 'cursors', c: this._liveCursors });
      }
      if (this._onCursorsUpdate) {
        this._onCursorsUpdate({ ...this._liveCursors });
      }
      return;
    }

    if (!this.isHost && msg.t === 'cursors' && msg.c && typeof msg.c === 'object') {
      this._liveCursors = { ...this._liveCursors, ...msg.c };
      if (this._onCursorsUpdate) {
        this._onCursorsUpdate({ ...this._liveCursors });
      }
    }
  }

  async createRoom({ playerName, colorId, duration = 30, totalSets = 3 }) {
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
      config: { duration, totalSets },
      currentSet: 1,
      setEndsAt: 0,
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

  async joinRoom(rawCode, { playerName, preferredColorId }) {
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
      throw new Error(`Không tìm thấy phòng ${roomCode}.`);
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
      score: 0,
      rematch: false,
      joinedAt: now,
    });

    const dPlayer = onDisconnect(playerRef);
    const dColor = onDisconnect(ref(db, `${ROOT_PATH}/${roomCode}/usedColors/${claimedColor}`));
    const dCursor = onDisconnect(ref(db, `${ROOT_PATH}/${roomCode}/cursors/${user.uid}`));
    await dPlayer.remove();
    await dColor.remove();
    await dCursor.remove();
    this.disconnectRefs.push(dPlayer, dColor, dCursor);

    this.activeRoomCode = roomCode;
    this.myUid = user.uid;
    this.hostUid = data.hostUid;
    this.isHost = data.hostUid === user.uid;
    this.myColor = claimedColor;

    return { roomCode, uid: user.uid, isHost: this.isHost, colorId: claimedColor };
  }

  async selectColor(newColorId) {
    if (!this.activeRoomCode || !this.myUid || newColorId === this.myColor) return false;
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

  async updateConfig({ duration, totalSets }) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/config`), {
      duration,
      totalSets,
    });
  }

  async setReady(isReady) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/ready`), Boolean(isReady));
  }

  async setRematchVote(vote) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/rematch`), Boolean(vote));
  }

  async hostStartSet({ currentSet, duration, matchSeq, resetPlayerUids = [] }) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentSet`]: currentSet,
      [`${base}/setEndsAt`]: Date.now() + duration * 1000,
      [`${base}/targets`]: null,
    };
    if (matchSeq !== undefined) {
      updates[`${base}/matchSeq`] = matchSeq;
    }
    resetPlayerUids.forEach((uid) => {
      updates[`${base}/players/${uid}/score`] = 0;
      updates[`${base}/players/${uid}/rematch`] = false;
    });
    await update(ref(db), updates);
  }

  async hostSetStatus(status) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    await update(ref(db, `${ROOT_PATH}/${this.activeRoomCode}`), {
      status,
      targets: null,
    });
  }

  async hostSpawnTarget(target) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/targets/${target.id}`), {
      type: target.type,
      x: target.x,
      y: target.y,
      points: target.points,
      createdAt: target.createdAt,
      expiresAt: target.expiresAt,
      claimedBy: '',
    });
  }

  async hostRemoveTarget(targetId) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    try {
      await remove(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/targets/${targetId}`));
    } catch {
      // Ignore
    }
  }

  /**
   * 30–60Hz P2P live cursor synchronization with automatic non-blocking Firebase fallback.
   */
  updateCursor({ x, y, active }) {
    if (!this.activeRoomCode || !this.myUid) return Promise.resolve();
    const now = Date.now();
    const clean = {
      x: Math.max(0, Math.min(100, Math.round((Number(x) || 0) * 10) / 10)),
      y: Math.max(0, Math.min(100, Math.round((Number(y) || 0) * 10) / 10)),
      active: Boolean(active),
    };
    this._liveCursors[this.myUid] = clean;

    // Fast path: WebRTC P2P DataChannel (30–60Hz)
    if (this.rtcMesh) {
      if (!this.isHost) {
        if (!clean.active || now - this._lastP2pCursorAt >= P2P_CURSOR_THROTTLE_MS) {
          if (this.rtcMesh.sendToHost({ t: 'cursor', ...clean })) {
            this._lastP2pCursorAt = now;
            return Promise.resolve();
          }
        } else if (this.rtcMesh.isP2PReady()) {
          return Promise.resolve();
        }
      } else {
        if (!clean.active || now - this._lastP2pCursorAt >= P2P_CURSOR_THROTTLE_MS) {
          const bcast = this.rtcMesh.broadcast({ t: 'cursors', c: this._liveCursors });
          this._lastP2pCursorAt = now;
          if (bcast.allSent) {
            return Promise.resolve();
          }
        } else if (this.rtcMesh.getStatus().allPeersP2P) {
          return Promise.resolve();
        }
      }
    }

    // Fallback path: non-blocking Firebase RTDB cursor write
    if (clean.active && now - this._lastFbCursorAt < FB_CURSOR_THROTTLE_MS) {
      return Promise.resolve();
    }
    this._lastFbCursorAt = now;

    const db = this._requireDb();
    set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/cursors/${this.myUid}`), clean).catch(() => {});
    return Promise.resolve();
  }

  /**
   * Atomically claim a target. Returns true ONLY for the fastest player whose transaction succeeds.
   */
  async claimTarget(targetId, pointsDelta) {
    if (!this.activeRoomCode || !this.myUid) return false;
    const db = this._requireDb();
    const claimRef = ref(db, `${ROOT_PATH}/${this.activeRoomCode}/targets/${targetId}/claimedBy`);
    const tx = await runTransaction(claimRef, (cur) => {
      if (cur && cur !== '') return;
      return this.myUid;
    });

    if (!tx.committed) return false;

    const scoreRef = ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/score`);
    await runTransaction(scoreRef, (cur) => (typeof cur === 'number' ? cur : 0) + pointsDelta);
    return true;
  }

  subscribeRoom(roomCode, { onRoomUpdate, onCursorsUpdate, onRoomDeleted, onNetworkStatusChange } = {}) {
    const db = this._requireDb();
    this._clearListeners();

    this._onCursorsUpdate = onCursorsUpdate || null;
    this._onNetworkStatusChange = onNetworkStatusChange || null;
    this._initRtcMesh(roomCode);

    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    const unsub = onValue(roomRef, (snap) => {
      if (!snap.exists()) {
        if (onRoomDeleted) onRoomDeleted();
        return;
      }
      const data = snap.val();
      const playerIds = Object.keys(data.players || {});

      if (this.isHost && this.rtcMesh) {
        const guestUids = playerIds.filter((uid) => uid !== this.myUid);
        this.rtcMesh.syncPeers(guestUids);
      }

      // Prune cursors of departed players and merge Firebase fallback cursors
      const activeSet = new Set(playerIds);
      Object.keys(this._liveCursors).forEach((uid) => {
        if (!activeSet.has(uid)) delete this._liveCursors[uid];
      });
      if (data.cursors) {
        Object.entries(data.cursors).forEach(([uid, cursor]) => {
          if (!activeSet.has(uid) || uid === this.myUid) return;
          if (this.isHost && this.rtcMesh?.isPeerOpen(uid)) return;
          if (!this.isHost && this.rtcMesh?.isP2PReady()) return;
          this._liveCursors[uid] = cursor;
        });
      }
      if (this._onCursorsUpdate) {
        this._onCursorsUpdate({ ...this._liveCursors });
      }

      if (onRoomUpdate) onRoomUpdate(data);
    });
    this.unsubscribers.push(unsub);
  }

  async leaveRoom() {
    this._clearListeners();
    if (this.rtcMesh) {
      this.rtcMesh.destroy();
      this.rtcMesh = null;
    }
    this._liveCursors = {};
    this._onCursorsUpdate = null;
    this._onNetworkStatusChange = null;
    this._lastFbCursorAt = 0;
    this._lastP2pCursorAt = 0;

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
          await remove(ref(db, `${ROOT_PATH}/${code}/cursors/${this.myUid}`));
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
