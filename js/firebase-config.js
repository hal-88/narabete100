// ===== Firebase の設定 =====
// Firebase のページでコピーした「firebaseConfig」の中身を、下の '' の中に入れる。
// 空っぽのままだと「テストモード」（データはこのブラウザの中だけ）で動く。
window.FIREBASE_CONFIG = {
  apiKey: 'AIzaSyDxU-9YXyJS78zP9cvvU0btH2ZhTNstPTg',
  authDomain: 'narabete100.firebaseapp.com',
  databaseURL: 'https://narabete100-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'narabete100',
  storageBucket: 'narabete100.firebasestorage.app',
  messagingSenderId: '1066307595883',
  appId: '1:1066307595883:web:98196607db6805ce478b2e',
};

// 先生の画面（admin.html）に入る先生のアカウント（ログインの名前として使うだけ。本物のメールでなくてよい）。
// Firebase の Authentication に同じ名前のアカウントを作っておく。パスワードは先生だけが知っている（ここには書かない）。
// database.rules.json の中にも同じ名前が書いてある（変えるときは両方そろえる）。
window.TEACHER_EMAIL = 'sensei@example.com';
