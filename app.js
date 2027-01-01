import * as L from './lib.js';

// ---------- 小道具 ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const I = {
  back: svg('<path d="M15 5l-7 7 7 7"/>'),
  speak: svg('<path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
  undo: svg('<path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>'), x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  find: svg('<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>'), pick: svg('<path d="M4 6h16M7 12h10M10 18h4"/>'),
  gear: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/></svg>', stat: svg('<path d="M5 20V10M12 20V4M19 20v-7"/>'), go: svg('<path d="M9 6l6 6-6 6"/>'),
  down: svg('<path d="M6 9l6 6 6-6"/>'), share: svg('<path d="M12 15V4M8 7.5L12 4l4 3.5M8 11H6v9h12v-9h-2"/>'),
};
const norm = s => s.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'");
let toastT;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2600); }

// ---------- 保存（端末の中だけ。使えない環境では一時的に覚えておく）----------
const STORES = ['kv', 'decks', 'prog', 'det'];
const DB = {
  db: null, mem: Object.fromEntries(STORES.map(s => [s, new Map()])),
  async open() {
    try {
      this.db = await new Promise((ok, ng) => {
        const r = indexedDB.open('vocabank', 1);
        r.onupgradeneeded = () => STORES.forEach(s => r.result.createObjectStore(s, { keyPath: 'id' }));
        r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); r.onblocked = () => ng(new Error('blocked'));
      });
    } catch { this.db = null; }
  },
  run(store, mode, f) {
    return new Promise((ok, ng) => { const t = this.db.transaction(store, mode); const r = f(t.objectStore(store)); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => ng(t.error); });
  },
  get(s, id) { return this.db ? this.run(s, 'readonly', o => o.get(id)) : Promise.resolve(this.mem[s].get(id)); },
  all(s) { return this.db ? this.run(s, 'readonly', o => o.getAll()) : Promise.resolve([...this.mem[s].values()]); },
  put(s, list) { if (!this.db) { list.forEach(x => this.mem[s].set(x.id, x)); return Promise.resolve(); } return this.run(s, 'readwrite', o => { list.forEach(x => o.put(x)); }); },
  count(s) { return this.db ? this.run(s, 'readonly', o => o.count()) : Promise.resolve(this.mem[s].size); },
  del(s, id) { if (!this.db) { this.mem[s].delete(id); return Promise.resolve(); } return this.run(s, 'readwrite', o => { o.delete(id); }); },
};
const save = (s, list) => DB.put(s, list).catch(() => toast('保存できませんでした。端末の空き容量を確認してください'));

// ---------- 状態 ----------
const S = {
  decks: [], words: [], by: new Map(), prog: new Map(), detN: 0,
  set: { theme: 'auto', size: 'm', sound: 'ans', answer: 'both', fx: 'on', form: 'mix', run: 'e' }, cfg: { ...L.DEFAULT_CFG }, log: {}, backup: 0,
  tab: 'home', sess: null, v: null, undo: null, skip: {}, on: false, lock: 0, fin: false, base: 0,
};
const kv = (id, v) => save('kv', [{ id, v }]);
const today = () => L.dayOf();
const word = id => S.by.get(id);
const saveSess = () => kv('sess', S.sess);

function applySet() {
  const r = document.documentElement;
  if (S.set.theme === 'auto') delete r.dataset.theme; else r.dataset.theme = S.set.theme;
  r.dataset.size = S.set.size;
}
const ORDER = ['Beginner', 'Intermediate', 'Advanced', 'Native'], rank = d => (ORDER.indexOf(d.id) + 1) || 9;
function indexWords() {
  S.decks.sort((a, b) => rank(a) - rank(b));
  S.words = S.decks.flatMap(d => d.words);
  S.by = new Map(S.words.map(w => [w.id, w])); starId = null;
}

// ---------- 発音（端末の読み上げ）----------
let voices = [];
const loadVoices = () => { voices = window.speechSynthesis?.getVoices() || []; };
if (window.speechSynthesis) { loadVoices(); speechSynthesis.addEventListener?.('voiceschanged', loadVoices); }
/** then：いま話している声を止めずに、そのあとに続けて話す */
function say(text, area, then) {
  const ss = window.speechSynthesis;
  if (!ss) return;
  if (!then) ss.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\bsth\b/gi, 'something').replace(/\bsb\b/gi, 'somebody').replace(/[（(][^）)]*[ぁ-んァ-ン一-龥][^）)]*[）)]/g, ''));
  u.lang = area === 2 ? 'en-GB' : 'en-US';
  const cand = voices.filter(v => v.lang.replace('_', '-') === u.lang);
  const v = cand.find(v => /premium|enhanced|natural/i.test(v.name + v.voiceURI)) || cand.find(v => /Samantha|Ava|Daniel|Google/.test(v.name));
  if (v) u.voice = v;
  u.rate = 0.95;
  ss.speak(u); return u;
}

// ---------- 効果音（音声ファイルは使わず、その場で鳴らす）----------
let ac;
function fx(kind, n = 0) {
  if (S.set.fx === 'off') return;
  try {
    ac ||= new (window.AudioContext || window.webkitAudioContext)();
    if (ac.state !== 'running') ac.resume();
    const t = ac.currentTime, hz = k => 523.25 * 2 ** (k / 12);
    const note = (f, at, len, vol, type = 'triangle') => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type; o.frequency.value = f;
      g.gain.setValueAtTime(0, t + at); g.gain.linearRampToValueAtTime(vol, t + at + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + at + len);
      o.connect(g).connect(ac.destination); o.start(t + at); o.stop(t + at + len + 0.02);
    };
    const up = [0, 2, 4, 7, 9, 12, 14, 16, 19]; // どの順で押しても気持ちよく聞こえる音階
    if (kind === 'key') note(hz(up[Math.min(n, 8)]), 0, 0.18, 0.13); // 正しいキーを押すたびに一段ずつ上がる
    else if (kind === 'ok') [0, 4, 7].forEach((k, i) => note(hz(k + 5), i * 0.05, 0.36, 0.1));
    else if (kind === 'no') note(174, 0, 0.12, 0.09, 'sine');
    else if (kind === 'warp') [0, 7, 12, 19, 24].forEach((k, i) => note(hz(k - 12), i * 0.07, 0.5, 0.06, 'sine'));
    else [0, 4, 7, 12, 16].forEach((k, i) => note(hz(k), i * 0.09, 0.46, 0.11));
  } catch { /* 音が出せない環境 */ }
}
/** 節目の紙ふぶき */
function burst() {
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const b = document.createElement('div'); b.className = 'burst';
  b.innerHTML = Array.from({ length: 26 }, (_, i) => `<i style="--x:${Math.round(Math.cos(i * 2.4) * (60 + (i * 37) % 130))}px;--y:${-Math.round(70 + (i * 53) % 210)}px;--r:${(i * 97) % 360}deg;--c:var(--c${1 + (i % 4)});--d:${(i % 5) * 18}ms"></i>`).join('');
  document.body.append(b); setTimeout(() => b.remove(), 1300);
}

// ---------- 画面の重なりと「戻る」----------
const stack = [];
function openLayer(html, cls = '') {
  const e = document.createElement('section');
  e.className = `layer ${cls}`; e.innerHTML = html;
  $('#layers').append(e);
  pushBack(() => e.remove());
  return e;
}
const DEMO = !!window.__DEMO__; // お試し版は保存も履歴も使わない（埋め込み表示では止められることがあるため）
function pushBack(fn) { stack.push(fn); if (!DEMO) history.pushState({ n: stack.length }, ''); }
const back = () => { if (!stack.length) return; if (DEMO) stack.pop()(); else history.back(); };
addEventListener('popstate', () => { const f = stack.pop(); if (f) f(); });

// ---------- 学習中は画面を消さない ----------
let wake;
async function keepAwake(on) {
  try { if (on && !wake) { wake = await navigator.wakeLock?.request('screen'); wake?.addEventListener('release', () => { wake = null; }); } else if (!on && wake) { await wake.release(); wake = null; } } catch { wake = null; }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  checkApp();
  if (S.on) keepAwake(true); else if (S.words.length && !$('.layer')) draw(); // 日付が変わっていたら、きょうの分に直す
});

// ---------- 学習の流れ（えらぶ → 出会う → 組み立てる・思い出す → ペアそろえ → おわり）----------
const plan = () => L.preview(S.words, S.prog, S.cfg, today(), S.set.run, S.skip);
const free = () => S.set.run === 'e'; // エンドレス：疲れてやめるまで続く
const runKey = () => JSON.stringify([S.set.run, S.cfg]);
/** 途中でやめた分。きょうのうちで、レベルやモードが同じなら、続きからできる */
const paused = () => { const s = S.sess; return s?.v === 3 && s.day === today() && s.st === 'play' && s.key === runKey() && s.i < s.q.length && s.q.every(x => (x.ids || [x.id]).every(id => S.by.has(id))) ? s : null; };
const sum = ss => { const r = Object.entries(ss.res); return { n: r.length, fresh: r.filter(x => x[1].n).map(x => x[0]), up: r.filter(x => !x[1].n && x[1].s > x[1].was).map(x => x[0]) }; };
function enter() { S.on = true; S.fin = false; S.base = S.sess?.st === 'play' ? sum(S.sess).n : 0; S.v = null; S.undo = null; keepAwake(true); pushBack(leave); }
function leave() { // いつでもホームに戻れる。やめても、そこまでの分は記録ずみ
  const ss = S.sess, n = ss?.st === 'play' && !S.fin ? sum(ss).n - S.base : 0;
  S.on = S.fin = false; S.tab = 'home'; S.v = null; S.undo = null; keepAwake(false); speechSynthesis?.cancel?.(); draw();
  if (n) toast(`おつかれさま。${n}語ぶん、記録しました`);
}
function quit() { // エンドレスは、やめたときが「おわり」。まとめを見せてから帰る
  if (!free() || S.sess.st !== 'play' || sum(S.sess).n - S.base < 3) return back();
  S.fin = true; keepAwake(false); speechSynthesis?.cancel?.(); fx('end'); draw(); burst();
}
const isNew = id => S.sess.res[id]?.n ? 1 : 0; // きょう出会った単語
/** エンドレス：ひと回りしたら、そのまま次のひと回りへ */
function more(ss) {
  const { steps, back } = L.lap(S.words, S.prog, S.cfg, today(), S.skip, (ss.back || []).filter(id => S.by.has(id)).sort((a, b) => isNew(b) - isNew(a)), S.set.form);
  if (steps.length) { Object.assign(ss, { q: steps, back, i: 0, pr: 0 }); S.undo = null; }
  return steps.length > 0;
}
const later = id => { const b = (S.sess.back ??= []); if (!b.includes(id)) b.push(id); }; // 次のひと回りで、もう一度確かめる
function begin() {
  const p = plan();
  if (!p.review.length && !p.cand.length) { toast('いま出す単語はありません。\n「モード」のしぼりこみをゆるめると出てきます'); return; }
  S.sess = { v: 3, day: today(), st: 'pick', review: p.review, cand: p.cand, need: p.need, sel: [], q: [], i: 0, pr: 0, res: {}, back: [], key: runKey() };
  if (S.on) { S.v = null; S.undo = null; S.fin = false; S.base = 0; keepAwake(true); } else enter();
  if (p.cand.length > p.need) draw(); else play(p.cand);
}
function resume() { enter(); hear(); draw(); }
function play(ids) {
  const ss = S.sess;
  ss.cand.forEach(id => { if (!ids.includes(id)) S.skip[id] = (S.skip[id] || 0) + 1; }); kv('skip', S.skip); // 選ばなかった単語は後ろへ。次は別の候補が並ぶ
  ss.q = L.makeSteps(ids, ss.review.map(id => ({ id, s: S.prog.get(id)?.s || 1 })), S.set.form, free()); ss.st = 'play';
  saveSess(); hear(); draw();
}
const step = () => S.sess?.q[S.sess.i];
/** 出会いの画面は、開いた瞬間に発音を流す（iPhone は指の操作と同時でないと鳴らない） */
function hear() { const x = step(), w = x && word(x.id); if (w && (x.t === 'meet' ? S.set.sound !== 'off' : S.set.sound === 'ask' && x.k === 'en')) say(w.w, w.ar); }
function setRate(id, s) {
  const prev = S.prog.get(id) || null, p = L.rated(id, s, today());
  S.prog.set(id, p); save('prog', [p]);
  return prev;
}
const snap = () => { S.undo = { ss: structuredClone(S.sess), com: [] }; };
/** 予定日は、その回で最初に答えたときの1回だけ決める */
function commit(id, s, n = 0) {
  const ss = S.sess;
  if (ss.res[id]) return false;
  const prev = setRate(id, s); S.undo?.com.push({ id, prev });
  ss.res[id] = { s, was: prev?.s || 0, n }; S.log[today()] = (S.log[today()] || 0) + 1; kv('log', S.log);
  return true;
}
function next() {
  const ss = S.sess;
  ss.i++; ss.pr = Math.max(ss.pr, ss.i / ss.q.length); S.v = null; S.lock = performance.now() + 220;
  if (ss.i >= ss.q.length && !(free() && more(ss))) { ss.st = 'end'; saveSess(); keepAwake(false); speechSynthesis?.cancel?.(); fx('end'); draw(); burst(); return; }
  saveSess(); hear(); draw();
}
function unrate(id, prev) {
  if (prev) { S.prog.set(id, prev); save('prog', [prev]); } else { S.prog.delete(id); DB.del('prog', id); }
  S.log[today()] = Math.max(0, (S.log[today()] || 1) - 1); kv('log', S.log);
}
function undo() {
  const u = S.undo; if (!u) return;
  for (const { id, prev } of u.com) unrate(id, prev);
  S.sess = u.ss; S.undo = null; S.v = null; saveSess(); draw();
}
/** 出会いの画面：つぎへ／もう知ってる */
function met(known) {
  const x = step(); if (x?.t !== 'meet' || performance.now() < S.lock) return;
  const ss = S.sess; snap(); commit(x.id, known ? 3 : 1, known ? 0 : 1); if (!known) later(x.id);
  // エンドレスで「もう知ってる」と飛ばしたら、別の新しい単語がすぐ代わりに出る
  const sub = known && free() ? L.preview(S.words, S.prog, S.cfg, today(), 'e', S.skip).cand.find(id => !ss.q.some(y => y.id === id || y.ids?.includes(id))) : '';
  if (sub) {
    ss.q = ss.q.map((y, i) => i <= ss.i ? y : y.id === x.id ? { ...y, id: sub } : y.ids ? { ...y, ids: y.ids.map(id => id === x.id ? sub : id) } : y);
    ss.q.splice(ss.i + 1, 0, { t: 'meet', id: sub });
  } else if (known) { // この回ではもう出さず、7日後に確かめる
    ss.q = ss.q.filter((y, i) => i <= ss.i || y.id !== x.id);
    const e = ss.q.at(-1);
    if (e.t === 'pair') { e.ids = e.ids.filter(id => id !== x.id); if (e.ids.length < 3) ss.q.pop(); }
  }
  next();
}
/** 思い出す問題の結果 */
function graded(how) {
  const x = step(), v = S.v, prev = S.prog.get(x.id)?.s || 0;
  snap(); v.done = true; v.how = how;
  v.first = commit(x.id, L.autoRate(prev, how)); v.was = prev;
  if (how === 'miss') { const more = L.again(S.sess.q, S.sess.i, x, free()); if (!x.re) later(x.id); v.soon = more || !x.re; } // もう一度出した単語でも思い出せなければ、あとは明日
  S.lock = performance.now() + 280;
}
/** 組み立てる問題のキー */
const THINK = 2000; // キーを見る前に、頭の中で思い出す時間（見れば当てられるヒントは、効果が落ちるため）
function keysUp() {
  const v = S.v, e = $('.keys'); if (!v || v.up || !e) return;
  v.up = true; e.classList.replace('down', 'turn'); $$('button', e).forEach(b => { b.textContent = b.dataset.k; b.removeAttribute('aria-label'); });
  setTimeout(() => e.classList.remove('turn'), 260); $('#focus .card .lab').textContent = v.lab;
}
function press(k, b) {
  if (S.v && !S.v.up) return keysUp(); // ふせたキーに触ったら、すぐ出す
  const v = S.v; if (!v || v.done || performance.now() < S.lock) return;
  if (v.pc.list[v.put].k !== k) { v.bad++; fx('no'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); return; }
  b.classList.add('used'); b.disabled = true; place();
}
function place() {
  const v = S.v, x = v.pc.list[v.put], c = $(`[data-p="${v.put}"]`);
  if (c) { c.textContent = x.t; c.classList.remove('at'); c.classList.add('in'); }
  fx('key', v.put); v.put++;
  $(`[data-p="${v.put}"]`)?.classList.add('at');
  if (v.put < v.pc.list.length) return;
  const slip = v.bad + v.hint; graded(!slip ? 'clean' : slip <= 2 && v.hint < v.pc.list.length ? 'soft' : 'miss'); finishAsk();
}
function finishAsk() {
  const w = word(step().id);
  if (S.v.how !== 'miss') setTimeout(() => fx('ok'), 90);
  if (S.set.sound !== 'off') say(w.w, w.ar);
  setTimeout(draw, S.v.how === 'miss' ? 0 : 160);
}
function hint() { // 次のピースを1つ置く
  keysUp();
  const v = S.v; if (!v || v.done) return;
  v.hint++; const b = $$('.keys button').find(x => !x.disabled && x.dataset.k === v.pc.list[v.put].k);
  if (b) { b.classList.add('used'); b.disabled = true; }
  place();
}
function giveUp() { const v = S.v; if (!v || v.done) return; v.put = v.pc.list.length; graded('miss'); finishAsk(); }
function flip() { // めくる
  const v = S.v; if (!v || v.shown || performance.now() < S.lock) return;
  const w = word(step().id); v.shown = true; S.lock = performance.now() + 280; fx('key', 2);
  if (S.set.sound !== 'off') say(w.w, w.ar);
  draw();
}
function self(ok) { if (!S.v?.shown || performance.now() < S.lock) return; graded(ok ? 'clean' : 'miss'); fx(ok ? 'ok' : 'no'); next(); }

