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
import { MAX_PLAYERS, PLAYER_COLORS } from './shooterConstants.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

/**
 * Firebase Realtime Database service for 2–6 player Target Shootout (shooterRooms/$roomId).
 * Enforces exclusive color selection via usedColors/$colorId, atomic target claiming via runTransaction,
 * and unanimous N/N rematch voting.
 */
export class ShooterRoomService {
  constructor() {
    this.activeRoomCode = null;
    this.myUid = null;
    this.isHost = false;
    this.myColor = null;
    this.unsubscribers = [];
    this.disconnectRefs = [];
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

  async createRoom({ playerName, colorId, duration = 30, totalSets = 3 }) {
    const db = this._requireDb();
    const user = await ensureAnonymousUser();
    await this.leaveRoom();

    let roomCode = '';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = generateRoomCode();
      const snap = await get(ref(db, `shooterRooms/${candidate}`));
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
    const roomRef = ref(db, `shooterRooms/${roomCode}`);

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

    const roomRef = ref(db, `shooterRooms/${roomCode}`);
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

    // Atomically claim preferred color or first available color
    const usedColors = data.usedColors || {};
    const candidateColors = [
      preferredColorId,
      ...PLAYER_COLORS.map((c) => c.id).filter((id) => id !== preferredColorId),
    ].filter(Boolean);

    let claimedColor = null;
    for (const cid of candidateColors) {
      if (usedColors[cid]) continue;
      const colorRef = ref(db, `shooterRooms/${roomCode}/usedColors/${cid}`);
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
    const playerRef = ref(db, `shooterRooms/${roomCode}/players/${user.uid}`);
    await set(playerRef, {
      name: safeName,
      color: claimedColor,
      ready: false,
      score: 0,
      rematch: false,
      joinedAt: now,
    });

    const dPlayer = onDisconnect(playerRef);
    const dColor = onDisconnect(ref(db, `shooterRooms/${roomCode}/usedColors/${claimedColor}`));
    const dCursor = onDisconnect(ref(db, `shooterRooms/${roomCode}/cursors/${user.uid}`));
    await dPlayer.remove();
    await dColor.remove();
    await dCursor.remove();
    this.disconnectRefs.push(dPlayer, dColor, dCursor);

    this.activeRoomCode = roomCode;
    this.myUid = user.uid;
    this.isHost = data.hostUid === user.uid;
    this.myColor = claimedColor;

    return { roomCode, uid: user.uid, isHost: this.isHost, colorId: claimedColor };
  }

  async selectColor(newColorId) {
    if (!this.activeRoomCode || !this.myUid || newColorId === this.myColor) return false;
    const db = this._requireDb();
    const roomCode = this.activeRoomCode;
    const oldColor = this.myColor;

    const newColorRef = ref(db, `shooterRooms/${roomCode}/usedColors/${newColorId}`);
    const tx = await runTransaction(newColorRef, (cur) => (cur === null ? this.myUid : undefined));
    if (!tx.committed) {
      return false; // Already taken by someone else
    }

    await set(ref(db, `shooterRooms/${roomCode}/players/${this.myUid}/color`), newColorId);

    if (oldColor) {
      try {
        await remove(ref(db, `shooterRooms/${roomCode}/usedColors/${oldColor}`));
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
    await set(ref(db, `shooterRooms/${this.activeRoomCode}/config`), {
      duration,
      totalSets,
    });
  }

  async setReady(isReady) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(ref(db, `shooterRooms/${this.activeRoomCode}/players/${this.myUid}/ready`), Boolean(isReady));
  }

  async setRematchVote(vote) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    await set(ref(db, `shooterRooms/${this.activeRoomCode}/players/${this.myUid}/rematch`), Boolean(vote));
  }

  async hostStartSet({ currentSet, duration, matchSeq, resetPlayerUids = [] }) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    const base = `shooterRooms/${this.activeRoomCode}`;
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
    await update(ref(db, `shooterRooms/${this.activeRoomCode}`), {
      status,
      targets: null,
    });
  }

  async hostSpawnTarget(target) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    await set(ref(db, `shooterRooms/${this.activeRoomCode}/targets/${target.id}`), {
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
      await remove(ref(db, `shooterRooms/${this.activeRoomCode}/targets/${targetId}`));
    } catch {
      // Ignore
    }
  }

  /**
   * Atomically claim a target. Returns true ONLY for the fastest player whose transaction succeeds.
   */
  async updateCursor({ x, y, active }) {
    if (!this.activeRoomCode || !this.myUid) return;
    const db = this._requireDb();
    try {
      await set(ref(db, `shooterRooms/${this.activeRoomCode}/cursors/${this.myUid}`), {
        x: Math.round(x * 10) / 10,
        y: Math.round(y * 10) / 10,
        active: Boolean(active),
      });
    } catch {
      // Ignore transient cursor sync errors
    }
  }

  async claimTarget(targetId, pointsDelta) {
    if (!this.activeRoomCode || !this.myUid) return false;
    const db = this._requireDb();
    const claimRef = ref(db, `shooterRooms/${this.activeRoomCode}/targets/${targetId}/claimedBy`);
    const tx = await runTransaction(claimRef, (cur) => {
      if (cur && cur !== '') return; // Already claimed by someone faster
      return this.myUid;
    });

    if (!tx.committed) return false;

    const scoreRef = ref(db, `shooterRooms/${this.activeRoomCode}/players/${this.myUid}/score`);
    await runTransaction(scoreRef, (cur) => (typeof cur === 'number' ? cur : 0) + pointsDelta);
    return true;
  }

  subscribeRoom(roomCode, { onRoomUpdate, onRoomDeleted }) {
    const db = this._requireDb();
    this._clearListeners();

    const roomRef = ref(db, `shooterRooms/${roomCode}`);
    const unsub = onValue(roomRef, (snap) => {
      if (!snap.exists()) {
        if (onRoomDeleted) onRoomDeleted();
        return;
      }
      if (onRoomUpdate) onRoomUpdate(snap.val());
    });
    this.unsubscribers.push(unsub);
  }

  async leaveRoom() {
    this._clearListeners();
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
          await remove(ref(db, `shooterRooms/${code}`));
        } else if (this.myUid) {
          await remove(ref(db, `shooterRooms/${code}/players/${this.myUid}`));
          await remove(ref(db, `shooterRooms/${code}/cursors/${this.myUid}`));
          if (this.myColor) {
            await remove(ref(db, `shooterRooms/${code}/usedColors/${this.myColor}`));
          }
        }
      } catch {
        // Ignore cleanup errors
      }
    }

    this.activeRoomCode = null;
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
