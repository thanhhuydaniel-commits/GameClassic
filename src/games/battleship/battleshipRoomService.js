import {
  ref,
  set,
  get,
  update,
  remove,
  onValue,
  onChildAdded,
  onDisconnect,
  runTransaction,
} from 'firebase/database';
import { ensureAnonymousUser, getFirebaseServices, isFirebaseConfigured } from '../../core/firebase.js';
import { normalizeRoomCode, sanitizePlayerName } from '../../core/roomService.js';

export { normalizeRoomCode, sanitizePlayerName };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 5;
const ROOT_PATH = 'battleshipRooms';

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

/**
 * BattleshipRoomService — Dedicated Firebase Realtime Database service for Battleship (`battleshipRooms/$roomId`).
 * Roles: 'p1' (Host) and 'p2' (Guest). Supports waiting ready-check, parallel secret fleet placement,
 * real-time shot sync (`onChildAdded`), surrender, and unanimous 2/2 rematch.
 */
export class BattleshipRoomService {
  constructor() {
    this.activeRoomCode = null;
    this.myRole = null; // 'p1' | 'p2'
    this.myUid = null;
    this.unsubscribers = [];
    this.disconnectRef = null;
  }

  isAvailable() {
    return isFirebaseConfigured();
  }

  _requireDb() {
    const services = getFirebaseServices();
    if (!services) {
      throw new Error('Chưa cấu hình Firebase (.env). Vui lòng xem DEPLOY.md.');
    }
    return services.db;
  }

  async createRoom(playerName = '') {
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
    const safeName = sanitizePlayerName(playerName, 'Đô Đốc 1');
    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    await set(roomRef, {
      status: 'waiting',
      turn: 'p1',
      winner: '',
      endReason: '',
      round: 1,
      createdAt: now,
      players: {
        p1: {
          uid: user.uid,
          name: safeName,
          ready: false,
          fleetReady: false,
          fleetJson: '',
          rematch: false,
          joinedAt: now,
        },
      },
    });

    this.disconnectRef = onDisconnect(roomRef);
    await this.disconnectRef.remove();

    this.activeRoomCode = roomCode;
    this.myRole = 'p1';
    this.myUid = user.uid;

    return { roomCode, role: 'p1', uid: user.uid, name: safeName };
  }

  async joinRoom(rawCode, playerName = '') {
    const db = this._requireDb();
    const user = await ensureAnonymousUser();
    const roomCode = normalizeRoomCode(rawCode);

    if (roomCode.length < 4) {
      throw new Error('Mã phòng không hợp lệ (cần 4–6 ký tự).');
    }

    await this.leaveRoom();

    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    const snap = await get(roomRef);
    if (!snap.exists()) {
      throw new Error(`Không tìm thấy phòng Bắn Thuyền ${roomCode}.`);
    }

    const roomData = snap.val();

    if (roomData.players?.p1?.uid === user.uid) {
      this.activeRoomCode = roomCode;
      this.myRole = 'p1';
      this.myUid = user.uid;
      return { roomCode, role: 'p1', uid: user.uid, name: roomData.players.p1.name || 'Đô Đốc 1' };
    }

    if (roomData.players?.p2?.uid === user.uid) {
      this.activeRoomCode = roomCode;
      this.myRole = 'p2';
      this.myUid = user.uid;
      return { roomCode, role: 'p2', uid: user.uid, name: roomData.players.p2.name || 'Đô Đốc 2' };
    }

    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, 'Đô Đốc 2');
    const player2Ref = ref(db, `${ROOT_PATH}/${roomCode}/players/p2`);
    const txResult = await runTransaction(player2Ref, (current) => {
      if (current !== null) return;
      return {
        uid: user.uid,
        name: safeName,
        ready: false,
        fleetReady: false,
        fleetJson: '',
        rematch: false,
        joinedAt: now,
      };
    });

    if (!txResult.committed) {
      throw new Error(`Phòng ${roomCode} đã đủ 2 người chơi.`);
    }

    this.disconnectRef = onDisconnect(ref(db, `${ROOT_PATH}/${roomCode}/status`));
    await this.disconnectRef.set('abandoned');

    this.activeRoomCode = roomCode;
    this.myRole = 'p2';
    this.myUid = user.uid;

