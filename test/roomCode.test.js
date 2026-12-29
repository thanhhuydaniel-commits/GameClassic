import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateRoomCode, normalizeRoomCode } from '../src/core/roomCode.js';

test('new rooms use four digits with no leading zero', t => {
  const random = t.mock.method(Math, 'random', () => 0);
  assert.equal(generateRoomCode(), '1000');
  random.mock.mockImplementation(() => 1 - Number.EPSILON);
  assert.equal(generateRoomCode(), '9999');
});

test('room entry accepts numeric codes and existing mixed-case invites', () => {
  assert.equal(normalizeRoomCode(' 4072 '), '4072');
  assert.equal(normalizeRoomCode(' ab3K9 '), 'AB3K9');
});
