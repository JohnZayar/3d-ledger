/* 3D Master v100 (Offline v2.51 ကြီးငယ်/voucher file cards/drawer) — was v63 — local-first + server sync (sync3d). Agent-terms settlement (Pho Oct 24): each agent auto-appears as a person row in Master's လူစာရင်း (role 'agent'); Master sets that agent's အဆ/ကော်/တွဒ်/ဟော့ဂဏန်း limit there; Master အချုပ် settles each agent's total at those terms (fallback: per-bettor math until terms set). Strict separation: Master ≠ Agent, Agent 1 ≠ Agent 9, each agent's list its own alone. */
(function () {
  'use strict';
  var LS_KEY = '3dMasterV1';
  var parseLine = window.Parser3D.parseLine;
  var BUR = ['၀', '၁', '၂', '၃', '၄', '၅', '၆', '၇', '၈', '၉'];

  /* ---------- state ---------- */
  function todayISO() {
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function uid() { return window.Sync3D ? window.Sync3D.uid15() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)); }

  function nextDraw(fromISO) {
    // 3D draws on the 1st and 16th — next draw date >= fromISO (a round
    // collects bets for ~15 days; one session per round).
    var d = new Date(fromISO + 'T00:00:00');
    var y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    var c = day <= 1 ? new Date(y, m, 1) : day <= 16 ? new Date(y, m, 16) : new Date(y, m + 1, 1);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return c.getFullYear() + '-' + p(c.getMonth() + 1) + '-' + p(c.getDate());
  }
  function seed() {
    var s = { id: uid(), date: nextDraw(todayISO()), limit: 0, winning: null, closed: false };
    return { people: [], sessions: [s], currentSessionId: s.id, records: [] };
  }
  /** Last entered session Limit (Pho Nov 14): a new session carries
   * forward the latest session's Limit — never an auto value.
   * 0 when no Limit has ever been entered. */
  function lastSessionLimit() {
    var latest = null;
    state.sessions.forEach(function (s) { if (!latest || s.date > latest.date) latest = s; });
    var v = latest ? Number(latest.limit) || 0 : 0;
    return v > 0 ? v : 0;
  }
  function load() {
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (!raw) return null;
      var st = JSON.parse(raw);
      if (!st || !Array.isArray(st.sessions) || !st.sessions.length) return null;
      return st;
    } catch (e) { return null; }
  }
  var state = load() || seed();
  if (!state.agentNames) state.agentNames = {}; // code -> agent display name (3d_agents)
  if (!state.ackedKeys) state.ackedKeys = {}; // ack key -> 1 (posted or seen on server)
  if (window.Sync3D) {
    try {
      window.Sync3D.init({ role: 'master', authKey: '3dMasterAuth', queueKey: '3dMasterQueue', metaKey: '3dMasterMeta' });
      window.Sync3D.migrateState(state);
    } catch (e) {}
  }
  var memFallback = null;
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
    catch (e) { memFallback = JSON.stringify(state); }
  }
  save();

  /* ---------- sync wiring (Pho Oct 24) ---------- */
  function Q(op, coll, id, obj) { try { if (window.Sync3D) window.Sync3D.queue(op, coll, id, obj); } catch (e) {} }
  function syncAfter() { save(); render(); refreshAgentNames(); if (ensureAgentPeople()) { save(); render(); } autoAck(); }
  function syncStatusText() {
    if (!window.Sync3D) return 'Sync မရှိ';
    if (!window.Sync3D.isLoggedIn()) return 'Server မချိတ်သေး — အောက် login မှာ ဝင်ပါ';
    var q = window.Sync3D.queueCount();
    var err = window.Sync3D.getLastPushError() || window.Sync3D.getLastPullError();
    return err ? ('Sync အမှား: ' + err) : (q ? ('တင်ကျန် ' + q + ' ခု') : 'Sync အိုကေ');
  }
  function renderSyncStatus(msg) {
    var el = $('syncStatus'); if (el) el.textContent = msg || syncStatusText();
  }
  function syncNowUI() {
    if (!window.Sync3D || !window.Sync3D.isLoggedIn()) { renderSyncStatus(); return; }
    renderSyncStatus('Sync နေ တယ်…');
    window.Sync3D.syncNow(state, syncAfter, '').then(function () { renderSyncStatus(); render(); });
  }

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  // Null-safe wiring: if the HTML is a cached older version, a missing
  // element must never stop the app from booting (Pho's black screen, Oct 22).
  function on(id, ev, fn) { var el = $(id); if (el) el.addEventListener(ev, fn); }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(n) {
    var neg = n < 0; n = Math.abs(n);
    var s = Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '');
    var parts = s.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }
  function sess() {
    return state.sessions.find(function (x) { return x.id === state.currentSessionId; }) || state.sessions[0];
  }
  function person(id) { return state.people.find(function (p) { return p.id === id; }); }

  /* ---------- agent privacy (Pho Oct 24) ----------
     Agent bettors are NOT Master's people: they never appear in
     Master's lists, and their records show only under the agent's
     name, e.g. "(Agent) Agent 1". Their rates stay in state for
     math only and are never rendered. */
  function isAgentPerson(p) { return !!(p && p.agentId); }
  function visiblePeople() { return state.people.filter(function (p) { return !isAgentPerson(p); }); }
  // လူစာရင်း screen: Master's own people PLUS agent-registry rows
  // (role 'agent', tagged) — agent bettors stay hidden. Entry and
  // voucher dropdowns keep using visiblePeople() (no registry rows).
  function listPeople() { return state.people.filter(function (p) { return !p.agentId || p.role === 'agent'; }); }
  function agentName(code) {
    if (state.agentNames && state.agentNames[code]) return state.agentNames[code];
    var m = String(code || '').match(/^[^-]+-(\d+)-/);
    return m ? ('Agent ' + m[1]) : '';
  }
  function agentLabel(code) { var n = agentName(code); return '(Agent)' + (n ? ' ' + n : ''); }
  function agentCodesInSession() {
    var seen = {}, out = [];
    sessRecords().forEach(function (r) { if (r.agentId && !seen[r.agentId]) { seen[r.agentId] = 1; out.push(r.agentId); } });
    return out;
  }
  function restoreSel(sel, val) {
    if (!val) return;
    for (var i = 0; i < sel.options.length; i++) {
      if (sel.options[i].value === val) { sel.value = val; return; }
    }
  }
  // Agent display names come from the 3d_agents collection (same
  // PocketBase as sync3d). Throttled; failures are silent and the
  // code-derived "Agent N" fallback still renders.
  var lastAgentNamesFetch = 0;
  var agentRecords = [];
  // Agent registry (Pho Oct 24): one person row per agent code, so
  // Master can set that agent's terms (payout/tote/commission/
  // closedLimit). Rows live in 3d_people with role 'agent' and are
  // shown in Master's လူစာရင်း (tagged) but never in entry
  // dropdowns and never in the Agent app's bettor lists. Terms
  // unset (payout 0) = fall back to per-bettor math; deleting a
  // row only resets terms (auto-create re-adds it blank). The
  // agent ACCOUNT itself is never touched here.
  function agentPersonFor(code) { return state.people.find(function (p) { return p.role === 'agent' && p.agentId === code; }); }
  // Pho Oct 30 fix (login-duplication race): refreshAgentNames can
  // run ensureAgentPeople BEFORE the pull lands server people on a
  // fresh state, so the local-only check missed real rows and
  // created blank (0-term) duplicates. Codes missing locally are
  // now checked against SERVER 3d_people first: a server row is
  // adopted locally, never re-created blank; only a code with no
  // server row is created. One check runs at a time (shared
  // promise) so concurrent callers cannot double-create. A failed
  // check creates nothing (fail-closed); the next sync retries.
  // Existing rows are never touched.
  var agentPeopleServerCheck = null;
  function ensureAgentPeople() {
    if (!window.Sync3D || !window.Sync3D.isLoggedIn()) return 0;
    var myTenant = ownTenant();
    var missing = [];
    (agentRecords || []).forEach(function (it) {
      var tid = (typeof it.tenant === 'string') ? it.tenant : (it.tenant && it.tenant.id);
      if (myTenant && tid && tid !== myTenant) return; // Pho-exception fetch may include other tenants
      if (agentPersonFor(it.code)) return;
      if (missing.indexOf(it.code) === -1) missing.push(it.code);
    });
    if (!missing.length) return 0;
    if (agentPeopleServerCheck) return 0; // a check is already running; it covers these codes
    var tok = null;
    try { var a = JSON.parse(localStorage.getItem('3dMasterAuth') || 'null'); tok = a && a.token; } catch (e) {}
    if (!tok) return 0;
    var url = 'https://api.23ledger.com/api/collections/3d_people/records?perPage=200';
    if (myTenant) url += '&filter=' + encodeURIComponent('tenant="' + myTenant + '"');
    function done() { agentPeopleServerCheck = null; }
    agentPeopleServerCheck = fetch(url, { headers: { Authorization: tok } })
      .then(function (res) { return res.json(); })
      .then(function (d) {
        var serverByCode = {};
        (d.items || []).forEach(function (row) { if (row.agentId) serverByCode[row.agentId] = row; });
        var changed = false;
        (agentRecords || []).forEach(function (it) {
          if (missing.indexOf(it.code) === -1) return;
          if (agentPersonFor(it.code)) return;
          var srv = serverByCode[it.code];
          if (srv) {
            state.people.push({ id: srv.id, name: srv.name, payout: srv.payout, tote: srv.tote || 0, commission: srv.commission, closedLimit: (srv.closedLimit == null ? null : srv.closedLimit), personLimit: (srv.personLimit == null ? null : srv.personLimit), role: srv.role || 'agent', agentId: srv.agentId });
            changed = true;
          } else {
            var np = { id: uid(), name: it.name || agentName(it.code), role: 'agent', payout: 0, tote: 0, commission: 0, closedLimit: null, personLimit: null, agentId: it.code };
            state.people.push(np);
            Q('create', '3d_people', np.id, np);
            changed = true;
          }
        });
        if (changed) { save(); render(); }
        done();
      })
      .catch(function () { done(); });
    return 0;
  }
  function refreshAgentNames() {
    if (!window.Sync3D || !window.Sync3D.isLoggedIn()) return;
    var now = Date.now();
    if (now - lastAgentNamesFetch < 300000) return;
    lastAgentNamesFetch = now;
    var tok = null;
    try { var a = JSON.parse(localStorage.getItem('3dMasterAuth') || 'null'); tok = a && a.token; } catch (e) {}
    if (!tok) return;
    fetch('https://api.23ledger.com/api/collections/3d_agents/records?perPage=200', { headers: { Authorization: tok } })
      .then(function (res) { return res.json(); })
      .then(function (d) {
        var map = {};
        agentRecords = [];
        (d.items || []).forEach(function (it) { if (it.code) { map[it.code] = it.name || ''; agentRecords.push(it); } });
        /* Trial auto-close (Pho Nov 2): Master disables expired trial
           rows whenever it lists agents, so a closed trial stays closed
           even if the agent never re-opens the app. Paid rows (no
           trialUntil) are never touched; already-disabled rows are
           never re-patched. */
        (d.items || []).forEach(function (it) {
          if (it.trialUntil && !it.disabled && it.trialUntil < Date.now()) {
            pbReq('PATCH', '/collections/3d_agents/records/' + encodeURIComponent(it.id), { disabled: true }).catch(function () {});
          }
        });
        var changed = JSON.stringify(map) !== JSON.stringify(state.agentNames || {});
        state.agentNames = map;
        var created = ensureAgentPeople();
        if (changed || created) { save(); render(); }
      })
      .catch(function () {});
  }

  /* ---------- acks (Pho Oct 24, 2D-style) ----------
     AUTOMATIC, no button: when an agent's save enters Master's
     ledger (it is in state after a pull), Master posts a 3d_acks
     row so the Agent's voucher can show "ok". Ledger entry IS the
     acknowledgement. Runs after every sync; already-acked saves
     are never re-posted (server list + local set dedup). */
  function ackKey(sid, aid, pid, bn) { return sid + '|' + aid + '|' + pid + '|' + bn; }
  var ackRunning = false;
  function pbListAll(coll, params) {
    var out = [], page = 1;
    function next() {
      var p = Object.assign({}, params || {}, { page: page, perPage: 200 });
      return pbList(coll, p).then(function (res) {
        out = out.concat(res.items || []);
        if (res.totalPages && page < res.totalPages) { page++; return next(); }
        return out;
      });
    }
    return next();
  }
  function autoAck() {
    if (ackRunning) return;
    if (!window.Sync3D || !window.Sync3D.isLoggedIn()) return;
    var saves = {}, order = [];
    state.records.forEach(function (r) {
      if (!r.agentId) return;
      var k = ackKey(r.sessionId, r.agentId, r.personId, r.batchNo);
      if (!saves[k]) { saves[k] = { sessionId: r.sessionId, agentId: r.agentId, personId: r.personId, batchNo: r.batchNo }; order.push(k); }
    });
    if (!order.length) return;
    ackRunning = true;
    pbListAll('3d_acks', {}).then(function (items) {
      var have = {};
      items.forEach(function (it) {
        var k = ackKey(it.sessionId, it.agentId, it.personId, it.batchNo);
        have[k] = 1;
        if (!state.ackedKeys[k]) state.ackedKeys[k] = 1;
      });
      var missing = order.filter(function (k) { return !have[k]; });
      var chain = Promise.resolve(), posted = false;
      missing.forEach(function (k) {
        chain = chain.then(function () {
          state.ackedKeys[k] = 1; // optimistic: blocks duplicate posts across overlapping syncs
          var sv = saves[k];
          var t = window.Sync3D.getTenant();
          if (t && typeof t === 'object') t = t.id;
          return pbReq('POST', '/collections/3d_acks/records', { tenant: t, sessionId: sv.sessionId, agentId: sv.agentId, personId: sv.personId, batchNo: sv.batchNo })
            .then(function () { posted = true; })
            .catch(function () { delete state.ackedKeys[k]; });
        });
      });
      return chain.then(function () { return posted; });
    }).then(function (posted) {
      ackRunning = false;
      save();
      if (posted) render();
    }).catch(function () { ackRunning = false; });
  }
  function sessRecords() {
    var sid = sess().id;
    return state.records.filter(function (r) { return r.sessionId === sid; });
  }
  function totalsByNumber() {
    // Net exposure per number: bettor bets add, အကန် (hedge) bets SUBTRACT —
    // the hedge bookie carries that part, so it must not inflate အကျွံ.
    var map = {};
    sessRecords().forEach(function (r) {
      var p = person(r.personId);
      var sign = (p && p.role === 'akan') ? -1 : 1;
      map[r.number] = (map[r.number] || 0) + sign * r.amount;
    });
    return map;
  }
  function fmtDate(iso) {
    var p = iso.split('-');
    return p[2] + '.' + p[1] + '.' + p[0];
  }
  function normNum(v) {
    var map = { '၀': '0', '၁': '1', '၂': '2', '၃': '3', '၄': '4', '၅': '5', '၆': '6', '၇': '7', '၈': '8', '၉': '9' };
    return String(v).replace(/[၀-၉]/g, function (c) { return map[c]; });
  }

  /* ---------- navigation ---------- */
  var currentSec = 'home';
  function go(secName) {
    if (secName !== 'entry') clearScanPhoto();
    var prevSec = currentSec;
    currentSec = secName;
    document.querySelectorAll('.sec').forEach(function (el) { el.classList.remove('on'); });
    var secEl = $('sec-' + secName); if (secEl) secEl.classList.add('on');
    /* Sync-fix Nov 2: pull fresh server data when the ledger view
       OPENS (transition only, never on render) so Master sees agent
       saves without a manual ref. Fire-and-forget; the _syncing
       guard skips it while another sync runs. */
    if (secName === 'ledger' && prevSec !== 'ledger' && window.Sync3D && window.Sync3D.isLoggedIn()) {
      try {
        window.Sync3D.refreshSessions(state).then(function () {
          return window.Sync3D.pullUpdates(state, syncAfter);
        }).then(function () { renderSyncStatus(); render(); }).catch(function () {});
      } catch (e) {}
    }
    render();
  }
  document.querySelectorAll('[data-go]').forEach(function (el) {
    el.addEventListener('click', function () { go(el.getAttribute('data-go')); });
  });

  /* v2.51 left drawer (Pho Dec 22: ဆက်တင် + ဖော်မြူလာ ဘယ်ဘက်၊ ထိမှပေါ်).
     ☰ opens, scrim/item tap closes (2D Master drawer pattern). All wiring null-safe via on() and
     guarded lookups so a cached older index.html can never stop boot. */
  function setDrawer(open) {
    var d = $('leftDrawer'), sc = $('drawerScrim');
    if (d) { d.classList.toggle('open', !!open); d.setAttribute('aria-hidden', open ? 'false' : 'true'); }
    if (sc) sc.classList.toggle('open', !!open);
  }
  on('drawerBtn', 'click', function () { setDrawer(true); });
  on('drawerScrim', 'click', function () { setDrawer(false); });
  document.querySelectorAll('#leftDrawer [data-go]').forEach(function (el) {
    el.addEventListener('click', function () { setDrawer(false); });
  });

  /* ---------- sessions ---------- */
  function renderSessions() {
    var sel = $('sessSel');
    sel.innerHTML = state.sessions.map(function (s) {
      return '<option value="' + s.id + '"' + (s.id === sess().id ? ' selected' : '') + '>' +
        esc(fmtDate(s.date)) + ' ပွဲ</option>';
    }).join('');
    $('hdrDate').textContent = fmtDate(sess().date);
  }
  $('sessSel').addEventListener('change', function () {
    state.currentSessionId = this.value; save(); render();
  });
  $('newSessBtn').addEventListener('click', function () {
    var latest = state.sessions.reduce(function (a, s) { return s.date > a ? s.date : a; }, '');
    var base = latest ? new Date(latest + 'T00:00:00') : new Date();
    base.setDate(base.getDate() + 1);
    var p = function (n) { return String(n).padStart(2, '0'); };
    var fromISO = base.getFullYear() + '-' + p(base.getMonth() + 1) + '-' + p(base.getDate());
    var nd = nextDraw(fromISO);
    if (nd < todayISO()) nd = nextDraw(todayISO());
    var ex = state.sessions.find(function (s) { return s.date === nd; });
    if (ex) { state.currentSessionId = ex.id; }
    else {
      var s = { id: uid(), date: nd, limit: lastSessionLimit(), winning: null, closed: false };
      state.sessions.push(s);
      Q('create', '3d_sessions', s.id, s);
      state.sessions.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      state.currentSessionId = s.id;
    }
    save(); render();
  });

  /* ---------- home ---------- */
  function renderHome() {
    var t = sessRecords().reduce(function (a, r) {
      var p = person(r.personId);
      return a + ((p && p.role === 'akan') ? -r.amount : r.amount);
    }, 0);
    $('homeTotal').textContent = fmt(t);
  }

  /* ---------- people ---------- */
  // Master agent entry (Pho Oct 31): the already-registered agent
  // rows (role 'agent' terms rows) offered as entry substitutes, so
  // Master can enter message-sent bets under just the agent name.
  function entryAgentRows() { return state.people.filter(function (p) { return p.role === 'agent'; }); }
  function renderPeople() {
    // entry + voucher dropdowns — Master's own people ONLY. Agent
    // bettors never list here (privacy rule); the voucher dropdown
    // gets one row per agent instead, e.g. "(Agent) Agent 1".
    var vis = visiblePeople();
    var opts = vis.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.name) + (p.role === 'akan' ? ' (အကန်)' : '') + '</option>';
    }).join('');
    var agentOpts = agentCodesInSession().map(function (c) {
      return '<option value="agent:' + esc(c) + '">' + esc(agentLabel(c)) + '</option>';
    }).join('');
    var ep = $('entryPerson');
    var keepE = ep.value;
    var agentEntryOpts = entryAgentRows().map(function (p) {
      return '<option value="' + p.id + '">' + esc('(Agent) ' + p.name) + '</option>';
    }).join('');
    ep.innerHTML = (vis.length || agentEntryOpts) ? (opts + agentEntryOpts) : '<option value="">—</option>';
    restoreSel(ep, keepE);
    // list (registry rows included, tagged; agent bettors excluded)
    var listVis = listPeople();
    $('peopleList').innerHTML = listVis.map(function (p) {
      return '<div class="prow" data-pid="' + p.id + '">' + (p.role === 'akan' ? '<span class="tag">အကန်</span>' : '') + (p.role === 'agent' ? '<span class="tag">Agent</span>' : '') + '<span class="nm">' + esc(p.name) + '</span>' +
        '<span>အဆ ' + esc(fmt(p.payout)) + (p.tote ? '-' + esc(fmt(p.tote)) : '') + '</span><span>ကော် ' + esc(fmt(p.commission)) + '%</span>' + (p.personLimit != null ? '<span>Limit ' + esc(fmt(p.personLimit)) + '</span>' : '') + (p.closedLimit != null ? '<span>ပိတ် ' + esc(fmt(p.closedLimit)) + '</span>' : '') + '</div>';
    }).join('');
    // Long-press a row (Pho Oct 22): edit / delete menu, same pattern
    // as the voucher line menu.
    $('peopleList').querySelectorAll('.prow').forEach(function (row) {
      var timer = null;
      row.addEventListener('pointerdown', function () {
        timer = setTimeout(function () { openPersonMenu(row.getAttribute('data-pid')); }, 550);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
        row.addEventListener(ev, function () { if (timer) clearTimeout(timer); });
      });
      row.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    });
  }
  // Pho Oct 22: numbers only - the dash inserts itself after the
  // 3-digit payout ("55010" -> "550-10"). His keyboard has no '/'.
  $('pPayout').addEventListener('input', function () {
    var d = normNum($('pPayout').value).replace(/\D/g, '');
    $('pPayout').value = d.length >= 3 ? d.slice(0, 3) + '-' + d.slice(3) : d;
  });

  $('addPersonBtn').addEventListener('click', function () {
    var name = $('pName').value.trim();
    // One field carries both rates: payout/tote, e.g. "550/10" (Pho Oct 22).
    var pr = normNum($('pPayout').value).split(/[\/-]/); // Pho's keyboard has no '/', so '-' works too
    var payout = Number(pr[0]);
    var tote = pr.length > 1 ? Number(pr[1]) : 0;
    var comm = Number(normNum($('pComm').value));
    if (!name || !(payout > 0) || !($('pComm').value.trim())) {
      $('peopleStatus').textContent = 'အမည် / အဆ / ကော် အကုန် ဖြည့်ပါ';
      return;
    }
    var pcEl = $('pClosed');
    var closedLimit = (pcEl && pcEl.value.trim() !== '') ? Number(normNum(pcEl.value)) : null;
    var plEl = $('pLimit');
    var personLimit = (plEl && plEl.value.trim() !== '') ? Number(normNum(plEl.value)) : null;
    var np = { id: uid(), name: name, payout: payout, tote: tote, commission: comm, role: $('pRole').value, closedLimit: closedLimit, personLimit: personLimit };
    state.people.push(np);
    Q('create', '3d_people', np.id, np);
    $('pName').value = ''; $('pPayout').value = ''; $('pComm').value = ''; if (pcEl) pcEl.value = ''; if (plEl) plEl.value = '';
    $('peopleStatus').textContent = '';
    save(); render();
  });

  /* ---------- entry board ---------- */
  var lastParse = [];
  // Board inheritance (Pho, Nov 1): a bare 3-digit line takes the
  // amount + form of the nearest amount-bearing line above it since
  // the last blank line ('ငွေတူလို့ထပ်မရေးတော့တာ' — 100 after
  // 500.1000 is straight@1000; 864 after 371r500 is perms@500). A
  // blank line clears the state ('လိုင်းခြားရင်ဖြတ် အုပ်စုမတူ').
  // Only exactly 3 digits inherit; anything else stays red. The
  // preview/voucher keep the TYPED line; only numbers/amounts come
  // from the synthesized parse.
  function inheritState(r) {
    if (!r || !r.ok || !r.items || !r.items.length) return null;
    return { amount: r.items[0].amount, perm: (r.kind === 'perm' || r.kind === 'listperm') };
  }
  function effectiveParse(ln, inh) {
    var r = parseLine(ln);
    if (r.ok) return { r: r, inh: inheritState(r), inherited: false, synth: null };
    if (!inh) return { r: r, inh: null, inherited: false, synth: null };
    var num = String(ln).trim().split('').map(function (c) { var code = c.charCodeAt(0); return (code >= 0x1040 && code <= 0x1049) ? String(code - 0x1040) : c; }).join('');
    if (!/^\d{3}$/.test(num)) return { r: r, inh: inh, inherited: false, synth: null };
    var synth = num + (inh.perm ? 'r' : '=') + inh.amount;
    var syn = parseLine(synth);
    if (!syn.ok) return { r: r, inh: inh, inherited: false, synth: null };
    syn.formula = String(ln).trim();
    return { r: syn, inh: inh, inherited: true, synth: synth };
  }
  function parseBoard() {
    var lines = $('board').value.split('\n');
    lastParse = [];
    var lineIdx = [];
    var inh = null;
    lines.forEach(function (ln, li) {
      if (!ln.trim()) { inh = null; return; }
      lineIdx.push(li);
      var e = effectiveParse(ln, inh);
      inh = e.inh;
      lastParse.push(e.r);
    });
    var valid = lastParse.filter(function (r) { return r.ok; });
    var bad = lastParse.filter(function (r) { return !r.ok; });
    var pv = $('preview');
    if (valid.length) {
      var html = valid.map(function (r) {
        if (r.kind === 'split') {
          var head = r.head || 1;
          var sIt = r.items.slice(0, head), rIt = r.items.slice(head);
          return '<div data-idx="' + lineIdx[lastParse.indexOf(r)] + '" style="-webkit-touch-callout:none;user-select:none">' + esc(r.formula) + ' → ' + head + ' လုံး × ' + fmt(sIt[0].amount) +
            (rIt.length ? ' + ကျန် ' + rIt.length + ' × ' + fmt(rIt[0].amount) : '') + '</div>';
        }
        if (r.kind === 'daekyan') {
          var rest = r.items.slice(1);
          return '<div data-idx="' + lineIdx[lastParse.indexOf(r)] + '" style="-webkit-touch-callout:none;user-select:none">' + esc(r.formula) + ' → ဒဲ့ ' + fmt(r.items[0].amount) +
            (rest.length ? ' + ကျန် ' + rest.length + ' × ' + fmt(rest[0].amount) : '') + '</div>';
        }
        return '<div data-idx="' + lineIdx[lastParse.indexOf(r)] + '" style="-webkit-touch-callout:none;user-select:none">' + esc(r.formula) + ' → ' + r.count + ' ကွက် × ' + fmt(r.items[0].amount) + '</div>';
      }).join('');
      var tc = valid.reduce(function (a, r) { return a + r.count; }, 0);
      var tt = valid.reduce(function (a, r) { return a + r.total; }, 0);
      html += '<div class="pt">စုစုပေါင်း ' + tc + ' ကွက် · ' + fmt(tt) + '</div>';
      pv.innerHTML = html; pv.style.display = 'block';
    } else pv.style.display = 'none';
    var bb = $('badbox');
    if (bad.length) {
      bb.innerHTML = bad.map(function (r) { return '<div data-idx="' + lineIdx[lastParse.indexOf(r)] + '" style="-webkit-touch-callout:none;user-select:none">' + esc(r.formula) + '</div>'; }).join('');
      bb.style.display = 'block';
    } else bb.style.display = 'none';
    $('saveBtn').disabled = !(valid.length && $('entryPerson').value);
    if (valid.length && !$('entryPerson').value) {
      $('entryStatus').textContent = (visiblePeople().length || entryAgentRows().length)
        ? 'အရင် လူ ရွေးပါ'
        : 'လူ မရှိသေး — လူစာရင်း မှာ အရင် ထည့်ပါ';
    } else if ($('entryStatus').textContent.indexOf('လူ') === 0 || $('entryStatus').textContent.indexOf('အရင်') === 0) {
      $('entryStatus').textContent = '';
    }
    var tc2 = valid.reduce(function (a, r) { return a + r.count; }, 0);
    var tt2 = valid.reduce(function (a, r) { return a + r.total; }, 0);
    $('boardCount').textContent = fmt(tc2);
    $('boardTotal').textContent = fmt(tt2);
    var pid = $('entryPerson').value, last = 0, maxB = 0;
    sessRecords().forEach(function (r) { if (r.personId === pid && r.batchNo > maxB) maxB = r.batchNo; });
    if (maxB) sessRecords().forEach(function (r) { if (r.personId === pid && r.batchNo === maxB) last += r.amount; });
    $('lastTotal').textContent = fmt(last);
  }
  $('board').addEventListener('input', parseBoard);
  $('board').addEventListener('input', hideExcl);
  $('entryPerson').addEventListener('change', hideExcl);

  /* ---------- paste (v81/v42, Pho Dec 12: Online Paste) ----------
     Ported from 3D Offline pasteToBoard. Read ONLY on Paste tap —
     opening the board, typing, or saving must NEVER pull clipboard
     text on its own. Bridge first (APK), then readText (Chrome asks
     permission; denied -> long-press hint). */
  function pasteToBoard() {
    function done() { parseBoard(); var b=$('board'); b.focus(); try{b.setSelectionRange(b.value.length,b.value.length);}catch(e){} kbScrollCaret(); }
    function hint() { $('entryStatus').textContent = 'Paste မရပါ — စာကို long-press နဲ့ paste လုပ်ပါ'; }
    var text = null;
    try {
      if (window.DeviceBridge && typeof window.DeviceBridge.getClipboardText === 'function') {
        text = window.DeviceBridge.getClipboardText();
      }
    } catch (e) { text = null; }
    if (typeof text === 'string') {
      if (text) {
        var b = $('board');
        b.value = (b.value ? b.value + '\n' : '') + text;
      }
      done();
      return;
    }
    if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
      navigator.clipboard.readText().then(function (t) {
        if (t) {
          var b2 = $('board');
          b2.value = (b2.value ? b2.value + '\n' : '') + t;
        }
        done();
      }, function () { hint(); });
    } else hint();
  }
  on('pasteBtn', 'click', pasteToBoard);
  window.pasteToBoard = pasteToBoard; // harness + console

  /* Dec 12 (Pho): စကန် -> အကုန်ဖျက်; double-tap board = phone keyboard
     (single tap keeps inputmode=none, blur restores it). */

  /* scan-original-photo:start */
  /* ---------- Scan original photo, RIGHT side (Dec 14) ----------
     After a successful scan the entry board splits: textarea left
     (~55%), the scanned slip photo right tall (~45%, object-fit
     contain) so lines can be checked against the original side by
     side. Tap the photo = full-screen enlarge; tap overlay/✕ closes
     the enlarge only; pane ✕ removes the photo. Save success,
     leaving the entry board (go to another section) and အကုန်ဖျက်
     all clear the photo and restore the full-width board.
     The photo shown is the SAME max-1280 JPEG blob that was sent to
     /scan — never a fresh full-size decode of the camera file, so
     the low-memory fix is not undone. */
  var scanPhotoObjUrl = null;
  function ensureScanPhotoEls() {
    var board = $('board');
    if (!board) return null;
    var cmp = $('scanCompare');
    if (!cmp) {
      var st = document.createElement('style');
      st.textContent = '#scanCompare{display:flex;gap:8px;align-items:stretch}#scanCompare #board{flex:1 1 auto;min-width:0;width:100%;box-sizing:border-box}#scanCompare.has-photo #board{flex:0 0 calc(55% - 4px);width:calc(55% - 4px)}#scanPhotoPane{flex:0 0 calc(45% - 4px);width:calc(45% - 4px);position:relative;min-height:44vh}#scanPhotoPane img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#0d0d0d;border:1px solid #444;border-radius:10px;box-sizing:border-box}#scanPhotoHint{position:absolute;left:0;right:0;bottom:0;padding:4px 6px;font-size:12px;text-align:center;color:#ffd94a;background:rgba(0,0,0,.55);border-radius:0 0 10px 10px;pointer-events:none}#scanPhotoClose{position:absolute;top:4px;right:4px;width:30px;height:30px;border:0;border-radius:15px;background:rgba(0,0,0,.65);color:#fff;font-size:15px;line-height:1;z-index:2}#scanPhotoOverlay{position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.94);display:none}#scanPhotoOverlay img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain}#scanPhotoOverlayClose{position:absolute;top:14px;right:14px;padding:10px 16px;border:0;border-radius:20px;background:#c9a227;color:#111;font-size:15px;font-weight:700;z-index:2}';
      board.parentNode.insertBefore(st, board);
      cmp = document.createElement('div');
      cmp.id = 'scanCompare';
      board.parentNode.insertBefore(cmp, board);
      cmp.appendChild(board);
    }
    if (!$('scanPhotoPane')) {
      var pane = document.createElement('div');
      pane.id = 'scanPhotoPane';
      pane.style.display = 'none';
      pane.innerHTML = '<img id="scanPhotoImg" alt="မူရင်း">' +
        '<button type="button" id="scanPhotoClose" aria-label="ပုံပိတ်">✕</button>' +
        '<div id="scanPhotoHint">မူရင်း · နှိပ်၍ ကြီး</div>';
      cmp.appendChild(pane);
    }
    if (!$('scanPhotoOverlay')) {
      var ov = document.createElement('div');
      ov.id = 'scanPhotoOverlay';
      ov.style.display = 'none';
      ov.innerHTML = '<img id="scanPhotoOverlayImg" alt="မူရင်း">' +
        '<button type="button" id="scanPhotoOverlayClose">✕ ပိတ်မည်</button>';
      cmp.parentNode.insertBefore(ov, cmp.nextSibling);
    }
    return cmp;
  }
  function clearScanPhoto() {
    if (scanPhotoObjUrl) {
      try { URL.revokeObjectURL(scanPhotoObjUrl); } catch (e) {}
      scanPhotoObjUrl = null;
    }
    var img = $('scanPhotoImg'); if (img) img.removeAttribute('src');
    var oimg = $('scanPhotoOverlayImg'); if (oimg) oimg.removeAttribute('src');
    var ov = $('scanPhotoOverlay'); if (ov) ov.style.display = 'none';
    var pane = $('scanPhotoPane'); if (pane) pane.style.display = 'none';
    var cmp = $('scanCompare'); if (cmp) cmp.classList.remove('has-photo');
  }
  function showScanPhoto(src) {
    if (!src) return false;
    var cmp = ensureScanPhotoEls();
    var img = $('scanPhotoImg'), pane = $('scanPhotoPane');
    if (!cmp || !img || !pane) return false;
    function apply(url, isObjUrl) {
      if (scanPhotoObjUrl && scanPhotoObjUrl !== url) {
        try { URL.revokeObjectURL(scanPhotoObjUrl); } catch (e) {}
      }
      scanPhotoObjUrl = isObjUrl ? url : null;
      img.src = url;
      pane.style.display = 'block';
      cmp.classList.add('has-photo');
    }
    if (typeof src === 'string') { apply(src, false); return true; }
    try {
      apply(URL.createObjectURL(src), true);
      return true;
    } catch (e) {
      // No blob URLs (old WebView): data-URL of the already-shrunk
      // 1280 JPEG only — still never the original full file.
      try {
        var fr = new FileReader();
        fr.onload = function () { apply(String(fr.result || ''), false); };
        fr.readAsDataURL(src);
        return true;
      } catch (e2) { return false; }
    }
  }
  ensureScanPhotoEls();
  on('scanPhotoPane', 'click', function (e) {
    if (e && e.target && e.target.id === 'scanPhotoClose') return;
    var img = $('scanPhotoImg'), ov = $('scanPhotoOverlay'), oimg = $('scanPhotoOverlayImg');
    if (!img || !ov || !oimg || !img.getAttribute('src')) return;
    oimg.src = img.src;
    ov.style.display = 'block';
  });
  on('scanPhotoClose', 'click', function (e) {
    if (e && e.stopPropagation) e.stopPropagation();
    clearScanPhoto();
  });
  on('scanPhotoOverlay', 'click', function () {
    var ov = $('scanPhotoOverlay'); if (ov) ov.style.display = 'none';
  });
  on('scanPhotoOverlayClose', 'click', function (e) {
    if (e && e.stopPropagation) e.stopPropagation();
    var ov = $('scanPhotoOverlay'); if (ov) ov.style.display = 'none';
  });
  window.scanShowPhoto = showScanPhoto; // harness + console
  window.scanClearPhoto = clearScanPhoto;
  /* scan-original-photo:end */

  on('clearBtn', 'click', function () {
    clearScanPhoto();
    $('board').value = '';
    parseBoard();
    $('entryStatus').textContent = '';
    var sc = $('scanCheck'); if (sc) { sc.textContent = ''; sc.style.display = 'none'; }
  });
  (function () {
    var ta = $('board'), lastTap = 0, kbArmed = false;
    ta.addEventListener('click', function () {
      var now = Date.now();
      if (now - lastTap < 400) {
        kbArmed = true;
        ta.removeAttribute('inputmode');
        ta.blur();
        setTimeout(function () { ta.focus(); kbArmed = false; }, 50);
      }
      lastTap = now;
    });
    ta.addEventListener('blur', function () {
      if (kbArmed) { kbArmed = false; return; }
      ta.setAttribute('inputmode', 'none');
    });
  })();

  /* Long-press a preview/badbox row to delete that board line (Pho, Oct 24):
     hold ~0.5s on a row and the line is gone — no confirm, like the
     competitor apps. Rows carry their board line index in data-idx.
     A small finger tremor (<=12px) must NOT cancel the hold — only a
     real drag/scroll does (Pho, Oct 25: plain pointermove cancel was
     too eager and the hold never fired). */
  function deleteBoardLine(li) {
    var ls = $('board').value.split('\n');
    if (li < 0 || li >= ls.length) return;
    ls.splice(li, 1);
    $('board').value = ls.join('\n');
    parseBoard();
    $('board').focus();
  }
  function bindRowDelete(el) {
    // Dec 12 (Pho): တတန်းခြင်းထိဖျက် — single tap on a preview/badbox
    // row deletes that board line (was long-press).
    el.addEventListener('click', function (e) {
      var row = e.target.closest ? e.target.closest('[data-idx]') : null;
      if (!row) return;
      deleteBoardLine(parseInt(row.getAttribute('data-idx'), 10));
    });
    el.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  }
  bindRowDelete($('preview'));
  bindRowDelete($('badbox'));

  /* ---------- quick keyboard (mock-approved layout, Oct 24) ---------- */
  var kbOpen = false;
  function kbSetCaret(pos) { try { $('board').setSelectionRange(pos, pos); } catch (e) {} kbScrollCaret(); }
  /* Long-line fix (Pho Dec 21): after quick-keyboard/paste insert,
     scroll board so caret (end of long line) is visible — amount
     must not appear stuck at end of first visual line. */
  function kbScrollCaret() {
    var b = $('board'); if (!b) return;
    try {
      var pos = b.selectionStart == null ? b.value.length : b.selectionStart;
      if (pos >= b.value.length - 1) { b.scrollTop = b.scrollHeight; return; }
      var before = b.value.slice(0, pos);
      var lines = before.split('\n').length;
      var lh = parseFloat(getComputedStyle(b).lineHeight) || 31;
      var y = lines * lh;
      if (y > b.scrollTop + b.clientHeight - lh) b.scrollTop = y - b.clientHeight + lh * 2;
      else if (y < b.scrollTop + lh) b.scrollTop = Math.max(0, y - lh * 2);
    } catch (e) {}
  }

  on('kbToggle', 'click', function () {
    kbOpen = !kbOpen;
    var kb = $('kb'); if (!kb) return;
    kb.style.display = kbOpen ? 'block' : 'none';
    $('kbToggle').classList.toggle('on', kbOpen);
    $('sec-entry').style.paddingBottom = kbOpen ? (kb.offsetHeight + 18) + 'px' : '';
    if (kbOpen) $('board').focus();
  });
  /* Amount auto-zeros (Pho Dec 17 23:25: 2D မှာ ပေါ်တယ် 3Dမှာ
     မပေါ်ဘူး) — same as 2D Master Offline v85: typing an amount
     shows two zeros at once (5 -> 500, 65 -> 6500), cursor stuck
     right after the zeros, next digit goes BEFORE them, one ⌫
     drops one zero (6500 -> 650). Starts ONLY in a clear amount
     position: right after = r R @ အာ * ** or an amount formula
     (ထွိုင် ရာပြည့် အခွ ရှေ့ပူး နောက်ပူး အပူးစုံ bare; digit+
     ထိပ်/နောက်/အလယ်/အပါ/ဘရိတ်/ပွင့်/ဒဲ့/ကျန်/စီးရီး).
     Never in a number position: 123 456 stays 123 456 (space
     does not start it in 3D). '*' can also separate members
     (123*456=500): zeros started after '*' are stripped if the
     next key is . / or = (never valid after a *-amount), so the
     member reading survives. Any other key / cursor move /
     phone-keyboard typing ends it; shown zeros are real text. */
  /* AUTOZERO-START */
  var kbAutoZeros = null; /* {pos, count:2|1, star:bool} */
  var KB_BARE_FORMULAS = ['ထွိုင်ဆယ်ကွက်', 'နောက်ပူး', 'ထိပ်ပူး', 'ရှေ့ပူး', 'အပူးစုံ', 'ရာပြည့်', 'အခွ', 'ထွိုင်'];
  function kbAmountStart(before) {
    if (/[=rR@*]$/.test(before) || before.endsWith('အာ')) return true;
    if (/(ထိပ်|နောက်|အလယ်)စီးရီး$/.test(before)) return true;
    if (/\d(ထိပ်|နောက်|အလယ်|အပါ|ဘရိတ်|ပွင့်|ဒဲ့|ကျန်)$/.test(before)) return true;
    return KB_BARE_FORMULAS.some(function (f) { return before.endsWith(f); });
  }
  function kbAutoLive(b) {
    if (!kbAutoZeros) return false;
    var st = b.selectionStart, en = b.selectionEnd;
    var zeros = kbAutoZeros.count === 2 ? '00' : '0';
    if (st !== kbAutoZeros.pos || en !== st ||
        b.value.slice(st - kbAutoZeros.count, st) !== zeros) {
      kbAutoZeros = null;
      return false;
    }
    return true;
  }
  /* Returns true when the key was fully handled here. */
  function kbAutoKey(b, t, setCaret) {
    var st = b.selectionStart == null ? b.value.length : b.selectionStart;
    var en = b.selectionEnd == null ? st : b.selectionEnd;
    var isDigit = /^[0-9]$/.test(t) || t === '000';
    if (t === '⌫' && st === en && st > 0 && kbAutoLive(b)) {
      b.value = b.value.slice(0, st - 1) + b.value.slice(st);
      setCaret(st - 1);
      kbAutoZeros.count -= 1;
      kbAutoZeros.pos = st - 1;
      if (kbAutoZeros.count <= 0) kbAutoZeros = null;
      return true;
    }
    if (isDigit && st === en && kbAutoLive(b)) {
      var at = st - kbAutoZeros.count;
      b.value = b.value.slice(0, at) + t + b.value.slice(at);
      kbAutoZeros.pos = st + t.length;
      setCaret(kbAutoZeros.pos);
      return true;
    }
    if (st === en && kbAutoLive(b) && kbAutoZeros.star &&
        (t === '.' || t === '/' || t === '=')) {
      var cut = st - kbAutoZeros.count;
      b.value = b.value.slice(0, cut) + t + b.value.slice(st);
      setCaret(cut + t.length);
      kbAutoZeros = null;
      return true;
    }
    var wasLive = kbAutoLive(b);
    kbAutoZeros = null;
    if (/^[1-9]$/.test(t) && st === en && !wasLive) {
      var after = b.value.slice(en);
      var before = b.value.slice(0, st);
      if ((after === '' || /^\s/.test(after)) && kbAmountStart(before)) {
        b.value = b.value.slice(0, st) + t + '00' + after;
        setCaret(st + 3);
        kbAutoZeros = { pos: st + 3, count: 2, star: before.endsWith('*') };
        return true;
      }
    }
    return false;
  }
  /* AUTOZERO-END */
  on('kb', 'click', function (e) {
    var k = e.target.closest('.k'); if (!k) return;
    var t = k.getAttribute('data-t');
    var b = $('board'); if (!b) return;
    var st = b.selectionStart == null ? b.value.length : b.selectionStart;
    var en = b.selectionEnd == null ? st : b.selectionEnd;
    b.focus();
    if (kbAutoKey(b, t, kbSetCaret)) {
      b.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    if (t === '⌫') {
      if (en > st) { b.value = b.value.slice(0, st) + b.value.slice(en); kbSetCaret(st); }
      else if (st > 0) { b.value = b.value.slice(0, st - 1) + b.value.slice(st); kbSetCaret(st - 1); }
    } else {
      var ins = t === '⏎' ? '\n' : t;
      b.value = b.value.slice(0, st) + ins + b.value.slice(en);
      kbSetCaret(st + ins.length);
    }
    b.dispatchEvent(new Event('input', { bubbles: true }));
  });
  $('entryPerson').addEventListener('change', parseBoard);

  /* ---------- photo scan intake (Scan UI, Dec 14) ----------
     📷 Scan -> camera/gallery -> compress max 1280px JPEG (low-memory scaled decode) -> POST
     {image_b64, app:'3d'} to the scan endpoint -> returned lines are
     APPENDED to the board as an editable draft + written-total
     cross-check. Nothing is ever auto-saved: the user checks/edits
     every line, then taps သိမ်းမည် himself. */
  // Low-memory compress (Dec 14): scaled decode FIRST so a full-size
  // camera photo is never held in RAM (that crashed low-memory phones).
  // Chain: createImageBitmap resizeWidth 1280 -> plain bitmap -> Image.
  // Canvas max 1280, JPEG q0.8 via toBlob. On ANY failure reject
  // 'scan-too-large' — the original full file is NEVER sent as fallback.
  function shrinkImage(file) {
    function canvasBlob(src, sw, sh, release) {
      return new Promise(function (resolve, reject) {
        var cv = null, released = false;
        function rel() { if (!released) { released = true; if (release) release(); } }
        function fail() {
          rel();
          if (cv) { cv.width = cv.height = 0; cv = null; }
          reject(new Error('scan-too-large'));
        }
        try {
          var sc = Math.min(1, 1280 / Math.max(sw, sh));
          cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(sw * sc));
          cv.height = Math.max(1, Math.round(sh * sc));
          cv.getContext('2d').drawImage(src, 0, 0, cv.width, cv.height);
        } catch (e) { fail(); return; }
        rel(); // decoded source freed before encode
        if (cv.toBlob) {
          try {
            cv.toBlob(function (b) {
              if (cv) { cv.width = cv.height = 0; cv = null; }
              if (b) resolve(b); else reject(new Error('scan-too-large'));
            }, 'image/jpeg', 0.8);
          } catch (e) { fail(); }
        } else if (cv.toDataURL) {
          // Compressed-canvas fallback only (never the original file).
          var data = null;
          try { data = cv.toDataURL('image/jpeg', 0.8); } catch (e) { fail(); return; }
          cv.width = cv.height = 0; cv = null;
          try {
            var bin = atob(String(data).split(',')[1] || '');
            var bytes = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            resolve(new Blob([bytes], { type: 'image/jpeg' }));
          } catch (e) { reject(new Error('scan-too-large')); }
        } else fail();
      });
    }
    function drawBmp(bmp) {
      return canvasBlob(bmp, bmp.width, bmp.height, function () {
        if (bmp.close) { try { bmp.close(); } catch (e) {} }
      });
    }
    function viaImage() {
      return new Promise(function (resolve, reject) {
        var url = null, img = new Image(), settled = false, timer = null;
        function cleanup() {
          if (timer) { clearTimeout(timer); timer = null; }
          try { img.src = ''; } catch (e) {}
          if (url) { try { URL.revokeObjectURL(url); } catch (e) {} url = null; }
        }
        function fail() {
          if (settled) return; settled = true; cleanup();
          reject(new Error('scan-too-large'));
        }
        img.onload = function () {
          if (settled) return; settled = true;
          if (timer) { clearTimeout(timer); timer = null; }
          canvasBlob(img, img.naturalWidth || img.width,
            img.naturalHeight || img.height, cleanup).then(resolve, reject);
        };
        img.onerror = fail;
        timer = setTimeout(fail, 15000);
        try { url = URL.createObjectURL(file); } catch (e) { fail(); return; }
        img.src = url;
      });
    }
    if (typeof createImageBitmap === 'function') {
      // Fallbacks run only on DECODE failure; a canvas/encode failure
      // rejects straight away (retrying bigger would use MORE memory).
      return createImageBitmap(file, { resizeWidth: 1280, resizeQuality: 'medium' })
        .then(drawBmp, function () {
          return createImageBitmap(file).then(drawBmp, viaImage);
        });
    }
    return viaImage();
  }

  function blobToB64(blob) {
    return new Promise(function (resolve, reject) {
      var fr = new FileReader();
      fr.onload = function () {
        var s = String(fr.result || '');
        var i = s.indexOf(',');
        resolve(i >= 0 ? s.slice(i + 1) : s);
      };
      fr.onerror = function () { reject(new Error('scan-read')); };
      fr.readAsDataURL(blob);
    });
  }


