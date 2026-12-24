// Sneaker Run: wires the simulation to the renderer, input, sound and page UI.

const $ = (id) => document.getElementById(id);
const canvas = $('game');
const bgm = $('bgm');

// Storage throws in some private modes; the game should still run.
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); } catch { /* not saved */ } }
};
let best = parseInt(store.get('highScore'), 10) || 0;
let totalCoins = parseInt(store.get('totalCoins'), 10) || 0;
let muted = store.get('muted') === '1';

const render = Render.create(canvas);
const game = Sim.create();
let paused = false;
let hitStop = 0;
let overAt = 0;
let last = 0;

// ---------- sound ----------
const sfx = (() => {
  let ac;
  function tone(from, to, time, { type = 'square', gain = 0.06, delay = 0 } = {}) {
    if (!ac || muted) return;
    const t = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const amp = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + time);
    amp.gain.setValueAtTime(gain, t);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + time);
    osc.connect(amp).connect(ac.destination);
    osc.start(t);
    osc.stop(t + time);
  }
  function thud(time, gain, cutoff) {
    if (!ac || muted) return;
    const n = Math.floor(ac.sampleRate * time);
    const buf = ac.createBuffer(1, n, ac.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
    const src = ac.createBufferSource();
    const lp = ac.createBiquadFilter();
    const amp = ac.createGain();
    src.buffer = buf;
    lp.frequency.value = cutoff;
    amp.gain.value = gain;
    src.connect(lp).connect(amp).connect(ac.destination);
    src.start();
  }
  return {
    // Browsers only allow audio once the player has pressed something.
    unlock() {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!ac && AC) ac = new AC();
      if (ac && ac.state === 'suspended') ac.resume();
    },
    play(e) {
      switch (e.type) {
        case 'jump': tone(e.air ? 420 : 280, e.air ? 820 : 560, 0.13, { type: 'triangle', gain: 0.14 }); break;
        case 'land': thud(0.07, 0.25, 500); break;
        case 'slide': thud(0.25, 0.16, 2400); break;
        case 'bounce': tone(200, 700, 0.18, { type: 'triangle', gain: 0.16 }); break;
        case 'coin': {
          // Climb a pentatonic scale as the chain grows.
          const n = Math.min(e.chain - 1, 14);
          const f = 660 * 2 ** (([0, 2, 4, 7, 9][n % 5] + 12 * Math.floor(n / 5)) / 12);
          tone(f, f, 0.07, { gain: 0.035 });
          tone(f * 1.5, f * 1.5, 0.12, { gain: 0.035, delay: 0.05 });
          break;
        }
        case 'shield':
        case 'boost': [0, 4, 7, 12].forEach((s, i) => tone(440 * 2 ** (s / 12), 440 * 2 ** (s / 12), 0.12, { gain: 0.045, delay: i * 0.05 })); break;
        case 'smash':
        case 'shieldBreak': thud(0.2, 0.45, 1600); tone(500, 120, 0.2, { gain: 0.05 }); break;
        case 'stumble': thud(0.18, 0.5, 900); tone(240, 90, 0.25, { type: 'sawtooth', gain: 0.07 }); break;
        case 'crash': thud(0.5, 0.8, 1200); tone(180, 40, 0.6, { type: 'sawtooth', gain: 0.1 }); break;
        case 'caught': thud(0.3, 0.6, 600); tone(330, 80, 0.7, { type: 'sawtooth', gain: 0.08 }); break;
      }
    }
  };
})();

function setMuted(v) {
  muted = v;
  bgm.muted = v;
  store.set('muted', v ? '1' : '0');
  $('mute').setAttribute('aria-pressed', String(v));
  $('mute').setAttribute('aria-label', v ? 'Unmute' : 'Mute');
}

// ---------- flow ----------
function layout() {
  render.resize(game.phase === 'menu' ? $('dock').offsetHeight : 0);
  game.viewW = render.view.w;
  // Keep the runner on the same spot of road when the window changes.
  const shift = render.view.playerX - game.player.x;
  game.player.x += shift;
  for (const list of [game.obstacles, game.platforms, game.pickups]) for (const it of list) it.x += shift;
}

function start() {
  if (game.phase === 'menu') render.settle();
  game.reset();
  render.reset();
  hitStop = 0;
  setPaused(false);
  sfx.unlock();
  bgm.currentTime = 0;
  bgm.volume = 0.5;
  bgm.play().catch(() => { /* blocked or missing: play on in silence */ });
  document.body.dataset.phase = 'run';
  if (document.activeElement) document.activeElement.blur();
}

function setPaused(v) {
  if (v && game.phase !== 'run') return;
  if (v === paused) return;
  paused = v;
  document.body.classList.toggle('paused', v);
  $('pause').setAttribute('aria-label', v ? 'Resume' : 'Pause');
  if (v) {
    game.releaseJump();
    game.releaseDuck();
    bgm.pause();
  } else if (game.phase === 'run') {
    bgm.play().catch(() => {});
  }
}

function finishRun() {
  bgm.pause();
  const metres = Math.floor(game.distance);
  const record = metres > best;
  if (record) {
    best = metres;
    store.set('highScore', best);
  }
  totalCoins += game.coins;
  store.set('totalCoins', totalCoins);

  $('over-title').textContent = game.reason === 'crash' ? 'Hit by traffic' : 'Caught by the suits';
  $('over-distance').textContent = metres.toLocaleString('en');
  $('over-coins').textContent = game.coins.toLocaleString('en');
  $('over-best').textContent = best.toLocaleString('en');
  $('over-district').textContent = Render.DISTRICTS[game.district % Render.DISTRICTS.length].name;
  $('over').classList.toggle('record', record);
}

