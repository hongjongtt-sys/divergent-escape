/* 작전명 DIVERGENT — 앱스 스크립트 (자동 생성, 직접 고치지 마세요) */
/* DIVERGENT 게임 규칙 — 앱스 스크립트(서버)와 브라우저(연결 끊김 때)가 똑같이 쓴다. */
var CORE = (function () {
  var ROLES = ['A', 'B', 'C', 'D'];
  var ROOMS = ['R1', 'R2', 'R3', 'R4'];
  var ST = { items: { R1: [], R2: [], R3: [], R4: [] }, pool: 5, bossN: 5 }; // build가 채움
  var T = {
    doorLead: 6000,   // 문 열기 카운트다운 길이
    doorWin: 1000,    // 0에서 앞뒤 허용
    doorGrace: 3500,  // 0 뒤 판정 마감
    sudden: 30000, suddenShow: 7000,
    boss: 45000, idle: 120000, alarmLock: 30000
  };

  function newTeam(team, name, now) {
    // 돌발 미션: 방 4개 중 2~3개를 골라 불이 켜진 뒤 60~200초에 한 번
    var rooms = ROOMS.slice().sort(function () { return Math.random() - .5; }).slice(0, Math.random() < .5 ? 2 : 3);
    var plan = {};
    rooms.forEach(function (r) { plan[r] = 60000 + Math.floor(Math.random() * 140000); });
    return {
      team: team, name: name || '', roles: {}, ack: {},
      room: 0, // 0~3 방, 4 보스, 5 금고, 6 탈출
      door: {}, intro: {}, lit: {}, clear: {}, solved: {}, hint: {}, hintsUsed: 0, free: 0, freeUsed: 0,
      alarm: 0, alarmMax: 0, lockUntil: 0, wrongs: 0,
      boss: { idx: 0, hp: 100, qStart: 0, hitAt: 0, missAt: 0 },
      vault: { tries: 3, open: false, wrongAt: 0 },
      sudden: null, suddenDone: [], plan: plan, suddenN: 0,
      cards: [], hits: [], incoming: [],
      start: 0, finish: 0, finishElapsed: 0, lastProg: now, skipped: []
    };
  }

  function rolesFull(t) { return ROLES.every(function (r) { return !!t.roles[r]; }); }
  function roomId(t) { return ROOMS[t.room]; }
  function addAlarm(t, n, now) {
    if (t.lockUntil > now) return;
    t.alarm = Math.max(0, Math.min(100, t.alarm + n));
    if (t.alarm > t.alarmMax) t.alarmMax = t.alarm;
    if (t.alarm >= 100) t.lockUntil = now + T.alarmLock;
  }
  function stage(t) {
    if (t.room >= 6) return 'done';
    if (t.room === 5) return 'vault';
    if (t.room === 4) return 'boss';
    var r = ROOMS[t.room];
    if (!(t.door[r] && t.door[r].open)) return 'door';
    if (!t.lit[r]) return 'intro';
    return 'items';
  }
  function progress(t, now) { t.lastProg = now; }

  function clearRoom(t, r, now, out) {
    if (t.clear[r]) return;
    t.clear[r] = now;
    t.room = ROOMS.indexOf(r) + 1;
    if (t.sudden && !t.sudden.res) t.sudden = null; // 방을 깨면 진행 중이던 돌발 미션은 사라짐
    progress(t, now);
    if (out) out.cleared = r;
  }

  function checkLit(t, r, now) {
    var p = t.intro[r] || {};
    if (!t.lit[r] && ROLES.every(function (x) { return p[x]; })) { t.lit[r] = now; progress(t, now); }
  }

  /* 기기에서 온 사건 하나 적용. out에 서버가 해야 할 일(방 첫 해제 등)을 적는다. */
  function apply(t, ev, now, out) {
    var k = ev.k, r = ev.r, roles = ev.roles || [];
    if (t.lockUntil > now && /^(solve|wrong|boss_ok|boss_wrong|vault)$/.test(k)) return;
    switch (k) {
      case 'door_arm': {
        var d = t.door[r] || (t.door[r] = {});
        if (d.open) break;
        if (!d.go || now > d.go + T.doorGrace) { d.go = now + T.doorLead; d.pr = {}; d.fail = 0; }
        break;
      }
      case 'door_press': {
        var d2 = t.door[r];
        if (!d2 || d2.open || !d2.go || ev.go !== d2.go) break;
        roles.forEach(function (x) { d2.pr[x] = ev.ok ? 1 : -1; });
        if (ROLES.every(function (x) { return d2.pr[x] === 1; })) { d2.open = now; progress(t, now); }
        else if (!ev.ok) { d2.fail = now; d2.go = 0; }
        break;
      }
      case 'door_force': {
        var d3 = t.door[r] || (t.door[r] = {});
        if (!d3.open) { d3.open = now; progress(t, now); }
        break;
      }
      case 'intro_pass': {
        var p = t.intro[r] || (t.intro[r] = {});
        roles.forEach(function (x) { p[x] = 1; });
        checkLit(t, r, now);
        break;
      }
      case 'intro_fail': addAlarm(t, 10, now); break;
      case 'solve': {
        if (t.solved[ev.id]) break;
        var rr = ev.id.slice(0, 2);
        if (ST.items[rr].indexOf(ev.id) < 0) break;
        t.solved[ev.id] = { t: now, by: roles };
        progress(t, now);
        if (ST.items[rr].every(function (i) { return t.solved[i]; })) clearRoom(t, rr, now, out);
        break;
      }
      case 'wrong': t.wrongs++; addAlarm(t, 20, now); break;
      case 'hint': {
        var lv = t.hint[ev.id] || 0;
        if (lv >= 2) break;
        t.hint[ev.id] = lv + 1;
        if (t.free > 0) { t.free--; t.freeUsed++; } else t.hintsUsed++;
        break;
      }
      case 'sudden_ok': {
        var s = t.sudden;
        if (!s || s.id !== ev.sid || s.res) break;
        s.res = 'ok'; s.resAt = now; s.reward = ev.reward === 'alarm' ? 'alarm' : 'hint';
        if (s.reward === 'alarm') t.alarm = Math.max(0, t.alarm - 20); else t.free++;
        break;
      }
      case 'boss_start': if (t.room === 4 && !t.boss.qStart) t.boss.qStart = now; break;
      case 'boss_ok':
        if (t.room !== 4 || t.boss.idx !== ev.i) break;
        t.boss.idx++; t.boss.hp = Math.max(0, 100 - 20 * t.boss.idx); t.boss.hitAt = now; t.boss.qStart = now;
        progress(t, now);
        if (t.boss.idx >= ST.bossN) { t.room = 5; }
        break;
      case 'boss_wrong':
        if (t.room !== 4 || t.boss.idx !== ev.i) break;
        t.boss.missAt = now; t.boss.qStart = now; addAlarm(t, 20, now);
        break;
      case 'vault':
        if (t.room !== 5 || t.vault.open || t.vault.tries <= 0) break;
        if (ev.ok) { t.vault.open = now; t.room = 6; t.finish = now; t.finishElapsed = ev.el || 0; progress(t, now); }
        else { t.vault.tries--; t.vault.wrongAt = now; }
        break;
      case 'seen': // 받은 방해 카드를 본 기기 표시(기록용)
        break;
    }
  }

  /* 시간이 흐르면서 생기는 일. 바뀐 것이 있으면 true */
  function tick(t, now, running) {
    var ch = false;
    if (t.lockUntil && now >= t.lockUntil && t.alarm >= 100) { t.alarm = 50; ch = true; }
    ROOMS.forEach(function (r) {
      var d = t.door[r];
      if (d && d.go && !d.open && now > d.go + T.doorGrace) { d.go = 0; d.fail = now; ch = true; }
    });
    if (!running || t.room >= 6 || !t.start) return ch;
    var s = t.sudden;
    if (s) {
      if (!s.res && now > s.start + T.sudden) { s.res = 'fail'; s.resAt = now; addAlarm(t, 20, now); ch = true; }
      else if (s.res && now > s.resAt + T.suddenShow) { t.sudden = null; ch = true; }
    } else if (t.room < 4) {
      var r = ROOMS[t.room];
      if (t.lit[r] && t.plan[r] != null && t.suddenDone.indexOf(r) < 0 && now > t.lit[r] + t.plan[r]) {
        t.suddenDone.push(r); t.suddenN++;
        t.sudden = { id: t.suddenN, q: Math.floor(Math.random() * ST.pool), start: now, r: r };
        ch = true;
      }
    }
    if (t.room === 4 && t.boss.qStart && now > t.boss.qStart + T.boss) {
      t.boss.missAt = now; t.boss.qStart = now; addAlarm(t, 20, now); ch = true;
    }
    if (t.room < 6 && now - t.lastProg > T.idle) { addAlarm(t, 10, now); t.lastProg = now; ch = true; }
    return ch;
  }

  /* 교사 조작 */
  function teacher(t, cmd, now) {
    switch (cmd.k) {
      case 'skip': {
        var st = stage(t), r = ROOMS[t.room];
        if (cmd.id) { // 문항 건너뛰기
          if (!t.solved[cmd.id]) { t.solved[cmd.id] = { t: now, by: ['T'] }; t.skipped.push(cmd.id); var rr = cmd.id.slice(0, 2); if (ST.items[rr].every(function (i) { return t.solved[i]; })) clearRoom(t, rr, now, cmd.out); }
        } else if (st === 'door') { (t.door[r] = t.door[r] || {}).open = now; t.skipped.push(r + '-door'); }
        else if (st === 'intro') { t.lit[r] = now; t.skipped.push(r + '-intro'); }
        else if (st === 'boss') { t.boss.idx++; t.boss.hp = Math.max(0, 100 - 20 * t.boss.idx); t.boss.qStart = now; t.skipped.push('BOSS-' + t.boss.idx); if (t.boss.idx >= ST.bossN) t.room = 5; }
        progress(t, now);
        break;
      }
      case 'free': t.free++; break;
      case 'vault': t.vault.tries = 3; break;
      case 'alarm0': t.alarm = 0; t.lockUntil = 0; break;
    }
  }

  return { ROLES: ROLES, ROOMS: ROOMS, ST: ST, T: T, newTeam: newTeam, apply: apply, tick: tick, teacher: teacher, addAlarm: addAlarm, stage: stage, rolesFull: rolesFull, roomId: roomId };
})();


