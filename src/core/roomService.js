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
import { ensureAnonymousUser, getFirebaseServices, isFirebaseConfigured } from './firebase.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_LENGTH = 5;

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const idx = Math.floor(Math.random() * ROOM_ALPHABET.length);
    code += ROOM_ALPHABET[idx];
  }
  return code;
}

export function normalizeRoomCode(raw) {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);
}

export function sanitizePlayerName(raw, fallback = 'Người chơi') {
  const cleaned = String(raw || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 18);
  return cleaned || fallback;
}

/**
 * Reusable multiplayer room service for turn-based board games (Caro, Chess, etc.).
 * Supports temporary player nicknames, Ready checks in waiting room, move deltas via onChildAdded,
 * and automatic stale-room cleanup with onDisconnect().
 */
export class RoomService {
  constructor() {
    this.activeRoomCode = null;
    this.myRole = null; // 'X' | 'O'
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

  async createRoom(gameType = 'caro', playerName = '') {
    const db = this._requireDb();
    const user = await ensureAnonymousUser();
    await this.leaveRoom();

    let roomCode = '';
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const candidate = generateRoomCode();
      const snap = await get(ref(db, `rooms/${candidate}`));
      if (!snap.exists()) {
        roomCode = candidate;
        break;
      }
    }

    if (!roomCode) {
      throw new Error('Không thể tạo mã phòng lúc này, hãy thử lại.');
    }

    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, 'Người chơi X');
    const roomRef = ref(db, `rooms/${roomCode}`);
    await set(roomRef, {
      game: gameType,
      status: 'waiting',
      turn: 'X',
      winner: '',
      round: 1,
      createdAt: now,
      players: {
        X: { uid: user.uid, name: safeName, ready: false, joinedAt: now },
      },
      rematch: {
        X: false,
        O: false,
      },
    });

    this.disconnectRef = onDisconnect(roomRef);
    await this.disconnectRef.remove();

    this.activeRoomCode = roomCode;
    this.myRole = 'X';
    this.myUid = user.uid;

    return { roomCode, role: 'X', uid: user.uid, name: safeName };
  }

  async joinRoom(rawCode, expectedGame = 'caro', playerName = '') {
    const db = this._requireDb();
    const user = await ensureAnonymousUser();
    const roomCode = normalizeRoomCode(rawCode);

    if (roomCode.length < 4) {
      throw new Error('Mã phòng không hợp lệ (cần 4–6 ký tự).');
    }

    await this.leaveRoom();

    const roomRef = ref(db, `rooms/${roomCode}`);
    const snap = await get(roomRef);
    if (!snap.exists()) {
      throw new Error(`Không tìm thấy phòng ${roomCode}.`);
    }

    const roomData = snap.val();
    if (roomData.game !== expectedGame) {
      throw new Error(`Phòng ${roomCode} thuộc trò chơi khác.`);
    }

    // Re-enter if already Player X
    if (roomData.players?.X?.uid === user.uid) {
      this.activeRoomCode = roomCode;
      this.myRole = 'X';
      this.myUid = user.uid;
      return { roomCode, role: 'X', uid: user.uid, name: roomData.players.X.name || 'Người chơi X' };
    }

    // Re-enter if already Player O
    if (roomData.players?.O?.uid === user.uid) {
      this.activeRoomCode = roomCode;
      this.myRole = 'O';
      this.myUid = user.uid;
      return { roomCode, role: 'O', uid: user.uid, name: roomData.players.O.name || 'Người chơi O' };
    }

    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, 'Người chơi O');
    const playerORef = ref(db, `rooms/${roomCode}/players/O`);
    const txResult = await runTransaction(playerORef, (current) => {
      if (current !== null) return; // Slot already taken
      return { uid: user.uid, name: safeName, ready: false, joinedAt: now };
    });

    if (!txResult.committed) {
      throw new Error(`Phòng ${roomCode} đã đủ 2 người chơi.`);
    }

    // Stay in 'waiting' status until both players click Ready and host clicks Start
    this.disconnectRef = onDisconnect(ref(db, `rooms/${roomCode}/status`));
    await this.disconnectRef.set('abandoned');

    this.activeRoomCode = roomCode;
    this.myRole = 'O';
    this.myUid = user.uid;

    return { roomCode, role: 'O', uid: user.uid, name: safeName };
  }

  async setReady(isReady) {
    if (!this.activeRoomCode || !this.myRole) return;
    const db = this._requireDb();
    await set(ref(db, `rooms/${this.activeRoomCode}/players/${this.myRole}/ready`), Boolean(isReady));
  }

  async startMatch() {
    if (!this.activeRoomCode || this.myRole !== 'X') {
      throw new Error('Chỉ chủ phòng (Quân X) mới có thể bấm bắt đầu.');
    }
    const db = this._requireDb();
    await update(ref(db, `rooms/${this.activeRoomCode}`), {
      status: 'playing',
    });
  }

  subscribeRoom(roomCode, { onRoomMeta, onMoveAdded, onRoomDeleted }) {
    const db = this._requireDb();
    this._clearListeners();

    const roomRef = ref(db, `rooms/${roomCode}`);
    const movesRef = ref(db, `rooms/${roomCode}/moves`);

    const unsubRoom = onValue(roomRef, (snapshot) => {
      if (!snapshot.exists()) {
        if (onRoomDeleted) onRoomDeleted();
        return;
      }
      const data = snapshot.val();
      if (onRoomMeta) {
        onRoomMeta({
          status: data.status,
          turn: data.turn,
          winner: data.winner || '',
          round: data.round || 1,
          players: data.players || {},
          rematch: data.rematch || { X: false, O: false },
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

  async pushMove({ moveIndex, r, c, player, nextTurn, winner = '' }) {
    if (!this.activeRoomCode || !this.myUid) {
      throw new Error('Bạn chưa ở trong phòng Online.');
    }
    const db = this._requireDb();
    const updates = {
      [`rooms/${this.activeRoomCode}/moves/${moveIndex}`]: {
        r,
        c,
        player,
        uid: this.myUid,
        ts: Date.now(),
      },
      [`rooms/${this.activeRoomCode}/turn`]: nextTurn,
    };

    if (winner) {
      updates[`rooms/${this.activeRoomCode}/winner`] = winner;
      updates[`rooms/${this.activeRoomCode}/status`] = 'finished';
    }

    await update(ref(db), updates);
  }

  async resetRound(nextRound) {
    if (!this.activeRoomCode) return;
    const db = this._requireDb();
    await update(ref(db, `rooms/${this.activeRoomCode}`), {
      moves: null,
      turn: nextRound % 2 === 1 ? 'X' : 'O',
      winner: '',
      status: 'playing',
      round: nextRound,
      rematch: { X: false, O: false },
    });
  }

  async surrender(winnerRole) {
    if (!this.activeRoomCode) return;
    const db = this._requireDb();
    await update(ref(db, `rooms/${this.activeRoomCode}`), {
      winner: winnerRole,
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
        if (role === 'X') {
          await remove(ref(db, `rooms/${roomCode}`));
        } else if (role === 'O') {
          await update(ref(db, `rooms/${roomCode}`), { status: 'abandoned' });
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
