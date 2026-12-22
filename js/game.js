// ゲームのルール（見た目に関係ないところ）。
// 前半：ただの計算（node でテストできる）／後半：進行役（先生）の操作
(function (root) {
  'use strict';

  const MAX_ROOM = 5;   // 1つの班の上限
  const MIN_ROOM = 2;   // これより少ない班は問題に入れない
  const DEFAULTS = { phase: 'lobby', stage: 1, round: 0, goal: 3, roomCount: 6, duration: 120 };
  // 答え合わせの時間わり（ミリ秒）。子どもの画面と先生の画面で同じ時こくに めくれる
  const TIMING = { FLIP_START: 800, FLIP_GAP: 700, RESULT_AFTER: 900, CHAMP_AT: 8000 };

  // お題の見本（先生の画面の「見本の お題を 入れる」で足される）
  const DEFAULT_TOPICS = [
    { text: '給食で 出たら うれしい メニュー', lo: 'ぜんぜん', hi: 'さいこう' },
    { text: '冬休みに やりたいこと', lo: 'ぜんぜん', hi: 'ぜったい やりたい' },
    { text: 'もらって うれしい プレゼント', lo: 'ふつう', hi: 'さいこう' },
    { text: '強そうな 生き物', lo: 'よわい', hi: 'つよい' },
    { text: '行ってみたい 場所', lo: 'べつに', hi: 'ぜったい 行きたい' },
    { text: '朝 起きるのが つらい日', lo: 'へいき', hi: 'つらい' }
  ];

  // ---------- ただの計算 ----------
  function shuffle(list, rnd) {
    rnd = rnd || Math.random;
    const a = list.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  // 1〜100 から、かぶらない数字を1人1つ配る
  function deal(uids, rnd) {
    const nums = [];
    for (let n = 1; n <= 100; n++) nums.push(n);
    const picked = shuffle(nums, rnd);
    const hands = {};
    uids.forEach(function (u, i) { hands[u] = picked[i]; });
    return hands;
  }
  // ならびが 小さい順に なっているか
  function judge(order, nums) {
    for (let i = 1; i < order.length; i++) {
      if (!(nums[order[i - 1]] < nums[order[i]])) return false;
    }
    return order.length > 0;
  }
  // uid のカードを to 番目（0から）へ動かした ならびを返す
  function moveInOrder(order, uid, to) {
    const a = order.slice();
    const from = a.indexOf(uid);
    if (from < 0) return a;
    a.splice(from, 1);
    a.splice(Math.max(0, Math.min(a.length, to)), 0, uid);
    return a;
  }
  // その班のメンバー（入った順）。[uid, 子どもの記録] のならび
  function membersOf(players, room) {
    return Object.keys(players || {})
      .filter(function (u) { return players[u] && players[u].name && Number(players[u].room) === Number(room); })
      .sort(function (a, b) { return (players[a].joinedAt || 0) - (players[b].joinedAt || 0); })
      .map(function (u) { return [u, players[u]]; });
  }
  // ただのランダムの席がえ（くらべる用。本番は下の splitFresh）
  function splitSimple(uids, roomCount, rnd) {
    const k = roomsFor(uids.length, roomCount);
    const out = {};
    shuffle(uids, rnd).forEach(function (u, i) { out[u] = (i % k) + 1; });
    return out;
  }
  // 席がえで使う班の数：どの班も3人以上になるように、人数が少ないときは班をへらす
  function roomsFor(n, roomCount) {
    return Math.max(1, Math.min(roomCount, Math.floor(n / 3)));
  }
  function pairKey(a, b) { return a < b ? a + '|' + b : b + '|' + a; }
  // 「だれとだれが同じ班だったか」に、今の班の組を足したものを返す（元は書きかえない）
  function addHistory(history, players) {
    const out = Object.assign({}, history || {});
    const byRoom = {};
    Object.keys(players || {}).forEach(function (u) {
      const p = players[u];
      if (!p || !p.name) return;
      (byRoom[p.room] = byRoom[p.room] || []).push(u);
    });
    Object.keys(byRoom).forEach(function (r) {
      const m = byRoom[r];
      for (let i = 0; i < m.length; i++) for (let j = i + 1; j < m.length; j++) {
        const k = pairKey(m[i], m[j]);
        out[k] = (out[k] || 0) + 1;
      }
    });
    return out;
  }
  // 分け方の「重なりの点」。同じ人と何回も同じ班になるほど重くなる（0なら全員が初めての人どうし）
  function overlapCost(groups, history) {
    let c = 0;
    groups.forEach(function (g) {
      for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
        const t = (history || {})[pairKey(g[i], g[j])] || 0;
        c += t * t;
      }
    });
    return c;
  }
  // 本番の席がえ：ランダムに分けてから、2人を入れかえて重なりがへるなら入れかえる、をくり返す。
  // 人数はなるべく同じ（差は1人まで）。もどり値は { uid: 班の番号 }
  function splitFresh(uids, roomCount, history, rnd) {
    rnd = rnd || Math.random;
    history = history || {};
    const n = uids.length;
    if (!n) return {};
    const k = roomsFor(n, roomCount);
    const met = function (a, b) { const t = history[pairKey(a, b)] || 0; return t * t; };
    const withGroup = function (u, g, skip) {
      let c = 0;
      for (let i = 0; i < g.length; i++) if (i !== skip) c += met(u, g[i]);
      return c;
    };
    let best = null, bestCost = Infinity;
    for (let t = 0; t < 12 && bestCost > 0; t++) {
      const groups = [];
      for (let i = 0; i < k; i++) groups.push([]);
      shuffle(uids, rnd).forEach(function (u, i) { groups[i % k].push(u); });
      let improved = true, guard = 0;
      while (improved && guard++ < 80) {
        improved = false;
        for (let a = 0; a < k; a++) for (let b = a + 1; b < k; b++) {
          const A = groups[a], B = groups[b];
          for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) {
            const before = withGroup(A[i], A, i) + withGroup(B[j], B, j);
            const after = withGroup(B[j], A, i) + withGroup(A[i], B, j);
            if (after < before) { const x = A[i]; A[i] = B[j]; B[j] = x; improved = true; }
          }
        }
      }
      const cost = overlapCost(groups, history);
      if (cost < bestCost) { best = groups; bestCost = cost; }
    }
    const nums = [];
    for (let i = 1; i <= k; i++) nums.push(i);
    const label = shuffle(nums, rnd);
    const out = {};
    best.forEach(function (g, i) { g.forEach(function (u) { out[u] = label[i]; }); });
    return out;
  }
  // 順位：点が多い順。同じ点は同じ順位（1位・1位・3位…）
  function rankRooms(rooms, roomCount) {
    const list = [];
    for (let r = 1; r <= roomCount; r++) list.push({ room: r, score: ((rooms || {})[r] && rooms[r].score) || 0 });
    list.sort(function (a, b) { return b.score - a.score || a.room - b.room; });
    list.forEach(function (x, i) { x.rank = i > 0 && list[i - 1].score === x.score ? list[i - 1].rank : i + 1; });
    return list;
  }
  // 残り時間（ミリ秒）。一時停止中は止めたときの残り
  function timeLeft(game, now) {
    if (game.pausedLeft != null) return Math.max(0, game.pausedLeft);
    return Math.max(0, (game.startAt || 0) + game.duration * 1000 - now);
  }

  // Firebase から読んだ値を、テストモードと同じ形にもどす。
  // Firebase は 1・2・3… と番号がならぶ入れ物（班ごとのデータ）を「0番がぬけた ならび」にして返すので、
  // ぬけのある ならびは { 番号: 中身 } にもどす。ぬけのない ならび（カードの順・お題リスト）は そのまま
  function fromDb(v) {
    if (Array.isArray(v)) {
      let holes = false;
      for (let i = 0; i < v.length; i++) if (v[i] == null) { holes = true; break; }
      if (!holes) return v.map(fromDb);
      const o = {};
      v.forEach(function (x, i) { if (x != null) o[i] = fromDb(x); });
      return o;
    }
    if (v && typeof v === 'object') {
      const o = {};
      Object.keys(v).forEach(function (k) { o[k] = fromDb(v[k]); });
      return o;
    }
    return v === undefined ? null : v;
  }

  // ---------- 進行役（先生）の操作 ----------
  function st() { return root.NBStore; }
  async function loadGame() {
    return Object.assign({}, DEFAULTS, (await st().get('game')) || {});
  }

  // お題を出してスタート（最初・次のお題・席がえのあと、どれも これ）
  async function startRound() {
    const game = await loadGame();
    if (game.phase === 'play' || game.phase === 'end') return { ok: false, reason: 'phase' };
    const players = (await st().get('players')) || {};
    const oldRooms = (await st().get('rooms')) || {};
    const topics = (await st().get('topics')) || [];
    const idx = (game.topicIndex == null ? -1 : game.topicIndex) + 1;
    if (idx >= topics.length) return { ok: false, reason: 'notopic' };

    const rooms = {}, hands = {}, upd = {};
    let playing = 0;
    for (let r = 1; r <= game.roomCount; r++) {
      const mem = membersOf(players, r).filter(function (m) { return m[1].online !== false; });
      const score = (oldRooms[r] && oldRooms[r].score) || 0;
      if (mem.length >= MIN_ROOM) {
        const uids = mem.map(function (m) { return m[0]; });
        const names = {};
        mem.forEach(function (m) { names[m[0]] = m[1].name; });
        rooms[r] = { order: shuffle(uids), names: names, decided: false, score: score };
        hands[r] = deal(uids);
        playing++;
      } else {
        rooms[r] = { score: score };
      }
    }
    if (!playing) return { ok: false, reason: 'noplayers' };
    Object.keys(players).forEach(function (u) {
      if (players[u].arrived === false) upd['players/' + u + '/arrived'] = true;
    });
    const next = Object.assign({}, game, {
      phase: 'play', round: game.round + 1, topicIndex: idx, topic: topics[idx], startAt: st().now()
    });
    delete next.pausedLeft; delete next.winners; delete next.revealAt;
    upd.game = next; upd.rooms = rooms; upd.hands = hands; upd.reveal = null;
    await st().update('', upd);
    return { ok: true };
  }

  // 早めに終わらせる（残り時間を0にする → 各端末が自動で決定する）
  async function endEarly() {
    const game = await loadGame();
    if (game.phase !== 'play') return { ok: false };
    await st().update('game', { startAt: st().now() - game.duration * 1000, pausedLeft: null });
    return { ok: true };
  }

  // 答え合わせ：数字を公開して、成功した班に1点
  async function reveal() {
    const game = await loadGame();
    if (game.phase !== 'play') return { ok: false };
    const rooms = (await st().get('rooms')) || {};
    const hands = (await st().get('hands')) || {};
    const open = {}, winners = [];
    Object.keys(rooms).forEach(function (r) {
      const room = rooms[r];
      if (Array.isArray(room.order) && room.order.length) {
        const nums = hands[r] || {};
        const ok = judge(room.order, nums);
        room.result = ok ? 'ok' : 'ng';
        room.decided = true;
        if (ok) room.score = (room.score || 0) + 1;
        open[r] = nums;
      }
      if ((room.score || 0) >= game.goal) winners.push(Number(r));
    });
    const next = Object.assign({}, game, { phase: 'reveal', revealAt: st().now() });
    delete next.pausedLeft;
    if (winners.length) next.winners = winners; else delete next.winners;
    await st().update('', { game: next, rooms: rooms, reveal: open });
    return { ok: true, winners: winners };
  }

  // 一時停止・つづける・のばす
  async function pause() {
    const game = await loadGame();
    if (game.phase !== 'play' || game.pausedLeft != null) return { ok: false };
    const left = timeLeft(game, st().now());
    if (left <= 0) return { ok: false };
    await st().update('game', { pausedLeft: left });
    return { ok: true };
  }
  async function resume() {
    const game = await loadGame();
    if (game.phase !== 'play' || game.pausedLeft == null) return { ok: false };
    await st().update('game', { startAt: st().now() - (game.duration * 1000 - game.pausedLeft), pausedLeft: null });
    return { ok: true };
  }
  async function extend(sec) {
    const game = await loadGame();
    if (game.phase !== 'play' || timeLeft(game, st().now()) <= 0) return { ok: false };
    if (game.pausedLeft != null) await st().update('game', { pausedLeft: game.pausedLeft + sec * 1000 });
    else await st().update('game', { startAt: game.startAt + sec * 1000 });
    return { ok: true };
  }

  // 席がえ：つながっている子を分け直して、全員0点にもどす。
  // 席がえ中にもう1回よぶと「分け直す」（ステージの番号は進めない・同じ班だった記録も足さない）
  async function seatChange() {
    const game = await loadGame();
    if (game.phase === 'end') return { ok: false };
    const again = game.phase === 'move';
    const players = (await st().get('players')) || {};
    let history = (await st().get('history')) || {};
    if (!again) history = addHistory(history, players);
    const uids = Object.keys(players).filter(function (u) { return players[u].name && players[u].online !== false; });
    const plan = splitFresh(uids, game.roomCount, history);
    const upd = {};
    uids.forEach(function (u) {
      // prev は「いま すわっている班」。分け直しのとき、まだ動いていない子は元のまま
      if (!again || players[u].arrived !== false) upd['players/' + u + '/prev'] = players[u].room;
      upd['players/' + u + '/room'] = plan[u];
      upd['players/' + u + '/arrived'] = false;
    });
    const rooms = {};
    for (let r = 1; r <= game.roomCount; r++) rooms[r] = { score: 0 };
    const next = Object.assign({}, game, { phase: 'move', stage: game.stage + (again ? 0 : 1) });
    delete next.pausedLeft; delete next.winners; delete next.revealAt;
    upd.game = next; upd.rooms = rooms; upd.hands = null; upd.reveal = null; upd.history = history;
    await st().update('', upd);
    return { ok: true, plan: plan };
  }

  // おわりにする
  async function endGame() {
    const game = await loadGame();
    const next = Object.assign({}, game, { phase: 'end' });
    delete next.pausedLeft;
    await st().set('game', next);
    return { ok: true };
  }

  // 新しいゲームにする（お題リストだけ残して、全部消す）
  async function newGame() {
    await st().update('', { game: null, players: null, rooms: null, hands: null, reveal: null, history: null });
    return { ok: true };
  }

  // 先生が子どもを べつの班へ動かす・班から出す。
  // できるのは「じゅんび」と「席がえ中」だけ（話し合い・答え合わせの最中は、配った数字とカードがずれるため）
  async function movePlayer(uid, room) {
    const game = await loadGame();
    if (game.phase !== 'lobby' && game.phase !== 'move') return { ok: false, reason: 'phase' };
    room = Number(room);
    if (!(room >= 1 && room <= game.roomCount)) return { ok: false, reason: 'room' };
    const players = (await st().get('players')) || {};
    const p = players[uid];
    if (!p || !p.name) return { ok: false, reason: 'gone' };
    if (Number(p.room) === room) return { ok: true };
    const mem = membersOf(players, room);
    if (mem.length >= MAX_ROOM) return { ok: false, reason: 'full' };
    if (mem.some(function (m) { return m[1].name === p.name; })) return { ok: false, reason: 'dup' };
    const upd = { room: room };
    if (game.phase === 'move') {
      // 席がえ中：行き先が変わったので「着いたよ」をもう1回。もう着いていた子は、そこが「いま すわっている班」
      if (p.arrived !== false) upd.prev = Number(p.room);
      upd.arrived = false;
    }
    await st().update('players/' + uid, upd);
    return { ok: true };
  }
  async function removePlayer(uid) {
    const game = await loadGame();
    if (game.phase !== 'lobby' && game.phase !== 'move') return { ok: false, reason: 'phase' };
    await st().set('players/' + uid, null);
    return { ok: true };
  }

  // 設定：話し合いの時間（秒）・班の数・ゴールの点
  async function setSettings(patch) {
    const game = await loadGame();
    const upd = {};
    if (patch.duration != null) {
      if (game.phase === 'play') return { ok: false, reason: 'phase' };
      upd.duration = Math.max(30, Math.min(600, Math.round(patch.duration / 30) * 30));
    }
    if (patch.goal != null) upd.goal = Math.max(1, Math.min(5, Math.round(patch.goal)));
    if (patch.roomCount != null) {
      const n = patch.roomCount === 5 ? 5 : 6;
      const players = (await st().get('players')) || {};
      if (n < game.roomCount && membersOf(players, 6).length) return { ok: false, reason: 'room6' };
      upd.roomCount = n;
    }
    await st().update('game', upd);
    return { ok: true };
  }

  // お題リスト。もう出したお題（topicIndex まで）は動かさない
  function cleanTopic(t) {
    const cut = function (s, n) { return String(s || '').replace(/\s+/g, ' ').trim().slice(0, n); };
    const out = { text: cut(t.text, 30) };
    const lo = cut(t.lo, 10), hi = cut(t.hi, 10);
    if (lo && hi) { out.lo = lo; out.hi = hi; }
    return out;
  }
  async function editTopics(fn) {
    const game = await loadGame();
    const used = game.topicIndex == null ? -1 : game.topicIndex;
    const list = (await st().get('topics')) || [];
    const next = fn(list.slice(), used);
    if (!next) return { ok: false };
    await st().set('topics', next.length ? next : null);
    return { ok: true };
  }
  function addTopic(t) {
    const c = cleanTopic(t);
    if (!c.text) return Promise.resolve({ ok: false });
    return editTopics(function (list) { list.push(c); return list; });
  }
  function removeTopic(i) {
    return editTopics(function (list, used) {
      if (i <= used || i >= list.length) return null;
      list.splice(i, 1);
      return list;
    });
  }
  function moveTopic(i, d) {
    return editTopics(function (list, used) {
      const j = i + d;
      if (i <= used || j <= used || i >= list.length || j >= list.length) return null;
      const x = list[i]; list[i] = list[j]; list[j] = x;
      return list;
    });
  }
  function addSampleTopics() {
    return editTopics(function (list) { return list.concat(DEFAULT_TOPICS); });
  }

  const NB = {
    MAX_ROOM: MAX_ROOM, MIN_ROOM: MIN_ROOM, DEFAULTS: DEFAULTS, DEFAULT_TOPICS: DEFAULT_TOPICS, TIMING: TIMING,
    shuffle: shuffle, deal: deal, judge: judge, moveInOrder: moveInOrder, membersOf: membersOf,
    splitSimple: splitSimple, splitFresh: splitFresh, roomsFor: roomsFor, addHistory: addHistory, overlapCost: overlapCost,
    rankRooms: rankRooms, timeLeft: timeLeft, fromDb: fromDb,
    gm: {
      startRound: startRound, endEarly: endEarly, reveal: reveal, pause: pause, resume: resume, extend: extend,
      seatChange: seatChange, endGame: endGame, newGame: newGame, setSettings: setSettings,
      movePlayer: movePlayer, removePlayer: removePlayer,
      addTopic: addTopic, removeTopic: removeTopic, moveTopic: moveTopic, addSampleTopics: addSampleTopics
    }
  };
  root.NB = NB;
  if (typeof module !== 'undefined' && module.exports) module.exports = NB;
})(typeof window !== 'undefined' ? window : globalThis);