/* Scan speed (Dec 14 measurements): binary JPEG upload (no base64 +33%),
   90s timeout, one fast-fail retry, adaptive shrink only >140KB.
   Falls back to legacy JSON if an old server answers 400. */
function scanSpdB64ToBlob(b64){try{var bin=atob(b64),bytes=new Uint8Array(bin.length);for(var i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return new Blob([bytes],{type:'image/jpeg'});}catch(e){return null;}}
function scanSpdBlobToB64(blob){return new Promise(function(res,rej){var fr=new FileReader();fr.onload=function(){var s=String(fr.result||''),i=s.indexOf(',');res(i>=0?s.slice(i+1):s);};fr.onerror=rej;fr.readAsDataURL(blob);});}
function scanSpdMaybeShrink(blob){
  if(!blob||blob.size<=140*1024||typeof createImageBitmap!=='function')return Promise.resolve(blob);
  return createImageBitmap(blob).then(function(bmp){
    return new Promise(function(res){
      try{
        var sc=Math.min(1,1024/Math.max(bmp.width,bmp.height));
        var cv=document.createElement('canvas');
        cv.width=Math.max(1,Math.round(bmp.width*sc));cv.height=Math.max(1,Math.round(bmp.height*sc));
        cv.getContext('2d').drawImage(bmp,0,0,cv.width,cv.height);
        if(bmp.close)bmp.close();
        if(cv.toBlob)cv.toBlob(function(b){cv.width=cv.height=0;res(b&&b.size<blob.size?b:blob);},'image/jpeg',0.72);
        else res(blob);
      }catch(e){res(blob);}
    });
  }).catch(function(){return blob;});
}
function scanSpdPost(blob,app,headers,onRetry){
  var base=(typeof window!=='undefined'&&window.SCAN_URL)||'https://bot.23ledger.com/scan';
  var t0=Date.now();
  function attempt(n,useJson){
    var ctrl=(typeof AbortController!=='undefined')?new AbortController():null;
    var timer=ctrl?setTimeout(function(){ctrl.abort();},90000):null;
    var h={},k;for(k in (headers||{}))h[k]=headers[k];
    var bodyP;
    if(useJson){h['Content-Type']='application/json';bodyP=scanSpdBlobToB64(blob).then(function(b64){return JSON.stringify({image_b64:b64,app:app});});}
    else{h['Content-Type']='image/jpeg';bodyP=Promise.resolve(blob);}
    return bodyP.then(function(body){
      return fetch(useJson?base:base+(base.indexOf('?')>=0?'&':'?')+'app='+app,{method:'POST',headers:h,body:body,signal:ctrl?ctrl.signal:undefined});
    }).then(function(res){
      if(timer)clearTimeout(timer);
      return res.json().catch(function(){return null;}).then(function(d){
        if(res.ok&&d&&Array.isArray(d.lines))return d;
        if(!useJson&&res.status===400)return attempt(n,true);
        var err=new Error('scan-service');err.scanStatus=res.status;
        err.scanCode=d&&d.code;err.scanMsg=d&&d.error;
        err.scanTransient=(res.status===422&&(!err.scanCode||err.scanCode==='transient'));
        throw err;
      });
    }).catch(function(e){
      if(timer)clearTimeout(timer);
      if(e&&e.name==='AbortError'){var te=new Error('scan-timeout');te.scanMsg='❌ Scan ကြာနေတယ် — လိုင်းနှေးလို့ ဖြစ်နိုင်တယ်၊ ပြန်ကြိုးစားပါ';throw te;}
      var transient=e&&(e.scanTransient||!e.scanStatus);
      if(transient&&n===0&&Date.now()-t0<25000){
        if(onRetry)try{onRetry();}catch(_){}
        return new Promise(function(r){setTimeout(r,1200);}).then(function(){return attempt(1,useJson);});
      }
      if(e&&!e.scanMsg)e.scanMsg='❌ Scan မရပါ — လိုင်းစစ်ပြီး ပြန်ကြိုးစားပါ';
      throw e;
    });
  }
  return attempt(0,false);
}

  function scanImage(blob) {
    return scanSpdMaybeShrink(blob).then(function (b) {
      return scanSpdPost(b, '3d', {}, function () { var el = $('entryStatus'); if (el) el.textContent = '⏳ လိုင်းနှေးနေတယ် — ပြန်ကြိုးစားနေတယ်…'; });
    });
  }

  // Total of the scanned lines alone (board may already hold other
  // lines), parsed with the same inheritance the board preview uses.
  function scanLinesTotal(lines) {
    var inh = null, total = 0, bad = 0;
    lines.forEach(function (ln) {
      if (!String(ln).trim()) { inh = null; return; }
      var e = effectiveParse(ln, inh);
      inh = e.inh;
      if (e.r && e.r.ok) total += e.r.total; else bad++;
    });
    return { total: total, bad: bad };
  }

  function scanWrittenTotal(v) {
    if (typeof v === 'number' && isFinite(v) && v > 0) return Math.round(v);
    if (typeof v === 'string') {
      var s = v.split('').map(function (c) {
        var code = c.charCodeAt(0);
        return (code >= 0x1040 && code <= 0x1049) ? String(code - 0x1040) : c;
      }).join('').replace(/[^0-9]/g, '');
      var n = parseInt(s, 10);
      if (n > 0) return n;
    }
    return null;
  }

  function applyScanResult(d, photoBlob) {
    var lines = (d && Array.isArray(d.lines) ? d.lines : [])
      .map(function (x) { return String(x == null ? '' : x).trim(); })
      .filter(function (x) { return !!x; });
    if (!lines.length) {
      $('entryStatus').textContent = 'စကန်က ဘာမှ မဖတ်ရ — ပုံကြည်အောင် ပြန်ရိုက်ပါ';
      return false;
    }
    var b = $('board');
    b.value = (b.value.trim() ? b.value.replace(/\n*$/, '\n') : '') + lines.join('\n') + '\n';
    parseBoard();
    var scanned = scanLinesTotal(lines);
    var written = scanWrittenTotal(d.written_total);
    var msg;
    if (written == null) {
      msg = 'စာရွက်စုစုပေါင်း မတွေ့ — စကန်လိုင်းစုစုပေါင်း ' + fmt(scanned.total) + ' · တိုက်စစ်ပါ';
    } else if (written === scanned.total) {
      msg = '✅ စာရွက်စုစုပေါင်း ' + fmt(written) + ' — စကန်လိုင်းစုစုပေါင်း ' + fmt(scanned.total) + ' ကိုက်တယ်';
    } else {
      msg = '⚠️ စာရွက်စုစုပေါင်း ' + fmt(written) + ' — စကန်လိုင်းစုစုပေါင်း ' + fmt(scanned.total) + ' မကိုက်ဘူး၊ တိုက်စစ်ပါ';
    }
    if (scanned.bad) msg += ' · ပုံစံမမှန် ' + scanned.bad + ' လိုင်း (အနီ)';
    var unc = (d && Array.isArray(d.uncertain) ? d.uncertain : [])
      .map(function (x) { return String(x == null ? '' : x).trim(); })
      .filter(function (x) { return !!x; });
    if (unc.length) msg += ' · မသေချာ: ' + unc.join(', ');
    var sc = $('scanCheck');
    if (sc) { sc.textContent = msg; sc.style.display = 'block'; }
    $('entryStatus').textContent = '⚠️ မူရင်းနဲ့စစ်ပြီးမှ Save ပါ။ ';
    if (photoBlob) showScanPhoto(photoBlob);
    return true;
  }
  window.scanApplyResult = applyScanResult; // harness + console

  // Scan chooser: 📷 ကင်မရာ / 🖼 Photo. Skew-safe: old HTML has no
  // chooser/inputs, so every wire goes through on() and null checks —
  // stale cached HTML can never stop boot.
  function hideScanChoice() { var c = $('scanChoice'); if (c) c.style.display = 'none'; }
  on('scanBtn', 'click', function () {
    var c = $('scanChoice');
    if (!c) { var sf0 = $('scanFile'); if (sf0) sf0.click(); return; }
    c.style.display = (c.style.display === 'none' || !c.style.display) ? 'block' : 'none';
  });
  on('scanCamBtn', 'click', function () { hideScanChoice(); openScanCam(); });
  on('scanPhotoBtn', 'click', function () { hideScanChoice(); var sf = $('scanFile'); if (sf) sf.click(); });
  on('scanChoiceClose', 'click', hideScanChoice);
  var scanBusy = false;
  function startScan(f, preShrunk) {
    if (!f || scanBusy) return;
    scanBusy = true;
    var sb = $('scanBtn'); if (sb) sb.disabled = true;
    $('entryStatus').textContent = 'စကန် ဖတ်နေတယ်…';
    function done() { scanBusy = false; var b2 = $('scanBtn'); if (b2) b2.disabled = false; }
    var photoBlob = null;
    (preShrunk ? Promise.resolve(f) : shrinkImage(f)).then(function (b) { photoBlob = b; return scanImage(b); }).then(function (d) {
      applyScanResult(d, photoBlob);
      done();
    }).catch(function (e) {
      $('entryStatus').textContent = (e && e.scanMsg) ? e.scanMsg : (e && e.message === 'scan-too-large')
        ? '❌ ပုံကြီးလွန်းတယ် — Photo ကနေ ရွေးပါ'
        : (e && e.message === 'scan-service')
          ? 'စကန် service မအား — ခဏနေ ပြန်ကြိုးစားပါ'
          : 'စကန် မရ — internet စစ်ပြီး ပြန်ကြိုးစားပါ';
      done();
    });
  }
  function onScanPicked() {
    var f = this.files && this.files[0];
    this.value = '';
    startScan(f, false);
  }
  /* scan-incamera:start */
  /* ---------- in-page camera (Dec 14) ----------
     capture="environment" intent -> MIUI kills low-memory Chrome and
     the photo is lost. 📷 ကင်မရာ now opens getUserMedia in-page;
     ရိုက်မည် captures the frame to canvas max 1280 JPEG q0.8 and
     hands it to the existing scan flow. Tracks stop on close/capture.
     getUserMedia unavailable/denied -> fallback to the existing
     capture input. Skew-safe: stale HTML has no modal, every wire
     goes through on() and every element is null-checked. */
  var scanCamStream = null, scanCamOpening = false;
  function scanCamFallback(msg) {
    // Low-memory fix (Dec 15): NEVER fall back to the external capture
    // input — MIUI kills Chrome behind the camera app and the photo is
    // lost. Stay in-page; Pho allows Camera or uses Photo instead.
    stopScanCam();
    var es = $('entryStatus'); if (es) es.textContent = msg || '⚠️ ကင်မရာ မရပါ — Camera Allow လုပ်ပြီး ပြန်နှိပ်ပါ၊ ဒါမှမဟုတ် Photo ရွေးပါ';
  }
  function stopScanCam() {
    if (scanCamStream) {
      try {
        scanCamStream.getTracks().forEach(function (t) {
          try { t.stop(); } catch (e) {}
        });
      } catch (e) {}
      scanCamStream = null;
    }
    var v = $('scanCamVideo');
    if (v) { try { v.pause(); } catch (e) {} v.srcObject = null; }
    var m = $('scanCamModal'); if (m) m.style.display = 'none';
  }
  function openScanCam() {
    if (scanBusy) return;
    if (scanCamStream || scanCamOpening) return;
    var modal = $('scanCamModal'), video = $('scanCamVideo');
    if (!modal || !video || !navigator.mediaDevices ||
        !navigator.mediaDevices.getUserMedia) { scanCamFallback(); return; }
    scanCamOpening = true;
    // Capped stream (less RAM on low-memory phones); plain-video retry
    // if the capped/back-camera request is rejected. Permission or
    // no-camera errors do not retry.
    navigator.mediaDevices.getUserMedia(
      { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280, max: 1920 }, height: { ideal: 720, max: 1080 } }, audio: false }
    ).catch(function (e) {
      if (e && (e.name === 'NotAllowedError' || e.name === 'SecurityError' || e.name === 'NotFoundError')) throw e;
      return navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    }).then(function (stream) {
      scanCamOpening = false;
      scanCamStream = stream;
      video.srcObject = stream;
      modal.style.display = 'flex';
      var p = video.play && video.play();
      if (p && p.catch) p.catch(function () {});
    }).catch(function () {
      scanCamOpening = false;
      stopScanCam();
      scanCamFallback();
    });
  }
  function shootScanCam() {
    var video = $('scanCamVideo');
    if (!video || !scanCamStream) return;
    var vw = video.videoWidth || 0, vh = video.videoHeight || 0;
    if (!vw || !vh) return; // frame not ready yet, keep modal open
    var sc = Math.min(1, 1280 / Math.max(vw, vh));
    var cv = document.createElement('canvas');
    cv.width = Math.max(1, Math.round(vw * sc));
    cv.height = Math.max(1, Math.round(vh * sc));
    try { cv.getContext('2d').drawImage(video, 0, 0, cv.width, cv.height); }
    catch (e) { cv.width = cv.height = 0; scanCamFallback('❌ ပုံရိုက်မရပါ — ပြန်ကြိုးစားပါ'); return; }
    stopScanCam(); // camera off before encode + scan
    function deliver(b) {
      cv.width = cv.height = 0;
      if (b) startScan(b, true); else scanCamFallback('❌ ပုံရိုက်မရပါ — ပြန်ကြိုးစားပါ');
    }
    if (cv.toBlob) {
      try { cv.toBlob(deliver, 'image/jpeg', 0.8); }
      catch (e) { deliver(null); }
    } else if (cv.toDataURL) {
      try {
        var bin = atob(String(cv.toDataURL('image/jpeg', 0.8)).split(',')[1] || '');
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        deliver(new Blob([bytes], { type: 'image/jpeg' }));
      } catch (e) { deliver(null); }
    } else deliver(null);
  }
  on('scanCamShoot', 'click', shootScanCam);
  on('scanCamClose', 'click', stopScanCam);
  window.scanCamOpen = openScanCam; // harness + console
  window.scanCamStop = stopScanCam;
  window.scanCamShoot = shootScanCam;
  /* scan-incamera:end */
  on('scanFile', 'change', onScanPicked);
  on('scanCam', 'change', onScanPicked);

  // In-app hedge transfer (Pho Oct 22): the clipboard round-trip
  // (copy over-limit text -> paste on the entry board) is blocked by
  // Chrome, so the excess lines go straight from app state to the board.
  on('overBtn', 'click', function () {
    if (!overLines) { $('entryStatus').textContent = 'အကျွံ မရှိ'; return; }
    var b = $('board');
    b.value = (b.value.trim() ? b.value.replace(/\n*$/, '\n') : '') + overLines + '\n';
    parseBoard();
    $('entryStatus').textContent = 'အကျွံ ထည့်ပြီး — စစ် ပြီး သိမ်းပါ';
  });

  // Session lock (Pho Oct 24): once the winning number is entered,
  // the session's bets are frozen - no new entries, edits or deletes.
  // The winning number itself can still be corrected on its screen.
  function winLocked() { var s = sess(); return !!(s && (s.winning || s.closed)); }
  var LOCK_MSG = '\u1015\u1031\u102b\u1000\u103a\u101e\u102e\u1038 \u1011\u100a\u103a\u1037\u1015\u103c\u102e\u1038';
  function lockPrefix() { var s = sess(); return (s && s.winning) ? LOCK_MSG : 'ပွဲစဉ် ပိတ်ထားသည်'; }
  function renderCloseToggle() {
    var b = $('closeToggle'); if (!b) return;
    var s = sess();
    if (s && s.closed) { b.textContent = '\u1015\u102d\u1010\u103a\u1011\u102c\u1038\u101e\u100a\u103a \u00b7 \u1015\u103c\u1014\u103a\u1016\u103d\u1004\u103a\u1037\u1019\u100a\u103a'; b.className = 'sbtn'; }
    else { b.textContent = 'ပွဲစဉ် ပိတ်မည်'; b.className = 'danger'; }
  }
  on('closeToggle', 'click', function () {
    var s = sess(); if (!s) return;
    s.closed = !s.closed;
    /* closedAt (Pho Oct 31): the close moment — server pushes created
       before it still ledger; pushes after it never do. */
    s.closedAt = s.closed ? Date.now() : null;
    Q('update', '3d_sessions', s.id, s); save(); renderCloseToggle(); render();
  });

  $('exclSaveBtn').addEventListener('click', function () {
    if (!exclPending) return;
    var nums = exclPending.all || [exclPending.n];
    hideExcl();
    var inh = null;
    var out = $('board').value.split('\n').map(function (ln) {
      if (!ln.trim()) { inh = null; return ln; }
      var e = effectiveParse(ln, inh);
      inh = e.inh;
      var r = e.r;
      if (!r.ok) return ln;
      var hit = r.items.filter(function (it) { return nums.indexOf(it.number) >= 0; }).map(function (it) { return it.number; });
      var uniq = hit.filter(function (x, i) { return hit.indexOf(x) === i; });
      if (!uniq.length) return ln;
      // An inherited line cannot carry {-...} on its typed text (the
      // bare number alone does not parse), so the exclusion rides on
      // the synthesized line, which parses and saves correctly.
      return (e.inherited ? e.synth : ln) + '{-' + uniq.join('/') + '}';
    });
    $('board').value = out.join('\n');
    parseBoard();
    if (!lastParse.every(function (r) { return r.ok; })) { $('entryStatus').textContent = 'ပုံစံ မမှန် — ပြန် စစ် ပါ'; return; }
    $('saveBtn').click();
  });

  $('saveBtn').addEventListener('click', function () {
    hideExcl();
    if (winLocked()) { $('entryStatus').textContent = lockPrefix() + ' — ထိုး မရတော့ပါ'; return; }
    var pid = $('entryPerson').value;
    if (!pid) return;
    var valid = lastParse.filter(function (r) { return r.ok; });
    if (!valid.length) return;
    var s = sess();
    var newItems = [];
    valid.forEach(function (r) { r.items.forEach(function (it) { newItems.push({ number: it.number, amount: it.amount, isFormula: r.kind !== 'single' }); }); });
    // Master agent entry (Pho Oct 31): selecting an agent row enters
    // under the agent name — no bettor split. The aggregate cap
    // (agentClosedViolation) applies, not the per-person check.
    var selPerson = person(pid);
    var selAgentCode = (selPerson && selPerson.agentId) || null;
    var badC = selAgentCode ? agentClosedViolation(selAgentCode, newItems, null) : closedViolation(pid, newItems, null);
    if (badC) { showExcl(badC); return; }
    var badL = selAgentCode ? agentLimitViolation(selAgentCode, newItems, null) : limitViolation(pid, newItems, null);
    if (badL) { showExcl(badL); return; }
    var batchNo = 1;
    sessRecords().forEach(function (r) {
      if (r.personId === pid && r.batchNo >= batchNo) batchNo = r.batchNo + 1;
    });
    valid.forEach(function (r) {
      var lineId = uid();
      r.items.forEach(function (it) {
        var rec = {
          id: uid(), sessionId: s.id, personId: pid, batchNo: batchNo,
          lineId: lineId, number: it.number, amount: it.amount,
          formula: r.formula, isFormula: r.kind !== 'single',
          agentId: selAgentCode
        };
        state.records.push(rec);
        Q('create', '3d_records', rec.id, rec);
      });
    });
    // Pho Oct 22: only the saved (green) lines leave the board —
    // invalid (red) lines STAY so they can be fixed and resubmitted.
    var leftover = lastParse.filter(function (r) { return !r.ok && r.formula; })
      .map(function (r) { return r.formula; }).join('\n');
    $('board').value = leftover;
    clearScanPhoto();
    parseBoard();
    save(); render();
    $('entryStatus').textContent = 'NO ' + batchNo + ' သိမ်းပြီး' +
      (leftover ? ' — နီ တဲ့ လိုင်း ကျန် နေ တယ်' : '');
  });

  /* ---------- ledger ---------- */
  var hundred = 0;
  // Tote set of a session's winning number (Pho's canon): its other
  // permutations + the whole number -1/+1. Null when no winning set.
  function toteSetOf(s) {
    if (!s.winning) return null;
    var set = {};
    Parser3D.perms3(s.winning[0], s.winning[1], s.winning[2]).forEach(function (n) { if (n !== s.winning) set[n] = 1; });
    var wv = parseInt(s.winning, 10);
    if (wv > 0) set[String(wv - 1).padStart(3, '0')] = 1;
    if (wv < 999) set[String(wv + 1).padStart(3, '0')] = 1;
    return set;
  }

  function renderLedger() {
    var s = sess();
    $('limitBtn').textContent = 'Limit ' + fmt(s.limit);
    $('digits').innerHTML = BUR.map(function (d, i) {
      return '<div class="dig' + (i === hundred ? ' on' : '') + '" data-h="' + i + '">' + i + '</div>';
    }).join('');
    document.querySelectorAll('#digits .dig').forEach(function (el) {
      el.addEventListener('click', function () { hundred = Number(el.getAttribute('data-h')); renderLedger(); });
    });
    var totals = totalsByNumber();
    var ltset = toteSetOf(s);
    // Pho Oct 31 (net total): All Total = net sum over all numbers,
    // negatives included — an over-hedged number reduces the total, so it
    // reconciles with home တက်ငွေ. Grid cells still show negatives hed.
    var tSum = 0;
    Object.keys(totals).forEach(function (k) { tSum += totals[k]; });
    $('ledTotal').textContent = fmt(tSum);
    // Trade custom (Pho Oct 22): the count is an exposure gauge, NOT a
    // number/line count - akwets = All Total / Limit (floor).
    // 700,600 / 19,000 = 36 akwets; 100,000 / 5,000 = 20.
    $('ledCount').textContent = fmt(s.limit > 0 ? Math.floor(tSum / s.limit) : 0);
    var html = '';
    for (var i = 0; i < 100; i++) {
      var num = String(hundred * 100 + i).padStart(3, '0');
      var amt = totals[num] || 0;
      var cls = 'cell';
      if (amt < 0) cls += ' hed';
      if (amt > s.limit) cls += ' hot';
      if (ltset && ltset[num]) cls += ' tote';
      if (s.winning && s.winning === num) cls += ' win';
      html += '<div class="' + cls + '"><div class="n">' + num + '</div><div class="a">' +
        (amt ? fmt(amt) : '—') + '</div></div>';
    }
    $('ledgerGrid').innerHTML = html;
  }
  $('limitBtn').addEventListener('click', function () {
    $('limitInput').value = sess().limit;
    $('limitModal').classList.remove('hidden');
  });
  $('limitCancel').addEventListener('click', function () { $('limitModal').classList.add('hidden'); });
  $('limitSave').addEventListener('click', function () {
    var v = Number($('limitInput').value);
    if (v > 0) { sess().limit = v; Q('update', '3d_sessions', sess().id, sess()); save(); }
    $('limitModal').classList.add('hidden');
    render();
  });

  /* ---------- winning ---------- */
  $('winBtn').addEventListener('click', function () {
    var v = normNum($('winInput').value.trim());
    if (!/^\d{3}$/.test(v)) { $('winStatus').textContent = 'ဂဏန်း ၃ လုံး ထည့်ပါ'; return; }
    sess().winning = v; Q('update', '3d_sessions', sess().id, sess()); save();
    $('winStatus').textContent = 'ပေါက်သီး ' + v;
    render();
  });

  /* ---------- daily summary ---------- */
  function renderDaily() {
    var s = sess();
    var recs = sessRecords();
    if (!recs.length) { $('dailyBox').innerHTML = '<div class="empty">စာရင်း မရှိသေး</div>'; return; }
    // Tote set of the winning number (Pho's canon): its other
    // permutations + the whole number -1/+1 (789 -> 788, 790).
    var tset = null;
    if (s.winning) {
      tset = {};
      Parser3D.perms3(s.winning[0], s.winning[1], s.winning[2]).forEach(function (n) {
        if (n !== s.winning) tset[n] = 1;
      });
      var wv = parseInt(s.winning, 10);
      if (wv > 0) tset[String(wv - 1).padStart(3, '0')] = 1;
      if (wv < 999) tset[String(wv + 1).padStart(3, '0')] = 1;
    }
    var byPerson = {};
    recs.forEach(function (r) {
      byPerson[r.personId] = byPerson[r.personId] || { bet: 0, win: 0, tote: 0 };
      byPerson[r.personId].bet += r.amount;
      if (s.winning && r.number === s.winning) byPerson[r.personId].win += r.amount;
      else if (tset && tset[r.number]) byPerson[r.personId].tote += r.amount;
    });
    var rows = '', T = { bet: 0, win: 0, tote: 0, net: 0 };
    var agentAgg = {}, agentOrder = [];
    state.people.forEach(function (p) {
      var d = byPerson[p.id];
      if (!d) return;
      var pay = d.win * p.payout + d.tote * (p.tote || 0);
      // bettors PLUS / akan MINUS (Pho hand-verified Oct 23: NN 104,100 @25% + tote 6,000x10 = -18,075)
      var net = p.role === 'akan'
        ? -d.bet * (1 - p.commission / 100) + pay
        : d.bet * (1 - p.commission / 100) - pay;
      T.bet += d.bet; T.win += d.win; T.tote += d.tote;
      if (isAgentPerson(p)) {
        // Agent bettors roll up under the agent's name ONLY (privacy
        // rule) — their names and rates never render. The agent
        // row's net is settled at the AGENT's Master-set terms
        // below, not at bettor rates (bettorNet is only the
        // fallback until terms are set).
        if (!agentAgg[p.agentId]) { agentAgg[p.agentId] = { bet: 0, win: 0, tote: 0, bettorNet: 0, net: 0 }; agentOrder.push(p.agentId); }
        var a = agentAgg[p.agentId];
        a.bet += d.bet; a.win += d.win; a.tote += d.tote; a.bettorNet += net;
        return;
      }
      T.net += net;
      var nc = net < 0 ? 'neg' : (net > 0 ? 'pos' : '');
      rows += '<tr><td>' + (p.role === 'akan' ? '<span class="tag">အကန်</span> ' : '') + esc(p.name) + '</td><td>' + fmt(d.bet) + '</td><td>' + fmt(d.win) +
        '</td><td>' + fmt(d.tote) +
        '</td><td class="' + nc + '">' + fmt(net) + '</td></tr>';
    });
    agentOrder.forEach(function (code) {
      var a = agentAgg[code];
      // Master-set agent terms (Pho Oct 24): if Master registered
      // this agent with terms (payout > 0), settle the whole agent
      // total at those terms; otherwise fall back to bettor math.
      var ap = agentPersonFor(code);
      if (ap && ap.payout > 0) a.net = a.bet * (1 - ap.commission / 100) - a.win * ap.payout - a.tote * (ap.tote || 0);
      else a.net = a.bettorNet;
      T.net += a.net;
      var nc = a.net < 0 ? 'neg' : (a.net > 0 ? 'pos' : '');
      rows += '<tr><td>' + esc(agentLabel(code)) + '</td><td>' + fmt(a.bet) + '</td><td>' + fmt(a.win) +
        '</td><td>' + fmt(a.tote) +
        '</td><td class="' + nc + '">' + fmt(a.net) + '</td></tr>';
    });
    var tc = T.net < 0 ? 'neg' : (T.net > 0 ? 'pos' : '');
    var html =
      '<table class="grid"><tr><th>အမည်</th><th>တက်ငွေ</th><th>အပေါက်</th><th>တွဒ်</th><th>ကျန်</th></tr>' +
      rows +
      '<tr class="tot"><td>စုစုပေါင်း</td><td>' + fmt(T.bet) + '</td><td>' + fmt(T.win) +
      '</td><td>' + fmt(T.tote) +
      '</td><td class="' + tc + '">' + fmt(T.net) + '</td></tr></table>';
    $('dailyBox').innerHTML = html;
  }

  /* ---------- vouchers ---------- */
  /* ---------- voucher copy (Pho Oct 31): Copy on a NO row copies that NO batch ---------- */
  var vcopyTexts = {};
  function voucherCopyLine(lineRecs) {
    var formula = String((lineRecs[0] && lineRecs[0].formula) || '').trim();
    function exact(text) {
      if (!text) return false;
      var r;
      try { r = parseLine(text); } catch (e) { return false; }
      return !!(r && r.ok && r.items && r.items.length === lineRecs.length &&
        r.items.every(function (it, i) {
          return it.number === lineRecs[i].number && it.amount === lineRecs[i].amount;
        }));
    }
    var cands = [];
    function add(t) { if (t && cands.indexOf(t) < 0) cands.push(t); }
    var uniform = lineRecs.every(function (r) { return r.amount === lineRecs[0].amount; });
    if (uniform && formula) {
      var A = lineRecs[0].amount;
      var excl = '', core = formula;
      var xm = core.match(/\{-[^{}]*\}\s*$/);
      if (xm) { excl = xm[0].trim(); core = core.slice(0, xm.index).trim(); }
      core = core.replace(/\s*(?:\/-|ကျပ်)\s*$/, '');
      var bur = function (s) {
        return String(s).split('').map(function (c) {
          return (c >= '0' && c <= '9') ? BUR[Number(c)] : c;
        }).join('');
      };
      var variants = [String(A), fmt(A), bur(A), bur(fmt(A))]
        .filter(function (v, i, a) { return a.indexOf(v) === i; })
        .sort(function (a, b) { return b.length - a.length; });
      variants.forEach(function (v) {
        if (core.slice(-v.length) !== v) return;
        var rawBase = core.slice(0, core.length - v.length);
        var base = rawBase.replace(/[\s.,~\/_*'"\-•`´;=()\[\]{}]+$/, '');
        if (base) add(base + '=' + A + excl);
        var baseR = base.replace(/(?:r|R|@|အာ)$/, '')
          .replace(/[\s.,~\/_*'"\-•`´;=()\[\]{}]+$/, '');
        if (baseR && baseR !== base) add(baseR + '=' + A + excl);
        // Reverse form kept as reverse (no comma): '123r3,000' -> '123r3000'.
        var markerBase = rawBase.replace(/\s+$/, '');
        if (/(?:r|R|@|အာ|\*\*?)$/.test(markerBase)) add(markerBase + A + excl);
      });
      // Bare inherited line ('100' straight / '864' perms, amount only
      // in the records) and အကျွံ-deduct records (formula = number).
      if (/^[0-9၀-၉]{3}$/.test(formula)) {
        add(formula + '=' + A);
        add(formula + 'r' + A);
      }
    }
    add(formula);
    for (var i = 0; i < cands.length; i++) if (exact(cands[i])) return cands[i];
    return lineRecs.map(function (r) { return r.number + '=' + r.amount; }).join('\n');
  }
  window.voucherCopyLine = voucherCopyLine; // harness + console
  function copyVoucherText(text, btn) {
    var old = btn ? btn.textContent : '';
    function done(ok) {
      if (!btn) return;
      btn.textContent = ok ? 'Copy ပြီး' : 'ကူးမရပါ';
      setTimeout(function () { btn.textContent = old; }, 1500);
    }
    function fallback() {
      try {
        var ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(ta); done(!!ok);
      } catch (e) { done(false); }
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { done(true); }, function () { fallback(); });
    } else fallback();
  }
  var voucherNavPid = null, voucherNavSess = null; // v100 per-person/agent file list, no dropdown
  var vshareModels = {};
  function buildVoucherReceiptModel(no) {
    var m = vshareModels[no];
    if (!m) return null;
    return {
      title: '🧾 ဘောက်ချာ',
      sub: fmtDate(m.date) + ' · NO ' + m.no,
      sections: [{ head: m.person, groups: m.groups.map(function (g) { return { label: g.label, rows: g.rows, total: '' }; }) }],
      total: m.total
    };
  }
  function drawReceiptImage(model) {
    try {
      if (!model || typeof document === 'undefined') return null;
      var canvas = document.createElement('canvas');
      var ctx = canvas.getContext('2d');
      if (!ctx) return null;
      var W = 600, PAD = 30, LW = W - PAD * 2;
      var fontTitle = 'bold 36px sans-serif';
      var fontSub = '26px sans-serif';
      var fontHead = 'bold 31px sans-serif';
      var fontLabel = '27px sans-serif';
      var fontRow = '30px monospace';
      var fontTotal = 'bold 33px sans-serif';
      var left = function (text, y, font) { ctx.font = font; ctx.textAlign = 'left'; ctx.fillText(text, PAD, y); };
      var right = function (text, y, font) { ctx.font = font; ctx.textAlign = 'right'; ctx.fillText(text, PAD + LW, y); };
      var center = function (text, y, font) { ctx.font = font; ctx.textAlign = 'center'; ctx.fillText(text, W / 2, y); };
      var sep = function (y) {
        ctx.strokeStyle = '#000'; ctx.lineWidth = 2;
        if (ctx.setLineDash) ctx.setLineDash([8, 6]);
        ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(PAD + LW, y); ctx.stroke();
        if (ctx.setLineDash) ctx.setLineDash([]);
      };
      var lines = [];
      var add = function (h, fn) { lines.push({ h: h, fn: fn }); };
      var fitFont = function (font, text, maxW) {
        if (!ctx.measureText) return font;
        var f = font;
        var m = f.match(/(\d+)px/);
        var size = m ? parseInt(m[1], 10) : 30;
        ctx.font = f;
        while (size > 18 && ctx.measureText(text).width > maxW) {
          size -= 2;
          f = font.replace(/(\d+)px/, size + 'px');
          ctx.font = f;
        }
        return f;
      };
      add(48, function (y) { center(model.title, y + 37, fontTitle); });
      if (model.sub) add(36, function (y) { center(model.sub, y + 28, fontSub); });
      add(16, function (y) { sep(y + 8); });
      model.sections.forEach(function (sec, si) {
        if (si > 0) add(16, function (y) { sep(y + 8); });
        if (sec.head) add(42, function (y) { left(sec.head, y + 32, fitFont(fontHead, sec.head, LW)); });
        sec.groups.forEach(function (g) {
          if (g.label) add(36, function (y) { left(g.label, y + 28, fontLabel); });
          g.rows.forEach(function (r) { add(38, function (y) { left(r.num, y + 30, fitFont(fontRow, r.num, r.amt ? LW * 0.62 : LW)); if (r.amt) right(r.amt, y + 30, fontRow); }); });
          if (g.total) add(46, function (y) { sep(y + 6); left('Total', y + 36, fontTotal); right(g.total, y + 36, fontTotal); });
        });
      });
      if (model.total) {
        add(18, function (y) { sep(y + 9); });
        add(48, function (y) { left('စုစုပေါင်း', y + 37, fontTotal); right(model.total, y + 37, fontTotal); });
      }
      var H = PAD * 2 + lines.reduce(function (s, l) { return s + l.h; }, 0);
      canvas.width = W; canvas.height = H;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#000'; ctx.lineWidth = 3; ctx.strokeRect(6, 6, W - 12, H - 12);
      ctx.fillStyle = '#000';
      var y = PAD;
      lines.forEach(function (l) { l.fn(y); y += l.h; });
      var url = canvas.toDataURL('image/png');
      return (typeof url === 'string' && url.indexOf('data:image/png') === 0 && url.length > 100) ? url : null;
    } catch (e) { return null; }
  }
  function dataUrlToBlob(dataUrl) {
    var comma = dataUrl.indexOf(',');
    var b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
    var bin = atob(b64);
    var bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes], { type: 'image/png' });
  }
  // Share order: (a) APK bridge DeviceBridge.shareText FIRST —
  // navigator.share does NOT exist in a bare file:// WebView, so a JS
  // Share would only ever copy in the APK; (b) Web Share (Chrome/https);
  // (c) copy fallback. A cancelled Web Share sheet returns 'cancelled'
  // without falling through to copy — the user chose not to share.
  // v2.19 (Pho Dec 9): NO text feedback on the Share button — it keeps its
  // icon always; the share sheet opening is the feedback. The old
  // textContent swap stranded mystery text on the icon button.
  function shareTextBest(text, title, btn) {
    if (typeof window !== 'undefined' && window.DeviceBridge && typeof window.DeviceBridge.shareText === 'function') {
      try { window.DeviceBridge.shareText(text); return Promise.resolve('bridge'); } catch (e) { /* fall through */ }
    }
    if (typeof navigator !== 'undefined' && navigator.share) {
      return navigator.share({ title: title, text: text }).then(function () { return 'web'; }, function () { return 'cancelled'; });
    }
    copyVoucherText(text, btn);
    return Promise.resolve('copy');
  }
  function shareImageBest(dataUrl, fileName, text, title, btn) {
    if (typeof window !== 'undefined' && window.DeviceBridge && typeof window.DeviceBridge.shareImage === 'function') {
      try { if (window.DeviceBridge.shareImage(dataUrl, fileName)) { return Promise.resolve('bridge-image'); } } catch (e) { /* fall through */ }
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
        var FileCtor = (typeof File !== 'undefined') ? File : (typeof window !== 'undefined' ? window.File : undefined);
        if (FileCtor) {
          var file = new FileCtor([dataUrlToBlob(dataUrl)], fileName, { type: 'image/png' });
          if (navigator.canShare({ files: [file] })) {
            return navigator.share({ files: [file], title: title }).then(function () { return 'web-image'; }, function () { return 'cancelled'; });
          }
        }
      }
    } catch (e) { /* File construction failed — fall through to text share */ }
    return shareTextBest(text, title, btn);
  }
  function shareVoucherBatch(no, btn) {
    var text = vcopyTexts[no];
    if (!text) return Promise.resolve('no-voucher');
    var model = buildVoucherReceiptModel(no);
    var dataUrl = model ? drawReceiptImage(model) : null;
    if (dataUrl) return shareImageBest(dataUrl, 'voucher.png', text, '🧾 ဘောက်ချာ', btn);
    return shareTextBest(text, '🧾 ဘောက်ချာ', btn);
  }
  function printVoucherBatch(no, btn) {
    var m = vshareModels[no];
    var area = $('printArea');
    if (!m || !area) return false;
    var body = '';
    (m.printGroups || m.groups).forEach(function (g) {
      body += '<div class="pr-batch">' + esc(g.label) + '</div>' +
        '<table class="pr-table"><thead><tr><th>ဂဏန်း</th><th>ပမာဏ</th></tr></thead><tbody>' +
        g.rows.map(function (r) { return '<tr><td>' + esc(r.num) + '</td><td>' + esc(r.amt) + '</td></tr>'; }).join('') +
        '</tbody></table>';
    });
    area.innerHTML =
      '<div class="print-receipt">' +
        '<div class="pr-title">🧾 ဘောက်ချာ</div>' +
        '<div class="pr-sub">' + esc(fmtDate(m.date)) + ' · NO ' + m.no + '</div>' +
        '<div class="pr-line"></div>' +
        '<div class="pr-player">' + esc(m.person) + '</div>' + body +
        '<div class="pr-line"></div>' +
        '<div class="pr-total"><span>စုစုပေါင်း</span><span>' + esc(m.total) + '</span></div>' +
      '</div>';
    window.print();
    return true;
  }
  window.drawReceiptImage = drawReceiptImage; // harness + console
  window.shareImageBest = shareImageBest; // harness + console
  window.shareTextBest = shareTextBest; // harness + console
  window.buildVoucherReceiptModel = buildVoucherReceiptModel; // harness + console
  window.shareVoucherBatch = shareVoucherBatch; // harness + console
  window.renderVoucher = renderVoucher; // harness + console
  window.printVoucherBatch = printVoucherBatch; // harness + console
  function renderVoucher() {
    var s = sess();
    var box = $('voucherBox');
    if (!box) return;
    if (voucherNavSess !== s.id) { voucherNavPid = null; voucherNavSess = s.id; }
    var recsAll = sessRecords();
    function fileCard(key, name, cls, rs, comm, pctLabel) {
      if (!rs.length) return '';
      var nos = {}; rs.forEach(function (r) { nos[r.personId + '|' + r.batchNo] = 1; });
      var total = rs.reduce(function (a, r) { return a + r.amount; }, 0);
      return '<button type="button" class="vfile" data-vpid="' + esc(key) + '">' +
        '<span class="vfile-head"><span class="vfile-name' + cls + '">' + esc(name) + '</span>' +
        '<span class="vfile-count">ဘောက်ချာ ' + Object.keys(nos).length + ' စောင်</span></span>' +
        '<span class="vfile-nums">' +
        '<span><small>တက်ငွေ</small><b>' + fmt(total) + '</b></span>' +
        '<span><small>ကော်' + pctLabel + '</small><b>' + fmt(comm) + '</b></span>' +
        '<span><small>ကျန်ငွေ</small><b>' + fmt(total - comm) + '</b></span></span></button>';
    }
    // Level 1: file cards. Own people (akan orange, very bottom) +
    // one TOTAL card per agent — agent bettors never appear (privacy).
    var isAgentKey = voucherNavPid && voucherNavPid.indexOf('agent:') === 0;
    var cur = (!isAgentKey && voucherNavPid) ? person(voucherNavPid) : null;
    if (cur && isAgentPerson(cur)) cur = null;
    var curRecs = isAgentKey
      ? recsAll.filter(function (r) { return r.agentId === voucherNavPid.slice(6); })
      : cur ? recsAll.filter(function (r) { return r.personId === cur.id; }) : [];
    if ((!cur && !isAgentKey) || !curRecs.length) {
      voucherNavPid = null;
      var own = visiblePeople().slice().sort(function (a, b) {
        return (a.role === 'akan' ? 1 : 0) - (b.role === 'akan' ? 1 : 0);
      });
      var files = own.filter(function (p) { return p.role !== 'akan'; }).map(function (p) {
        var rs = recsAll.filter(function (r) { return r.personId === p.id; });
        var total = rs.reduce(function (a, r) { return a + r.amount; }, 0);
        var pct = Number(p.commission) || 0;
        return fileCard(p.id, p.name + (p.role === 'agent' ? ' (Agent)' : ''), '', rs, Math.round(total * pct / 100), ' ' + pct + '%');
      }).join('');
      files += agentCodesInSession().map(function (code) {
        var rs = recsAll.filter(function (r) { return r.agentId === code; });
        var total = rs.reduce(function (a, r) { return a + r.amount; }, 0);
        var ap = agentPersonFor(code), comm, pctLabel;
        if (ap && ap.payout > 0) { var pct = Number(ap.commission) || 0; comm = Math.round(total * pct / 100); pctLabel = ' ' + pct + '%'; }
        else {
          comm = Math.round(rs.reduce(function (a, r) { var bp = person(r.personId); return a + r.amount * ((bp && Number(bp.commission)) || 0) / 100; }, 0));
          pctLabel = '';
        }
        return fileCard('agent:' + code, agentLabel(code), '', rs, comm, pctLabel);
      }).join('');
      files += own.filter(function (p) { return p.role === 'akan'; }).map(function (p) {
        var rs = recsAll.filter(function (r) { return r.personId === p.id; });
        var total = rs.reduce(function (a, r) { return a + r.amount; }, 0);
        var pct = Number(p.commission) || 0;
        return fileCard(p.id, p.name + ' (အကန်)', ' akan', rs, Math.round(total * pct / 100), ' ' + pct + '%');
      }).join('');
      box.innerHTML = files || '<div class="empty">စာရင်း မရှိသေး</div>';
      box.querySelectorAll('.vfile').forEach(function (btn) {
        btn.addEventListener('click', function () { voucherNavPid = btn.getAttribute('data-vpid'); renderVoucher(); });
      });
      return;
    }
    // Level 2: NO batches. Agent view groups by save (person+batchNo)
    // under the agent name only, ok = acked. Own view groups by batchNo.
    var displayName = isAgentKey ? agentLabel(voucherNavPid.slice(6)) : cur.name + (cur.role === 'akan' ? ' (အကန်)' : cur.role === 'agent' ? ' (Agent)' : '');
    var batches = [];
    if (isAgentKey) {
      var code = voucherNavPid.slice(6), bySave = {}, order = [];
      curRecs.forEach(function (r) {
        var k = r.personId + '|' + r.batchNo;
        if (!bySave[k]) { bySave[k] = { personId: r.personId, batchNo: r.batchNo, lines: {}, lineOrder: [] }; order.push(k); }
        var sv = bySave[k];
        if (!sv.lines[r.lineId]) { sv.lines[r.lineId] = []; sv.lineOrder.push(r.lineId); }
        sv.lines[r.lineId].push(r);
      });
      order.forEach(function (k, i) {
        var sv = bySave[k];
        batches.push({ no: i + 1, lines: sv.lineOrder.map(function (lid) { return sv.lines[lid]; }),
          ok: !!state.ackedKeys[ackKey(s.id, code, sv.personId, sv.batchNo)] });
      });
    } else {
      var bmap = {};
      curRecs.forEach(function (r) { (bmap[r.batchNo] = bmap[r.batchNo] || []).push(r); });
      Object.keys(bmap).map(Number).sort(function (a, b) { return a - b; }).forEach(function (bn) {
        var lines = [], seen = {};
        bmap[bn].forEach(function (r) {
          if (!seen[r.lineId]) { seen[r.lineId] = []; lines.push(seen[r.lineId]); }
          seen[r.lineId].push(r);
        });
        batches.push({ no: bn, lines: lines });
      });
    }
    var vtset = toteSetOf(s);
    var html = '<button type="button" class="vback" id="voucherBack">‹ ' + esc(displayName) + ' ဘောက်ချာများ</button>' +
      '<div class="vperson' + (cur && cur.role === 'akan' ? ' akan' : '') + '">' + esc(displayName) + '</div>';
    batches.forEach(function (b) {
      var key = voucherNavPid + ':' + b.no;
      var body = '<thead><tr><th>ဂဏန်း</th><th>ပမာဏ</th></tr></thead><tbody>', total = 0, tlines = [];
      b.lines.forEach(function (lineRecs, li) {
        var lt = lineRecs.reduce(function (a, r) { return a + r.amount; }, 0);
        total += lt;
        var multi = lineRecs[0].isFormula || lineRecs.length > 1;
        var label = esc(lineRecs[0].formula);
        var amt = (multi ? '(' + lineRecs.length + ') ' : '') + fmt(lt);
        tlines.push(voucherCopyLine(lineRecs)); // equals form 253=3000, no duplicate total
        var xid = 'x' + b.no + '-' + li;
        var rowCls = 'vline';
        if (s.winning && lineRecs.some(function (r) { return r.number === s.winning; })) rowCls += ' vwin';
        else if (vtset && lineRecs.some(function (r) { return vtset[r.number]; })) rowCls += ' vtote';
        body += '<tr class="' + rowCls + '" data-x="' + xid + '" data-line="' + lineRecs[0].lineId + '"><td class="frm">' + label + '</td>' +
          '<td class="amt">' + amt + '</td></tr>';
        var chips = lineRecs.map(function (r) {
          var cc = (s.winning && r.number === s.winning) ? ' class="w"' : (vtset && vtset[r.number]) ? ' class="t"' : '';
          return '<span' + cc + '>' + r.number + ' · ' + fmt(r.amount) + '</span>';
        }).join('');
        body += '<tr id="' + xid + '" style="display:none"><td class="xpand" colspan="2"><div class="xgrid">' + chips + '</div></td></tr>';
      });
      body += '<tr class="vtot"><td><span class="vbtns vbtns-total"><button class="vbtn vshare" data-no="' + esc(key) + '" aria-label="မျှဝေမည်" title="မျှဝေမည်">📤</button><button class="vbtn vprint" data-no="' + esc(key) + '" aria-label="ပုံနှိပ်မည်" title="ပုံနှိပ်မည်">🖨️</button></span></td><td class="amt">Total ' + fmt(total) + '</td></tr></tbody>';
      vcopyTexts[key] = displayName + '\n' + (s.date || '') + '\nNO ' + b.no + '\n' + tlines.join('\n') + '\nTotal ' + fmt(total);
      vshareModels[key] = {
        person: displayName, date: s.date || '', no: b.no, total: fmt(total),
        groups: b.lines.map(function (lineRecs, li) {
          return { label: '', rows: tlines[li].split('\n').map(function (t) { return { num: t, amt: '' }; }) };
        }),
        printGroups: b.lines.map(function (lineRecs) {
          var lb = lineRecs[0].formula;
          if (lineRecs[0].isFormula || lineRecs.length > 1) lb += ' (' + lineRecs.length + ')';
          return { label: lb, rows: lineRecs.map(function (r) { return { num: r.number, amt: fmt(r.amount) }; }) };
        })
      };
      html += '<div class="vbatch"><div class="vhead"><span>NO ' + b.no + (b.ok ? ' <span class="pos">ok</span>' : '') + '</span><button class="vbtn vcopy vcopy-head" data-no="' + esc(key) + '" aria-label="Copy" title="Copy">Copy</button></div>' +
        '<table class="vt">' + body + '</table></div>';
    });
    box.innerHTML = html;
    var back = $('voucherBack');
    if (back) back.addEventListener('click', function () { voucherNavPid = null; renderVoucher(); });
    box.querySelectorAll('.vcopy').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var t = vcopyTexts[btn.getAttribute('data-no')];
        if (t) copyVoucherText(t, btn);
      });
    });
    box.querySelectorAll('.vshare').forEach(function (btn) {
      btn.addEventListener('click', function () { shareVoucherBatch(btn.getAttribute('data-no'), btn); });
    });
    box.querySelectorAll('.vprint').forEach(function (btn) {
      btn.addEventListener('click', function () { printVoucherBatch(btn.getAttribute('data-no'), btn); });
    });
    box.querySelectorAll('.vline').forEach(function (tr) {
      tr.addEventListener('click', function () {
        if (suppressClick) { suppressClick = false; return; }
        var x = document.getElementById(tr.getAttribute('data-x'));
        if (x) x.style.display = x.style.display === 'none' ? 'table-row' : 'none';
      });
      var timer = null;
      tr.addEventListener('pointerdown', function () {
        timer = setTimeout(function () {
          suppressClick = true;
          openLineMenu(tr.getAttribute('data-line'));
        }, 550);
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach(function (ev) {
        tr.addEventListener(ev, function () { if (timer) clearTimeout(timer); });
      });
      tr.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    });
  }

  /* ---------- voucher line edit / delete ---------- */
  var suppressClick = false, menuLineId = null;
  function lineRecsOf(lineId) {
    return state.records.filter(function (r) { return r.lineId === lineId && r.sessionId === sess().id; });
  }
  function closeLineMenu() { var lm = $('lineMenu'); if (lm) lm.style.display = 'none'; menuLineId = null; }
  function openLineMenu(lineId) {
    if (!$('lineMenu')) return;
    var recs = lineRecsOf(lineId);
    if (!recs.length) return;
    menuLineId = lineId;
    $('lmTitle').textContent = recs[0].formula;
    $('lmView').style.display = 'block';
    $('lmEdit').style.display = 'none';
    $('lineMenu').style.display = 'flex';
  }
  on('lmCloseBtn', 'click', closeLineMenu);
  on('lineMenu', 'click', function (e) { if (e.target === $('lineMenu')) closeLineMenu(); });
  on('lmDelBtn', 'click', function () {
    if (winLocked()) { alert(lockPrefix() + ' — ဖျက် မရတော့ပါ'); return closeLineMenu(); }
    var recs = lineRecsOf(menuLineId);
    if (!recs.length) return closeLineMenu();
    if (!confirm('ဒီ လိုင်း ဖျက် မလား? ' + recs[0].formula)) return;
    recs.forEach(function (r) { Q('delete', '3d_records', r.id, null); });
    state.records = state.records.filter(function (r) { return r.lineId !== menuLineId; });
    save(); render(); closeLineMenu();
  });
  on('lmEditBtn', 'click', function () {
    if (winLocked()) { alert(lockPrefix() + ' — ပြင် မရတော့ပါ'); return closeLineMenu(); }
    var recs = lineRecsOf(menuLineId);
    if (!recs.length) return closeLineMenu();
    $('lmView').style.display = 'none';
    $('lmEdit').style.display = 'block';
    $('lmInput').value = recs[0].formula;
    $('lmHint').textContent = '';
  });
  on('lmBackBtn', 'click', function () {
    $('lmEdit').style.display = 'none';
    $('lmView').style.display = 'block';
  });
  on('lmInput', 'input', function () {
    var r = window.Parser3D.parseLine($('lmInput').value);
    $('lmHint').textContent = r.ok
      ? '→ ' + r.count + ' ကွက် · ' + fmt(r.total)
      : 'ပုံစံ မမှန် — သိမ်း လို့ မရ';
  });
  on('lmSaveBtn', 'click', function () {
    if (winLocked()) { $('lmHint').textContent = lockPrefix() + ' — ပြင် မရတော့ပါ'; return; }
    var recs = lineRecsOf(menuLineId);
    if (!recs.length) return closeLineMenu();
    var r = window.Parser3D.parseLine($('lmInput').value);
    if (!r.ok) { $('lmHint').textContent = 'ပုံစံ မမှန် — ပြန် စစ် ပါ'; return; }
    // Pho Oct 25: agent bettors have no per-person hot limit (Agent-side
    // removal) — the agent-aggregate cap below is their only cap.
    var badL = recs[0].agentId ? null : closedViolation(recs[0].personId, r.items, menuLineId);
    var badA = recs[0].agentId ? agentClosedViolation(recs[0].agentId, r.items, menuLineId) : null;
    if (badA) { $('lmHint').textContent = 'ပိတ်ဂဏန်း ' + (badA.all || [badA.n]).join('/') + exclTag(badA); return; }
    if (badL) { $('lmHint').textContent = 'ပိတ်ဂဏန်း ' + (badL.all || [badL.n]).join('/') + exclTag(badL); return; }
    var limItems = r.items.map(function (it) { return { number: it.number, amount: it.amount, isFormula: r.kind !== 'single' }; });
    var badLim = recs[0].agentId ? null : limitViolation(recs[0].personId, limItems, menuLineId);
    var badLimA = recs[0].agentId ? agentLimitViolation(recs[0].agentId, limItems, menuLineId) : null;
    if (badLimA) { $('lmHint').textContent = 'Limit ' + (badLimA.all || [badLimA.n]).join('/') + exclTag(badLimA); return; }
    if (badLim) { $('lmHint').textContent = 'Limit ' + (badLim.all || [badLim.n]).join('/') + exclTag(badLim); return; }
    var first = recs[0];
    var idx = state.records.indexOf(first);
    state.records = state.records.filter(function (x) { return x.lineId !== menuLineId; });
    var newLineId = uid();
    var newRecs = r.items.map(function (it) {
      return {
        id: uid(), sessionId: first.sessionId, personId: first.personId,
        batchNo: first.batchNo, lineId: newLineId, number: it.number,
        amount: it.amount, formula: r.formula, isFormula: r.kind !== 'single',
        // Preserve agent ownership on edit — otherwise an edited agent
        // line would lose its agentId and leak into Master views.
        agentId: first.agentId || null
      };
    });
    // Splice back at the same position so voucher line order never moves.
    recs.forEach(function (r) { Q('delete', '3d_records', r.id, null); });
    newRecs.forEach(function (rec) { Q('create', '3d_records', rec.id, rec); });
    newRecs.forEach(function (rec, i) { state.records.splice(idx + i, 0, rec); });
    save(); render(); closeLineMenu();
  });

  /* ---------- person edit / delete (long-press menu) ---------- */
  var menuPersonId = null;
  function closePersonMenu() { var pm = $('personMenu'); if (pm) pm.style.display = 'none'; menuPersonId = null; }
  function openPersonMenu(pid) {
    if (!$('personMenu')) return;
    var p = person(pid); if (!p) return;
    menuPersonId = pid;
    $('pmTitle').textContent = p.name + (p.role === 'akan' ? ' (\u1021\u1000\u1014\u103a)' : '');
    $('pmView').style.display = 'block';
    $('pmEdit').style.display = 'none';
    $('personMenu').style.display = 'flex';
  }
  on('pmCloseBtn', 'click', closePersonMenu);
  on('personMenu', 'click', function (e) { if (e.target === $('personMenu')) closePersonMenu(); });
  on('pmDelBtn', 'click', function () {
    var p = person(menuPersonId); if (!p) return closePersonMenu();
    var n = state.records.filter(function (r) { return r.personId === p.id; }).length;
    if (!confirm('\u1012\u102e \u101c\u1030 \u1016\u103b\u1000\u103a \u1019\u101c\u102c\u1038? ' + p.name + (n ? ' \u2014 \u1005\u102c\u101b\u1004\u103a\u1038 ' + n + ' \u1001\u102f \u101b\u103e\u102d \u1014\u1031 \u1010\u101a\u103a, \u1021\u1032 \u1005\u102c\u101b\u1004\u103a\u1038 \u1010\u103d\u1031 \u1015\u102b \u1015\u103b\u1031\u102c\u1000\u103a \u1019\u101a\u103a' : ''))) return;
    state.records.filter(function (r) { return r.personId === p.id; }).forEach(function (r) { Q('delete', '3d_records', r.id, null); });
    Q('delete', '3d_people', p.id, null);
    state.people = state.people.filter(function (x) { return x.id !== p.id; });
    state.records = state.records.filter(function (r) { return r.personId !== p.id; });
    save(); render(); closePersonMenu();
  });
  on('pmEditBtn', 'click', function () {
    var p = person(menuPersonId); if (!p) return closePersonMenu();
    $('pmView').style.display = 'none';
    $('pmEdit').style.display = 'block';
    $('pmName').value = p.name;
    $('pmRole').value = p.role;
    $('pmPayout').value = p.payout + (p.tote ? '-' + p.tote : '');
    $('pmComm').value = p.commission;
    $('pmClosed').value = p.closedLimit == null ? '' : p.closedLimit;
    $('pmLimit').value = p.personLimit == null ? '' : p.personLimit;
    $('pmHint').textContent = '';
  });
  on('pmBackBtn', 'click', function () {
    $('pmEdit').style.display = 'none';
    $('pmView').style.display = 'block';
  });
  on('pmPayout', 'input', function () {
    var d = normNum($('pmPayout').value).replace(/\D/g, '');
    $('pmPayout').value = d.length >= 3 ? d.slice(0, 3) + '-' + d.slice(3) : d;
  });
  on('pmSaveBtn', 'click', function () {
    var p = person(menuPersonId); if (!p) return closePersonMenu();
    var name = $('pmName').value.trim();
    var pr = normNum($('pmPayout').value).split(/[\/-]/);
    var payout = Number(pr[0]);
    var tote = (pr.length > 1 && pr[1] !== '') ? Number(pr[1]) : 0;
    var commRaw = $('pmComm').value.trim();
    if (!name || !(payout > 0) || commRaw === '') {
      $('pmHint').textContent = '\u1021\u1019\u100a\u103a / \u1021\u1006 / \u1000\u1031\u102c\u103a \u1021\u1000\u102f\u1014\u103a \u1016\u103c\u100a\u1037\u203a\u1015\u102b';
      return;
    }
    p.name = name; p.role = (p.role === 'agent' ? 'agent' : $('pmRole').value); p.payout = payout; p.tote = tote;
    p.commission = Number(normNum(commRaw));
    var pcv = $('pmClosed').value.trim();
    var cl = Number(normNum(pcv));
    p.closedLimit = (pcv === '' || isNaN(cl)) ? null : cl;
    var plv = $('pmLimit').value.trim();
    var pl = Number(normNum(plv));
    p.personLimit = (plv === '' || isNaN(pl)) ? null : pl;
    Q('update', '3d_people', p.id, p);
    save(); render(); closePersonMenu();
  });

  /* ---------- blocked numbers (Pho Oct 22) ---------- */
  function blockedNums() { var s = sess(); if (!s.blocked) s.blocked = []; return s.blocked; }
  function renderBlocked() {
    var box = $('blockedList'); if (!box) return;
    var list = blockedNums();
    box.innerHTML = list.length
      ? '<div class="bchips">' + list.map(function (n) {
          return '<span class="bchip" data-unblock="' + n + '">' + n + ' \u00d7</span>';
        }).join('') + '</div>'
      : '<div class="empty">\u1015\u102d\u1010\u103a \u1002\u100f\u1014\u103a\u1038 \u1019\u101b\u103e\u102d</div>';
    box.querySelectorAll('[data-unblock]').forEach(function (el) {
      el.addEventListener('click', function () {
        var n = el.getAttribute('data-unblock');
        sess().blocked = blockedNums().filter(function (x) { return x !== n; });
        Q('update', '3d_sessions', sess().id, sess());
        save(); renderBlocked();
      });
    });
  }
  on('blockedAdd', 'click', function () {
    var v = normNum($('blockedInput').value);
    var found = v.match(/\d{3}/g) || [];
    var list = blockedNums(), added = 0;
    found.forEach(function (n) { if (list.indexOf(n) < 0) { list.push(n); added++; } });
    $('blockedInput').value = '';
    $('blockedStatus').textContent = added ? added + ' \u101c\u102f\u1036\u1038 \u1011\u100a\u1037\u103a\u1015\u103c\u102e\u1038' : '\u1002\u100f\u1014\u103a\u1038 \u1043 \u101c\u102f\u1036\u1038 \u1011\u100a\u1037\u103a\u1015\u102b';
    Q('update', '3d_sessions', sess().id, sess());
    save(); renderBlocked();
  });
  // Per-person closed-number cap: ONLY for numbers on the Home closed
  // list, ONLY when the person has a limit set (blank = no limit).
  // Block UI (Pho Oct 25): short message + one-tap exclude-and-save.
  // No long explanation (Pho: 'စာတွေများလွန်းတယ်, Appရှုပ်တယ်').
  var exclPending = null;
  function exclTag(bad) { return ' {-'+(bad.all || [bad.n]).join('/')+'}'; }
  function hideExcl() { exclPending = null; var b = $('exclSaveBtn'); if (b) b.style.display = 'none'; }
  function showExcl(bad) {
    exclPending = bad;
    $('entryStatus').textContent = (bad.kind === 'limit' ? 'Limit ' : 'ပိတ်ဂဏန်း ') + (bad.all || [bad.n]).join('/');
    var b = $('exclSaveBtn'); if (b) b.style.display = '';
  }
  function closedViolation(pid, items, excludeLineId) {
    var p = person(pid);
    if (!p || p.closedLimit == null) return null;
    var list = sess().blocked || [];
    if (!list.length) return null;
    var sums = {};
    (items || []).forEach(function (it) {
      if (list.indexOf(it.number) >= 0) sums[it.number] = (sums[it.number] || 0) + it.amount;
    });
    if (!Object.keys(sums).length) return null;
    var existing = {};
    sessRecords().forEach(function (r) {
      if (r.personId !== pid) return;
      if (excludeLineId && r.lineId === excludeLineId) return;
      if (list.indexOf(r.number) >= 0) existing[r.number] = (existing[r.number] || 0) + r.amount;
    });
    var bad = null, all = [];
    Object.keys(sums).forEach(function (n) {
      var tot = (existing[n] || 0) + sums[n];
      if (tot > p.closedLimit) { if (!bad) bad = { n: n, cap: p.closedLimit, tot: tot }; all.push(n); }
    });
    if (bad) bad.all = all;
    return bad;
  }
  // Agent aggregate hot-limit (Pho Oct 24): the agent-person's
  // closedLimit caps the AGENT's total for blocked-list numbers
  // across all its bettors in the session (not per bettor).
  function agentClosedViolation(code, items, excludeLineId) {
    var ap = agentPersonFor(code);
    if (!ap || ap.closedLimit == null) return null;
    var list = sess().blocked || [];
    if (!list.length) return null;
    var sums = {};
    (items || []).forEach(function (it) {
      if (list.indexOf(it.number) >= 0) sums[it.number] = (sums[it.number] || 0) + it.amount;
    });
    if (!Object.keys(sums).length) return null;
    var existing = {};
    sessRecords().forEach(function (r) {
      if (r.agentId !== code) return;
      if (excludeLineId && r.lineId === excludeLineId) return;
      if (list.indexOf(r.number) >= 0) existing[r.number] = (existing[r.number] || 0) + r.amount;
    });
    var bad = null, all = [];
    Object.keys(sums).forEach(function (n) {
      var tot = (existing[n] || 0) + sums[n];
      if (tot > ap.closedLimit) { if (!bad) bad = { n: n, cap: ap.closedLimit, tot: tot }; all.push(n); }
    });
    if (bad) bad.all = all;
    return bad;
  }
  // Per-person cumulative Limit (Pho Nov 14): the person's total on
  // ONE number in this session (saved + new, direct bets only —
  // formula bets exempt) must not exceed their Limit (blank = no cap).
  // Applies to ALL numbers, not only the blocked list. Same block UI
  // as the closed-number cap: short message + one-tap exclude-and-save.
  function limitViolation(pid, items, excludeLineId) {
    var p = person(pid);
    if (!p || p.personLimit == null) return null;
    var sums = {};
    (items || []).forEach(function (it) {
      if (it.isFormula) return;
      sums[it.number] = (sums[it.number] || 0) + it.amount;
    });
    if (!Object.keys(sums).length) return null;
    var existing = {};
    sessRecords().forEach(function (r) {
      if (r.personId !== pid) return;
      if (r.isFormula) return;
      if (excludeLineId && r.lineId === excludeLineId) return;
      existing[r.number] = (existing[r.number] || 0) + r.amount;
    });
    var bad = null, all = [];
    Object.keys(sums).forEach(function (n) {
      var tot = (existing[n] || 0) + sums[n];
      if (tot > p.personLimit) { if (!bad) bad = { n: n, cap: p.personLimit, tot: tot, kind: 'limit' }; all.push(n); }
    });
    if (bad) bad.all = all;
    return bad;
  }
  // Agent aggregate Limit (Pho Nov 14): the agent-person's Limit caps
  // the AGENT's total for a number across all its bettors in the
  // session (not per bettor) — same shape as agentClosedViolation.
  function agentLimitViolation(code, items, excludeLineId) {
    var ap = agentPersonFor(code);
    if (!ap || ap.personLimit == null) return null;
    var sums = {};
    (items || []).forEach(function (it) {
      if (it.isFormula) return;
      sums[it.number] = (sums[it.number] || 0) + it.amount;
    });
    if (!Object.keys(sums).length) return null;
    var existing = {};
    sessRecords().forEach(function (r) {
      if (r.agentId !== code) return;
      if (r.isFormula) return;
      if (excludeLineId && r.lineId === excludeLineId) return;
      existing[r.number] = (existing[r.number] || 0) + r.amount;
    });
    var bad = null, all = [];
    Object.keys(sums).forEach(function (n) {
      var tot = (existing[n] || 0) + sums[n];
      if (tot > ap.personLimit) { if (!bad) bad = { n: n, cap: ap.personLimit, tot: tot, kind: 'limit' }; all.push(n); }
    });
    if (bad) bad.all = all;
    return bad;
  }

  /* ---------- over-limit ---------- */
  var overLines = '';
  /* Dec 12 (Pho): အကျွံ 10/20/30 ခွဲ — pills toggle, per-chunk Share,
     ✅ deducts only the staged chunk. */
  var overChunk = 0;      // 0 = whole list
  var overStaged = null;  // chunk rows staged by Share, awaiting ✅
  function overChunks(rows) {
    if (!overChunk || rows.length <= overChunk) return null;
    var out = [];
    for (var i = 0; i < rows.length; i += overChunk) out.push(rows.slice(i, i + overChunk));
    return out;
  }
  function overTableHtml(rows) {
    var html = '<table class="grid"><tr><th>ဂဏန်း</th><th>အကျွံ</th></tr>';
    rows.forEach(function (r) {
      html += '<tr><td>' + r.n + '</td><td class="neg">' + fmt(r.excess) + '</td></tr>';
    });
    return html + '</table>';
  }
  function renderOverChunks(rows) {
    var chunks = overChunks(rows);
    document.querySelectorAll('#overChunkRow [data-chunk]').forEach(function (b) {
      b.className = 'btn' + (Number(b.getAttribute('data-chunk')) === overChunk ? '' : ' gray');
    });
    if (!chunks) return null;
    var html = '', start = 0;
    chunks.forEach(function (c, ci) {
      html += '<div class="btnrow" style="align-items:center;margin-top:12px">' +
        '<div style="flex:1 1 0;font-weight:700">အစောင် ' + (ci + 1) + ' · ' + (start + 1) + '–' + (start + c.length) + '</div>' +
        '<button class="btn overChunkCopy" data-ci="' + ci + '" style="flex:0 0 auto;padding:11px 18px">Copy</button>' +
        '<button class="btn overChunkShare" data-ci="' + ci + '" style="flex:0 0 auto;padding:11px 18px">Share</button></div>' +
        overTableHtml(c);
      start += c.length;
    });
    return html;
  }
  document.querySelectorAll('#overChunkRow [data-chunk]').forEach(function (b) {
    b.addEventListener('click', function () {
      var n = Number(b.getAttribute('data-chunk'));
      overChunk = (overChunk === n) ? 0 : n;
      renderOver();
    });
  });
  function renderOver() {
    var s = sess();
    var totals = totalsByNumber();
    var rows = Object.keys(totals)
      .filter(function (n) { return totals[n] > s.limit; })
      .sort(function (a, b) { return totals[b] - totals[a]; });
    overLines = rows.map(function (n) { return n + '=' + (totals[n] - s.limit); }).join('\n');
    $('overCopyBtn').style.display = rows.length ? 'block' : 'none';
    var osr = $('overShareRow'); if (osr) osr.style.display = rows.length ? 'flex' : 'none';
    fillOverBookie();
    if (!rows.length) { $('overBox').innerHTML = '<div class="empty">မရှိသေး</div>'; return; }
    var orows = rows.map(function (n) { return { n: n, excess: totals[n] - s.limit }; });
    var chunkHtml = renderOverChunks(orows);
    $('overShareBtn').style.display = chunkHtml ? 'none' : '';
    $('overCopyBtn').style.display = chunkHtml ? 'none' : 'block'; // per-အစောင် Copy only in chunk mode
    if (chunkHtml) { $('overBox').innerHTML = chunkHtml; bindChunkShares(); return; }
    var html = '<table class="grid"><tr><th>ဂဏန်း</th><th>စုစုပေါင်း</th><th>အကျွံ</th></tr>';
    rows.forEach(function (n) {
      html += '<tr><td>' + n + '</td><td>' + fmt(totals[n]) + '</td><td class="neg">' +
        fmt(totals[n] - s.limit) + '</td></tr>';
    });
    $('overBox').innerHTML = html + '</table>';
  }
  function copyOverRows(rows) {
    var lines = rows.map(function (r) { return r.n + '=' + r.excess; }).join('\n');
    if (!lines) return;
    var ta = $('overText');
    ta.value = lines; ta.style.display = 'block'; ta.focus(); ta.select();
    try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
    function done(ok) { $('overStatus').textContent = ok ? 'Copy ပြီး' : 'အပေါ်က စာကို ရွေး copy ပါ'; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines).then(function () { done(true); }, function () {
        try { done(document.execCommand('copy')); } catch (e) { done(false); }
      });
    } else { try { done(document.execCommand('copy')); } catch (e) { done(false); } }
  }
  $('overCopyBtn').addEventListener('click', function () {
    if (!overLines) return;
    var ta = $('overText');
    ta.value = overLines;
    ta.style.display = 'block';
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
    function done(ok) { $('overStatus').textContent = ok ? 'Copy ပြီး' : 'အပေါ်က စာကို ရွေး copy ပါ'; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(overLines).then(function () { done(true); }, function () {
        try { done(document.execCommand('copy')); } catch (e) { done(false); }
      });
    } else {
      try { done(document.execCommand('copy')); } catch (e) { done(false); }
    }
  });


  /* ---------- over Share + deduct (v82, Pho Dec 12; ported from
     3D Offline v2.20) ---------- */
  function overRows() {
    var s = sess();
    var totals = totalsByNumber();
    return Object.keys(totals)
      .filter(function (n) { return totals[n] > s.limit; })
      .sort(function (a, b) { return totals[b] - totals[a]; })
      .map(function (n) { return { n: n, excess: totals[n] - s.limit }; });
  }
  function fillOverBookie() {
    var sel = $('overBookie');
    if (!sel) return;
    var cur = sel.value;
    var akans = visiblePeople().filter(function (p) { return p.role === 'akan'; });
    sel.innerHTML = '<option value="">-- အကန်ဒိုင်ရွေးရန် --</option>' + akans.map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.name) + ' (အကန်)</option>';
    }).join('');
    if (cur) sel.value = cur;
  }
  function overBookie() {
    var sel = $('overBookie');
    var p = sel && sel.value && person(sel.value);
    return (p && p.role === 'akan') ? p : null;
  }
  function overShareText(bookieName, rows) {
    return bookieName + '\n' + fmtDate(sess().date) + '\n' +
      rows.map(function (r) { return r.n + '=' + r.excess; }).join('\n');
  }
  function bindChunkShares() {
    document.querySelectorAll('.overChunkCopy').forEach(function (b) {
      b.addEventListener('click', function () {
        var chunks = overChunks(overRows());
        if (chunks) copyOverRows(chunks[Number(b.getAttribute('data-ci'))]);
      });
    });
    document.querySelectorAll('.overChunkShare').forEach(function (b) {
      b.addEventListener('click', function () {
        var chunks = overChunks(overRows());
        if (!chunks) return;
        overStaged = chunks[Number(b.getAttribute('data-ci'))];
        shareOver(this, overStaged);
      });
    });
  }
  function shareOver(btn, staged) {
    var rows = staged || overRows();
    if (!staged) overStaged = null;
    if (!rows.length) { $('overStatus').textContent = 'အကျွံ မရှိပါ'; return; }
    var p = overBookie();
    if (!p) { $('overStatus').textContent = '❌ ဒိုင် နာမည် ရွေးပါ'; return; }
    var text = overShareText(p.name, rows);
    shareTextBest(text, 'အကျွံ', btn);
    $('overConfirmBar').style.display = 'block';
  }
  var overConfirmBusy = false;
  function confirmOverDeduct() {
    if (overConfirmBusy) return;
    overConfirmBusy = true;
    try {
      if (winLocked()) { $('overStatus').textContent = lockPrefix() + ' — နှုတ် မရတော့ပါ'; return; }
      var rows = overRows(); // fresh recompute — double-send guard
      if (overStaged) {
        var fresh = {};
        rows.forEach(function (r) { fresh[r.n] = r.excess; });
        rows = overStaged
          .filter(function (r) { return fresh[r.n] > 0; })
          .map(function (r) { return { n: r.n, excess: Math.min(r.excess, fresh[r.n]) }; });
        overStaged = null;
      }
      if (!rows.length) { $('overConfirmBar').style.display = 'none'; $('overStatus').textContent = 'အကျွံ မရှိပါ'; return; }
      var p = overBookie();
      if (!p) { $('overStatus').textContent = '❌ ဒိုင် နာမည် ရွေးပါ'; return; }
      var s = sess();
      var batchNo = 1;
      sessRecords().forEach(function (r) {
        if (r.personId === p.id && r.batchNo >= batchNo) batchNo = r.batchNo + 1;
      });
      var total = 0;
      rows.forEach(function (r) {
        total += r.excess;
        var rec = {
          id: uid(), sessionId: s.id, personId: p.id, batchNo: batchNo,
          lineId: uid(), number: r.n, amount: r.excess,
          formula: r.n, isFormula: false, agentId: null
        };
        state.records.push(rec);
        Q('create', '3d_records', rec.id, rec);
      });
      save(); render();
      $('overConfirmBar').style.display = 'none';
      $('overStatus').textContent = '✅ အထွက် သိမ်းပြီးပြီ — ' + p.name + ' ' + fmt(total);
    } finally { overConfirmBusy = false; }
  }
  on('overShareBtn', 'click', function () { shareOver(this); });
  on('overConfirmYes', 'click', confirmOverDeduct);
  on('overConfirmNo', 'click', function () { $('overConfirmBar').style.display = 'none'; });
  window.overRows = overRows; // harness + console
  window.overShareText = overShareText; // harness + console

  /* ---------- ကြီးငယ် (Pho Dec 22, 2D sample) ----------
   * Limit box + လည်ဂျာ | အကျွံ 2 panes. Net = bettors - akan
   * (totalsByNumber). လည်ဂျာ capped at Limit, အကျွံ = excess.
   * Both amount desc, ties number asc; Limit 0: လည်ဂျာ sequential
   * 000-999 complete. Typing Limit re-splits live (blank = 0);
   * a positive value saves as the session Limit on change. */
  var kyiLimit = null; // null = follow sess().limit
  function kyiSplit() {
    var limit = (kyiLimit == null) ? (sess().limit || 0) : kyiLimit;
    var totals = totalsByNumber(), ledger = [], over = [];
    for (var i = 0; i < 1000; i++) {
      var n = String(i).padStart(3, '0'), net = totals[n] || 0;
      ledger.push({ n: n, a: net > limit ? limit : net });
      over.push({ n: n, a: net > limit ? net - limit : 0 });
    }
    return { limit: limit, ledger: ledger, over: over };
  }
  function kyiOrdered(list, which, limit) {
    if (which === 'ledger' && !limit) return list;
    return list.filter(function (r) { return r.a !== 0; })
      .slice().sort(function (x, y) { return (y.a - x.a) || (x.n < y.n ? -1 : 1); });
  }
  function kyiTotal(list) {
    return list.filter(function (r) { return r.a !== 0; })
      .reduce(function (x, r) { return x + r.a; }, 0);
  }
  function kyiHalf(cls, title, list, act, limit) {
    var total = kyiTotal(list);
    var boxes = limit ? (total / limit).toFixed(1) : '0';
    return '<div class="kyi-half ' + cls + '"><div class="kyi-head">' + title + '</div>' +
      '<div class="kyi-scroll"><table><tr><th>ဂဏန်း</th><th>ပမာဏ</th></tr>' +
      kyiOrdered(list, act, limit).map(function (r) {
        return '<tr><td>' + r.n + '</td><td>' + (r.a !== 0 ? fmt(r.a) : '') + '</td></tr>';
      }).join('') + '</table></div>' +
      '<div class="kyi-foot"><div class="kyi-trow"><span>TOTAL</span><span>' + fmt(total) + '</span></div>' +
      (act === 'over' ? '' : '<div class="kyi-trow"><span>အကွက်ရေ</span><span>' + boxes + ' ကွက်</span></div>') +
      '<div class="kyi-actions">' +
      '<button type="button" data-kyiact="copy-' + act + '">Copy</button>' +
      '<button type="button" data-kyiact="share-' + act + '">' + (act === 'over' ? 'တင်' : 'Share') + '</button>' +
      (act === 'over' ? '<button type="button" class="deduct" data-kyiact="deduct-over">နှုတ်</button>' : '') +
      '</div></div></div>';
  }
  function renderKyingal() {
    var inp = $('kyiLimit'), box = $('kyiSplit');
    if (!inp || !box) return;
    var sp = kyiSplit();
    if (document.activeElement !== inp) inp.value = sp.limit;
    box.innerHTML = kyiHalf('ledger', 'လည်ဂျာ', sp.ledger, 'ledger', sp.limit) +
      kyiHalf('over', 'အကျွံ', sp.over, 'over', sp.limit);
  }
  function kyiText(which) {
    var sp = kyiSplit();
    var list = kyiOrdered(sp[which], which, sp.limit);
    if (which === 'over') // bookie paste form, same as အကျွံ Copy
      return list.map(function (r) { return r.n + '=' + r.a; }).join('\n');
    var total = kyiTotal(sp.ledger);
    return [fmtDate(sess().date), 'လည်ဂျာ · Limit ' + sp.limit]
      .concat(list.map(function (r) { return r.n + ' = ' + r.a; }))
      .concat(['TOTAL ' + total, 'အကွက်ရေ ' + (sp.limit ? (total / sp.limit).toFixed(1) : '0')]).join('\n');
  }
  var kyiInp = $('kyiLimit');
  if (kyiInp) {
    kyiInp.addEventListener('input', function () {
      kyiLimit = Number(normNum(kyiInp.value)) || 0; // blank = 0
      renderKyingal();
    });
    kyiInp.addEventListener('change', function () {
      if (kyiLimit > 0) { sess().limit = kyiLimit; Q('update', '3d_sessions', sess().id, sess()); save(); }
      kyiLimit = null; render();
    });
    kyiInp.addEventListener('keydown', function (e) { if (e.key === 'Enter') kyiInp.blur(); });
  }
  var kyiBox = $('kyiSplit');
  if (kyiBox) kyiBox.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-kyiact]') : null;
    if (!btn) return;
    var parts = btn.getAttribute('data-kyiact').split('-');
    if (parts[0] === 'deduct') { go('over'); return; } // existing akan picker + confirm deduct
    var text = kyiText(parts[1]);
    if (!text) { $('kyiStatus').textContent = 'စာရင်း မရှိသေးပါ'; return; }
    if (parts[0] === 'copy') copyVoucherText(text, btn);
    else shareTextBest(parts[1] === 'over' ? fmtDate(sess().date) + '\n' + text : text,
      parts[1] === 'over' ? 'အကျွံ' : 'လည်ဂျာ', btn);
  });
  window.kyiSplit = kyiSplit; // harness + console
  window.renderKyingal = renderKyingal;

  /* ---------- settings ---------- */
  $('resetBtn').addEventListener('click', function () {
    if (!confirm('အကုန် ရှင်းမလား?')) return;
    localStorage.removeItem(LS_KEY);
    localStorage.removeItem('3dMasterQueue');
    localStorage.removeItem('3dMasterAuth');
    localStorage.removeItem('3dMasterMeta');
    location.reload();
  });

  /* ---------- server login (Master owns the server copy) ---------- */
  on('serverLoginBtn', 'click', function () {
    if (!window.Sync3D) return;
    var em = $('serverEmail').value.trim(), pw = $('serverPass').value;
    if (!em || !pw) { renderSyncStatus('Email / password ထည့်ပါ'); return; }
    renderSyncStatus('Login နေ တယ်…');
    window.Sync3D.login(em, pw).then(function () {
      $('serverPass').value = '';
      window.Sync3D.repushOnce(state, 'master'); /* push pre-sync local data once */
      window.Sync3D.syncNow(state, syncAfter, '').then(function () { renderSyncStatus(); render(); });
      window.Sync3D.startAutoSync(state, syncAfter, '', function () { renderSyncStatus(); render(); });
      refreshAgentNames();
      renderSyncStatus('Login အိုကေ — sync နေ တယ်…');
    }).catch(function (e) {
      renderSyncStatus('Login မရ: ' + (e.message || e));
    });
  });
  on('serverLogoutBtn', 'click', function () {
    if (window.Sync3D) window.Sync3D.logout();
    buyerListLoaded = false; myAgentListLoaded = false;
    renderSyncStatus(); render();
  });
  on('syncNowBtn', 'click', syncNowUI);

  /* ---------- buyers + agents (Pho only, mirrors 2D) ----------
     Prerequisite: 3d_agents API rules carry a Pho-email exception
     (like 2D users), otherwise cross-tenant creates/updates are
     denied. Agent limit is 5 per tenant by default, stored in
     app_settings as agent_limit_<tenantId> (2D mirror); Pho raises
     it from the Buyer list. Direct PB calls (not the
     sync queue): buyer/agent management is admin work, and the
     queue only carries sessions/people/records. */
  var PB_BASE = 'https://api.23ledger.com/api';
  function pbToken() {
    try { var a = JSON.parse(localStorage.getItem('3dMasterAuth') || 'null'); return a && a.token; } catch (e) { return null; }
  }
  function pbReq(method, path, body) {
    var tok = pbToken();
    if (!tok) return Promise.reject(new Error('Server login မဝင်ရသေး'));
    return fetch(PB_BASE + path, {
      method: method,
      headers: { Authorization: tok, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (d) {
        if (!res.ok) {
          var m = (d && d.message) || ('error ' + res.status);
          if (d && d.data) { try { m += ' | ' + JSON.stringify(d.data).slice(0, 200); } catch (e) {} }
          throw new Error(m);
        }
        return d;
      });
    });
  }
  function pbList(coll, params) {
    var q = Object.keys(params || {}).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(params[k]); }).join('&');
    return pbReq('GET', '/collections/' + coll + '/records' + (q ? '?' + q : ''));
  }
  function isPho() {
    if (!window.Sync3D || !window.Sync3D.isLoggedIn()) return false;
    var u = window.Sync3D.getUser();
    return !!(u && u.email === 'johnzyt7@gmail.com');
  }
  function randChars(chars, n) {
    var out = '', rnd = new Uint8Array(n);
    crypto.getRandomValues(rnd);
    for (var i = 0; i < n; i++) out += chars[rnd[i] % chars.length];
    return out;
  }
  function agent3dEmail(tid, n) { return 'agent3d_' + tid + '_' + n + '@3d.local'; }
  function agent3dPass(tid, n, secret) { return 'Ag3D_' + tid + '_' + n + '_' + secret; }
  function agent3dCode(tid, n, secret) { return tid + '-' + n + '-' + secret; }
  function agentNumFromCode(code) {
    var m = String(code || '').match(/^[^-]+-(\d+)-/);
    return m ? parseInt(m[1], 10) : 0;
  }
  var buyerListLoaded = false, myAgentListLoaded = false;
  function renderBuyerSec() {
    var sec = $('buyerSec'); if (sec) {
      if (!isPho()) { sec.style.display = 'none'; }
      else { sec.style.display = ''; if (!buyerListLoaded) { buyerListLoaded = true; renderBuyerList(); } }
    }
    // Own-agent section (2D mirror): EVERY logged-in Master user
    // manages their own tenant's agents here; Pho additionally has
    // the cross-tenant Buyer section above.
    var my = $('myAgentsSec'); if (my) {
      if (!window.Sync3D || !window.Sync3D.isLoggedIn()) { my.style.display = 'none'; }
      else { my.style.display = ''; if (!myAgentListLoaded) { myAgentListLoaded = true; renderMyAgentList(); } }
    }
  }
  function buyerTenantOf(u) { return typeof u.tenant === 'string' ? u.tenant : (u.tenant && u.tenant.id); }
  /* ---------- agent limit (2D mirror) ----------
     Default 5 agents per tenant. The per-tenant limit lives in
     app_settings as agent_limit_<tenantId> (2D's key); Pho raises
     it from the Buyer list, and the buyer can then self-create
     more agents within the new limit. A failed limit read falls
     back to 5 (safe default, never unlimited). */
  var DEFAULT_MAX_AGENTS = 5;
  function getAgentLimit(tid) {
    var key = 'agent_limit_' + tid;
    return pbList('app_settings', { filter: 'key="' + key + '"', perPage: 1 }).then(function (res) {
      var item = (res.items || [])[0];
      if (item && item.value) { var n = parseInt(item.value, 10); if (n >= 1 && n <= 99) return n; }
      return DEFAULT_MAX_AGENTS;
    }).catch(function () { return DEFAULT_MAX_AGENTS; });
  }
  function setAgentLimit(tid, limit) {
    var key = 'agent_limit_' + tid;
    return pbList('app_settings', { filter: 'key="' + key + '"', perPage: 1 }).then(function (res) {
      var item = (res.items || [])[0];
      if (item) return pbReq('PATCH', '/collections/app_settings/records/' + encodeURIComponent(item.id), { value: String(limit) });
      return pbReq('POST', '/collections/app_settings/records', { key: key, value: String(limit), tenant: tid });
    });
  }
  function ownTenant() { var t = window.Sync3D ? window.Sync3D.getTenant() : null; if (t && typeof t === 'object') t = t.id; return t || ''; }
  function ownShop() { var u = window.Sync3D ? window.Sync3D.getUser() : null; return (u && u.name) || ''; }
  function renderBuyerList() {
    var box = $('buyerList'); if (!box) return;
    box.innerHTML = '<div class="status">တင်နေတယ်…</div>';
    var limitMap = {};
    pbList('app_settings', { filter: 'key ~ "agent_limit_"', perPage: 100 }).then(function (r) {
      (r.items || []).forEach(function (it) { var t = (it.key || '').replace('agent_limit_', ''); limitMap[t] = parseInt(it.value, 10) || 5; });
    }).catch(function () {}).then(function () { return pbList('users', { perPage: 200 }); }).then(function (res) {
      var buyers = (res.items || []).filter(function (u) {
        var email = (u.email || '').toLowerCase();
        var name = (u.name || '').trim();
        if (email === 'johnzyt7@gmail.com') return false;
        if (name.toLowerCase().indexOf('agent ') === 0) return false;
        if (email.indexOf('agent3d_') === 0) return false;
        return true;
      });
      if (!buyers.length) { box.innerHTML = '<div class="status">Buyer မရှိသေးပါ</div>'; return; }
      var html = '';
      buyers.forEach(function (b) {
        var tid = buyerTenantOf(b) || '';
        var dis = !!b.disabled;
        var lim = limitMap[tid] || 5;
        var em = b.email || '';
        // Best-effort: buyers created before v46 never got
        // emailVisibility, so their emails hide (shows "undefined").
        // Enabling it here fixes the row on the next refresh.
        if (!b.email) pbReq('PATCH', '/collections/users/records/' + encodeURIComponent(b.id), { emailVisibility: true }).catch(function () {});
        html += '<div class="setrow"><span>' + esc(em ? em + ' · ' + (b.name || '') : (b.name || '')) + '</span><span class="' + (dis ? 'neg' : 'pos') + '">' + (dis ? 'ပိတ်' : 'ဖွင့်') + '</span></div>' +
          '<div class="btnrow">' +
          '<button class="btn ' + (dis ? 'gray' : '') + '" data-buyer-toggle="' + b.id + '" data-disable="' + (dis ? '0' : '1') + '">' + (dis ? 'ဖွင့်' : 'ပိတ်') + '</button>' +
          '<button class="btn gray" data-buyer-del="' + b.id + '" data-email="' + esc(em) + '">ဖျက်</button>' +
          '<button class="btn gray" data-limit-edit="' + esc(tid) + '" data-limit="' + lim + '">Agent ' + lim + ' ဦး ✏️</button></div>';
      });
      box.innerHTML = html;
      box.querySelectorAll('[data-buyer-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          toggleBuyer(btn.getAttribute('data-buyer-toggle'), btn.getAttribute('data-disable') === '1');
        });
      });
      box.querySelectorAll('[data-buyer-del]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          deleteBuyer(btn.getAttribute('data-buyer-del'), btn.getAttribute('data-email'));
        });
      });
      box.querySelectorAll('[data-limit-edit]').forEach(function (btn) {
        btn.addEventListener('click', function () {
          var tid = btn.getAttribute('data-limit-edit');
          var cur = parseInt(btn.getAttribute('data-limit'), 10) || 5;
          var v = prompt('Agent limit အသစ် (1-99)', cur);
          var n = parseInt(v, 10);
          if (isNaN(n) || n < 1 || n > 99) return;
          setAgentLimit(tid, n).then(function () { renderBuyerList(); })
            .catch(function (e) { $('buyerStatus').textContent = 'မရဘူး: ' + (e.message || 'error'); });
        });
      });
    }).catch(function (e) {
      box.innerHTML = '<div class="status">မရဘူး: ' + esc(e.message || 'error') + '</div>';
    });
  }
  function toggleBuyer(bid, disable) {
    if (!confirm('ဒီ buyer ကို ' + (disable ? 'ပိတ်' : 'ဖွင့်') + 'မလား? (agent လည်း ' + (disable ? 'ပိတ်' : 'ဖွင့်') + 'မယ်)')) return;
    pbReq('GET', '/collections/users/records/' + encodeURIComponent(bid)).then(function (buyer) {
      var tid = buyerTenantOf(buyer);
      return pbReq('PATCH', '/collections/users/records/' + encodeURIComponent(bid), { disabled: disable }).then(function () { return tid; });
    }).then(function (tid) {
      if (!tid) return;
      var jobs = [];
      jobs.push(pbList('users', { filter: 'email ~ "agent3d_' + tid + '_"', perPage: 100 }).then(function (res) {
        return Promise.all((res.items || []).map(function (a) {
          return pbReq('PATCH', '/collections/users/records/' + a.id, { disabled: disable }).catch(function () {});
        }));
      }).catch(function () {}));
      jobs.push(pbList('3d_agents', { filter: 'tenant="' + tid + '"', perPage: 100 }).then(function (res) {
        return Promise.all((res.items || []).map(function (a) {
          return pbReq('PATCH', '/collections/3d_agents/records/' + a.id, { disabled: disable }).catch(function () {});
        }));
      }).catch(function () {}));
      return Promise.all(jobs);
    }).then(function () {
      $('buyerStatus').textContent = disable ? 'ပိတ်ပြီးပြီ' : 'ဖွင့်ပြီးပြီ';
      renderBuyerList();
    }).catch(function (e) { $('buyerStatus').textContent = 'မရဘူး: ' + (e.message || 'error'); });
  }
  function deleteBuyer(bid, email) {
    if (!confirm('"' + email + '" ကို အပြီးဖျက်မလား? (agent တွေလည်း ပျက်မယ်, ပြန်မရဘူး)')) return;
    if (!confirm('သေချာလား? နောက်ဆုံး အကြိမ် မေးတာ')) return;
    pbReq('GET', '/collections/users/records/' + encodeURIComponent(bid)).then(function (buyer) {
      var tid = buyerTenantOf(buyer);
      var jobs = [];
      if (tid) {
        jobs.push(pbList('users', { filter: 'email ~ "agent3d_' + tid + '_"', perPage: 100 }).then(function (res) {
          return Promise.all((res.items || []).map(function (a) {
            return pbReq('DELETE', '/collections/users/records/' + a.id).catch(function () {});
          }));
        }).catch(function () {}));
        jobs.push(pbList('3d_agents', { filter: 'tenant="' + tid + '"', perPage: 100 }).then(function (res) {
          return Promise.all((res.items || []).map(function (a) {
            return pbReq('DELETE', '/collections/3d_agents/records/' + a.id).catch(function () {});
          }));
        }).catch(function () {}));
      }
      return Promise.all(jobs);
    }).then(function () {
      return pbReq('DELETE', '/collections/users/records/' + encodeURIComponent(bid));
    }).then(function () {
      $('buyerStatus').textContent = 'ဖျက်ပြီးပြီ';
      renderBuyerList();
    }).catch(function (e) { $('buyerStatus').textContent = 'မရဘူး: ' + (e.message || 'error'); });
  }
  function toggleAgent(aid, code, disable, tidArg) {
    if (!confirm('ဒီ agent ကို ' + (disable ? 'ပိတ်' : 'ဖွင့်') + 'မလား?')) return;
    var n = agentNumFromCode(code);
    var tid = tidArg;
    pbReq('PATCH', '/collections/3d_agents/records/' + encodeURIComponent(aid), { disabled: disable }).then(function () {
      if (tid && n) {
        return pbList('users', { filter: 'email="' + agent3dEmail(tid, n) + '"', perPage: 5 }).then(function (res) {
          var u = (res.items || [])[0];
          if (u) return pbReq('PATCH', '/collections/users/records/' + u.id, { disabled: disable }).catch(function () {});
        }).catch(function () {});
      }
    }).then(function () { renderMyAgentList(); })
    .catch(function (e) { $('buyerStatus').textContent = 'မရဘူး: ' + (e.message || 'error'); });
  }
  /* Trial (Pho Nov 2): set a 7-day trial, or convert to paid by
     clearing trialUntil. Paid rows are never auto-closed. */
  function setAgentTrial(aid) {
    if (!confirm('ဒီ agent ကို စမ်း ၇ ရက် ပေးမလား?')) return;
    pbReq('PATCH', '/collections/3d_agents/records/' + encodeURIComponent(aid), { trialUntil: Date.now() + 7 * 86400000 }).then(function () { renderMyAgentList(); })
    .catch(function (e) { $('buyerStatus').textContent = 'မရဘူး: ' + (e.message || 'error'); });
  }
  function clearAgentTrial(aid) {
    if (!confirm('ဒီ agent ကို paid ဖြစ်အောင် ပြောင်းမလား? (စမ်း အကန့် ဖြုတ်မယ်)')) return;
    pbReq('PATCH', '/collections/3d_agents/records/' + encodeURIComponent(aid), { trialUntil: null }).then(function () { renderMyAgentList(); })
    .catch(function (e) { $('buyerStatus').textContent = 'မရဘူး: ' + (e.message || 'error'); });
  }
  function deleteAgent(aid, code, tidArg) {
    if (!confirm('ဒီ agent (' + code + ') ကို အပြီးဖျက်မလား? သူ့လူတွေပါ အတွဲလိုက် ပျက်မယ်။')) return;
    var n = agentNumFromCode(code);
    var tid = tidArg;
    // Cascade (Pho Oct 31): deleting an agent deletes its whole set --
    // every 3d_people row with this agentId (bettors + the agent's own
    // terms row) -- FIRST. If any people delete fails, abort before
    // touching the login or agent row, so no new orphans are created.
    // Records stay (ledger history, not people).
    var job = pbList('3d_people', { filter: 'agentId="' + code + '"', perPage: 200 }).then(function (res) {
      var rows = res.items || [];
      var chain = Promise.resolve();
      rows.forEach(function (row) {
        chain = chain.then(function () {
          return pbReq('DELETE', '/collections/3d_people/records/' + encodeURIComponent(row.id));
        });
      });
      return chain;
    });
    if (tid && n) {
      job = job.then(function () {
        return pbList('users', { filter: 'email="' + agent3dEmail(tid, n) + '"', perPage: 5 }).then(function (res) {
          var u = (res.items || [])[0];
          if (u) return pbReq('DELETE', '/collections/users/records/' + u.id).catch(function () {});
        }).catch(function () {});
      });
    }
    job.then(function () {
      return pbReq('DELETE', '/collections/3d_agents/records/' + encodeURIComponent(aid));
    }).then(function () {
      $('buyerStatus').textContent = 'ဖျက်ပြီးပြီ';
      renderMyAgentList();
    }).catch(function (e) { $('buyerStatus').textContent = 'မရဘူး: ' + (e.message || 'error'); });
  }
  on('buyerRefreshBtn', 'click', renderBuyerList);
  on('buyerCreateBtn', 'click', function () {
    if (!isPho()) { $('buyerStatus').textContent = 'ခွင့်မရှိပါ'; return; }
    var email = ($('buyerEmail').value || '').trim().toLowerCase();
    var shop = ($('buyerShop').value || '').trim();
    if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { $('buyerStatus').textContent = 'Email မှန်အောင်ရိုက်ပါ'; return; }
    if (!shop) { $('buyerStatus').textContent = 'ဆိုင်နာမည် ရိုက်ပါ'; return; }
    var btn = $('buyerCreateBtn'); btn.disabled = true; btn.textContent = 'လုပ်နေတယ်…';
    var box = $('buyerResult'); box.style.display = 'none';
    var tmp = randChars('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789', 8);
    var tenantId = null, agentCode = null;
    pbReq('POST', '/collections/tenants/records', { name: shop }).then(function (t) {
      tenantId = t.id;
      return pbReq('POST', '/collections/users/records', { email: email, password: tmp, passwordConfirm: tmp, name: shop, tenant: tenantId, emailVisibility: true });
    }).then(function () {
      var secret = randChars('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', 8);
      agentCode = agent3dCode(tenantId, 1, secret);
      var pass = agent3dPass(tenantId, 1, secret);
      return pbReq('POST', '/collections/users/records', { email: agent3dEmail(tenantId, 1), password: pass, passwordConfirm: pass, name: 'Agent 1 (' + shop + ')', tenant: tenantId, emailVisibility: true });
    }).then(function () {
      return pbReq('POST', '/collections/3d_agents/records', { tenant: tenantId, code: agentCode, name: 'Agent 1', disabled: false });
    }).then(function () {
      box.style.display = '';
      box.innerHTML = '<div class="setrow"><span>Buyer account ရပြီ</span></div>' +
        '<div>Email: <b>' + esc(email) + '</b></div>' +
        '<div>Temp password: <b>' + esc(tmp) + '</b></div>' +
        '<div class="status">Buyer ကို ပို့ပေးပါ — သူ Settings မှာ password ချိန်းရမယ်</div>' +
        '<div>Agent 1 Code: <b>' + esc(agentCode) + '</b></div>' +
        '<div class="status">ကူးယူထားပါ — temp password နောက်မှ ပြန်မရဘူး</div>';
      $('buyerEmail').value = ''; $('buyerShop').value = '';
      $('buyerStatus').textContent = 'Buyer ထုတ်ပြီးပြီ';
      renderBuyerList();
    }).catch(function (e) {
      var msg = 'မရဘူး: ' + (e.message || 'error');
      if (/already|exists|unique/i.test(e.message || '')) msg = 'ဒီ email ရှိနေပြီးသား';
      $('buyerStatus').textContent = msg;
    }).then(function () { btn.disabled = false; btn.textContent = 'Buyer အသစ် ဖန်တီး'; });
  });
  /* ---------- own agents (buyer self-service, 2D mirror) ----------
     Any logged-in Master user lists/creates/toggles/deletes agents
     of their OWN tenant only, within their tenant's limit (default
     5; Pho raises it from the Buyer list). Agent 1 already exists
     from buyer creation; this section adds Agents 2..limit. */
  function renderMyAgentList() {
    var box = $('myAgentList'); if (!box) return;
    var tid = ownTenant();
    if (!tid) { box.innerHTML = '<div class="status">Server login မဝင်ရသေး</div>'; return; }
    box.innerHTML = '<div class="status">တင်နေတယ်…</div>';
    pbList('3d_agents', { filter: 'tenant="' + tid + '"', perPage: 100 }).then(function (res) {
      var items = res.items || [];
      if (!items.length) { box.innerHTML = '<div class="status">Agent မရှိသေးပါ</div>'; return; }
      var html = '';
      items.forEach(function (a) {
        var dis = !!a.disabled;
        var tu = a.trialUntil;
        var trialTxt = '';
        if (tu) { var dl = Math.ceil((tu - Date.now()) / 86400000); trialTxt = dl > 0 ? ('စမ်း ' + dl + ' ရက် ကျန်') : 'စမ်း ရက်ပြည့်'; }
        html += '<div class="setrow"><span>' + esc(a.name || '') + '</span><span class="' + (dis ? 'neg' : 'pos') + '">' + (dis ? 'ပိတ်' : 'ဖွင့်') + '</span>' + (trialTxt ? '<span>' + trialTxt + '</span>' : '') + '</div>' +
          '<div class="status">Code: <b>' + esc(a.code || '') + '</b></div>' +
          '<div class="btnrow"><button class="btn ' + (dis ? 'gray' : '') + '" data-myagent-toggle="' + a.id + '" data-disable="' + (dis ? '0' : '1') + '" data-code="' + esc(a.code || '') + '">' + (dis ? 'ဖွင့်' : 'ပိတ်') + '</button>' +
          '<button class="btn gray" data-myagent-del="' + a.id + '" data-code="' + esc(a.code || '') + '">ဖျက်</button>' +
          '<button class="btn gray" data-myagent-trial="' + a.id + '">စမ်း ၇ ရက်</button>' +
          (tu ? '<button class="btn gray" data-myagent-paid="' + a.id + '">paid ဖြစ်</button>' : '') + '</div>';
      });
      box.innerHTML = html;
      box.querySelectorAll('[data-myagent-toggle]').forEach(function (btn) {
        btn.addEventListener('click', function () { toggleAgent(btn.getAttribute('data-myagent-toggle'), btn.getAttribute('data-code'), btn.getAttribute('data-disable') === '1', tid); });
      });
      box.querySelectorAll('[data-myagent-del]').forEach(function (btn) {
        btn.addEventListener('click', function () { deleteAgent(btn.getAttribute('data-myagent-del'), btn.getAttribute('data-code'), tid); });
      });
      box.querySelectorAll('[data-myagent-trial]').forEach(function (btn) {
        btn.addEventListener('click', function () { setAgentTrial(btn.getAttribute('data-myagent-trial')); });
      });
      box.querySelectorAll('[data-myagent-paid]').forEach(function (btn) {
        btn.addEventListener('click', function () { clearAgentTrial(btn.getAttribute('data-myagent-paid')); });
      });
    }).catch(function (e) {
      box.innerHTML = '<div class="status">မရဘူး: ' + esc(e.message || 'error') + '</div>';
    });
  }
  on('myAgentRefreshBtn', 'click', function () { renderMyAgentList(); });
  on('myAgentCreateBtn', 'click', function () {
    var tid = ownTenant();
    if (!tid) { $('myAgentStatus').textContent = 'Server login မဝင်ရသေး'; return; }
    var btn = $('myAgentCreateBtn'); btn.disabled = true; btn.textContent = 'လုပ်နေတယ်…';
    var box = $('myAgentResult'); box.style.display = 'none';
    pbList('3d_agents', { filter: 'tenant="' + tid + '"', perPage: 100 }).then(function (res) {
      var items = res.items || [];
      return getAgentLimit(tid).then(function (lim) {
      if (items.length >= lim) throw new Error('Agent ' + lim + ' ဦးပြည့်နေပြီ — ပိုလိုချင်ရင် Admin ကို တောင်း');
      var maxN = 0;
      items.forEach(function (a) { var n = agentNumFromCode(a.code); if (n > maxN) maxN = n; });
      var n = maxN + 1;
      var name = ($('myAgentName').value || '').trim() || ('Agent ' + n);
      var secret = randChars('ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789', 8);
      var code = agent3dCode(tid, n, secret);
      var pass = agent3dPass(tid, n, secret);
      var userName = ownShop() ? (name + ' (' + ownShop() + ')') : name;
      return pbReq('POST', '/collections/users/records', { email: agent3dEmail(tid, n), password: pass, passwordConfirm: pass, name: userName, tenant: tid, emailVisibility: true }).then(function () {
        return pbReq('POST', '/collections/3d_agents/records', { tenant: tid, code: code, name: name, disabled: false }).then(function () { return { code: code, name: name }; });
      });
      });
    }).then(function (ag) {
      box.style.display = '';
      box.innerHTML = '<div>Agent ' + esc(ag.name) + ' Code: <b>' + esc(ag.code) + '</b></div><div class="status">ကူးယူထားပါ — agent ကို ပို့ပေးပါ</div>';
      $('myAgentName').value = '';
      renderMyAgentList();
    }).catch(function (e) {
      $('myAgentStatus').textContent = 'မရဘူး: ' + (e.message || 'error');
    }).then(function () { btn.disabled = false; btn.textContent = 'Agent အသစ် ဖန်တီး'; });
  });

  /* ---------- render all ---------- */
  function render() {
    renderSessions();
    renderHome();
    renderPeople();
    renderLedger();
    if (sess().winning) $('winStatus').textContent = 'ပေါက်သီး ' + sess().winning;
    renderDaily();
    renderVoucher();
    renderOver();
    renderKyingal();
    renderBlocked();
    renderCloseToggle();
    renderBuyerSec();
    parseBoard();
    renderSyncStatus();
  }

