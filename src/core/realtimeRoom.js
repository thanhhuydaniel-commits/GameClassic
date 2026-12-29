import { get, onDisconnect, onValue, ref, set, update } from 'firebase/database';
import { RtcStarMesh } from './rtcMesh.js';
import { decodeInput, encodeInput, firebaseInput, readFirebaseInput, SnapshotChannel } from './realtimeProtocol.js';

// Shared by Park and Bomber. RTDB and RTC feed the same ordered input
// and snapshot consumers, including during a switch between transports.
export class RealtimeRoom {
  constructor(service, base, meta, { onInput, onStateUpdate, onNetworkStatusChange }) {
    const { myUid, isHost, hostUid } = service;
    const db = service._requireDb();
    this.db = db;
    this.base = base;
    this.inputPath = ref(db, base + '/inputs/' + myUid);
    this.snapshots = new SnapshotChannel();
    this.fbTick = -Infinity;
    this.forceFull = true;
    const park = base.startsWith('parkRooms/');
    const receive = (uid, input) => {
      if (input && (park ? 'resetSeq' in input : 'bombSeq' in input)) onInput?.(uid, input);
    };
    this.mesh = new RtcStarMesh({
      db, rtcBasePath: base + '/rtc', myUid, isHost, hostUid,
      onMessage: (uid, msg) => {
        if (isHost) {
          if (msg instanceof ArrayBuffer) receive(uid, decodeInput(msg));
          return;
        }
        if (msg.t !== 'delta' && msg.t !== 'state') return;
        const snapshot = this.snapshots.decode(msg);
        if (snapshot) onStateUpdate?.(snapshot);
      },
      onPeerOpen: () => { this.forceFull = true; },
      onStatusChange: onNetworkStatusChange,
    });
    this.mesh.start();
    // Avoid replaying obsolete queued writes after an RTDB outage.
    service.unsubscribers.push(onValue(ref(db, '.info/connected'), snap => {
      this.connected = snap.val() === true;
    }));
    if (isHost) {
      service.unsubscribers.push(onValue(ref(db, base + '/inputs'), snap => {
        for (const [uid, input] of Object.entries(snap.val() || {})) {
          receive(uid, readFirebaseInput(input));
        }
      }));
    } else {
      service.unsubscribers.push(onValue(ref(db, base + '/state'), snap => {
        if (!snap.exists()) return;
        meta.state = snap.val();
        onStateUpdate?.(meta.state);
      }));
      this.watchPresence(service, meta);
    }
  }

  sendInput(input) {
    if (this.mesh.sendToHost(encodeInput(input), { reliable: true })) return;
    if (this.connected === false) return;
    set(this.inputPath, firebaseInput(input)).catch(() => {});
  }

  async publish(snapshot, { forceFirebase, getFirebaseSnapshot }) {
    if (!snapshot.players.length) return;
    const phase = [snapshot.players[0].match, snapshot.status, snapshot.currentSet, snapshot.levelIndex].join('/');
    const important = forceFirebase || phase !== this.phase;
    this.phase = phase;
    let allSent = false;
    if (this.mesh.isP2PReady()) {
      const msg = this.snapshots.encode(snapshot, important || this.forceFull);
      this.forceFull = false;
      const full = msg.t === 'state';
      const result = this.mesh.broadcast(msg, { reliable: full });
      allSent = result.allSent;
      if (full && result.sentCount === 0) this.forceFull = true;
    }
    if (!important && (allSent || this.connected === false || snapshot.tickSeq - this.fbTick < 4)) return;
    this.fbTick = snapshot.tickSeq;
    const state = getFirebaseSnapshot();
    const progress = 'levelIndex' in state ? { currentLevel: state.levelIndex } : { currentSet: state.currentSet };
    await update(ref(this.db, this.base), { state, status: state.status, ...progress });
  }

  // Firebase runs onDisconnect removals once. Reclaim only our original
  // seat in the same active match, and re-arm cleanup for the next outage.
  watchPresence(service, meta) {
    let offline = false;
    let member;
    const { myUid, hostUid } = service;
    const { db, base } = this;
    const player = 'players/' + myUid;
    service.unsubscribers.push(onValue(ref(db, base + '/' + player), snap => {
      if (snap.exists()) member = snap.val();
    }));
    service.unsubscribers.push(onValue(ref(db, '.info/connected'), async snap => {
      if (!snap.val()) {
        offline = true;
        return;
      }
      if (!offline || !member) return;
      offline = false;
      const match = meta.matchSeq;
      const seat = member;
      try {
        const room = (await get(ref(db, base))).val();
        if (this.mesh.destroyed || room?.hostUid !== hostUid || room.matchSeq !== match ||
            room.players?.[myUid] || room.status === 'waiting') return;
        const participants = JSON.parse(room.state?.playersJson || '[]');
        if (!participants.some(p => p.id === myUid)) return;
        const color = 'usedColors/' + seat.color;
        if (room.usedColors?.[seat.color]) return;
        const paths = [player, color, 'inputs/' + myUid, 'rtc/' + myUid];
        const cleanups = paths.map(path => onDisconnect(ref(db, base + '/' + path)));
        service.disconnectRefs.push(...cleanups);
        await Promise.all(cleanups.map(task => task.remove()));
        if (this.mesh.destroyed) return;
        await update(ref(db, base), { [player]: seat, [color]: myUid });
      } catch (error) {
        console.warn('Game Bui: không thể khôi phục chỗ trong phòng', error.code);
      }
    }));
  }
}
