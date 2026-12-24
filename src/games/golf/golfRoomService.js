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
import {
  MIN_PLAYERS,
  MAX_PLAYERS,
  HOLE_COUNT_OPTIONS,
  PLAYER_COLORS,
  TEAM_MODES,
  TEAMS,
} from './golfConstants.js';

export { normalizeRoomCode, sanitizePlayerName };

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOT_PATH = 'golfRooms';
const FB_STATE_THROTTLE_MS = 90;

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 5; i += 1) {
    code += ROOM_ALPHABET[Math.floor(Math.random() * ROOM_ALPHABET.length)];
  }
  return code;
}

function pickBalancedTeam(playersMap, teamMode) {
  if (teamMode === TEAM_MODES.SOLO) return TEAMS.SOLO;
  const list = Object.values(playersMap || {});
  const redCount = list.filter((p) => p.team === TEAMS.RED).length;
  const blueCount = list.filter((p) => p.team === TEAMS.BLUE).length;
  return redCount <= blueCount ? TEAMS.RED : TEAMS.BLUE;
}

/**
 * GolfRoomService — Dedicated Firebase RTDB + WebRTC P2P Star-Mesh service for Mini Golf (`golfRooms/$roomId`).
 * Supports 2–6 players (Solo / 2v2 / 3v3), exclusive color claiming via `usedColors/$colorId`,
 * team balancing validation, P2P 30Hz state broadcast + instant (<5ms) shots, non-blocking fallback,
 * and unanimous N/N rematch voting.
 */
