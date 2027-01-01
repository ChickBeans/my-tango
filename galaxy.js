// ことばの銀河：近い意味の集まりと、反対の意味の集まりを、2つの渦にうかべる（外部の部品は使わない）
// 中心に近い単語ほど、星が大きく・まぶしく・先に光る。同じ集まりは同じ色味。

// 銀河ごとの色の組（近い意味, 反対の意味）。いつも向かい合う2色にして、集まりを見分けやすくする
const HUES = [[36, 200], [328, 168], [48, 268], [10, 212], [145, 305], [190, 22], [285, 75]];
const FORCE = [1, 0.86, 0.7, 0.55, 0.42, 0.32]; // 関連の強さ → 光の強さ
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TAU = Math.PI * 2, mix = (a, b, t) => a + (b - a) * t, ease = t => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// ---------- 光の絵（1回だけ作って使い回す）----------
const cache = new Map();
function paint(key, size, fn) {
  if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'); c.width = c.height = size; fn(c.getContext('2d'), size); cache.set(key, c); return c;
}
const glow = h => paint(`g${h}`, 256, (x, n) => {
  const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0, `hsla(${h},100%,92%,1)`); g.addColorStop(0.07, `hsla(${h},100%,80%,.85)`); g.addColorStop(0.2, `hsla(${h},100%,64%,.38)`); g.addColorStop(0.48, `hsla(${h},95%,52%,.12)`); g.addColorStop(1, `hsla(${h},90%,45%,0)`);
  x.fillStyle = g; x.fillRect(0, 0, n, n);
});
const core = () => paint('core', 64, (x, n) => {
  const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
  g.addColorStop(0, '#fff'); g.addColorStop(0.28, '#fff'); g.addColorStop(0.55, 'rgba(255,255,255,.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, n, n);
});
const spike = h => paint(`s${h}`, 512, (x, n) => { // 十字にのびる光
  x.translate(n / 2, n / 2); x.globalCompositeOperation = 'lighter';
  for (const [turn, len, w, a] of [[0, 1, 5, 0.95], [Math.PI / 2, 1, 5, 0.95], [Math.PI / 4, 0.46, 3, 0.5], [-Math.PI / 4, 0.46, 3, 0.5]]) {
    x.save(); x.rotate(turn); x.scale(1, w / (n / 2));
    const g = x.createRadialGradient(0, 0, 0, 0, 0, (n / 2) * len); g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.12, `hsla(${h},100%,84%,${a * 0.75})`); g.addColorStop(0.45, `hsla(${h},100%,66%,${a * 0.22})`); g.addColorStop(1, `hsla(${h},100%,60%,0)`);
    x.fillStyle = g; x.beginPath(); x.arc(0, 0, (n / 2) * len, 0, TAU); x.fill(); x.restore();
  }
});
const mote = (h, l) => paint(`m${h}-${l}`, 24, (x, n) => { const g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2); g.addColorStop(0, `hsla(${h},100%,${l}%,1)`); g.addColorStop(0.35, `hsla(${h},100%,${l - 12}%,.42)`); g.addColorStop(1, `hsla(${h},100%,50%,0)`); x.fillStyle = g; x.fillRect(0, 0, n, n); });

/**
 * 銀河の画面を動かす
 * o.first: {g:{a,b}, i, w}、o.find(単語)→{id,known}|null（単語帳の単語と、もう出会ったか）、o.jump(単語)→{g,i,w}|null、o.next()→{g,i,w}
 * o.say(文字)、o.fx(種類, 段)、o.ex(星)→場面つきの例文の一覧（読めないときは null）、o.open(星)→くわしいページ、o.close()
 */
