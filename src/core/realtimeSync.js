export const STEP_MS = 1000 / 60;
const MAX_PENDING = 18; // 300 ms. Do not simulate indefinitely on a dead link.

// Input changes arrive immediately. Keep short presses even if both edges
// arrive before the next host tick. Only acknowledge a consumed sample.
export class HostInputs {
  constructor(match) {
    this.match = match;
    this.slots = new Map();
  }

  receive(uid, input, now = performance.now()) {
    if (!input || input.match !== this.match || !Number.isSafeInteger(input.seq) ||
        input.seq <= 0 || input.seq >= 500_000_000) return;
    let slot = this.slots.get(uid);
    if (!slot) {
      slot = { queue: [], latest: 0 };
      this.slots.set(uid, slot);
    }
    if (input.seq <= slot.latest) return;
    slot.latest = input.seq;
    slot.received = now;
    if (slot.queue.length >= 8) slot.queue.shift();
    slot.queue.push(input);
  }

  consume(player, now = performance.now()) {
    const slot = this.slots.get(player.id);
    if (!slot || now - slot.received > 500) {
      if (slot) slot.queue.length = 0;
      return {};
    }
    if (slot.queue.length) {
      slot.current = slot.queue.shift();
      player.ack = slot.current.seq;
      player.held = 0;
    } else {
      player.held = (player.held || 0) + 1;
    }
    return slot.current || {};
  }
}

export class SnapshotBuffer {
  constructor() {
    this.frames = [];
    this.jitter = 0;
  }

  push(state, sentAt, network, now = Date.now()) {
    const synced = Number.isFinite(sentAt) && Number.isFinite(network.clockOffsetMs);
    const time = synced ? sentAt - network.clockOffsetMs : now;
    const prev = this.frames.at(-1);
    if (prev && (synced !== prev.synced || now - prev.arrived > 400 || time < prev.time)) {
      this.frames.length = 0;
      this.cursor = null;
      this.jitter = 0;
    } else if (prev) {
      const variation = Math.abs(now - prev.arrived - (state.tickSeq - prev.state.tickSeq) * STEP_MS);
      this.jitter += (variation - this.jitter) * 0.15;
    }
    const spacing = sentAt ? 40 : 80;
    this.delay = spacing + Math.min(65, this.jitter * 2) + (synced ? (network.rttMs || 0) / 2 : 0);
    this.frames.push({ state, time, arrived: now, synced });
    if (this.frames.length > 20) this.frames.shift();
  }

  sample(now = Date.now()) {
    if (!this.frames.length) return null;
    // A spike in jitter can increase the delay. Pause the playback cursor
    // until time catches up instead of rewinding a moving player.
    const time = Math.max(this.cursor ?? -Infinity, now - this.delay);
    this.cursor = time;
    let i = 1;
    while (i < this.frames.length && this.frames[i].time < time) i++;
    const a = this.frames[i - 1];
    const b = this.frames[i] || a;
    const alpha = Math.max(0, Math.min(1, (time - a.time) / Math.max(1, b.time - a.time)));
    return (key, item) => {
      const from = a.state[key]?.find(p => p.id === item.id);
      const to = b.state[key]?.find(p => p.id === item.id);
      if (!from || !to || item.alive === false || item.enteredDoor) return item;
      return { ...item, x: from.x + (to.x - from.x) * alpha, y: from.y + (to.y - from.y) * alpha };
    };
  }
}

export class GuestSync {
  constructor(model, uid, match) {
    this.model = model;
    this.prediction = new model.constructor();
    this.uid = uid;
    this.match = match;
    this.tick = -1;
    this.seq = 0;
    this.accumulator = 0;
    this.pending = [];
    this.buffer = new SnapshotBuffer();
    this.offsetX = this.offsetY = 0;
    this.debug = globalThis.location && new URLSearchParams(location.search).has('netdebug');
    this.lastReport = performance.now();
    this.frames = this.snapshots = this.maxCorrection = 0;
  }