// ---------- 答えの中身 ----------
const hl = (t, w) => { // 例文の中の見出し語に下線
  const stem = w.replace(/[.!?…]+$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const s = esc(t);
  try { return s.replace(new RegExp(`(?<![A-Za-z])(${esc(stem)}[a-z]{0,3})(?![A-Za-z])`, 'gi'), '<u>$1</u>'); } catch { return s; }
};
// 「気に／しないで」のような変な所で折り返さないよう、読点ごとのまとまりで改行する
const comma = t => t.replace(/(\D),\s*(?!\d)/g, '$1、');
const phrase = t => (t.length > 42 ? esc(comma(t)) : (comma(t).match(/[^、;；]+[、;；]*\s*/g) || [t]).map(x => `<span class="ph">${esc(x)}</span>`).join(''));
/** 例文。[ ] で印をつけた部分が見出し語 */
const exHTML = (e, w) => (e.mk ? esc(e.mk).replace(/\[([^\]]+)\]/g, '<u>$1</u>') : hl(e.en, w.w));
/** 例文の空欄を、ピースの数だけの枠にする。done=true なら全部うめて見せる */
function slotHTML(w, e, pc, done) {
  let n = 0;
  const box = g => `<span class="slot ${pc.by === 'word' ? 'tok' : 'part'} ${done ? 'full' : ''}">${pc.list.filter(x => x.g === g).map(x => { const i = n++; return `<i data-p="${i}" class="${done ? 'in' : i ? '' : 'at'}" style="min-width:${Math.max(1.1, x.t.length * 0.58).toFixed(2)}em">${done ? esc(x.t) : '\u200b'}</i>`; }).join('')}</span>`;
  if (!e?.mk) return box(0);
  let g = 0;
  return esc(e.mk).replace(/\[([^\]]+)\]/g, () => box(g++));
}
/** en：英語の説明も出すか */
function meaningHTML(w, en) {
  return L.senses(w).map((b, k, all) => {
    const one = b.items.length === 1;
    const tag = all.length > 1 && b.pos; // 品詞がいくつかあるときは、左に小さく並べる
    return `${tag ? `<div class="mg"><div class="pos">${esc(b.pos)}</div><div>` : ''}${b.items.map((x, i) => `<div class="sense ${one ? 'one' : ''} ${x.jp.length > 42 ? 'long' : ''}">${one ? '' : `<i>${i + 1}</i>`}<div><b><span class="ja">${phrase(x.jp)}</span></b>${en && x.en ? `<div class="en" lang="en">${esc(x.en)}</div>` : ''}</div></div>`).join('')}${en && b.en.length ? `<div class="enall en" lang="en">${b.en.map(esc).join('<br>')}</div>` : ''}${tag ? '</div></div>' : ''}`;
  }).join('');
}
const sayBtn = (t, w, inner, cls) => `<button class="${cls}" data-say="${esc(t)}" data-ar="${w.ar}">${inner}</button>`;
/** 絵文字のイメージ。「絵文字（ひとこと）」の形なら、絵だけを大きく見せる */
function imgHTML(w) {
  const [, em, cap] = /^([^\p{L}（(]*?)\s*[（(]([^（）()]+)[）)]\s*$/su.exec(w.emo || '') || [, '', ''];
  return w.core || w.emo ? `<div class="img">${em ? `<i>${esc(em)}</i>` : w.emo ? `<i class="t">${esc(w.emo)}</i>` : ''}${w.core ? `<b>${esc(w.core)}</b>` : ''}${cap ? `<span>${esc(cap)}</span>` : ''}</div>` : '';
}
/** 1ページ目：覚えるのに一番効くものだけ（意味・絵・例文1つ）。選んだ理由は docs/learning-research.md。
 *  on：見せる例文の番号。-1 なら出さない（組み立ての答えでは、上に大きく出ているため） */
function answerHTML(w, d, on = 0) {
  const s = L.senses(w), pos = s.length === 1 ? s[0].pos || w.pos.join('・') : '', sub = pos || d?.ipa || w.ar, e = d?.ex?.[on], hide = S.set.answer === 'en';
  return `<div class="sub ${sub ? '' : 'no'}">${pos ? `<span>${esc(pos)}</span>` : ''}${d?.ipa ? `<span class="ipa">/${esc(d.ipa)}/</span>` : ''}${w.ar ? `<span>${['', 'アメリカ英語', 'イギリス英語'][w.ar]}</span>` : ''}</div>
  <div class="mean ${hide ? 'hideja' : ''}">${meaningHTML(w, hide)}</div>${imgHTML(w)}
  ${e ? `<div class="ex1">${sayBtn(e.en, w, exHTML(e, w) + I.speak, 's en')}<div class="j">${esc(e.ja)}</div></div>` : ''}`;
}
const q = encodeURIComponent;
const MARK = ['×', '△', '○', '◎'], FIT = ['フォーマル', 'カジュアル', '日常会話', 'ビジネス', 'アカデミック'];
/** 単語のページは、重要な順に4枚。横にめくる */
const PAGES = [['first', 'おぼえる'], ['use', '使う'], ['feel', '感覚'], ['link', 'つながり']];
const links = w => `<div class="links"><a target="_blank" rel="noopener noreferrer" href="https://www.google.co.jp/search?q=${q(w.w)}&hl=en&tbm=isch">画像</a><a target="_blank" rel="noopener noreferrer" href="https://youglish.com/pronounce/${q(w.w)}/english?">YouGlish</a><a target="_blank" rel="noopener noreferrer" href="https://www.playphrase.me/#/search?q=${q(w.w)}">洋画</a><a target="_blank" rel="noopener noreferrer" href="https://dictionary.reverso.net/english-definition/${q(w.w)}#translation=japanese">辞書</a></div>`;
const exItem = (e, w) => `<div class="it">${e.sc ? `<span class="sc">${esc(e.sc)}</span>` : ''}${sayBtn(e.en, w, exHTML(e, w) + I.speak, 's en')}<div class="j">${esc(e.ja)}</div>${e.k ? `<div class="kata"><i>型</i><b class="en">${esc(e.k)}</b><span>${esc(e.kj)}</span></div>` : ''}${(e.tips || []).map(t => `<p class="tip">${esc(t)}</p>`).join('')}</div>`;
/** 鍵つきの小さいファイル（more/）を1つ読む */
const packVer = async () => (await DB.get('kv', 'packVer'))?.v || '';
async function grab(f) { const key = await (mKey ??= DB.get('kv', 'key').then(k => L.moreKey(k.v))), r = await fetch(`more/${f}.bin?${await packVer()}`); if (!r.ok) throw new Error(`more ${r.status}`); return L.openMore(await r.arrayBuffer(), key); }
const waiting = d => d?.m >= 0 && !d.full;
/** on：1ページ目に出ている例文（2ページ目では、それ以外を見せる） */
function pageHTML(k, w, d, on = 0) {
  const n = d?.note || {}, wait = waiting(d) ? `<p class="wait">${esc(d.ng || '読み込んでいます')}</p>` : '';
  if (k === 'use') { // ちがう場面の文で出会うほど思い出しやすい → よく使う組み合わせ
    const ex = (d?.ex || []).filter((_, i) => i !== on), ex2 = d?.ex2 || [];
    return `${ex.length ? sec('ほかの場面では', ex.map(e => exItem(e, w)).join('')) : ''}${d?.coll.length ? sec('よく使う組み合わせ', d.coll.map(([a, b]) => sayBtn(a, w, `<div><b class="en">${hl(a, w.w)}</b><span>${esc(b)}</span></div>${I.speak}`, 'pr')).join('')) : ''}${ex2.length ? sec('もっと例文', ex2.map(e => exItem(e, w)).join(''), 1) : ''}`;
  }
  if (k === 'feel') {
    const [lead, ...rest] = L.sentences(L.tidy(d?.core)), note = ['カジュアル', 'フォーマル'].filter(x => n[x]), en = L.senses(w).flatMap(b => [...b.items.map(x => x.en), ...b.en]).filter(Boolean);
    return `${wait}${lead ? sec('コアイメージ', `<p class="lead">${esc(lead)}</p>${rest.length ? `<p>${esc(rest.join(''))}</p>` : ''}`) : ''}
    ${d?.tree.length ? sec('意味の広がり', d.tree.map(t => { const [em, tt, en, ja] = L.branch(t); return `<div class="tr"><i>${esc(em) || '・'}</i><div><b>${esc(tt)}</b><p>${esc(L.tidy(t.n))}</p>${en ? sayBtn(en, w, `${hl(en, w.w)}${I.speak}`, 's en') : ''}${ja ? `<p class="sup">${esc(ja)}</p>` : ''}</div></div>`; }).join('')) : ''}
    ${[['話すとき', d?.speak], ['聞くとき', d?.hear]].filter(x => x[1]?.length).map(([h, l]) => sec(h, l.map(t => { const s = L.sampled(t); return s ? `<div class="sm">${sayBtn(s[0], w, `${hl(s[0], w.w)}${I.speak}`, 's en')}${s[1] ? `<p class="sup">…${esc(s[1])}</p>` : ''}</div>` : `<p class="li1">${qt(L.tidy(t))}</p>`; }).join(''))).join('')}
    ${sec('合う場面', `<div class="fit">${w.sc.map((v, i) => `<div><b>${MARK[v]}</b>${FIT[i]}</div>`).join('')}</div>`)}
    ${d?.scene.length ? sec('こんなときに', d.scene.map(([a, b]) => `<div class="sn"><b>${esc(L.tidy(a))}</b><p>${esc(L.tidy(b))}</p></div>`).join(''), 1) : ''}${note.length ? sec('カジュアルとフォーマル', note.map(x => `<div class="sn"><b>${x}な場では</b><p>${esc(L.tidy(n[x]))}</p></div>`).join(''), 1) : ''}${en.length ? sec('英語の説明', en.map(x => `<p class="en" lang="en">${esc(x)}</p>`).join(''), 1) : ''}`;
  }
  const row = (k, v, note) => (v ? `<div class="kv"><span>${k}</span><b>${esc(v)}</b>${note ? `<p>${esc(L.tidy(note))}</p>` : ''}</div>` : ''), et = L.origin(d?.etym);
  return `${galBtn(w, d)}${[['似ている言葉', d?.syn], ['反対の言葉', d?.ant], ['仲間の言葉', d?.der]].filter(x => x[1]?.length).map(([h, l], i) => sec(h, l.map(([a, b, t]) => {
    const v = i < 2 ? L.versus(w.w, a, t) : { b: L.sentences(L.tidy(t, 1)).join('') };
    const x = v.a || v.more; // 比較と補足は、押すと開く（はじめは、どんな言葉が並んでいるかをひと目で）
    return `<div class="vs">${sayBtn(a, w, `${esc(a)}${I.speak}`, 'vw en')}${x ? '<button class="cmp" aria-expanded="false">くらべる</button>' : ''}<p class="vj">${esc(b)}</p>${v.b ? `<p class="vb">${qt(v.b)}</p>` : ''}${x ? `<div class="vx" hidden>${v.a ? `<p class="cf"><b class="en">${esc(w.w)}</b> は ${qt(v.a)}</p>` : ''}${v.more ? `<p class="sup">${esc(v.more)}</p>` : ''}</div>` : ''}</div>`;
  }).join(''))).join('')}${et.length ? sec('語源', et.map(t => `<p>${qt(t)}</p>`).join('')) : ''}${sec('この単語について', `${row('頻出度', L.FREQ[w.f], n.freq)}${row('難易度', `${L.LEVELS[w.lv]}（${L.LEVEL_NOTE[w.lv]}）`, n.level)}${row('スラング度', '★'.repeat(w.sl) + '☆'.repeat(5 - w.sl), n.slang)}${row('地域', ['グローバル共通', 'アメリカ英語', 'イギリス英語'][w.ar], n.area)}${row('トピック', w.tp.join('　'))}`, 1)}${sec('本物の使われ方を見る', links(w))}`;
}
/** 見出しつきのひとまとまり。fold：大事さの低いものは、たたんでおく（押すと開く） */
const sec = (h, body, fold) => `<section class="sec${fold ? ' fold' : ''}"><h3>${fold ? `<button class="fh" aria-expanded="false">${h}</button>` : h}</h3><div${fold ? ' hidden' : ''}>${body}</div></section>`;
/** 「」の中が要点なので、そこだけ濃くする（長すぎるものは、かえって目立ちすぎるのでそのまま） */
const qt = t => esc(t).replace(/「[^「」]{1,30}」/g, m => `<b>${m}</b>`);
// ---------- くわしい解説（重いので、見る単語の分だけ読む。一度読めば端末に残る）----------
let mKey; const mBusy = new Map();
function deep(id, d) {
  const m = d?.m; if (!(m >= 0) || d.full) return Promise.resolve();
  if (!mBusy.has(m)) mBusy.set(m, (async () => {
    const put = []; for (const [i, x] of Object.entries(await grab(m))) { const o = await DB.get('det', i), c = detCache.get(i); if (o?.d.m !== m) continue; L.addMore(o.d, x); put.push(o); if (c) L.addMore(c, x); }
    await DB.put('det', put);
  })().finally(() => mBusy.delete(m)));
  return mBusy.get(m).then(async () => { if (!d.full) { const o = await DB.get('det', id); if (!o?.d.full) throw new Error('この単語がない'); Object.assign(d, fill(o.d)); } }).catch(e => { console.warn(String(e)); d.ng = 'いまは読み込めませんでした。電波のある所で、もう一度開いてください'; setTimeout(() => { delete d.ng; }, 3000); });
}
/** その回に出る単語の解説を、裏で先に読んでおく（待たせない・電波が切れても見られるように） */
let aheadOf = null;
async function ahead() {
  const q = S.sess?.q; if (!q || aheadOf === q || !S.key || DEMO) return; aheadOf = q;
  for (const id of new Set(q.flatMap(x => x.ids || [x.id]))) { if (aheadOf !== q) return; const d = await detail(id); await deep(id, d); if (d?.ng) { aheadOf = null; return; } }
}
/** 答えや解説の中のボタン（発音・開く・日本語を見る・銀河） */
function wireAnswer(root, w, go) {
  root.addEventListener('click', e => {
    const b = e.target.closest('button');
    if (e.target.closest('.hideja')) { $$('.mean', root).forEach(x => x.classList.remove('hideja')); return; }
    if (!b) return;
    if (b.dataset.open) openWord(b.dataset.open);
    else if (b.dataset.gal) wholeSky().then(() => openGalaxy(galFor(b.dataset.gal)));
    else if (b.dataset.say) say(b.dataset.say, +b.dataset.ar);
    else if (b.dataset.pg) go(b.dataset.pg);
    else if (b.classList.contains('cmp') || b.classList.contains('fh')) { const x = b.classList.contains('cmp') ? $('.vx', b.parentNode) : b.parentNode.nextElementSibling, on = x.hidden; x.hidden = !on; b.setAttribute('aria-expanded', on); if (b.classList.contains('cmp')) b.textContent = on ? 'とじる' : 'くらべる'; }
  });
}
const fill = d => d && { ipa: '', core: '', tree: [], speak: [], hear: [], scene: [], etym: '', coll: [], syn: [], ant: [], der: [], note: {}, ...d, ex: (d.ex || []).map(e => ({ tags: [], k: '', kj: '', tips: [], ...e })) };
const detCache = new Map();
async function detail(id) {
  if (!S.detN || !id) return null;
  if (!detCache.has(id)) { detCache.set(id, fill((await DB.get('det', id).catch(() => null))?.d) || null); if (detCache.size > 60) detCache.delete(detCache.keys().next().value); }
  return detCache.get(id);
}

// ---------- 評価ボタン：押したまま横にずらして選び直せる。上に外せば取り消し ----------
const rateHTML = () => `<div class="rate">${[1, 2, 3, 4].map(s => `<button data-s="${s}" style="--c:var(--c${s})"><span>${['', '全く<br>分からない', '考えれば<br>分かる', '一瞬で<br>分かる', '話せる<br>&nbsp;'][s]}</span><small>${L.inDays(L.INTERVAL[s])}</small></button>`).join('')}</div>`;
let ghost = 0;
addEventListener('pointerdown', () => { ghost = 0; }, true);
addEventListener('click', e => { if (e.detail && performance.now() < ghost) { e.stopPropagation(); e.preventDefault(); } }, true);
function wireRate(box, fn) {
  if (!box) return;
  const bs = $$('button', box);
  let id = null, on = null;
  const hit = e => { const r = box.getBoundingClientRect(); if (e.clientY < r.top - 36 || e.clientY > r.bottom + 60) return null; return bs.find(b => { const c = b.getBoundingClientRect(); return e.clientX >= c.left - 4 && e.clientX <= c.right + 4; }) || null; };
  const paint = b => { if (b !== on) { on?.classList.remove('on'); b?.classList.add('on'); on = b; } };
  box.addEventListener('pointerdown', e => { if (id !== null || e.button) return; id = e.pointerId; try { box.setPointerCapture(id); } catch { /* 古い端末 */ } paint(hit(e)); e.preventDefault(); });
  box.addEventListener('pointermove', e => { if (e.pointerId === id) paint(hit(e)); });
  box.addEventListener('pointerup', e => { if (e.pointerId !== id) return; id = null; const b = hit(e); paint(null); ghost = performance.now() + 60; if (b) fn(+b.dataset.s); });
  // 指を離したあとに遅れて届く「クリック」で、次の単語の答えが勝手に開くのを防ぐ
  for (const t of ['touchstart', 'touchend']) box.addEventListener(t, e => e.preventDefault(), { passive: false });
  box.addEventListener('pointercancel', () => { id = null; paint(null); });
  box.addEventListener('click', e => { if (e.detail === 0) { const b = e.target.closest('button'); if (b) fn(+b.dataset.s); } }); // キーボード・読み上げ操作
}

// ---------- 画面 ----------
function fitWord(h) { // 長い表現は、3行に収まるまで少しずつ小さく。1語なら、できるだけ1行に
  if (!/\s/.test(h.textContent.trim())) for (let r = 3.1; r >= 2; r -= 0.2) { h.style.fontSize = `${r}rem`; if (h.scrollWidth <= h.clientWidth + 1 && h.clientHeight < parseFloat(getComputedStyle(h).fontSize) * 1.6) return; }
  let r = h.textContent.length > 34 ? 2.2 : h.textContent.length > 20 ? 2.6 : 3.1;
  for (; r > 1.5; r -= 0.2) { h.style.fontSize = `${r}rem`; if (h.scrollWidth <= h.clientWidth + 1 && h.clientHeight <= parseFloat(getComputedStyle(h).fontSize) * 1.15 * 3 + 4) break; }
}
const emoji = w => ((w.emo || '').match(/\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu) || []).slice(0, 3).join('');
const TAB = [['home', 'ホーム', 'play'], ['list', '単語', 'find'], ['stats', '記録', 'stat'], ['set', '設定', 'gear']];
const tabbar = () => `<nav class="tabbar">${TAB.map(([k, n, i]) => `<button data-tab="${k}" ${S.tab === k ? 'aria-current="page"' : ''}>${I[i]}${n}</button>`).join('')}</nav>`;
/** 下のタブ。戻る操作では、いつもホームに戻る */
function goTab(k) {
  if (k === S.tab) return;
  if (k === 'home') { back(); return; }
  if (S.tab === 'home') pushBack(() => { S.tab = 'home'; draw(); });
  S.tab = k; draw();
}
let drawN = 0;
async function draw() {
  const F = $('#focus'), my = ++drawN;
  F.onclick = null;
  if (!S.words.length) return drawSetup(F);
  if (S.sp) return S.sp.end ? drawSpEnd(F) : drawSpeed(F);
  if (S.on && S.sess) {
    if (S.sess.st === 'pick') return drawPick(F);
    if (S.sess.st === 'end' || S.fin) return drawEnd(F);
    setTimeout(ahead, 900); return drawStep(F, my);
  }
  swapApp();
  const page = { home: drawHome, list: drawList, stats: drawStats, set: drawSettings }[S.tab](F);
  $('.tabbar', F).onclick = e => { const b = e.target.closest('button'); if (b) goTab(b.dataset.tab); };
  return page;
}

// ホーム
const WD = '日月火水木金土', wday = d => new Date(d * 864e5).getUTCDay();
function weekHTML() { // この7日間
  const t = today();
  return `<div class="week">${[6, 5, 4, 3, 2, 1, 0].map(k => `<span class="${S.log[t - k] ? 'on' : ''} ${k ? '' : 'now'}"><small>${WD[wday(t - k)]}</small><i>${S.log[t - k] || ''}</i></span>`).join('')}</div>`;
}
const streakHTML = () => { const n = L.streak(S.log, today()), t = S.log[today()] || 0; return `<p class="row1"><b>${n > 1 ? `${n}日つづいています` : n ? '1日め、はじまりました' : 'きょうから、はじめましょう'}</b><span>${t ? `きょう ${t}語` : n ? '1日の休みは大丈夫' : ''}</span></p>`; };
function goalHTML(from) {
  const now = S.prog.size, goal = Math.ceil((now + 1) / 50) * 50, pct = v => Math.max(0, ((v - goal + 50) / 50) * 100);
  return `<div class="goal"><p class="row1"><b>出会った単語 <em>${now.toLocaleString()}</em></b><span>つぎの目印 ${goal.toLocaleString()}</span></p><div class="meter"><i style="--a:${pct(from ?? now)}%;--b:${pct(now)}%"></i></div></div>`;
}
const MODE = { mix: 'おまかせ', review: '復習だけ', new: '新しい単語だけ' };
function drawHome(F) {
  const ss = paused(), p = ss ? null : plan(), n = ss ? 1 : p.review.length + p.need, c = S.cfg;
  const extra = extraOn(c) ? '・しぼりこみ中' : '';
  const lvls = S.decks.length > 1 ? `<div class="seg lvl" role="group" aria-label="レベル">${[{ id: '' }, ...S.decks].map(d => `<button data-d="${esc(d.id)}" aria-pressed="${d.id ? c.decks.includes(d.id) : !c.decks.length}">${esc(d.id) || '全部'}</button>`).join('')}</div>` : '';
  const gx = gal.length && !DEMO ? pickGalaxy(-1, ((today() * 7919) % 997) / 997) : null; // 日がわり
  F.className = 'page home';
  F.innerHTML = `<header class="hd">My Vocabank</header><div class="body">
  <section class="panel">${streakHTML()}${weekHTML()}${goalHTML()}</section>
  ${gx ? `<button class="sky" data-a="sky"><i></i><span><small>ことばの銀河</small><b lang="en">${esc(gx.g.a[0].w)}</b></span>${gx.g.b.length ? `<b class="op" lang="en">${esc(gx.g.b[0].w)}</b>` : ''}</button>` : ''}
  <section class="panel deck">
    ${lvls}<button class="play" data-a="${ss ? 'resume' : 'begin'}" aria-label="${ss ? 'つづきから' : 'はじめる'}">${I.play}</button><p class="cap">${ss ? 'つづきから' : 'はじめる'}</p>
    <p class="what">${n ? ss || free() ? free() ? '疲れたら、いつでもやめてOK' : 'さっきのつづきです' : `${p.review.length ? `復習 <b>${p.review.length}</b>` : ''}${p.review.length && p.need ? '<s>＋</s>' : ''}${p.need ? `新しい単語 <b>${p.need}</b>` : ''}` : 'いま出す単語はありません'}</p>
    <button class="cta b spd" data-a="speed">スピード<small>10分でひと区切り</small></button>
    <button class="set" data-a="cfg">モード<span>${L.SIZE[S.set.run].name}${c.mode === 'mix' ? '' : `・${MODE[c.mode]}`}${extra}${I.go}</span></button>
  </section></div>${tabbar()}`;
  $('.body', F).onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('d' in b.dataset) { S.cfg.decks = b.dataset.d ? [b.dataset.d] : []; kv('cfg', S.cfg); draw(); }
    else if (b.dataset.a === 'begin') begin(); else if (b.dataset.a === 'resume') resume(); else if (b.dataset.a === 'sky') openGalaxy(gx); else if (b.dataset.a === 'speed') beginSpeed(); else openCfg();
  };
}

