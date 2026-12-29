import * as L from './lib.js';

// ---------- 小道具 ----------
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;
const I = {
  speak: svg('<path d="M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>'),
  undo: svg('<path d="M8 5L4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3"/>'), x: svg('<path d="M6 6l12 12M18 6L6 18"/>'),
  find: svg('<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>'), pick: svg('<path d="M4 6h16M7 12h10M10 18h4"/>'),
  gear: svg('<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>'),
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
  set: { theme: 'auto', size: 'm', sound: 'ans', answer: 'both', tab: 'ex', play: 'quiz', fx: 'on' }, cfg: { ...L.DEFAULT_CFG }, log: {}, backup: 0,
  sess: null, qz: null, pick: null, shown: false, on: false, lockUntil: 0, open: false,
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
function indexWords() {
  S.words = S.decks.flatMap(d => d.words);
  S.by = new Map(S.words.map(w => [w.id, w]));
}

// ---------- 発音（端末の読み上げ）----------
let voices = [];
const loadVoices = () => { voices = window.speechSynthesis?.getVoices() || []; };
if (window.speechSynthesis) { loadVoices(); speechSynthesis.addEventListener?.('voiceschanged', loadVoices); }
function say(text, area) {
  const ss = window.speechSynthesis;
  if (!ss) return;
  ss.cancel();
  const u = new SpeechSynthesisUtterance(text.replace(/\bsth\b/gi, 'something').replace(/\bsb\b/gi, 'somebody').replace(/[（(][^）)]*[ぁ-んァ-ン一-龥][^）)]*[）)]/g, ''));
  u.lang = area === 2 ? 'en-GB' : 'en-US';
  const cand = voices.filter(v => v.lang.replace('_', '-') === u.lang);
  const v = cand.find(v => /premium|enhanced|natural/i.test(v.name + v.voiceURI)) || cand.find(v => /Samantha|Ava|Daniel|Google/.test(v.name));
  if (v) u.voice = v;
  u.rate = 0.95;
  ss.speak(u);
}

// ---------- 効果音（音声ファイルは使わず、その場で鳴らす）----------
let ac;
function fx(kind, n = 1) {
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
    if (kind === 'ok') { const k = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24][Math.min(n - 1, 10)]; note(hz(k), 0, 0.16, 0.15); note(hz(k + 7), 0.07, 0.3, 0.12); } // 連続するほど高くなる
    else if (kind === 'no') note(196, 0, 0.22, 0.1, 'sine');
    else [0, 4, 7, 12].forEach((k, i) => note(hz(k), i * 0.09, 0.42, 0.12));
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
  if (S.on) keepAwake(true);
  else if (S.words.length && S.sess?.day !== today()) { newSession(); draw(); } // 日付が変わったら、きょうの分を作り直す
});

// ---------- 出題 ----------
function newSession() {
  S.sess = { day: today(), q: L.buildSession(S.words, S.prog, S.cfg, today()), i: 0, res: [], mode: 'main' };
  S.shown = false; saveSess();
}
const cur = () => word(S.sess?.q[S.sess.i]);
const finished = () => S.sess && S.sess.q.length > 0 && S.sess.i >= S.sess.q.length;

function start() { if (S.on) return; S.on = true; keepAwake(true); pushBack(pause); }
function pause() { S.on = false; S.shown = false; S.pick = null; S.qz = null; S.open = false; keepAwake(false); speechSynthesis?.cancel?.(); draw(); }

