// Sneaker Run renderer: draws a Sim to a canvas. Everything is vector shapes,
// so it stays sharp at any size. Backdrops are flat cut-paper silhouettes;
// anything that matters to play gets a pale sticker edge so it reads in front.

const Render = (() => {
  const INK = '#1a1b2e';
  const PAPER = '#fff4de';
  const RED = '#e8412c';
  const GOLD = '#ffc22e';
  const TAU = Math.PI * 2;

  // One day, morning to midnight. lit = how strongly windows glow.
  const DISTRICTS = [
    { name: 'Suburb', top: '#74c0cb', low: '#ffeccb', sun: '#fffaf0', sunY: 0.30, far: '#b4d8c4', mid: '#7cb5a0', near: '#4d8c7c', shop: '#6da896', walk: '#dccba8', road: '#58606c', lit: 0 },
    { name: 'Park', top: '#4fb0cf', low: '#e6f6d2', sun: '#fffdf0', sunY: 0.16, far: '#a9d7a0', mid: '#69b077', near: '#3a8059', shop: '#5c9f70', walk: '#d8cfa4', road: '#535f63', lit: 0 },
    { name: 'Waterfront', top: '#3f97bd', low: '#ffe0a8', sun: '#fff3cc', sunY: 0.30, far: '#7fbfc8', mid: '#4b8fa6', near: '#2c6480', shop: '#457f97', walk: '#d9bd92', road: '#4d5666', lit: 0.1 },
    { name: 'Industrial', top: '#c94f3f', low: '#ffc871', sun: '#fff0b8', sunY: 0.52, far: '#d97a52', mid: '#a04f49', near: '#643444', shop: '#8b4749', walk: '#bd8d74', road: '#473f50', lit: 0.4 },
    { name: 'City', top: '#40336b', low: '#f0906d', sun: '#ffd19a', sunY: 0.72, far: '#8d5479', mid: '#583e6c', near: '#33294f', shop: '#54406f', walk: '#87698a', road: '#38324c', lit: 0.8 },
    { name: 'Downtown', top: '#10142f', low: '#434a8c', sun: '#f1f0dc', sunY: 0.20, far: '#2e3468', mid: '#20264f', near: '#161a38', shop: '#333a70', walk: '#5a6090', road: '#262a45', lit: 1 }
  ];
  const COLOR_KEYS = ['top', 'low', 'sun', 'far', 'mid', 'near', 'shop', 'walk', 'road'];

  const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
  const rgb = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const palettes = DISTRICTS.map((d) => {
    const p = { lit: d.lit, sunY: d.sunY };
    for (const k of COLOR_KEYS) p[k] = hex(d[k]);
    return p;
  });
  // Stable pseudo-random value for item decoration.
  const noise = (seed, i) => {
    const v = Math.sin(seed * 127.1 + i * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };

  function create(canvas) {
    const ctx = canvas.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const view = { w: 1280, h: 640, groundY: 500, scale: 1, playerX: 260 };
    let pal = Object.assign({}, palettes[0]);
    let shake = 0;
    let camY = 0;
    let phase = 0;
    let road = 0;
    let squash = 0;
    let spin = 0;
    let clock = 0;
    let lastStep = 0;
    const particles = [];
    const floaters = [];
    const layers = [
      { depth: 0.07, key: 'far', items: [], edge: 0 },
      { depth: 0.2, key: 'mid', items: [], edge: 0 },
      { depth: 0.5, key: 'near', items: [], edge: 0 }
    ];

    // footer: CSS pixels at the bottom that page UI covers (the menu dock).
    function resize(footer = 0) {
      const cssW = window.innerWidth;
      const cssH = window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      // Fit 640 units of height, but never show less than 760 units of road:
      // on a narrow phone the obstacles would otherwise arrive unannounced.
      const s = Math.min(cssH / 640, cssW / 760);
      view.scale = s * dpr;
      view.w = cssW / s;
      view.h = cssH / s;
      view.restY = view.h - ((view.h - 640) * 0.42 + 140);
      view.groundY = view.restY = Math.min(view.restY, view.h - footer / s - 30);
      view.playerX = clamp(view.w * 0.23, 190, 330);
      view.css = s;
    }

    // ---------- backdrop ----------
    function makeItem(layer, district, x) {
      const r = Math.random;
      const it = { x, seed: r() * 1000, district };
      const set = (kind, w, h, gap = 0) => Object.assign(it, { kind, w, h, gap });
      const key = layer.key;
      const pick = (...opts) => opts[Math.floor(r() * opts.length)]();
      if (key === 'far') {
        if (district <= 1) set('hill', 420 + r() * 300, 120 + r() * 90, -140);
        else if (district === 2) pick(() => set('sea', 500, 74, -2), () => set('sails', 500, 74, -2));
        else if (district === 3) set('stacks', 240, 190 + r() * 90, 20);
        else set('tower', 70 + r() * 60, 170 + r() * 170, r() * 8);
      } else if (key === 'mid') {
        if (district === 0) pick(() => set('house', 150, 120, 26), () => set('house', 180, 130, 20), () => set('tree', 90, 120, 10));
        else if (district === 1) pick(() => set('tree', 110, 150, -14), () => set('poplar', 46, 175, 6), () => set('tree', 90, 115, 0));
        else if (district === 2) pick(() => set('crane', 170, 230, 50), () => set('shed', 200, 90, 26), () => set('lighthouse', 60, 200, 80));
        else if (district === 3) pick(() => set('factory', 260, 120, 14), () => set('tank', 100, 110, 20), () => set('stacks', 180, 200, 10));
        else pick(() => set('block', 96, 150 + r() * 90, 6), () => set('waterTower', 110, 150 + r() * 60, 4), () => set('block', 120, 120 + r() * 120, 10));
      } else {
        if (district === 0) pick(() => set('fence', 200, 44, 0), () => set('hedge', 130, 46, 60), () => set('tree', 80, 110, 120));
        else if (district === 1) pick(() => set('hedge', 160, 40, 40), () => set('lamp', 30, 150, 160), () => set('bench', 90, 40, 110));
        else if (district === 2) set('rail', 220, 46, 0);
        else if (district === 3) pick(() => set('chain', 240, 76, 0), () => set('container', 150, 70, 60));
        else pick(() => set('lamp', 30, 160, 170), () => set('hydrant', 24, 34, 200), () => set('fence', 160, 40, 90));
      }
      return it;
    }

    function updateLayers(dx, district) {
      for (const layer of layers) {
        const d = dx * layer.depth;
        layer.edge -= d;
        for (const it of layer.items) it.x -= d;
        layer.items = layer.items.filter((it) => it.x + it.w > -60);
        while (layer.edge < view.w + 80) {
          let it = makeItem(layer, district, layer.edge);
          // Avoid twin landmarks side by side.
          if (it.kind === layer.lastKind) it = makeItem(layer, district, layer.edge);
          layer.lastKind = it.kind;
          layer.items.push(it);
          layer.edge += it.w + it.gap;
        }
      }
    }

    function fillPoly(points) {
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.fill();
    }
    function disc(x, y, r) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }

    function windows(it, x, top, w, h, cw, ch, color, density) {
      const gx = cw * 1.9;
      const gy = ch * 1.75;
      const cols = Math.floor((w - cw) / gx);
      const pad = (w - (cols - 1) * gx - cw) / 2;
      const rows = Math.floor((h - ch) / gy);
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (noise(it.seed, r * 17 + c) < density) ctx.rect(x + pad + c * gx, top + ch * 0.8 + r * gy, cw, ch);
        }
      }
      ctx.fill();
    }

    function drawItem(it, layer, color) {
      const { x, w, h, seed } = it;
      const shade = rgb(mix(color, hex(INK), 0.14));
      const glow = rgb(mix(mix(color, [255, 255, 255], 0.16), [255, 205, 105], pal.lit), layer.key === 'far' ? 0.55 : 0.9);
      const c = rgb(color);
      ctx.fillStyle = c;
      switch (it.kind) {
        case 'hill':
          ctx.beginPath();
          ctx.moveTo(x, 0);
          ctx.quadraticCurveTo(x + w / 2, -h * 2, x + w, 0);
          ctx.fill();
          break;
        case 'sea':
        case 'sails':
          ctx.fillRect(x - 1, -h, w + 3, h);
          ctx.fillStyle = rgb(mix(color, [255, 255, 255], 0.35));
          for (let i = 0; i < 7; i++) {
            ctx.fillRect(x + noise(seed, i) * (w - 60), -h + 10 + i * 8, 24 + noise(seed, i + 9) * 40, 2.5);
          }
          if (it.kind === 'sails') {
            const sx = x + 90 + noise(seed, 3) * 260;
            ctx.fillStyle = rgb(mix(color, [255, 255, 255], 0.7));
            fillPoly([[sx, -h - 62], [sx, -h - 6], [sx + 36, -h - 6]]);
            fillPoly([[sx - 5, -h - 48], [sx - 5, -h - 6], [sx - 26, -h - 6]]);
            ctx.fillStyle = shade;
            fillPoly([[sx - 30, -h - 3], [sx + 40, -h - 3], [sx + 28, -h + 9], [sx - 20, -h + 9]]);
          }
          break;
        case 'tower':
          ctx.fillRect(x, -h, w, h);
          if (noise(seed, 1) > 0.6) ctx.fillRect(x + w / 2 - 2, -h - 34, 4, 34);
          else if (noise(seed, 1) > 0.3) ctx.fillRect(x + w * 0.2, -h - 16, w * 0.6, 17);
          windows(it, x, -h, w, h, 7, 10, glow, 0.35 + pal.lit * 0.2);
          break;
        case 'stacks':
          ctx.fillRect(x, -h * 0.4, w, h * 0.4);
          for (let i = 0; i < 2; i++) {
            const sx = x + w * (0.25 + i * 0.36);
            const sh = h * (1 - i * 0.2);
            fillPoly([[sx, 0], [sx + 6, -sh], [sx + 26, -sh], [sx + 32, 0]]);
            ctx.globalAlpha = 0.35;
            for (let s = 0; s < 4; s++) {
              const t = (clock * 0.12 + s / 4 + noise(seed, i)) % 1;
              ctx.globalAlpha = 0.4 * (1 - t);
              disc(sx + 16 - t * 70, -sh - 8 - t * 80, 9 + t * 24);
            }
            ctx.globalAlpha = 1;
          }
          break;
        case 'house': {
          const b = h * 0.55;
          ctx.fillRect(x, -b, w, b);
          ctx.fillRect(x + w * 0.72, -h - 4, 15, h * 0.4);
          ctx.fillStyle = shade;
          fillPoly([[x - 10, -b], [x + w * 0.3, -h], [x + w * 0.7, -h], [x + w + 10, -b]]);
          ctx.fillStyle = glow;
          ctx.fillRect(x + 18, -b + 16, 24, 22);
          ctx.fillRect(x + w - 42, -b + 16, 24, 22);
          ctx.fillStyle = shade;
          ctx.fillRect(x + w / 2 - 11, -42, 22, 42);
          break;
        }
        case 'tree':
          ctx.fillStyle = shade;
          ctx.fillRect(x + w / 2 - 5, -h * 0.5, 10, h * 0.5);
          ctx.fillStyle = c;
          disc(x + w * 0.5, -h * 0.72, w * 0.36);
          disc(x + w * 0.27, -h * 0.5, w * 0.27);
          disc(x + w * 0.73, -h * 0.5, w * 0.27);
          break;
        case 'poplar':
          ctx.beginPath();
          ctx.ellipse(x + w / 2, -h * 0.55, w / 2, h * 0.45, 0, 0, TAU);
          ctx.fill();
          ctx.fillRect(x + w / 2 - 4, -h * 0.2, 8, h * 0.2);
          break;
        case 'crane':
          fillPoly([[x + 40, 0], [x + 52, -h], [x + 62, -h], [x + 74, 0], [x + 64, 0], [x + 57, -h * 0.8], [x + 50, 0]]);
          fillPoly([[x, -h + 22], [x + 57, -h - 16], [x + w, -h + 14], [x + w, -h + 24], [x, -h + 30]]);
          ctx.fillRect(x + w - 26, -h + 20, 3, 70);
          ctx.fillRect(x + w - 40, -h + 90, 32, 20);
          break;
        case 'shed':
          fillPoly([[x, 0], [x, -h * 0.65], [x + w / 2, -h], [x + w, -h * 0.65], [x + w, 0]]);
          ctx.fillStyle = shade;
          ctx.fillRect(x + w / 2 - 28, -h * 0.5, 56, h * 0.5);
          break;
        case 'lighthouse':
          fillPoly([[x + 6, 0], [x + 18, -h + 32], [x + w - 18, -h + 32], [x + w - 6, 0]]);
          ctx.fillStyle = shade;
          ctx.fillRect(x + 12, -h + 28, w - 24, 6);
          fillPoly([[x + 16, -h + 8], [x + w / 2, -h - 10], [x + w - 16, -h + 8]]);
          ctx.fillRect(x + 14, -h * 0.5, w - 28, 20);
          ctx.fillStyle = rgb([255, 226, 150]);
          ctx.fillRect(x + 21, -h + 8, w - 42, 20);
          break;
        case 'factory': {
          const n = 4;
          const tw = w / n;
          const pts = [[x, 0]];
          for (let i = 0; i < n; i++) pts.push([x + i * tw, -h * 0.65], [x + i * tw, -h], [x + (i + 1) * tw, -h * 0.65]);
          pts.push([x + w, 0]);
          fillPoly(pts);
          windows(it, x, -h * 0.62, w, h * 0.6, 20, 13, glow, 0.6);
          break;
        }
        case 'tank':
          ctx.fillRect(x, -h + 16, w, h - 16);
          ctx.beginPath();
          ctx.ellipse(x + w / 2, -h + 16, w / 2, 16, 0, 0, TAU);
          ctx.fill();
          ctx.fillStyle = shade;
          ctx.fillRect(x, -h * 0.62, w, 6);
          break;
        case 'block':
        case 'waterTower':
          ctx.fillRect(x, -h, w, h);
          ctx.fillStyle = shade;
          ctx.fillRect(x - 3, -h, w + 6, 7);
          if (it.kind === 'waterTower') {
            ctx.fillRect(x + 32, -h - 30, 4, 30);
            ctx.fillRect(x + 62, -h - 30, 4, 30);
            ctx.fillRect(x + 26, -h - 62, 46, 36);
            fillPoly([[x + 22, -h - 62], [x + 49, -h - 82], [x + 76, -h - 62]]);
          }
          windows(it, x, -h + 8, w, h - 8, 12, 17, glow, 0.35 + pal.lit * 0.25);
          break;
        case 'fence':
          for (let i = 0; i < w / 20; i++) {
            fillPoly([[x + i * 20 + 3, 0], [x + i * 20 + 3, -h + 7], [x + i * 20 + 9, -h], [x + i * 20 + 15, -h + 7], [x + i * 20 + 15, 0]]);
          }
          ctx.fillRect(x, -h * 0.66, w, 5);
          break;
        case 'hedge':
          ctx.beginPath();
          ctx.roundRect(x, -h, w, h + 10, 20);
          ctx.fill();
          break;
        case 'lamp':
          ctx.fillRect(x + 12, -h, 5, h);
          ctx.fillRect(x + 12, -h, 30, 5);
          if (pal.lit > 0.05) {
            ctx.globalAlpha = 0.16 * pal.lit;
            ctx.fillStyle = '#ffdf9a';
            fillPoly([[x + 24, -h + 8], [x + 44, -h + 8], [x + 92, 4], [x - 24, 4]]);
            ctx.globalAlpha = 1;
          }
          ctx.fillStyle = pal.lit > 0.05 ? '#ffe7ac' : shade;
          ctx.fillRect(x + 24, -h + 3, 20, 6);
          break;
        case 'bench':
          ctx.fillRect(x, -22, w, 6);
          ctx.fillRect(x, -40, w, 9);
          ctx.fillRect(x + 10, -40, 5, 40);
          ctx.fillRect(x + w - 15, -40, 5, 40);
          break;
        case 'rail':
          ctx.fillRect(x, -h, w, 6);
          ctx.fillRect(x, -h * 0.55, w, 4);
          for (let i = 0; i < 4; i++) ctx.fillRect(x + i * 55, -h - 4, 7, h + 4);
          break;
        case 'chain':
          ctx.strokeStyle = rgb(color, 0.45);
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          for (let i = 0; i < w; i += 14) {
            ctx.moveTo(x + i, 0); ctx.lineTo(x + Math.min(w, i + h), -Math.min(h, w - i));
            ctx.moveTo(x + i, -h); ctx.lineTo(x + Math.min(w, i + h), -h + Math.min(h, w - i));
          }
          ctx.stroke();
          ctx.fillRect(x, -h, w, 4);
          ctx.fillRect(x, -h, 5, h);
          ctx.fillRect(x + w / 2, -h, 5, h);
          break;
        case 'container':
          ctx.fillRect(x, -h, w, h);
          ctx.fillStyle = shade;
          for (let i = 8; i < w - 6; i += 13) ctx.fillRect(x + i, -h + 8, 5, h - 16);
          break;
        case 'hydrant':
          ctx.fillRect(x + 6, -h + 6, 12, h - 6);
          ctx.fillRect(x + 1, -h * 0.6, 22, 7);
          disc(x + 12, -h + 7, 6);
          break;
      }
    }

    function drawBackdrop() {
      const horizon = view.groundY;
      const sky = ctx.createLinearGradient(0, 0, 0, horizon);
      sky.addColorStop(0, rgb(pal.top));
      sky.addColorStop(1, rgb(pal.low));
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, view.w, horizon + 40);

      if (pal.lit > 0.7) {
        ctx.fillStyle = '#fff';
        for (let i = 0; i < 60; i++) {
          ctx.globalAlpha = (pal.lit - 0.7) * 2.4 * (0.4 + 0.6 * noise(i, 5));
          ctx.fillRect(noise(i, 1) * view.w, noise(i, 2) * horizon * 0.6, 2, 2);
        }
        ctx.globalAlpha = 1;
      }

      const sx = view.w * 0.72;
      const sy = horizon * pal.sunY;
      ctx.fillStyle = rgb(pal.sun, 0.16);
      disc(sx, sy, 104);
      ctx.fillStyle = rgb(pal.sun);
      disc(sx, sy, 66);

      // Flat clouds on their own slow drift.
      ctx.fillStyle = rgb(mix(pal.low, [255, 255, 255], 0.55 * (1 - pal.lit * 0.85)), 0.75);
      for (let i = 0; i < 5; i++) {
        const span = view.w + 300;
        const cx = ((noise(i, 7) * span - road * 0.03 - clock * 4) % span + span) % span - 200;
        const cy = horizon * (0.1 + 0.32 * noise(i, 8));
        const cw = 110 + noise(i, 9) * 90;
        ctx.beginPath();
        ctx.roundRect(cx, cy, cw, 20, 10);
        ctx.roundRect(cx + cw * 0.22, cy - 15, cw * 0.5, 30, 15);
        ctx.fill();
      }
    }

    function drawGround() {
      ctx.fillStyle = rgb(pal.walk);
      ctx.fillRect(-30, -26, view.w + 60, 26);
      ctx.fillStyle = rgb(mix(pal.walk, hex(INK), 0.2));
      for (let x = -30 - (road % 120); x < view.w + 30; x += 120) {
        fillPoly([[x, 0], [x + 3, 0], [x + 13, -26], [x + 10, -26]]);
      }
      ctx.fillStyle = rgb(mix(pal.walk, [255, 255, 255], 0.35));
      ctx.fillRect(-30, -5, view.w + 60, 5);
      ctx.fillStyle = rgb(mix(pal.road, hex(INK), 0.35));
      ctx.fillRect(-30, 0, view.w + 60, 7);
      ctx.fillStyle = rgb(pal.road);
      ctx.fillRect(-30, 7, view.w + 60, view.h);
      ctx.fillStyle = rgb(mix(pal.road, [255, 244, 222], 0.65));
      for (let x = -30 - ((road * 1.12) % 190); x < view.w + 30; x += 190) {
        fillPoly([[x, 74], [x + 84, 74], [x + 78, 83], [x - 6, 83]]);
      }
    }

    // ---------- play objects ----------
    // Draws `shape` twice: a wide pale edge, then the real thing on top.
    function sticker(shape) {
      shape(true);
      shape(false);
    }
    function box(edge, x, y, w, h, r, color) {
      ctx.beginPath();
      if (edge) {
        ctx.fillStyle = PAPER;
        ctx.roundRect(x - 4, y - 4, w + 8, h + 8, r + 4);
      } else {
        ctx.fillStyle = color;
        ctx.roundRect(x, y, w, h, r);
      }
      ctx.fill();
    }
    function shadow(x, w, height) {
      const k = clamp(1 - height / 420, 0.25, 1);
      ctx.fillStyle = `rgba(16,14,34,${0.34 * k})`;
      ctx.beginPath();
      ctx.ellipse(x, 15, (w / 2) * k, 6 * k, 0, 0, TAU);
      ctx.fill();
    }

    const CAR_COLORS = ['#ffc22e', '#2f7de0', '#f2f0ea', '#25a37c'];
    function drawCar(w, o) {
      const color = CAR_COLORS[o.variant];
      sticker((e) => {
        ctx.beginPath();
        ctx.moveTo(34, -40);
        ctx.lineTo(54, -72);
        ctx.quadraticCurveTo(57, -76, 63, -76);
        ctx.lineTo(108, -76);
        ctx.quadraticCurveTo(114, -76, 118, -71);
        ctx.lineTo(138, -40);
        ctx.closePath();
        if (e) { ctx.strokeStyle = PAPER; ctx.lineJoin = 'round'; ctx.lineWidth = 8; ctx.stroke(); }
        ctx.fillStyle = e ? PAPER : color;
        ctx.fill();
        box(e, 0, -44, w, 34, 10, color);
        if (e) {
          ctx.fillStyle = PAPER;
          disc(36, -8, 20); disc(w - 36, -8, 20);
        }
      });
      ctx.fillStyle = '#27344f';
      fillPoly([[46, -42], [61, -68], [83, -68], [83, -42]]);
      fillPoly([[89, -42], [89, -68], [108, -68], [126, -42]]);
      ctx.fillStyle = 'rgba(255,255,255,.28)';
      fillPoly([[56, -46], [67, -66], [73, -66], [62, -46]]);
      ctx.fillStyle = 'rgba(20,18,40,.2)';
      ctx.fillRect(0, -22, w, 5);
      ctx.fillStyle = PAPER;
      ctx.fillRect(2, -36, 9, 10);
      ctx.fillStyle = RED;
      ctx.fillRect(w - 10, -36, 8, 10);
      for (const cx of [36, w - 36]) {
        ctx.fillStyle = INK;
        disc(cx, -8, 16);
        ctx.fillStyle = '#c9ccd6';
        disc(cx, -8, 7);
      }
      if (o.variant === 0) {
        box(false, 74, -88, 28, 12, 3, INK);
        ctx.fillStyle = GOLD;
        ctx.font = '800 9px Archivo, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('TAXI', 88, -79);
      }
    }

    function stripes(x, y, w, h, a, b) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 4);
      ctx.fillStyle = a;
      ctx.fill();
      ctx.clip();
      ctx.fillStyle = b;
      for (let i = -h; i < w + h; i += 28) fillPoly([[x + i, y + h], [x + i + 14, y + h], [x + i + 14 + h, y], [x + i + h, y]]);
      ctx.restore();
    }

    function drawBarrier(w) {
      sticker((e) => {
        box(e, 12, -56, 9, 60, 2, INK);
        box(e, w - 21, -56, 9, 60, 2, INK);
        box(e, 4, -4, 25, 8, 2, INK);
        box(e, w - 29, -4, 25, 8, 2, INK);
        box(e, 0, -56, w, 20, 4, RED);
        box(e, 0, -30, w, 16, 4, RED);
      });
      stripes(0, -56, w, 20, '#ff6b1f', PAPER);
      stripes(0, -30, w, 16, '#ff6b1f', PAPER);
    }

    function drawBoxes(w, o) {
      const colors = ['#ff6b1f', '#2f7de0', '#e8412c', '#25a37c'];
      const rows = [[0, 84], [5, 76], [-1, 80], [8, 70]];
      const h = 25;
      sticker((e) => {
        rows.forEach(([x, bw], i) => box(e, x, 2 - h * (i + 1), bw, h - 1, 2, colors[(o.variant + i) % 4]));
      });
      rows.forEach(([x, bw], i) => {
        const y = 2 - h * (i + 1);
        ctx.fillStyle = 'rgba(20,18,40,.24)';
        ctx.fillRect(x, y + 8, bw, 2.5);
        ctx.fillStyle = PAPER;
        ctx.fillRect(x + bw - 27, y + 12, 21, 9);
        ctx.fillStyle = INK;
        ctx.fillRect(x + bw - 24, y + 14, 9, 5);
        ctx.fillRect(x + bw - 12, y + 14, 2, 5);
      });
    }

    function drawBeam(w) {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(18, -160); ctx.lineTo(w / 2, -250);
      ctx.lineTo(w - 18, -160);
      ctx.moveTo(w / 2, -250); ctx.lineTo(w / 2, -1400);
      ctx.stroke();
      sticker((e) => box(e, 0, -162, w, 96, 6, INK));
      stripes(7, -155, w - 14, 18, GOLD, INK);
      stripes(7, -91, w - 14, 18, GOLD, INK);
      ctx.fillStyle = PAPER;
      ctx.font = '900 27px Archivo, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('DUCK', w / 2, -104);
    }

    const DRAW = { car: drawCar, barrier: drawBarrier, boxes: drawBoxes, beam: drawBeam };
    function drawObstacle(o, dt) {
      if (!o.hit) {
        if (o.type !== 'beam') shadow(o.x + o.w / 2, o.w * 1.1, 0);
        ctx.save();
        ctx.translate(o.x, 10);
        DRAW[o.type](o.w, o);
        ctx.restore();
        return;
      }
      // Knocked away: tumble up and off.
      o.t = (o.t || 0) + dt;
      if (o.t > 1.2) return;
      ctx.save();
      ctx.translate(o.x + o.w / 2 + o.t * 620, -40 - 560 * o.t + 900 * o.t * o.t);
      ctx.rotate(o.t * 7);
      ctx.translate(-o.w / 2, o.type === 'beam' ? 110 : 40);
      if (o.type === 'beam') stripes(0, -140, o.w, 50, GOLD, INK);
      else DRAW[o.type](o.w, o);
      ctx.restore();
    }

    const SHOPS = ['KICKS', 'DELI', 'WASH', 'VINYL'];
    const AWNINGS = ['#e8412c', '#25a37c', '#2f7de0', '#ff8a1f'];
    function drawPlatform(p) {
      const h = -p.y;
      const wall = rgb(pal.shop);
      const dark = rgb(mix(pal.shop, hex(INK), 0.28));
      const { x, w } = p;
      ctx.fillStyle = wall;
      ctx.fillRect(x + 10, p.y + 12, w - 20, h - 18);
      // Window, door, and a second storey when there is room.
      const glass = rgb(mix(mix(pal.shop, [255, 255, 255], 0.3), [255, 212, 120], 0.35 + pal.lit * 0.5));
      ctx.fillStyle = glass;
      ctx.fillRect(x + 24, -78, w - 92, 50);
      ctx.fillStyle = dark;
      ctx.fillRect(x + w - 56, -80, 32, 74);
      if (h > 180) {
        ctx.fillStyle = glass;
        for (let i = 0; i < 3; i++) ctx.fillRect(x + 28 + i * ((w - 84) / 2), p.y + 62, 28, Math.min(46, h - 170));
      }
      // Sign over the window, or painted on the glass of a low shop.
      ctx.font = '900 19px Archivo, sans-serif';
      ctx.textAlign = 'left';
      ctx.fillStyle = h > 180 ? rgb(pal.sun, 0.95) : dark;
      ctx.fillText(SHOPS[p.variant], x + (h > 180 ? 25 : 34), h > 180 ? -88 : -46);

      // The awning is the running surface, so it carries the bright ink.
      box(true, x, p.y + 8, w, 12, 3);
      ctx.fillStyle = INK;
      ctx.fillRect(x, p.y + 8, w, 8);
      const n = Math.round(w / 24);
      const sw = w / n;
      for (let i = 0; i < n; i++) {
        ctx.fillStyle = i % 2 ? PAPER : AWNINGS[p.variant];
        ctx.beginPath();
        ctx.moveTo(x + i * sw, p.y + 16);
        ctx.lineTo(x + (i + 1) * sw, p.y + 16);
        ctx.lineTo(x + (i + 1) * sw, p.y + 32);
        ctx.arc(x + (i + 0.5) * sw, p.y + 32, sw / 2, 0, Math.PI);
        ctx.fill();
      }
    }

    function drawPickup(c) {
      const y = c.y + (c.type === 'coin' ? 0 : Math.sin(clock * 4) * 6);
      ctx.save();
      ctx.translate(c.x, y);
      if (c.type === 'coin') {
        const turn = Math.cos(clock * 5 + c.x * 0.012);
        const sx = Math.max(0.16, Math.abs(turn));
        ctx.scale(sx, 1);
        ctx.fillStyle = INK; disc(0, 0, 18);
        ctx.fillStyle = GOLD; disc(0, 0, 14.5);
        ctx.fillStyle = '#e59a12';
        ctx.fillRect(-3, -8, 6, 16);
        ctx.fillStyle = '#fff3bf';
        ctx.fillRect(-9, -5, 3, 9);
      } else {
        const shield = c.type === 'shield';
        ctx.fillStyle = PAPER; disc(0, 0, 29);
        ctx.fillStyle = shield ? '#2f7de0' : RED; disc(0, 0, 25);
        ctx.fillStyle = PAPER;
        if (shield) {
          ctx.beginPath();
          ctx.moveTo(0, -15); ctx.lineTo(13, -10);
          ctx.quadraticCurveTo(13, 8, 0, 16);
          ctx.quadraticCurveTo(-13, 8, -13, -10);
          ctx.fill();
        } else {
          fillPoly([[4, -17], [-11, 3], [-1, 3], [-4, 17], [11, -4], [1, -4]]);
        }
      }
      ctx.restore();
    }

    // ---------- people ----------
    const RUNNER = { shirt: '#ffffff', sleeve: '#e3e6ee', legs: '#2f62c9', legsBack: '#234a9c', skin: '#f6c39a', hair: '#d8371f', shoe: '#ffffff', trim: RED, belly: 17 };
    const SUITS = [
      { shirt: '#20243d', sleeve: '#2d3252', legs: '#20243d', legsBack: '#15182b', skin: '#efc3a0', hair: null, shoe: '#0f1120', trim: '#0f1120', tie: RED, belly: 24 },
      { shirt: '#2b2b33', sleeve: '#3b3b45', legs: '#2b2b33', legsBack: '#1b1b22', skin: '#c98f64', hair: '#15151c', shoe: '#0f1120', trim: '#0f1120', tie: GOLD, belly: 21 },
      { shirt: '#2d4a86', sleeve: '#3a5ba0', legs: '#2d4a86', legsBack: '#203666', skin: '#f3c8a4', hair: '#1b1a22', shoe: '#0f1120', trim: '#0f1120', tie: RED, belly: 21 }
    ];

    // Angles are measured from straight down, positive forward.
    const reach = (x, y, a, len) => [x + Math.sin(a) * len, y + Math.cos(a) * len];

    function pose(mode, p, vy) {
      const legs = [];
      const arms = [];
      let lean = 0.16;
      for (const s of [0, Math.PI]) {
        const q = p + s;
        if (mode === 'air') {
          const up = clamp(-vy / 900, -1, 1);
          legs.push(s ? [-0.55 - up * 0.25, 1.0 + up * 0.35] : [1.05 + up * 0.2, 1.25]);
          arms.push(s ? [1.5 + up * 0.8, 0.7] : [-1.0 - up * 0.3, 0.8]);
        } else {
          legs.push([0.12 + 0.88 * Math.sin(q), 0.18 + 1.45 * Math.max(0, Math.cos(q))]);
          arms.push([-0.05 - 1.0 * Math.sin(q), 1.55]);
        }
      }
      if (mode === 'air') lean = 0.1;
      if (mode === 'slide') {
        lean = -0.95;
        legs[0] = [1.5, 0.05];
        legs[1] = [1.95, 1.35];
        arms[0] = [-1.0, 0.3];
        arms[1] = [1.1, 0.5];
      }
      if (mode === 'stumble') {
        lean = 0.62;
        arms[0] = [2.0 + Math.sin(p * 2) * 0.5, 0.3];
        arms[1] = [1.4 - Math.sin(p * 2) * 0.5, 0.3];
      }
      if (mode === 'stand') {
        lean = 0.42;
        legs[0] = [0.35, 0.4]; legs[1] = [-0.25, 0.2];
        arms[0] = [0.55, 0.15]; arms[1] = [0.4, 0.1];
      }
      return { legs, arms, lean };
    }

    function drawShoe(edge, [x, y], a, look) {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-a);
      if (edge) {
        box(true, -9, -8, 29, 16, 6);
      } else {
        ctx.fillStyle = look.shoe;
        ctx.beginPath();
        ctx.moveTo(-9, -9);
        ctx.lineTo(5, -9);
        ctx.quadraticCurveTo(9, -2, 18, -1);
        ctx.quadraticCurveTo(21, 0, 20, 5);
        ctx.lineTo(-9, 5);
        ctx.fill();
        ctx.fillStyle = look.trim;
        ctx.fillRect(-9, 4, 29, 4);
        if (look === RUNNER) {
          fillPoly([[-9, -9], [-4, -9], [-3, 3], [-9, 3]]);
          fillPoly([[1, -5], [4, -5], [2, 3], [-1, 3]]);
          fillPoly([[6, -3], [9, -2], [7, 3], [4, 3]]);
        }
      }
      ctx.restore();
    }

    function drawPerson(look, mode, p, vy) {
      const s = pose(mode, p, vy);
      const THIGH = 25;
      const SHIN = 25;
      const legs = s.legs.map(([a, bend]) => {
        const knee = reach(0, 0, a, THIGH);
        const ankle = reach(knee[0], knee[1], a - bend, SHIN);
        return { knee, ankle, foot: clamp(a - bend, -1.3, 0.7) };
      });
      // Hang the hips so the lowest shoe just touches the floor.
      const low = Math.max(...legs.map((l) => l.ankle[1] + (l.foot < -0.2 ? 5 : 8)));
      const hipY = mode === 'slide' ? -17 : mode === 'air' ? -48 : -low;
      const hipX = mode === 'slide' ? -8 : 0;
      const neck = [hipX + Math.sin(s.lean) * 38, hipY - Math.cos(s.lean) * 38];
      const headLean = mode === 'slide' ? -0.45 : s.lean * 0.7;
      const head = [neck[0] + Math.sin(headLean) * 18, neck[1] - Math.cos(headLean) * 18];
      const arms = s.arms.map(([a, bend]) => {
        const elbow = reach(neck[0], neck[1] + 7, a, 17);
        return { elbow, hand: reach(elbow[0], elbow[1], a + bend, 17) };
      });
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const limb = (edge, pts, width, color) => {
        ctx.strokeStyle = edge ? PAPER : color;
        ctx.lineWidth = width + (edge ? 8 : 0);
        ctx.beginPath();
        pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.stroke();
      };
      const at = ([x, y]) => [x + hipX, y + hipY];
      const leg = (e, l, color) => {
        limb(e, [[hipX, hipY], at(l.knee), at(l.ankle)], 13, color);
        drawShoe(e, at(l.ankle), l.foot, look);
      };
      const arm = (e, a, color) => {
        limb(e, [[neck[0], neck[1] + 7], a.elbow, a.hand], 9.5, color);
        if (!e) { ctx.fillStyle = look.skin; disc(a.hand[0], a.hand[1], 6); }
      };

      sticker((e) => {
        arm(e, arms[1], look.sleeve);
        leg(e, legs[1], look.legsBack);
        leg(e, legs[0], look.legs);
        limb(e, [[hipX, hipY - 4], [neck[0], neck[1] + 9]], look.belly + 3, look.shirt);
        ctx.save();
        ctx.translate(head[0], head[1]);
        ctx.rotate(headLean * 0.6);
        if (e) {
          ctx.fillStyle = PAPER;
          disc(0, -1, 19);
        } else {
          drawHead(look);
        }
        ctx.restore();
        if (!e && look.tie) {
          const flap = Math.sin(p * 2) * 6;
          ctx.fillStyle = PAPER;
          fillPoly([[neck[0] - 1, neck[1] - 1], [neck[0] + 12, neck[1] + 1], [neck[0] + 4, neck[1] + 15]]);
          ctx.strokeStyle = look.tie;
          ctx.lineWidth = 6;
          ctx.beginPath();
          ctx.moveTo(neck[0] + 6, neck[1] + 4);
          ctx.quadraticCurveTo(neck[0] - 2, neck[1] + 16, neck[0] - 24, neck[1] + 10 + flap);
          ctx.stroke();
        }
        arm(e, arms[0], look.sleeve);
      });
    }

    function drawHead(look) {
      ctx.fillStyle = look.skin;
      ctx.beginPath();
      ctx.roundRect(-12, -13, 25, 27, 10);
      ctx.fill();
      ctx.fillRect(10, -1, 6, 6); // nose
      if (look === RUNNER) {
        ctx.fillStyle = look.hair;
        ctx.beginPath();
        ctx.moveTo(14, -7);
        ctx.quadraticCurveTo(14, -21, -2, -19);
        ctx.quadraticCurveTo(-15, -19, -24, -10 + Math.sin(phase) * 3);
        ctx.lineTo(-15, -7);
        ctx.lineTo(-24, 1 + Math.sin(phase + 1) * 3);
        ctx.lineTo(-12, 3);
        ctx.lineTo(-6, -5);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = INK;
        ctx.fillRect(6, -3, 4, 6);
      } else {
        if (look.hair) {
          ctx.fillStyle = look.hair;
          ctx.beginPath();
          ctx.moveTo(14, -7);
          ctx.quadraticCurveTo(13, -19, -2, -18);
          ctx.quadraticCurveTo(-16, -17, -14, 4);
          ctx.lineTo(-8, 3);
          ctx.lineTo(-7, -7);
          ctx.fill();
        }
        ctx.fillStyle = '#0c0d18'; // shades
        ctx.fillRect(-8, -4, 22, 3);
        ctx.fillRect(1, -4, 13, 8);
      }
    }

    function drawPlayer(g) {
      const p = g.player;
      const dead = g.phase === 'dying' || g.phase === 'over';
      const crashed = dead && g.reason === 'crash';
      let mode = 'run';
      if (g.sliding() && g.phase === 'run') mode = 'slide';
      else if (!p.grounded || crashed) mode = 'air';
      else if (dead) mode = 'stand';
      else if (p.stumble > 0) mode = 'stumble';

      // Floor under the runner, for the shadow.
      let floor = 0;
      for (const plat of g.platforms) {
        if (p.x > plat.x && p.x < plat.x + plat.w && p.y <= plat.y + 1) floor = Math.min(floor, plat.y);
      }
      ctx.save();
      ctx.translate(0, floor);
      shadow(p.x, 74, floor - p.y);
      ctx.restore();

      ctx.save();
      ctx.translate(p.x, p.y + 12);
      if (crashed) {
        ctx.translate(0, -45);
        ctx.rotate(spin);
        ctx.translate(0, 45);
      }
      ctx.scale(1 + squash, 1 - squash);
      drawPerson(RUNNER, mode, phase, p.vy);
      ctx.restore();

      if (g.shield > 0) {
        const blink = g.shield < 1.5 && Math.sin(clock * 22) > 0;
        const cy = p.y - (mode === 'slide' ? 20 : 42);
        ctx.strokeStyle = PAPER;
        ctx.lineWidth = 7;
        ctx.globalAlpha = blink ? 0.25 : 1;
        ctx.beginPath(); ctx.arc(p.x + 4, cy, 72, 0, TAU); ctx.stroke();
        ctx.strokeStyle = '#2f7de0';
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.globalAlpha = blink ? 0.05 : 0.16;
        ctx.fillStyle = '#2f7de0';
        disc(p.x + 4, cy, 70);
        ctx.globalAlpha = 1;
      }
    }

    function drawChasers(g) {
      const dead = g.phase === 'dying' || g.phase === 'over';
      for (const c of [...g.chasers].reverse()) {
        const x = g.player.x - c.gap;
        if (x < -80) continue;
        shadow(x, 78, -c.y);
        ctx.save();
        ctx.translate(x, c.y + 12);
        ctx.scale(1.07, 1.07);
        const mode = c.y < 0 ? 'air' : dead && g.drag < 0.3 ? 'stand' : c.sliding ? 'slide' : 'run';
        drawPerson(SUITS[c.i], mode, phase * 0.95 + c.i * 2.1, c.vy);
        ctx.restore();
      }
    }

    // ---------- effects ----------
    function puff(x, y, n, opts = {}) {
      for (let i = 0; i < n; i++) {
        particles.push({
          x, y, t: 0,
          life: 0.3 + Math.random() * 0.35,
          vx: (opts.vx || -120) + (Math.random() - 0.5) * (opts.spread || 160),
          vy: (opts.vy || -60) - Math.random() * (opts.rise || 90),
          g: opts.g || 0,
          r: opts.r || 5 + Math.random() * 7,
          color: opts.color ? opts.color[i % opts.color.length] : PAPER,
          square: !!opts.square
        });
      }
    }
    function addShake(v) {
      if (!reduced.matches) shake = Math.max(shake, v);
    }

    function event(g, e) {
      const p = g.player;
      const confetti = [RED, GOLD, PAPER, '#ff6b1f', '#2f7de0'];
      const burst = { vx: 160, vy: -120, rise: 380, spread: 620, g: 1300, r: 7, square: true, color: confetti };
      switch (e.type) {
        case 'jump':
          squash = -0.2;
          puff(p.x - 6, p.y + 8, e.air ? 8 : 6, e.air ? { vy: 60, rise: -60 } : {});
          break;
        case 'land':
          squash = clamp(e.impact / 4500, 0.05, 0.26);
          puff(p.x, p.y + 8, 7, { spread: 300 });
          if (e.impact > 1100) addShake(5);
          break;
        case 'slide': squash = 0.12; puff(p.x + 20, p.y + 8, 6); break;
        case 'bounce': squash = 0.28; puff(e.x, e.y + 8, 8, { spread: 320 }); break;
        case 'coin':
          puff(e.x, e.y, 5, { vx: 0, vy: 0, rise: 120, spread: 260, r: 4, color: [GOLD, PAPER] });
          floaters.push({ x: e.x, y: e.y - 16, t: 0, text: `+${e.value}`, size: 16 + e.value * 3 });
          break;
        case 'shield':
        case 'boost':
          puff(e.x, e.y, 14, { vx: 0, vy: 0, rise: 200, spread: 460, color: [PAPER, e.type === 'shield' ? '#2f7de0' : RED] });
          floaters.push({ x: e.x, y: e.y - 40, t: 0, text: e.type === 'shield' ? 'SHIELD' : 'BOOST', size: 28 });
          break;
        case 'smash':
        case 'shieldBreak': puff(e.x, e.y, 18, burst); addShake(10); break;
        case 'stumble': puff(e.x, e.y, 12, burst); addShake(12); break;
        case 'crash': spin = 0; puff(p.x + 24, p.y - 40, 26, burst); addShake(24); break;
        case 'caught': puff(p.x, p.y - 20, 18, { spread: 420, rise: 160 }); addShake(18); break;
      }
    }

    function drawEffects(dt, dx) {
      for (const f of particles) {
        f.t += dt;
        f.vy += f.g * dt;
        f.x += f.vx * dt - dx * 0.4;
        f.y += f.vy * dt;
        const k = 1 - f.t / f.life;
        if (k <= 0) continue;
        ctx.fillStyle = f.color;
        ctx.globalAlpha = Math.min(1, k * 1.6);
        if (f.square) {
          ctx.save();
          ctx.translate(f.x, f.y);
          ctx.rotate(f.t * 14);
          ctx.fillRect(-f.r, -f.r * 0.6, f.r * 2, f.r * 1.2);
          ctx.restore();
        } else {
          disc(f.x, f.y, f.r * (0.4 + k * 0.6));
        }
      }
      ctx.globalAlpha = 1;
      for (let i = particles.length - 1; i >= 0; i--) if (particles[i].t >= particles[i].life) particles.splice(i, 1);

      ctx.textAlign = 'center';
      for (const f of floaters) {
        f.t += dt;
        const k = f.t / 0.7;
        if (k >= 1) continue;
        ctx.globalAlpha = k < 0.6 ? 1 : (1 - k) / 0.4;
        ctx.font = `900 ${f.size}px Archivo, sans-serif`;
        ctx.lineJoin = 'round';
        ctx.lineWidth = 6;
        ctx.strokeStyle = INK;
        ctx.fillStyle = PAPER;
        const y = f.y - 50 * (1 - (1 - k) * (1 - k));
        ctx.strokeText(f.text, f.x, y);
        ctx.fillText(f.text, f.x, y);
      }
      ctx.globalAlpha = 1;
      while (floaters.length && floaters[0].t >= 0.7) floaters.shift();
    }

    function drawSpeedLines(g) {
      if (g.boostMix < 0.05) return;
      ctx.fillStyle = PAPER;
      for (let i = 0; i < 16; i++) {
        const span = view.w + 500;
        const x = span - ((road * (1.6 + noise(i, 3)) + noise(i, 1) * span) % span) - 300;
        ctx.globalAlpha = 0.5 * g.boostMix;
        ctx.fillRect(x, -view.groundY * 0.9 * noise(i, 2) - 10, 140 + noise(i, 4) * 160, 3);
      }
      ctx.globalAlpha = 1;
    }

    function reset() {
      particles.length = floaters.length = 0;
      spin = squash = shake = camY = 0;
      setDistrict(0);
    }
    function setDistrict(i) {
      pal = Object.assign({}, palettes[i % palettes.length]);
      for (const l of layers) { l.items = []; l.edge = -40; }
    }

    // Ease the street down to its playing height once the menu dock has gone.
    function settle() {
      const from = view.groundY;
      resize();
      view.groundY = from;
    }

    // dt is game time (0 while paused or in hit-stop).
    function frame(g, dt) {
      clock += dt;
      const menu = g.phase === 'menu';
      const speed = menu ? 260 : g.worldSpeed();
      const dx = speed * dt;
      road += dx;
      const district = g.district % palettes.length;
      updateLayers(dx, district);

      const target = palettes[district];
      const k = Math.min(1, dt * 0.9);
      for (const c of COLOR_KEYS) pal[c] = mix(pal[c], target[c], k);
      pal.lit += (target.lit - pal.lit) * k;
      pal.sunY += (target.sunY - pal.sunY) * k;

      if (speed > 20) phase += dt * (9 + speed * 0.018);
      squash += (0 - squash) * Math.min(1, dt * 13);
      shake = Math.max(0, shake - dt * 40);
      if (g.reason === 'crash' && !g.player.grounded) spin -= dt * 7;
      else if (g.reason === 'crash') spin += (-Math.PI / 2 - spin) * Math.min(1, dt * 14);
      if (g.reason !== 'crash') spin = 0;

      // Footfalls.
      const step = Math.floor(phase / Math.PI);
      if (step !== lastStep) {
        lastStep = step;
        if (g.phase === 'run' && g.player.grounded) puff(g.player.x - 14, g.player.y + 9, g.sliding() ? 3 : 1, { r: 4 });
      }

      view.groundY += (view.restY - view.groundY) * Math.min(1, dt * 5);
      camY += (clamp(-g.player.y - 150, 0, 220) * 0.55 - camY) * Math.min(1, dt * 6);

      ctx.setTransform(view.scale, 0, 0, view.scale, 0, 0);
      drawBackdrop();
      const jx = shake ? (Math.random() - 0.5) * shake : 0;
      const jy = shake ? (Math.random() - 0.5) * shake : 0;

      for (const layer of layers) {
        ctx.save();
        ctx.translate(jx * layer.depth, view.groundY - 24 + camY * layer.depth);
        for (const it of layer.items) if (it.x < view.w + 60) drawItem(it, layer, pal[layer.key]);
        // Solid footing, so a raised camera never shows a gap.
        ctx.fillStyle = rgb(pal[layer.key]);
        ctx.fillRect(-30, -1, view.w + 60, 160);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(jx, view.groundY + camY + jy);
      drawGround();
      for (const p of g.platforms) drawPlatform(p);
      for (const o of g.obstacles) drawObstacle(o, dt);
      for (const c of g.pickups) drawPickup(c);
      drawSpeedLines(g);
      drawChasers(g);
      drawPlayer(g);
      drawEffects(dt, dx);
      ctx.restore();
    }

    setDistrict(0);
    return { view, resize, settle, frame, event, reset, setDistrict };
  }

  return { create, DISTRICTS };
})();
