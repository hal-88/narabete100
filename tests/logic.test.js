// ルールの小さいテスト。使い方： node tests/logic.test.js
const assert = require('assert');
const NB = require('../js/game.js');

// 配る数字：1〜100・班の中で かぶらない
for (let t = 0; t < 2000; t++) {
  const uids = ['a', 'b', 'c', 'd', 'e'];
  const h = NB.deal(uids);
  const nums = uids.map(u => h[u]);
  assert.strictEqual(new Set(nums).size, 5, '数字がかぶった');
  nums.forEach(n => assert.ok(Number.isInteger(n) && n >= 1 && n <= 100, 'はんいの外: ' + n));
}
// 1 と 100 も出る（はしの数字がぬけていない）
{
  const seen = new Set();
  for (let t = 0; t < 4000; t++) Object.values(NB.deal(['a', 'b', 'c', 'd', 'e'])).forEach(n => seen.add(n));
  assert.ok(seen.has(1) && seen.has(100), '1 か 100 が出ない');
  assert.strictEqual(seen.size, 100, '出ない数字がある');
}

// 答え合わせ
assert.strictEqual(NB.judge(['a', 'b', 'c'], { a: 3, b: 40, c: 99 }), true);
assert.strictEqual(NB.judge(['a', 'b', 'c'], { a: 3, b: 99, c: 40 }), false);
assert.strictEqual(NB.judge(['a', 'b'], { a: 50, b: 49 }), false);
assert.strictEqual(NB.judge(['a', 'b'], { a: 49, b: 50 }), true);
assert.strictEqual(NB.judge(['a', 'b'], { a: 49 }), false, '数字がない子がいたら成功にしない');
assert.strictEqual(NB.judge([], {}), false);

// カードを動かす
assert.deepStrictEqual(NB.moveInOrder(['a', 'b', 'c', 'd'], 'a', 2), ['b', 'c', 'a', 'd']);
assert.deepStrictEqual(NB.moveInOrder(['a', 'b', 'c', 'd'], 'd', 0), ['d', 'a', 'b', 'c']);
assert.deepStrictEqual(NB.moveInOrder(['a', 'b', 'c'], 'b', 1), ['a', 'b', 'c']);
assert.deepStrictEqual(NB.moveInOrder(['a', 'b', 'c'], 'a', 99), ['b', 'c', 'a']);
assert.deepStrictEqual(NB.moveInOrder(['a', 'b', 'c'], 'x', 0), ['a', 'b', 'c'], 'いない子は動かさない');
{
  const src = ['a', 'b', 'c'];
  NB.moveInOrder(src, 'a', 2);
  assert.deepStrictEqual(src, ['a', 'b', 'c'], '元のならびを書きかえない');
}

// 班のメンバー（入った順・名前のない記録は数えない）
{
  const players = {
    x: { name: 'みお', room: 1, joinedAt: 30 },
    y: { name: 'りく', room: 1, joinedAt: 10 },
    z: { name: 'ゆい', room: 2, joinedAt: 5 },
    w: { online: false }
  };
  assert.deepStrictEqual(NB.membersOf(players, 1).map(m => m[0]), ['y', 'x']);
  assert.deepStrictEqual(NB.membersOf(players, 3), []);
}

// かりの席がえ：全員がどこかの班に入る・班の人数の差は1人まで
for (let n = 3; n <= 36; n++) {
  const uids = Array.from({ length: n }, (_, i) => 'p' + i);
  const plan = NB.splitSimple(uids, 6);
  assert.strictEqual(Object.keys(plan).length, n);
  const count = {};
  Object.values(plan).forEach(r => { count[r] = (count[r] || 0) + 1; });
  const sizes = Object.values(count);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, n + '人：人数がかたよった');
  Object.keys(count).forEach(r => assert.ok(r >= 1 && r <= 6));
}

// ---------- 席がえ（本番の分け方） ----------
// 毎回同じ結果になるように、たねつきの乱数を使う
function seeded(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const groupsOf = plan => {
  const g = {};
  Object.keys(plan).forEach(u => { (g[plan[u]] = g[plan[u]] || []).push(u); });
  return Object.values(g);
};
const asPlayers = plan => {
  const p = {};
  Object.keys(plan).forEach(u => { p[u] = { name: u, room: plan[u] }; });
  return p;
};

// 全員がどこかの班に入る・班の番号は 1〜班の数・人数の差は1人まで・3〜5人におさまる
for (const roomCount of [5, 6]) {
  for (let n = 1; n <= 36; n++) {
    const uids = Array.from({ length: n }, (_, i) => 'p' + String(i).padStart(2, '0'));
    const plan = NB.splitFresh(uids, roomCount, {}, seeded(n * 10 + roomCount));
    assert.strictEqual(Object.keys(plan).length, n, n + '人：入っていない子がいる');
    Object.values(plan).forEach(r => assert.ok(Number.isInteger(r) && r >= 1 && r <= roomCount, n + '人：班の番号がおかしい ' + r));
    const sizes = groupsOf(plan).map(g => g.length);
    assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, n + '人：人数がかたよった ' + sizes);
    if (n >= 3 && n <= roomCount * 5) {
      sizes.forEach(s => assert.ok(s >= 3 && s <= 5, n + '人・' + roomCount + '班：3〜5人におさまらない ' + sizes));
    }
  }
}
assert.deepStrictEqual(NB.splitFresh([], 6, {}), {}, 'だれもいないとき');