const quizOn = () => S.set.play !== 'card';
/** クイズに答える。i=-1 は「わからない」 */
function choose(i) {
  const z = S.qz, w = cur(), ss = S.sess;
  if (S.shown || !w || z?.id !== w.id || performance.now() < S.lockUntil) return;
  const live = S.on, ms = performance.now() - z.t0, o = z.opts[i], ok = !!o?.ok, prev = S.prog.get(w.id);
  // 出す日を自動で決める：早く正解=瞬発クリア以上、考えて正解=インプット済、まちがい=インプット中。はじめての単語は、まぐれもあるので控えめに
  const sug = !ok ? 1 : !prev ? 2 : !live || ms < (z.type === 'fill' ? 9000 : 5500) ? Math.max(3, prev.s) : 2;
  start();
  S.pick = { ok, sug, n: prev ? 0 : 1, o: ok ? null : o, c: ok ? L.combo(ss.res) + 1 : 0 };
  S.shown = true; S.lockUntil = performance.now() + 280;
  fx(ok ? 'ok' : 'no', S.pick.c);
  if (S.set.sound === 'ans') say(w.w, w.ar);
  draw();
  if (S.pick.c && S.pick.c % 5 === 0) burst();
}
function reveal() {
  if (S.shown || !cur()) return;
  start(); S.shown = true; S.lockUntil = performance.now() + 280; // 連打で評価まで押してしまうのを防ぐ
  if (S.set.sound === 'ans') say(cur().w, cur().ar);
  draw();
}
function setRate(id, s) {
  const prev = S.prog.get(id) || null, p = L.rated(id, s, today());
  S.prog.set(id, p); save('prog', [p]);
  return prev;
}
function rate(s) {
  const w = cur();
  if (!w || !S.shown || performance.now() < S.lockUntil) return;
  const ss = S.sess, mark = { ok: S.pick ? S.pick.ok : s > 1, n: S.pick ? S.pick.n : S.prog.has(w.id) ? 0 : 1 };
  S.pick = null;
  if (ss.mode === 'retry') { // もう一度：予定日は変えず、覚えるまで回す
    if (s === 1) ss.q.push(w.id);
    ss.res.push({ id: w.id, s, retry: 1, ...mark });
  } else {
    ss.res.push({ id: w.id, s, prev: setRate(w.id, s), ...mark });
    S.log[today()] = (S.log[today()] || 0) + 1; kv('log', S.log);
  }
  ss.i++; S.shown = false; S.open = false; saveSess();
  if (finished()) { keepAwake(false); speechSynthesis?.cancel?.(); fx('end'); if (S.on) back(); else draw(); burst(); return; }
  if (S.set.sound === 'ask' && !quizOn()) say(cur().w, cur().ar);
  draw();
}
function undo() {
  const ss = S.sess, r = ss?.res.pop();
  if (!r) return;
  if (r.retry) { if (r.s === 1) ss.q.pop(); }
  else {
    if (r.prev) { S.prog.set(r.id, r.prev); save('prog', [r.prev]); } else { S.prog.delete(r.id); DB.del('prog', r.id); }
    S.log[today()] = Math.max(0, (S.log[today()] || 1) - 1); kv('log', S.log);
  }
  ss.i--; saveSess(); start(); S.pick = null; S.shown = true; S.lockUntil = performance.now() + 280; draw();
}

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
const blankHTML = e => esc(e.mk).replace(/\[([^\]]+)\]/g, '<span class="blank" aria-label="空欄"></span>');
function meaningHTML(w) {
  return L.senses(w).map((b, k, all) => {
    const one = b.items.length === 1;
    return `${all.length > 1 && b.pos ? `<div class="pos">${esc(b.pos)}</div>` : ''}${b.items.map((x, i) => `<div class="sense ${one ? 'one' : ''} ${x.jp.length > 42 ? 'long' : ''}">${one ? '' : `<i>${i + 1}</i>`}<div><b><span class="ja">${phrase(x.jp)}</span></b>${x.en ? `<div class="en" lang="en">${esc(x.en)}</div>` : ''}</div></div>`).join('')}${b.en.length ? `<div class="enall en" lang="en">${b.en.map(esc).join('<br>')}</div>` : ''}`;
  }).join('');
}
const sayBtn = (t, w, inner, cls) => `<button class="${cls}" data-say="${esc(t)}" data-ar="${w.ar}">${inner}</button>`;
function answerHTML(w, d) {
  const s = L.senses(w), pos = s.length === 1 ? s[0].pos || w.pos.join('・') : '';
  const e = d?.ex[0];
  const sub = pos || d?.ipa || w.ar;
  return `<div class="sub ${sub ? '' : 'no'}">${pos ? `<span>${esc(pos)}</span>` : ''}${d?.ipa ? `<span>${esc(d.ipa)}</span>` : ''}${w.ar ? `<span>${['', 'アメリカ英語', 'イギリス英語'][w.ar]}</span>` : ''}</div>
  <div class="mean ${S.set.answer === 'en' ? 'hideja' : ''}">${meaningHTML(w)}</div>
  ${e ? `<div class="ex1">${sayBtn(e.en, w, exHTML(e, w) + I.speak, 's en')}<div class="j">${esc(e.ja)}</div></div>` : ''}
  ${w.core || w.emo ? `<div class="core">${esc(w.core)}${w.emo ? `<span class="emo">${esc(w.emo)}</span>` : ''}</div>` : ''}
  <button class="more" aria-expanded="${S.open}">くわしく${I.down}</button><div class="det"></div>`;
}
const q = encodeURIComponent;
const MARK = ['×', '△', '○', '◎'], FIT = ['フォーマル', 'カジュアル', '日常会話', 'ビジネス', 'アカデミック'];
const TABS = [['ex', '例文'], ['coll', '連語'], ['rel', '関連語'], ['feel', '感覚'], ['info', '語源・情報']];
const links = w => `<div class="links"><a target="_blank" rel="noopener noreferrer" href="https://www.google.co.jp/search?q=${q(w.w)}&hl=en&tbm=isch">画像</a><a target="_blank" rel="noopener noreferrer" href="https://youglish.com/pronounce/${q(w.w)}/english?">YouGlish</a><a target="_blank" rel="noopener noreferrer" href="https://www.playphrase.me/#/search?q=${q(w.w)}">洋画</a><a target="_blank" rel="noopener noreferrer" href="https://dictionary.reverso.net/english-definition/${q(w.w)}#translation=japanese">辞書</a></div>`;
function pane(tab, w, d) {
  if (tab === 'ex') return d.ex.map(e => `<div class="it">${sayBtn(e.en, w, exHTML(e, w) + I.speak, 's en')}<div class="j">${esc(e.ja)}</div>${e.k ? `<div class="kata"><i>型</i><b class="en">${esc(e.k)}</b><span>${esc(e.kj)}</span></div>` : ''}${e.tips.map(t => `<p class="tip">${esc(t)}</p>`).join('')}</div>`).join('');
  if (tab === 'coll') return d.coll.map(([a, b]) => sayBtn(a, w, `<div><b class="en">${hl(a, w.w)}</b><span>${esc(b)}</span></div>${I.speak}`, 'pr')).join('') + `<h3>本物の使われ方を見る</h3>${links(w)}`;
  if (tab === 'rel') return [['似ている言葉', d.syn], ['反対の言葉', d.ant], ['仲間の言葉', d.der]].filter(x => x[1].length).map(([h, l]) => `<h3>${h}</h3>${l.map(([a, b, t]) => `<div class="it">${sayBtn(a, w, `<b>${esc(a)}</b>　${esc(b)}${I.speak}`, 's en')}<p class="tip">${esc(t)}</p></div>`).join('')}`).join('');
  if (tab === 'feel') return `${d.core ? `<h3>コアイメージ</h3><p class="tip">${esc(d.core)}</p>` : ''}${d.tree.map(t => `<div class="it"><b>${esc(t.t)}</b><p class="tip">${esc(t.n)}</p>${t.e ? `<div class="en">${esc(t.e)}</div>` : ''}</div>`).join('')}${[['話すとき', d.speak], ['聞くとき', d.hear]].filter(x => x[1].length).map(([h, l]) => `<h3>${h}</h3>${l.map(t => `<p class="tip">${esc(t)}</p>`).join('')}`).join('')}${d.scene.length ? `<h3>使う場面</h3>${d.scene.map(([a, b]) => `<div class="it"><b>${esc(a)}</b><p class="tip">${esc(b)}</p></div>`).join('')}` : ''}`;
  const n = d?.note || {}, row = (k, v, note) => (v ? `<div class="kv"><span>${k}</span><div>${esc(v)}${note ? `<p class="tip">${esc(note)}</p>` : ''}</div></div>` : '');
  return `${d?.etym ? `<h3>語源</h3><p class="tip">${esc(d.etym)}</p>` : ''}<div class="fit">${w.sc.map((v, i) => `<div><b>${MARK[v]}</b>${FIT[i]}</div>`).join('')}</div>${links(w)}
  ${row('頻出度', L.FREQ[w.f], n.freq)}${row('難易度', `${L.LEVELS[w.lv]}（${L.LEVEL_NOTE[w.lv]}）`, n.level)}${row('スラング度', '★'.repeat(w.sl) + '☆'.repeat(5 - w.sl), n.slang)}${row('トピック', w.tp.join('　'))}${row('地域', ['グローバル共通', 'アメリカ英語', 'イギリス英語'][w.ar], n.area)}${row('カジュアル', n['カジュアル'])}${row('フォーマル', n['フォーマル'])}`;
}
function drawDetail(root, w, d) {
  const box = $('.det', root), m = $('.more', root);
  m.setAttribute('aria-expanded', S.open);
  if (!S.open) { box.innerHTML = ''; m.innerHTML = `くわしく${I.down}`; return; }
  m.innerHTML = 'とじる';
  const has = { ex: d?.ex.length > 1 || d?.ex[0]?.k, coll: d?.coll.length, rel: d && d.syn.length + d.ant.length + d.der.length, feel: d && d.speak.length + d.hear.length + d.scene.length + d.tree.length, info: 1 };
  const tabs = TABS.filter(([k]) => has[k]);
  const t = has[S.set.tab] ? S.set.tab : tabs[0][0];
  box.innerHTML = `${tabs.length > 1 ? `<div class="tabs" role="tablist">${tabs.map(([k, n]) => `<button role="tab" data-tab="${k}" aria-selected="${k === t}">${n}</button>`).join('')}</div>` : ''}<div class="pane">${pane(t, w, d)}</div>`;
}
/** 答えの中のボタン（発音・くわしく・タブ・日本語を見る） */
function wireAnswer(root, w, d) {
  root.onclick = e => {
    const b = e.target.closest('button');
    if (e.target.closest('.hideja')) { $('.mean', root).classList.remove('hideja'); return; }
    if (!b) return;
    if (b.dataset.say) say(b.dataset.say, +b.dataset.ar);
    else if (b.classList.contains('more')) { S.open = !S.open; drawDetail(root, w, d); if (S.open) b.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    else if (b.dataset.tab) { S.set.tab = b.dataset.tab; kv('set', S.set); drawDetail(root, w, d); $('.more', root).scrollIntoView({ block: 'start' }); }
  };
  if (S.open) drawDetail(root, w, d);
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
const retryHTML = () => '<div class="rate two"><button data-s="1" style="--c:var(--c1)"><span>もう一度</span></button><button data-s="4" style="--c:var(--c2)"><span>覚えた</span></button></div>';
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

// ---------- 集中画面 ----------
function fitWord(h) { // 長い表現は、3行に収まるまで少しずつ小さく
  let r = h.textContent.length > 34 ? 2.4 : h.textContent.length > 20 ? 2.9 : 3.5;
  for (; r > 1.6; r -= 0.2) { h.style.fontSize = `${r}rem`; if (h.scrollWidth <= h.clientWidth + 1 && h.clientHeight <= parseFloat(getComputedStyle(h).fontSize) * 1.12 * 3 + 4) break; }
}
let drawN = 0;
async function draw() {
  const F = $('#focus'), my = ++drawN;
  if (!S.words.length) return drawSetup(F);
  if (finished()) return drawDone(F);
  const w = cur();
  if (!w) return drawEmpty(F);
  const ss = S.sess, shown = S.shown, qz = quizOn(), pk = shown && S.pick;
  const d = shown || qz ? await detail(w.id) : null;
  if (my !== drawN) return;
  if (qz && !shown && (S.qz?.id !== w.id || S.qz.i !== ss.i)) S.qz = { ...L.makeQuiz(w, S.words, d?.ex[0]), i: ss.i, t0: performance.now(), ex: d?.ex[0] };
  const nRev = ss.q.filter(i => S.prog.has(i)).length;
  F.className = shown ? 'a' : 'q';
  F.innerHTML = `<div class="top">${S.on ? `<div class="line">${lineHTML(ss)}</div><button class="x" aria-label="中断する">${I.x}</button>` : ''}</div>
  <div class="stage"><div class="card">${qz && !shown ? askHTML(w) : `<h1 class="word" lang="en">${esc(w.w)}</h1>`}${shown ? `<div class="ans">${answerHTML(w, d)}</div>` : ''}</div></div>
  <div class="thumb">${pk ? resultHTML(ss, pk) : shown ? (ss.mode === 'retry' ? retryHTML() : rateHTML()) : `
    ${S.on ? '' : weekHTML()}${S.on ? '' : `<div class="plan"><b>${ss.i ? `つづきから　あと${ss.q.length - ss.i}語` : `きょうの${ss.q.length}語`}</b>${ss.i ? '' : `復習 ${nRev}　新しい単語 ${ss.q.length - nRev}`}</div>`}
    ${qz ? optsHTML(S.qz) : ''}<div class="corner">${ss.res.length ? `<button data-a="undo" aria-label="ひとつ前に戻す">${I.undo}</button>` : '<span></span>'}<button class="hint" data-a="show">${qz ? 'わからない' : 'タップで答え'}</button>${qz && S.qz.type !== 'mean' ? '<span></span>' : `<button data-a="say" aria-label="発音を聞く">${I.speak}</button>`}</div>
    ${S.on ? '' : dockHTML()}`}</div>`;
  if ($('.word', F)) fitWord($('.word', F));
  $('.x', F)?.addEventListener('click', e => { e.stopPropagation(); back(); });
  if (shown) { wireAnswer($('.card', F), w, d); wireRate($('.rate', F), rate); if (pk) $('.thumb', F).onclick = e => { const b = e.target.closest('button'); if (b) rate(+b.dataset.r); }; } else if (qz) {
    $('.thumb', F).onclick = e => { const b = e.target.closest('button'), a = b?.dataset.a; if (b?.dataset.o) choose(+b.dataset.o); else if (a === 'undo') undo(); else if (a === 'say') say(w.w, w.ar); else if (a === 'show') choose(-1); else if (a) openDock(a); };
    detail(ss.q[ss.i + 1]);
  } else {
    $('.stage', F).onclick = reveal;
    $('.thumb', F).onclick = e => { const a = e.target.closest('button')?.dataset.a; if (a === 'undo') undo(); else if (a === 'say') say(w.w, w.ar); else if (a === 'show' || !a) reveal(); else openDock(a); };
    detail(w.id); // 先に読んでおき、答えを一瞬で出す
  }
}
// クイズの部品
const askHTML = w => {
  const z = S.qz;
  if (z.type === 'fill') return `<p class="sent en" lang="en">${blankHTML(z.ex)}</p><p class="ja2">${esc(z.ex.ja)}</p>`;
  if (z.type === 'word') return `<p class="jpq">${phrase(L.brief(w))}</p><p class="ja2">英語では？</p>`;
  return `<h1 class="word" lang="en">${esc(w.w)}</h1>`;
};
const optsHTML = z => `<div class="opts">${z.opts.map((o, i) => `<button data-o="${i}" class="${z.type === 'mean' ? '' : 'en'}">${esc(z.type === 'mean' ? o.jp : o.w)}</button>`).join('')}</div>`;
const lineHTML = ss => (ss.mode === 'retry' ? `<i class="bar1" style="transform:scaleX(${ss.i / ss.q.length})"></i>` : ss.q.map((_, i) => { const r = ss.res[i]; return `<i class="${r ? (r.ok ? 'g' : r.n ? 'n' : 'b') : S.pick && i === ss.i ? (S.pick.ok ? 'g new' : S.pick.n ? 'n new' : 'b new') : ''}"></i>`; }).join(''));
function resultHTML(ss, p) {
  const head = p.ok ? `<b>正解</b>${p.c > 1 ? `<em>${p.c}連続</em>` : ''}` : p.n ? '<b>はじめての単語</b>' : p.o ? '<b>おしい</b>' : '<b>つぎは分かる</b>';
  const note = p.o ? `<span>選んだのは ${esc(p.o.w)}＝${esc(p.o.jp)}</span>` : p.ok && p.n ? '<span>はじめての単語なのに！</span>' : '';
  return `<div class="res ${p.ok ? 'ok' : p.n ? 'nw' : 'ng'}">${head}${note}</div>
  ${ss.mode === 'retry' ? '' : `<div class="mini" role="group" aria-label="つぎに出す日">${[1, 2, 3, 4].map(k => `<button data-r="${k}" aria-pressed="${k === p.sug}" aria-label="${L.STATUS[k]}・${L.inDays(L.INTERVAL[k])}" style="--c:var(--c${k})">${L.inDays(L.INTERVAL[k])}</button>`).join('')}</div>`}
  <button class="cta go ${p.ok ? 'ok' : ''}" data-r="${p.sug}">つぎへ</button>`;
}
function weekHTML() { // 続いている日数と、この7日間
  const t = today(), n = L.streak(S.log, t);
  if (!n) return '';
  return `<div class="week"><b>${n}日連続</b>${[6, 5, 4, 3, 2, 1, 0].map(k => `<i class="${S.log[t - k] ? 'on' : ''} ${k ? '' : 'now'}"></i>`).join('')}</div>`;
}
const dockHTML = () => `<div class="dock"><button data-a="list">${I.find}単語一覧</button><button data-a="cfg">${I.pick}出すもの</button><button data-a="set">${I.gear}設定</button></div>`;
const openDock = a => (a === 'list' ? openList() : a === 'cfg' ? openCfg() : openSettings());

function drawEmpty(F) {
  const next = [...S.prog.values()].filter(p => p.next > today() && word(p.id)).sort((a, b) => a.next - b.next)[0];
  F.className = 'done';
  F.innerHTML = `<div class="stage"><div class="card"><div class="big">いま出す単語は<br>ありません</div><p class="mu" style="margin-top:.8rem">${S.cfg.mode === 'review' && next ? `次の復習は${L.inDays(next.next - today())}です。` : '「出すもの」で条件をゆるめると出てきます。'}</p></div></div><div class="thumb"><button class="cta" data-a="cfg">出すものを変える</button>${dockHTML()}</div>`;
  $('.thumb', F).onclick = e => { const a = e.target.closest('button')?.dataset.a; if (a) openDock(a); };
}
function drawDone(F) {
  const ss = S.sess, main = ss.res.filter(r => !r.retry), n = s => main.filter(r => r.s === s).length;
  const miss = ss.mode === 'main' ? [...new Set(main.filter(r => r.s === 1).map(r => r.id))] : [];
  F.className = 'done';
  const up = main.filter(r => r.s > 1 && r.s > (r.prev?.s || 0)), oks = main.filter(r => r.ok).length;
  const now = S.prog.size, was = now - main.filter(r => !r.prev).length, goal = Math.ceil((now + 1) / 50) * 50, pct = v => Math.max(0, (v - goal + 50) / 50 * 100);
  if (quizOn() && main.length) F.innerHTML = `<div class="stage"><div class="card"><div class="big">${main.length}語クリア</div>
  <div class="score"><div><b>${oks}</b><small>正解</small></div><div><b>${L.bestCombo(main)}</b><small>最高の連続</small></div><div><b>${up.length}</b><small>レベルアップ</small></div></div>
  ${up.length ? `<div class="ups">${up.slice(0, 6).map(r => `<span class="en" style="--c:var(--c${r.s})">${esc(word(r.id)?.w)}</span>`).join('')}${up.length > 6 ? `<small>ほか${up.length - 6}語</small>` : ''}</div>` : ''}
  <div class="goal"><p><b>学んだ単語 ${now.toLocaleString()}</b><span>${goal.toLocaleString()}まであと${goal - now}</span></p><div><i style="--a:${pct(was)}%;--b:${pct(now)}%"></i></div></div>${weekHTML()}</div></div>`;
  else F.innerHTML = `<div class="stage"><div class="card"><div class="big">${ss.mode === 'retry' ? '全部、覚えました' : `${main.length}語、おわり`}</div><p class="mu">${ss.mode === 'retry' ? '明日、もう一度出して確かめます' : '忘れかけたころに、また出します'}</p>
  ${main.length ? `<div class="cols">${[1, 2, 3, 4].map(s => `<div style="--c:var(--c${s})"><b>${n(s)}</b>${L.inDays(L.INTERVAL[s])}<small>${L.STATUS[s]}</small></div>`).join('')}</div>` : ''}<p class="mu">きょうは合計 ${S.log[today()] || 0}語</p></div></div>`;
  F.innerHTML += `<div class="thumb">${miss.length ? `<button class="cta" data-a="retry">分からなかった${miss.length}語をもう一度</button><button class="cta b" data-a="next">つぎの${S.cfg.n}語</button>` : `<button class="cta" data-a="next">つぎの${S.cfg.n}語</button>`}${ss.res.length ? '<button class="cta t" data-a="undo">最後の1語を選び直す</button>' : ''}${dockHTML()}</div>`;
  $('.thumb', F).onclick = e => {
    const a = e.target.closest('button')?.dataset.a;
    if (a === 'undo') undo();
    else if (a === 'next') { newSession(); if (cur()) { start(); if (S.set.sound === 'ask' && !quizOn()) say(cur().w, cur().ar); } draw(); }
    else if (a === 'retry') { ss.mode = 'retry'; ss.q = miss; ss.i = 0; ss.res = ss.res.filter(r => !r.retry).map(r => ({ id: r.id, s: r.s, retry: 0, prev: r.prev })); S.sess = { ...ss, res: [], done: main.length }; saveSess(); start(); draw(); }
    else if (a) openDock(a);
  };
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
const pack = { ver: '', tried: false, busy: false };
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
    if (await load([new File([buf], 'data.json.gz')], { auto: true })) { $('#toast').classList.remove('on'); S.key = true; kv('key', L.keyText(key)); kv('packVer', pack.ver); }
  } catch (e) { console.warn(e); toast('取り込めませんでした。電波のよい所で、もう一度お試しください'); } finally { pack.busy = false; }
}
/** 単語データが新しくなっていたら、裏で入れ替える（学習の記録はそのまま） */
async function refreshPack(key, have) {
  if (!key) return;
  await checkPack();
  if (!pack.ver || pack.ver === have) return;
  try { const buf = await getPack(key); if (buf && await load([new File([buf], 'data.json.gz')], { quiet: true })) { kv('packVer', pack.ver); toast('単語データを新しくしました'); } } catch (e) { console.warn(e); }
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
    await DB.put('det', out); dets += out.length; tell(`例文などを読み込み中… ${dets.toLocaleString()}語`);
  };
  const sink = {
    async deck(id, list) {
      const old = S.decks.find(d => d.id === id);
      if (old && list.length < old.words.length) { // 一部だけのファイルで全体を消さない
        const m = new Map(old.words.map(w => [w.id, w])); list.forEach(w => m.set(w.id, w)); list = [...m.values()];
      }
      const d = { id, words: list };
      await DB.put('decks', [d]);
      S.decks = [...S.decks.filter(x => x.id !== id), d]; indexWords(); words += list.length; tell(`${id} ${list.length.toLocaleString()}語`);
    },
    async prog(list) { const put = L.mergeProg(S.prog, list); put.forEach(p => S.prog.set(p.id, p)); await DB.put('prog', put); progs += put.length; },
    async detail(list) { pend.push(...list); if (S.words.length && pend.length >= 200) await putDet(pend.splice(0)); },
    async meta(m) { if (m.log) { for (const [k, v] of Object.entries(m.log)) S.log[k] = Math.max(S.log[k] || 0, v); await kv('log', S.log); } if (m.cfg) { S.cfg = { ...L.DEFAULT_CFG, ...m.cfg }; kv('cfg', S.cfg); } },
  };
  for (const f of files) {
    try { const n = await L.importFile(f, sink); if (n) ok++; else bad.push(f.name); } catch (err) { console.error(err); bad.push(f.name); }
  }
  try { if (pend.length) await putDet(pend.splice(0)); } catch (err) { console.error(err); bad.push('例文など（空き容量が足りないかもしれません）'); }
  if (dets) { S.detN = await DB.count('det'); detCache.clear(); await kv('detN', S.detN); }
  navigator.storage?.persist?.().catch(() => {});
  if (ok && !(quiet && S.sess)) newSession();
  if (quiet) return ok;
  const go = () => { while (stack.length > 1) stack.shift()(); back(); draw(); };
  if (auto && ok && !bad.length) { go(); return ok; }
  const msg = ok ? [words && `${words.toLocaleString()}語`, dets && `例文など ${dets.toLocaleString()}語分`, progs && `学習の記録 ${progs.toLocaleString()}件`].filter(Boolean).join('、') || '新しい内容はありませんでした' : '';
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
const chip = (k, v, label, on, n) => `<button data-k="${k}" data-v="${esc(v)}" aria-pressed="${on}">${esc(label)}${n === undefined ? '' : `<small>${n.toLocaleString()}</small>`}</button>`;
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
const NUM = new Set(['f', 'lv', 'sc', 'ar', 'sl', 'n']);
function toggle(c, b) {
  const k = b.dataset.k, v = NUM.has(k) ? +b.dataset.v : b.dataset.v;
  if (Array.isArray(c[k])) c[k] = c[k].includes(v) ? c[k].filter(x => x !== v) : [...c[k], v]; else c[k] = v;
}
const syncPressed = (root, c) => $$('[data-k]', root).forEach(b => { const k = b.dataset.k, v = NUM.has(k) ? +b.dataset.v : b.dataset.v; if (k in c) b.setAttribute('aria-pressed', Array.isArray(c[k]) ? c[k].includes(v) : c[k] === v); });
const extraOn = c => c.lv.length + c.sc.length + c.pos.length + c.ar.length + c.sl.length + c.tp.length;

function openCfg() {
  const c = structuredClone(S.cfg);
  const e = openLayer(`<div class="body"><h2>出すもの</h2>
  <h4>内容</h4>${seg('mode', [['mix', 'おまかせ'], ['review', '復習だけ'], ['new', '新しい単語']], c.mode)}
  <h4>1回の語数</h4>${seg('n', [[10, 10], [20, 20], [30, 30], [50, 50]], c.n)}
  <h4>単語帳（選ばなければ全部）</h4><div class="chips">${S.decks.map(d => chip('decks', d.id, d.id, c.decks.includes(d.id))).join('')}</div>
  <h4>新しい単語の頻出度</h4><div class="chips">${[3, 2, 1, 0].map(i => chip('f', i, L.FREQ[i], c.f.includes(i))).join('')}</div>
  <details ${extraOn(c) ? 'open' : ''}><summary>もっとしぼる${I.down}</summary>${filterHTML(c)}<button class="cta b" data-clear style="margin-top:1.6rem">しぼりこみを全部はずす</button></details></div>
  <div class="foot"><p class="plan" id="cnt"></p><div class="row"><button class="cta b" data-back>もどる</button><button class="cta" data-ok>これではじめる</button></div></div>`);
  const count = () => { const p = L.pools(S.words, S.prog, c, today()); $('#cnt', e).textContent = `復習 ${p.due.length.toLocaleString()}語　新しい単語 ${p.fresh.length.toLocaleString()}語`; $('[data-ok]', e).disabled = !(c.mode === 'review' ? p.due.length : c.mode === 'new' ? p.fresh.length : p.due.length + p.fresh.length); };
  count();
  e.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.k) { toggle(c, b); syncPressed(e, c); count(); }
    else if ('clear' in b.dataset) { Object.assign(c, { lv: [], sc: [], pos: [], ar: [], sl: [], tp: [] }); syncPressed(e, c); count(); }
    else if ('back' in b.dataset) back();
    else if ('ok' in b.dataset) { S.cfg = c; kv('cfg', c); newSession(); back(); draw(); }
  };
}

