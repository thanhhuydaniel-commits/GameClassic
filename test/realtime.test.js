import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GuestSync, HostInputs, SnapshotBuffer, STEP_MS as dt } from '../src/core/realtimeSync.js';
import { decodeInput, encodeInput, firebaseInput, readFirebaseInput, SnapshotChannel } from '../src/core/realtimeProtocol.js';
import { ParkModel } from '../src/games/park/parkModel.js';
import { BomberModel } from '../src/games/bomber/bomberModel.js';

const players = [{ id: 'host' }, { id: 'guest' }];
const right = { left: false, right: true, jump: false, resetSeq: 0 };

test('RTC and Firebase preserve direction, action, match and frame identity', () => {
  for (const buttons of [
    { ...right, jump: true, resetSeq: 16 },
    { dx: -1, dy: 1, preferAxis: 'y', bombSeq: 100 },
    { dx: 1, dy: -1, preferAxis: 'x', bombSeq: 999999 },
  ]) {
    const input = { match: 9999, seq: 340030, ...buttons };
    const rtc = encodeInput(input);
    assert.equal(rtc.byteLength, 12);
    const fb = firebaseInput(input);
    assert.deepEqual(Object.keys(fb).sort(), [...Object.keys(buttons).filter(k => k !== 'preferAxis'), 'ts'].sort());
    for (const decoded of [decodeInput(rtc), readFirebaseInput(fb)]) {
      for (const key in input) assert.equal(decoded[key], input[key]);
    }
  }
  assert.equal(decodeInput(new ArrayBuffer(0)), null);
});

test('Host acknowledges at simulation time and retains both edges of a short press', () => {
  const host = new HostInputs(2);
  const p = { id: 'guest' };
  const send = (seq, jump, match = 2) => host.receive(p.id, { match, seq, jump }, 0);
  send(33, true);
  send(34, false);
  send(32, true);
  send(35, true, 1);
  assert.equal(p.ack, undefined);
  assert.ok(host.consume(p, 10).jump);
  assert.equal(p.ack, 33);
  assert.equal(host.consume(p, 20).jump, false);
  assert.equal(p.ack, 34);
  assert.equal(host.consume(p, 30).jump, false);
  assert.equal(p.held, 1);
  send(36, true);
  assert.ok(host.consume(p, 40).jump);
  assert.deepEqual(host.consume(p, 600), {});
});

test('held steps are not replayed twice or allowed to swallow a later change', () => {
  const host = new ParkModel();
  host.initMatch({ players });
  const guest = new GuestSync(new ParkModel(), 'guest', 1);
  guest.accept(host.exportSnapshot());
  const queue = new HostInputs(1);
  const send = input => queue.receive('guest', input);
  guest.advance(3 * dt, right, send);
  const p = host.players[1];
  for (let i = 0; i < 3; i++) {
    host.setPlayerInput('guest', queue.consume(p));
    host.step(dt);
  }
  guest.advance(dt, { ...right, jump: true }, () => {});
  guest.accept(host.exportP2PSnapshot());
  assert.equal(guest.pending.length, 1);
  assert.equal(guest.pending[0].seq, 4);
  assert.equal(guest.model.players[1].x, p.x);
  assert.equal(guest.model.players[1].y, p.y);
  assert.ok(guest.predicted.y < p.y);
  const before = guest.predicted.y;
  assert.equal(guest.accept(host.exportSnapshot()), null);
  assert.equal(guest.predicted.y, before);
});

test('remote movement interpolates on the Host clock without extrapolating', () => {
  const buffer = new SnapshotBuffer();
  const item = { id: 'h', x: 10, y: 20 };
  const net = { clockOffsetMs: 5000, rttMs: 40 };
  buffer.push({ players: [{ ...item, x: 0 }], tickSeq: 0 }, 6000, net, 1020);
  buffer.push({ players: [item], tickSeq: 2 }, 6000 + 2 * dt, net, 1020 + 2 * dt);
  assert.ok(Math.abs(buffer.sample(1060 + dt)('players', item).x - 5) < 0.001);
  assert.equal(buffer.sample(2000)('players', item).x, 10);
});