// 学習中に共通の上の段：いつでもやめられる。残りの数は出さず、できた数だけを見せる
let shown = 0;
const cntHTML = () => { const n = S.log[today()] || 0, up = n > shown; shown = n; return `<span class="cnt${up ? ' up' : ''}" aria-label="きょう${n}語">きょう<b>${n}</b>語</span>`; };
const topHTML = () => `<div class="top"><button class="quit" data-a="quit">${I.x}やめる</button><div class="meter" role="progressbar" aria-label="${free() ? 'ひと区切りまで' : '進み具合'}" aria-valuenow="${Math.round(S.sess.pr * 100)}"><i style="width:${Math.max(4, S.sess.pr * 100)}%"></i></div>${free() ? cntHTML() : ''}</div>`;
const wireTop = F => { $('.quit', F).onclick = quit; };

// 覚えたい単語をえらぶ
function drawPick(F) {
  const ss = S.sess, left = ss.need - ss.sel.length;
  F.className = 'play-in pick';
  const y = $('.stage', F)?.scrollTop || 0;
  F.innerHTML = `${topHTML()}<div class="stage"><h2>覚えたい単語を<br>${ss.need}つ、えらんでください</h2><p class="lead">気になるものでOK。残りはまた今度。</p>
  <div class="cards">${ss.cand.map(id => { const w = word(id); return `<button data-w="${esc(id)}" aria-pressed="${ss.sel.includes(id)}"><em>${emoji(w)}</em><b class="en">${esc(w.w)}</b><span>${esc(L.brief(w))}</span></button>`; }).join('')}</div></div>
  <div class="thumb"><button class="cta" data-a="go" ${left ? 'disabled' : ''}>${left ? `あと${left}つ` : `この${ss.need}つではじめる`}</button><button class="cta t" data-a="auto">おまかせでえらぶ</button></div>`;
  $('.stage', F).scrollTop = y; wireTop(F);
  $('.cards', F).onclick = e => {
    const id = e.target.closest('button')?.dataset.w; if (!id) return;
    if (ss.sel.includes(id)) ss.sel = ss.sel.filter(x => x !== id); else { if (ss.sel.length >= ss.need) ss.sel.shift(); ss.sel.push(id); fx('key', ss.sel.length * 2 - 2); }
    drawPick(F);
  };
  $('.thumb', F).onclick = e => { const a = e.target.closest('button')?.dataset.a; if (a === 'go') play(ss.sel); else if (a === 'auto') play(ss.cand.slice(0, ss.need)); };
}

