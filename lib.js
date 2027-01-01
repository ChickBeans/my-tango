// データの読み取り・忘却曲線・出題順。画面には触らない（tests/ から単体で確かめられるように分けている）
export const FREQ = ['あまり使わない', 'たまに使う', '時々使う', 'よく使う'];
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const LEVEL_NOTE = ['英検5〜3級', '英検準2級', '英検2級', '英検準1級', '英検1級', '英検1級超え'];
export const STATUS = ['未学習', 'インプット中', 'インプット済', '瞬発クリア', '話せる'];
export const RATE = ['', '全く分からない', '考えれば分かる', '一瞬で分かる', '話せる'];
// 次に出るまでの日数。代表の Notion の学習記録 510件から割り出し、全件一致した値
export const INTERVAL = [0, 1, 3, 7, 30];

export const dayOf = (d = new Date()) => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
export const inDays = n => (n <= 0 ? 'きょう' : n === 1 ? '明日' : `${n}日後`);
export function parseJaDate(s) {
  const m = /(\d{4})年(\d{1,2})月(\d{1,2})日/.exec(s || '');
  return m ? Math.floor(Date.UTC(+m[1], m[2] - 1, +m[3]) / 864e5) : null;
}

// Vocabank Pro の優先度スコア（12,674行で一致を確認）
export const newScore = w => (w.f * 50) / 3 + (5 - w.lv) * 4;
export const reviewScore = (w, s) => (w.f * 40) / 3 + 60 - ((s - 1) * 35) / 3;