test('delta frames survive packet loss, stale maps and rematches', () => {
  const host = new BomberModel();
  host.initMatch({ players });
  const tx = new SnapshotChannel();
  const rx = new SnapshotChannel();
  const full = tx.encode(host.exportP2PSnapshot());
  rx.decode(full);
  host.step(dt);
  const lost = tx.encode(host.exportP2PSnapshot());
  host.grid[1][1] = 2;
  host.step(dt);
  const changed = tx.encode(host.exportP2PSnapshot());
  assert.equal(changed.t, 'delta');
  assert.equal(rx.decode(changed).grid[14], '2');
  assert.equal(rx.decode(lost), null);
  assert.equal(rx.decode(full), null);
  assert.equal(new SnapshotChannel().decode(changed), null);
  host.matchSeq = 2;
  host.initMatch({ players });
  assert.equal(rx.decode(tx.encode(host.exportP2PSnapshot())).tickSeq, 0);
  assert.equal(rx.decode(changed), null);
});

test('a long outage bounds replay and a fresh state clears speculation', () => {
  const host = new ParkModel();
  host.initMatch({ players });
  const guest = new GuestSync(new ParkModel(), 'guest', 1);
  guest.accept(host.exportSnapshot(), {}, 0);
  for (let i = 0; i < 300; i++) guest.advance(dt, right, () => {});
  assert.ok(guest.pending.length <= 18);
  host.step(dt);
  guest.accept(host.exportSnapshot(), {}, 5000);
  assert.equal(guest.pending.length, 0);
  assert.equal(guest.predicted.x, host.players[1].x);
});

for (const Model of [ParkModel, BomberModel]) {
  test(Model.name + ' simulates 100 ms RTT, reordered and missing snapshots, then release', () => {
    const host = new Model();
    host.initMatch({ players });
    host.countdownMs = 0;
    const guest = new GuestSync(new Model(), 'guest', 1);
    guest.accept(host.exportSnapshot(), {}, 0);
    const queue = new HostInputs(1);
    const tx = new SnapshotChannel();
    const rx = new SnapshotChannel();
    const inputs = [];
    const snapshots = [];
    let jumps = 0;
    let size = 0;
    let fullSize = 0;
    const bytes = obj => Buffer.byteLength(JSON.stringify(obj));
    for (let i = 0; i < 240; i++) {
      const now = i * dt;
      const input = Model === ParkModel
        ? { ...right, right: i < 20, jump: i < 100 }
        : { dx: i < 17 ? -1 : 0, dy: 0, preferAxis: 'x', bombSeq: 0 };
      guest.advance(dt, input, f => inputs.push({ due: i + 3, data: encodeInput(f) }));
      while (inputs[0]?.due <= i) queue.receive('guest', decodeInput(inputs.shift().data), now);
      const p = host.players[1];
      host.setPlayerInput(p.id, queue.consume(p, now));
      jumps += host.step(dt).events.filter(e => e.type === 'jump').length;
      if (i % 2 === 0) {
        const state = host.exportP2PSnapshot();
        const msg = tx.encode(state, false, now);
        size += bytes(msg);
        fullSize += bytes({ t: 'state', s: state });
        if (msg.t === 'state' || i % 10 !== 0) {
          snapshots.push({ due: i + (i % 14 === 4 ? 7 : 3), data: JSON.stringify(msg) });
        }
      }
      for (const packet of snapshots.filter(p => p.due === i)) {
        const snapshot = rx.decode(JSON.parse(packet.data));
        if (snapshot) guest.accept(snapshot, { rttMs: 100, clockOffsetMs: 0 }, now);
      }
      guest.render(dt, {});
      assert.ok(Number.isFinite(guest.predicted.x));
      if (i > 55 && Model === ParkModel) assert.equal(guest.predicted.y, 454);
    }
    assert.equal(jumps, Model === ParkModel ? 1 : 0);
    assert.ok(guest.tick >= 230);
    assert.equal(guest.predicted.x, host.players[1].x);
    assert.ok(size < fullSize * 0.65);
    console.log(Model.name, '120 messages, bytes (delta / full):', size, '/', fullSize);
  });
}
