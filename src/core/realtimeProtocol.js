// Both games use the existing RTDB input schema. Negative ts denotes a
// logical timestamp (match, guest tick, preferred axis), positive ts is V1.
const STRIDE = 1_000_000_000;
export function firebaseInput({ match, seq, preferAxis, ...input }) {
  return { ...input, ts: -(match * STRIDE + seq * 2 + Number(preferAxis === 'y')) };
}

export function readFirebaseInput({ ts, ...input }) {
  if (!Number.isSafeInteger(ts) || ts >= 0) return null;
  const frame = -ts % STRIDE;
  return {
    ...input, match: Math.floor(-ts / STRIDE), seq: Math.floor(frame / 2),
    preferAxis: frame % 2 ? 'y' : 'x',
  };
}

// Fixed 12 byte WebRTC input: game, match, frame, action counter and buttons.
export function encodeInput(input) {
  const view = new DataView(new ArrayBuffer(12));
  const park = 'resetSeq' in input;
  view.setUint8(0, park ? 1 : 2);
  view.setUint16(1, input.match);
  view.setUint32(3, input.seq);
  view.setUint32(7, park ? input.resetSeq : input.bombSeq);
  view.setUint8(11, park
    ? Number(input.left) | Number(input.right) << 1 | Number(input.jump) << 2
    : (input.dx + 1) | (input.dy + 1) << 2 | Number(input.preferAxis === 'y') << 4);
  return view.buffer;
}

export function decodeInput(buffer) {
  if (buffer.byteLength !== 12) return null;
  const view = new DataView(buffer);
  const kind = view.getUint8(0);
  const base = { t: 'input', match: view.getUint16(1), seq: view.getUint32(3) };
  const action = view.getUint32(7);
  const bits = view.getUint8(11);
  if (action > 999999) return null;
  if (kind === 1) return {
    ...base, resetSeq: action, left: !!(bits & 1), right: !!(bits & 2), jump: !!(bits & 4),
  };
  if (kind !== 2 || (bits & 3) === 3 || (bits >> 2 & 3) === 3) return null;
  return {
    ...base, bombSeq: action, dx: (bits & 3) - 1, dy: (bits >> 2 & 3) - 1,
    preferAxis: bits & 16 ? 'y' : 'x',
  };
}

// Every delta references a full, reliable keyframe, never another delta.
// Losing an unordered packet therefore doesn't invalidate subsequent frames.
export class SnapshotChannel {
  encode(snapshot, force = false, now = Date.now()) {
    const base = this.base;
    const match = snapshot.players[0].match;
    const full = force || !base || now - this.sentAt >= 1000 ||
      base.players[0].match !== match || base.status !== snapshot.status ||
      base.currentSet !== snapshot.currentSet || base.levelIndex !== snapshot.levelIndex ||
      base.totalResets !== snapshot.totalResets || base.players.length !== snapshot.players.length;
    if (full) {
      this.sentAt = now;
      this.base = snapshot;
      return { t: 'state', s: snapshot, match, now };
    }
    const s = { tickSeq: snapshot.tickSeq };
    for (const [key, value] of Object.entries(snapshot)) {
      if (key === 'players' || value === base[key]) continue;
      if (typeof value === 'object' && JSON.stringify(value) === JSON.stringify(base[key])) continue;
      s[key] = value;
    }
    s.players = snapshot.players.map((p, i) => {
      const changes = {};
      for (const key in p) if (p[key] !== base.players[i][key]) changes[key] = p[key];
      return changes;
    });
    return { t: 'delta', base: base.tickSeq, match, now, s };
  }

  decode(msg) {
    if (!Array.isArray(msg.s?.players)) return null;
    const { s, match, now } = msg;
    if (match < this.match || (match === this.match && s.tickSeq <= this.tick)) return null;
    let snapshot = s;
    if (msg.t === 'state') {
      this.base = s;
    } else {
      if (match !== this.match || this.base?.tickSeq !== msg.base) return null;
      snapshot = {
        ...this.base, ...s,
        players: s.players.map((changes, i) => ({ ...this.base.players[i], ...changes })),
      };
    }
    this.match = match;
    this.tick = s.tickSeq;
    return { ...snapshot, sentAt: now };
  }
}