// ---------- 単語一覧 ----------
const LS = { q: '', st: -1, c: { ...structuredClone(L.DEFAULT_CFG), f: [] } };
let keys = null;
function openList() {
  if (!keys || keys.n !== S.words.length) { keys = new Map(S.words.map(w => [w.id, [norm(w.w), norm(w.jp)]])); keys.n = S.words.length; }
  const c = LS.c;
  const e = openLayer(`<div class="body"><div class="search">${I.find}<input type="search" enterkeyhint="search" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="英語・日本語でさがす" aria-label="単語をさがす" value="${esc(LS.q)}"></div>
  <div class="chips scroll"><button data-more aria-expanded="false">${I.pick}しぼる<small></small></button>${S.decks.map(d => chip('decks', d.id, d.id, c.decks.includes(d.id))).join('')}</div><div class="chips scroll" id="sts"></div>
  <div id="flt" hidden><h4>頻出度</h4><div class="chips">${[3, 2, 1, 0].map(i => chip('f', i, L.FREQ[i], c.f.includes(i))).join('')}</div>${filterHTML(c)}<button class="cta b" data-more style="margin:1.4rem 0">とじる</button></div><div id="rows"></div></div>
  <div class="foot"><button class="cta b" data-back>もどる</button></div>`);
  const body = $('.body', e), rows = $('#rows', e);
  let hits = [], n = 0;
  const st = w => S.prog.get(w.id)?.s || 0;
  const mk = s => { const t = LS.q && norm(LS.q), x = esc(s); if (!t) return x; const i = norm(s).indexOf(t); return i < 0 || norm(s).length !== s.length ? x : `${esc(s.slice(0, i))}<mark>${esc(s.slice(i, i + t.length))}</mark>${esc(s.slice(i + t.length))}`; };
  const more = () => { rows.insertAdjacentHTML('beforeend', hits.slice(n, n + 60).map(w => `<div class="li"><i class="dot ${st(w) ? '' : 'z'}" style="--c:var(--c${st(w)})"></i><button data-w="${esc(w.id)}"><b class="en">${mk(w.w)}</b><span>${mk(w.jp.replace(/\n/g, ' '))}</span></button><button data-say="${esc(w.w)}" data-ar="${w.ar}" aria-label="発音を聞く">${I.speak}</button></div>`).join('')); n += 60; };
  const run = () => {
    const t = norm(LS.q.trim()), cnt = [0, 0, 0, 0, 0]; hits = [];
    for (const w of S.words) { if (!L.matches(w, c)) continue; const k = keys.get(w.id); if (t && !k[0].includes(t) && !k[1].includes(t)) continue; const s = st(w); cnt[s]++; if (LS.st < 0 || LS.st === s) hits.push(w); }
    if (t) { const r = w => { const k = keys.get(w.id)[0]; return k === t ? 0 : k.startsWith(t) ? 1 : k.includes(t) ? 2 : 3; }; hits.sort((a, b) => r(a) - r(b) || L.newScore(b) - L.newScore(a)); } else hits.sort((a, b) => L.newScore(b) - L.newScore(a));
    $('#sts', e).innerHTML = L.STATUS.map((l, i) => `<button data-st="${i}" aria-pressed="${LS.st === i}">${l}<small>${cnt[i].toLocaleString()}</small></button>`).join('');
    const x = extraOn(c) + c.f.length; $('[data-more] small', e).textContent = x || '';
    rows.innerHTML = hits.length ? '' : '<p class="empty">見つかりませんでした</p>'; n = 0; more();
  };
  run();
  body.addEventListener('scroll', () => { if (n < hits.length && body.scrollTop + body.clientHeight > body.scrollHeight - 900) more(); }, { passive: true });
  let t;
  $('input', e).oninput = ev => { LS.q = ev.target.value; clearTimeout(t); t = setTimeout(run, 90); };
  $('input', e).onkeydown = ev => { if (ev.key === 'Enter') ev.target.blur(); };
  e.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.say) say(b.dataset.say, +b.dataset.ar);
    else if (b.dataset.w) { $('input', e).blur(); openWord(b.dataset.w, run); }
    else if ('more' in b.dataset) { const f = $('#flt', e); f.hidden = !f.hidden; $('[data-more]', e).setAttribute('aria-expanded', !f.hidden); body.scrollTop = 0; }
    else if (b.dataset.st) { LS.st = LS.st === +b.dataset.st ? -1 : +b.dataset.st; const sl = $('#sts', e).scrollLeft; run(); $('#sts', e).scrollLeft = sl; }
    else if (b.dataset.k) { toggle(c, b); syncPressed(e, c); run(); }
    else if ('back' in b.dataset) back();
  };
}
async function openWord(id, after) {
  const w = word(id), d = await detail(id);
  S.open = false;
  const p = S.prog.get(id);
  const e = openLayer(`<div class="body word-body"><div class="card"><h1 class="word" lang="en">${esc(w.w)}</h1><div class="ans">${answerHTML(w, d)}</div></div></div><div class="foot">${p ? `<p class="plan">${L.STATUS[p.s]}・${p.next <= today() ? '復習の時期です' : `${L.inDays(p.next - today())}に出ます`}</p>` : ''}${rateHTML()}<div class="corner"><span></span><button class="hint" data-back>もどる</button><button data-say="${esc(w.w)}" data-ar="${w.ar}" aria-label="発音を聞く">${I.speak}</button></div></div>`);
  fitWord($('.word', e));
  wireAnswer($('.card', e), w, d);
  wireRate($('.rate', e), s => { setRate(id, s); toast(`${L.STATUS[s]}・${L.inDays(L.INTERVAL[s])}に出ます`); back(); after?.(); });
  $('.corner', e).onclick = ev => { const b = ev.target.closest('button'); if (!b) return; if ('back' in b.dataset) back(); else say(w.w, w.ar); };
  if (S.set.sound === 'ans') say(w.w, w.ar);
}