CORE.ST.items={"R1": ["R1-1", "R1-2", "R1-3"], "R2": ["R2-1", "R2-2", "R2-3"], "R3": ["R3-1", "R3-2", "R3-3"], "R4": ["R4-1", "R4-2", "R4-3"]};CORE.ST.pool=5;CORE.ST.bossN=5;
/* DIVERGENT 동기화 서버 로직 — 앱스 스크립트와 시험용 가짜 서버가 똑같이 쓴다.
   DB: { getCls(code), putCls(cls), getTeam(code,n), putTeam(code,t), seen(code,n,dev,now), lastSeen(code,n,dev), log(rows), lock(fn) } */
var SERVER = (function () {
  var MAXT = 6;
  function remain(c, now) { var el = c.elapsed + (c.running ? now - c.runSince : 0); return { el: el, remain: c.dur * 60000 - el }; }
  function clsView(c, now) {
    var tm = remain(c, now);
    return { code: c.code, running: c.running && tm.remain > 0, paused: !c.running, ended: c.ended, timeUp: tm.remain <= 0,
      remain: tm.remain, el: tm.el, dur: c.dur, first: c.first, feed: c.feed.slice(-6), teams: c.teams };
  }
  function teamList(db, c) {
    return c.teams.map(function (n) { var t = db.getTeam(c.code, n); return t ? { team: n, name: t.name, room: t.room, roles: Object.keys(t.roles), hits: t.hits } : null; }).filter(Boolean);
  }

  function handle(db, q, now, secret) {
    var code = String(q.c || '').toUpperCase();
    var c = code && db.getCls(code);
    // ----- 교사 -----
    if (q.a === 'open' || q.a === 'tsync' || q.a === 'tcmd') {
      if (q.tok !== secret.tok) return { err: 'auth' };
      if (q.a === 'open') {
        return db.lock(function () {
          c = db.getCls(code);
          if (!c) { c = { code: code, dur: Number(q.dur) || 80, elapsed: 0, runSince: now, running: true, ended: false, first: {}, feed: [], teams: [], created: now }; }
          else if (!c.running) { c.running = true; c.ended = false; c.runSince = now; resumeTeams(db, c, now); }
          db.putCls(c); db.log([[new Date(now), code, '', '', 'open', 'dur ' + c.dur, '']]);
          return { ok: 1, cls: clsView(c, now) };
        });
      }
      if (!c) return { err: 'nocls' };
      if (q.a === 'tcmd') {
        return db.lock(function () {
          c = db.getCls(code); var cmd = q.cmd || {}, rows = [];
          if (cmd.k === 'end') { if (c.running) { c.elapsed += now - c.runSince; c.running = false; } c.ended = true; }
          else if (cmd.k === 'reopen') { if (!c.running) { c.running = true; c.runSince = now; resumeTeams(db, c, now); } c.ended = false; }
          else if (cmd.k === 'pause') { if (c.running) { c.elapsed += now - c.runSince; c.running = false; } }
          else if (cmd.k === 'time') { c.dur += Number(cmd.min) || 5; }
          else if (cmd.team) {
            var t = db.getTeam(code, cmd.team);
            if (t) { cmd.out = {}; CORE.teacher(t, cmd, now); if (cmd.out.cleared) firstClear(db, c, t, cmd.out.cleared, now); delete cmd.out; db.putTeam(code, t); }
          }
          rows.push([new Date(now), code, cmd.team || '', '', 'teacher', JSON.stringify(cmd), '']);
          db.putCls(c); db.log(rows);
          return { ok: 1 };
        });
      }
      var teams = c.teams.map(function (n) { var t = db.getTeam(code, n); if (t) tickSave(db, c, t, now); return t; }).filter(Boolean);
      return { now: now, cls: clsView(c, now), teams: teams };
    }
    // ----- 학생 -----
    if (!c) return { err: 'nocls' };
    if (c.ended) return { now: now, cls: clsView(c, now), err: 'ended' };
    if (q.a === 'info') return { now: now, cls: clsView(c, now), teams: teamList(db, c), key: secret.key };
    var n = Number(q.t);
    if (!(n >= 1 && n <= MAXT)) return { err: 'team' };
    if (q.a === 'join') {
      return db.lock(function () {
        c = db.getCls(code);
        var t = db.getTeam(code, n), fresh = false;
        if (!t) { t = CORE.newTeam(n, String(q.name || '').slice(0, 16) || (n + '팀'), now); fresh = true; }
        var want = (q.roles || []).filter(function (r) { return CORE.ROLES.indexOf(r) >= 0; });
        var bad = want.filter(function (r) { var h = t.roles[r]; return h && h !== q.dev && now - (db.lastSeen(code, n, h) || 0) < 90000; });
        if (bad.length) return { err: 'taken', roles: bad, team: t };
        CORE.ROLES.forEach(function (r) { if (t.roles[r] === q.dev && want.indexOf(r) < 0) delete t.roles[r]; });
        want.forEach(function (r) { t.roles[r] = q.dev; });
        if (!t.start && CORE.rolesFull(t)) { t.start = now; t.lastProg = now; }
        db.putTeam(code, t); db.seen(code, n, q.dev, now);
        if (c.teams.indexOf(n) < 0) { c.teams.push(n); c.teams.sort(); db.putCls(c); }
        db.log([[new Date(now), code, n, t.name, fresh ? 'team' : 'join', want.join(''), q.dev]]);
        return { now: now, cls: clsView(c, now), team: t, key: secret.key };
      });
    }
    if (q.a === 'sync') {
      db.seen(code, n, q.dev, now);
      var ev = q.ev || [];
      var t0 = db.getTeam(code, n);
      if (!t0) return { err: 'noteam' };
      var tm = remain(c, now), running = c.running && tm.remain > 0;
      if (ev.length || needTick(t0, now, running)) {
        return db.lock(function () {
          c = db.getCls(code);
          var t = db.getTeam(code, n), rows = [], ack = t.ack[q.dev] || 0;
          ev.forEach(function (e) {
            if (e.s <= ack) return; ack = e.s;
            if (e.k === 'sab') { sabotage(db, c, t, e, now, rows); return; }
            var out = {};
            CORE.apply(t, e, now, out);
            if (out.cleared) firstClear(db, c, t, out.cleared, now);
            if (/^(solve|wrong|hint|door_force|intro_pass|intro_fail|sudden_ok|boss_ok|boss_wrong|vault)$/.test(e.k))
              rows.push([new Date(now), code, n, t.name, e.k, e.id || e.r || (e.i != null ? 'B' + e.i : '') || '', (e.roles || []).join('') + ' 경보' + t.alarm]);
          });
          t.ack[q.dev] = ack;
          CORE.tick(t, now, running);
          db.putTeam(code, t); db.putCls(c);
          if (rows.length) db.log(rows);
          return { now: now, cls: clsView(c, now), team: t, key: secret.key, others: teamList(db, c) };
        });
      }
      return { now: now, cls: clsView(c, now), team: t0, key: secret.key, others: q.o ? teamList(db, c) : undefined };
    }
    return { err: 'bad' };
  }

  function needTick(t, now, running) {
    var copy = JSON.parse(JSON.stringify(t));
    var s = Math.random; Math.random = function () { return 0; };
    var ch = CORE.tick(copy, now, running);
    Math.random = s;
    return ch;
  }
  function tickSave(db, c, t, now) {
    var tm = remain(c, now);
    if (needTick(t, now, c.running && tm.remain > 0)) db.lock(function () { var t2 = db.getTeam(c.code, t.team); CORE.tick(t2, now, c.running && tm.remain > 0); db.putTeam(c.code, t2); });
  }
  function resumeTeams(db, c, now) {
    c.teams.forEach(function (n) {
      var t = db.getTeam(c.code, n); if (!t) return;
      t.lastProg = now; if (t.room === 4 && t.boss.qStart) t.boss.qStart = now;
      if (t.sudden && !t.sudden.res) t.sudden.start = now;
      db.putTeam(c.code, t);
    });
  }
  function firstClear(db, c, t, r, now) {
    if (c.first[r]) return;
    c.first[r] = t.team;
    t.cards.push({ r: r, used: 0 });
    c.feed.push({ t: now, k: 'first', from: t.team, fromName: t.name, r: r });
  }
  function sabotage(db, c, t, e, now, rows) {
    var card = t.cards.filter(function (x) { return x.r === e.r && !x.used; })[0];
    if (!card) return;
    var to = db.getTeam(c.code, Number(e.to));
    if (!to || to.team === t.team || to.room >= 6) return;
    var hitKey = CORE.ROOMS[Math.min(to.room, 3)] || 'X';
    if (to.room > 3) hitKey = 'R' + (to.room + 1);
    if (to.hits.indexOf(hitKey) >= 0) return;
    card.used = now; card.to = to.team; card.type = e.type;
    to.hits.push(hitKey);
    var id = t.team + '-' + e.r;
    to.incoming.push({ id: id, from: t.team, fromName: t.name, type: e.type, t: now });
    if (e.type === 'alarm') CORE.addAlarm(to, 20, now);
    db.putTeam(c.code, to);
    if (c.feed.length > 30) c.feed = c.feed.slice(-30);
    c.feed.push({ t: now, k: 'sab', from: t.team, fromName: t.name, to: to.team, toName: to.name, type: e.type });
    rows.push([new Date(now), c.code, t.team, t.name, 'sab', to.team + ' ' + e.type, '']);
  }
  return { handle: handle };
})();


