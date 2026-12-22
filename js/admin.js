// 先生の画面（T1〜T6）。画面の名前は docs/03-structure.md と同じ
// 進行の操作そのものは js/game.js の NB.gm。ここは「見せる」と「ボタン」だけ
(function () {
  'use strict';
  const st = window.NBStore, NB = window.NB, gm = NB.gm;
  const app = document.getElementById('app');
  const { FLIP_START, FLIP_GAP, RESULT_AFTER } = NB.TIMING;
  const CIRC = 2 * Math.PI * 132;

  const S = { ready: false, game: null, players: {}, rooms: {}, topics: [], reveal: {} };
  let screen = null, view = null, queued = false, panel = null;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const game = () => Object.assign({}, NB.DEFAULTS, S.game || {});
  const usedIndex = () => { const g = game(); return g.topicIndex == null ? -1 : g.topicIndex; };
  const nextTopic = () => S.topics[usedIndex() + 1] || null;
  const scaleText = t => (t && t.lo && t.hi ? `1 ${t.lo} から 100 ${t.hi}` : '');
  const fmt = ms => { const s = Math.ceil(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const pips = (score, goal) => { let h = ''; for (let i = 0; i < goal; i++) h += `<b${i < score ? ' class="on"' : ''}></b>`; return `<div class="pips">${h}</div>`; };
  const roomList = () => { const a = []; for (let r = 1; r <= game().roomCount; r++) a.push(r); return a; };
  const isPlaying = room => !!room && Array.isArray(room.order) && room.order.length > 0;
  const playableRooms = () => roomList().filter(r => NB.membersOf(S.players, r).filter(m => m[1].online !== false).length >= NB.MIN_ROOM);
  const label = () => { const g = game(); return `${g.stage}回戦 ${g.round}問目`; };
  // 変わったときだけ書きかえる（同じ中身で作り直すと、おしている最中のボタンが消えるため）
  const put = (el, html) => { if (el.__h !== html) { el.__h = html; el.innerHTML = html; } };

  const ICON = {
    up: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M5 15l7-7 7 7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    down: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    del: '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/></svg>'
  };

  // ---------- どの画面を出すか ----------
  function whichScreen() {
    if (!st.isAdmin()) return 'pass';
    if (!S.ready) return 'load';
    return { lobby: 'prep', play: 'run', reveal: 'open', move: 'move', end: 'end' }[game().phase] || 'prep';
  }
  function render() {
    queued = false;
    soundWatch();
    const next = whichScreen();
    if (next !== screen) {
      if (view && view.destroy) view.destroy();
      screen = next;
      view = SCREENS[next]();
    }
    if (view.update) view.update();
    if (view.tick) view.tick();
    if (panel) panel.update();
  }
  function queue() {
    if (queued) return;
    queued = true;
    Promise.resolve().then(render);
  }

  // ---------- 効果音（先生の画面だけ。電子黒板のスピーカーから1つだけ鳴らす。音のファイルは使わず その場で作る） ----------
  const SND_KEY = 'nb100.sound';
  let actx = null, soundOn = true;
  try { soundOn = localStorage.getItem(SND_KEY) !== '0'; } catch (e) { /* 何もしない */ }
  function audio() {
    if (!actx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      actx = new AC();
    }
    if (actx.state === 'suspended') actx.resume().catch(() => { /* 何もしない */ });
    return actx;
  }
  // ブラウザは、画面を1回おすまで音を出せない。どこかをおしたら音の準備をする
  document.addEventListener('pointerdown', () => { if (soundOn) audio(); }, true);
  // notes：[高さ（Hz）, 始まり（秒）, 長さ（秒）] のならび
  function tones(notes, type, vol) {
    if (!soundOn) return;
    const c = audio();
    if (!c) return;
    const t0 = c.currentTime + 0.03;
    notes.forEach(n => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'triangle';
      o.frequency.value = n[0];
      g.gain.setValueAtTime(0.0001, t0 + n[1]);
      g.gain.exponentialRampToValueAtTime(vol || 0.3, t0 + n[1] + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + n[1] + n[2]);
      o.connect(g); g.connect(c.destination);
      o.start(t0 + n[1]); o.stop(t0 + n[1] + n[2] + 0.05);
    });
  }
  const SND = {
    start: () => tones([[523, 0, .18], [659, .15, .18], [784, .3, .18], [1047, .45, .6]]),            // スタート
    ten: () => tones([[880, 0, .14], [880, .22, .14]], 'sine', .25),                                  // 残り10秒
    tick: () => tones([[660, 0, .1]], 'sine', .2),                                                    // 3・2・1
    up: () => tones([[784, 0, .2], [587, .22, .2], [392, .44, .7]]),                                  // 時間切れ
    ok: () => tones([[659, 0, .15], [784, .14, .15], [1047, .28, .15], [1319, .42, .6]]),             // 成功
    ng: () => tones([[392, 0, .3], [311, .32, .7]], 'sine', .28),                                     // ざんねん
    win: () => tones([[523, 0, .16], [523, .17, .16], [523, .34, .16], [698, .51, .34], [659, .87, .16], [698, 1.04, .16], [784, 1.21, .9],
      [392, .51, .34], [523, 1.21, .9]])                                                              // 優勝
  };
  const SND_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M4 9.5v5h3.6L13 19V5L7.6 9.5z" fill="currentColor"/><path class="wave" d="M16 9a4.2 4.2 0 010 6M18.6 6.4a8 8 0 010 11.2" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path class="mute" d="M16.5 9.5l5 5M21.5 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>';
  const sndBtn = () => `<button type="button" class="btn-s snd-toggle${soundOn ? '' : ' off'}">${SND_ICON}<span>${soundOn ? '音 あり' : '音 なし'}</span></button>`;
  document.addEventListener('click', e => {
    if (!e.target.closest || !e.target.closest('.snd-toggle')) return;
    soundOn = !soundOn;
    try { localStorage.setItem(SND_KEY, soundOn ? '1' : '0'); } catch (e2) { /* 何もしない */ }
    document.querySelectorAll('.snd-toggle').forEach(b => {
      b.classList.toggle('off', !soundOn);
      b.querySelector('span').textContent = soundOn ? '音 あり' : '音 なし';
    });
    if (soundOn) SND.tick();
  });
  // 「スタート」の音：新しい問題が始まったときだけ（画面を開いたとき・読みこみ直しでは鳴らさない）
  let sndRound = null;
  function soundWatch() {
    if (!S.ready || !st.isAdmin()) return;
    const g = game(), key = g.phase === 'play' ? g.stage + '-' + g.round : '';
    if (sndRound !== null && key && key !== sndRound) SND.start();
    sndRound = key;
  }

  // ---------- たしかめの小さい窓（おしまちがい防止） ----------
  function ask(text, okLabel) {
    return new Promise(resolve => {
      const ov = document.createElement('div');
      ov.className = 'ov';
      ov.innerHTML = `<div class="ask"><p>${esc(text)}</p><div class="ask-btns">
        <button type="button" class="btn-s no">やめる</button>
        <button type="button" class="btn-s lemon yes">${esc(okLabel)}</button></div></div>`;
      const done = v => { ov.remove(); resolve(v); };
      ov.querySelector('.no').addEventListener('click', () => done(false));
      ov.querySelector('.yes').addEventListener('click', () => done(true));
      document.body.appendChild(ov);
    });
  }
  // ---------- 子どもを動かす・出す窓（じゅんび・席がえ中で、名前をおすと開く） ----------
  function kidBox(u) {
    const p = S.players[u];
    if (!p || !p.name || document.querySelector('.ov')) return;
    const ov = document.createElement('div');
    ov.className = 'ov';
    const rooms = roomList().map(r => {
      const n = NB.membersOf(S.players, r).length, now = Number(p.room) === r;
      const full = !now && n >= NB.MAX_ROOM;
      return `<button type="button" class="btn-s${now ? ' now' : ''}" data-r="${r}"${now || full ? ' disabled' : ''}><b><span class="num">${r}</span>班</b><small>${now ? 'いま ここ' : full ? 'いっぱい' : n + '人'}</small></button>`;
    }).join('');
    ov.innerHTML = `<div class="ask kid"><p><b>${esc(p.name)}</b> さんを どの 班に しますか？</p>
      <div class="kid-rooms">${rooms}</div><p class="kid-err"></p>
      <div class="ask-btns"><button type="button" class="btn-s no">とじる</button>
        <button type="button" class="btn-s out">班から 出す</button></div></div>`;
    const WHY = { full: 'その 班は いっぱいです', dup: 'その 班に 同じ 名前の 人が います', phase: 'いまは 動かせません', gone: 'もう いません' };
    const run = async job => {
      let r;
      try { r = await job(); } catch (e) { console.warn(e); r = { ok: false }; }
      if (r && r.ok) ov.remove(); else ov.querySelector('.kid-err').textContent = WHY[r && r.reason] || 'うまく いきませんでした';
    };
    ov.querySelector('.no').addEventListener('click', () => ov.remove());
    ov.querySelector('.out').addEventListener('click', () => run(() => gm.removePlayer(u)));
    ov.querySelector('.kid-rooms').addEventListener('click', e => {
      const b = e.target.closest('button[data-r]');
      if (b && !b.disabled) run(() => gm.movePlayer(u, Number(b.dataset.r)));
    });
    document.body.appendChild(ov);
  }
  // 名前（data-u つき）をおしたら窓を開く
  function kidTap(host) {
    host.addEventListener('click', e => { const t = e.target.closest('[data-u]'); if (t) kidBox(t.dataset.u); });
  }
  async function resetAll() {
    if (!await ask('子ども・点・班を ぜんぶ 消します。お題は のこります。', '全部 消す')) return;
    await gm.newGame();
    closePanel();
  }
  async function doSeat(early) {
    if (early && !await ask('まだ ゴールの 班が いません。席がえを しますか？', '席がえを する')) return;
    await gm.seatChange();
  }
  async function doEnd() {
    if (!await ask('これで おわりに しますか？', 'おわりに する')) return;
    await gm.endGame();
  }

  // ---------- お題リスト（T2 と「お題・設定」の両方で使う） ----------
  function topicEditor(host) {
    host.innerHTML = `
      <div class="tp">
        <ol class="tp-list"></ol>
        <form class="tp-add" autocomplete="off">
          <input class="tp-text" maxlength="30" placeholder="お題を 書く（例：強そうな 生き物）" aria-label="お題">
          <div class="tp-row">
            <span class="num">1</span><input class="tp-lo" maxlength="10" placeholder="よわい" aria-label="1のほうの言葉">
            <span class="kara">から</span>
            <span class="num">100</span><input class="tp-hi" maxlength="10" placeholder="つよい" aria-label="100のほうの言葉">
            <button class="btn-s lemon" type="submit">足す</button>
          </div>
        </form>
      </div>`;
    const list = host.querySelector('.tp-list'), form = host.querySelector('.tp-add');
    const text = host.querySelector('.tp-text'), lo = host.querySelector('.tp-lo'), hi = host.querySelector('.tp-hi');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const r = await gm.addTopic({ text: text.value, lo: lo.value, hi: hi.value });
      if (!r.ok) { text.focus(); return; }
      text.value = ''; lo.value = ''; hi.value = '';
      list.scrollTop = list.scrollHeight;
    });
    list.addEventListener('click', e => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const i = Number(b.dataset.i);
      if (b.dataset.act === 'up') gm.moveTopic(i, -1);
      if (b.dataset.act === 'down') gm.moveTopic(i, 1);
      if (b.dataset.act === 'del') gm.removeTopic(i);
      if (b.dataset.act === 'sample') gm.addSampleTopics();
    });
    function update() {
      const used = usedIndex(), n = S.topics.length;
      let h = '';
      S.topics.forEach((t, i) => {
        const done = i <= used;
        h += `<li class="${done ? 'used' : ''}"><span class="no num">${i + 1}</span>
          <div class="tx"><b>${esc(t.text)}</b>${scaleText(t) ? `<small>${esc(scaleText(t))}</small>` : ''}</div>
          ${done ? '<span class="mk">出した</span>' : `<div class="ops">
            <button type="button" class="ib" data-act="up" data-i="${i}" aria-label="上へ"${i - 1 <= used ? ' disabled' : ''}>${ICON.up}</button>
            <button type="button" class="ib" data-act="down" data-i="${i}" aria-label="下へ"${i + 1 >= n ? ' disabled' : ''}>${ICON.down}</button>
            <button type="button" class="ib" data-act="del" data-i="${i}" aria-label="消す">${ICON.del}</button></div>`}</li>`;
      });
      if (!n) h = '<li class="none"><p>お題が まだ ありません</p><button type="button" class="btn-s" data-act="sample">見本の お題を 入れる（6つ）</button></li>';
      put(list, h);
    }
    return { update: update };
  }

  // ---------- 設定（話し合いの時間・ゴール・班の数） ----------
  function settingsBox(host) {
    host.innerHTML = `
      <div class="set">
        <div class="set-row"><span class="k">話し合いの 時間</span>
          <div class="step" data-k="duration"><button type="button" data-d="-30" aria-label="30秒 へらす">−</button><b class="num v"></b><button type="button" data-d="30" aria-label="30秒 ふやす">＋</button></div></div>
        <div class="set-row"><span class="k">ゴールの 点</span>
          <div class="step" data-k="goal"><button type="button" data-d="-1" aria-label="1点 へらす">−</button><b class="v"></b><button type="button" data-d="1" aria-label="1点 ふやす">＋</button></div></div>
        <div class="set-row"><span class="k">班の 数</span>
          <div class="seg" data-k="roomCount"><button type="button" data-v="5">5</button><button type="button" data-v="6">6</button></div></div>
        <p class="set-note"></p>
      </div>`;
    const q = s => host.querySelector(s);
    const note = q('.set-note');
    let noteText = '';
    host.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b || b.disabled) return;
      const g = game();
      const box = b.parentElement, k = box.dataset.k;
      let r = { ok: true };
      if (k === 'duration') r = await gm.setSettings({ duration: g.duration + Number(b.dataset.d) });
      if (k === 'goal') r = await gm.setSettings({ goal: g.goal + Number(b.dataset.d) });
      if (k === 'roomCount') r = await gm.setSettings({ roomCount: Number(b.dataset.v) });
      noteText = !r.ok && r.reason === 'room6' ? '6班に 人が いるので、5つには できません' : '';
      update();
    });
    function update() {
      const g = game();
      const lobby = g.phase === 'lobby', between = lobby || g.phase === 'move';
      q('[data-k="duration"] .v').textContent = fmt(g.duration * 1000);
      q('[data-k="goal"] .v').innerHTML = `<span class="num">${g.goal}</span>点`;
      q('[data-k="duration"]').classList.toggle('off', g.phase === 'play');
      q('[data-k="goal"]').classList.toggle('off', !between);
      q('[data-k="roomCount"]').classList.toggle('off', !lobby);
      host.querySelectorAll('.step button, .seg button').forEach(b => { b.disabled = b.parentElement.classList.contains('off'); });
      q('[data-k="duration"] [data-d="-30"]').disabled = q('[data-k="duration"] [data-d="-30"]').disabled || g.duration <= 30;
      q('[data-k="duration"] [data-d="30"]').disabled = q('[data-k="duration"] [data-d="30"]').disabled || g.duration >= 600;
      q('[data-k="goal"] [data-d="-1"]').disabled = q('[data-k="goal"] [data-d="-1"]').disabled || g.goal <= 1;
      q('[data-k="goal"] [data-d="1"]').disabled = q('[data-k="goal"] [data-d="1"]').disabled || g.goal >= 5;
      host.querySelectorAll('.seg button').forEach(b => b.classList.toggle('sel', Number(b.dataset.v) === g.roomCount));
      let t = noteText;
      if (!t && !lobby) t = g.phase === 'play' ? '時間は「30秒 のばす」で 変えられます' : between ? '班の 数は とちゅうでは 変えられません' : 'ゴールと 班の 数は とちゅうでは 変えられません';
      note.textContent = t;
    }
    return { update: update };
  }

  // ---------- 「お題・設定」の窓（T3〜T5 から開く） ----------
  function openPanel() {
    if (panel) return;
    const ov = document.createElement('div');
    ov.className = 'ov';
    ov.innerHTML = `
      <div class="sheet">
        <header><h2>お題・設定</h2>${sndBtn()}<button type="button" class="btn-s close">とじる</button></header>
        <div class="sheet-body">
          <div class="col"><h3>お題</h3><div class="tp-host"></div></div>
          <div class="col side"><h3>設定</h3><div class="set-host"></div>
            <button type="button" class="btn-s reset">全部 消して 最初から</button></div>
        </div>
      </div>`;
    document.body.appendChild(ov);
    const tp = topicEditor(ov.querySelector('.tp-host')), set = settingsBox(ov.querySelector('.set-host'));
    ov.querySelector('.close').addEventListener('click', closePanel);
    ov.querySelector('.reset').addEventListener('click', resetAll);
    ov.addEventListener('click', e => { if (e.target === ov) closePanel(); });
    panel = { el: ov, update: () => { tp.update(); set.update(); } };
    panel.update();
  }
  function closePanel() {
    if (!panel) return;
    panel.el.remove();
    panel = null;
  }

  // ---------- T1 入口 ----------
  function passScreen() {
    // テストモードは かりのパスコード（数字）。Firebase では先生のアカウントのパスワード
    const test = st.mode === 'test';
    const word = test ? 'パスコード' : 'パスワード';
    app.innerHTML = `
      <section class="scr ad pass">
        <form class="pass-box" autocomplete="off">
          <p class="who">先生の 画面</p>
          <h1>ならべて<span class="num">100</span></h1>
          <label for="pc">${word}</label>
          <input id="pc" type="password" ${test ? 'inputmode="numeric" maxlength="12"' : 'maxlength="64"'} autocomplete="off">
          <p class="err"></p>
          <button class="btn btn-lemon" type="submit">入る</button>
          <p class="hint">${test ? 'テストモードの パスコードは 1234' : ''}</p>
        </form>
      </section>`;
    const form = app.querySelector('form'), input = app.querySelector('input'), err = app.querySelector('.err');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (await st.adminLogin(input.value)) { queue(); return; }
      err.textContent = word + 'が ちがいます';
      input.value = ''; input.focus();
    });
    return {};
  }
  function loadScreen() {
    app.innerHTML = '<section class="scr load"><p>つないでいます…</p></section>';
    return {};
  }

  // ---------- T2 じゅんび ----------
  function prepScreen() {
    app.innerHTML = `
      <section class="scr ad prep">
        <header class="ad-head"><h1>じゅんび</h1><p class="sub">子どもが 入るのを まって、スタートを おす</p>
          ${sndBtn()}<button type="button" class="btn-s reset">全部 消して 最初から</button></header>
        <div class="prep-body">
          <div class="box topics"><h2>お題</h2><div class="tp-host"></div></div>
          <div class="prep-right">
            <div class="box"><h2>設定</h2><div class="set-host"></div></div>
            <div class="box"><h2>入っている 人<span class="cnt"></span><span class="tip">名前を おすと 班を 変えられます</span></h2><div class="mini"></div></div>
            <div class="startbox"><p class="note"></p><button type="button" class="btn btn-lemon start">お題を 出して スタート</button></div>
          </div>
        </div>
      </section>`;
    const q = s => app.querySelector(s);
    const tp = topicEditor(q('.tp-host')), set = settingsBox(q('.set-host'));
    q('.reset').addEventListener('click', resetAll);
    q('.start').addEventListener('click', () => gm.startRound());
    kidTap(q('.mini'));
    function update() {
      tp.update(); set.update();
      let total = 0, h = '';
      roomList().forEach(r => {
        const mem = NB.membersOf(S.players, r);
        total += mem.length;
        // 名前の合計の長さで字の大きさを変える（半角は 0.6 文字ぶん）
        const len = mem.reduce((n, m) => n + [...String(m[1].name)].reduce((w, c) => w + (c.charCodeAt(0) < 256 ? 0.6 : 1), 0), 0);
        const fit = len > 25 ? ' class="l2"' : len > 21 ? ' class="l1"' : '';
        h += `<div class="mr${mem.length ? '' : ' none'}${mem.length === 1 ? ' warn' : ''}"><b><span class="num">${r}</span>班</b>
          <small${fit}>${mem.map(m => `<i data-u="${esc(m[0])}"${m[1].online === false ? ' class="off"' : ''}>${esc(m[1].name)}</i>`).join('')}</small><span>${mem.length}人</span></div>`;
      });
      put(q('.mini'), h);
      q('.cnt').textContent = total + '人';
      const noTopic = !nextTopic(), noRoom = !playableRooms().length;
      q('.start').disabled = noTopic || noRoom;
      q('.note').textContent = noTopic ? 'お題を 入れてね' : noRoom ? '2人 そろった 班が できたら 始められます' : '';
    }
    return { update: update };
  }

  // ---------- 班のタイル（T3・T4） ----------
  function people(r) {
    const mem = NB.membersOf(S.players, r);
    let h = '';
    for (let i = 0; i < Math.max(NB.MAX_ROOM, mem.length); i++) h += mem[i] ? `<i${mem[i][1].online === false ? ' class="off"' : ''}></i>` : '<i class="no"></i>';
    return { html: `<div class="ppl">${h}</div>`, count: mem.length };
  }

  // ---------- T3 進行 ----------
  function runScreen() {
    app.innerHTML = `
      <section class="scr ad run">
        <div class="left">
          <div class="ringbig"><svg viewBox="0 0 290 290"><circle class="ring-bg" cx="145" cy="145" r="132"/><circle class="ring-fg" cx="145" cy="145" r="132" transform="rotate(-90 145 145)"/></svg>
            <span class="num t"></span><em class="pz" hidden>一時停止中</em></div>
          <p class="lbl"></p>
          <p class="q"></p><p class="sc"></p>
          <div class="ctl"><button type="button" class="pause"></button><button type="button" class="ext">30秒<br>のばす</button><button type="button" class="early">早めに<br>終わる</button></div>
          <button type="button" class="btn btn-lemon main">答え合わせを する</button>
          <p class="cnt"></p>
        </div>
        <div class="right">
          <div class="tiles"></div>
          <div class="foot"><p class="next"><small>つぎの お題</small><span></span></p>
            <button type="button" class="btn-ghost sm panel-open">お題・設定</button>
            <button type="button" class="btn-ghost sm seat">席がえを する</button></div>
        </div>
      </section>`;
    const q = s => app.querySelector(s);
    const ringBox = q('.ringbig'), ringFg = q('.ring-fg');
    q('.pause').addEventListener('click', () => (game().pausedLeft != null ? gm.resume() : gm.pause()));
    q('.ext').addEventListener('click', () => gm.extend(30));
    q('.early').addEventListener('click', () => gm.endEarly());
    q('.main').addEventListener('click', () => gm.reveal());
    q('.panel-open').addEventListener('click', openPanel);
    q('.seat').addEventListener('click', () => doSeat(true));
    let ready = false, lastSec = null;
    function update() {
      const g = game();
      q('.lbl').textContent = label();
      q('.q').textContent = g.topic ? g.topic.text : '';
      q('.sc').textContent = scaleText(g.topic);
      let h = '', playing = 0, decided = 0;
      roomList().forEach(r => {
        const room = S.rooms[r] || {}, p = people(r), on = isPlaying(room);
        let cls = '', stt = '話し合い中';
        if (on) { playing++; if (room.decided) { decided++; cls = ' done'; stt = '決定ずみ'; } }
        else if (p.count === 1) { cls = ' warn'; stt = '1人だけ'; }
        else if (p.count === 0) { cls = ' none'; stt = 'だれも いない'; }
        else { cls = ' rest'; stt = '次から 入る'; }
        const chip = on && room.order.length === 2 ? '<span class="chip">2人</span>' : !on && p.count === 1 ? '<span class="chip">あそべない</span>' : '';
        h += `<div class="tile${cls}"><h4><span class="num">${r}</span>班${chip}</h4>${p.html}<p class="st">${stt}</p>${pips(room.score || 0, g.goal)}</div>`;
      });
      put(q('.tiles'), h);
      q('.tiles').dataset.n = g.roomCount;
      const nt = nextTopic();
      q('.next span').textContent = nt ? nt.text : 'もう ありません（「お題・設定」で 足せます）';
      q('.next').classList.toggle('none', !nt);
      ready = playing > 0 && decided === playing;
      q('.cnt').textContent = ready ? '全部の 班が 決定したよ' : `${playing}班の うち ${decided}班が 決定ずみ`;
    }
    function tick() {
      const g = game();
      const left = NB.timeLeft(g, st.now()), paused = g.pausedLeft != null;
      q('.t').textContent = fmt(left);
      // 音：残り10秒・3・2・1・時間切れ（止めている間と、開いた直後は鳴らさない）
      const sec = Math.ceil(left / 1000);
      if (!paused && lastSec !== null && sec < lastSec) {
        if (sec <= 0) SND.up(); else if (sec <= 3) SND.tick(); else if (sec <= 10 && lastSec > 10) SND.ten();
      }
      lastSec = sec;
      ringFg.style.strokeDasharray = (clamp(left / (g.duration * 1000), 0, 1) * CIRC) + ' ' + CIRC;
      ringBox.classList.toggle('hot', left <= 10000);
      q('.pz').hidden = !paused;
      q('.pause').innerHTML = paused ? 'つづ<br>ける' : '一時<br>停止';
      q('.pause').classList.toggle('sel', paused);
      q('.pause').disabled = left <= 0;
      q('.ext').disabled = left <= 0;
      q('.early').disabled = left <= 0;
      q('.main').disabled = !(ready || left <= 0);
      if (left <= 0 && !ready) q('.cnt').textContent = '時間切れ。答え合わせが できます';
    }
    return { update: update, tick: tick };
  }

  // ---------- T4 答え合わせ ----------
  function openScreen() {
    app.innerHTML = `
      <section class="scr ad open">
        <div class="left">
          <p class="lbl"></p>
          <p class="q"></p><p class="sc"></p>
          <div class="win" hidden><small>優勝</small><p></p></div>
          <button type="button" class="btn btn-lemon main"></button>
          <p class="cnt"></p>
          <div class="subs"><button type="button" class="btn-ghost sm seat">席がえを する</button><button type="button" class="btn-ghost sm fin">おわりに する</button></div>
          <button type="button" class="btn-ghost sm panel-open">お題・設定</button>
        </div>
        <div class="right"><div class="tiles"></div></div>
      </section>`;
    const q = s => app.querySelector(s);
    const hasWin = () => (game().winners || []).length > 0;
    let wasDone = null;
    q('.main').addEventListener('click', () => (hasWin() ? gm.seatChange() : gm.startRound()));
    q('.seat').addEventListener('click', () => doSeat(true));
    q('.fin').addEventListener('click', doEnd);
    q('.panel-open').addEventListener('click', openPanel);
    function update() {
      const g = game();
      q('.lbl').textContent = label();
      q('.q').textContent = g.topic ? g.topic.text : '';
      q('.sc').textContent = scaleText(g.topic);
      q('.tiles').dataset.n = g.roomCount;
      tick();
    }
    // めくるタイミングは子どもの画面と同じ時こく。全部めくれるまで、結果と点は出さない
    function tick() {
      const g = game(), t = st.now() - (g.revealAt || 0);
      const ranks = {};
      NB.rankRooms(S.rooms, g.roomCount).forEach(x => { ranks[x.room] = x.rank; });
      let h = '', allDone = true;
      roomList().forEach(r => {
        const room = S.rooms[r] || {}, on = isPlaying(room) && room.result;
        const score = room.score || 0;
        if (!on) {
          const p = people(r);
          h += `<div class="tile ${p.count ? 'rest' : 'none'}"><h4><span class="num">${r}</span>班</h4>${p.html}<p class="st">${p.count === 1 ? '1人だけ' : p.count ? '次から 入る' : 'だれも いない'}</p>${pips(score, g.goal)}</div>`;
          return;
        }
        const n = room.order.length, nums = S.reveal[r] || {};
        const open = clamp(Math.floor((t - FLIP_START) / FLIP_GAP) + 1, 0, n);
        const done = t >= FLIP_START + (n - 1) * FLIP_GAP + RESULT_AFTER;
        if (!done) allDone = false;
        const ok = room.result === 'ok';
        const cards = room.order.map((u, i) => (i < open && nums[u] != null ? `<i class="mc up${nums[u] >= 100 ? ' w' : ''}"><b class="num">${nums[u]}</b></i>` : '<i class="mc"></i>')).join('');
        const win = done && score >= g.goal;
        h += `<div class="tile ${done ? (ok ? 'ok' : 'ng') : ''}${win ? ' gold' : ''}"><h4><span class="num">${r}</span>班${done && score > 0 ? `<span class="rk"><span class="num">${ranks[r]}</span>位</span>` : ''}</h4>
          <div class="mcs">${cards}</div><p class="st">${done ? (ok ? '成功！' : 'ざんねん') : 'めくって いるよ'}</p>${pips(score - (!done && ok ? 1 : 0), g.goal)}</div>`;
      });
      put(q('.tiles'), h);
      const win = hasWin(), nt = nextTopic();
      // 音：全部めくれたとき（優勝 → 成功の班あり → 全部ざんねん の順でえらぶ）
      if (wasDone === false && allDone) {
        const anyOk = roomList().some(r => (S.rooms[r] || {}).result === 'ok');
        if (win) SND.win(); else if (anyOk) SND.ok(); else SND.ng();
      }
      wasDone = allDone;
      q('.win').hidden = !(win && allDone);
      put(q('.win p'), win ? g.winners.map(r => `<span class="num">${r}</span>班`).join('<i>・</i>') : '');
      q('.main').textContent = win ? '席がえを する' : '次の お題';
      q('.main').disabled = !allDone || (!win && !nt);
      q('.seat').hidden = win;
      q('.cnt').textContent = !allDone ? '' : win ? 'ゴール！ 席がえを して、次の 回へ' : nt ? '' : 'お題が なくなりました。「お題・設定」で 足せます';
    }
    return { update: update, tick: tick };
  }

  // ---------- T5 席がえ中 ----------
  function moveScreen() {
    app.innerHTML = `
      <section class="scr ad mv">
        <header class="ad-head"><h1>席がえ中</h1><p class="sub"></p>
          <button type="button" class="btn-s again">分け直す</button>
          <button type="button" class="btn-s panel-open">お題・設定</button></header>
        <div class="tiles wide"></div>
        <footer><p class="tip">名前を おすと 班を 変えられます</p><p class="note"></p><button type="button" class="btn btn-lemon start">お題を 出して スタート</button></footer>
      </section>`;
    const q = s => app.querySelector(s);
    q('.again').addEventListener('click', async () => { if (await ask('班を もう1回 分け直しますか？', '分け直す')) gm.seatChange(); });
    q('.panel-open').addEventListener('click', openPanel);
    q('.start').addEventListener('click', () => gm.startRound());
    kidTap(q('.tiles'));
    function update() {
      const g = game();
      let h = '', all = 0, here = 0;
      roomList().forEach(r => {
        const mem = NB.membersOf(S.players, r);
        const tags = mem.map(m => {
          all++;
          const off = m[1].online === false, yet = m[1].arrived === false;
          if (!off && !yet) here++;
          return `<span data-u="${esc(m[0])}" class="nm${off ? ' off' : yet ? ' yet' : ''}${m[1].name.length >= 5 ? ' long' : ''}">${esc(m[1].name)}${off ? '<small>おやすみ</small>' : ''}</span>`;
        }).join('');
        h += `<div class="tile${mem.length ? '' : ' none'}"><h4><span class="num">${r}</span>班<span class="n">${mem.length}人</span></h4><div class="nms">${tags}</div></div>`;
      });
      put(q('.tiles'), h);
      q('.tiles').dataset.n = g.roomCount;
      put(q('.sub'), `${g.stage}回戦の 班。着いた人 ${here}／${all}<span class="lg"><i class="nm">着いた</i><i class="nm yet">まだ</i></span>`);
      const nt = nextTopic();
      q('.start').disabled = !nt || !playableRooms().length;
      q('.note').textContent = !nt ? 'お題が なくなりました。「お題・設定」で 足せます' : here < all ? '全員 そろわなくても 始められます' : '全員 着いたよ';
    }
    return { update: update };
  }

  // ---------- T6 おわり ----------
  function endScreen() {
    app.innerHTML = `
      <section class="scr ad fin">
        <h1>おしまい</h1><p class="sub">さいごの 回の 結果</p>
        <ol class="rank"></ol>
        <button type="button" class="btn-ghost sm new">新しい ゲームに する</button>
      </section>`;
    app.querySelector('.new').addEventListener('click', resetAll);
    function update() {
      const g = game();
      put(app.querySelector('.rank'), NB.rankRooms(S.rooms, g.roomCount).map(x =>
        `<li class="${x.rank === 1 && x.score > 0 ? 'top' : ''}"><span class="rk">${x.score > 0 ? `<span class="num">${x.rank}</span>位` : ''}</span><b><span class="num">${x.room}</span>班</b>${pips(x.score, g.goal)}</li>`).join(''));
    }
    return { update: update };
  }

  const SCREENS = { pass: passScreen, load: loadScreen, prep: prepScreen, run: runScreen, open: openScreen, move: moveScreen, end: endScreen };

  // ---------- はじまり ----------
  async function boot() {
    await st.init();
    document.getElementById('testmark').hidden = st.mode !== 'test';
    st.onConnection(ok => { document.getElementById('net').hidden = ok; });
    let got = 0;
    const need = 5;
    const bind = (path, key, empty) => {
      let first = true;
      st.on(path, v => {
        S[key] = v == null ? empty : v;
        if (first) { first = false; if (++got >= need) S.ready = true; }
        queue();
      });
    };
    bind('game', 'game', null);
    bind('players', 'players', {});
    bind('rooms', 'rooms', {});
    bind('topics', 'topics', []);
    bind('reveal', 'reveal', {});
    setInterval(() => { if (view && view.tick) view.tick(); }, 200);
    render();
  }
  boot();
})();
