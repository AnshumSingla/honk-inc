import assert from 'node:assert/strict';
import { test } from 'node:test';
import { makeHonk } from '../src/client/honk-synth.ts';
import { Game } from '../src/server/game.ts';
import { findPath } from '../src/shared/nav.ts';
import { GOOSE_RADIUS, HUMAN_RADIUS, TASK_KINDS, TICK } from '../src/shared/constants.ts';
import {
  ADMIN_PATROL,
  COFFEE_SPOT,
  distToRect,
  ITEM_HOMES,
  MANAGER_HOME,
  NESTS,
  PRESENTER_SPOT,
  SECURITY_PATROL,
  SOLIDS,
  SPAWNS,
  WORLD,
} from '../src/shared/map.ts';
import { moveCircle } from '../src/shared/physics.ts';

/** A round that has already started, with the humans out of the way. */
function quietGame(ids: number[], rng: () => number = () => 0.3): Game {
  const game = new Game(ids, { countdown: 0, rng });
  for (const h of game.humans) h.present = false;
  game.humans.length = 0;
  return game;
}

const item = (game: Game, kind: string) => game.items.find((i) => i.home.kind === kind && !i.out)!;
/** Stand still for a while. */
const wait = (game: Game, seconds: number) => {
  for (let t = 0; t < seconds; t += TICK) game.tick(TICK);
};
const holders = (game: Game) => [...game.geese.values()].filter((g) => g.held).map((g) => g.id);

function place(game: Game, id: number, x: number, y: number) {
  Object.assign(game.geese.get(id)!, { x, y });
}

test('every goose voice renders to clean audio', () => {
  for (const pitch of [0.9, 1, 1.14]) {
    const sound = makeHonk(pitch);
    assert.ok(sound.length > 8000 && sound.every((s) => Number.isFinite(s) && Math.abs(s) <= 1));
  }
});

test('two geese grab the same lunch: the nearer one gets it, and only that one', () => {
  const game = quietGame([1, 2]);
  const lunch = item(game, 'lunch');
  place(game, 1, lunch.x, lunch.y - 30);
  place(game, 2, lunch.x + 20, lunch.y);
  game.act(1, 'grab');
  game.act(2, 'grab');
  game.tick(TICK);
  assert.deepEqual(holders(game), [2]);
  assert.equal(lunch.holder, 2);
});

test('an exact tie goes to one goose, picked at random', () => {
  for (const [roll, winner] of [[0.1, 1], [0.9, 2]]) {
    const game = quietGame([1, 2], () => roll);
    const lunch = item(game, 'lunch');
    place(game, 1, lunch.x - 20, lunch.y - 20);
    place(game, 2, lunch.x + 20, lunch.y - 20);
    game.act(2, 'grab');
    game.act(1, 'grab');
    game.tick(TICK);
    assert.deepEqual(holders(game), [winner]);
  }
});

test('a honk beats a grab made in the same tick', () => {
  const game = quietGame([1, 2]);
  const lunch = item(game, 'lunch');
  place(game, 1, lunch.x, lunch.y - 20);
  place(game, 2, lunch.x - 90, lunch.y - 20);
  game.geese.get(2)!.dir = 0;
  game.act(1, 'grab');
  game.act(2, 'honk');
  game.tick(TICK);
  assert.deepEqual(holders(game), []);
});

test('honking makes a goose drop its loot, and it is then immune for a while', () => {
  const game = quietGame([1, 2]);
  const laptop = item(game, 'laptop');
  place(game, 1, laptop.x, laptop.y + 30);
  game.act(1, 'grab');
  game.tick(TICK);
  place(game, 2, laptop.x - 80, laptop.y + 30);
  game.geese.get(2)!.dir = 0;
  game.act(2, 'honk');
  game.tick(TICK);
  assert.equal(game.geese.get(1)!.held, null);
  assert.equal(laptop.holder, null);
  assert.ok(game.geese.get(1)!.immune > 1.9);
});

test('a late "drop" after being honked does not pick the item back up', () => {
  const game = quietGame([1]);
  const lunch = item(game, 'lunch');
  place(game, 1, lunch.x, lunch.y - 20);
  game.act(1, 'drop');
  game.tick(TICK);
  assert.deepEqual(holders(game), []);
});

test('hiding documents scores, and off the list scores half', () => {
  for (const [onList, expected] of [[true, 30], [false, 15]] as const) {
    const game = quietGame([1]);
    const goose = game.geese.get(1)!;
    goose.tasks = onList ? ['documents', 'lunch', 'laptop'] : ['keyboard', 'lunch', 'laptop'];
    const papers = item(game, 'documents');
    place(game, 1, papers.x, papers.y + 25);
    game.act(1, 'grab');
    game.tick(TICK);
    place(game, 1, 745, 80);
    wait(game, 1.8);
    assert.equal(goose.score, 0, 'hiding takes a moment');
    wait(game, 0.4);
    assert.equal(goose.score, expected);
    assert.equal(goose.tasks.length, 3);
    assert.equal(new Set(goose.tasks).size, 3);
  }
});

