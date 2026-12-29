import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ParkModel } from '../src/games/park/parkModel.js';
import { BomberModel } from '../src/games/bomber/bomberModel.js';

const dt = 1000 / 60;
const players = [{ id: 'host' }, { id: 'guest' }];

test('fresh Park guest loads the actual level 1 door', () => {
  const host = new ParkModel();
  host.initMatch({ players });
  const guest = new ParkModel();
  guest.applySnapshot(host.exportSnapshot());
  assert.deepEqual(guest.door, host.door);
});

test('holding jump for 100 ticks produces one jump, including after a snapshot', () => {
  const host = new ParkModel();
  host.initMatch({ players });
  const guest = new ParkModel();
  const input = { jump: true };
  host.setPlayerInput('guest', input);
  let jumps = 0;
  let peak = 0;
  for (let i = 0; i < 100; i++) {
    if (i === 0 || i === 55) guest.applySnapshot(host.exportP2PSnapshot());
    jumps += host.step(dt).events.filter(e => e.type === 'jump').length;
    guest.predictStep('guest', input, dt);
    peak = Math.max(peak, Math.abs(guest.players[1].y - host.players[1].y));
  }
  assert.equal(jumps, 1);
  assert.ok(peak < 0.1, 'peak error ' + peak + 'px');
});

test('Bomber snapshot preserves who can walk through a bomb', () => {
  const host = new BomberModel();
  host.initMatch({ players });
  host.countdownMs = 0;
  host.placeBomb('guest');
  host.bombs[0].passableBy = [];
  const guest = new BomberModel();
  guest.applySnapshot(host.exportSnapshot());
  assert.deepEqual(guest.bombs[0].passableBy, []);
});

test('all 15 Park levels restore six players and their next physics step', () => {
  const team = Array.from({ length: 6 }, (_, i) => ({ id: 'p' + i }));
  const host = new ParkModel();
  const guest = new ParkModel();
  for (let level = 0; level < 15; level++) {
    host.initMatch({ players: team, startLevel: level });
    for (let i = 0; i < 90; i++) {
      const input = { right: true, jump: i < 45 };
      host.setPlayerInput('p5', input);
      if (i % 3 === 0) guest.applySnapshot(host.exportSnapshot());
      host.step(dt);
      guest.predictStep('p5', input, dt);
      if (host.status !== 'playing') break;
      assert.deepEqual(guest.getState().players, host.getState().players, 'level ' + level + ', step ' + i);
    }
  }
});

test('Bomber reproduces two-key turns on a four-player board without predicting extra bombs', () => {
  const host = new BomberModel();
  host.initMatch({ players: [...players, { id: 'p3' }, { id: 'p4' }] });
  host.countdownMs = 0;
  const guest = new BomberModel();
  guest.applySnapshot(host.exportSnapshot());
  for (let i = 0; i < 40; i++) {
    const input = { dx: -1, dy: 1, preferAxis: i < 16 ? 'x' : 'y' };
    host.setPlayerInput('guest', input);
    host.step(dt);
    guest.predictStep('guest', { ...input, bombSeq: 99 }, dt);
    assert.equal(guest.players[1].x, host.players[1].x);
    assert.equal(guest.players[1].y, host.players[1].y);
    assert.equal(guest.bombs.length, 0);
  }
});