/** 学習中の答えから、単語のページの2〜4枚めへ */
const moreHTML = `<div class="m3">${PAGES.slice(1).map(([k, n]) => `<button data-pg="${k}">${n}</button>`).join('')}</div>`;
// 1問ずつ
async function drawStep(F, my) {
  const ss = S.sess, x = step();
  if (x.t === 'pair') return drawPair(F, x);
  const w = word(x.id), d = await detail(x.id);
  if (my !== drawN) return;
  const at = (ss.ei ??= {})[x.id] ??= L.exTurn(S.prog.get(x.id)?.s, d?.ex), e = d?.ex[at]; // 1回の中では同じ文、次の復習では別の場面の文
  if (!S.v || S.v.i !== ss.i) { S.v = { i: ss.i, bad: 0, hint: 0, put: 0, done: false, shown: false }; if (x.k === 'tile') { S.v.pc = L.pieces(w, e); S.v.keys = L.makeKeys(S.v.pc, S.words); } }
  const v = S.v;
  F.className = `play-in ${x.t === 'meet' ? 'meet' : x.k}${v.done || v.shown ? ' a' : ''}`;
  const spk = `<button class="spk" data-say="${esc(w.w)}" data-ar="${w.ar}" aria-label="発音を聞く">${I.speak}</button>`;
  let card, foot;
  if (x.t === 'meet') {
    card = `<p class="lab">はじめまして</p><div class="wr"><h1 class="word" lang="en">${esc(w.w)}</h1>${spk}</div><div class="ans">${answerHTML(w, d, at)}${moreHTML}</div>`;
    foot = `<p class="say1">できれば、声に出して1回まねする</p><button class="cta" data-a="met">つぎへ</button><button class="cta t" data-a="know">もう知ってる</button>`;
  } else if (x.k === 'tile') {
    v.lab = e ? '空いている所を、キーで組み立てる' : '英語を、キーで組み立てる';
    const cue = e ? `<p class="sent en" lang="en">${slotHTML(w, e, v.pc, v.done)}</p><p class="ja2">${esc(e.ja)}</p>` : `<p class="jpq">${phrase(L.brief(w))}</p><p class="sent en" lang="en">${slotHTML(w, null, v.pc, v.done)}</p>`;
    card = `<p class="lab">${v.done ? '&nbsp;' : v.up ? v.lab : 'まず、頭の中で思い出す'}</p>${cue}${v.done ? `<div class="ans aft"><div class="wr"><h2 class="en">${esc(w.w)}</h2>${spk}</div>${answerHTML(w, d, -1)}${moreHTML}</div>` : ''}`;
    foot = v.done ? resultHTML(v) : `<div class="keys ${v.pc.by}${v.up ? '' : ' down'}">${v.keys.map((k, i) => `<button class="en" data-k="${esc(k)}" data-n="${i}"${v.up ? '' : ' aria-label="ふせたキー"'}>${v.up ? esc(k) : ''}</button>`).join('')}</div><div class="help"><button data-a="hint">ヒント</button>${undoBtn()}<button data-a="give">こたえを見る</button></div>`;
  } else {
    const en = x.k === 'en';
    card = v.shown ? `<p class="lab">&nbsp;</p><div class="wr"><h1 class="word" lang="en">${esc(w.w)}</h1>${spk}</div><div class="ans">${answerHTML(w, d, at)}${moreHTML}</div>`
      : en ? `<p class="lab">意味を思い出してから、めくる</p><div class="wr"><h1 class="word" lang="en">${esc(w.w)}</h1>${spk}</div>`
        : `<p class="lab">英語を思い出してから、めくる</p><p class="jpq">${phrase(L.brief(w))}</p>${emoji(w) ? `<p class="emoq">${emoji(w)}</p>` : ''}`;
    foot = v.shown ? '<div class="two"><button data-a="no">まだ</button><button data-a="yes">思い出せた</button></div>' : `<button class="cta flipkey" data-a="flip">めくる</button><div class="help one">${undoBtn()}</div>`;
  }
  F.innerHTML = `${topHTML()}<div class="stage"><div class="card">${card}</div></div><div class="thumb">${foot}</div>`;
  wireTop(F);
  if ($('.word', F)) fitWord($('.word', F));
  wireAnswer($('.card', F), w, k => openWord(x.id, null, { at: k, on: at, read: 1 }));
  if (x.k === 'en' && !v.shown) $('.stage', F).onclick = ev => { if (!ev.target.closest('button')) flip(); };
  $('.thumb', F).onclick = ev => {
    const b = ev.target.closest('button'), a = b?.dataset.a; if (!b) return;
    if (b.dataset.k !== undefined && b.dataset.n !== undefined) press(b.dataset.k, b);
    else if (b.dataset.r) { const s = +b.dataset.r; setRate(x.id, s); ss.res[x.id].s = s; saveSess(); v.when = false; draw(); }
    else if (a === 'met' || a === 'know') met(a === 'know');
    else if (a === 'hint') hint(); else if (a === 'give') giveUp(); else if (a === 'undo') undo(); else if (a === 'flip') flip();
    else if (a === 'yes' || a === 'no') self(a === 'yes');
    else if (a === 'when') { v.when = !v.when; draw(); }
    else if (a === 'next' && performance.now() >= S.lock) next();
  };
  if (x.k === 'tile' && !v.done && !v.up) setTimeout(() => { if (S.v === v) keysUp(); }, THINK);
  const nx = ss.q[ss.i + 1]; if (nx?.id) detail(nx.id); // 次を先に読んでおく
}
const undoBtn = () => (S.undo ? `<button data-a="undo" aria-label="ひとつ前に戻す">${I.undo}戻す</button>` : '<span></span>');
function resultHTML(v) {
  const id = step().id, s = S.sess.res[id].s, up = v.first && v.was && s > v.was;
  const head = v.how === 'miss' ? '見ておけば大丈夫' : v.how === 'soft' ? '思い出せた' : 'できた！';
  const sub = v.how === 'miss' ? v.soon ? 'このあと、もう一度出ます' : '明日の復習で、また出ます' : up ? `「${L.STATUS[s]}」に上がりました` : '';
  return `<div class="res ${v.how}"><div><b>${head}</b>${sub ? `<span>${sub}</span>` : ''}</div>${v.first ? `<button class="when" data-a="when" aria-expanded="${!!v.when}">つぎは${L.inDays(L.INTERVAL[s])}${I.down}</button>` : ''}</div>
  ${v.when ? `<div class="mini" role="group" aria-label="つぎに出す日">${[1, 2, 3, 4].map(k => `<button data-r="${k}" aria-pressed="${k === s}">${L.inDays(L.INTERVAL[k])}</button>`).join('')}</div>` : ''}<button class="cta" data-a="next">つぎへ</button>`;
}

// さいごのペアそろえ
function drawPair(F, x) {
  const ss = S.sess;
  if (!S.v || S.v.i !== ss.i) {
    const ws = L.pairSet(x.ids.map(word)), mix = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
    S.v = { i: ss.i, l: mix(ws), r: mix(ws), ok: 0, sel: null };
  }
  const v = S.v;
  F.className = 'play-in pair';
  F.innerHTML = `${topHTML()}<div class="stage"><div class="card">${free() ? '<p class="lab">ひと区切り</p><p class="jpq">ペアをそろえて、<br>ひと息つきましょう</p><p class="mu" style="margin-top:.8rem">このあとも続きます。ここでやめても大丈夫</p>' : '<p class="lab">さいごは、かるく</p><p class="jpq">ペアをそろえて、<br>この回はおわりです</p>'}</div></div>
  <div class="thumb"><div class="pairs"><div>${v.l.map(w => `<button class="en" data-l="${esc(w.id)}">${esc(w.w)}</button>`).join('')}</div><div>${v.r.map(w => `<button data-l="${esc(w.id)}" data-ja>${esc(L.brief(w))}</button>`).join('')}</div></div></div>`;
  wireTop(F);
  $('.pairs', F).onclick = e => {
    const b = e.target.closest('button'); if (!b || b.disabled || S.v !== v) return;
    const a = v.sel;
    if (!a || a.hasAttribute('data-ja') === b.hasAttribute('data-ja')) { a?.classList.remove('sel'); v.sel = a === b ? null : b; if (a !== b) b.classList.add('sel'); if (!b.hasAttribute('data-ja') && a !== b && S.set.sound !== 'off') { const w = word(b.dataset.l); say(w.w, w.ar); } return; }
    a.classList.remove('sel'); v.sel = null;
    if (a.dataset.l !== b.dataset.l) { fx('no'); for (const y of [a, b]) { y.classList.remove('shake'); void y.offsetWidth; y.classList.add('shake'); } return; }
    fx('key', v.ok * 2); v.ok++; for (const y of [a, b]) { y.disabled = true; y.classList.add('used'); }
    if (v.ok === v.l.length) setTimeout(() => { if (S.on && S.v === v) next(); }, 420);
  };
}