// ---------- 設定 ----------
function openSettings() {
  const v = S.set;
  const per = S.decks.map(d => { const c = [0, 0, 0, 0, 0]; d.words.forEach(w => c[S.prog.get(w.id)?.s || 0]++); return [d, c]; });
  const ago = S.backup ? today() - S.backup : null;
  const e = openLayer(`<div class="body"><h2>設定</h2>
  <h4>進み具合</h4>${per.map(([d, c]) => `<div class="pg"><div class="r"><b class="en">${esc(d.id)}</b><span class="mu">${(d.words.length - c[0]).toLocaleString()} / ${d.words.length.toLocaleString()}語</span></div><div class="bar">${[1, 2, 3, 4].map(i => (c[i] ? `<i style="--c:var(--c${i});flex:${c[i]}"></i>` : '')).join('')}<s style="flex:${c[0]}"></s></div></div>`).join('')}<div class="lg">${[1, 2, 3, 4].map(i => `<span><i class="dot" style="--c:var(--c${i})"></i>${L.STATUS[i]}</span>`).join('')}</div>
  <h4>あそび方</h4>${seg('play', [['quiz', 'クイズ'], ['card', 'カードめくり']], v.play)}
  <h4>効果音</h4>${seg('fx', [['on', '鳴らす'], ['off', '鳴らさない']], v.fx)}
  <h4>画面の明るさ（自動は端末の設定どおり）</h4>${seg('theme', [['auto', '自動'], ['light', '明るい'], ['dark', '暗い']], v.theme)}
  <h4>文字の大きさ</h4>${seg('size', [['m', '標準'], ['l', '大きい']], v.size)}
  <h4>発音を自動で流す</h4>${seg('sound', [['ans', '答えのとき'], ['ask', '問題のとき'], ['off', '流さない']], v.sound)}
  <h4>答えの出し方</h4>${seg('answer', [['both', '日本語も出す'], ['en', 'まず英語だけ']], v.answer)}
  <h4>単語データ</h4>${S.decks.map(d => `<div class="set"><b class="en">${esc(d.id)}</b><span>${d.words.length.toLocaleString()}語</span></div>`).join('')}${S.detN ? `<div class="set">例文<span>${S.detN.toLocaleString()}語分</span></div>` : ''}${S.key || DEMO ? '' : '<button class="cta b" data-a="key">合言葉で自動にする</button>'}<button class="cta b" data-a="in">ファイルを読み込む</button>
  <h4>学習の記録</h4><p class="tip" style="margin:0 0 .6rem">記録はこの端末の中だけにあります。機種変更や故障に備えて、ときどき書き出してください。戻すときは、上の「ファイルを読み込む」で選びます。</p><div class="set">最後に書き出した日<span>${ago === null ? 'まだありません' : ago === 0 ? 'きょう' : `${ago}日前`}</span></div><button class="cta b" data-a="out">記録を書き出す</button></div>
  <div class="foot"><button class="cta b" data-back>もどる</button></div>`);
  e.onclick = ev => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.k) { v[b.dataset.k] = b.dataset.v; kv('set', v); applySet(); syncPressed(e, v); if (b.dataset.k === 'size' || b.dataset.k === 'play') draw(); if (b.dataset.k === 'fx') fx('ok', 3); }
    else if (b.dataset.a === 'in') pickFiles(); else if (b.dataset.a === 'key') { const t = prompt('合言葉を入れてください'); if (t) checkPack().then(() => (pack.ver ? unlock(t) : toast('いまは取り込めません。電波のよい所でお試しください'))); } else if (b.dataset.a === 'out') exportProg(); else if ('back' in b.dataset) back();
  };
}

