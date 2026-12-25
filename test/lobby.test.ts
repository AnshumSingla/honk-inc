import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanName, Room } from '../src/server/lobby.ts';
import type { Conn } from '../src/server/lobby.ts';
import { finalistCount, officeSizes, splitFinal, splitSnake } from '../src/server/tournament.ts';
import { TICK } from '../src/shared/constants.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';

class Phone implements Conn {
  inbox: ServerMessage[] = [];
  closed = false;
  send(msg: ServerMessage) {
    this.inbox.push(msg);
  }
  buffered() {
    return 0;
  }
  close() {
    this.closed = true;
  }
  all<T extends ServerMessage['t']>(type: T) {
    return this.inbox.filter((m): m is Extract<ServerMessage, { t: T }> => m.t === type);
  }
  last<T extends ServerMessage['t']>(type: T) {
    return this.all(type).at(-1);
  }
}

function lobbyOf(n: number, room = new Room('TEST', { roundSeconds: 2, breakSeconds: 0.5, countdown: 0 })) {
  const phones = Array.from({ length: n }, () => new Phone());
  const players = phones.map((phone, i) => room.join(phone, `Goose${i}`)!);
  return { room, phones, players };
}

const run = (room: Room, seconds: number) => {
  for (let t = 0; t < seconds; t += TICK) room.tick(TICK);
};

test('offices are as few and as even as possible', () => {
  assert.deepEqual(officeSizes(8), [8]);
  assert.deepEqual(officeSizes(9), [5, 4]);
  assert.deepEqual(officeSizes(20), [7, 7, 6]);
  assert.deepEqual(officeSizes(64), [8, 8, 8, 8, 8, 8, 8, 8]);
});

test('round two mixes strong and weak geese in every office', () => {
  const ranked = Array.from({ length: 16 }, (_, i) => i);
  assert.deepEqual(splitSnake(ranked), [
    [0, 3, 4, 7, 8, 11, 12, 15],
    [1, 2, 5, 6, 9, 10, 13, 14],
  ]);
});

test('the final never leaves someone playing alone', () => {
  for (let n = 9; n <= 64; n++) {
    const offices = splitFinal(Array.from({ length: n }, (_, i) => i));
    assert.equal(offices[0].length, finalistCount(n));
    assert.ok(offices.every((o) => o.length >= 2 && o.length <= 8), `bad split for ${n}`);
    assert.equal(offices.flat().length, n);
  }
});

test('up to eight geese play a single round', () => {
  const { room, phones, players } = lobbyOf(8);
  room.handle(players[0], { t: 'start' });
  assert.equal(phones[0].last('round')!.rounds, 1);
  run(room, 2.2);
  assert.equal(room.phase, 'done');
  assert.equal(phones[3].last('results')!.rows.length, 8);
  assert.equal(phones[3].last('results')!.nextIn, null);
});

test('twenty geese play a three round tournament with nobody sitting out', () => {
  const { room, phones, players } = lobbyOf(20);
  room.handle(players[0], { t: 'start' });
  run(room, 10);
  assert.equal(room.phase, 'done');
  for (const phone of phones) {
    const rounds = phone.all('round');
    assert.equal(rounds.length, 3);
    assert.ok(rounds.every((r) => r.you !== null));
    assert.ok(phone.last('results')!.champion);
    assert.equal(phone.last('results')!.standings!.length, 20);
  }
  assert.equal(phones.filter((p) => p.all('round')[2].isFinal).length, 8);
});

test('a round where nobody scores hands out no tournament points', () => {
  const { room, phones, players } = lobbyOf(12);
  room.handle(players[0], { t: 'start' });
  run(room, 2.2);
  assert.ok(phones[0].last('results')!.standings!.every((s) => s.points === 0));
});

test('only the host can start, lock or remove', () => {
  const { room, phones, players } = lobbyOf(3);
  room.handle(players[1], { t: 'start' });
  room.handle(players[1], { t: 'lock', locked: true });
  room.handle(players[1], { t: 'kick', id: players[2].id });
  assert.equal(room.phase, 'lobby');
  assert.equal(room.locked, false);
  assert.equal(room.players.size, 3);

  const token = phones[2].last('joined')!.token;
  room.handle(players[0], { t: 'kick', id: players[2].id });
  assert.ok(phones[2].closed);
  assert.equal(room.join(new Phone(), 'again', token), null);

  room.handle(players[0], { t: 'lock', locked: true });
  assert.equal(room.join(new Phone(), 'stranger'), null);
});

test('a dropped connection comes back as the same goose, mid-round', () => {
  const { room, phones, players } = lobbyOf(2);
  room.handle(players[0], { t: 'start' });
  const token = phones[1].last('joined')!.token;
  room.disconnect(phones[1]);
  run(room, 0.2);
  const back = new Phone();
  const again = room.join(back, 'whatever', token);
  assert.equal(again!.id, players[1].id);
  assert.equal(back.last('round')!.you, players[1].id);
  run(room, 0.1);
  assert.ok(back.all('s')[0].i, 'items are resent to a reconnected phone');
});

test('a phone that goes silent stops walking and drops out until it is heard again', () => {
  const room = new Room('TEST', { roundSeconds: 60, countdown: 0 });
  const { players } = lobbyOf(2, room);
  room.handle(players[0], { t: 'start' });
  const goose = room.offices[0].game.geese.get(players[1].id)!;
  room.handle(players[1], { t: 'input', x: 1, y: 0 });
  for (let t = 0; t < 6; t += TICK) {
    room.heard(players[0]);
    room.tick(TICK);
  }
  assert.ok(goose.away);
  assert.equal(goose.ix, 0);
  assert.equal(room.offices[0].game.geese.get(players[0].id)!.away, false);
  room.heard(players[1]);
  assert.equal(goose.away, false);
});

test('a second tab with a shared token is a new goose', () => {
  const { room, phones, players } = lobbyOf(1);
  const second = room.join(new Phone(), 'Other', phones[0].last('joined')!.token, true);
  assert.notEqual(second!.id, players[0].id);
  assert.equal(phones[0].closed, false);
});

test('late arrivals watch, then play the next round', () => {
  const { room, players } = lobbyOf(2);
  room.handle(players[0], { t: 'start' });
  const late = new Phone();
  room.join(late, 'Late');
  assert.equal(late.last('round')!.you, null);
  run(room, 2.2);
  room.handle(players[0], { t: 'start' });
  assert.notEqual(late.last('round')!.you, null);
});

test('the host job passes on if the host leaves', () => {
  const { room, phones, players } = lobbyOf(2);
  room.disconnect(phones[0]);
  run(room, 9);
  assert.equal(room.hostId, players[1].id);
});

test('names are tidied and kept unique', () => {
  assert.equal(cleanName('  Sam\u0000\u200B   the   Goose  '), 'Sam the Goos');
  assert.equal(cleanName(42), 'Goose');
  const room = new Room('TEST');
  assert.equal(room.join(new Phone(), 'Sam')!.name, 'Sam');
  assert.equal(room.join(new Phone(), 'Sam')!.name, 'Sam 2');
});