// 同じ班だった記録：組ごとに1回ずつ数える・元を書きかえない・名前のない記録は数えない
{
  const h0 = { 'a|b': 1 };
  const h1 = NB.addHistory(h0, { b: { name: 'B', room: 1 }, a: { name: 'A', room: 1 }, c: { name: 'C', room: 1 }, d: { name: 'D', room: 2 }, e: { room: 1 } });
  assert.deepStrictEqual(h1, { 'a|b': 2, 'a|c': 1, 'b|c': 1 });
  assert.deepStrictEqual(h0, { 'a|b': 1 }, '元の記録を書きかえない');
  assert.strictEqual(NB.overlapCost([['a', 'b', 'c'], ['d']], h1), 4 + 1 + 1);
}

// 30人・6班：1回目の席がえは「全員が初めての人どうし」にできる（5人の班が6つ → 元の班から1人ずつ）
for (let seed = 1; seed <= 20; seed++) {
  const uids = Array.from({ length: 30 }, (_, i) => 'p' + String(i).padStart(2, '0'));
  const first = {};
  uids.forEach((u, i) => { first[u] = Math.floor(i / 5) + 1; });
  const hist = NB.addHistory({}, asPlayers(first));
  const plan = NB.splitFresh(uids, 6, hist, seeded(seed));
  assert.strictEqual(NB.overlapCost(groupsOf(plan), hist), 0, 'たね ' + seed + '：1回目の席がえで同じ人と重なった');
}

// 席がえを4回つづける：ただのランダムより、同じ人との重なりがずっと少ない
for (const n of [18, 24, 30, 33]) {
  const uids = Array.from({ length: n }, (_, i) => 'p' + String(i).padStart(2, '0'));
  const run = (split, seed) => {
    const rnd = seeded(seed);
    let plan = {}, hist = {}, total = 0;
    uids.forEach((u, i) => { plan[u] = (i % 6) + 1; });
    for (let s = 0; s < 4; s++) {
      hist = NB.addHistory(hist, asPlayers(plan));
      plan = split(uids, hist, rnd);
      total += groupsOf(plan).reduce((c, g) => {
        for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) if (hist[g[i] < g[j] ? g[i] + '|' + g[j] : g[j] + '|' + g[i]]) c++;
        return c;
      }, 0);
    }
    return total;
  };
  let fresh = 0, simple = 0;
  for (let seed = 1; seed <= 10; seed++) {
    fresh += run((u, h, r) => NB.splitFresh(u, 6, h, r), seed);
    simple += run((u, h, r) => NB.splitSimple(u, 6, r), seed);
  }
  console.log('  ' + n + '人・席がえ4回の重なり（10回の平均）：本番 ' + (fresh / 10).toFixed(1) + ' 組／ただのランダム ' + (simple / 10).toFixed(1) + ' 組');
  assert.ok(fresh < simple * 0.5, n + '人：重なりがへっていない');
}

// 順位：同じ点は同じ順位
assert.deepStrictEqual(
  NB.rankRooms({ 1: { score: 1 }, 2: { score: 3 }, 3: { score: 1 }, 5: { score: 0 } }, 5).map(x => [x.room, x.rank]),
  [[2, 1], [1, 2], [3, 2], [4, 4], [5, 4]]
);

// 残り時間
assert.strictEqual(NB.timeLeft({ startAt: 1000, duration: 120 }, 61000), 60000);
assert.strictEqual(NB.timeLeft({ startAt: 1000, duration: 120 }, 999999), 0);
assert.strictEqual(NB.timeLeft({ startAt: 1000, duration: 120, pausedLeft: 45000 }, 999999), 45000, '一時停止中は止めたときの残り');

