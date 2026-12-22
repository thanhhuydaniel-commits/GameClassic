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
const ROOT_PATH = 'chessRooms';

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const idx = Math.floor(Math.random() * ROOM_ALPHABET.length);
    code += ROOM_ALPHABET[idx];
  }
  return code;
}

/**
 * ChessRoomService — Dedicated Firebase Realtime Database service for Chess (`chessRooms/$roomId`).
 * Roles: 'w' (White / Host) and 'b' (Black / Guest).
 * Completely isolated from Caro (`rooms/`) and Shooter (`shooterRooms/`).
 */
export class ChessRoomService {
  constructor() {
    this.activeRoomCode = null;
    this.myRole = null; // 'w' | 'b'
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
    const safeName = sanitizePlayerName(playerName, 'Quân Trắng');
    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    await set(roomRef, {
      status: 'waiting',
      turn: 'w',
      winner: '',
      endReason: '',
      round: 1,
      createdAt: now,
      players: {
        w: { uid: user.uid, name: safeName, ready: false, joinedAt: now },
      },
    });

    this.disconnectRef = onDisconnect(roomRef);
    await this.disconnectRef.remove();

    this.activeRoomCode = roomCode;
    this.myRole = 'w';
    this.myUid = user.uid;

    return { roomCode, role: 'w', uid: user.uid, name: safeName };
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
      throw new Error(`Không tìm thấy phòng Cờ Vua ${roomCode}.`);
    }

    const roomData = snap.val();

    // Re-enter if already White (Host)
    if (roomData.players?.w?.uid === user.uid) {
      this.activeRoomCode = roomCode;
      this.myRole = 'w';
      this.myUid = user.uid;
      return { roomCode, role: 'w', uid: user.uid, name: roomData.players.w.name || 'Quân Trắng' };
    }

    // Re-enter if already Black (Guest)
    if (roomData.players?.b?.uid === user.uid) {
      this.activeRoomCode = roomCode;
      this.myRole = 'b';
      this.myUid = user.uid;
      return { roomCode, role: 'b', uid: user.uid, name: roomData.players.b.name || 'Quân Đen' };
    }

    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, 'Quân Đen');
    const playerBRef = ref(db, `${ROOT_PATH}/${roomCode}/players/b`);
    const txResult = await runTransaction(playerBRef, (current) => {
      if (current !== null) return; // Slot already taken
      return { uid: user.uid, name: safeName, ready: false, joinedAt: now };
    });

    if (!txResult.committed) {
      throw new Error(`Phòng ${roomCode} đã đủ 2 người chơi.`);
    }

    this.disconnectRef = onDisconnect(ref(db, `${ROOT_PATH}/${roomCode}/status`));
    await this.disconnectRef.set('abandoned');

    this.activeRoomCode = roomCode;
    this.myRole = 'b';
    this.myUid = user.uid;

    return { roomCode, role: 'b', uid: user.uid, name: safeName };
  }

  async setReady(isReady) {
    if (!this.activeRoomCode || !this.myRole) return;
    const db = this._requireDb();
    await set(
      ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myRole}/ready`),
      Boolean(isReady)
    );
  }

  async startMatch() {
    if (!this.activeRoomCode || this.myRole !== 'w') {
      throw new Error('Chỉ chủ phòng (Quân Trắng) mới có thể bấm bắt đầu.');
    }
    const db = this._requireDb();
    await update(ref(db, `${ROOT_PATH}/${this.activeRoomCode}`), {
      status: 'playing',
    });
  }

  subscribeRoom(roomCode, { onRoomMeta, onMoveAdded, onRoomDeleted } = {}) {
    const db = this._requireDb();
    this._clearListeners();

    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    const movesRef = ref(db, `${ROOT_PATH}/${roomCode}/moves`);

    const unsubRoom = onValue(roomRef, (snapshot) => {
      if (!snapshot.exists()) {
        if (onRoomDeleted) onRoomDeleted();
        return;
      }
      const data = snapshot.val();
      if (onRoomMeta) {
        onRoomMeta({
          status: data.status,
          turn: data.turn || 'w',
          winner: data.winner || '',
          endReason: data.endReason || '',
          round: data.round || 1,
          players: data.players || {},
          movesCount: data.moves ? Object.keys(data.moves).length : 0,
        });
      }
    });

    const unsubMoves = onChildAdded(movesRef, (snapshot) => {
      const move = snapshot.val();
      if (move && onMoveAdded) {
        onMoveAdded(move, snapshot.key);
      }
    });

    this.unsubscribers.push(unsubRoom, unsubMoves);
  }

  async pushMove({ moveIndex, from, to, promotion = '', player, nextTurn, winner = '', endReason = '' }) {
    if (!this.activeRoomCode || !this.myUid) {
      throw new Error('Bạn chưa ở trong phòng Online.');
    }
    const db = this._requireDb();
    const safePromo = ['q', 'r', 'b', 'n'].includes(promotion) ? promotion : '';
    const updates = {
      [`${ROOT_PATH}/${this.activeRoomCode}/moves/${moveIndex}`]: {
        fromR: from.r,
        fromC: from.c,
        toR: to.r,
        toC: to.c,
        promotion: safePromo,
        player,
        uid: this.myUid,
        ts: Date.now(),
      },
      [`${ROOT_PATH}/${this.activeRoomCode}/turn`]: nextTurn,
    };

    if (winner) {
      updates[`${ROOT_PATH}/${this.activeRoomCode}/winner`] = winner;
      updates[`${ROOT_PATH}/${this.activeRoomCode}/endReason`] = endReason || '';
      updates[`${ROOT_PATH}/${this.activeRoomCode}/status`] = 'finished';
    }

    await update(ref(db), updates);
  }

  async resetRound(nextRound) {
    if (!this.activeRoomCode) return;
    const db = this._requireDb();
    await update(ref(db, `${ROOT_PATH}/${this.activeRoomCode}`), {
      moves: null,
      turn: 'w',
      winner: '',
      endReason: '',
      status: 'playing',
      round: nextRound,
    });
  }

  async surrender(winnerColor) {
    if (!this.activeRoomCode) return;
    const db = this._requireDb();
    await update(ref(db, `${ROOT_PATH}/${this.activeRoomCode}`), {
      winner: winnerColor,
      endReason: 'surrender',
      status: 'finished',
    });
  }

  async leaveRoom() {
    this._clearListeners();

    if (this.disconnectRef) {
      try {
        await this.disconnectRef.cancel();
      } catch {
        // Ignore cancel errors if already offline
      }
      this.disconnectRef = null;
    }

    if (this.activeRoomCode && isFirebaseConfigured()) {
      const db = this._requireDb();
      const roomCode = this.activeRoomCode;
      const role = this.myRole;
      try {
        if (role === 'w') {
          await remove(ref(db, `${ROOT_PATH}/${roomCode}`));
        } else if (role === 'b') {
          await update(ref(db, `${ROOT_PATH}/${roomCode}`), { status: 'abandoned' });
        }
      } catch {
        // Ignore cleanup errors when network drops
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