// おわり
function drawEnd(F) {
  const x = sum(S.sess), again = free() ? null : plan(), can = again && again.review.length + again.need, met = x.fresh.slice(-12).reverse();
  F.className = 'play-in end';
  F.innerHTML = `<div class="stage"><div class="big">おつかれさまでした</div><p class="lead">${free() ? `きょうは${S.log[today()] || 0}` : x.n}語に取り組みました。つづきは、忘れかけたころに出ます。</p>
  ${x.fresh.length ? `<h4>きょう出会った単語（明日、もう一度確かめます）</h4><div class="panel met">${met.map(id => { const w = word(id); return `<button data-say="${esc(w.w)}" data-ar="${w.ar}"><b class="en">${esc(w.w)}</b><span>${esc(L.brief(w))}</span>${I.speak}</button>`; }).join('')}</div>` : ''}
  ${x.up.length ? `<h4>レベルが上がった単語</h4><div class="ups">${x.up.slice(-8).map(id => `<span class="en" style="--c:var(--c${S.sess.res[id].s})">${esc(word(id).w)}</span>`).join('')}${x.up.length > 8 ? `<small>ほか${x.up.length - 8}語</small>` : ''}</div>` : ''}
  <section class="panel" style="margin-top:18px">${streakHTML()}${weekHTML()}${goalHTML(S.prog.size - x.fresh.length)}</section></div>
  <div class="thumb"><button class="cta" data-a="home">おわる</button>${can ? `<button class="cta b" data-a="more">もう1回（約${L.SIZE[S.set.run].min}分）</button>` : S.fin ? '<button class="cta b" data-a="on">まだ続ける</button>' : ''}</div>`;
  F.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.say) say(b.dataset.say, +b.dataset.ar); else if (b.dataset.a === 'home') back(); else if (b.dataset.a === 'more') { F.onclick = null; begin(); } else if (b.dataset.a === 'on') { F.onclick = null; S.fin = false; keepAwake(true); draw(); } };
}

// ---------- スピード：1語を短く見て、つぎつぎ仕分ける。10分で1回。まだの単語だけ、少しあとに戻ってくる ----------
const RUN = 6e5; // 1回の長さ（ミリ秒）。手を動かしている時間だけを数える
const BEAT = 600; // 単語を読み上げてから、例文を読み上げるまでの間（ミリ秒）
const REVEAL = [900, 1800]; // 意味が自動で出るまで。はじめて見る単語は早く、一度見た単語は思い出す時間をとる
function beginSpeed() {
  const ss = paused(), no = new Set(ss ? [...ss.q.slice(ss.i).flatMap(x => x.ids || [x.id]), ...(ss.back || [])] : []); // ふつうの学習の途中にある単語とは、ぶつからないように
  const ids = L.speedList(S.words, S.prog, S.cfg, today(), no);
  if (!ids.length) { toast('いま出す単語はありません。\n「モード」のしぼりこみをゆるめると出てきます'); return; }
  S.sp = { ids, k: 0, q: [], n: 0, ms: 0, lim: RUN, seen: new Set(), miss: new Map(), last: null, cur: null, end: false };
  S.on = true; keepAwake(true); pushBack(leaveSpeed); spNext(); draw();
}
function leaveSpeed() {
  const sp = S.sp, n = sp.seen.size; clearTimeout(sp.t); clearTimeout(sp.v); S.sp = null; S.on = false; S.tab = 'home'; keepAwake(false); speechSynthesis?.cancel?.(); draw();
  if (n && !sp.end) toast(`おつかれさま。${n}語ぶん、記録しました`);
}
function spQuit() {
  const sp = S.sp; if (sp.seen.size < 3) return back();
  clearTimeout(sp.t); clearTimeout(sp.v); sp.end = true; keepAwake(false); speechSynthesis?.cancel?.(); fx('end'); draw(); burst();
}
/** 1回（10分）あたりの語数。手を止めた時間は、1枚につき10秒までしか数えない */
const pace = sp => Math.min(999, Math.round((sp.seen.size / sp.ms) * RUN));
function spNext() {
  const sp = S.sp, id = !sp.keep && sp.ms >= sp.lim ? null : L.speedNext(sp); if (!id) return spQuit(); // 10分たったら、いまの単語に答えたところで、おわり
  spCur({ id, show: false, miss: false });
  for (const x of [...sp.ids.slice(sp.k, sp.k + 5), ...sp.q.slice(0, 2).map(y => y.id)]) detail(x); // 例文を先に読んでおく
}
function spCur(c) {
  const sp = S.sp; clearTimeout(sp.t); sp.cur = c; c.at = c.t = performance.now(); spTalk(c);
  if (!c.show) sp.t = setTimeout(() => { if (S.sp?.cur === c) spShow(); }, REVEAL[sp.seen.has(c.id) || S.prog.has(c.id) ? 1 : 0]);
}
function spShow() { const c = S.sp.cur; if (c.show) return; c.show = true; c.at = performance.now(); clearTimeout(S.sp.t); spPaint(); spRead(c); }
/** 単語が出ると同時に単語を読み上げ、言い終わって1拍おいたら例文へ。「言い終わった」の合図は iPhone では届かないことがあるので、長さから見当をつけた時間でも進む */
function spTalk(c) {
  const sp = S.sp, w = word(c.id); clearTimeout(sp.v); if (S.set.sound === 'off') return;
  const ready = ms => { clearTimeout(sp.v); sp.v = setTimeout(() => { c.ready = true; spRead(c); }, ms); }, u = sp.u = say(w.w, w.ar);
  if (u) { u.onend = () => { if (S.sp?.cur === c && !c.ready) ready(BEAT); }; ready(350 + w.w.length * 65 + BEAT); }
}
/** 例文の読み上げ。意味と例文が画面に出てから（思い出す前に答えが聞こえないように） */
function spRead(c, n = 0) {
  const sp = S.sp; if (sp?.cur !== c || sp.end || !c.ready || !c.show || !c.ex || c.read) return;
  if (window.speechSynthesis?.speaking && n < 8) { clearTimeout(sp.v); sp.v = setTimeout(() => spRead(c, n + 1), 250); return; } // 単語をまだ話していたら待つ。2秒待っても「話し中」のままなら、つまっているので止めて読む
  c.read = true; sp.u = say(c.ex.en, word(c.id).ar, n < 8); // sp.u：読み終わる前に、ブラウザーに片づけられないように持っておく
}
function spTap(yes) {
  const sp = S.sp, c = sp?.cur, now = performance.now(); if (!c || sp.end || now < c.t + 110 || (c.miss && now < c.at + 160)) return;
  if (!yes && !c.show) { c.miss = true; return spShow(); } // 分からないと決めたら、すぐ意味を見せる
  const how = c.miss || !yes ? 'miss' : c.show ? 'slow' : 'quick', prev = S.prog.get(c.id) || null, first = !sp.seen.has(c.id), m = sp.miss.get(c.id) || 0;
  sp.last = { c, prev, first, m, k: sp.k, n: sp.n, q: [...sp.q], ms: sp.ms };
  if (!sp.keep) sp.ms += Math.min(now - c.t, 1e4); // 「もう一度」の分は、ペースに数えない
  sp.n++;
  if (first) { sp.seen.add(c.id); setRate(c.id, L.speedRate(prev?.s || 0, how)); S.log[today()] = (S.log[today()] || 0) + 1; kv('log', S.log); } // つぎに出す日は、最初の1回だけで決める
  if (how === 'miss') { sp.miss.set(c.id, m + 1); const g = L.speedGap(m + 1); if (g) { sp.q.push({ id: c.id, at: sp.n + g }); sp.q.sort((a, b) => a.at - b.at); } } else fx('key', sp.n % 5);
  if (first && sp.seen.size % 50 === 0) { sp.mark = sp.seen.size; fx('end'); burst(); setTimeout(() => { if (S.sp === sp) { sp.mark = 0; if (!sp.end) spPaint(); } }, 1800); }
  spNext(); if (!sp.end) spPaint();
}
function spUndo() {
  const sp = S.sp, u = sp?.last; if (!u || sp.end) return;
  if (u.first) { unrate(u.c.id, u.prev); sp.seen.delete(u.c.id); }
  if (u.m) sp.miss.set(u.c.id, u.m); else sp.miss.delete(u.c.id);
  Object.assign(sp, { k: u.k, n: u.n, q: u.q, ms: u.ms, last: null }); spCur({ id: u.c.id, show: true, miss: false }); spPaint();
}
function drawSpeed(F) {
  F.className = 'play-in sp';
  F.innerHTML = `<div class="top"><button class="quit">${I.x}やめる</button><div class="meter" aria-hidden="true"><i></i></div><span class="cnt"></span></div>
  <div class="spb"><p class="pace"></p><button class="was" data-a="undo"></button></div>
  <div class="stage"><h1 class="word" lang="en"></h1><p class="ipa"></p><div class="spa"></div></div>
  <div class="thumb"><div class="two"><button data-a="no"></button><button data-a="yes">わかる</button></div></div>`;
  $('.quit', F).onclick = spQuit; $('.was', F).onclick = spUndo; $('.stage', F).onclick = () => { if (S.sp?.cur) spShow(); };
  $('.two', F).onclick = e => { const a = e.target.closest('button')?.dataset.a; if (a) spTap(a === 'yes'); };
  spPaint();
}
/** 画面は作り直さず、文字だけ入れ替える（速く出すため） */
function spPaint() {
  const F = $('#focus'), sp = S.sp, c = sp.cur, w = word(c.id), n = S.log[today()] || 0, h = $('.word', F); if (!F.classList.contains('sp')) return;
  if (h.dataset.id !== c.id || !sp.n) {
    h.dataset.id = c.id; h.textContent = w.w; fitWord(h); $('.stage', F).scrollTop = 0;
    $('.cnt', F).innerHTML = `きょう<b>${n}</b>語`; $('.meter i', F).style.width = `${sp.keep ? 100 : Math.max(0, Math.min(100, ((sp.ms - sp.lim + RUN) / RUN) * 100))}%`; // 10分のうち、どこまで来たか
    const l = sp.last && word(sp.last.c.id), a = $('.was', F); a.hidden = !l; if (l) a.innerHTML = `${I.undo}<b class="en">${esc(l.w)}</b><span>${esc(L.brief(l))}</span>`;
    const fill = d => {
      if (S.sp?.cur !== c) return; const e = d?.ex?.[L.exTurn(S.prog.get(c.id)?.s, d.ex)], near = (d?.syn || []).map(([x, j], i) => [x.replace(/\s*[（(][^)）]*[ぁ-んァ-ヶ一-龠].*$/, ''), d.nr?.[i] || j]).filter(x => x[0] && x[1] && L.starKey(x[0]) !== L.starKey(w.w)); c.ex = e; $('.ipa', F).textContent = d?.ipa ? `/${d.ipa}/` : ''; $('.spa', F).innerHTML = `<p class="jp">${L.posMarks(w).map(([a, b]) => `<abbr title="${b}">${a}</abbr>`).join('')}${phrase(L.brief(w))}</p>${w.emo || w.core ? `<p class="im">${emoji(w) ? `<i>${emoji(w)}</i>` : ''}${esc(w.core || '')}</p>` : ''}${e ? `<p class="en s" lang="en">${exHTML(e, w)}</p><p class="j">${esc(e.ja)}</p>` : ''}${near.length ? `<div class="nr"><small>似ている言葉</small>${near.map(([x, t]) => `<p><b class="en" lang="en">${esc(x)}</b>${esc(t)}</p>`).join('')}</div>` : ''}`; spRead(c);
    };
    if (detCache.has(c.id)) fill(detCache.get(c.id)); else { fill(null); detail(c.id).then(fill); }
  }
  $('.pace', F).innerHTML = sp.mark ? `<b>${sp.mark}語</b> 突破！` : sp.seen.size >= 10 ? `10分で <b>${pace(sp)}</b>語ペース` : '';
  F.classList.toggle('a', c.show); $('.spa', F).setAttribute('aria-hidden', !c.show); $('.two', F).classList.toggle('m', c.miss); $('.two [data-a=no]', F).textContent = c.miss ? 'つぎへ' : 'まだ';
}
function drawSpEnd(F) {
  const sp = S.sp, bad = [...sp.miss.keys()].reverse(), t = Math.round(sp.ms / 1000), full = sp.ms >= sp.lim;
  F.className = 'play-in end';
  F.innerHTML = `<div class="stage"><div class="big">${sp.seen.size}語、見ました</div><p class="lead">${full ? `${sp.lim / 6e4}分、走りきりました` : `${t >= 60 ? `${Math.floor(t / 60)}分` : ''}${t % 60}秒${sp.seen.size >= 10 ? `・10分で${pace(sp)}語ペース` : ''}`}</p>
  ${bad.length ? `<h4>まだだった単語（明日、もう一度出ます）</h4><div class="panel met">${bad.slice(0, 60).map(id => { const w = word(id); return `<button data-w="${esc(id)}"><b class="en">${esc(w.w)}</b><span>${esc(L.brief(w))}</span>${I.go}</button>`; }).join('')}</div>` : ''}
  <section class="panel" style="margin-top:18px">${streakHTML()}${weekHTML()}${goalHTML()}</section></div>
  <div class="thumb"><button class="cta" data-a="home">おわる</button><div class="two e">${bad.length ? '<button data-a="again">まだの単語だけ、もう一度</button>' : ''}<button data-a="on">${full ? 'もう10分' : 'まだ続ける'}</button></div></div>`;
  F.onclick = e => {
    const b = e.target.closest('button'), a = b?.dataset.a; if (!b) return;
    if (b.dataset.w) return openWord(b.dataset.w); if (a === 'home') return back(); if (a !== 'again' && a !== 'on') return; // 「やめる」を押した指が、ここまで届くことがある
    F.onclick = null; sp.end = false; sp.last = null; keepAwake(true);
    if (a === 'again') { sp.keep ??= { ids: sp.ids, k: sp.k }; Object.assign(sp, { ids: bad.sort(() => Math.random() - 0.5), k: 0, q: [], miss: new Map() }); } // つぎの日は変えず、もう一度見るだけ
    else { if (sp.keep) { Object.assign(sp, sp.keep); sp.keep = null; } if (full) sp.lim += RUN; }
    spNext(); if (!sp.end) draw();
  };
}

