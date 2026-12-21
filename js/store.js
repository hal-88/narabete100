// データのおき場所。
// ・js/firebase-config.js に設定が入っていれば Firebase（Realtime Database＋匿名ログイン。先生はメール＋パスワード）
// ・設定が空っぽ、または アドレスに ?mode=test をつけたときは「テストモード」
//   （このブラウザの localStorage を小さなデータベースとして使う。同じブラウザの ほかのタブ・わくにも すぐ伝わる）
// どちらも よび出し方は同じ（NBStore.〇〇）。
(function () {
  'use strict';

  const qs = new URLSearchParams(location.search);
  // ?u=1 のように書くと、同じタブの中でも「べつの端末」としてあつかう（テスト用の机で使う）
  const NS = qs.get('u') || '';
  const ADMIN_PAGE = document.documentElement.dataset.page === 'admin';

  function parts(path) { return String(path || '').split('/').filter(Boolean); }
  function clone(v) { return v == null ? null : JSON.parse(JSON.stringify(v)); }
  function hasConfig() {
    const c = window.FIREBASE_CONFIG || {};
    return !!(c.apiKey && c.databaseURL && c.projectId);
  }

  // ==================== テストモード ====================
  function makeTest() {
    const DB_KEY = 'nb100.testdb.v1';
    const UID_KEY = 'nb100.uid.' + NS;
    const listeners = [];
    let pending = false;

    function read() {
      try { return JSON.parse(localStorage.getItem(DB_KEY)) || {}; } catch (e) { return {}; }
    }
    function write(data) {
      try { localStorage.setItem(DB_KEY, JSON.stringify(data)); } catch (e) { /* 何もしない */ }
    }
    function pick(data, path) {
      let cur = data;
      for (const p of parts(path)) {
        if (cur == null) return null;
        cur = cur[p];
      }
      return cur === undefined ? null : cur;
    }
    function put(data, path, value) {
      const ps = parts(path);
      if (!ps.length) return;
      let cur = data;
      for (let i = 0; i < ps.length - 1; i++) {
        if (!cur[ps[i]] || typeof cur[ps[i]] !== 'object') cur[ps[i]] = {};
        cur = cur[ps[i]];
      }
      const last = ps[ps.length - 1];
      if (value === null || value === undefined) delete cur[last]; else cur[last] = value;
    }

    function notify() {
      pending = false;
      const data = read();
      for (const l of listeners.slice()) {
        const v = pick(data, l.path);
        const s = JSON.stringify(v);
        if (s === l.last) continue;
        l.last = s;
        try { l.cb(clone(v)); } catch (e) { console.error(e); }
      }
    }
    function changed() {
      if (pending) return;
      pending = true;
      Promise.resolve().then(notify);
    }
    window.addEventListener('storage', function (e) {
      if (e.key === DB_KEY || e.key === null) notify();
    });

    function makeUid() {
      return 'u' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    }
    function uid() {
      let id = null;
      try { id = sessionStorage.getItem(UID_KEY); } catch (e) { /* 何もしない */ }
      if (!id) {
        id = makeUid();
        try { sessionStorage.setItem(UID_KEY, id); } catch (e) { /* 何もしない */ }
      }
      return id;
    }

    async function init() { return { mode: 'test' }; }
    async function get(path) { return clone(pick(read(), path)); }
    async function set(path, value) {
      const data = read();
      put(data, path, value);
      write(data);
      changed();
    }
    // values のキーは 'players/abc/room' のように ななめ線つきでもよい（Firebase と同じ）
    async function update(path, values) {
      const data = read();
      const base = parts(path).join('/');
      for (const k of Object.keys(values)) put(data, (base ? base + '/' : '') + k, values[k]);
      write(data);
      changed();
    }
    // fn(いまの値) → 新しい値（undefined を返すと書かない）
    async function transaction(path, fn) {
      const data = read();
      const next = fn(clone(pick(data, path)));
      if (next === undefined) return { committed: false, value: clone(pick(data, path)) };
      put(data, path, next);
      write(data);
      changed();
      return { committed: true, value: clone(next) };
    }
    // 値が変わるたびに cb をよぶ。もどり値は「やめる」関数
    function on(path, cb) {
      const l = { path: path, cb: cb, last: undefined };
      listeners.push(l);
      const v = pick(read(), path);
      l.last = JSON.stringify(v);
      Promise.resolve().then(function () { if (listeners.includes(l)) cb(clone(v)); });
      return function () {
        const i = listeners.indexOf(l);
        if (i >= 0) listeners.splice(i, 1);
      };
    }
    // 「つながっている」しるし。画面をとじたら false にする（Firebase では onDisconnect にあたる）
    function presence(path) {
      const ps = parts(path);
      const parent = ps.slice(0, -1).join('/');
      set(path, true);
      const bye = function () {
        const data = read();
        const p = pick(data, parent);
        if (!p || !p.name) return; // ぬけた人の記録を作り直さない
        put(data, path, false);
        write(data);
      };
      window.addEventListener('pagehide', bye);
      return function () { window.removeEventListener('pagehide', bye); };
    }
    function now() { return Date.now(); }
    // 電波のようす。テストモードは いつも つながっている
    function onConnection(cb) { cb(true); return function () {}; }

    // 先生の入口。テストモードのパスコードは かりの「1234」（本番は Firebase のログイン。下の makeFirebase）
    const ADMIN_KEY = 'nb100.admin';
    let adminOk = false;
    async function adminLogin(code) {
      if (String(code) !== '1234') return false;
      adminOk = true;
      try { sessionStorage.setItem(ADMIN_KEY, '1'); } catch (e) { /* 何もしない */ }
      return true;
    }
    function isAdmin() {
      try { return adminOk || sessionStorage.getItem(ADMIN_KEY) === '1'; } catch (e) { return adminOk; }
    }

    return {
      mode: 'test', ns: NS, adminLogin: adminLogin, isAdmin: isAdmin,
      init: init, uid: uid, get: get, set: set, update: update, transaction: transaction,
      on: on, presence: presence, now: now, onConnection: onConnection
    };
  }

  // ==================== Firebase ====================
  function makeFirebase() {
    const ROOT = 'n100'; // データベースの中の、このゲームの場所
    const SDK = '10.14.1';
    // 外のサイトから読みこむプログラムは「指紋（ハッシュ）」をつけて、書きかえられていたら読みこまない
    const SDK_FILES = [
      ['firebase-app-compat.js', 'sha384-ZaR6mWzmJtrRibZ1Vm7SoHFr8OXjyAuGAXalGDKqbxFT18oi/z+oZLIRFkpeNor1'],
      ['firebase-auth-compat.js', 'sha384-I1LYojsZ5RM1cOda44Z2h42Qa6YfsQ1XkXxREnhp4ueYBR/4d1pG1K+NZM537Vsj'],
      ['firebase-database-compat.js', 'sha384-g5H2aNdtgRBYOBLsuOAuHvUXWnw4bswmU+tYjmGc1G3JfKxl79uWwV4sQarJsLwu']
    ];
    // ログインのおき場所を このゲーム専用にする（同じサイトの ほかの教材のログインと まざらない）。
    // ?u=1 のときは べつの子としてログインする（1台のパソコンで何人分かを試すため）
    const APP_NAME = 'nb100-' + (ADMIN_PAGE ? 'admin' : 'kid' + NS);

    let auth = null, db = null, offset = 0, initP = null;
    const subs = [];

    const wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    const fromDb = function (v) { return window.NB.fromDb(v); };
    function ref(path) {
      const p = parts(path).join('/');
      return db.ref(ROOT + (p ? '/' + p : ''));
    }
    function teacherEmail() { return String(window.TEACHER_EMAIL || '').trim(); }

    function loadScript(file, integrity) {
      return new Promise(function (resolve, reject) {
        const s = document.createElement('script');
        s.integrity = integrity;
        s.crossOrigin = 'anonymous';
        s.src = 'https://www.gstatic.com/firebasejs/' + SDK + '/' + file;
        s.onload = resolve;
        s.onerror = function () { s.remove(); reject(new Error('読みこめませんでした: ' + file)); };
        document.head.appendChild(s);
      });
    }
    // うまくいくまで 3秒おきに やり直す（電波が悪いときは「つないでいます…」のまま待つ）
    async function untilOk(fn) {
      for (;;) {
        try { return await fn(); } catch (e) { console.warn(e); await wait(3000); }
      }
    }

    async function boot() {
      const loaded = {};
      await untilOk(async function () {
        for (const f of SDK_FILES) {
          if (loaded[f[0]]) continue;
          await loadScript(f[0], f[1]);
          loaded[f[0]] = true;
        }
      });
      const fb = window.firebase;
      const app = fb.apps.find(function (a) { return a.name === APP_NAME; }) || fb.initializeApp(window.FIREBASE_CONFIG, APP_NAME);
      auth = app.auth();
      db = app.database();
      // 先生のログインは、タブをとじたら切れる
      if (ADMIN_PAGE) await auth.setPersistence(fb.auth.Auth.Persistence.SESSION);
      // 前にログインしていた人がいれば、その人のまま使う（子どもは読みこみ直しても同じ人）
      let user = await new Promise(function (resolve) {
        const off = auth.onAuthStateChanged(function (u) { off(); resolve(u); }, function () { off(); resolve(null); });
      });
      if (!user && !ADMIN_PAGE) user = await untilOk(async function () { return (await auth.signInAnonymously()).user; });
      db.ref('.info/serverTimeOffset').on('value', function (s) { offset = s.val() || 0; });
      auth.onAuthStateChanged(function (u) { if (u) attachAll(); });
      attachAll();
      return { mode: 'firebase' };
    }
    function init() {
      if (!initP) initP = boot();
      return initP;
    }

    function uid() { return auth && auth.currentUser ? auth.currentUser.uid : ''; }

    // 書く前に undefined を落とす（Firebase は undefined があると止まる）
    function tidy(v) { return v === undefined || v === null ? null : JSON.parse(JSON.stringify(v)); }

    async function get(path) { return fromDb((await ref(path).get()).val()); }
    async function set(path, value) { await ref(path).set(tidy(value)); }
    async function update(path, values) {
      const out = {};
      Object.keys(values).forEach(function (k) { out[k] = tidy(values[k]); });
      await ref(path).update(out);
    }
    async function transaction(path, fn) {
      const r = await ref(path).transaction(function (cur) {
        const next = fn(fromDb(cur));
        return next === undefined ? undefined : tidy(next);
      });
      return { committed: r.committed, value: fromDb(r.snapshot.val()) };
    }

    // 読むのは ログインしてから。ことわられたら（先生のログイン前など）、次にログインしたときに つなぎ直す
    function attach(s) {
      if (s.live || s.dead || !db || !auth.currentUser) return;
      s.live = true;
      s.ref = ref(s.path);
      s.fn = s.ref.on('value', function (snap) {
        try { s.cb(fromDb(snap.val())); } catch (e) { console.error(e); }
      }, function (err) {
        s.live = false;
        console.warn('読めませんでした: ' + s.path, err && err.code);
      });
    }
    function attachAll() { subs.slice().forEach(attach); }
    function on(path, cb) {
      const s = { path: path, cb: cb, live: false, dead: false, ref: null, fn: null };
      subs.push(s);
      attach(s);
      return function () {
        s.dead = true;
        if (s.ref && s.fn) s.ref.off('value', s.fn);
        const i = subs.indexOf(s);
        if (i >= 0) subs.splice(i, 1);
      };
    }

    // 「つながっている」しるし。電波が切れたら、サーバーが false にしてくれる。つながり直したら true にもどす
    function presence(path) {
      const r = ref(path);
      const info = db.ref('.info/connected');
      const fn = info.on('value', function (snap) {
        if (snap.val() !== true) return;
        r.onDisconnect().set(false).then(function () { return r.set(true); }).catch(function () { /* ぬけたあとは書けない。それでよい */ });
      });
      return function () {
        info.off('value', fn);
        r.onDisconnect().cancel().catch(function () { /* 何もしない */ });
      };
    }

    // サーバーの時こく（端末の時計がずれていても、みんな同じ時こくになる）
    function now() { return Date.now() + offset; }

    // 電波のようす。切れて 2.5秒たったら「切れた」と伝える（一しゅんの切れでは出さない）
    function onConnection(cb) {
      let timer = null, shown = true;
      cb(true);
      const info = db.ref('.info/connected');
      const fn = info.on('value', function (snap) {
        clearTimeout(timer);
        if (snap.val() === true) {
          if (!shown) { shown = true; cb(true); }
        } else {
          timer = setTimeout(function () { shown = false; cb(false); }, 2500);
        }
      });
      return function () { clearTimeout(timer); info.off('value', fn); };
    }

    // 先生の入口：Firebase に作ってある先生のアカウントでログインする（パスワードは このコードに書かない）
    async function adminLogin(code) {
      try {
        await auth.signInWithEmailAndPassword(teacherEmail(), String(code));
        attachAll();
        return true;
      } catch (e) {
        console.warn('ログインできませんでした', e && e.code);
        return false;
      }
    }
    function isAdmin() {
      const u = auth && auth.currentUser;
      return !!(u && u.email && u.email === teacherEmail());
    }

    return {
      mode: 'firebase', ns: NS, adminLogin: adminLogin, isAdmin: isAdmin,
      init: init, uid: uid, get: get, set: set, update: update, transaction: transaction,
      on: on, presence: presence, now: now, onConnection: onConnection
    };
  }

  const forceTest = qs.get('mode') === 'test' || window.NB_FORCE_TEST === true;
  window.NBStore = hasConfig() && !forceTest ? makeFirebase() : makeTest();
})();