    return { roomCode, role: 'p2', uid: user.uid, name: safeName };
  }

  async setReady(isReady) {
    if (!this.activeRoomCode || !this.myRole) return;
    const db = this._requireDb();
    await set(
      ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myRole}/ready`),
      Boolean(isReady)
    );
  }

  async startPlacement() {
    if (!this.activeRoomCode || this.myRole !== 'p1') {
      throw new Error('Chỉ chủ phòng mới có thể bắt đầu trận.');
    }
    const db = this._requireDb();
    await update(ref(db, `${ROOT_PATH}/${this.activeRoomCode}`), {
      status: 'placing',
    });
  }

  async submitFleet(fleetJson) {
    if (!this.activeRoomCode || !this.myRole) return;
    const db = this._requireDb();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const otherRole = this.myRole === 'p1' ? 'p2' : 'p1';

    const updates = {
      [`${base}/players/${this.myRole}/fleetJson`]: String(fleetJson || ''),
      [`${base}/players/${this.myRole}/fleetReady`]: true,
    };

    // If opponent already finished placing their fleet, transition directly to 'playing'
    const otherSnap = await get(ref(db, `${base}/players/${otherRole}/fleetReady`));
    if (otherSnap.exists() && otherSnap.val() === true) {
      updates[`${base}/status`] = 'playing';
    }

    await update(ref(db), updates);
  }

  async pushShot({ shotIndex, r, c, attacker, result, sunkShipId = '', nextTurn, winner = '' }) {
    if (!this.activeRoomCode || !this.myUid) {
      throw new Error('Bạn chưa ở trong phòng Online.');
    }
    const db = this._requireDb();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/shots/${shotIndex}`]: {
        r,
        c,
        attacker,
        result,
        sunkShipId: sunkShipId || '',
        uid: this.myUid,
        ts: Date.now(),
      },
      [`${base}/turn`]: nextTurn,
    };

    if (winner) {
      updates[`${base}/winner`] = winner;
      updates[`${base}/endReason`] = 'all_sunk';
      updates[`${base}/status`] = 'finished';
    }

    await update(ref(db), updates);
  }

  async surrender(winnerRole) {
    if (!this.activeRoomCode) return;
    const db = this._requireDb();
    await update(ref(db, `${ROOT_PATH}/${this.activeRoomCode}`), {
      winner: winnerRole,
      endReason: 'surrender',
      status: 'finished',
    });
  }

  async setRematch(wantRematch) {
    if (!this.activeRoomCode || !this.myRole) return;
    const db = this._requireDb();
    await set(
      ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myRole}/rematch`),
      Boolean(wantRematch)
    );
  }

  async startRematch(nextRound) {
    if (!this.activeRoomCode) return;
    const db = this._requireDb();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    await update(ref(db), {
      [`${base}/shots`]: null,
      [`${base}/turn`]: nextRound % 2 === 1 ? 'p1' : 'p2',
      [`${base}/winner`]: '',
      [`${base}/endReason`]: '',
      [`${base}/status`]: 'placing',
      [`${base}/round`]: nextRound,
      [`${base}/players/p1/fleetReady`]: false,
      [`${base}/players/p1/fleetJson`]: '',
      [`${base}/players/p1/rematch`]: false,
      [`${base}/players/p2/fleetReady`]: false,
      [`${base}/players/p2/fleetJson`]: '',
      [`${base}/players/p2/rematch`]: false,
    });
  }

  subscribeRoom(roomCode, { onRoomMeta, onShotAdded, onRoomDeleted } = {}) {
    const db = this._requireDb();
    this._clearListeners();

    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    const shotsRef = ref(db, `${ROOT_PATH}/${roomCode}/shots`);

    const unsubRoom = onValue(roomRef, (snapshot) => {
      if (!snapshot.exists()) {
        if (onRoomDeleted) onRoomDeleted();
        return;
      }
      const data = snapshot.val();
      if (onRoomMeta) {
        onRoomMeta({
          status: data.status,
          turn: data.turn || 'p1',
          winner: data.winner || '',
          endReason: data.endReason || '',
          round: data.round || 1,
          players: data.players || {},
          shotsCount: data.shots ? Object.keys(data.shots).length : 0,
        });
      }
    });

    const unsubShots = onChildAdded(shotsRef, (snapshot) => {
      const shot = snapshot.val();
      if (shot && onShotAdded) {
        onShotAdded(shot, snapshot.key);
      }
    });

    this.unsubscribers.push(unsubRoom, unsubShots);
  }

  async leaveRoom() {
    this._clearListeners();

    if (this.disconnectRef) {
      try {
        await this.disconnectRef.cancel();
      } catch {
        // Ignore
      }
      this.disconnectRef = null;
    }

    if (this.activeRoomCode && isFirebaseConfigured()) {
      const db = this._requireDb();
      const roomCode = this.activeRoomCode;
      const role = this.myRole;
      try {
        if (role === 'p1') {
          await remove(ref(db, `${ROOT_PATH}/${roomCode}`));
        } else if (role === 'p2') {
          await update(ref(db, `${ROOT_PATH}/${roomCode}`), { status: 'abandoned' });
        }
      } catch {
        // Ignore
      }
    }

    this.activeRoomCode = null;
    this.myRole = null;
  }

  _clearListeners() {
    this.unsubscribers.forEach((unsub) => {
      try {
        unsub();
      } catch {
        // Ignore
      }
    });
    this.unsubscribers = [];
  }
}