test('a keyboard only counts once its cable has snapped', () => {
  const game = quietGame([1]);
  const goose = game.geese.get(1)!;
  goose.tasks = ['keyboard', 'lunch', 'laptop'];
  const keyboard = item(game, 'keyboard');
  place(game, 1, keyboard.x, keyboard.y + 25);
  game.act(1, 'grab');
  game.tick(TICK);
  assert.ok(keyboard.tethered);
  place(game, 1, NESTS[0].x, NESTS[0].y);
  game.tick(TICK);
  assert.equal(keyboard.tethered, false);
  wait(game, 1.6);
  assert.equal(goose.score, 30);
});

test('eating a lunch takes three seconds of standing still', () => {
  const game = quietGame([1]);
  const goose = game.geese.get(1)!;
  goose.tasks = ['lunch', 'keyboard', 'laptop'];
  const lunch = item(game, 'lunch');
  place(game, 1, lunch.x, lunch.y - 20);
  game.act(1, 'grab');
  wait(game, 2.8);
  assert.equal(goose.score, 0);
  wait(game, 0.4);
  assert.equal(goose.score, 20);
});

test('humans can walk between every place they need to reach', () => {
  const places = [MANAGER_HOME, COFFEE_SPOT, PRESENTER_SPOT, ...ADMIN_PATROL, ...SECURITY_PATROL, ...ITEM_HOMES, ...NESTS, ...SPAWNS];
  for (const from of [MANAGER_HOME, ADMIN_PATROL[2], PRESENTER_SPOT, SPAWNS[0]]) {
    for (const to of places) {
      const at = { x: from.x, y: from.y };
      for (let step = 0; step < 1500 && Math.hypot(at.x - to.x, at.y - to.y) > 55; step++) {
        const path = findPath(at, to);
        while (path.length > 1 && Math.hypot(at.x - path[0].x, at.y - path[0].y) < 14) path.shift();
        const d = Math.hypot(path[0].x - at.x, path[0].y - at.y) || 1;
        moveCircle(at, ((path[0].x - at.x) / d) * 8, ((path[0].y - at.y) / d) * 8, HUMAN_RADIUS);
      }
      const left = Math.hypot(at.x - to.x, at.y - to.y);
      assert.ok(left <= 55, `stuck ${Math.round(left)} short going from ${from.x},${from.y} to ${to.x},${to.y}`);
    }
  }
});

test('the manager chases a laptop thief and catches one that dawdles', () => {
  const game = new Game([1], { countdown: 0, rng: () => 0.3 });
  const goose = game.geese.get(1)!;
  const laptop = item(game, 'laptop');
  place(game, 1, laptop.x, laptop.y + 30);
  game.act(1, 'grab');
  for (let t = 0; t < 8 && goose.stats.caught === 0; t += TICK) game.tick(TICK);
  assert.equal(goose.stats.caught, 1);
  assert.equal(goose.held, null);
  // The laptop finds its way back to the desk.
  for (let t = 0; t < 12; t += TICK) game.tick(TICK);
  assert.deepEqual([laptop.x, laptop.y], [laptop.home.x, laptop.home.y]);
});

test('whole rounds of random play stay sane', () => {
  for (let seed = 1; seed <= 4; seed++) {
    let state = seed;
    const rng = () => (state = (state * 16807) % 2147483647) / 2147483647;
    const ids = [1, 2, 3, 4, 5, 6, 7, 8];
    const game = new Game(ids, { rng });
    let tick = 0;
    while (!game.over) {
      for (const id of ids) {
        if (tick % 15 === id) game.setInput(id, rng() * 2 - 1, rng() * 2 - 1);
        if (rng() < 0.08) game.act(id, rng() < 0.6 ? 'grab' : rng() < 0.5 ? 'drop' : 'honk');
      }
      game.tick(TICK);
      tick++;
      const held = [...game.geese.values()].flatMap((g) => (g.held ? [g.held.id] : []));
      assert.equal(new Set(held).size, held.length, 'one item in two beaks');
      for (const g of game.geese.values()) {
        assert.equal(g.held ? g.held.holder : g.id, g.id);
        assert.ok(g.x >= GOOSE_RADIUS && g.x <= WORLD.w - GOOSE_RADIUS && g.y >= GOOSE_RADIUS && g.y <= WORLD.h - GOOSE_RADIUS);
        assert.ok(SOLIDS.every((s) => distToRect(g, s) > GOOSE_RADIUS - 6), `goose inside a solid at ${g.x},${g.y}`);
        assert.ok(Number.isFinite(g.score));
        assert.ok(g.tasks.every((t) => TASK_KINDS.includes(t)));
      }
    }
    assert.equal(game.ranking().length, 8);
  }
});