/* Board restore (Pho Dec 16): board/entry open -> Viber copy -> return.
   If Android killed the tab meanwhile, reopening lands back on the same
   board (same session + person + unsaved text) ready to Paste. Draft is
   kept ONLY while board/entry is open; leaving it, logout/reset, another
   account, another current session, or 12h expiry discards it. */
(function () {
  try {
    var KEY = 'boardRestore_3dMaster_v1', TTL = 12 * 60 * 60 * 1000;
    var restoring = false, restoreDone = false, cancelled = false, lastCore = '';
    function el(id) { return document.getElementById(id); }
    function hash(s) { s = String(s || ''); var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
    function owner() { try { return hash((function(){try{var a=JSON.parse(localStorage.getItem('3dMasterAuth')||'null');var u=a&&a.user;return (u&&(u.id||u.tenant||u.email))||(a&&a.token)||'';}catch(e){return '';}})()); } catch (e) { return ''; } }
    function read() { try { var r = JSON.parse(localStorage.getItem(KEY) || 'null'); return (r && r.v === 1) ? r : null; } catch (e) { return null; } }
    function clearSaved() { lastCore = ''; try { localStorage.removeItem(KEY); } catch (e) {} }
    function capture() { var sec = el('sec-entry');
      if (!sec || !sec.classList.contains('on')) return null;
      return {
        view: 'board',
        session: state.currentSessionId || '',
        person: (el('entryPerson') || {}).value || '',
        text: (el('board') || {}).value || ''
      }; }
    function persist() {
      if (restoring || !restoreDone) return;
      var c = null;
      try { c = capture(); } catch (e) { c = null; }
      if (!c || !c.session) { if (read()) clearSaved(); return; }
      if (c.person === '__new__') c.person = '';
      c.text = String(c.text || '').slice(0, 500000);
      c.v = 1; c.at = Date.now(); c.owner = owner();
      var core = JSON.stringify([c.view, c.session, c.person, c.text, c.owner]);
      if (core === lastCore) return;
      lastCore = core;
      try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) {}
    }
    function schedule() { setTimeout(persist, 0); setTimeout(persist, 400); }
    document.addEventListener('input', schedule, true);
    document.addEventListener('change', schedule, true);
    document.addEventListener('click', function (e) {
      var t = e.target;
      if (t && t.closest && t.closest('#logoutBtn,#resetAppBtn,#resetBtn,#nuclearWipeBtn,#serverLogoutBtn,[onclick*="disconnectAgent"]')) clearSaved();
      if (!restoreDone && !restoring && t && t.closest &&
          t.closest('[data-go],.back-btn,[onclick*="switchTab"],[onclick*="openScreen"],[onclick*="goHome"]')) {
        cancelled = true; restoreDone = true;
      }
      schedule();
    }, true);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') persist(); });
    window.addEventListener('pagehide', persist);
    setInterval(persist, 1000);
    function finish() { restoreDone = true; lastCore = ''; persist(); }
    function tryRestore() {
      if (restoreDone || cancelled) return;
      var saved = read();
      if (!saved) { restoreDone = true; return; }
      var shared = '';
      try { shared = new URLSearchParams(location.search).get('text') || ''; } catch (e) {}
      if (shared.trim()) { restoreDone = true; return; } // share target wins; persist overwrites
      if (!saved.at || Date.now() - saved.at > TTL) { clearSaved(); restoreDone = true; return; }
      var own = owner();
      if (saved.owner && own && saved.owner !== own) { clearSaved(); restoreDone = true; return; }
      restoring = true;
      var done = function (ok) {
        restoring = false;
        if (ok === 'discard') clearSaved();
        finish();
      };
      try {
        var r = (function () {
        if (!state.currentSessionId || state.currentSessionId !== saved.session) return 'discard';
        if (!state.sessions.some(function (s) { return s.id === saved.session; })) return 'discard';
        render();
        var person = saved.person || '';
        var sel = el('entryPerson');
        if (person && sel && Array.from(sel.options).some(function (o) { return o.value === person; })) {
          sel.value = person;
          
        }
        var ta = el('board');
        if (ta) { ta.value = saved.text || ''; ta.setAttribute('inputmode', 'none'); }
        go('entry');
        parseBoard();
        return true;
      })();
        if (r && typeof r.then === 'function') r.then(done, function () { done(false); });
        else done(r);
      } catch (e) { done(false); }
    }
    window.__boardRestoreTry = tryRestore;
    window.__boardRestore = { persist: persist, clear: clearSaved, read: read, tryRestore: tryRestore };
    setTimeout(tryRestore, 0); // after go(home) below
  } catch (e) {}
})();

  go('home');
  if (window.Sync3D && window.Sync3D.isLoggedIn()) {
    window.Sync3D.repushOnce(state, 'master'); /* push pre-sync local data once */
    window.Sync3D.syncNow(state, syncAfter, '').then(function () { renderSyncStatus(); render(); });
    window.Sync3D.startAutoSync(state, syncAfter, '', function () { renderSyncStatus(); render(); });
    refreshAgentNames();
  }
})();

/* Autofill off (Pho Dec 15 22:38): Android Chrome "Auto-fill" bubble must not
   appear on entry/board fields. Genuine credential fields (username /
   current-password / new-password) keep their autocomplete so login works.
   Dynamic fields are covered by the observer + focusin guard. */
(function(){try{
  var KEEP={username:1,'current-password':1,'new-password':1};
  function fix(el){if(!el||!el.getAttribute)return;var a=(el.getAttribute('autocomplete')||'').toLowerCase();if(!KEEP[a])el.setAttribute('autocomplete','off');}
  function scan(root){if(!root||!root.querySelectorAll)return;root.querySelectorAll('input,textarea,select').forEach(fix);}
  scan(document);
  if(window.MutationObserver&&document.body){new MutationObserver(function(ms){ms.forEach(function(m){if(m.addedNodes)m.addedNodes.forEach(function(n){if(n.nodeType===1){fix(n);scan(n);}});});}).observe(document.body,{childList:true,subtree:true});}
  document.addEventListener('focusin',function(e){fix(e.target);},true);
}catch(e){}})();