// ---------- CSV ----------
export function parseCSV(text) {
  const rows = [];
  let row = [], i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const n = text.length;
  while (i < n) {
    let cell = '';
    if (text[i] === '"') {
      i++;
      for (;;) {
        const q = text.indexOf('"', i);
        if (q < 0) { cell += text.slice(i); i = n; break; }
        cell += text.slice(i, q);
        if (text[q + 1] === '"') { cell += '"'; i = q + 2; } else { i = q + 1; break; }
      }
    }
    let e = i;
    while (e < n && text[e] !== ',' && text[e] !== '\n' && text[e] !== '\r') e++;
    cell += text.slice(i, e);
    row.push(cell);
    i = e;
    if (text[i] === ',') { i++; if (i >= n) row.push(''); continue; }
    if (text[i] === '\r') i++;
    if (text[i] === '\n') i++;
    if (row.length > 1 || row[0] !== '') rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return rows;
}

const DECKS = [['native', 'Native'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced'], ['beginner', 'Beginner'], ['platinum', 'Platinum'], ['toeic', 'TOEIC']];
export function deckName(file) {
  const base = file.split('/').pop();
  const hit = DECKS.find(([k]) => base.toLowerCase().includes(k));
  if (hit) return hit[1];
  return base.replace(/\.(csv|md)$/i, '').replace(/_all$/, '').replace(/[ _][0-9a-f]{32}.*$/, '').replace(/_/g, ' ').trim() || '単語帳';
}

const mark = s => (/◎/.test(s) ? 3 : /[⚪○〇]/u.test(s) ? 2 : /△/.test(s) ? 1 : 0);
const pick = (s, key) => mark((s || '').split(',').find(x => x.includes(key)) || '');
const list = s => (s || '').split(',').map(x => x.trim()).filter(Boolean);

export function splitMeaning(raw) {
  const parts = (raw || '').split(/\n?─{5,}\n?/).map(x => x.trim());
  const jp = parts[0] || '';
  const rest = parts.slice(1).filter(Boolean).join('\n');
  const lines = rest.split('\n').map(x => x.trim()).filter(Boolean);
  const head = lines[0] && lines[0].startsWith('■') ? lines.shift().slice(1).trim() : '';
  return { jp, core: head, emo: lines.join('\n') };
}

/** 1行 = 1単語の記録にする。r は {列名: 値} */
export function wordFrom(r, deck) {
  const w = (r['Vocabulary'] || '').trim();
  if (!w) return null;
  const m = splitMeaning(r['意味']);
  const s = Math.max(0, STATUS.indexOf(r['習得度']));
  const word = {
    id: `${deck}:${w}`, d: deck, w, ...m,
    en: (r['英英'] || '').trim(),
    pos: list(r['品詞']),
    f: Math.max(0, FREQ.findIndex(x => (r['頻出度'] || '').endsWith(x))),
    lv: Math.max(0, LEVELS.indexOf((r['難易度'] || '').slice(0, 2))),
    sl: ((r['スラング度'] || '').match(/★/g) || []).length,
    ar: /イギリス/.test(r['エリア別英語']) ? 2 : /アメリカ/.test(r['エリア別英語']) ? 1 : 0,
    tp: list(r['トピック']),
    // 場面との相性 [フォーマル, カジュアル, 日常会話, ビジネス, アカデミック]  3=◎ 2=○ 1=△ 0=×
    sc: [pick(r['フォーマリティ'], 'フォーマル'), pick(r['フォーマリティ'], 'カジュアル'), pick(r['シーン適性'], '日常会話'), pick(r['シーン適性'], 'ビジネス'), pick(r['シーン適性'], 'アカデミック')],
  };
  let prog = null;
  if (s > 0) {
    const last = parseJaDate(r['最終学習日(計算用)']);
    const next = parseJaDate(r['次回復習日']);
    prog = { id: word.id, s, last: last ?? 0, next: next ?? 0 };
  }
  return { word, prog };
}

export function fromCSV(text, file) {
  const rows = parseCSV(text);
  const head = (rows.shift() || []).map(x => x.trim());
  if (!head.includes('Vocabulary') || !head.includes('意味')) return null;
  const deck = deckName(file);
  const words = new Map(), prog = new Map();
  for (const row of rows) {
    const r = {};
    head.forEach((k, i) => (r[k] = row[i] || ''));
    const x = wordFrom(r, deck);
    if (!x) continue;
    if (!words.has(x.word.id)) words.set(x.word.id, x.word); // 重複（Native に474件）は1つにまとめる
    const old = prog.get(x.word.id);
    if (x.prog && (!old || x.prog.last > old.last)) prog.set(x.word.id, x.prog);
  }
  return { deck, words: [...words.values()], prog: [...prog.values()] };
}

// ---------- 意味の表示用 ----------
/** "1.慣習 2.会議" を順番どおりの番号だけで分ける（"1.5" などでは分けない） */
export function splitNumbered(s) {
  const out = [];
  let rest = s.trim(), n = 1, lead = '';
  for (;;) {
    const m = new RegExp(`(^|[^\\d.])${n}\\.(?!\\d)\\s*`).exec(rest);
    if (!m) break;
    const before = rest.slice(0, m.index + m[1].length).trim();
    if (n === 1) lead = before; else out.push(before);
    rest = rest.slice(m.index + m[0].length);
    n++;
  }
  if (n === 1) return [s.trim()];
  out.push(rest.trim());
  if (lead) out[0] = `${lead} ${out[0]}`;
  return out.filter(Boolean);
}
const blocks = t => t.split('\n').map(x => x.trim()).filter(Boolean).map(l => {
  const m = /^【([^】]*)】\s*/.exec(l);
  return { pos: m ? m[1] : '', items: splitNumbered(m ? l.slice(m[0].length) : l) };
});
/** 日本語と英語の意味を番号どうしで組にする。数が合わないときは en を分けて返す */
export function senses(word) {
  const jp = blocks(word.jp), en = blocks(word.en);
  const same = jp.length === en.length && jp.every((b, i) => b.items.length === en[i].items.length);
  return jp.map((b, i) => ({
    pos: b.pos,
    items: b.items.map((t, k) => ({ jp: t, en: same ? en[i].items[k] : '' })),
    en: same ? [] : i === jp.length - 1 ? en.flatMap(x => x.items) : [],
  }));
}

// ---------- 出題 ----------
const hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

export const DEFAULT_CFG = { mode: 'mix', decks: [], f: [3, 2], lv: [], pos: [], tp: [], sc: [], ar: [], sl: [] };
const any = (sel, v) => !sel.length || sel.includes(v);
export function matches(w, c, { freq = true } = {}) {
  return any(c.decks, w.d) && (!freq || any(c.f, w.f)) && any(c.lv, w.lv) && any(c.ar, w.ar) && any(c.sl, w.sl)
    && (!c.pos.length || w.pos.some(p => c.pos.includes(p)))
    && (!c.tp.length || w.tp.some(t => c.tp.includes(t)))
    && (!c.sc.length || c.sc.some(k => w.sc[k] === 3));
}
const NEAR = 14; // 予定日から2週間以内の復習を先に。きのう覚えた単語が、ずっと前の単語の山にうもれないように
/** いま復習する単語（大事な順。near は、そのうち予定日が近いものの数）と、まだの単語（大事な順） */
export function pools(words, prog, cfg, today, all) {
  const due = [], fresh = [], more = [];
  for (const w of words) {
    const p = prog.get(w.id);
    // 頻出度のしぼりこみは新しい単語だけ。一度覚えた単語は必ず復習に出す
    if (p && p.s > 0) { if (p.next <= today && matches(w, cfg, { freq: false })) due.push([reviewScore(w, p.s), p.next, w, today - p.next <= NEAR]); }
    else if (matches(w, cfg, { freq: false })) (any(cfg.f, w.f) ? fresh : more).push([newScore(w), hash(w.id), w]);
  }
  due.sort((a, b) => b[3] - a[3] || b[0] - a[0] || a[1] - b[1]);
  if (all || fresh.length < 12) fresh.push(...more); // 選んだ頻出度の単語がなくなったら、ほかの頻出度からも出す（all なら、はじめから後ろにつなぐ）
  fresh.sort((a, b) => any(cfg.f, b[2].f) - any(cfg.f, a[2].f) || b[0] - a[0] || a[1] - b[1]);
  return { due: due.map(x => x[2]), near: due.filter(x => x[3]).length, fresh: fresh.map(x => x[2]) };
}
/** すすめ方。n=ひと回りの語数、f=そのうち新しい単語。e（エンドレス）は、やめるまで lap でつないでいく。
 * エンドレスは新しい単語が主役。復習がいくらたまっていても、まちがえても、f は減らさない（減らすと、続けるほど新しい単語が出なくなる） */
export const SIZE = { e: { n: 7, f: 4, cap: 4, name: 'エンドレス' }, s: { n: 5, f: 3, name: 'さっと', min: 2 }, m: { n: 10, f: 4, name: 'ふつう', min: 4 }, l: { n: 20, f: 6, name: 'たっぷり', min: 7 } };
/** きょう出すもの。cand は新しい単語の候補で、ここから need 語を自分で選ぶ。skip は前に選ばなかった回数（後ろへ回す） */
export function preview(words, prog, cfg, today, size = 'm', skip = {}) {
  const { due, near, fresh } = pools(words, prog, cfg, today), z = SIZE[size] || SIZE.m, go = z === SIZE.e, { f, cap = Math.ceil(z.n / 2) } = z;
  const n = z.n + (go ? near >= 30 ? 4 : near >= 10 ? 2 : 0 : 0); // 最近覚えた単語の復習がたまっている日は、復習だけふやす（新しい単語はへらさない）
  let need = cfg.mode === 'review' ? 0 : Math.min(fresh.length, cfg.mode === 'new' ? Math.max(f, Math.ceil(n / 2)) : f);
  let r = cfg.mode === 'new' ? 0 : Math.min(due.length, n - need);
  if (cfg.mode === 'mix' && r < n - need) need = Math.min(fresh.length, Math.max(need, Math.min(cap, n - r))); // 復習が足りないぶんは新しい単語で。ただし詰め込まない
  // 苦手ばかり続くとつらいので、得意なもの（瞬発クリア以上）と苦手なものを交互に。最初は得意なものから（エンドレスは新しい単語から始まるので、苦手なものを多めに）
  const good = due.filter(w => prog.get(w.id).s >= 3), weak = due.filter(w => prog.get(w.id).s < 3), R = [];
  while (R.length < r) { const [a, b] = (R.length % 2 === 1) !== go ? [weak, good] : [good, weak]; R.push((a.length ? a : b).shift()); }
  const k = need ? need + 2 + (need % 2) : 0, C = fresh.slice(0, 400).map((w, i) => [skip[w.id] || 0, i, w]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, k).map(x => x[2].id);
  return { review: R.map(w => w.id), cand: C, need };
}
/**
 * 1回の流れを作る。新しい単語は「出会う → 少しあとに組み立てる → さらにあとに思い出す → 最後にペアそろえ」。
 * あいだに復習をはさんで、同じ単語が続かないようにする。最後は必ずやさしい遊びで終わる。
 * review: [{id, s}]、form: 'mix' | 'flip'（めくるだけ）
 * go: エンドレスのひと回り。新しい単語を先頭から均等にちらし、「さらにあとに思い出す」は次のひと回り（lap の back）にまかせる
 */
export function makeSteps(fresh, review, form = 'mix', go = false) {
  const out = [], wait = [], N = [...fresh], R = [...review], nN = N.length || 1;
  const kinds = { 1: ['tile', 'en'], 2: ['tile', 'en'], 3: ['tile', 'ja'], 4: ['ja', 'en'] }, turn = {};
  const ask = (id, k) => ({ t: 'ask', id, k: form === 'flip' && k === 'tile' ? 'ja' : k });
  const meets = () => out.filter(x => x.t === 'meet').length;
  const total = fresh.length * 2 + review.length;
  while (N.length || R.length || wait.length) {
    wait.sort((a, b) => a.at - b.at);
    const last = out.at(-1)?.t === 'meet', left = nN - N.length, two = last && out.at(-2)?.t === 'meet';
    if (go && N.length && (last ? !two && !R.length && !(wait[0]?.at <= out.length) : out.length >= Math.floor((left * total) / nN))) {
      const id = N.shift(); out.push({ t: 'meet', id }); wait.push({ at: out.length + 2, step: ask(id, 'tile') });
    } else if (wait.length && (wait[0].at <= out.length || !R.length && (!N.length || go))) {
      const x = wait.shift(); out.push(x.step);
      if (x.again) wait.push({ at: out.length + 4, step: ask(x.step.id, 'en') });
    } else if (!go && N.length && (!R.length || (out.length && !two && left <= meets() && review.length - R.length >= Math.min(left, 1)))) {
      const id = N.shift(); out.push({ t: 'meet', id }); wait.push({ at: out.length + 2, step: ask(id, 'tile'), again: true });
    } else {
      const x = R.shift(), t = (turn[x.s] = (turn[x.s] ?? -1) + 1), y = ask(x.id, (kinds[x.s] || kinds[1])[t % 2]); out.push(x.re ? { ...y, re: 1 } : y);
    }
  }
  const ids = [...new Set([...fresh, ...review.map(x => x.id)])].slice(0, 5);
  if (ids.length >= 3) out.push({ t: 'pair', ids });
  return out;
}
/**
 * エンドレスの、つぎのひと回り。back は、さっき出会った単語と思い出せなかった単語（大事な順）。
 * 少し間をおいて、もう一度だけ出す（6語まで）。残りすぎた分は、明日の復習にまかせる。新しい単語の数は変えない。出すものがなければ steps は空。
 */
export function lap(words, prog, cfg, today, skip, back, form) {
  const p = preview(words, prog, cfg, today, 'e', skip), re = back.slice(0, 6), R = p.review.map(id => ({ id, s: prog.get(id).s }));
  re.forEach((id, i) => R.splice(Math.min(R.length, i * 2), 0, { id, s: prog.get(id)?.s || 1, re: 1 }));
  return { steps: makeSteps(p.cand.slice(0, p.need), R, form, true), back: back.slice(re.length, re.length + 4) };
}
/** 思い出せなかった単語は、同じ回のうちに少しあとでもう一度（最後のペアそろえよりは前）。エンドレス（go）では、1語1回・ひと回りに3つまで。入れたら true */
export function again(q, i, step, go) {
  const mine = q.filter(x => x.t === 'ask' && x.id === step.id && (go ? x.ag : x.re)).length;
  if (mine >= (go ? 1 : 2) || (go && q.filter(x => x.ag).length >= 3)) return false;
  const end = q.at(-1)?.t === 'pair' ? q.length - 1 : q.length;
  if (go && end - i < 3) return false; // 直後にまた同じ単語、にならないように
  q.splice(Math.max(i + 1, Math.min(i + 4, end)), 0, { ...step, re: 1, ag: 1 });
  return true;
}
/** つぎに出す日（習得度）を自動で決める。how: 'clean'=自力で / 'soft'=ヒントや押しまちがいあり / 'miss'=思い出せず */
export function autoRate(prev, how) {
  if (!prev || how === 'miss') return 1;
  return how === 'soft' ? Math.min(prev, 2) : Math.min(4, prev + 1);
}

// ---------- スピード（1語を短く見て、2つのボタンで仕分ける。まだの単語だけ、間をあけて戻ってくる）----------
/** 出す順（id）。新しい単語2：復習1。最近覚えた単語の復習が30語以上たまっていれば1：1。no に入っている単語は出さない */
export function speedList(words, prog, cfg, today, no = new Set()) {
  const { due, near, fresh } = pools(words, prog, cfg, today, true), N = cfg.mode === 'review' ? [] : fresh, R = cfg.mode === 'new' ? [] : due, k = near >= 30 ? 1 : 2, out = [];
  for (let i = 0, j = 0; i < N.length || j < R.length;) {
    for (let t = 0; t < k && i < N.length; t++) out.push(N[i++].id);
    if (j < R.length) out.push(R[j++].id);
  }
  return out.filter(id => !no.has(id));
}
/** つぎの1枚。戻ってくる時の来た単語が先。sp: { ids, k: つぎの番号, q: [{id, at}], n: 見た枚数 }。なくなれば null */
export function speedNext(sp) {
  const i = sp.q.findIndex(x => x.at <= sp.n);
  if (i >= 0) return sp.q.splice(i, 1)[0].id;
  return sp.k < sp.ids.length ? sp.ids[sp.k++] : sp.q.shift()?.id ?? null;
}
/** まだだった単語を、何枚あとに戻すか（1回め6枚、2回め12枚。3回めは戻さず、明日の復習にまかせる） */
export const speedGap = miss => [0, 6, 12][miss] || 0;
/** 習得度。quick=意味が出る前に「わかる」／ slow=意味を見てから「わかる」／ miss=まだ */
export const speedRate = (prev, how) => (how === 'miss' ? 1 : how === 'slow' ? Math.max(2, prev) : prev ? Math.min(4, prev + 1) : 3);

export const rated = (id, s, today) => ({ id, s, last: today, next: today + INTERVAL[s] });

/** 読み込み・復元のとき、新しい記録を残す */
export function mergeProg(cur, incoming) {
  const put = [];
  for (const p of incoming) {
    const o = cur.get(p.id);
    if (!o || p.last > o.last) put.push(p);
  }
  return put;
}

// ---------- クイズ ----------
/** 選択肢に出す短い意味（はじめの意味から、2つまで） */
/** 品詞のしるし（名・動・形・副）。brief の意味の品詞がいちばん先。2語以上の表現などで品詞がなければ空 */
export const posMarks = w => { const f = senses(w)[0]?.pos; return [...w.pos].sort((a, b) => (b === f) - (a === f)).map(p => [p[0], p]); };
export function brief(w) {
  const t = (senses(w)[0]?.items[0]?.jp || w.jp).replace(/^[（(]\d[）)]\s*/, '').replace(/\s+/g, ' ').trim();
  const p = t.split(/[,、，;；\/／]/).map(x => x.trim()).filter(Boolean);
  const cut = x => { const y = x.replace(/[（(][^（）()]*[）)]/g, '').trim(); return y.length > 1 ? y : x; };
  const a = cut(p[0] || t), b = p[1] && cut(p[1]);
  return b && a.length + b.length <= 15 ? `${a}、${b}` : a;
}
const near = (a, b) => { // まぎらわしすぎて正解が2つになる組は、選択肢に並べない
  const x = a.w.toLowerCase(), y = b.w.toLowerCase();
  if (x === y || (x.length > 4 && x.slice(0, 5) === y.slice(0, 5)) || (Math.min(x.length, y.length) > 2 && (x.startsWith(y) || y.startsWith(x)))) return true;
  const parts = w => w.jp.replace(/【[^】]*】/g, ' ').split(/[\s,、，;；.。\d（）()〜~■─]+/).filter(t => t.length > 1); // 【形容詞】などの見出しは意味ではない
  const A = new Set(parts(a));
  return parts(b).some(t => A.has(t)) || brief(a) === brief(b);
};
// 単語をシラブル（音節）に分ける。分け方の一覧はデータに入っている（tools/syllables.mjs）。一覧にない単語だけ、つづりの決まりで分ける
let SYL = new Map(), POOL = new WeakMap();
export const sylKey = s => s.replace(/-/g, '').toLowerCase();
export function setSyl(l) { SYL = new Map((l || []).map(s => [sylKey(s), s])); POOL = new WeakMap(); }
const ONSET = /(?:[pbcgkf][lr]|[td]r|s[ptkcmnlwq]|[ts]w|ch|sh|th|ph|wh|gh|qu)$/, HY = /(?<=[a-z]-)(?=[a-z])/i;
/** つづりの決まりで切る所を返す */
function guess(s) {
  let v = [...s.matchAll(/(?<!q)[aeiouyà-öù-ÿ]+/g)].map(m => [m.index, m.index + m[0].length]);
  if (v[0]?.[0] === 0 && s[0] === 'y' && v[0][1] > 1) v[0][0] = 1;
  if (v.length > 1 && ((/[^aeiouy]e$/.test(s) && !/[^aeiouy]le$/.test(s)) || (/[^aeioutdy]ed$/.test(s) && !/[^aeiouy][lr]ed$/.test(s)) || /[^aeiouyszxhcgl]es$/.test(s))) v = v.slice(0, -1); // 読まない e
  return v.slice(1).map(([at], i) => {
    const from = v[i][1], c = s.slice(from, at), n = c.length, le = i === v.length - 2 && /[^aeiouy]le[sd]?$/.test(s);
    if (n < 2) return c === 'x' ? at : from;
    if (le) return at - (/ckl$/.test(c) ? 1 : 2);
    if (c[n - 1] === c[n - 2]) return at - 1;
    if (/ck$/.test(c)) return at;
    return Math.max(from, at - (ONSET.test(c) ? 2 : 1));
  });
}
/** 1語をシラブルに分ける（sarcasm → sar/casm）。1つしかない単語はそのまま、略語は1文字ずつ */
export function chunk(t) {
  if (/^[A-Z]{2,5}$/.test(t)) return [...t];
  if (/^(?:[a-z]\.){2,5}$/i.test(t)) return t.match(/../g);
  let p = t.split(HY);
  if (p.length > 1) p = p.flatMap(chunk); // self-made のような語は、ハイフンの所でも分ける
  else {
    const m = /[a-zà-öù-ÿ][a-zà-öù-ÿ'’]*/i.exec(t); if (!m) return [t];
    const s = m[0].toLowerCase(), l = SYL.get(s); let at = 0; const cut = l ? l.split('-').slice(0, -1).map(x => (at += x.length)) : guess(s);
    const all = [0, ...cut.map(c => m.index + c), t.length]; p = all.slice(1).map((c, i) => t.slice(all[i], c));
  }
  while (p.length > 7) { let k = 0; for (let i = 1; i < p.length - 1; i++) if (p[i].length + p[i + 1].length < p[k].length + p[k + 1].length) k = i; p.splice(k, 2, p[k] + p[k + 1]); }
  return p;
}
const label = t => t.toLowerCase().replace(/^[^a-z0-9]+|[^a-z0-9]+$/gi, '') || t.toLowerCase();
/** 答えをピースに分ける。2語以上なら単語ごと、1語ならシラブルごと。g は何番目の空欄か */
export function pieces(w, ex) {
  const segs = ex?.mk ? [...ex.mk.matchAll(/\[([^\]]+)\]/g)].map(m => m[1]) : [w.w];
  const tok = segs.flatMap((s, g) => s.trim().split(/\s+/).map(t => ({ t, g })));
  while (tok.length > 6) { // ことわざなど長い表現は、となりどうしをまとめて6つまでに
    let k = -1; for (let i = 0; i < tok.length - 1; i++) if (tok[i].g === tok[i + 1].g && (k < 0 || tok[i].t.length + tok[i + 1].t.length < tok[k].t.length + tok[k + 1].t.length)) k = i;
    if (k < 0) break;
    tok.splice(k, 2, { t: `${tok[k].t} ${tok[k + 1].t}`, g: tok[k].g });
  }
  if (tok.length > 1) return { by: 'word', list: tok.map(x => ({ ...x, k: label(x.t) })) };
  return { by: 'part', list: chunk(tok[0].t).map(t => ({ t, g: 0, k: t.toLowerCase() })) };
}
/** シラブルの一覧に入れる語（1語で組み立てる答えを、ハイフンで分けたもの） */
export function formsOf(w, ex) {
  const p = pieces(w, ex), t = p.list.map(x => x.t).join(''); if (p.by === 'word' || /^[A-Z]{2,5}$/.test(t)) return [];
  return t.split(HY).map(x => (/[a-zà-öù-ÿ][a-zà-öù-ÿ'’]*/i.exec(x)?.[0] || '').toLowerCase()).filter(Boolean);
}
/** 場面つきの例文か（1語に、場面の違う文が2つ以上） */
export const scened = ex => (ex?.length || 0) > 1 && ex.every(e => e.sc);
/** その回に使う例文の番号。覚えた段（s）が進むたびに、別の場面の文になる */
export const exTurn = (s, ex) => (scened(ex) ? (s || 0) % ex.length : 0);
/** まちがいのキーに使う、ほんものの音節。one は1音節の単語まるごと */
function pool(words) {
  let p = POOL.get(words); if (p) return p;
  const all = new Set(), one = new Set();
  for (const w of words) if (/^[a-z]+$/i.test(w.w) && !/^[A-Z]{2,5}$/.test(w.w)) { const c = chunk(w.w.toLowerCase()); c.forEach(x => all.add(x)); if (c.length < 2) one.add(c[0]); }
  p = { all: [...all], one: [...one] }; POOL.set(words, p); return p;
}
/** つづりの似ぐあい（はじめと終わりが同じほど大きい） */
function alike(a, b) {
  const m = Math.min(a.length, b.length); let p = 0, s = 0;
  while (p < m && a[p] === b[p]) p++;
  while (s < m - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  return (p + s) / Math.max(a.length, b.length) - Math.abs(a.length - b.length) * 0.12;
}
/** 押すキー：正しいピース＋まぎらわしいピース。並びで答えが分からないように混ぜる */
export function makeKeys(pc, words, rnd = Math.random) {
  const list = pc.list.map(x => x.k), have = new Set(list), extra = [];
  if (pc.by === 'part') { // つづりの似た音節をまぜる。続きの文字としても正しくなるもの（copy の co）は、まちがいと言えないので出さない
    const P = pool(words), want = Math.max(2, 6 - list.length), dot = /\.$/.test(list[0]) ? '.' : '', abc = list.every(k => /^[a-z]\.?$/.test(k)), rest = list.map((_, i) => list.slice(i).join(''));
    for (const src of abc ? [[...'abcdefghijklmnopqrstuvwxyz'].map(x => x + dot)] : list.length < 2 ? [P.one, P.all] : [P.all]) {
      const ok = src.filter(x => !have.has(x) && !rest.some(r => r.startsWith(x)));
      for (let i = extra.length; i < want; i++) { const to = list[i % list.length]; let best, top = -9; for (const x of ok) if (!have.has(x)) { const v = alike(x, to) + rnd() * 0.3; if (v > top) { top = v; best = x; } } if (!best) break; have.add(best); extra.push(best); }
    }
  } else {
    const size = list.reduce((a, x) => a + x.length, 0) / list.length, want = Math.max(1, Math.min(list.length < 3 ? 3 : 2, 9 - list.length));
    for (let i = 0; i < 300 && extra.length < want; i++) {
      const c = words[Math.floor(rnd() * words.length)]; if (!c) break;
      const src = c.w.includes(' ') || i > 150 ? c.w.split(/\s+/).map(label) : [], x = src[Math.floor(rnd() * src.length)];
      if (x && !have.has(x) && /^[a-z'-]+$/.test(x) && !/^(sb|sth|sb's)$/.test(x) && Math.abs(x.length - size) <= (i < 150 ? 2 : 6)) { have.add(x); extra.push(x); }
    }
  }
  const keys = [...list, ...extra], right = list.join('|');
  for (let n = 0; n < 6; n++) {
    for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
    if (!keys.join('|').includes(right)) break;
  }
  return keys;
}
/** ペアそろえに出す単語。意味がまぎらわしい組は外す */
export function pairSet(list) { const out = []; for (const w of list) if (w && !out.some(x => near(x, w))) out.push(w); return out; }
/** 続けた日数。1日だけの休みでは切れない（途切れたときに、やる気ごと切れるのを防ぐ） */
export function streak(log, today) {
  let n = 0, gap = 0;
  for (let d = today; gap < 2; d--) { if (log[d]) { n++; gap = 0; } else if (d !== today) gap++; }
  return n;
}

// ---------- 単語ページ（Notion の Markdown 書き出し）----------
const clean = l => l.replace(/<\/?u>/g, '')
  .replace(/\[🎧\]\(.*\)\s*$/u, '')
  .replace(/^\s*(?:>\s*)?(?:[*\-]\s+)?/, '').replace(/^#{1,6}\s+/, '')
  .replace(/\*\*/g, '').replace(/`/g, '').trim();
const HEADS = [
  ['mean', /^🔖?\s*意味$/u], ['core', /コアイメージ$/], ['native', /ネイティブ感覚$/], ['scene', /使用シーン$/],
  ['etym', /^\S*\s*語源$/u], ['pron', /^\S*\s*発音$/u], ['ex', /^\S*\s*例文$/u], ['coll', /コロケーション$/], ['visual', /ビジュアル$/],
  ['rel', /関連語$/], ['syn', /類義語$/], ['ant', /(反意語|対義語)$/], ['der', /派生語$/], ['more', /もっと学ぶ$/],
  ['topic', /^🔖\s*トピック$/u], ['area', /エリア別英語$/], ['slang', /^🔥?\s*スラング度$/u], ['freq', /頻出度\/難易度$/], ['trend', /年代別トレンド$/],
];
export function parsePage(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const title = (lines.find(l => /^# /.test(l)) || '').slice(2).trim();
  const d = { title, ipa: '', core: '', tree: [], speak: [], hear: [], scene: [], etym: '', ex: [], coll: [], syn: [], ant: [], der: [], note: {} };
  let sec = '', code = false, sub = '', ex = null, rel = null, tagRun = false;
  for (const raw of lines) {
    if (/^\s*(?:[*\-]\s+)?```/.test(raw)) { code = !code; continue; }
    if (code) { // コアイメージの枝分かれ図
      const t = raw.replace(/^[\s│]+/, '').trim();
      let m;
      if ((m = /^└─\s*▶\ufe0e?\ufe0f?\s*(.+)$/u.exec(t))) { if (d.tree.length) d.tree.at(-1).n = m[1].trim(); }
      else if ((m = /^[├└]─+\s*(.+)$/u.exec(t))) d.tree.push({ t: m[1].trim(), n: '', e: '' });
      else if (d.tree.length && (m = /^例[:：]\s*(.+)$/.exec(t))) d.tree.at(-1).e = m[1].trim();
      continue;
    }
    if (/^\s*<\/?aside>/.test(raw)) continue;
    const l = clean(raw);
    if (!l || l === 'さらに表示' || /^-{3,}$/.test(l)) continue;
    const h = HEADS.find(([, re]) => re.test(l) && l.length < 20);
    if (h) { sec = h[0]; sub = ''; rel = null; if (sec === 'ex') ex = null; continue; }
    if (sec === 'core') {
      if (!l.startsWith('■') && !/^\p{Extended_Pictographic}/u.test(l)) d.core += (d.core ? '\n' : '') + l;
    } else if (sec === 'native') {
      if (/話す時/.test(l) && l.length < 15) sub = 'speak'; else if (/聞く時/.test(l) && l.length < 15) sub = 'hear';
      else if (sub) d[sub].push(l);
    } else if (sec === 'scene') {
      if (/^■/.test(l)) continue;
      const m = /^(?:😎|👔)?\s*(カジュアル|フォーマル)な場面[:：]/u.exec(l);
      if (m) { sub = m[1]; continue; }
      if (sub) { d.note[sub] = (d.note[sub] ? d.note[sub] + '\n' : '') + l; continue; }
      if (d.scene.length && !d.scene.at(-1)[1]) d.scene.at(-1)[1] = l; else d.scene.push([l, '']);
    } else if (sec === 'etym') d.etym += (d.etym ? '\n' : '') + l;
    else if (sec === 'pron') { if (l.startsWith('■') && !d.ipa) d.ipa = l.slice(1).trim().replace(/^[/[]|[/\]]$/g, ''); }
    else if (sec === 'ex') {
      const isTag = /^\s*(?:[*\-]\s+)?`[^`]+`(\s+`[^`]+`)+\s*$/.test(raw.replace(/\*\*/g, ''));
      if (isTag) { ex = { tags: [...raw.matchAll(/`([^`]+)`/g)].map(m => m[1]), en: '', ja: '', k: '', kj: '', tips: [] }; d.ex.push(ex); sub = ''; }
      else if (!ex) continue;
      else if (l === '型') sub = 'k';
      else if (/^💡/u.test(l)) ex.tips.push(l.replace(/^💡\s*/u, ''));
      else if (sub === 'k') { if (!ex.k) ex.k = l; else if (!ex.kj) ex.kj = l; else ex.tips.push(l); }
      else if (!ex.en) ex.en = l;
      else if (!ex.ja) ex.ja = l.replace(/^[（(]|[）)]$/g, '');
    } else if (sec === 'coll') {
      if (l.startsWith('■')) d.coll.push([l.slice(1).trim(), '']);
      else if (d.coll.length && !d.coll.at(-1)[1]) d.coll.at(-1)[1] = l.replace(/^[（(]|[）)]$/g, '');
    } else if (sec === 'syn' || sec === 'ant' || sec === 'der') {
      const m = /^■\s*(.+?)\s*[（(]([^）)]*)[）)]\s*$/.exec(l);
      if (m) { rel = [m[1], m[2], '']; d[sec].push(rel); }
      else if (l.startsWith('■')) { rel = [l.slice(1).trim(), '', '']; d[sec].push(rel); }
      else if (rel) rel[2] += (rel[2] ? '\n' : '') + l;
    } else if (sec === 'area' || sec === 'slang') { if (!/^(■|🌍|🇬🇧|🇺🇸)/u.test(l) || l.length > 20) d.note[sec] = (d.note[sec] ? d.note[sec] + '\n' : '') + l; }
    else if (sec === 'freq') { const m = /^理由[:：]?\s*(.+)$/.exec(l); if (/^■\s*頻出度/.test(l)) sub = 'freq'; else if (/^■\s*難易度/.test(l)) sub = 'level'; else if (sub) d.note[sub] = m ? m[1] : l; }
  }
  return d;
}
export const hasDetail = d => !!d && (d.ex.length + d.coll.length + d.syn.length + d.speak.length > 0);

// ---------- ZIP（Notion の書き出し。中に ZIP が入っている形にも対応）----------
export async function* unzip(blob) {
  const size = blob.size;
  const tail = new DataView(await blob.slice(Math.max(0, size - 65558)).arrayBuffer());
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('ZIPとして読めませんでした');
  let count = tail.getUint16(e + 10, true), cdSize = tail.getUint32(e + 12, true), cdOff = tail.getUint32(e + 16, true);
  if (count === 0xffff || cdOff === 0xffffffff) { // 大きいZIP（ZIP64）
    const loc = e - 20;
    if (loc >= 0 && tail.getUint32(loc, true) === 0x07064b50) {
      const at = Number(tail.getBigUint64(loc + 8, true));
      const z = new DataView(await blob.slice(at, at + 56).arrayBuffer());
      count = Number(z.getBigUint64(32, true)); cdSize = Number(z.getBigUint64(40, true)); cdOff = Number(z.getBigUint64(48, true));
    }
  }
  const cd = new DataView(await blob.slice(cdOff, cdOff + cdSize).arrayBuffer());
  const dec = new TextDecoder();
  for (let p = 0, k = 0; k < count && cd.getUint32(p, true) === 0x02014b50; k++) {
    const method = cd.getUint16(p + 10, true), nl = cd.getUint16(p + 28, true), xl = cd.getUint16(p + 30, true), cl = cd.getUint16(p + 32, true);
    let cs = cd.getUint32(p + 20, true), us = cd.getUint32(p + 24, true), off = cd.getUint32(p + 42, true);
    const name = dec.decode(new Uint8Array(cd.buffer, p + 46, nl));
    for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;) {
      const id = cd.getUint16(x, true), len = cd.getUint16(x + 2, true);
      if (id === 1) { let y = x + 4; if (us === 0xffffffff) { us = Number(cd.getBigUint64(y, true)); y += 8; } if (cs === 0xffffffff) { cs = Number(cd.getBigUint64(y, true)); y += 8; } if (off === 0xffffffff) off = Number(cd.getBigUint64(y, true)); }
      x += 4 + len;
    }
    p += 46 + nl + xl + cl;
    if (name.endsWith('/')) continue;
    yield {
      name, size: us,
      async blob() {
        const h = new DataView(await blob.slice(off, off + 30).arrayBuffer());
        const s = off + 30 + h.getUint16(26, true) + h.getUint16(28, true);
        const body = blob.slice(s, s + cs);
        if (method === 0) return body;
        if (method !== 8) throw new Error('対応していない圧縮形式です');
        return new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
      },
    };
  }
}

// ---------- 1行1件の自前形式（読み込み用ファイル・バックアップ）----------
export async function* readLines(blob) {
  const magic = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  let st = blob.stream();
  if (magic[0] === 0x1f && magic[1] === 0x8b) st = st.pipeThrough(new DecompressionStream('gzip'));
  const rd = st.pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await rd.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { if (i) yield buf.slice(0, i); buf = buf.slice(i + 1); }
  }
  if (buf.trim()) yield buf;
}

/**
 * どんなファイルでも受け取り口は1つ。sink に { deck(name, words), prog(list), detail(list), meta(obj) } を渡す。
 * 戻り値: 読めた種類の数
 */
export async function importFile(file, sink, name = file.name || '') {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (head[0] === 0x50 && head[1] === 0x4b) {
    let n = 0, batch = [];
    const flush = async () => { if (batch.length) { await sink.detail(batch); batch = []; } };
    for await (const e of unzip(file)) {
      const low = e.name.toLowerCase();
      if (low.endsWith('.zip') || low.endsWith('.csv')) {
        // Notion は「名前.csv」と「名前_all.csv」の2つを出す。全部入りの方だけでよいが、片方しか無いこともあるので両方読む
        n += await importFile(await e.blob(), sink, e.name);
      } else if (low.endsWith('.md')) {
        const d = parsePage(await (await e.blob()).text());
        if (!d.title || !hasDetail(d)) continue;
        batch.push({ deck: deckName(e.name.split('/').slice(-2, -1)[0] || e.name), w: d.title, d });
        n++;
        if (batch.length >= 200) await flush();
      }
    }
    await flush();
    return n;
  }
  if (/\.csv$/i.test(name)) {
    const r = fromCSV(await file.text(), name);
    if (!r) return 0;
    await sink.deck(r.deck, r.words); await sink.prog(r.prog);
    return 1;
  }
  if (/\.md$/i.test(name)) {
    const d = parsePage(await file.text());
    if (!d.title || !hasDetail(d)) return 0;
    await sink.detail([{ deck: '', w: d.title, d }]);
    return 1;
  }
  let ok = 0, words = [], prog = [], det = [], deck = '';
  const flush = async () => {
    if (words.length) await sink.deck(deck, words);
    if (prog.length) await sink.prog(prog);
    if (det.length) await sink.detail(det);
    words = []; prog = []; det = [];
  };
  for await (const line of readLines(file)) {
    let o;
    try { o = JSON.parse(line); } catch { if (!ok) return 0; continue; }
    if (o.vocabank) { ok = 1; await sink.meta?.(o); continue; }
    if (!ok) return 0;
    if (o.deck && !o.d) { await flush(); deck = o.deck; }
    else if (o.p) prog.push(o.p);
    else if (o.gal) await sink.gal?.(o.gal);
    else if (o.gal2) await sink.gal2?.(o.gal2);
    else if (o.syl) await sink.syl?.(o.syl);
    else if (o.det) { det.push(o.det); if (det.length >= 200) await flush(); } // 単語を先に入れる（つづりが同じ別レベルの単語に、解説が入ってしまわないように）
    else if (o.w) words.push(o);
  }
  await flush();
  return ok;
}

// ---------- 鍵つきの単語データ（合言葉がないと読めない）----------
/** 合言葉のゆれ（大文字・空白・ハイフン・見間違えやすい文字）をそろえる */
export const keyText = s => String(s).normalize('NFKC').toLowerCase().replace(/[^0-9a-z]/g, '').replace(/o/g, '0').replace(/[il]/g, '1');
export async function packKey(text, salt) {
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(keyText(text)), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 200000 }, k, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}
/** 鍵を開ける。合言葉が違えば null */
export async function openPack(buf, text) {
  const b = new Uint8Array(buf);
  try { return await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(16, 28) }, await packKey(text, b.slice(0, 16)), b.slice(28)); } catch { return null; }
}

/** くわしい解説は重いので、20語ずつの小さい鍵つきファイル（more/番号.bin）に分けてある。鍵は全部で1つ */
export const moreKey = text => packKey(text, new TextEncoder().encode('vocabank-more-01'));
export async function openMore(buf, key) {
  const b = new Uint8Array(buf), z = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12) }, key, b.slice(12));
  return JSON.parse(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
}
/** 最初から入っている分（d）に、くわしい解説（x）を足す */
export function addMore(d, x) {
  const { why = {}, ...o } = x; for (const k of ['syn', 'ant', 'der']) (d[k] || []).forEach((r, i) => { r[2] = why[k]?.[i] || r[2] || ''; });
  return Object.assign(d, o, { full: 1 });
}

// ---------- ことばの銀河（近い意味と反対の意味の集まり）----------
export const starKey = s => s.normalize('NFKC').toLowerCase().replace(/[’‘]/g, "'").replace(/\b(sth\/sb|sb\/sth|sth|sb)\b/g, '').replace(/[.?!…,]+$/, '').replace(/\s+/g, ' ').trim();
/** つづりの小さなちがい（be・a・the が付く、ハイフン、one's と your）をそろえる。星の言葉と単語帳の見出しを照らし合わせる用 */
export const looseKey = s => { const k = starKey(s).replace(/\b(?:one|someone|somebody|your|my|his|her|their)(?:'s)?\b/g, "one's"), t = k.replace(/^(?:an?|the) /, '').replace(/^be (?=\S+[ -]\S)/, ''); return /\b(?:sth|sb)\b/i.test(s) ? `=${k}` : t.replace(/[\s-]+/g, ''); }; // 間に sth・sb が入る表現は、意味の変わることが多いのでそろえない（break-in と break sth in）
/** 単語帳にない星の言葉のページが入っているファイル（tools/stars.mjs が作る more/s番号.bin） */
export const starFile = key => `s${hash(key) % 320}`;
/** 「中心=意味;近い順に…|反対の中心=意味;…」→ {a:[{w,j}], b:[{w,j}]} */
export function parseGalaxy(line) {
  const side = t => (t || '').split(';').filter(Boolean).map(x => { const i = x.indexOf('='); return { w: x.slice(0, i).trim(), j: x.slice(i + 1).trim() }; });
  const [a, b] = line.split('|'); return { a: side(a), b: side(b) };
}
/** 単語 → いちばん中心に近い銀河。同じ近さなら、先に並んでいるほう（教材の関連語から作ったもの）を使う */
export function galaxyIndex(list) {
  const m = new Map();
  list.forEach((g, i) => [g.a, g.b].forEach((side, k) => side.forEach((x, n) => { const key = starKey(x.w), r = n * 2 + k, old = m.get(key); if (!old || r < old.r) m.set(key, { i, r }); })));
  return m;
}

// ---------- 解説の文章を、読みやすい形に分ける（中身は変えず、見せ方のためだけに切り分ける）----------
const EMOJI = /[\u{1F000}-\u{1FAFF}\u2300-\u23FF\u2600-\u2604\u2607-\u27BF\u2B00-\u2BFF\u200D\uFE0F\uFE0E\u20E3]+/gu;
/** 文の途中の絵文字を外す（目が止まるため）。❓❗は記号に戻す。brk を付けると、句点がわりの絵文字を「。」にする */
export const tidy = (t, brk) => String(t || '').replace(/(?<=[はがを])[❓❔❗❕]\uFE0F?/g, '').replace(/[❓❔]\uFE0F?/g, '？').replace(/[❗❕]\uFE0F?/g, '！')
  .replace(EMOJI, (m, i, s) => (brk && /[^\s。、！？!?「（(]$/.test(s.slice(0, i)) && /^\s*[^\s。、！？!?」）)をがのはにでとも]/.test(s.slice(i + m.length)) ? '。' : ''))
  .replace(/？{2,}/g, '？').replace(/！{2,}/g, '！').replace(/[ \u3000]+(?=[。、！？」）]|$)/g, '').replace(/^([^「]*)」$/, '$1').trim();
/** 文ごとに分ける。「」や（）の中では切らない */
export function sentences(t) {
  const out = []; let d = 0, s = '';
  for (const c of String(t || '')) { s += c; if ('「『（(【'.includes(c)) d++; else if ('」』）)】'.includes(c)) d = Math.max(0, d - 1); else if (!d && ('。！？'.includes(c) || c === '\n')) { if (s.trim()) out.push(s.trim()); s = ''; } }
  if (s.trim()) out.push(s.trim());
  return out.reduce((a, x) => { if (/^[。！？]+$/.test(x) && a.length) a[a.length - 1] += x; else a.push(x); return a; }, []);
}
const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/['’]/g, "['’]");
const NAME = w => { const s = w.replace(/\s+(?:sth|sb|something|someone)\.?$/i, ''); return `[「『]?(?:${rx(w)}${s !== w ? `|${rx(s)}` : ''})(?:\\s*[（(][^）)]*[）)])?[」』]?(?:\\s*[（(][^）)]*[）)])?`; };
/** 「A が…なのに対し、B は…」を、B の説明・A との比較・補足に分ける。分けられない文は、そのまま b に入れる */
export function versus(w, x, t) {
  const [first = '', ...more] = sentences(tidy(t)); let a = '', b = first;
  const X = `(?:${NAME(x)}|こちら|この表現)`, top = new RegExp(`^${X}は、?`, 'i');
  const m = new RegExp(`^${NAME(w)}(?:が|は|も|の(?=「))(.+?)、(?:逆に)?(?=${X}(?:は|が|も|の|に|で|だと|を))`, 'i').exec(first);
  if (m) { const cut = m[1].replace(/(?:のに対して?|に対して?|のに比べて?|に比べて?|一方で?|のなら|なら|とすれば|であれば|としたら|だとすると|場合|の?ですが|ますが|だが|けど|が)$/, ''); if (cut !== m[1] && cut.length > 3) { a = cut.replace(/(ニュアンス|意味|感じ|表現|イメージ|言葉|もの|的|」)な$/, '$1'); b = first.slice(m[0].length); } }
  return { a, b: b.replace(top, ''), more: more.join('') };
}
/** 意味の広がりの1行を、[絵文字, 意味, 英語, 日本語] に分ける */
export const branch = t => { const [, em, tt] = /^([^\p{L}\p{N}「（(〜~]*)(.*)$/su.exec(t.t), [, en, ja = ''] = /^(.*?)(?:\s*[（(]([^()（）]*[ぁ-んァ-ヶ一-龠々].*)[)）][.。]?)?$/s.exec(t.e || ''); return [em.trim(), tt, en, ja]; };
/** 語源の文を、文ごとに。頭の「〜の語源は」は、見出しと同じなので外す */
export const origin = t => sentences(tidy(t).replace(/^「?[^「」]*?」?の語源は、?/, ''));
/** 例えば「英語の文」って言うと… → [英語の文, 残り]。英語の例がなければ null */
export const sampled = t => { const m = /^例えば、?「([^「」ぁ-んァ-ヶ一-龠]{6,})」(?:、)?(.*)$/s.exec(tidy(t)); return m && /[a-z]{2}/i.test(m[1]) ? [m[1].trim(), m[2]] : null; };