function showOver() {
  overAt = performance.now();
  document.body.dataset.phase = 'over';
}

function handleEvents() {
  const events = game.events.splice(0);
  for (const e of events) {
    render.event(game, e);
    sfx.play(e);
    if (e.type === 'stumble' || e.type === 'smash' || e.type === 'shieldBreak') hitStop = 0.06;
    if (e.type === 'crash' || e.type === 'caught') {
      hitStop = 0.14;
      finishRun(); // save now, in case the tab closes during the fall
    }
    if (e.type === 'district') announce(Render.DISTRICTS[game.district % Render.DISTRICTS.length].name);
    if (e.type === 'over') showOver();
  }
}

function announce(name) {
  const el = $('district');
  el.textContent = name;
  el.classList.remove('show');
  void el.offsetWidth; // restart the animation
  el.classList.add('show');
}

// ---------- HUD ----------
const shown = {};
function put(id, value) {
  if (shown[id] === value) return;
  shown[id] = value;
  $(id).textContent = value;
}
function meter(id, fraction) {
  const el = $(id);
  el.classList.toggle('on', fraction > 0);
  el.style.setProperty('--fill', fraction.toFixed(3));
}
function updateHUD() {
  put('distance', Math.floor(game.distance).toLocaleString('en'));
  put('coins', game.coins.toLocaleString('en'));
  const m = game.multiplier();
  put('mult', m > 1 ? `×${m}` : '');
  meter('heat', game.heat);
  meter('shield', game.shield / Sim.SHIELD_TIME);
  meter('boost', game.boost / Sim.BOOST_TIME);
}

function loop(now) {
  const raw = last ? Math.min((now - last) / 1000, 0.1) : 0;
  last = now;
  let dt = paused ? 0 : raw;
  if (hitStop > 0) {
    hitStop -= raw;
    dt = 0;
  }
  if (dt > 0) {
    game.step(dt);
    handleEvents();
    updateHUD();
  }
  render.frame(game, dt);
  requestAnimationFrame(loop);
}

// ---------- input ----------
const JUMP = new Set(['Space', 'ArrowUp', 'KeyW']);
const DUCK = new Set(['ArrowDown', 'KeyS']);

// Start or restart. The short lock stops a panicked last jump skipping the score.
function confirmPress() {
  if (game.phase === 'menu') start();
  else if (game.phase === 'over' && performance.now() - overAt > 450) start();
}

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const onButton = e.target instanceof HTMLButtonElement && (e.code === 'Space' || e.code === 'Enter');
  if (onButton) return;
  if (JUMP.has(e.code) || DUCK.has(e.code)) e.preventDefault();
  if (e.repeat) return;

  if (e.code === 'KeyM') return setMuted(!muted);
  if (e.code === 'KeyP' || e.code === 'Escape') return setPaused(!paused);
  if (paused) {
    if (JUMP.has(e.code) || e.code === 'Enter') setPaused(false);
    return;
  }
  if (game.phase === 'run') {
    if (JUMP.has(e.code)) game.pressJump();
    if (DUCK.has(e.code)) game.pressDuck();
  } else if (JUMP.has(e.code) || e.code === 'KeyR' || e.code === 'Enter') {
    confirmPress();
  }
});

window.addEventListener('keyup', (e) => {
  if (JUMP.has(e.code)) game.releaseJump();
  if (DUCK.has(e.code)) game.releaseDuck();
});

// Touch: right half jumps, left half slides. A mouse click always jumps.
const pointers = new Map();
canvas.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  if (paused) return setPaused(false);
  if (game.phase !== 'run') return confirmPress();
  const duck = e.pointerType !== 'mouse' && e.clientX < window.innerWidth / 2;
  pointers.set(e.pointerId, duck);
  if (duck) game.pressDuck();
  else game.pressJump();
});
for (const type of ['pointerup', 'pointercancel']) {
  window.addEventListener(type, (e) => {
    if (!pointers.has(e.pointerId)) return;
    if (pointers.get(e.pointerId)) game.releaseDuck();
    else game.releaseJump();
    pointers.delete(e.pointerId);
  });
}
canvas.addEventListener('contextmenu', (e) => e.preventDefault());

$('play').addEventListener('click', confirmPress);
$('again').addEventListener('click', confirmPress);
$('resume').addEventListener('click', () => setPaused(false));
$('pause').addEventListener('click', (e) => { setPaused(!paused); e.currentTarget.blur(); });
$('mute').addEventListener('click', (e) => { setMuted(!muted); e.currentTarget.blur(); });

document.addEventListener('visibilitychange', () => { if (document.hidden) setPaused(true); });
window.addEventListener('blur', () => setPaused(true));
window.addEventListener('resize', layout);

setMuted(muted);
layout();
if (best > 0) {
  $('menu-best').textContent = `Best ${best.toLocaleString('en')} m · ${totalCoins.toLocaleString('en')} coins banked`;
}
// The dock can change height when the font arrives.
document.fonts.load('900 20px Archivo').then(layout, () => {});
requestAnimationFrame(loop);