export function mount(root, o) {
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  root.innerHTML = `<canvas class="gx-bg"></canvas><canvas class="gx-fg"></canvas><div class="gx-stars"></div>
  <div class="gx-top"><button class="gx-x" data-a="close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>とじる</button><p class="gx-key"></p></div>
  <div class="gx-bot"><div class="gx-info" aria-live="polite"></div><div class="gx-row"><div class="gx-seg"><button data-a="look">ながめる</button><button data-a="recall">思い出す</button></div><button class="gx-next" data-a="next">つぎの銀河</button></div></div>`;
  const $ = s => root.querySelector(s), bg = $('.gx-bg'), fg = $('.gx-fg'), box = $('.gx-stars'), info = $('.gx-info'), X = fg.getContext('2d');
  let W = 0, H = 0, D = 1, cur = null, stars = [], dust = [], sky = [], hues = HUES[0], mode = 'look', sel = null, t0 = 0, wave = 0, warp = null, slow = 0, last = 0, raf = 0, done = false, won = false; // won：「ぜんぶ、ともりました」を出しているあいだ
  const view = { x: 0, y: 0, tx: 0, ty: 0 }, centers = [];

  // ---------- 銀河を1つ作る ----------
  function show(next, how) {
    cur = next; const { g } = next, R = rng([...next.w].reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7) * 2654435761);
    hues = HUES[next.i % HUES.length]; sel = null; done = won = false; mode = how || mode;
    stars = [g.a, g.b].flatMap((side, k) => side.map((x, n) => ({ ...x, k, n, s: FORCE[n], h: hues[k] + (n % 3 - 1) * 5, ph: R() * TAU, pz: 0.4 + R() * 0.9, f: 0, lit: 0, at: 0, x: 0, y: 0, on: mode === 'look' || (n === 0 && k === 0), deck: o.find(x.w) })));
    box.innerHTML = stars.map((s, i) => `<button class="gs${s.n ? '' : ' head'}" data-n="${i}" style="--h:${s.h};--fs:${(s.n ? mix(0.9, 1.22, (s.s - 0.3) / 0.56) : 1.62).toFixed(2)}rem;--o:${mix(0.78, 1, s.s).toFixed(2)}"><b lang="en"></b><span></span></button>`).join('');
    [...box.children].forEach((e, i) => { stars[i].e = e; label(stars[i]); });
    dust = [0, 1].filter(k => (k ? g.b.length : 1)).flatMap(k => Array.from({ length: 640 }, (_, i) => { // 渦をまく星くず
      const r = 0.03 + R() ** 0.85 * 0.97, arm = (i % 2) * Math.PI, loose = i % 7 ? 0.34 + r * 0.42 : 3; return { k, r, a: arm + r * 5.4 + (R() - 0.5) * loose, y: (R() - 0.5) * 0.14 * (1.2 - r), z: 0.55 + R() ** 2 * 2.1 * (1.2 - r), l: 0.3 + R() * 0.7, c: R() < 0.22 ? 94 : 76, ph: R() * TAU };
    }));
    sky = Array.from({ length: 70 }, () => ({ x: R(), y: R(), z: 0.6 + R() * 1.5, ph: R() * TAU, v: 0.6 + R() * 2 }));
    $('.gx-key').innerHTML = `<span style="--h:${hues[0]}">近い意味</span>${g.b.length ? `<span style="--h:${hues[1]}">反対の意味</span>` : ''}`;
    root.querySelectorAll('.gx-seg button').forEach(b => b.setAttribute('aria-pressed', b.dataset.a === mode));
    root.dataset.mode = mode; size(); tell(); t0 = performance.now(); wave = 0;
    if (still) stars.forEach(s => { s.lit = 1; });
    tick(true);
  }
  function label(s) { // 思い出すときは、日本語だけ見せる
    s.e.classList.toggle('dark', !s.on); s.e.children[0].textContent = s.on ? s.w : '？'; s.e.children[1].textContent = s.j; s.e.setAttribute('aria-label', s.on ? `${s.w}　${s.j}` : `${s.j}。英語を思い出す`);
  }

  // ---------- 置き場所：重ならないように押し合う ----------
  function size(tight = false) { // tight：どうしても重なる銀河だけ、文字を少し小さくする
    W = root.clientWidth; H = root.clientHeight; D = Math.min(slow > 1 ? 1.25 : 2, devicePixelRatio || 1);
    for (const c of [bg, fg]) { c.width = W * D; c.height = H * D; }
    const top = $('.gx-top').getBoundingClientRect().bottom - root.getBoundingClientRect().top + 6, bot = H - $('.gx-bot').offsetHeight - 4, h = bot - top, two = cur.g.b.length;
    root.classList.toggle('small', h < 470); root.classList.toggle('tight', tight);
    centers[0] = { x: W / 2, y: top + h * (two ? 0.25 : 0.46) }; centers[1] = { x: W / 2, y: top + h * 0.76 };
    const zone = k => (two ? (k ? [top + h * 0.51, bot] : [top, top + h * 0.53]) : [top, bot]);
    for (const s of stars) { s.bw = s.e.offsetWidth; s.bh = s.e.offsetHeight; }
    for (const k of [0, 1]) {
      const l = stars.filter(s => s.k === k); if (!l.length) continue; const [z0, z1] = zone(k), c = centers[k], first = (cur.i % 5) * 0.7 + k * 2;
      l.forEach((s, i) => { const a = first + i * 2.399, r = i ? mix(0.74, 1.12, (i - 1) / 4) : 0; s.bx = c.x + Math.cos(a) * r * W * 0.4; s.by = c.y + Math.sin(a) * r * (z1 - z0) * 0.44; });
      for (let q = 0; q < 420; q++) {
        for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) {
          const a = l[i], b = l[j], dx = b.bx - a.bx, dy = b.by - a.by, ox = (a.bw + b.bw) / 2 + 9 - Math.abs(dx), oy = (a.bh + b.bh) / 2 + 3 - Math.abs(dy); if (ox <= 0 || oy <= 0) continue;
          const wa = i ? 0.5 : 0.12, wb = 1 - wa; if (ox < oy * 1.1) { const m = Math.sign(dx || i - j) * ox * 0.55; a.bx -= m * wa; b.bx += m * wb; } else { const m = Math.sign(dy || i - j) * oy * 0.55; a.by -= m * wa; b.by += m * wb; }
        }
        for (const s of l) { s.bx = Math.min(W - s.bw / 2 - 9, Math.max(s.bw / 2 + 9, s.bx)); s.by = Math.min(z1 - s.bh / 2 - 6, Math.max(z0 + s.bh / 2 + 4, s.by)); }
      }
      centers[k] = { x: l[0].bx, y: l[0].by - l[0].bh / 2 + 17 };
    }
    const hit = (a, b) => (a.bw + b.bw) / 2 - 10 > Math.abs(b.bx - a.bx) && (a.bh + b.bh) / 2 - 10 > Math.abs(b.by - a.by);
    if (!tight && stars.some((a, i) => stars.some((b, j) => j > i && a.k === b.k && hit(a, b)))) { size(true); return; }
    paintSky();
  }
  function paintSky() { // うしろの星雲（動かないので1回だけ描く）
    const x = bg.getContext('2d'), R = rng(cur.i * 977 + 3), m = Math.max(W, H); x.setTransform(D, 0, 0, D, 0, 0); x.globalCompositeOperation = 'source-over'; x.fillStyle = '#04050d'; x.fillRect(0, 0, W, H); x.globalCompositeOperation = 'lighter';
    const cloud = (cx, cy, r, h, a, l = 42) => { const g = x.createRadialGradient(cx, cy, 0, cx, cy, r); g.addColorStop(0, `hsla(${h},85%,${l}%,${a})`); g.addColorStop(0.5, `hsla(${h},85%,${l - 8}%,${a * 0.35})`); g.addColorStop(1, `hsla(${h},85%,30%,0)`); x.fillStyle = g; x.fillRect(0, 0, W, H); };
    stars.filter(s => !s.n).forEach(s => { const c = centers[s.k]; cloud(c.x, c.y, m * 0.46, hues[s.k], 0.3); for (let i = 0; i < 5; i++) cloud(c.x + (R() - 0.5) * W * 1.1, c.y + (R() - 0.5) * H * 0.34, m * (0.1 + R() * 0.16), hues[s.k] + (R() - 0.5) * 36, 0.13, 48); });
    for (let i = 0; i < 260; i++) { const r = R() ** 5 * 1.1 + 0.3; x.fillStyle = `hsla(${200 + R() * 60},70%,88%,${0.15 + R() * 0.55})`; x.beginPath(); x.arc(R() * W, R() * H, r, 0, TAU); x.fill(); }
  }

  // ---------- 毎コマの絵 ----------
  const put = (img, x, y, r, a) => { if (a <= 0.004 || r <= 0) return; X.globalAlpha = Math.min(1, a); X.drawImage(img, x - r, y - r, r * 2, r * 2); };
  const LEAD = 0.55, GAP = 0.34, FLY = 0.5; // 光が中心を出て、強い順に届く間合い（秒）
  const order = s => LEAD + (s.k ? cur.g.a.length * GAP + 0.5 : 0) + s.n * GAP;
  function tick(once) {
    if (!root.isConnected) { cancelAnimationFrame(raf); return; }
    if (!once && root.nextElementSibling) { last = performance.now(); raf = requestAnimationFrame(() => tick()); return; } // 上に別の画面があるあいだは描かない
    const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000 || 0.016), t = (now - t0) / 1000; last = now;
    if (!once && t > 2 && dt > 0.045) { if (++slow === 60) { slow = 1000; dust = dust.filter((_, i) => i % 2); size(); } } else if (slow && slow < 60) slow = Math.max(0, slow - 0.5); // 重い端末では、星くずと細かさを減らす
    view.x += (view.tx - view.x) * 0.08; view.y += (view.ty - view.y) * 0.08;
    X.setTransform(D, 0, 0, D, 0, 0); X.globalCompositeOperation = 'source-over'; X.clearRect(0, 0, W, H); X.globalCompositeOperation = 'lighter';
    const wp = warp ? Math.min(1, (now - warp.t) / 620) : 0, fade = 1 - wp;
    for (const s of sky) put(mote(210, 94), s.x * W + view.x * 0.12 * s.z, s.y * H + view.y * 0.12 * s.z, s.z * 1.7, (0.35 + 0.5 * Math.sin(t * s.v + s.ph)) * fade);
    const grow = still ? 1 : ease(t / 1.6), R0 = Math.min(W * 0.62, H * 0.34);
    for (const d of dust) { // 渦
      const c = centers[d.k], a = d.a + t * (0.05 + 0.05 / (0.25 + d.r)) * (d.k ? -1 : 1), r = d.r * R0 * mix(0.25, 1, grow), px = Math.cos(a) * r, pz = Math.sin(a) * r, tilt = 0.5 + view.y * 0.0016, roll = (d.k ? 0.42 : -0.38) + view.x * 0.0012;
      const y = pz * tilt + d.y * R0, X1 = px * Math.cos(roll) - y * Math.sin(roll), Y1 = px * Math.sin(roll) + y * Math.cos(roll), near = 1 + (pz / R0) * 0.35;
      put(mote(hues[d.k], d.c), c.x + X1 * (1 + wp * 2) + view.x * 0.2, c.y + Y1 * (1 + wp * 2) + view.y * 0.2, d.z * near * 2.1, d.l * grow * (0.62 + 0.3 * Math.sin(t * 1.3 + d.ph)) * fade);
    }
    centers.forEach((c, k) => { if (k && !cur.g.b.length) return; X.save(); X.translate(c.x + view.x * 0.2, c.y + view.y * 0.2); X.rotate((k ? 0.42 : -0.38) + view.x * 0.0012); X.scale(1, 0.46); put(glow(hues[k]), 0, 0, R0 * 0.86 * grow, 0.5 * grow * fade); X.restore(); }); // 渦のまんなかの明るみ
    const heads = stars.filter(s => !s.n), lap = stars.length * GAP + 7.5; // 強い順の光を、くり返し送る
    for (const s of stars) {
      const at = order(s); s.x = s.bx + view.x * 0.34 * s.pz; s.y = s.by - s.bh / 2 + 17 + view.y * 0.34 * s.pz;
      if (!still) { s.x += Math.sin(t * 0.52 * s.pz + s.ph) * 5.5; s.y += Math.cos(t * 0.45 * s.pz + s.ph * 1.7) * 6.5; }
      if (!still && !s.lit && t > at) { s.lit = 1; s.f = s.on ? 1.15 : 0.25; s.at = t; }
      const lp = Math.floor((t - at) / lap); if (!still && s.lit && s.on && lp > (s.lp || 0)) { s.lp = lp; s.f = Math.max(s.f, s.n ? 0.95 * s.s : 0.8); }
      s.f *= Math.exp(-dt * (s.n ? 1.9 : 1.5));
    }
    if (heads.length > 1 && heads[1].lit) { const [a, b] = heads; X.globalAlpha = 0.3 * fade; const g = X.createLinearGradient(a.x, a.y, b.x, b.y); g.addColorStop(0, `hsl(${a.h},100%,70%)`); g.addColorStop(1, `hsl(${b.h},100%,70%)`); X.strokeStyle = g; X.lineWidth = 1.2; X.setLineDash([2, 9]); X.lineDashOffset = -t * 14; X.beginPath(); X.moveTo(a.x, a.y); X.quadraticCurveTo(W * (cur.i % 2 ? 0.96 : 0.04), (a.y + b.y) / 2, b.x, b.y); X.stroke(); X.setLineDash([]); }
    for (const s of stars) if (s.n) { // 中心からのびる光の糸と、流れる光
      const c = heads[s.k], mx = (c.x + s.x) / 2 + (s.y - c.y) * 0.14, my = (c.y + s.y) / 2 - (s.x - c.x) * 0.14, v = s.lit ? (s.on ? 1 : 0.25) : 0;
      X.globalAlpha = Math.min(1, (0.1 + 0.42 * s.s + s.f * 0.4) * v) * fade; X.strokeStyle = `hsl(${s.h},100%,72%)`; X.lineWidth = 0.5 + 1.7 * s.s + s.f; X.beginPath(); X.moveTo(c.x, c.y); X.quadraticCurveTo(mx, my, s.x, s.y); X.stroke();
      const ph = still ? -1 : (((t - order(s) + FLY) % lap) + lap) % lap / FLY; if (t > order(s) - FLY && ph >= 0 && ph < 1 && (s.on || !s.lit)) { const u = 1 - ph, x = u * u * c.x + 2 * u * ph * mx + ph * ph * s.x, y = u * u * c.y + 2 * u * ph * my + ph * ph * s.y; put(glow(s.h), x, y, 16 + 22 * s.s, 0.9 * fade); put(core(), x, y, 3 + 3 * s.s, fade); }
    }
    for (const s of stars) { // 単語の星
      const v = s.lit ? ease((t - s.at) / 0.5 + (still ? 1 : 0)) : 0, tw = still ? 1 : 0.88 + 0.12 * Math.sin(t * (1.4 + s.pz) + s.ph), dim = s.on ? 1 : 0.16, p = sel === s ? 0.35 : 0, big = (20 + 74 * s.s ** 1.25) * (s.on ? 1 : 0.5);
      put(glow(s.h), s.x, s.y, big * tw + (s.f + p) * 74, (0.34 + 0.66 * s.s + s.f * 0.5) * v * dim * fade);
      if (s.on) put(spike(s.h), s.x, s.y, (26 + 122 * s.s ** 1.6) * tw + (s.f + p) * 120, (s.s ** 1.3 * 0.86 + s.f * 0.7 + p) * v * fade);
      put(core(), s.x, s.y, (3.4 + 10 * s.s) * (s.on ? 1 : 0.5) + s.f * 9, (s.on ? 1 : 0.4) * v * fade);
      if (s.ring) { const q = (now - s.ring) / 900; if (q >= 1) s.ring = 0; else { X.globalAlpha = (1 - q) * 0.8 * fade; X.strokeStyle = `hsl(${s.h},100%,78%)`; X.lineWidth = 3 * (1 - q) + 0.4; X.beginPath(); X.arc(s.x, s.y, 10 + ease(q) * (s.n ? 92 : 210), 0, TAU); X.stroke(); } }
      s.e.style.opacity = (v * fade).toFixed(3); s.e.style.transform = `translate3d(${(s.x - s.bw / 2).toFixed(1)}px,${(s.y - 17).toFixed(1)}px,0)`;
    }
    if (warp) { // となりの銀河へ飛ぶ
      X.lineCap = 'round'; for (const s of sky) { const a = s.ph, r0 = (0.05 + s.x * 0.5) * H * (0.3 + wp), r1 = r0 + wp * wp * H * 0.55 * s.y; X.globalAlpha = wp * 0.75; X.strokeStyle = `hsl(${hues[s.x > 0.5 ? 1 : 0]},100%,84%)`; X.lineWidth = s.z * 1.3; X.beginPath(); X.moveTo(warp.x + Math.cos(a) * r0, warp.y + Math.sin(a) * r0); X.lineTo(warp.x + Math.cos(a) * r1, warp.y + Math.sin(a) * r1); X.stroke(); }
      put(glow(warp.h), warp.x, warp.y, 60 + wp ** 3 * H * 1.5, 0.3 + wp * 0.7);
      if (wp >= 1) { const n = warp.to; warp = null; show(n); return; }
    }
    if (!still && !once) raf = requestAnimationFrame(() => tick());
    else if (once && !still) { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => tick()); }
  }

  // ---------- 下の説明と操作 ----------
  const RANK = ['', 'いちばん近い', '2番目に近い', '3番目に近い', '4番目に近い', '5番目に近い'];
  function tell() {
    const s = sel, rest = stars.filter(x => !x.on).length;
    if (won) info.innerHTML = '<p class="gx-w">ぜんぶ、ともりました</p><p class="gx-j">星にさわると、くわしいページを開けます</p>';
    else if (!s) info.innerHTML = mode === 'recall' ? `<p class="gx-w">英語を思い出して、星にさわる</p><p class="gx-j">あと${rest}個の星が眠っています</p>` : `<p class="gx-w">強く光る星ほど、意味が近い</p><p class="gx-j">どの星も、さわるとくわしいページを開けます</p>`;
    else if (s.ex?.[s.xi]) { // 例文の面。場面のボタンで切り替える
      const e = s.ex[s.xi]; info.innerHTML = `<div class="gx-sc"><button data-a="face" aria-label="意味にもどる">‹</button><div>${s.ex.map((x, i) => `<button data-x="${i}" aria-pressed="${i === s.xi}" style="--h:${s.h}">${esc(x.sc)}</button>`).join('')}</div><button class="gx-go" data-a="word">くわしく</button></div><button class="gx-ex" data-x="${s.xi}" style="--h:${s.h}"><span lang="en">${esc(e.mk).replace(/\[([^\]]+)\]/g, '<u>$1</u>')}</span><small>${esc(e.ja)}</small></button>`;
    } else {
      const head = stars.find(x => x.k === s.k && !x.n), j = o.jump(s.w), go = j && j.i !== cur.i;
      info.innerHTML = `<div class="gx-t"><p class="gx-w" lang="en">${esc(s.w)}</p><p class="gx-j">${esc(s.j)}<small>${s.n ? `${esc(head.w)} に${RANK[s.n]}` : s.k ? `${esc(stars[0].w)} の反対の中心` : 'この銀河の中心'}${s.deck?.known ? '・出会いずみ' : ''}</small></p></div><div class="gx-b">${s.ex?.length ? '<button data-a="ex">例文</button>' : ''}<button data-a="word" class="gx-go${s.ex?.length ? '' : ' w2'}">くわしく</button>${go ? `<button data-a="warp" style="--h:${s.h}">この星の銀河へ</button>` : ''}</div>`;
    }
  }
  function face(s, i) { s.xi = i; if (s.ex?.[i]) { o.say(s.ex[i].en); s.f = 1; } tell(); if (still) tick(true); } // 例文の面へ。i がなければ意味の面へ
  function touch(s) {
    won = false;
    if (sel === s && s.ex?.length) { s.ring = performance.now(); o.fx('key', 5 - s.n); const i = s.ex[s.xi] ? s.xi + 1 : 0; if (i >= s.ex.length) o.say(s.w); face(s, i < s.ex.length ? i : -1); return; } // 同じ星にもう一度さわると、場面が次々に変わる
    s.xi = -1; if (!s.ex) o.ex?.(s).then(l => { if (!l) return; s.ex = l; if (l.length && sel === s && !won && root.isConnected) tell(); });
    const fresh = !s.on; s.on = true; s.lit = 1; s.f = fresh ? 1.9 : 1.2; s.ring = performance.now(); if (!s.at) s.at = (performance.now() - t0) / 1000; sel = s; label(s); stars.forEach(x => x.e.classList.toggle('sel', x === s));
    const left = stars.filter(x => !x.on).length;
    o.fx(fresh && !left ? 'end' : 'key', fresh ? Math.min(8, stars.length - left - 1) : 5 - s.n); o.say(s.w); navigator.vibrate?.(8);
    if (fresh && !left) { done = true; setTimeout(() => { if (!root.isConnected || !done) return; stars.forEach((x, i) => setTimeout(() => { x.f = 1.9; x.ring = performance.now(); if (still) tick(true); }, i * 55)); }, 650); setTimeout(() => { if (root.isConnected && done && sel === s) { won = true; tell(); } }, 1900); } // 全部ともったら、強い順にいっせいに光る
    tell(); if (still) tick(true);
  }
  function setMode(m) { show(cur, m); }
  function fly(to, s) { if (!to || warp) return; if (still) return show(to); warp = { t: performance.now(), to, x: s ? s.x : W / 2, y: s ? s.y : H / 2, h: s ? s.h : hues[0] }; o.fx('warp'); }

  let down = null, moved = false;
  root.addEventListener('pointerdown', e => { if (e.target.closest('.gx-top,.gx-bot')) return; down = { x: e.clientX, y: e.clientY, vx: view.tx, vy: view.ty }; moved = false; });
  root.addEventListener('pointermove', e => { if (!down) return; const dx = e.clientX - down.x, dy = e.clientY - down.y; if (Math.abs(dx) + Math.abs(dy) > 9) moved = true; const lim = v => Math.max(-90, Math.min(90, v)); view.tx = lim(down.vx + dx); view.ty = lim(down.vy + dy); });
  const up = () => { down = null; view.tx = view.ty = 0; };
  root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up); root.addEventListener('pointerleave', up);
  root.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b || warp) return;
    if (b.dataset.n !== undefined) { if (!moved) touch(stars[+b.dataset.n]); return; }
    if (b.dataset.x !== undefined) { if (sel) face(sel, +b.dataset.x); return; }
    const a = b.dataset.a;
    if (a === 'close') o.close(); else if (a === 'look' || a === 'recall') setMode(a); else if (a === 'next') fly(o.next(cur.i));
    else if ((a === 'ex' || a === 'face') && sel) face(sel, a === 'ex' ? 0 : -1); else if (a === 'word' && sel) o.open(sel); else if (a === 'warp' && sel) fly(o.jump(sel.w), sel);
  });
  const ro = new ResizeObserver(() => { if (!root.isConnected) ro.disconnect(); else if (cur && (root.clientWidth !== W || root.clientHeight !== H)) { size(); if (still) tick(true); } }); ro.observe(root);
  document.addEventListener('visibilitychange', function f() { if (!root.isConnected) document.removeEventListener('visibilitychange', f); else if (!document.hidden) last = performance.now(); });
  show(o.first);
}
