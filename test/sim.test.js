const test = require('node:test');
const assert = require('node:assert/strict');
const Sim = require('../sim.js');

// A run with the spawners switched off, so each test places what it needs.
function game() {
  const g = Sim.create({ rng: () => 0.5 });
  g.reset();
  g.spawnTimer = g.platformTimer = g.powerTimer = Infinity;
  return g;
}
function run(g, seconds, fps = 60, each) {
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    g.step(1 / fps);
    if (each) each(g);
  }
}
const saw = (g, type) => g.events.some((e) => e.type === type);

test('jump height is the same at any frame rate', () => {
  for (const fps of [20, 30, 60, 144, 240]) {
    const g = game();
    let top = 0;
    g.pressJump();
    run(g, 0.7, fps, () => { top = Math.min(top, g.player.y); });
    assert.ok(Math.abs(-top - 188) < 5, `${fps}fps rose ${-top}`);
  }
});

test('a tap hops lower than a hold but still clears a barrier', () => {
  const g = game();
  let top = 0;
  g.pressJump();
  g.releaseJump();
  run(g, 0.7, 60, () => { top = Math.min(top, g.player.y); });
  assert.ok(-top > 110 && -top < 150, `rose ${-top}`);
});

test('two jumps, then none until landing; a late press is buffered', () => {
  const g = game();
  g.pressJump(); g.pressJump(); g.pressJump();
  assert.equal(g.player.jumps, 2);
  g.player.buffer = 0;
  while (g.player.y < -20 || g.player.vy < 0) g.step(1 / 60);
  g.pressJump();
  run(g, 0.1);
  assert.equal(g.player.jumps, 1);
  assert.ok(g.player.vy < 0);
});

test('running off a roof leaves one air jump, not two', () => {
  const g = game();
  g.spawnPlatform(140, 60, g.player.x - 30);
  g.player.y = -140;
  run(g, 0.3);
  assert.equal(g.player.grounded, false);
  assert.equal(g.player.jumps, 1);
});

test('roofs catch a fast fall at low frame rates', () => {
  for (const fps of [15, 30, 144]) {
    const g = game();
    g.spawnPlatform(140, 2000, 0);
    g.player.y = -600;
    g.player.vy = 1500;
    g.player.grounded = false;
    run(g, 0.6, fps);
    assert.equal(g.player.y, -140, `${fps}fps`);
  }
});

test('beams: slide passes, standing stumbles', () => {
  const slid = game();
  slid.spawnObstacle('beam', 400);
  slid.pressDuck();
  run(slid, 1);
  assert.equal(slid.heat, 0);

  const stood = game();
  stood.spawnObstacle('beam', 400);
  run(stood, 1);
  assert.ok(stood.heat > 0);
});

test('every obstacle can be cleared at start and top speed', () => {
  for (const speed of [420, 720]) {
    for (const type of ['car', 'barrier', 'boxes', 'beam']) {
      // Some press moment must work, with a window a person can hit.
      let good = 0;
      for (let f = 0; f < 90; f++) {
        const g = game();
        g.speed = speed;
        g.spawnObstacle(type, 900);
        run(g, f / 60);
        if (type === 'beam') g.pressDuck(); else g.pressJump();
        run(g, 2.5);
        if (g.phase === 'run' && g.heat === 0) good++;
      }
      assert.ok(good >= 8, `${type} at ${speed}: ${good} frame window`);
    }
  }
});

test('landing on a barrier bounces', () => {
  const g = game();
  g.spawnObstacle('barrier', g.player.x - 48);
  g.player.y = -120;
  g.player.vy = 200;
  g.player.grounded = false;
  g.drag = 0;
  run(g, 0.4);
  assert.ok(saw(g, 'bounce'));
  assert.equal(g.heat, 0);
});

test('second stumble inside the window ends the run, later one does not', () => {
  const quick = game();
  quick.spawnObstacle('barrier', 400);
  quick.spawnObstacle('barrier', 1200);
  run(quick, 4);
  assert.equal(quick.reason, 'caught');
  assert.equal(quick.phase, 'over');

  const slow = game();
  slow.spawnObstacle('barrier', 400);
  run(slow, 16);
  slow.spawnObstacle('barrier', 400);
  run(slow, 1);
  assert.equal(slow.phase, 'run');
});

test('cars end the run; a shield absorbs one; a boost does not', () => {
  const plain = game();
  plain.spawnObstacle('car', 400);
  run(plain, 1);
  assert.equal(plain.reason, 'crash');

  const shielded = game();
  shielded.shield = 5;
  shielded.spawnObstacle('car', 400);
  run(shielded, 1);
  assert.equal(shielded.phase, 'run');
  assert.equal(shielded.shield, 0);

  const boosted = game();
  boosted.boost = 5;
  boosted.spawnObstacle('barrier', 400);
  run(boosted, 0.5);
  assert.equal(boosted.heat, 0);
  boosted.spawnObstacle('car', 400);
  run(boosted, 1);
  assert.equal(boosted.reason, 'crash');
});

test('coin chain raises the multiplier and expires', () => {
  const g = game();
  g.drag = 0;
  for (let i = 0; i < 6; i++) g.pickups.push({ type: 'coin', x: g.player.x, y: -40, taken: false });
  run(g, 0.1);
  assert.equal(g.coins, 1 + 1 + 1 + 1 + 2 + 2);
  run(g, 3);
  assert.equal(g.multiplier(), 1);
});

test('beams never spawn through roofs', () => {
  let seed = 1;
  const rng = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const g = Sim.create({ rng });
  g.reset();
  run(g, 600, 60, () => {
    g.shield = 5; // keep going
    for (const o of g.obstacles) {
      if (o.type !== 'beam' || o.hit) continue;
      for (const p of g.platforms) {
        assert.ok(o.x + o.w < p.x || o.x > p.x + p.w);
      }
    }
  });
  assert.ok(g.distance > 10000);
});