// 記録
function drawStats(F) {
  const t = today(), first = t - wday(t) - 28, days = Array.from({ length: 35 }, (_, i) => first + i);
  const all = Object.values(S.log), sumAll = all.reduce((a, b) => a + b, 0), wk = [0, 1, 2, 3, 4, 5, 6].reduce((a, k) => a + (S.log[t - k] || 0), 0);
  const per = S.decks.map(d => { const c = [0, 0, 0, 0, 0]; d.words.forEach(w => c[S.prog.get(w.id)?.s || 0]++); return [d, c]; }), top = Math.max(1, ...per.map(([d, c]) => d.words.length - c[0]));
  F.className = 'page';
  F.innerHTML = `<header class="hd">記録</header><div class="body"><h4>つづけた日</h4><section class="panel">${streakHTML()}
  <div class="cal">${[...WD].map(x => `<small>${x}</small>`).join('')}${days.map(d => `<i class="${S.log[d] ? 'on' : ''} ${d === t ? 'now' : ''} ${d > t ? 'off' : ''}" aria-label="${S.log[d] || 0}語">${new Date(d * 864e5).getUTCDate()}</i>`).join('')}</div></section>
  <h4>答えた単語</h4><section class="panel three"><div><b>${S.log[t] || 0}</b>きょう</div><div><b>${wk}</b>この7日</div><div><b>${sumAll.toLocaleString()}</b>これまで</div></section>
  <h4>出会った単語</h4><section class="panel">${per.map(([d, c]) => `<div class="pg"><p class="row1"><b class="en">${esc(d.id)}</b><span>${d.words.length > c[0] ? `${(d.words.length - c[0]).toLocaleString()}語` : 'これから'}</span></p><div class="bar" style="width:${Math.max(3, ((d.words.length - c[0]) / top) * 100)}%">${[1, 2, 3, 4].map(i => (c[i] ? `<i style="--c:var(--c${i});flex:${c[i]}"></i>` : '')).join('')}</div></div>`).join('')}<div class="lg">${[1, 2, 3, 4].map(i => `<span><i class="dot" style="--c:var(--c${i})"></i>${L.STATUS[i]}</span>`).join('')}</div></section></div>${tabbar()}`;
}

// ---------- はじめて ----------
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let skipInstall = false, byFile = false;
const linkKey = () => decodeURIComponent((location.hash.match(/^#k=([^&]+)/) || [])[1] || '');
function drawSetup(F) {
  F.className = 'done';
  const lk = linkKey();
  if (isIOS() && !standalone() && !skipInstall) {
    F.innerHTML = `<div class="stage"><div class="card"><div class="big">まず、ホーム画面に<br>追加してください</div><p class="mu" style="margin-top:.6rem">学習の記録が消えにくくなり、画面も広く使えます。</p><ol class="steps"><li><span>Safariの共有ボタン ${I.share} を押す</span></li><li><span>「ホーム画面に追加」を選ぶ</span></li><li><span>ホーム画面のアイコンから開き直す</span></li></ol></div></div><div class="thumb">${lk ? '<button class="cta" data-a="copy">合言葉をコピー</button>' : ''}<button class="cta t" data-a="skip">追加せずに使う（おすすめしません）</button></div>`;
    $('.thumb', F).onclick = async e => {
      const a = e.target.closest('button')?.dataset.a;
      if (a === 'skip') { skipInstall = true; draw(); }
      else if (a === 'copy') toast(await navigator.clipboard.writeText(lk).then(() => 'コピーしました。ホーム画面のアイコンから開いて貼り付けます', () => 'コピーできませんでした'));
    };
    return;
  }
  if (pack.ver && !byFile) {
    F.innerHTML = `<div class="stage"><div class="card"><div class="big">合言葉を<br>入れてください</div><p class="mu" style="margin-top:.6rem">最初の1回だけです。単語データは自動で入ります。</p><div class="search" style="margin-top:1.4rem"><input class="en" type="text" enterkeyhint="go" autocapitalize="off" autocorrect="off" autocomplete="off" spellcheck="false" placeholder="合言葉" aria-label="合言葉"></div></div></div><div class="thumb"><button class="cta" data-a="go">はじめる</button><button class="cta t" data-a="file">ファイルから読み込む</button></div>`;
    const inp = $('input', F), go = () => { inp.blur(); unlock(inp.value); };
    inp.onkeydown = e => { if (e.key === 'Enter') go(); };
    $('.thumb', F).onclick = e => { const a = e.target.closest('button')?.dataset.a; if (a === 'go') go(); else if (a === 'file') { byFile = true; draw(); } };
    if (lk && !pack.tried) { pack.tried = true; inp.value = lk; go(); } // リンクから開いたときは、入力もいらない
    return;
  }
  F.innerHTML = `<div class="stage"><div class="card"><div class="big">単語データを<br>読み込みます</div><p class="mu" style="margin-top:.6rem">最初の1回だけです。データはこの端末の中だけに保存され、外には送られません。</p><ol class="steps"><li><span>下のボタンを押す</span></li><li><span>単語データのファイルを選ぶ</span></li></ol></div></div><div class="thumb"><button class="cta">ファイルを選ぶ</button></div>`;
  $('.cta', F).onclick = pickFiles;
}

// ---------- 公開ページに置いた、鍵つきの単語データ ----------
const pack = { ver: '', tried: false, busy: false }, FMT = '.4'; // FMT：読み取り方が増えたら上げる（同じデータでも取り込み直す）
async function checkPack() {
  try { const r = await fetch('data.ver', { cache: 'no-store' }); const t = r.ok ? (await r.text()).trim() : ''; pack.ver = /^[0-9a-f]{16}$/.test(t) ? t : ''; } catch { pack.ver = ''; }
}
async function getPack(key) {
  const r = await fetch(`data.bin?${pack.ver}`);
  if (!r.ok) throw new Error('data.bin ' + r.status);
  return L.openPack(await r.arrayBuffer(), key);
}
async function unlock(key) {
  if (pack.busy) return;
  if (L.keyText(key).length < 20) { toast('合言葉は、英数字20文字です'); return; }
  pack.busy = true; toast('単語データを取り込んでいます');
  try {
    const buf = await getPack(key);
    if (!buf) { toast('合言葉が違うようです'); return; }
    if (await load([new File([buf], 'data.json.gz')], { auto: true })) { $('#toast').classList.remove('on'); S.key = true; kv('key', L.keyText(key)); kv('packVer', pack.ver + FMT); }
  } catch (e) { console.warn(e); toast('取り込めませんでした。電波のよい所で、もう一度お試しください'); } finally { pack.busy = false; }
}
/** 単語データが新しくなっていたら、裏で入れ替える（学習の記録はそのまま） */
async function refreshPack(key, have) {
  if (!key) return;
  await checkPack();
  if (!pack.ver || pack.ver + FMT === have) return;
  try { const buf = await getPack(key); if (buf && await load([new File([buf], 'data.json.gz')], { quiet: true })) { kv('packVer', pack.ver + FMT); toast('単語データを新しくしました'); if (S.tab === 'home' && !S.on && !stack.length) draw(); } } catch (e) { console.warn(e); }
}

// ---------- 読み込み・書き出し ----------
function pickFiles() {
  const i = document.createElement('input');
  i.type = 'file'; i.multiple = true; i.style.display = 'none'; // 種類で絞ると iPhone で選べないファイルが出るので絞らない
  i.onchange = () => { if (i.files.length) load([...i.files]); i.remove(); };
  document.body.append(i); i.click();
}
/** auto: 終わったらそのまま1問目へ ／ quiet: 画面を出さずに裏で入れ替える */
async function load(files, { auto, quiet } = {}) {
  const e = quiet ? document.createElement('div') : openLayer('<div class="body"><div class="card"><div class="big">読み込んでいます</div><p class="mu" id="ld" style="margin-top:.6rem">このまま少しお待ちください</p></div></div>');
  const tell = t => { const x = $('#ld', e); if (x) x.textContent = t; };
  let words = 0, progs = 0, dets = 0, ok = 0;
  const bad = [], pend = [];
  const putDet = async list => {
    const byW = new Map();
    const out = [];
    for (const x of list) {
      let id = `${x.deck}:${x.w}`;
      if (!S.by.has(id)) { if (!byW.size) S.words.forEach(w => byW.set(w.w, w.id)); id = byW.get(x.w) || id; }
      out.push({ id, d: x.d });
    }
    await DB.put('det', out); dets += out.length; tell('例文などを読み込み中…');
  };
  const sink = {
    async deck(id, list) {
      const old = S.decks.find(d => d.id === id);
      if (old && list.length < old.words.length) { // 一部だけのファイルで全体を消さない
        const m = new Map(old.words.map(w => [w.id, w])); list.forEach(w => m.set(w.id, w)); list = [...m.values()];
      }
      const d = { id, words: list };
      await DB.put('decks', [d]);
      S.decks = [...S.decks.filter(x => x.id !== id), d]; indexWords(); words += list.length; tell(`${id} を読み込み中…`);
    },
    async prog(list) { const put = L.mergeProg(S.prog, list); put.forEach(p => S.prog.set(p.id, p)); await DB.put('prog', put); progs += put.length; },
    async detail(list) { pend.push(...list); if (S.words.length && pend.length >= 200) await putDet(pend.splice(0)); },
    async gal(l) { await kv('gal', l); setGalaxies(l); },
    async gal2(l) { await DB.put('det', [{ id: '~gal', l }]); setGalaxies(hand); },
    async syl(l) { await kv('syl', l); L.setSyl(l); },
    async meta(m) { if (m.log) { for (const [k, v] of Object.entries(m.log)) S.log[k] = Math.max(S.log[k] || 0, v); await kv('log', S.log); } if (m.cfg) { S.cfg = { ...L.DEFAULT_CFG, ...m.cfg }; kv('cfg', S.cfg); } },
  };
  for (const f of files) {
    try { const n = await L.importFile(f, sink); if (n) ok++; else bad.push(f.name); } catch (err) { console.error(err); bad.push(f.name); }
  }
  try { if (pend.length) await putDet(pend.splice(0)); } catch (err) { console.error(err); bad.push('例文など（空き容量が足りないかもしれません）'); }
  if (dets) { S.detN = await DB.count('det'); detCache.clear(); await kv('detN', S.detN); }
  navigator.storage?.persist?.().catch(() => {});
  if (ok && !quiet) { S.sess = null; S.tab = 'home'; }
  if (quiet) return ok;
  const go = () => { while (stack.length > 1) stack.shift()(); back(); draw(); };
  if (auto && ok && !bad.length) { go(); return ok; }
  const msg = ok ? [words && '単語', dets && '例文など', progs && '学習の記録'].filter(Boolean).join('、') || '新しい内容はありませんでした' : '';
  $('.body', e).innerHTML = `<div class="card"><div class="big">${ok ? '読み込みました' : '読み込めませんでした'}</div><p class="mu" style="margin-top:.6rem">${esc(msg)}</p>${bad.length ? `<p class="tip">読めなかったもの：${esc(bad.join('、'))}\nVocabankの単語データ、Notionの書き出し（ZIP・CSV）、このアプリの記録ファイルが読めます。</p>` : ''}</div>`;
  e.insertAdjacentHTML('beforeend', `<div class="foot"><button class="cta">${ok ? 'はじめる' : 'もどる'}</button></div>`);
  $('.foot .cta', e).onclick = go;
  return ok;
}
async function exportProg() {
  const lines = [JSON.stringify({ vocabank: 1, kind: 'backup', at: today(), log: S.log, cfg: S.cfg }), ...[...S.prog.values()].map(p => JSON.stringify({ p }))];
  const d = new Date(), name = `vocabank-kiroku-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}.json`;
  const file = new File([lines.join('\n')], name, { type: 'application/json' });
  try {
    if (isIOS() && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file] });
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
    S.backup = today(); kv('backup', S.backup); toast('記録を書き出しました');
  } catch (e) { if (e.name !== 'AbortError') toast('書き出せませんでした'); }
}

// ---------- しぼりこみ（出すもの・単語一覧で共通）----------
const chip = (k, v, label, on) => `<button data-k="${k}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}</button>`;
const seg = (k, items, v) => `<div class="seg">${items.map(([x, l]) => `<button data-k="${k}" data-v="${x}" aria-pressed="${x === v}">${l}</button>`).join('')}</div>`;
function filterHTML(c) {
  const pos = [...new Set(S.words.flatMap(w => w.pos))], tp = {};
  S.words.forEach(w => w.tp.forEach(t => { const [a, b] = t.split('｜'); (tp[a] ||= new Map()).set(t, b || a); }));
  return `<h4>難易度</h4><div class="chips">${L.LEVELS.map((l, i) => chip('lv', i, `${l} ${L.LEVEL_NOTE[i]}`, c.lv.includes(i))).join('')}</div>
  <h4>場面（◎のものだけ）</h4><div class="chips">${FIT.map((l, i) => chip('sc', i, l, c.sc.includes(i))).join('')}</div>
  ${pos.length ? `<h4>品詞</h4><div class="chips">${pos.map(p => chip('pos', p, p, c.pos.includes(p))).join('')}</div>` : ''}
  <h4>地域</h4><div class="chips">${['グローバル共通', 'アメリカ英語', 'イギリス英語'].map((l, i) => chip('ar', i, l, c.ar.includes(i))).join('')}</div>
  <h4>スラング度</h4><div class="chips">${[1, 2, 3, 4, 5].map(i => chip('sl', i, '★'.repeat(i), c.sl.includes(i))).join('')}</div>
  ${Object.entries(tp).map(([a, m]) => `<h4>トピック：${esc(a)}</h4><div class="chips">${[...m].map(([t, l]) => chip('tp', t, l, c.tp.includes(t))).join('')}</div>`).join('')}`;
}
const NUM = new Set(['f', 'lv', 'sc', 'ar', 'sl']);
function toggle(c, b) {
  const k = b.dataset.k, v = NUM.has(k) ? +b.dataset.v : b.dataset.v;
  if (Array.isArray(c[k])) c[k] = c[k].includes(v) ? c[k].filter(x => x !== v) : [...c[k], v]; else c[k] = v;
}
const syncPressed = (root, c) => $$('[data-k]', root).forEach(b => { const k = b.dataset.k, v = NUM.has(k) ? +b.dataset.v : b.dataset.v; if (k in c) b.setAttribute('aria-pressed', Array.isArray(c[k]) ? c[k].includes(v) : c[k] === v); });
const extraOn = c => c.lv.length + c.sc.length + c.pos.length + c.ar.length + c.sl.length + c.tp.length;

function openCfg() {
  const c = { ...structuredClone(S.cfg), run: S.set.run };
  const e = openLayer(`<div class="body"><h2>モード</h2>
  <h4>すすめ方</h4><div class="chips">${Object.entries(L.SIZE).map(([k, x]) => `<button data-k="run" data-v="${k}" aria-pressed="${c.run === k}">${x.name}<small>${x.min ? `約${x.min}分` : '疲れたらやめる'}</small></button>`).join('')}</div>
  <h4>内容</h4>${seg('mode', [['mix', 'おまかせ'], ['review', '復習だけ'], ['new', '新しいだけ']], c.mode)}
  <h4>レベル（いくつでも。選ばなければ全部）</h4><div class="chips">${S.decks.map(d => chip('decks', d.id, d.id, c.decks.includes(d.id))).join('')}</div>
  <h4>先に出す、新しい単語の頻出度</h4><div class="chips">${[3, 2, 1, 0].map(i => chip('f', i, L.FREQ[i], c.f.includes(i))).join('')}</div>
  <details ${extraOn(c) ? 'open' : ''}><summary>もっとしぼる${I.down}</summary>${filterHTML(c)}<button class="cta b" data-clear style="margin-top:1.6rem">しぼりこみを全部はずす</button></details></div>
  <div class="foot"><p class="plan" id="cnt"></p><div class="row"><button class="cta b" data-back>もどる</button><button class="cta" data-ok>これにする</button></div></div>`);
  const count = () => { const p = L.pools(S.words, S.prog, c, today()); const n = c.mode === 'review' ? p.due.length : c.mode === 'new' ? p.fresh.length : p.due.length + p.fresh.length; $('#cnt', e).textContent = n ? '' : 'あてはまる単語がありません'; $('[data-ok]', e).disabled = !n; };
  count();
  e.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.k) { toggle(c, b); syncPressed(e, c); count(); }
    else if ('clear' in b.dataset) { Object.assign(c, { lv: [], sc: [], pos: [], ar: [], sl: [], tp: [] }); syncPressed(e, c); count(); }
    else if ('back' in b.dataset) back();
    else if ('ok' in b.dataset) { S.set.run = c.run; delete c.run; S.cfg = c; kv('set', S.set); kv('cfg', c); back(); draw(); }
  };
}