  accept(snapshot, network = {}, now = Date.now()) {
    if (!snapshot || !Number.isSafeInteger(snapshot.tickSeq) || snapshot.tickSeq <= this.tick) return null;
    let players = snapshot.players;
    if (!players) {
      try { players = JSON.parse(snapshot.playersJson); } catch { return null; }
    }
    if (!Array.isArray(players) || players[0]?.match !== this.match) return null;
    const me = players.find(p => p?.id === this.uid);
    if (!me) return null;
    const phase = [snapshot.levelIndex, snapshot.totalResets, snapshot.currentSet, snapshot.status,
      me.alive, me.enteredDoor, snapshot.status === 'playing' && snapshot.intermissionRemainingMs > 0].join('/');
    const reset = phase !== this.phase || now - this.lastArrival > 400;
    this.phase = phase;
    this.lastArrival = now;
    this.tick = snapshot.tickSeq;
    this.snapshots++;
    const old = this.predicted;
    if (reset) {
      this.buffer = new SnapshotBuffer();
      this.pending.length = 0;
      this.offsetX = this.offsetY = 0;
      this.lastSignature = null;
      this.accumulator = 0;
    }
    const full = { ...snapshot, players };
    const state = this.model.applySnapshot(full);
    this.buffer.push(state, snapshot.sentAt, network, now);
    this.prediction.applySnapshot(full);
    this.predicted = this.prediction.players.find(p => p.id === this.uid);

    // Host repeats held input between heartbeats. Remove those steps too,
    // but never cross an unacknowledged direction or button change.
    const ack = me.ack || 0;
    this.seq = Math.max(this.seq, ack);
    this.pending = this.pending.filter(f => f.seq > ack &&
      (f.changedAt > ack || f.seq > ack + (me.held || 0)));
    for (const frame of this.pending) this.prediction.predictStep(this.uid, frame.input, STEP_MS);

    if (!reset && old && this.predicted) {
      const dx = old.x - this.predicted.x;
      const dy = old.y - this.predicted.y;
      this.maxCorrection = Math.max(this.maxCorrection, Math.hypot(dx, dy));
      this.offsetX += dx;
      this.offsetY += dy;
      if (Math.hypot(this.offsetX, this.offsetY) > (this.predicted.w || 0.9)) {
        this.offsetX = this.offsetY = 0;
      }
    }
    return state;
  }

  advance(dtMs, input, send) {
    if (!this.predicted) return;
    this.accumulator += Math.min(100, dtMs);
    const signature = JSON.stringify(input);
    const active = input.left || input.right || input.jump || input.dx || input.dy;
    while (this.accumulator + 1e-6 >= STEP_MS) {
      this.accumulator -= STEP_MS;
      this.seq++;
      const changed = signature !== this.lastSignature;
      if (changed) this.changedAt = this.seq;
      if (changed || this.seq - this.lastSent >= (active ? 6 : 24)) {
        this.lastSent = this.seq;
        this.lastSignature = signature;
        send({ ...input, seq: this.seq, match: this.match });
      }
      const atLimit = this.pending.length >= MAX_PENDING;
      if (atLimit) this.pending.shift();
      this.pending.push({ seq: this.seq, changedAt: this.changedAt, input });
      if (!atLimit) {
        this.prediction.predictStep(this.uid, input, STEP_MS);
      }
    }
  }

  render(dtMs, network) {
    const state = this.model.getState();
    const sample = this.buffer.sample();
    if (!sample) return state;
    const decay = Math.exp(-dtMs / 45);
    this.offsetX *= decay;
    this.offsetY *= decay;
    state.players = state.players.map(p => {
      if (p.id !== this.uid) return sample('players', p);
      const pred = this.predicted;
      if (!pred || state.status !== 'playing' || p.enteredDoor || p.alive === false) return p;
      const result = { ...p, x: pred.x + this.offsetX, y: pred.y + this.offsetY };
      for (const key of ['vx', 'vy', 'dir', 'facing', 'onGround']) {
        if (key in pred) result[key] = pred[key];
      }
      return result;
    });
    for (const key of ['boxes', 'elevators', 'bombs']) {
      if (state[key]) state[key] = state[key].map(p => sample(key, p));
    }
    if (this.debug) this.report(network);
    return state;
  }

  report(network) {
    this.frames++;
    const elapsed = (performance.now() - this.lastReport) / 1000;
    if (elapsed < 2) return;
    console.info('[Game Bui]', {
      mode: network.mode, rttMs: network.rttMs, jitterMs: Math.round(this.buffer.jitter),
      fps: Math.round(this.frames / elapsed), snapshotsHz: Math.round(this.snapshots / elapsed),
      pending: this.pending.length, maxCorrection: +this.maxCorrection.toFixed(3),
      unit: this.model.boxes ? 'px' : 'tiles',
    });
    this.lastReport = performance.now();
    this.frames = this.snapshots = this.maxCorrection = 0;
  }
}
