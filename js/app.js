// 子どもの画面（C1〜C7）。画面の名前は docs/03-structure.md と同じ
(function () {
  'use strict';
  const st = window.NBStore, NB = window.NB;
  const app = document.getElementById('app');
  const qs = new URLSearchParams(location.search);
  const NAME_KEY = 'nb100.name.' + st.ns;

  // 答え合わせの時間わり（ミリ秒）。全員の端末で同じ時こくに めくれる
  // FLIP_START 最初の1まいまで／FLIP_GAP 1まいごとの間／RESULT_AFTER 最後の1まい → 成功・ざんねん／CHAMP_AT 優勝の発表に切りかわるまで
  const { FLIP_START, FLIP_GAP, RESULT_AFTER, CHAMP_AT } = NB.TIMING;

  const S = { ready: false, game: null, players: {}, rooms: {}, reveal: {}, hand: null };
  let uid = null, screen = null, view = null;
  let handOff = null, handKey = '', presenceOff = null, queued = false;

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const game = () => Object.assign({}, NB.DEFAULTS, S.game || {});
  const me = () => { const p = S.players[uid]; return p && p.name ? p : null; };
  const isAway = (u, room) => { const p = S.players[u]; return !p || p.online === false || Number(p.room) !== Number(room); };

  // ---------- どの画面を出すか ----------
  function whichScreen() {
    if (!S.ready) return 'load';
    const m = me();
    if (!m) return 'join';
    const g = game();
    const room = S.rooms[m.room] || {};
    const inRound = Array.isArray(room.order) && room.order.length > 0;
    if (g.phase === 'play') return inRound ? 'table' : 'wait';
    if (g.phase === 'reveal') {
      if (g.winners && g.winners.length && st.now() >= (g.revealAt || 0) + CHAMP_AT) return 'champ';
      return inRound && room.result ? 'table' : 'wait';
    }
    if (g.phase === 'move') return m.arrived === false ? 'move' : 'wait';
    return 'wait';
  }

  function render() {
    queued = false;
    if (!S.ready) return;
    syncHand();
    syncPresence();
    const next = whichScreen();
    if (next !== screen) {
      if (view && view.destroy) view.destroy();
      screen = next;
      view = SCREENS[next]();
    }
    if (view.update) view.update();
  }
  function queue() {
    if (queued) return;
    queued = true;
    Promise.resolve().then(render);
  }

  // 自分の数字は、自分の場所だけを読む（ほかの子の数字は読まない）
  function syncHand() {
    const m = me();
    const key = m ? m.room + '/' + uid : '';
    if (key === handKey) return;
    if (handOff) handOff();
    handKey = key; handOff = null; S.hand = null;
    if (key) handOff = st.on('hands/' + key, v => { S.hand = v; queue(); });
  }
  function syncPresence() {
    const m = me();
    if (m && !presenceOff) presenceOff = st.presence('players/' + uid + '/online');
    if (!m && presenceOff) { presenceOff(); presenceOff = null; }
  }

  // ---------- 入る・ぬける ----------
  async function join(name, room) {
    // 子どもは「自分の記録」だけ書ける（Firebase のルール）。だから、みんなの記録を読んでから自分の分だけ書く
    let players = (await st.get('players')) || {};
    const others = Object.keys(players).filter(u => u !== uid && players[u].name && Number(players[u].room) === room);
    if (others.length >= NB.MAX_ROOM) return 'full';
    if (others.some(u => players[u].name === name)) return 'dup';
    await st.set('players/' + uid, { name: name, room: room, online: true, arrived: true, joinedAt: st.now() });
    // 同時に入って上限をこえたら、あとから入った人がぬける
    players = (await st.get('players')) || {};
    if (NB.membersOf(players, room).findIndex(m => m[0] === uid) >= NB.MAX_ROOM) {
      await st.set('players/' + uid, null);
      return 'full';
    }
    try { sessionStorage.setItem(NAME_KEY, name); } catch (e) { /* 何もしない */ }
    return '';
  }
  async function leave() {
    if (presenceOff) { presenceOff(); presenceOff = null; }
    await st.set('players/' + uid, null);
  }

  // ---------- C1 入口 ----------
  function joinScreen() {
    let sel = 0, busy = false, built = 0;
    let last = '';
    try { last = sessionStorage.getItem(NAME_KEY) || ''; } catch (e) { /* 何もしない */ }
    app.innerHTML = `
      <section class="scr join">
        <div class="join-left">
          <div class="fan"><i class="num">1</i><i></i><i class="num">100</i></div>
          <h1>ならべて<span class="num">100</span></h1>
          <p class="sub">数字は ひみつ。<br>話し合って 小さい順に ならべよう</p>
        </div>
        <form class="join-form" autocomplete="off">
          <label for="nm">ニックネーム</label>
          <input id="nm" type="text" maxlength="6" placeholder="6文字まで" enterkeyhint="done" value="${esc(last)}">
          <p class="lbl">自分の 班</p>
          <div class="room-pick"></div>
          <p class="err" role="alert"></p>
          <button class="btn btn-lemon" type="submit">入る</button>
        </form>
      </section>`;
    const form = app.querySelector('form'), input = app.querySelector('#nm');
    const pick = app.querySelector('.room-pick'), err = app.querySelector('.err');
    pick.addEventListener('click', e => {
      const b = e.target.closest('button[data-room]');
      if (!b) return;
      if (b.classList.contains('full')) { err.textContent = 'この班は いっぱいです'; return; }
      sel = Number(b.dataset.room); err.textContent = ''; update();
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (busy) return;
      const name = input.value.trim().slice(0, 6);
      if (!name) { err.textContent = '名前を 入れてね'; return; }
      if (!sel) { err.textContent = '班を えらんでね'; return; }
      busy = true; input.blur();
      let fail = '';
      try { fail = await join(name, sel); } catch (e2) { console.warn(e2); fail = 'net'; }
      busy = false;
      if (fail === 'net') err.textContent = 'うまく 入れなかったよ。もう一度 おしてね';
      if (fail === 'full') err.textContent = 'この班は いっぱいです';
      if (fail === 'dup') err.textContent = 'べつの名前にしてね';
    });
    function update() {
      const n = game().roomCount;
      if (built !== n) {
        built = n;
        let h = '';
        for (let r = 1; r <= n; r++) h += `<button type="button" data-room="${r}"><span class="num">${r}</span><span class="cnt"></span></button>`;
        pick.innerHTML = h;
        if (sel > n) sel = 0;
      }
      pick.querySelectorAll('button').forEach(b => {
        const r = Number(b.dataset.room);
        const c = NB.membersOf(S.players, r).length;
        b.querySelector('.cnt').textContent = c >= NB.MAX_ROOM ? 'いっぱい' : c + '人';
        b.classList.toggle('full', c >= NB.MAX_ROOM);
        b.classList.toggle('sel', r === sel);
      });
    }
    // テスト用：?name=みお&room=1 と書くと自動で入る
    const autoName = qs.get('name'), autoRoom = Number(qs.get('room'));
    if ((st.mode === 'test' || st.ns) && autoName && autoRoom) join(autoName.slice(0, 6), autoRoom);
    return { update: update };
  }

  // ---------- C2 待ち合い ----------
  function waitScreen() {
    app.innerHTML = `
      <section class="scr wait">
        <div class="team-big"><span class="num"></span>班</div>
        <div class="slots"></div>
        <p class="msg"></p>
        <p class="sub"></p>
        <button class="btn btn-ghost" type="button">班を えらび直す</button>
      </section>`;
    const teamNum = app.querySelector('.team-big .num'), slots = app.querySelector('.slots');
    const msg = app.querySelector('.msg'), sub = app.querySelector('.sub');
    app.querySelector('.btn-ghost').addEventListener('click', leave);
    let lastSlots = '', lastMsg = '';
    function update() {
      const m = me(), g = game();
      teamNum.textContent = m.room;
      const mem = NB.membersOf(S.players, m.room);
      let h = '';
      for (let i = 0; i < NB.MAX_ROOM; i++) {
        const x = mem[i];
        if (!x) { h += '<div class="slot empty"><div class="bk"></div><span class="tag">・</span></div>'; continue; }
        const moving = g.phase === 'move' && x[1].arrived === false;
        const cls = (x[0] === uid ? ' me' : '') + (moving ? ' moving' : '');
        h += `<div class="slot${cls}"><div class="bk"></div>${moving ? '<span class="note">移動中</span>' : ''}<span class="tag${x[1].name.length >= 6 ? ' long' : ''}">${esc(x[1].name)}</span></div>`;
      }
      if (h !== lastSlots) { lastSlots = h; slots.innerHTML = h; }
      let t = '先生の スタートを まとう', s = '', dots = true;
      if (g.phase === 'play' || g.phase === 'reveal') {
        if (mem.length < NB.MIN_ROOM) { t = '1人だと あそべないよ'; s = '先生に 知らせよう'; dots = false; }
        else { t = '次の お題から 入れるよ'; s = 'この問題が 終わるまで まとう'; }
      } else if (g.phase === 'move') {
        t = 'みんなが そろうのを まとう';
      } else if (g.phase === 'end') {
        t = 'これで おしまい'; s = 'ありがとう'; dots = false;
      }
      const key = t + '|' + dots;
      if (key !== lastMsg) { lastMsg = key; msg.innerHTML = esc(t) + (dots ? '<span class="dots"><i></i><i></i><i></i></span>' : ''); }
      sub.textContent = s;
    }
    return { update: update };
  }

  // ---------- C3 話し合い・ならべる／C4 決定ずみ／C5 答え合わせ ----------
  function tableScreen() {
    app.innerHTML = `
      <section class="scr table">
        <header class="top">
          <div class="team"><span class="team-name"></span><div class="pips"></div></div>
          <div class="theme"><p></p><small></small></div>
          <div class="ring"><div>
            <svg viewBox="0 0 132 132"><circle class="ring-bg" cx="66" cy="66" r="58"/><circle class="ring-fg" cx="66" cy="66" r="58" transform="rotate(-90 66 66)"/></svg>
            <span class="t num"></span><span class="pause" hidden>一時停止中</span>
          </div></div>
        </header>
        <div class="felt">
          <div class="cards"></div>
          <div class="scale"><span>小さい</span>
            <svg class="line" viewBox="0 0 1000 40" preserveAspectRatio="none"><path d="M4 30 Q 500 2 990 30"/></svg>
            <svg class="head" viewBox="0 0 20 34"><path d="M3 3 L17 19 L3 31"/></svg>
            <span>大きい</span></div>
        </div>
        <footer class="bottom">
          <p class="hint"></p>
          <button class="my" type="button" aria-label="自分の数字を 見る"><span class="hide">おす</span><span class="show num"></span></button>
          <button class="btn btn-lemon go" type="button">これで 決定</button>
          <div class="result" hidden><p class="big"></p><p class="small"></p></div>
        </footer>
        <div class="confirm" hidden><div class="box">
          <p class="q">これで いい？</p>
          <p class="s">決定すると もう 動かせないよ</p>
          <div class="row"><button class="btn btn-ghost back" type="button">もどる</button><button class="btn btn-lemon yes" type="button">決定する</button></div>
        </div></div>
      </section>`;
    const root = app.firstElementChild;
    const q = s => root.querySelector(s);
    const el = {
      team: q('.team-name'), pips: q('.pips'), themeP: q('.theme p'), themeS: q('.theme small'),
      ringBox: q('.ring > div'), ringFg: q('.ring-fg'), time: q('.ring .t'), pause: q('.ring .pause'),
      cards: q('.cards'), hint: q('.hint'), my: q('.my'), myShow: q('.my .show'), go: q('.go'),
      result: q('.result'), resBig: q('.result .big'), resSmall: q('.result .small'), confirm: q('.confirm')
    };
    const CIRC = 2 * Math.PI * 58;
    const cardEls = new Map();
    let drag = null, geom = null, autoSent = false, pipKey = '';

    function ctx() {
      const m = me(), g = game();
      const r = m.room, room = S.rooms[r] || {};
      const order = Array.isArray(room.order) ? room.order : [];
      const playing = order.includes(uid);
      const mode = g.phase === 'reveal' ? 'reveal' : room.decided ? 'decided' : playing ? 'play' : 'watch';
      return { m: m, g: g, r: r, room: room, order: order, playing: playing, mode: mode };
    }
    function paintPips(score, goal) {
      const key = score + '/' + goal;
      if (key === pipKey) return;
      pipKey = key;
      let h = '';
      for (let i = 0; i < goal; i++) h += `<b${i < score ? ' class="on"' : ''}></b>`;
      el.pips.innerHTML = h;
    }

    // カードのならべ方：まん中が少し高い ゆるいカーブ
    function layout() {
      const c = ctx();
      let order = c.order;
      if (drag) order = NB.moveInOrder(order, drag.uid, drag.index);
      const W = el.cards.clientWidth, H = el.cards.clientHeight, n = order.length;
      if (!n || !W) return;
      const maxY = Math.pow((n - 1) / 2, 2) * 6;
      const ch = clamp(H - 51 - maxY - 30, 110, 206);
      const cw = Math.round(ch * 0.73);
      let gap = 24;
      if (n > 1 && n * cw + (n - 1) * gap > W - 120) gap = Math.max(6, (W - 120 - n * cw) / (n - 1));
      el.cards.style.setProperty('--cw', cw + 'px');
      el.cards.style.setProperty('--ch', ch + 'px');
      const top = Math.max(24, (H - (ch + 51 + maxY)) / 2);
      geom = { W: W, n: n, cw: cw, step: cw + gap, x0: W / 2 - ((n - 1) / 2) * (cw + gap) - cw / 2 };
      order.forEach((u, i) => {
        const e = cardEls.get(u);
        if (!e) return;
        const k = i - (n - 1) / 2;
        const fresh = !e.style.transform; // 出たばかりのカードは、すべらせずに その場所へ置く
        if (fresh) e.style.transition = 'none';
        if (drag && drag.uid === u) {
          e.style.transform = `translate(${drag.x}px,${top - 20}px) rotate(-4deg) scale(1.04)`;
          e.style.zIndex = 10;
        } else {
          e.style.transform = `translate(${geom.x0 + i * geom.step}px,${top + k * k * 6}px) rotate(${k * 3}deg)`;
          e.style.zIndex = 1;
        }
        if (fresh) { void e.offsetWidth; e.style.transition = ''; }
      });
    }

    function bindDrag(e, u) {
      e.addEventListener('pointerdown', ev => {
        const c = ctx();
        if (c.mode !== 'play' || drag || !geom) return;
        ev.preventDefault();
        try { e.setPointerCapture(ev.pointerId); } catch (err) { /* 何もしない */ }
        const i = c.order.indexOf(u);
        const x = geom.x0 + i * geom.step;
        drag = { uid: u, pid: ev.pointerId, index: i, x: x, startX: x, px: ev.clientX };
        e.classList.add('drag');
        layout();
      });
      e.addEventListener('pointermove', ev => {
        if (!drag || drag.uid !== u || ev.pointerId !== drag.pid) return;
        drag.x = clamp(drag.startX + (ev.clientX - drag.px), 10, geom.W - geom.cw - 10);
        drag.index = clamp(Math.round((drag.x - geom.x0) / geom.step), 0, geom.n - 1);
        layout();
      });
      const end = ev => {
        if (!drag || drag.uid !== u || ev.pointerId !== drag.pid) return;
        const d = drag;
        drag = null;
        e.classList.remove('drag');
        const c = ctx();
        if (ev.type === 'pointerup' && c.mode === 'play' && c.order.indexOf(u) !== d.index) commitMove(c.r, u, d.index);
        layout();
      };
      e.addEventListener('pointerup', end);
      e.addEventListener('pointercancel', end);
    }
    function commitMove(r, u, index) {
      const room = S.rooms[r];
      if (room && Array.isArray(room.order)) room.order = NB.moveInOrder(room.order, u, index); // 先に自分の画面を動かす
      st.transaction('rooms/' + r, cur => {
        if (!cur || cur.decided || !Array.isArray(cur.order)) return undefined;
        cur.order = NB.moveInOrder(cur.order, u, index);
        return cur;
      });
    }

    // 自分のカード：おしている間だけ数字が見える
    const peek = on => el.my.classList.toggle('on', on);
    el.my.addEventListener('pointerdown', ev => { ev.preventDefault(); try { el.my.setPointerCapture(ev.pointerId); } catch (e) { /* 何もしない */ } peek(true); });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach(t => el.my.addEventListener(t, () => peek(false)));
    el.my.addEventListener('contextmenu', ev => ev.preventDefault());
    const hideOnLeave = () => peek(false);
    window.addEventListener('blur', hideOnLeave);

    el.go.addEventListener('click', () => { el.confirm.hidden = false; });
    q('.confirm .back').addEventListener('click', () => { el.confirm.hidden = true; });
    q('.confirm .yes').addEventListener('click', () => {
      el.confirm.hidden = true;
      const c = ctx();
      st.transaction('rooms/' + c.r, cur => {
        if (!cur || cur.decided || !Array.isArray(cur.order)) return undefined;
        cur.decided = true;
        return cur;
      });
    });

    function update() {
      const c = ctx();
      root.dataset.mode = c.mode;
      el.team.textContent = c.r + '班';
      const topic = c.g.topic || {};
      el.themeP.textContent = topic.text || '';
      el.themeS.textContent = topic.lo && topic.hi ? `1 ${topic.lo} から 100 ${topic.hi}` : '';

      const keep = new Set(c.order);
      cardEls.forEach((e, u) => { if (!keep.has(u)) { e.remove(); cardEls.delete(u); } });
      const nums = (S.reveal && S.reveal[c.r]) || {};
      c.order.forEach(u => {
        let e = cardEls.get(u);
        if (!e) {
          e = document.createElement('div');
          e.className = 'card';
          e.innerHTML = '<div class="face"><div class="bk"></div><div class="ft"><i class="dm tl"></i><b class="num"></b><i class="dm br"></i></div><span class="away-label">おやすみ中</span></div><span class="tag"></span>';
          el.cards.appendChild(e);
          cardEls.set(u, e);
          bindDrag(e, u);
        }
        const name = (c.room.names && c.room.names[u]) || (S.players[u] && S.players[u].name) || '？';
        const tag = e.querySelector('.tag');
        tag.textContent = name;
        tag.classList.toggle('long', name.length >= 6);
        e.classList.toggle('me', u === uid);
        e.classList.toggle('away', isAway(u, c.r));
        e.querySelector('.ft .num').textContent = nums[u] != null ? nums[u] : '';
      });

      if (c.mode !== 'play') {
        el.confirm.hidden = true;
        if (drag) { const e = cardEls.get(drag.uid); if (e) e.classList.remove('drag'); drag = null; }
      }
      if (c.mode !== 'reveal') {
        cardEls.forEach(e => e.classList.remove('open', 'now'));
        el.result.hidden = true;
        delete root.dataset.result;
      }
      el.hint.textContent =
        c.mode === 'play' ? 'ピンクの カードを おしている間だけ 自分の数字が 見える'
        : c.mode === 'decided' ? (c.room.auto ? '時間に なったので 決定したよ' : '決定したよ') + '\nほかの班を まとう'
        : c.mode === 'watch' ? 'この問題は 見学だよ\n次の お題から 入れるよ' : '';
      const showMy = c.playing && (c.mode === 'play' || c.mode === 'decided');
      el.my.hidden = !showMy;
      if (!showMy) peek(false);
      el.myShow.textContent = S.hand != null ? S.hand : '…';
      el.my.classList.toggle('three', Number(S.hand) >= 100);
      el.go.hidden = c.mode !== 'play';
      layout();
      tick();
    }

    function tick() {
      const c = ctx(), g = c.g;
      const score = c.room.score || 0;
      if (c.mode === 'reveal') {
        const n = c.order.length;
        const t = st.now() - (g.revealAt || 0);
        const open = clamp(Math.floor((t - FLIP_START) / FLIP_GAP) + 1, 0, n);
        c.order.forEach((u, i) => {
          const e = cardEls.get(u);
          if (!e || i >= open || e.classList.contains('open')) return;
          if (t > FLIP_START + i * FLIP_GAP + 600) e.classList.add('now'); // とっくに めくれているはずのカードは動かさずに出す
          e.classList.add('open');
        });
        const done = t >= FLIP_START + (n - 1) * FLIP_GAP + RESULT_AFTER;
        if (done && el.result.hidden) {
          const ok = c.room.result === 'ok';
          el.result.className = 'result ' + (ok ? 'ok' : 'ng');
          el.resBig.textContent = ok ? '成功！' : 'ざんねん';
          el.resSmall.textContent = ok ? '小さい順に ならんだ' : '次は そろえよう';
          el.result.hidden = false;
          root.dataset.result = ok ? 'ok' : 'ng';
        }
        paintPips(score - (!done && c.room.result === 'ok' ? 1 : 0), g.goal); // めくり終わるまで点は増やさない
        return;
      }
      paintPips(score, g.goal);
      const paused = g.pausedLeft != null;
      const left = Math.max(0, paused ? g.pausedLeft : (g.startAt || 0) + g.duration * 1000 - st.now());
      const sec = Math.ceil(left / 1000);
      el.time.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      el.ringFg.style.strokeDasharray = (clamp(left / (g.duration * 1000), 0, 1) * CIRC) + ' ' + CIRC;
      el.ringBox.classList.toggle('hot', sec <= 10);
      el.pause.hidden = !paused;
      // 時間切れ：そのときのならびで自動で決まる（先生の端末が止まっていても、各端末で決まる）
      if (left > 0) autoSent = false;
      if (c.mode === 'play' && g.phase === 'play' && left <= 0 && !autoSent) {
        autoSent = true;
        st.transaction('rooms/' + c.r, cur => {
          if (!cur || cur.decided || !Array.isArray(cur.order)) return undefined;
          cur.decided = true; cur.auto = true;
          return cur;
        });
      }
    }

    window.addEventListener('resize', layout);
    return {
      update: update, tick: tick,
      destroy: () => { window.removeEventListener('resize', layout); window.removeEventListener('blur', hideOnLeave); }
    };
  }

  // ---------- C6 ステージ終わり（優勝の発表） ----------
  function champScreen() {
    app.innerHTML = `
      <section class="scr champ">
        <div class="pips"><b></b><b></b><b></b></div>
        <p class="ttl">優勝</p>
        <div class="discs"></div>
        <p class="who"></p>
        <p class="sub">先生の 合図を まとう</p>
      </section>`;
    const root = app.firstElementChild;
    const discs = root.querySelector('.discs'), who = root.querySelector('.who');
    let last = '';
    function update() {
      const m = me(), w = (game().winners || []).map(Number);
      const key = w.join(',');
      if (key !== last) {
        last = key;
        discs.innerHTML = w.map(r => `<div class="disc"><b class="num">${r}</b><span>班</span></div>`).join('');
        root.classList.toggle('many', w.length > 2);
      }
      who.textContent = w.includes(Number(m.room)) ? 'やったね！ おめでとう！' : w.map(r => r + '班').join('・') + 'の みんな おめでとう！';
    }
    return { update: update };
  }

  // ---------- C7 席がえ ----------
  function moveScreen() {
    app.innerHTML = `
      <section class="scr move">
        <div class="disc"><b class="num"></b><span>班</span></div>
        <div class="txt">
          <p class="now"></p>
          <p class="t1"></p>
          <p class="t2"></p>
          <button class="btn btn-pink arrive" type="button"></button>
        </div>
      </section>`;
    const q = s => app.querySelector(s);
    q('.arrive').addEventListener('click', () => st.update('players/' + uid, { arrived: true }));
    function update() {
      const m = me();
      const same = Number(m.prev) === Number(m.room);
      q('.disc .num').textContent = m.room;
      q('.now').textContent = m.prev ? 'いまは ' + m.prev + '班' : '';
      q('.t1').textContent = same ? 'つぎも' : 'つぎは';
      q('.t2').innerHTML = same ? `同じ ${esc(m.room)}班<br>そのままで いいよ` : `${esc(m.room)}班へ<br>移動しよう`;
      q('.arrive').textContent = same ? 'わかった' : '着いたよ';
    }
    return { update: update };
  }

  const SCREENS = {
    load: () => ({}), join: joinScreen, wait: waitScreen, table: tableScreen, champ: champScreen, move: moveScreen
  };

  // ---------- はじめる ----------
  async function start() {
    const info = await st.init();
    uid = st.uid();
    document.getElementById('testmark').hidden = info.mode !== 'test';
    const net = document.getElementById('net');
    st.onConnection(ok => { net.hidden = ok; });
    let got = 0;
    const first = () => { if (++got === 4) S.ready = true; queue(); };
    const sub = (path, key, empty) => {
      let seen = false;
      st.on(path, v => { S[key] = v == null ? empty : v; if (!seen) { seen = true; first(); } else queue(); });
    };
    sub('game', 'game', null);
    sub('players', 'players', {});
    sub('rooms', 'rooms', {});
    sub('reveal', 'reveal', {});
    setInterval(() => {
      if (!S.ready) return;
      if (whichScreen() !== screen) render();
      else if (view && view.tick) view.tick();
    }, 200);
  }
  start();
})();