// ---------- 単語一覧 ----------
const LS = { q: '', st: -1, c: { ...structuredClone(L.DEFAULT_CFG), f: [] } };
let keys = null;
function drawList(e) {
  if (!keys || keys.n !== S.words.length) { keys = new Map(S.words.map(w => [w.id, [norm(w.w), norm(w.jp)]])); keys.n = S.words.length; }
  const c = LS.c;
  e.className = 'page list';
  e.innerHTML = `<div class="body"><div class="search">${I.find}<input type="search" enterkeyhint="search" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="英語・日本語でさがす" aria-label="単語をさがす" value="${esc(LS.q)}"></div>
  <div class="chips scroll"><button data-more aria-expanded="false">${I.pick}しぼる<small></small></button>${S.decks.map(d => chip('decks', d.id, d.id, c.decks.includes(d.id))).join('')}</div><div class="chips scroll" id="sts"></div>
  <div id="flt" hidden><h4>頻出度</h4><div class="chips">${[3, 2, 1, 0].map(i => chip('f', i, L.FREQ[i], c.f.includes(i))).join('')}</div>${filterHTML(c)}<button class="cta b" data-more style="margin:1.4rem 0">とじる</button></div><div id="rows"></div></div>
  ${tabbar()}`;
  const body = $('.body', e), rows = $('#rows', e);
  let hits = [], n = 0;
  const st = w => S.prog.get(w.id)?.s || 0;
  const mk = s => { const t = LS.q && norm(LS.q), x = esc(s); if (!t) return x; const i = norm(s).indexOf(t); return i < 0 || norm(s).length !== s.length ? x : `${esc(s.slice(0, i))}<mark>${esc(s.slice(i, i + t.length))}</mark>${esc(s.slice(i + t.length))}`; };
  const more = () => { rows.insertAdjacentHTML('beforeend', hits.slice(n, n + 60).map(w => `<div class="li"><i class="dot ${st(w) ? '' : 'z'}" style="--c:var(--c${st(w)})"></i><button data-w="${esc(w.id)}"><b class="en">${mk(w.w)}</b><span>${mk(w.jp.replace(/\n/g, ' '))}</span></button><button data-say="${esc(w.w)}" data-ar="${w.ar}" aria-label="発音を聞く">${I.speak}</button></div>`).join('')); n += 60; };
  const run = () => {
    if (!rows.isConnected) return; // 入力の直後に別の画面へ移ったとき
    const t = norm(LS.q.trim()), s0 = LS.st; hits = [];
    for (const w of S.words) { if (!L.matches(w, c)) continue; const k = keys.get(w.id); if (t && !k[0].includes(t) && !k[1].includes(t)) continue; if (s0 < 0 || s0 === st(w)) hits.push(w); }
    if (t) { const r = w => { const k = keys.get(w.id)[0]; return k === t ? 0 : k.startsWith(t) ? 1 : k.includes(t) ? 2 : 3; }; hits.sort((a, b) => r(a) - r(b) || L.newScore(b) - L.newScore(a)); } else hits.sort((a, b) => L.newScore(b) - L.newScore(a));
    $('#sts', e).innerHTML = L.STATUS.map((l, i) => `<button data-st="${i}" aria-pressed="${LS.st === i}">${l}</button>`).join('');
    const x = extraOn(c) + c.f.length; $('[data-more] small', e).textContent = x || '';
    rows.innerHTML = hits.length ? '' : '<p class="empty">見つかりませんでした</p>'; n = 0; more();
  };
  run();
  body.addEventListener('scroll', () => { if (n < hits.length && body.scrollTop + body.clientHeight > body.scrollHeight - 900) more(); }, { passive: true });
  let t;
  $('input', e).oninput = ev => { LS.q = ev.target.value; clearTimeout(t); t = setTimeout(run, 90); };
  $('input', e).onkeydown = ev => { if (ev.key === 'Enter') ev.target.blur(); };
  body.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.say) say(b.dataset.say, +b.dataset.ar);
    else if (b.dataset.w) { $('input', e).blur(); openWord(b.dataset.w, run); }
    else if ('more' in b.dataset) { const f = $('#flt', e); f.hidden = !f.hidden; $('[data-more]', e).setAttribute('aria-expanded', !f.hidden); body.scrollTop = 0; }
    else if (b.dataset.st) { LS.st = LS.st === +b.dataset.st ? -1 : +b.dataset.st; const sl = $('#sts', e).scrollLeft; run(); $('#sts', e).scrollLeft = sl; }
    else if (b.dataset.k) { toggle(c, b); syncPressed(e, c); run(); }
  };
}
/** o.at：はじめに開くページ、o.on：1ページ目の例文の番号、o.read：学習の途中から読むだけのとき（習得度のボタンは出さない） */
async function openWord(id, after, o = {}) {
  const w = word(id), d = await detail(id), p = S.prog.get(id), on = o.on ?? 0;
  const l = PAGES.filter(([k]) => k !== 'use' || d && (d.ex.length > 1 || d.coll.length || d.ex2?.length));
  const spk = `<button class="spk" data-say="${esc(w.w)}" data-ar="${w.ar}" aria-label="発音を聞く">${I.speak}</button>`;
  const head = `<div class="mini"><b class="en">${esc(w.w)}</b><span>${S.set.answer === 'en' ? '' : esc(L.brief(w))}</span>${spk}</div>`;
  const rate = o.read ? '' : `<div class="rt">${p ? `<p class="plan">${L.STATUS[p.s]}・${p.next <= today() ? '復習の時期です' : `${L.inDays(p.next - today())}に出ます`}</p>` : ''}${rateHTML()}</div>`;
  const e = openLayer(`<div class="pgs word-body">${l.map(([k, n]) => `<section class="pg" data-k="${k}" aria-label="${n}">${k === 'first' ? `<div class="pgb"><div class="wr"><h1 class="word" lang="en">${esc(w.w)}</h1>${spk}</div><div class="ans">${answerHTML(w, d, on)}</div></div>${rate}` : `${head}<div class="pgb pane"></div>`}</section>`).join('')}</div>
  <div class="pnav" role="tablist" aria-label="ページ"><button data-back>${I.back}もどる</button>${l.map(([k, n], i) => `<button role="tab" data-pg="${k}"><i>${i + 1}</i>${n}</button>`).join('')}</div>`, 'wp');
  const box = $('.pgs', e), pgs = $$('.pg', e), tabs = $$('[role=tab]', e); let cur = -1;
  const fillIn = () => pgs.forEach(g => { if (g.dataset.k !== 'first') $('.pgb', g).innerHTML = pageHTML(g.dataset.k, w, d, on); });
  const load = () => { if (waiting(d) && !d.ng) deep(id, d).then(() => { if (e.isConnected) fillIn(); }); };
  const mark = i => { if (i === cur) return; cur = i; tabs.forEach((b, j) => b.setAttribute('aria-selected', i === j)); pgs.forEach((g, j) => { g.inert = i !== j; }); load(); };
  const go = (i, how) => { i = Math.max(0, Math.min(pgs.length - 1, i)); mark(i); box.scrollTo({ left: pgs[i].offsetLeft, behavior: how || (matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth') }); };
  const to = k => go(l.findIndex(x => x[0] === k));
  fillIn(); fitWord($('.word', e)); go(Math.max(0, l.findIndex(x => x[0] === o.at)), 'instant');
  let still; box.addEventListener('scroll', () => { clearTimeout(still); still = setTimeout(() => mark(Math.round(box.scrollLeft / box.clientWidth)), 70); }, { passive: true }); // 指でめくったとき
  e.turn = n => go(cur + n);
  wireAnswer(e, w, to); $('[data-back]', e).onclick = back;
  wireRate($('.rate', e), s => { setRate(id, s); toast(`${L.STATUS[s]}・${L.inDays(L.INTERVAL[s])}に出ます`); back(); after?.(); });
  if (S.set.sound !== 'off' && !o.read) say(w.w, w.ar);
}

// ---------- ことばの銀河 ----------
let gal = [], galOf = new Map(), hand = [], allSky = false; // 教材の関連語から作った銀河を優先し、そこにない単語だけ hand（手で作った分）を使う。教材の分は多いので、はじめて銀河を開くときに読む
function setGalaxies(l) { gal = l.map(x => (x.a ? x : L.parseGalaxy(x))); hand = gal; allSky = false; galOf = L.galaxyIndex(gal); starId = null; }
async function wholeSky() { if (allSky) return; const l = (await DB.get('det', '~gal').catch(() => null))?.l; allSky = true; if (l) { gal = [...l.map(L.parseGalaxy), ...hand]; galOf = L.galaxyIndex(gal); } }
const galFor = t => { const x = galOf.get(L.starKey(t)); return x ? { g: gal[x.i], i: x.i, w: t } : null; };
let starId; // 星の単語 → 教材の単語
const findStar = t => {
  if (!starId) { starId = new Map(); for (const w of S.words) for (const k of [L.starKey(w.w), `~${L.looseKey(w.w)}`]) if (!starId.has(k) || S.prog.has(w.id)) starId.set(k, w.id); }
  const k = L.starKey(t), id = starId.get(k) || starId.get(`~${L.looseKey(t)}`) || (k.startsWith('be ') && starId.get(k.slice(3))); return id ? { id, known: S.prog.has(id) } : null; // つづりの小さなちがいは、同じ単語とみなす
};
/** 出会った単語が中心にある銀河から選ぶ（知っている単語を足がかりにすると覚えやすいため） */
function pickGalaxy(not = -1, seed = Math.random()) {
  const l = [...new Set([...S.prog.keys()].map(id => { const w = word(id), x = w && galOf.get(L.starKey(w.w)); return x && x.r < 2 ? x.i : -1; }))].filter(i => i >= 0 && i !== not);
  const i = l.length ? l[Math.floor(seed * l.length)] : Math.floor(seed * gal.length); return { g: gal[i], i, w: gal[i].a[0].w };
}
const galBtn = (w, d) => ((galFor(w.w) || d?.g) && !DEMO ? `<button class="tosky" data-gal="${esc(w.w)}"><i></i><span>似ている言葉・反対の言葉</span><b>銀河で見る</b></button>` : '');
async function openGalaxy(first) {
  if (!first) return;
  let m; try { [m] = await Promise.all([import('./galaxy.js'), wholeSky()]); } catch { toast('いまは開けませんでした。もう一度お試しください'); return; }
  first = galFor(first.w) || first; // 読み終わったら、教材から作った銀河のほうへ
  const e = openLayer('', 'gx');
  m.mount(e, { first, find: findStar, jump: galFor, next: i => pickGalaxy(i), say: t => { if (S.set.sound !== 'off') say(t, 0); }, fx, ex: async s => (s.deck ? (await detail(s.deck.id))?.ex.filter(e => e.sc && e.mk) || [] : (await starPage(s.w).catch(() => null))?.ex.filter(e => e.f).slice(0, 3)), open: s => (s.deck ? openWord(s.deck.id) : openStar(s)), close: back });
}
/** 単語帳に見出しのない星の言葉：教材の中に散らばっている説明と例文をまとめたもの（tools/stars.mjs）。一度読めば端末に残る。{jp, ex, from:[[単語のid, s似ている/a反対/d仲間, 説明]]} */
const sBusy = new Map();
async function starPage(t) {
  const k = L.starKey(t), f = L.starFile(k); if (DEMO || !S.key) return null;
  if (!sBusy.has(f)) sBusy.set(f, (async () => { const v = await packVer(), old = await DB.get('det', `~${f}`); if (old?.v === v) return old.l; const l = await grab(f); DB.put('det', [{ id: `~${f}`, v, l }]).catch(() => {}); return l; })().catch(e => { sBusy.delete(f); throw e; }));
  return (await sBusy.get(f))[k] || null;
}
function starHTML(s, d, ng) {
  const g = galFor(s.w), W = { w: s.w, ar: 0 }, jp = [s.j, ...(d?.jp || []).filter(j => !s.j.includes(j) && !j.includes(s.j))].slice(0, 3), [e1, ...ex] = d?.ex || [], side = g && [g.g.a, g.g.b].find(l => l.some(x => L.starKey(x.w) === L.starKey(s.w)));
  const card = ([id, , t]) => { const w = word(id), v = L.versus(w.w, s.w, t); return `<div class="vs"><button class="vw en" data-open="${esc(id)}">${esc(w.w)}</button><button class="to" data-open="${esc(id)}">ひらく</button><p class="vj">${esc(L.brief(w))}</p>${v.b ? `<p class="vb">${v.a ? `<b class="en">${esc(s.w)}</b> は ` : ''}${qt(v.b)}</p>` : ''}${v.a ? `<p class="sup"><b class="en">${esc(w.w)}</b> は ${qt(v.a)}</p>` : ''}${v.more ? `<p class="sup">${esc(v.more)}</p>` : ''}</div>`; };
  const part = (h, k) => { const l = (d?.from || []).filter(x => x[1] === k && word(x[0])); return l.length ? sec(h, l.slice(0, 3).map(card).join('')) + (l.length > 3 ? sec(`ほかの${h.replace('とのちがい', '')}`, l.slice(3).map(card).join(''), 1) : '') : ''; };
  return `<div class="wr"><h1 class="word" lang="en">${esc(s.w)}</h1><button class="spk" data-say="${esc(s.w)}" data-ar="0" aria-label="発音を聞く">${I.speak}</button></div>
  <div class="mean">${jp.map((j, i) => `<div class="sense${jp.length > 1 ? '' : ' one'}">${jp.length > 1 ? `<i>${i + 1}</i>` : ''}<div><b><span class="ja">${phrase(j)}</span></b></div></div>`).join('')}</div>
  ${e1 ? `<div class="ex1">${sayBtn(e1.en, W, exHTML(e1, W) + I.speak, 's en')}<div class="j">${esc(e1.ja)}</div></div>` : ''}${ng ? `<p class="wait">${esc(ng)}</p>` : ''}
  ${part('似ている言葉とのちがい', 's')}${part('反対の言葉', 'a')}${part('仲間の言葉', 'd')}${ex.length ? sec('ほかの例文', ex.map(e => exItem(e, W)).join('')) : ''}
  ${!d?.from?.length && side ? sec('意味の近い言葉', side.filter(x => L.starKey(x.w) !== L.starKey(s.w)).map(x => sayBtn(x.w, W, `<div><b class="en">${esc(x.w)}</b><span>${esc(x.j)}</span></div>${I.speak}`, 'pr')).join('')) : ''}${sec('本物の使われ方を見る', links(W))}`;
}
/** 星の言葉のページ（1枚）。単語帳の単語ではないので、習得度のボタンは出さない */
async function openStar(s) {
  const e = openLayer(`<div class="word-body pgb pane st"></div><div class="pnav"><button data-back>${I.back}もどる</button></div>`, 'wp'), body = $('.st', e), put = (d, ng) => { if (!e.isConnected) return; body.innerHTML = starHTML(s, d, ng); fitWord($('.word', e)); };
  wireAnswer(body, s); $('[data-back]', e).onclick = back; if (S.set.sound !== 'off') say(s.w, 0);
  put(null, S.key ? '読み込んでいます' : ''); await starPage(s.w).then(d => put(d), () => put(null, 'くわしい説明は、電波のある所でもう一度開くと出ます'));
}

// ---------- 設定 ----------
function drawSettings(e) {
  const v = S.set;
  const ago = S.backup ? today() - S.backup : null;
  e.className = 'page';
  e.innerHTML = `<header class="hd">設定</header><div class="body">
  <h4>画面の色（自動は端末の設定どおり）</h4>${seg('theme', [['auto', '自動'], ['light', 'ライト'], ['dark', 'ダーク']], v.theme)}
  <h4>文字の大きさ</h4>${seg('size', [['m', '標準'], ['l', '大きい']], v.size)}
  <h4>思い出し方</h4>${seg('form', [['mix', '組み立て＋めくる'], ['flip', 'めくるだけ']], v.form)}
  <h4>効果音</h4>${seg('fx', [['on', '鳴らす'], ['off', '鳴らさない']], v.fx)}
  <h4>発音を自動で流す</h4>${seg('sound', [['ans', '答えのとき'], ['ask', '問題でも'], ['off', '流さない']], v.sound)}
  <h4>答えの出し方</h4>${seg('answer', [['both', '日本語も出す'], ['en', 'まず英語だけ']], v.answer)}
  <h4>単語データ</h4>${S.decks.map(d => `<div class="set"><b class="en">${esc(d.id)}</b><span>入っています</span></div>`).join('')}${S.key || DEMO ? '' : '<button class="cta b" data-a="key">合言葉で自動にする</button>'}<button class="cta b" data-a="in">ファイルを読み込む</button>
  <h4>学習の記録</h4><p class="tip" style="margin:0 0 .6rem">記録はこの端末の中だけにあります。機種変更や故障に備えて、ときどき書き出してください。戻すときは、上の「ファイルを読み込む」で選びます。</p><div class="set">最後に書き出した日<span>${ago === null ? 'まだありません' : ago === 0 ? 'きょう' : `${ago}日前`}</span></div><button class="cta b" data-a="out">記録を書き出す</button></div>${tabbar()}`;
  $('.body', e).onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.k) { v[b.dataset.k] = b.dataset.v; kv('set', v); applySet(); syncPressed(e, v); if (b.dataset.k === 'fx') fx('ok'); }
    else if (b.dataset.a === 'in') pickFiles(); else if (b.dataset.a === 'key') { const t = prompt('合言葉を入れてください'); if (t) checkPack().then(() => (pack.ver ? unlock(t) : toast('いまは取り込めません。電波のよい所でお試しください'))); } else if (b.dataset.a === 'out') exportProg();
  };
}

// ---------- キーボード（Chromebook）----------
addEventListener('keydown', e => {
  if (e.target.matches('input') || e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Escape') { if (stack.length) back(); return; }
  const pg = $$('.layer').pop(); if (pg?.turn && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); pg.turn(e.key === 'ArrowRight' ? 1 : -1); }
  if ($('.layer') || e.repeat || !S.words.length) return;
  const go = e.key === ' ' || e.key === 'Enter'; if (S.fin && !go) return;
  if (S.sp && !S.sp.end) { const y = go || e.key === 'ArrowRight' || e.key === '2', nn = e.key === 'ArrowLeft' || e.key === '1'; if (y || nn) { e.preventDefault(); spTap(S.sp.cur.miss ? false : y); } else if (e.key === 'z') spUndo(); return; }
  const x = S.on && S.sess?.st === 'play' ? step() : null, v = S.v;
  if (go) { // スペースかEnterで、いちばん大きいボタンを押す
    const b = $('#focus .play, #focus .thumb .cta:not(.t):not(.b), #focus .two [data-a=yes]');
    if (b && !document.activeElement?.matches('button')) { e.preventDefault(); if (!b.disabled) b.click(); }
  } else if (x?.k === 'tile' && v && !v.done) { if (e.key === '?' || e.key === 'h') hint(); else if (/^[1-9]$/.test(e.key)) $(`.keys [data-n="${e.key - 1}"]:not(:disabled)`)?.click(); }
  else if (v?.shown && (e.key === '1' || e.key === '2')) self(e.key === '2');
  else if (e.key === 'z') undo();
  else if (e.key === 's' && x?.id) { const w = word(x.id); if (x.k !== 'tile' && x.k !== 'ja' || v?.done || v?.shown) say(w.w, w.ar); }
});

// ---------- アプリの入れ替え ----------
const app = { reg: null, at: 0, stale: false, t: 0 };
/** 新しい版が届いていたら入れ替える。学習中・ページを開いているときは待って、ホームなどに戻ったときに（draw から呼ぶ。記録を書き終えるまで少し待つ） */
function swapApp(ms = 1200) { if (!app.stale) return; clearTimeout(app.t); app.t = setTimeout(() => { if (!S.on && !stack.length && S.tab === 'home' && S.words.length) location.reload(); }, ms); }
/** iPhone のホーム画面のアプリは、開き直しても前の画面の続きになり、新しい版を見に行かない。戻ってきたときに、自分で見に行く */
function checkApp() { if (app.reg && Date.now() - app.at > 6e4) { app.at = Date.now(); app.reg.update().catch(() => {}); } swapApp(); }

// ---------- 起動 ----------
async function boot() {
  if (!DEMO) await DB.open();
  const [k, decks, prog] = await Promise.all([DB.all('kv'), DB.all('decks'), DB.all('prog')]);
  const g = Object.fromEntries(k.map(x => [x.id, x.v]));
  Object.assign(S.set, g.set); S.cfg = { ...L.DEFAULT_CFG, ...g.cfg }; S.log = g.log || {}; S.detN = g.detN || 0; S.backup = g.backup || 0; S.key = !!g.key; S.skip = g.skip || {};
  S.decks = decks; indexWords(); L.setSyl(g.syl);
  S.prog = new Map(prog.map(p => [p.id, p])); setGalaxies(g.gal || []);
  applySet();
  if (linkKey()) $('link[rel=manifest]')?.remove(); // 合言葉つきのまま、ホーム画面に追加できるようにする
  if (DEMO) await L.importFile(new Blob([window.__DEMO__]), { deck: (id, w) => { S.decks.push({ id, words: w }); }, prog: l => l.forEach(p => S.prog.set(p.id, p)), detail: async l => { const o = l.map(x => ({ id: `${x.deck}:${x.w}`, d: x.d })); await DB.put('det', o); S.detN += o.length; } }).then(indexWords);
  if (g.sess?.v === 3) S.sess = { ...g.sess, key: g.sess.key ?? runKey() };
  if (!DEMO && !S.words.length) await checkPack();
  await draw();
  if (!DEMO && S.words.length) refreshPack(g.key, g.packVer);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !DEMO) {
    let had = navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) { app.stale = true; swapApp(0); } had = true; });
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => { app.reg = r; app.at = Date.now(); }).catch(() => {});
  }
}
boot();
