// Sneaker Run simulation: rules and physics only, no DOM, no drawing, no clocks.
//
// Units: world pixels and seconds. y = 0 is the ground and negative is up, so
// nothing here depends on the size of the window. player.x is the centre of the
// body and player.y is the soles of the feet.

const Sim = (() => {
  const GRAVITY = 2400;
  const START_SPEED = 420;
  const MAX_SPEED = 720;
  const JUMP_V = 950;
  const AIR_JUMP_V = 800;
  const BOUNCE_V = 560;
  const MIN_HOP = 110;        // a quick tap still rises at least this far
  const COYOTE = 0.09;        // grace for jumping just after running off an edge
  const JUMP_BUFFER = 0.13;   // a jump pressed just before landing still counts
  const SLIDE_TIME = 0.45;    // shortest slide, for a tap
  const HEAT_TIME = 15;       // seconds the suits stay close after a stumble
  const SHIELD_TIME = 7;
  const BOOST_TIME = 5;
  const BOOST = 1.5;
  const COIN_CHAIN_TIME = 2.5;
  const DISTRICT_LENGTH = 1500;
  const MAX_STEP = 1 / 120;

  // Hitboxes are [left, right, bottom, top] with heights above the ground.
  const OBSTACLES = {
    car: { w: 170, hard: true, boxes: [[6, 164, 0, 40], [42, 126, 40, 70]] },
    barrier: { w: 96, hard: false, boxes: [[6, 90, 0, 56]] },
    boxes: { w: 84, hard: false, boxes: [[6, 78, 0, 96]] },
    beam: { w: 130, hard: false, boxes: [[4, 126, 66, 160]] }
  };

  const PLAYER_HALF = 20;
  const STAND_H = 104;
  const SLIDE_H = 54;

  function create({ rng = Math.random, viewW = 1280, playerX = 260 } = {}) {
    const g = {
      phase: 'menu',          // menu | run | dying | over
      viewW,
      events: [],
      player: { x: playerX }
    };

    const rand = (a, b) => a + rng() * (b - a);
    const emit = (type, data) => g.events.push(Object.assign({ type }, data));

    g.reset = (phase = 'run') => {
      Object.assign(g, {
        phase,
        time: 0,
        distance: 0,
        coins: 0,
        chain: 0,
        chainTimer: 0,
        speed: START_SPEED,
        drag: 1,              // dips after a stumble, falls to 0 when the run ends
        boostMix: 0,
        heat: 0,
        shield: 0,
        boost: 0,
        district: 0,
        dyingTimer: 0,
        reason: '',
        obstacles: [],
        platforms: [],
        pickups: [],
        spawnTimer: 1.3,
        platformTimer: 3.2,
        powerTimer: 7
      });
      Object.assign(g.player, {
        y: 0, vy: 0, grounded: true, jumps: 0, air: 0, buffer: 0,
        jumpHeld: false, cut: false, duck: false, slide: 0, wasSliding: false, stumble: 0
      });
      g.chasers = [0, 1, 2].map((i) => ({
        i, gap: 200 + i * 62, y: 0, vy: 0, sliding: false
      }));
    };

    g.worldSpeed = () => g.speed * (1 + (BOOST - 1) * g.boostMix) * g.drag;
    g.sliding = () => g.player.grounded && (g.player.duck || g.player.slide > 0);
    g.multiplier = () => Math.min(5, 1 + Math.floor(g.chain / 5));

    // ---- input ----
    function doJump() {
      const p = g.player;
      const airborne = p.jumps > 0;
      p.vy = airborne ? -AIR_JUMP_V : -JUMP_V;
      p.jumps++;
      p.grounded = false;
      p.slide = 0;
      p.buffer = 0;
      p.cut = airborne;       // only the first jump has variable height
      p.launchY = p.y;
      emit('jump', { air: airborne });
    }

    g.pressJump = () => {
      if (g.phase !== 'run') return;
      g.player.jumpHeld = true;
      if (g.player.jumps < 2) doJump();
      else g.player.buffer = JUMP_BUFFER;
    };
    g.releaseJump = () => { g.player.jumpHeld = false; };

    g.pressDuck = () => {
      if (g.phase !== 'run') return;
      const p = g.player;
      p.duck = true;
      if (p.grounded) {
        p.slide = SLIDE_TIME;
        emit('slide');
      } else {
        p.vy = Math.max(p.vy, 1000); // stomp down out of a jump
      }
    };
    g.releaseDuck = () => { g.player.duck = false; };

    // ---- spawning ----
    g.spawnObstacle = (type, x = g.viewW + 60) => {
      const o = { type, x, w: OBSTACLES[type].w, hit: false, variant: Math.floor(rng() * 4) };
      g.obstacles.push(o);
      return o;
    };
    g.spawnPlatform = (h, w, x = g.viewW + 60) => {
      const plat = { x, w, y: -h, variant: Math.floor(rng() * 4) };
      g.platforms.push(plat);
      return plat;
    };
    const pickup = (type, x, y) => g.pickups.push({ type, x, y, taken: false });

    const overlapsX = (list, x, w, pad) =>
      list.some((it) => it.x < x + w + pad && it.x + it.w > x - pad);

    function nextObstacle() {
      const x = g.viewW + 60;
      const roll = rng();
      let type;
      if (g.distance < 150) type = 'barrier';
      else if (g.distance < 400) type = roll < 0.5 ? 'car' : 'boxes';
      else type = roll < 0.3 ? 'car' : roll < 0.5 ? 'barrier' : roll < 0.72 ? 'boxes' : 'beam';
      // A beam through a rooftop would be a hit nobody could read or dodge.
      if (type === 'beam' && overlapsX(g.platforms, x, 130, 160)) type = 'barrier';
      const o = g.spawnObstacle(type, x);

      if (rng() < 0.55) {
        const cx = x + o.w / 2;
        if (type === 'beam') {
          for (let i = -1.5; i <= 1.5; i++) pickup('coin', cx + i * 46, -28);
        } else {
          // Coins trace the jump that clears the obstacle.
          for (let i = -2; i <= 2; i++) {
            const t = i * 0.12;
            pickup('coin', cx + g.speed * t, -(188 - 0.5 * GRAVITY * t * t) - 48);
          }
        }
      }
    }

    function nextPlatform() {
      const x = g.viewW + 60;
      const w = rand(190, 270);
      const beams = g.obstacles.filter((o) => o.type === 'beam');
      if (overlapsX(beams, x, w, 160)) return false;
      const plat = g.spawnPlatform([140, 200, 260][Math.floor(rng() * 3)], w, x);
      for (let cx = x + 40; cx < x + w - 20; cx += 46) pickup('coin', cx, plat.y - 34);
      return true;
    }

    function updateSpawns(dt) {
      const ramp = Math.min(1, g.distance / 8000);
      g.spawnTimer -= dt * g.drag;
      if (g.spawnTimer <= 0) {
        nextObstacle();
        g.spawnTimer = rand(1.45, 2.3) - 0.35 * ramp;
      }
      g.platformTimer -= dt * g.drag;
      if (g.platformTimer <= 0) {
        g.platformTimer = nextPlatform() ? rand(3, 5) : 0.3;
      }
      g.powerTimer -= dt * g.drag;
      if (g.powerTimer <= 0) {
        pickup(rng() < 0.5 ? 'shield' : 'boost', g.viewW + 60, -rand(110, 210));
        g.powerTimer = rand(9, 14);
      }
    }

    // ---- physics ----
    function movePlayer(dt) {
      const p = g.player;
      const prevY = p.y;

      if (!p.cut && !p.jumpHeld && p.vy < 0 && p.launchY - p.y >= MIN_HOP) {
        p.vy *= 0.5;
        p.cut = true;
      }
      p.y += p.vy * dt + 0.5 * GRAVITY * dt * dt;
      p.vy += GRAVITY * dt;

      let floor = null;
      if (p.vy >= 0) {
        if (p.y >= 0) floor = 0;
        for (const plat of g.platforms) {
          if (p.x + 16 > plat.x && p.x - 16 < plat.x + plat.w &&
              prevY <= plat.y + 0.01 && p.y >= plat.y) {
            floor = floor === null ? plat.y : Math.min(floor, plat.y);
          }
        }
      }

      if (floor !== null) {
        if (!p.grounded) {
          emit('land', { impact: p.vy });
          if (p.duck) p.slide = SLIDE_TIME;
        }
        p.y = floor;
        p.vy = 0;
        p.grounded = true;
        p.jumps = 0;
        p.air = 0;
        if (p.buffer > 0) {
          doJump();
        }
      } else {
        p.grounded = false;
        p.air += dt;
        // Running off an edge uses up the ground jump once the grace period ends.
        if (p.jumps === 0 && p.air > COYOTE) {
          p.jumps = 1;
          p.cut = true;
        }
      }
      p.buffer = Math.max(0, p.buffer - dt);
      p.slide = Math.max(0, p.slide - dt);
      // Never stand up into a beam that is still overhead.
      if (p.grounded && p.slide === 0 && !p.duck && p.wasSliding) {
        const under = g.obstacles.some((o) => o.type === 'beam' && !o.hit &&
          p.x + PLAYER_HALF > o.x && p.x - PLAYER_HALF < o.x + o.w);
        if (under) p.slide = dt * 1.5;
      }
      p.wasSliding = g.sliding();
      p.stumble = Math.max(0, p.stumble - dt);
      return prevY;
    }

    function moveChasers(dt) {
      const caught = g.phase !== 'run' && g.reason === 'caught';
      const ws = g.worldSpeed();
      for (const c of g.chasers) {
        const target = caught ? 34 + c.i * 40 : 200 - 115 * g.heat + c.i * (62 - 18 * g.heat);
        c.gap += (target - c.gap) * Math.min(1, dt * (caught ? 7 : 4));
        const x = g.player.x - c.gap;
        c.sliding = false;
        for (const o of g.obstacles) {
          if (o.hit) continue;
          if (o.type === 'beam') {
            if (x + 50 > o.x && x - 50 < o.x + o.w) c.sliding = true;
          } else if (c.y === 0 && o.x > x && o.x - x < ws * 0.2 + 20) {
            c.vy = -900;
          }
        }
        c.y += c.vy * dt + 0.5 * GRAVITY * dt * dt;
        c.vy += GRAVITY * dt;
        if (c.y >= 0) { c.y = 0; c.vy = 0; }
      }
    }

    function finish(reason) {
      g.phase = 'dying';
      g.reason = reason;
      g.dyingTimer = 1.1;
      g.player.duck = false;
      g.player.slide = 0;
      if (reason === 'crash') {
        g.player.vy = -620;
        g.player.grounded = false;
      }
      emit(reason);
    }

    function hitObstacle(o) {
      const at = { x: o.x + o.w / 2, y: o.type === 'beam' ? -110 : -40, kind: o.type };
      if (g.boost > 0 && !OBSTACLES[o.type].hard) {
        o.hit = true;
        emit('smash', at);
      } else if (g.shield > 0) {
        g.shield = 0;
        o.hit = true;
        emit('shieldBreak', at);
      } else if (OBSTACLES[o.type].hard) {
        finish('crash');
      } else {
        o.hit = true;
        if (g.heat > 0) {
          finish('caught');
        } else {
          g.heat = 1;
          g.drag = 0.55;
          g.player.stumble = 0.45;
          emit('stumble', at);
        }
      }
    }

    function collide(prevY) {
      const p = g.player;
      for (const o of g.obstacles) {
        if (o.hit) continue;
        const def = OBSTACLES[o.type];
        for (const [l, r, bottom, top] of def.boxes) {
          const h = g.sliding() ? SLIDE_H : STAND_H;
          if (p.x + PLAYER_HALF <= o.x + l || p.x - PLAYER_HALF >= o.x + r) continue;
          if (p.y <= -top || p.y - h >= -bottom) continue;
          if (!def.hard && p.vy > 0 && prevY <= -top + 12) {
            p.y = -top;
            p.vy = -BOUNCE_V;
            p.jumps = 1;      // the bounce gives the air jump back
            p.cut = true;
            p.grounded = false;
            emit('bounce', { x: p.x, y: -top });
          } else {
            hitObstacle(o);
            if (g.phase !== 'run') return;
          }
          break;
        }
      }

      const h = g.sliding() ? SLIDE_H : STAND_H;
      for (const c of g.pickups) {
        if (c.taken || Math.abs(c.x - p.x) > PLAYER_HALF + 22) continue;
        if (c.y - 22 > p.y || c.y + 22 < p.y - h) continue;
        c.taken = true;
        if (c.type === 'coin') {
          g.chain++;
          g.chainTimer = COIN_CHAIN_TIME;
          const value = g.multiplier();
          g.coins += value;
          emit('coin', { x: c.x, y: c.y, value, chain: g.chain });
        } else {
          g[c.type] = c.type === 'shield' ? SHIELD_TIME : BOOST_TIME;
          emit(c.type, { x: c.x, y: c.y });
        }
      }
    }

    function scroll(dt) {
      const dx = g.worldSpeed() * dt;
      for (const list of [g.obstacles, g.platforms, g.pickups]) {
        for (const it of list) it.x -= dx;
      }
      g.obstacles = g.obstacles.filter((o) => o.x + o.w > -500);
      g.platforms = g.platforms.filter((o) => o.x + o.w > -100);
      g.pickups = g.pickups.filter((o) => !o.taken && o.x > -60);
      return dx;
    }

    function substep(dt) {
      g.time += dt;
      if (g.phase === 'menu') return;

      if (g.phase !== 'run') {
        g.drag = Math.max(0, g.drag - dt * 2.2);
        scroll(dt);
        movePlayer(dt);
        moveChasers(dt);
        g.dyingTimer -= dt;
        if (g.phase === 'dying' && g.dyingTimer <= 0) {
          g.phase = 'over';
          emit('over');
        }
        return;
      }

      g.speed = Math.min(MAX_SPEED, g.speed + 10 * dt);
      g.drag = Math.min(1, g.drag + dt * 0.9);
      g.boost = Math.max(0, g.boost - dt);
      g.shield = Math.max(0, g.shield - dt);
      g.heat = Math.max(0, g.heat - dt / HEAT_TIME);
      g.boostMix += ((g.boost > 0 ? 1 : 0) - g.boostMix) * Math.min(1, dt * 5);
      g.chainTimer = Math.max(0, g.chainTimer - dt);
      if (g.chainTimer === 0) g.chain = 0;

      g.distance += scroll(dt) / 5;
      const district = Math.floor(g.distance / DISTRICT_LENGTH);
      if (district !== g.district) {
        g.district = district;
        emit('district');
      }
      const prevY = movePlayer(dt);
      moveChasers(dt);
      collide(prevY);
      if (g.phase === 'run') updateSpawns(dt);
    }

    // Split long frames so a slow device plays the same game as a fast one.
    g.step = (dt) => {
      const n = Math.max(1, Math.ceil(dt / MAX_STEP - 1e-9));
      for (let i = 0; i < n; i++) substep(dt / n);
    };

    g.reset('menu');
    return g;
  }

  return { create, OBSTACLES, START_SPEED, SHIELD_TIME, BOOST_TIME };
})();

if (typeof module !== 'undefined') module.exports = Sim;