// ---------- キーボード（Chromebook）----------
addEventListener('keydown', e => {
  if (e.target.matches('input') || e.metaKey || e.ctrlKey || e.altKey) return;
  if ($('.layer')) { if (e.key === 'Escape') back(); return; }
  if (e.key === 'Escape' && S.on) back();
  else if (e.repeat) return;
  else if (quizOn() && !S.shown && cur() && '1234'.includes(e.key)) choose(+e.key - 1);
  else if (S.pick && (e.key === ' ' || e.key === 'Enter')) { e.preventDefault(); rate(S.pick.sug); }
  else if (quizOn() && !S.shown && e.key === ' ' && cur()) { e.preventDefault(); choose(-1); }
  else if (!S.shown && (e.key === ' ' || e.key === 'Enter') && !document.activeElement?.matches('button')) { e.preventDefault(); reveal(); }
  else if (S.shown && '1234'.includes(e.key)) rate(+e.key);
  else if (e.key === 'z') undo(); else if (e.key === 's' && cur()) say(cur().w, cur().ar);
});

// ---------- 起動 ----------
async function boot() {
  if (!DEMO) await DB.open();
  const [k, decks, prog] = await Promise.all([DB.all('kv'), DB.all('decks'), DB.all('prog')]);
  const g = Object.fromEntries(k.map(x => [x.id, x.v]));
  Object.assign(S.set, g.set); S.cfg = { ...L.DEFAULT_CFG, ...g.cfg }; S.log = g.log || {}; S.detN = g.detN || 0; S.backup = g.backup || 0; S.key = !!g.key;
  S.decks = decks.sort((a, b) => ['Native', 'Beginner', 'Intermediate', 'Advanced'].indexOf(a.id) - ['Native', 'Beginner', 'Intermediate', 'Advanced'].indexOf(b.id)); indexWords();
  S.prog = new Map(prog.map(p => [p.id, p]));
  applySet();
  if (linkKey()) $('link[rel=manifest]')?.remove(); // 合言葉つきのまま、ホーム画面に追加できるようにする
  if (DEMO) await L.importFile(new Blob([window.__DEMO__]), { deck: (id, w) => { S.decks.push({ id, words: w }); }, prog: l => l.forEach(p => S.prog.set(p.id, p)), detail: async l => { const o = l.map(x => ({ id: `${x.deck}:${x.w}`, d: x.d })); await DB.put('det', o); S.detN += o.length; } }).then(indexWords);
  if (S.words.length) { const s = g.sess; if (s && s.day === today() && s.q.every(id => S.by.has(id))) S.sess = s; else newSession(); }
  if (!DEMO && !S.words.length) await checkPack();
  await draw();
  if (!DEMO && S.words.length) refreshPack(g.key, g.packVer);
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost') && !DEMO) {
    const had = navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (had && !S.on && !stack.length && S.words.length) location.reload(); }); // アプリが新しくなったら、学習中でなければ入れ替える
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
}
boot();