export class GolfRoomService {
  constructor() {
    this.activeRoomCode = null;
    this.myUid = null;
    this.hostUid = null;
    this.isHost = false;
    this.myColor = null;
    this.unsubscribers = [];
    this.disconnectRefs = [];
    this.rtcMesh = null;

    this._onShotReceived = null;
    this._onStateUpdate = null;
    this._onNetworkStatusChange = null;
    this._lastShotSeqByUid = new Map();
    this._lastFbStateAt = 0;
    this._lastFbStatus = '';
    this._lastFbHoleIndex = -1;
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

  canStartMatch(roomData) {
    if (!roomData || !roomData.players) {
      return { ok: false, reason: 'Chưa có người chơi trong phòng.' };
    }
    const players = Object.values(roomData.players);
    const count = players.length;
    const teamMode = roomData.config?.teamMode || TEAM_MODES.SOLO;

    if (teamMode === TEAM_MODES.TEAM_2V2) {
      const red = players.filter((p) => p.team === TEAMS.RED).length;
      const blue = players.filter((p) => p.team === TEAMS.BLUE).length;
      if (count !== 4 || red !== 2 || blue !== 2) {
        return { ok: false, reason: `Chế độ 2v2 cần đủ 4 người cân 2 Đỏ – 2 Xanh (hiện ${red} Đỏ / ${blue} Xanh).` };
      }
    } else if (teamMode === TEAM_MODES.TEAM_3V3) {
      const red = players.filter((p) => p.team === TEAMS.RED).length;
      const blue = players.filter((p) => p.team === TEAMS.BLUE).length;
      if (count !== 6 || red !== 3 || blue !== 3) {
        return { ok: false, reason: `Chế độ 3v3 cần đủ 6 người cân 3 Đỏ – 3 Xanh (hiện ${red} Đỏ / ${blue} Xanh).` };
      }
    } else if (count < MIN_PLAYERS) {
      return { ok: false, reason: `Cần tối thiểu ${MIN_PLAYERS} người chơi để bắt đầu.` };
    }

    if (!players.every((p) => p.ready === true)) {
      return { ok: false, reason: 'Tất cả người chơi phải bấm Sẵn sàng trước khi bắt đầu.' };
    }

    return { ok: true, reason: '' };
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

    if (this.isHost && msg.t === 'shot') {
      this._emitUniqueShot(fromUid, msg);
      return;
    }

    if (!this.isHost && msg.t === 'state' && msg.s && this._onStateUpdate) {
      this._onStateUpdate(msg.s);
    }
  }

  _emitUniqueShot(uid, shot) {
    if (!shot || !this._onShotReceived) return;
    const seq = Math.floor(Number(shot.shotSeq) || 0);
    const prevSeq = this._lastShotSeqByUid.get(uid) || 0;
    if (seq <= prevSeq) return;
    this._lastShotSeqByUid.set(uid, seq);
    this._onShotReceived(uid, {
      holeIndex: Math.floor(Number(shot.holeIndex) || 0),
      shotSeq: seq,
      vx: Number(shot.vx) || 0,
      vy: Number(shot.vy) || 0,
      ts: Number(shot.ts) || Date.now(),
    });
  }

  async createRoom({ playerName, colorId, teamMode = TEAM_MODES.SOLO, holeCount = 6, collision = true } = {}) {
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
    const safeMode = Object.values(TEAM_MODES).includes(teamMode) ? teamMode : TEAM_MODES.SOLO;
    const safeHoles = HOLE_COUNT_OPTIONS.includes(holeCount) ? holeCount : 6;
    const initialTeam = safeMode === TEAM_MODES.SOLO ? TEAMS.SOLO : TEAMS.RED;
    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);

    await set(roomRef, {
      hostUid: user.uid,
      status: 'waiting',
      config: {
        teamMode: safeMode,
        holeCount: safeHoles,
        collision: Boolean(collision),
      },
      currentHole: 0,
      matchSeq: 1,
      createdAt: now,
      usedColors: {
        [safeColor]: user.uid,
      },
      players: {
        [user.uid]: {
          name: safeName,
          color: safeColor,
          team: initialTeam,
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

    return { roomCode, uid: user.uid, isHost: true, colorId: safeColor, team: initialTeam };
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
      throw new Error(`Không tìm thấy phòng Mini Golf ${roomCode}.`);
    }

    const data = snap.val();
    const existingPlayers = data.players || {};
    const existingCount = Object.keys(existingPlayers).length;
    const teamMode = data.config?.teamMode || TEAM_MODES.SOLO;
    const maxCap = teamMode === TEAM_MODES.TEAM_2V2 ? 4 : MAX_PLAYERS;

    if (existingPlayers[user.uid]) {
      this.activeRoomCode = roomCode;
      this.myUid = user.uid;
      this.hostUid = data.hostUid;
      this.isHost = data.hostUid === user.uid;
      this.myColor = existingPlayers[user.uid].color;
      return {
        roomCode,
        uid: user.uid,
        isHost: this.isHost,
        colorId: this.myColor,
        team: existingPlayers[user.uid].team || TEAMS.SOLO,
      };
    }

    if (data.status !== 'waiting') {
      throw new Error(`Phòng ${roomCode} đang trong trận, không thể vào giữa chừng.`);
    }
    if (existingCount >= maxCap) {
      throw new Error(`Phòng ${roomCode} đã đủ tối đa ${maxCap} người chơi.`);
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

    const assignedTeam = pickBalancedTeam(existingPlayers, teamMode);
    const now = Date.now();
    const safeName = sanitizePlayerName(playerName, `Người chơi ${existingCount + 1}`);
    const playerRef = ref(db, `${ROOT_PATH}/${roomCode}/players/${user.uid}`);
    await set(playerRef, {
      name: safeName,
      color: claimedColor,
      team: assignedTeam,
      ready: false,
      rematch: false,
      joinedAt: now,
    });

    const dPlayer = onDisconnect(playerRef);
    const dColor = onDisconnect(ref(db, `${ROOT_PATH}/${roomCode}/usedColors/${claimedColor}`));
    const dShot = onDisconnect(ref(db, `${ROOT_PATH}/${roomCode}/shots/${user.uid}`));
    await dPlayer.remove();
    await dColor.remove();
    await dShot.remove();
    this.disconnectRefs.push(dPlayer, dColor, dShot);

    this.activeRoomCode = roomCode;
    this.myUid = user.uid;
    this.hostUid = data.hostUid;
    this.isHost = data.hostUid === user.uid;
    this.myColor = claimedColor;

    return { roomCode, uid: user.uid, isHost: this.isHost, colorId: claimedColor, team: assignedTeam };
  }

  async changeColor(newColorId) {
    if (!this.activeRoomCode || !this.myUid || newColorId === this.myColor) return false;
    if (!PLAYER_COLORS.some((c) => c.id === newColorId)) return false;

    const db = this._requireDb();
    const roomCode = this.activeRoomCode;
    const oldColor = this.myColor;

    const newColorRef = ref(db, `${ROOT_PATH}/${roomCode}/usedColors/${newColorId}`);
    const tx = await runTransaction(newColorRef, (cur) => (cur === null ? this.myUid : undefined));
    if (!tx.committed) return false;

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

  async changeTeam(newTeam) {
    if (!this.activeRoomCode || !this.myUid) return false;
    if (!Object.values(TEAMS).includes(newTeam)) return false;
    const db = this._requireDb();
    await set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/players/${this.myUid}/team`), newTeam);
    return true;
  }

  async updateConfig({ teamMode = TEAM_MODES.SOLO, holeCount = 6, collision = true }) {
    if (!this.activeRoomCode || !this.isHost) return;
    const db = this._requireDb();
    const safeMode = Object.values(TEAM_MODES).includes(teamMode) ? teamMode : TEAM_MODES.SOLO;
    const safeHoles = HOLE_COUNT_OPTIONS.includes(holeCount) ? holeCount : 6;
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;

    const updates = {
      [`${base}/config`]: {
        teamMode: safeMode,
        holeCount: safeHoles,
        collision: Boolean(collision),
      },
    };

    // Rebalance player teams when switching between solo and team modes
    const playersSnap = await get(ref(db, `${base}/players`));
    if (playersSnap.exists()) {
      const entries = Object.entries(playersSnap.val()).sort(
        (a, b) => (a[1].joinedAt || 0) - (b[1].joinedAt || 0)
      );
      entries.forEach(([uid, pl], idx) => {
        if (safeMode === TEAM_MODES.SOLO) {
          if (pl.team !== TEAMS.SOLO) updates[`${base}/players/${uid}/team`] = TEAMS.SOLO;
        } else if (pl.team !== TEAMS.RED && pl.team !== TEAMS.BLUE) {
          updates[`${base}/players/${uid}/team`] = idx % 2 === 0 ? TEAMS.RED : TEAMS.BLUE;
        }
      });
    }

    await update(ref(db), updates);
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

    const check = this.canStartMatch(roomSnap.val());
    if (!check.ok) {
      throw new Error(check.reason);
    }

    this._lastShotSeqByUid.clear();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentHole`]: 0,
      [`${base}/shots`]: null,
    };
    if (initialSnapshot) {
      updates[`${base}/state`] = initialSnapshot;
      this._lastFbStatus = initialSnapshot.status || 'playing';
      this._lastFbHoleIndex = initialSnapshot.holeIndex || 0;
      if (this.rtcMesh) {
        this.rtcMesh.broadcast({ t: 'state', s: initialSnapshot });
      }
    }
    await update(ref(db), updates);
  }

  /**
   * Guest sends shot instantly over P2P DataChannel (<5ms); automatic non-blocking Firebase fallback.
   */
  sendShot({ holeIndex = 0, shotSeq = 1, vx = 0, vy = 0 } = {}) {
    if (!this.activeRoomCode || !this.myUid) return Promise.resolve();
    const payload = {
      holeIndex: Math.max(0, Math.min(8, Math.floor(holeIndex))),
      shotSeq: Math.max(1, Math.floor(shotSeq)),
      vx: Math.max(-1000, Math.min(1000, Math.round(vx * 10) / 10)),
      vy: Math.max(-1000, Math.min(1000, Math.round(vy * 10) / 10)),
      ts: Date.now(),
    };

    if (!this.isHost && this.rtcMesh?.sendToHost({ t: 'shot', ...payload })) {
      return Promise.resolve();
    }

    const db = this._requireDb();
    set(ref(db, `${ROOT_PATH}/${this.activeRoomCode}/shots/${this.myUid}`), payload).catch(() => {});
    return Promise.resolve();
  }

  /**
   * Host publishes 30Hz ball positions over P2P DataChannel with non-blocking throttled Firebase fallback.
   */
  publishState(snapshot, { forceFirebase = false } = {}) {
    if (!this.activeRoomCode || !this.isHost || !snapshot) return Promise.resolve();
    const now = Date.now();

    let p2pResult = { sentCount: 0, totalPeers: 0, allSent: false };
    if (this.rtcMesh) {
      p2pResult = this.rtcMesh.broadcast({ t: 'state', s: snapshot });
    }

    const importantChange =
      snapshot.status !== this._lastFbStatus || snapshot.holeIndex !== this._lastFbHoleIndex;
    const needFb =
      forceFirebase ||
      importantChange ||
      (!p2pResult.allSent && now - this._lastFbStateAt >= FB_STATE_THROTTLE_MS);

    if (needFb) {
      this._lastFbStateAt = now;
      this._lastFbStatus = snapshot.status;
      this._lastFbHoleIndex = snapshot.holeIndex;
      const db = this._requireDb();
      const base = `${ROOT_PATH}/${this.activeRoomCode}`;
      update(ref(db), {
        [`${base}/state`]: snapshot,
        [`${base}/status`]: snapshot.status,
        [`${base}/currentHole`]: snapshot.holeIndex,
      }).catch(() => {});
    }

    return Promise.resolve();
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
    this._lastShotSeqByUid.clear();
    const db = this._requireDb();
    const base = `${ROOT_PATH}/${this.activeRoomCode}`;
    const updates = {
      [`${base}/status`]: 'playing',
      [`${base}/currentHole`]: 0,
      [`${base}/matchSeq`]: matchSeq,
      [`${base}/shots`]: null,
    };
    if (initialSnapshot) {
      updates[`${base}/state`] = initialSnapshot;
      this._lastFbStatus = initialSnapshot.status || 'playing';
      this._lastFbHoleIndex = initialSnapshot.holeIndex || 0;
      if (this.rtcMesh) {
        this.rtcMesh.broadcast({ t: 'state', s: initialSnapshot });
      }
    }
    playerUids.forEach((uid) => {
      updates[`${base}/players/${uid}/rematch`] = false;
    });
    await update(ref(db), updates);
  }

  subscribeRoom(roomCode, { onRoomUpdate, onShotReceived, onStateUpdate, onRoomDeleted, onNetworkStatusChange } = {}) {
    const db = this._requireDb();
    this._clearListeners();

    this._onShotReceived = onShotReceived || null;
    this._onStateUpdate = onStateUpdate || null;
    this._onNetworkStatusChange = onNetworkStatusChange || null;
    this._initRtcMesh(roomCode);

    const roomRef = ref(db, `${ROOT_PATH}/${roomCode}`);
    const unsubRoom = onValue(roomRef, (snap) => {
      if (!snap.exists()) {
        if (onRoomDeleted) onRoomDeleted();
        return;
      }
      const data = snap.val();
      if (this.isHost && this.rtcMesh) {
        const guestUids = Object.keys(data.players || {}).filter((uid) => uid !== this.myUid);
        this.rtcMesh.syncPeers(guestUids);
      }
      if (onRoomUpdate) onRoomUpdate(data);
    });
    this.unsubscribers.push(unsubRoom);

    if (onShotReceived) {
      const unsubShots = onValue(ref(db, `${ROOT_PATH}/${roomCode}/shots`), (snap) => {
        if (!snap.exists()) return;
        const shots = snap.val();
        Object.entries(shots).forEach(([uid, shot]) => {
          this._emitUniqueShot(uid, shot);
        });
      });
      this.unsubscribers.push(unsubShots);
    }

    if (onStateUpdate) {
      const unsubState = onValue(ref(db, `${ROOT_PATH}/${roomCode}/state`), (snap) => {
        if (snap.exists()) onStateUpdate(snap.val());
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
    this._onShotReceived = null;
    this._onStateUpdate = null;
    this._onNetworkStatusChange = null;
    this._lastShotSeqByUid.clear();
    this._lastFbStateAt = 0;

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
          await remove(ref(db, `${ROOT_PATH}/${code}/shots/${this.myUid}`));
          if (this.myColor) {
            await remove(ref(db, `${ROOT_PATH}/${code}/usedColors/${this.myColor}`));
          }
        }
      } catch {
        // Ignore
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