/* ===== 앱스 스크립트 연결부 =====
   시트 탭 log 는 자동으로 만들어진다. 배포: 배포 > 새 배포 > 웹 앱 / 실행: 나 / 액세스: 모든 사용자 */
var SECRET = { tok: '__TOK__', key: '__QKEY__' };
var LOG_HEAD = ['time', 'classCode', 'team', 'teamName', 'event', 'detail', 'extra'];

function cache_() { return CacheService.getScriptCache(); }
function props_() { return PropertiesService.getScriptProperties(); }
function get_(k) {
  var v = cache_().get(k);
  if (v == null) { v = props_().getProperty(k); if (v != null) cache_().put(k, v, 21600); }
  return v ? JSON.parse(v) : null;
}
function put_(k, o) { var v = JSON.stringify(o); cache_().put(k, v, 21600); props_().setProperty(k, v); }

var DB = {
  getCls: function (code) { return get_('c:' + code); },
  putCls: function (c) { put_('c:' + c.code, c); },
  getTeam: function (code, n) { return get_('t:' + code + ':' + n); },
  putTeam: function (code, t) { put_('t:' + code + ':' + t.team, t); },
  seen: function (code, n, dev, now) { cache_().put('p:' + code + ':' + n + ':' + dev, String(now), 21600); },
  lastSeen: function (code, n, dev) { return Number(cache_().get('p:' + code + ':' + n + ':' + dev) || 0); },
  log: function (rows) {
    var ss = SpreadsheetApp.getActive(), sh = ss.getSheetByName('log');
    if (!sh) { sh = ss.insertSheet('log'); sh.appendRow(LOG_HEAD); sh.setFrozenRows(1); }
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, LOG_HEAD.length).setValues(rows.map(function (r) { while (r.length < LOG_HEAD.length) r.push(''); return r; }));
  },
  lock: function (fn) { var l = LockService.getScriptLock(); l.waitLock(15000); try { return fn(); } finally { l.releaseLock(); } }
};

// 60일 지난 수업 기록(속성)은 새 수업을 열 때 지운다. 시트 log는 그대로 남는다.
function cleanup_(now) {
  var all = props_().getProperties(), old = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf('c:') !== 0) return;
    try { if (now - JSON.parse(all[k]).created > 60 * 86400000) old.push(k.slice(2)); } catch (e) { }
  });
  old.forEach(function (code) { Object.keys(all).forEach(function (k) { if (k === 'c:' + code || k.indexOf('t:' + code + ':') === 0) props_().deleteProperty(k); }); });
}

function doPost(e) {
  var q = {};
  try { q = JSON.parse(e.postData.contents); } catch (err) { }
  var now = Date.now();
  if (q.a === 'open' && q.tok === SECRET.tok) { try { cleanup_(now); } catch (err) { } }
  var res;
  try { res = SERVER.handle(DB, q, now, SECRET); } catch (err) { res = { err: 'server', msg: String(err) }; }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}
function doGet() { return ContentService.createTextOutput('DIVERGENT 서버 작동 중'); }