// Firebase から読んだ値の形をもどす（班ごとのデータは 0番がぬけた ならびで返ってくる）
{
  const rooms = [undefined, { order: ['a', 'b'], names: { a: 'みお', b: 'りく' }, score: 1 }, { score: 0 }];
  const back = NB.fromDb(rooms);
  assert.deepStrictEqual(Object.keys(back), ['1', '2'], '班の番号がずれた');
  assert.deepStrictEqual(back[1].order, ['a', 'b'], 'カードの順は ならびのまま');
  assert.strictEqual(Array.isArray(back), false);
  const sparse = []; sparse[1] = { a: 12 }; sparse[2] = { b: 80 }; // snapshot.val() と同じ「あな」のある ならび
  assert.deepStrictEqual(NB.fromDb(sparse), { 1: { a: 12 }, 2: { b: 80 } });
  assert.deepStrictEqual(NB.fromDb({ 5: { a: 1 } }), { 5: { a: 1 } });
  assert.deepStrictEqual(NB.fromDb([{ text: 'お題' }, { text: 'お題2' }]), [{ text: 'お題' }, { text: 'お題2' }]);
  assert.deepStrictEqual(NB.fromDb({ winners: [2, 5], topic: { text: 'x' } }), { winners: [2, 5], topic: { text: 'x' } });
  assert.strictEqual(NB.fromDb(null), null);
  assert.strictEqual(NB.fromDb(undefined), null);
  assert.strictEqual(NB.fromDb(0), 0);
  assert.strictEqual(NB.fromDb(false), false);
}

// ---- 先生が子どもを動かす・出す（かんたんな にせのデータおき場で確かめる） ----
function fakeStore(data) {
  const parts = p => String(p).split('/').filter(Boolean);
  const pick = p => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), data);
  const put = (p, v) => {
    const ks = parts(p); let o = data;
    ks.slice(0, -1).forEach(k => { if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; });
    if (v === null) delete o[ks[ks.length - 1]]; else o[ks[ks.length - 1]] = v;
  };
  const clone = v => (v === undefined ? null : JSON.parse(JSON.stringify(v)));
  return {
    data: data, now: () => 1000,
    get: async p => clone(pick(p)),
    set: async (p, v) => put(p, v),
    update: async (p, vals) => Object.keys(vals).forEach(k => put((p ? p + '/' : '') + k, vals[k]))
  };
}
const kid = (name, room, more) => Object.assign({ name: name, room: room, online: true, arrived: true }, more || {});

(async () => {
  // じゅんび：動かせる・いっぱいの班と同じ名前の班には動かせない・出せる
  let s = fakeStore({ game: { phase: 'lobby', roomCount: 3 }, players: {
    a: kid('あ', 1), b: kid('い', 1), c: kid('あ', 2),
    f1: kid('1', 3), f2: kid('2', 3), f3: kid('3', 3), f4: kid('4', 3), f5: kid('5', 3) } });
  globalThis.NBStore = s;
  assert.deepStrictEqual(await NB.gm.movePlayer('b', 2), { ok: true });
  assert.strictEqual(s.data.players.b.room, 2);
  assert.strictEqual(s.data.players.b.arrived, true, 'じゅんびでは「着いた」のまま');
  assert.strictEqual(s.data.players.b.prev, undefined);
  assert.strictEqual((await NB.gm.movePlayer('a', 3)).reason, 'full');
  assert.strictEqual((await NB.gm.movePlayer('a', 2)).reason, 'dup');
  assert.strictEqual((await NB.gm.movePlayer('a', 4)).reason, 'room', '班の数より大きい番号');
  assert.strictEqual((await NB.gm.movePlayer('zzz', 2)).reason, 'gone');
  assert.strictEqual(s.data.players.a.room, 1, 'ことわられたら元のまま');
  assert.deepStrictEqual(await NB.gm.movePlayer('a', 1), { ok: true }, '同じ班は何もしない');
  assert.deepStrictEqual(await NB.gm.removePlayer('c'), { ok: true });
  assert.strictEqual(s.data.players.c, undefined);
  assert.deepStrictEqual(await NB.gm.movePlayer('a', 2), { ok: true }, '同じ名前の子がいなくなれば動かせる');

  // 席がえ中：着いていた子は「いまの班」を prev に入れて、もう1回「着いたよ」。まだの子は prev そのまま
  s = fakeStore({ game: { phase: 'move', roomCount: 3 }, players: {
    a: kid('あ', 1, { prev: 3 }), b: kid('い', 2, { prev: 1, arrived: false }) } });
  globalThis.NBStore = s;
  await NB.gm.movePlayer('a', 2);
  assert.deepStrictEqual([s.data.players.a.room, s.data.players.a.prev, s.data.players.a.arrived], [2, 1, false]);
  await NB.gm.movePlayer('b', 3);
  assert.deepStrictEqual([s.data.players.b.room, s.data.players.b.prev, s.data.players.b.arrived], [3, 1, false]);

  // 話し合い・答え合わせ・おわりでは動かせない・出せない
  for (const phase of ['play', 'reveal', 'end']) {
    s = fakeStore({ game: { phase: phase, roomCount: 3 }, players: { a: kid('あ', 1) } });
    globalThis.NBStore = s;
    assert.strictEqual((await NB.gm.movePlayer('a', 2)).reason, 'phase', phase);
    assert.strictEqual((await NB.gm.removePlayer('a')).reason, 'phase', phase);
    assert.strictEqual(s.data.players.a.room, 1);
  }
  console.log('ルールのテスト：ぜんぶ通った');
})().catch(e => { console.error(e); process.exit(1); });
