/* 3D Agent v24 — local-first + server sync (sync3d).
   Scope (Pho, Oct 24): ထိုးကွက် + လူစာရင်း + ဘောက်ချာ + အချုပ်.
   Separateness (Pho Oct 24, သတ်သတ်စီ): this app shows ONLY its
   own bettors — never Master people, never other agents' bettors,
   never agent-registry rows. Agent-terms settlement lives in
   Master; this app's own အချုပ် stays on bettor rates.
   Acks (Pho Oct 24, 2D-style): a save entering Master's ledger is
   auto-acked; this app's vouchers show "ok" on acked batches.
   No ledger / winning / over-limit / blocked screens — those are Master's.
   People here are bettors only; Master owns အကန်ဒိုင်. */
(function () {
  'use strict';
  var LS_KEY = '3dAgentV1';
  var parseLine = window.Parser3D.parseLine;
  var BUR = ['၀','၁','၂','၃','၄','၅','၆','၇','၈','၉'];

  /* ---------- state ---------- */
  function todayISO() {
    var d = new Date();
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  }
  function uid() { return window.Sync3D ? window.Sync3D.uid15() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 8)); }
  function nextDraw(fromISO) {
    // Same rounds as Master: draws on the 1st and 16th only.
    var d = new Date(fromISO + 'T00:00:00');
    var y = d.getFullYear(), m = d.getMonth(), day = d.getDate();
    var c = day <= 1 ? new Date(y, m, 1) : day <= 16 ? new Date(y, m, 16) : new Date(y, m + 1, 1);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return c.getFullYear() + '-' + p(c.getMonth() + 1) + '-' + p(c.getDate());
  }
  function seed() {
    var s = { id: uid(), date: nextDraw(todayISO()), winning: null, closed: false };
    return { agentCode: '', people: [], sessions: [s], currentSessionId: s.id, records: [] };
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
  if (!state.ackKeys) state.ackKeys = {}; // ack key -> 1 (seen on server)
  if (window.Sync3D) {
    try {
      window.Sync3D.init({ role: 'agent', authKey: '3dAgentAuth', queueKey: '3dAgentQueue', metaKey: '3dAgentMeta' });
      window.Sync3D.migrateState(state);
    } catch (e) {}
  }
  var memFallback = null;
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
    catch (e) { memFallback = JSON.stringify(state); }
  }
  save();

  /* ---------- sync wiring (Pho Oct 24; Agent pushes people+records only) ---------- */
  function Q(op, coll, id, obj) { try { if (window.Sync3D) window.Sync3D.queue(op, coll, id, obj); } catch (e) {} }
  function syncAfter() { save(); render(); refreshAcks(true); }

  /* ---------- trial (Pho Nov 2): 7-day trial + in-app reminder + auto-close ----------
     Trial = 3d_agents row carries trialUntil (epoch ms). Paid/normal
     rows have no trialUntil. Reminder banner on home while 2 or fewer
     days remain (day 6 + day 7); expiry blocks login AND every sync
     (trialGuard), and Master auto-disables the row as backstop. */
  function trialDaysLeft() {
    var tu = state.trialUntil;
    if (!tu) return null;
    return Math.ceil((tu - Date.now()) / 86400000);
  }
  function renderTrialBanner() {
    var el = $('trialBanner'); if (!el) return;
    var dl = trialDaysLeft();
    if (dl == null || dl > 2) { el.style.display = 'none'; el.textContent = ''; return; }
    el.style.display = '';
    el.textContent = dl > 0 ? ('စမ်း ' + dl + ' ရက် ကျန်တယ် — ဝယ်ဖို့ ဆက်သွယ်ပါ') : 'အစမ်းရက်ပြည့်ပြီ';
  }
  function handleTrialBlocked(r) {
    if (!r || !r.trialBlocked) return false;
    var msg = r.trialBlocked === 'disabled' ? 'ဒီ code ပိတ်ထားသည်' : 'အစမ်းရက်ပြည့်ပြီ';
    try { window.Sync3D.logout(); } catch (e) {}
    var ls = $('loginStatus'); if (ls) ls.textContent = msg;
    renderSyncStatus(msg);
    go('login');
    return true;
  }
  function trialGuard() {
    var code = state.agentCode;
    if (!code || !window.Sync3D) return Promise.resolve({ ok: true });
    return window.Sync3D.getAgentTrial(code).then(function (t) {
      if (!t) return { ok: true };
      if (t.disabled) return { ok: false, reason: 'disabled' };
      if (t.trialUntil && Date.now() > t.trialUntil) return { ok: false, reason: 'expired' };
      if (t.trialUntil) { state.trialUntil = t.trialUntil; save(); }
      return { ok: true };
    }).catch(function () { return { ok: true }; });
  }
  function setupTrial(code) {
    if (!window.Sync3D || !window.Sync3D.getAgentTrial) return Promise.resolve(true);
    return window.Sync3D.getAgentTrial(code).then(function (t) {
      if (t && t.disabled) {
        window.Sync3D.logout();
        $('loginStatus').textContent = 'ဒီ code ပိတ်ထားသည်';
        go('login');
        return false;
      }
      if (t && t.trialUntil && Date.now() > t.trialUntil) {
        window.Sync3D.logout();
        $('loginStatus').textContent = 'အစမ်းရက်ပြည့်ပြီ';
        go('login');
        return false;
      }
      if (t && t.trialUntil) { state.trialUntil = t.trialUntil; }
      else { state.trialUntil = null; }
      save();
      window.Sync3D.init({ trialGuard: trialGuard });
      return true;
    }).catch(function () {
      window.Sync3D.init({ trialGuard: trialGuard });
      return true;
    });
  }

  /* ---------- acks (Pho Oct 24, 2D-style) ----------
     Master auto-acks a save once it enters Master's ledger; the
     ack rows live in 3d_acks and are fetched directly here (not
     via the sync queue). Matching is by full key, so another
     agent's acks can never badge this agent's batches. */
  function ackKey(sid, aid, pid, bn) { return sid + '|' + aid + '|' + pid + '|' + bn; }
  var lastAckFetch = 0;
  function refreshAcks(force) {
    if (!window.Sync3D || !window.Sync3D.isLoggedIn()) return;
    var now = Date.now();
    if (!force && now - lastAckFetch < 60000) return; // Pho Oct 25: OK badge lag — was 5 min, now matches the 60s sync cadence.
    lastAckFetch = now;
    var tok = null;
    try { var a = JSON.parse(localStorage.getItem('3dAgentAuth') || 'null'); tok = a && a.token; } catch (e) {}
    if (!tok) return;
    var out = [], page = 1;
    function next() {
      return fetch('https://api.23ledger.com/api/collections/3d_acks/records?page=' + page + '&perPage=200', { headers: { Authorization: tok } })
        .then(function (res) { return res.json(); })
        .then(function (d) {
          out = out.concat(d.items || []);
          if (d.totalPages && page < d.totalPages) { page++; return next(); }
          var changed = false;
          out.forEach(function (it) {
            var k = ackKey(it.sessionId, it.agentId, it.personId, it.batchNo);
            if (!state.ackKeys[k]) { state.ackKeys[k] = 1; changed = true; }
          });
          if (changed) { save(); render(); }
        });
    }
    next().catch(function () {});
  }
  function syncStatusText() {
    if (!window.Sync3D) return 'Sync မရှိ';
    if (!window.Sync3D.isLoggedIn()) return 'Server မချိတ်သေး (local ပဲ သိမ်းမယ်)';
    var q = window.Sync3D.queueCount();
    var err = window.Sync3D.getLastPushError() || window.Sync3D.getLastPullError();
    return err ? ('Sync အမှား: ' + err) : (q ? ('တင်ကျန် ' + q + ' ခု') : 'Sync အိုကေ');
  }
  function renderSyncStatus(msg) {
    var el = $('syncStatus'); if (el) el.textContent = msg || syncStatusText();
  }
  function syncNowUI() {
    if (!window.Sync3D || !window.Sync3D.isLoggedIn()) { renderSyncStatus(); return; }
    /* Sync-fix Nov 2: if a sync is already running, say so visibly
       instead of silently skipping (the silent skip made the Sync
       button look dead). */
    if (window.Sync3D.isSyncing()) { renderSyncStatus('Sync လုပ်နေတယ် — ခဏစောင့်'); return; }
    renderSyncStatus('Sync နေ တယ်…');
    window.Sync3D.syncNow(state, syncAfter, state.agentCode).then(function (r) {
      if (handleTrialBlocked(r)) return;
      if (r && r.push && r.push.skipped && r.pull && r.pull.skipped) { renderSyncStatus('Sync လုပ်နေတယ် — ခဏစောင့်'); return; }
      renderSyncStatus(); render();
    });
  }

  /* ---------- helpers ---------- */
  function $(id) { return document.getElementById(id); }
  // Null-safe wiring: a missing element (stale cached HTML) must never
  // stop the app from booting.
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
  function sessRecords() {
    var sid = sess().id;
    return state.records.filter(function (r) { return r.sessionId === sid; });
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
  function go(secName) {
    if (secName !== 'entry') clearScanPhoto();
    document.querySelectorAll('.sec').forEach(function (el) { el.classList.remove('on'); });
    var sec = $('sec-' + secName);
    if (sec) sec.classList.add('on');
    render();
  }
  document.querySelectorAll('[data-go]').forEach(function (el) {
    el.addEventListener('click', function () { go(el.getAttribute('data-go')); });
  });

  /* ---------- login ---------- */
  on('loginBtn', 'click', function () {
    var code = $('agentCode').value.trim();
    if (!code) { $('loginStatus').textContent = 'Agent code ထည့်ပါ'; return; }
    if (!window.Sync3D) { state.agentCode = code; save(); go('home'); return; }
    var creds = window.Sync3D.codeToCreds(code);
    if (!creds) { state.agentCode = code; save(); go('home'); return; } // test code: local-only (v1)
    $('loginStatus').textContent = 'Login နေ တယ်…';
    window.Sync3D.login(creds.email, creds.password).then(function () {
      return setupTrial(code);
    }).then(function (ok) {
      if (!ok) return;
      state.agentCode = code; save(); go('home');
      window.Sync3D.repushOnce(state, 'agent'); /* push pre-sync local data once */
      window.Sync3D.syncNow(state, syncAfter, state.agentCode).then(function (r) { handleTrialBlocked(r); renderSyncStatus(); render(); });
      window.Sync3D.startAutoSync(state, syncAfter, state.agentCode, function (r) { handleTrialBlocked(r); renderSyncStatus(); render(); });
    }).catch(function () {
      // offline / wrong code: stay local-only, retry at next open
      state.agentCode = code; save(); go('home');
    });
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
      var s = { id: uid(), date: nd, winning: null, closed: false };
      state.sessions.push(s);
      state.sessions.sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      state.currentSessionId = s.id;
    }
    save(); render();
  });

  /* ---------- home ---------- */
  function renderHome() {
    var t = sessRecords().reduce(function (a, r) { return a + r.amount; }, 0);
    $('homeTotal').textContent = fmt(t);
    var cs = $('agentCodeShow'); if (cs) cs.textContent = state.agentCode || '—';
    var nm = agentName();
    var ns = $('agentNameShow'); if (ns) ns.textContent = nm || '—';
    var hn = $('hdrAgentName'); if (hn) hn.textContent = nm ? ('· ' + nm) : '';
    renderTrialBanner();
  }

  /* ---------- people ---------- */
  // Pho Oct 24 (သတ်သတ်စီ): the Agent shows ONLY its own bettors.
  // Master people, other agents' bettors and agent-registry rows
  // never list here — each agent's list is its own alone.
  /* Agent's own name (Pho Nov 14): show it in the header + Settings so
     a wrong agent code is visible at once — a mistyped code finds no
     agent record, so the name shows '—' instead of silently staying
     local-only (Moe's code was missing 'z', Nov 14). */
  function agentName() {
    var ap = state.people.find(function (p) { return p.role === 'agent' && p.agentId === state.agentCode; });
    return ap ? ap.name : null;
  }
  function agentVisiblePeople() { return state.people.filter(function (p) { return p.role !== 'agent' && p.agentId === state.agentCode; }); }
  function renderPeople() {
    var opts = agentVisiblePeople().map(function (p) {
      return '<option value="' + p.id + '">' + esc(p.name) + '</option>';
    }).join('');
    var ep = $('entryPerson');
    var keepE = ep.value;
    ep.innerHTML = opts + '<option value="__new__">+ လူသစ်…</option>';
    if (keepE && (keepE === '__new__' || person(keepE))) ep.value = keepE;
    if (ep.value === '__new__') entryNewPersonShow(true); else entryNewPersonShow(false);
    renderEntryPersonPanel();
    $('peopleList').innerHTML = agentVisiblePeople().map(function (p) {
      return '<div class="prow" data-pid="' + p.id + '"><span class="nm">' + esc(p.name) + '</span>' +
        '<span>အဆ ' + esc(fmt(p.payout)) + (p.tote ? '-' + esc(fmt(p.tote)) : '') + '</span><span>ကော် ' + esc(fmt(p.commission)) + '%</span>' + '</div>';
    }).join('');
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
  $('pPayout').addEventListener('input', function () {
    var d = normNum($('pPayout').value).replace(/\D/g, '');
    $('pPayout').value = d.length >= 3 ? d.slice(0, 3) + '-' + d.slice(3) : d;
  });
  $('addPersonBtn').addEventListener('click', function () {
    var name = $('pName').value.trim();
    var pr = normNum($('pPayout').value).split(/[\/-]/);
    var payout = Number(pr[0]);
    var tote = pr.length > 1 ? Number(pr[1]) : 0;
    if (!name || !(payout > 0) || !$('pComm').value.trim()) {
      $('peopleStatus').textContent = 'အမည် / အဆ / ကော် အကုန် ဖြည့်ပါ';
      return;
    }
    // Pho Oct 25: Agent bettors have NO per-person hot limit — the
    // agent-aggregate limit (Master-set) is the only cap on this side.
    var np = { id: uid(), name: name, payout: payout, tote: tote, commission: Number(normNum($('pComm').value)), role: 'bettor', closedLimit: null, agentId: state.agentCode || null };
    state.people.push(np);
    Q('create', '3d_people', np.id, np);
    $('pName').value = ''; $('pPayout').value = ''; $('pComm').value = '';
    $('peopleStatus').textContent = '';
    save(); render();
  });

  /* ---------- inline new person (Pho Oct 30, Agent v20) ----------
     "+ လူသစ်…" in the entry dropdown creates the person right
     there — name only (Pho Oct 30: payout/commission edited later
     in the people list). An exact-match name selects the existing
     bettor instead of a duplicate. '__new__' can never save as a
     person (saveBtn guard above + save validation). Agent only —
     Master untouched. */
  var _inlinePrevPerson = '';
  function entryNewPersonShow(show) {
    var row = $('entryNewPersonInline');
    if (row) row.style.display = show ? 'flex' : 'none';
  }
  function onEntryPersonChange() {
    var sel = $('entryPerson');
    if (!sel) return;
    if (sel.value === '__new__') {
      entryNewPersonShow(true);
      var inp = $('entryNewPersonName');
      if (inp) inp.focus();
      return;
    }
    _inlinePrevPerson = sel.value || '';
    entryNewPersonShow(false);
  }
  function cancelEntryNewPerson() {
    entryNewPersonShow(false);
    var inp = $('entryNewPersonName');
    if (inp) inp.value = '';
    var sel = $('entryPerson');
    if (sel) sel.value = _inlinePrevPerson || '';
    parseBoard();
  }
  function confirmEntryNewPerson() {
    var inp = $('entryNewPersonName');
    var name = (inp && inp.value ? inp.value : '').trim();
    if (!name) { $('entryStatus').textContent = 'နာမည် ထည့်ပါ'; return; }
    var existing = agentVisiblePeople().find(function (p) { return (p.name || '').trim() === name; });
    var sel = $('entryPerson');
    if (existing) {
      if (inp) inp.value = '';
      save(); render();
      if (sel) sel.value = existing.id;
      entryNewPersonShow(false);
      parseBoard();
      return;
    }
    var np = { id: uid(), name: name, payout: 0, tote: 0, commission: 0, role: 'bettor', closedLimit: null, agentId: state.agentCode || null };
    state.people.push(np);
    Q('create', '3d_people', np.id, np);
    if (inp) inp.value = '';
    save(); render();
    if (sel) sel.value = np.id;
    entryNewPersonShow(false);
    parseBoard();
  }

    /* ---------- entry person dropdown panel (Pho Oct 31, 2D-style) ----------
     The entry person field is a bar with a down-arrow that drops a panel
     directly UNDER it (in-flow, scrollable) -- not the phone's centered
     native-select popup. The hidden native <select> stays the single
     source of truth: panel rows only set its value and run the same
     change path (hideExcl + onEntryPersonChange + parseBoard). */
  function renderEntryPersonPanel() {
    var sel = $('entryPerson'), field = $('entryPersonField'), panel = $('entryPersonPanel');
    if (!sel || !field || !panel) return;
    var cur = sel.value || '', curName = '';
    Array.prototype.forEach.call(sel.options, function (o) {
      if (o.value === cur && o.value !== '__new__') curName = o.textContent;
    });
    field.textContent = (curName || '-- လူ ရွေးပါ --') + ' \u25be';
    var html = '<div class="pp-new" data-pick="__new__">+ လူသစ်…</div>';
    Array.prototype.forEach.call(sel.options, function (o) {
      if (!o.value || o.value === '__new__') return;
      html += '<div class="pp-row' + (o.value === cur ? ' cur' : '') + '" data-pick="' + esc(o.value) + '">' + esc(o.textContent) + '</div>';
    });
    panel.innerHTML = html;
  }
  function toggleEntryPersonPanel() {
    var panel = $('entryPersonPanel'); if (!panel) return;
    if (panel.style.display === 'block') { panel.style.display = 'none'; return; }
    renderEntryPersonPanel(); panel.style.display = 'block';
  }
  function pickEntryPerson(val) {
    var sel = $('entryPerson'); if (!sel) return;
    sel.value = val;
    hideExcl(); onEntryPersonChange(); parseBoard();
    var panel = $('entryPersonPanel'); if (panel) panel.style.display = 'none';
    renderEntryPersonPanel();
  }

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
    var pidNow = $('entryPerson').value;
    $('saveBtn').disabled = !(valid.length && pidNow && pidNow !== '__new__');
    if (valid.length && !pidNow) {
      $('entryStatus').textContent = state.people.length
        ? 'အရင် လူ ရွေးပါ'
        : 'လူ မရှိသေး — လူစာရင်း မှာ အရင် ထည့်ပါ';
    } else if (pidNow === '__new__' || $('entryStatus').textContent.indexOf('လူ') === 0 || $('entryStatus').textContent.indexOf('အရင်') === 0) {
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
  $('entryPerson').addEventListener('change', onEntryPersonChange);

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
  on('entryPersonField', 'click', toggleEntryPersonPanel);
  on('entryPersonPanel', 'click', function (e) {
    var t = (e.target && e.target.closest) ? e.target.closest('[data-pick]') : null;
    if (t) pickEntryPerson(t.getAttribute('data-pick'));
  });
  document.addEventListener('click', function (ev) {
    var panel = $('entryPersonPanel'), field = $('entryPersonField');
    if (panel && panel.style.display === 'block' && ev.target && ev.target.closest) {
      if (!panel.contains(ev.target) && field && !field.contains(ev.target)) panel.style.display = 'none';
    }
  });
  $('entryNewPersonOk').addEventListener('click', confirmEntryNewPerson);
  $('entryNewPersonCancel').addEventListener('click', cancelEntryNewPerson);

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

  /* ---------- quick keyboard (same layout as Master) ---------- */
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

  // Session lock (same rule as Master): a closed session, or one with a
  // winning number, takes no new entries / edits / deletes. The lock
  // state arrives from Master via sync; locally it starts open.
  function winLocked() { var s = sess(); return !!(s && (s.winning || s.closed)); }
  function lockPrefix() { var s = sess(); return (s && s.winning) ? 'ပေါက်သီး ထည့်ပြီး' : 'ပွဲစဉ် ပိတ်ထားသည်'; }

  // Block UI (Pho Oct 25): short message + one-tap exclude-and-save.
  // No long explanation (Pho: 'စာတွေများလွန်းတယ်, Appရှုပ်တယ်').
  var exclPending = null;
  function exclTag(bad) { return ' {-'+(bad.all || [bad.n]).join('/')+'}'; }
  function hideExcl() { exclPending = null; var b = $('exclSaveBtn'); if (b) b.style.display = 'none'; }
  function showExcl(bad) {
    exclPending = bad;
    $('entryStatus').textContent = 'ပိတ်ဂဏန်း ' + (bad.all || [bad.n]).join('/');
    var b = $('exclSaveBtn'); if (b) b.style.display = '';
  }
  // Agent aggregate hot-limit (Pho Oct 24): the agent-person's
  // closedLimit (set by Master) caps THIS agent's total for
  // blocked-list numbers across all its bettors in the session.
  function agentClosedViolation(code, items, excludeLineId) {
    var ap = state.people.find(function (p) { return p.role === 'agent' && p.agentId === code; });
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
    valid.forEach(function (r) { r.items.forEach(function (it) { newItems.push(it); }); });
    var sp = person(pid);
    if (!sp || sp.role === 'agent' || sp.agentId !== state.agentCode) { $('entryStatus').textContent = 'ဒီလူကို ရွေးလို့ မရပါ'; return; }
    var badA = agentClosedViolation(state.agentCode, newItems, null);
    if (badA) { showExcl(badA); return; }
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
          formula: r.formula, isFormula: r.kind !== 'single', agentId: state.agentCode || null
        };
        state.records.push(rec);
        Q('create', '3d_records', rec.id, rec);
      });
    });
    // Only saved lines leave the board — invalid lines STAY to be fixed.
    var leftover = lastParse.filter(function (r) { return !r.ok && r.formula; })
      .map(function (r) { return r.formula; }).join('\n');
    $('board').value = leftover;
    clearScanPhoto();
    parseBoard();
    save(); render();
    /* Sync-fix Nov 2: push-on-save — try to push immediately after
       Save instead of waiting for the 60s timer. Fire-and-forget:
       never blocks the Save render; failures stay queued; if a sync
       is already running the _syncing guard skips it. */
    try {
      if (window.Sync3D && window.Sync3D.isLoggedIn()) {
        window.Sync3D.syncNow(state, syncAfter, state.agentCode).then(function (r) { handleTrialBlocked(r); renderSyncStatus(); render(); }).catch(function () {});
      }
    } catch (e) {}
    $('entryStatus').textContent = 'NO ' + batchNo + ' သိမ်းပြီး' +
      (leftover ? ' — နီ တဲ့ လိုင်း ကျန် နေ တယ်' : '');
  });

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
  function toteSetOf(s) {
    if (!s.winning) return null;
    var set = {};
    Parser3D.perms3(s.winning[0], s.winning[1], s.winning[2]).forEach(function (n) { if (n !== s.winning) set[n] = 1; });
    var wv = parseInt(s.winning, 10);
    if (wv > 0) set[String(wv - 1).padStart(3, '0')] = 1;
    if (wv < 999) set[String(wv + 1).padStart(3, '0')] = 1;
    return set;
  }
  var voucherNavPid = null, voucherNavSess = null; // v60 per-person file list, no dropdown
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
      var nos = {}; rs.forEach(function (r) { nos[r.batchNo] = 1; });
      var total = rs.reduce(function (a, r) { return a + r.amount; }, 0);
      return '<button type="button" class="vfile" data-vpid="' + esc(key) + '">' +
        '<span class="vfile-head"><span class="vfile-name' + cls + '">' + esc(name) + '</span>' +
        '<span class="vfile-count">ဘောက်ချာ ' + Object.keys(nos).length + ' စောင်</span></span>' +
        '<span class="vfile-nums">' +
        '<span><small>တက်ငွေ</small><b>' + fmt(total) + '</b></span>' +
        '<span><small>ကော်' + pctLabel + '</small><b>' + fmt(comm) + '</b></span>' +
        '<span><small>ကျန်ငွေ</small><b>' + fmt(total - comm) + '</b></span></span></button>';
    }
    // Level 1: per-person file cards, Agent's OWN bettors only
    // (akan orange, very bottom). No dropdown (Pho Dec 22).
    var cur = voucherNavPid ? person(voucherNavPid) : null;
    if (cur && cur.role === 'agent') cur = null;
    var curRecs = cur ? recsAll.filter(function (r) { return r.personId === cur.id; }) : [];
    if (!cur || !curRecs.length) {
      voucherNavPid = null;
      var own = agentVisiblePeople().slice().sort(function (a, b) {
        return (a.role === 'akan' ? 1 : 0) - (b.role === 'akan' ? 1 : 0);
      });
      var files = own.map(function (p) {
        var rs = recsAll.filter(function (r) { return r.personId === p.id; });
        var total = rs.reduce(function (a, r) { return a + r.amount; }, 0);
        var pct = Number(p.commission) || 0;
        return fileCard(p.id, p.name + (p.role === 'akan' ? ' (အကန်)' : ''),
          p.role === 'akan' ? ' akan' : '', rs, Math.round(total * pct / 100), ' ' + pct + '%');
      }).join('');
      box.innerHTML = files || '<div class="empty">စာရင်း မရှိသေး</div>';
      box.querySelectorAll('.vfile').forEach(function (btn) {
        btn.addEventListener('click', function () { voucherNavPid = btn.getAttribute('data-vpid'); renderVoucher(); });
      });
      return;
    }
    // Level 2: NO batches, ok = acked by Master.
    var displayName = cur.name + (cur.role === 'akan' ? ' (အကန်)' : '');
    var bmap = {};
    curRecs.forEach(function (r) { (bmap[r.batchNo] = bmap[r.batchNo] || []).push(r); });
    var batches = Object.keys(bmap).map(Number).sort(function (a, b) { return a - b; }).map(function (bn) {
      var lines = [], seen = {};
      bmap[bn].forEach(function (r) {
        if (!seen[r.lineId]) { seen[r.lineId] = []; lines.push(seen[r.lineId]); }
        seen[r.lineId].push(r);
      });
      return { no: bn, lines: lines,
        ok: !!state.ackKeys[ackKey(s.id, (bmap[bn][0] && bmap[bn][0].agentId) || state.agentCode, cur.id, bn)] };
    });
    var vtset = toteSetOf(s);
    var html = '<button type="button" class="vback" id="voucherBack">‹ ' + esc(displayName) + ' ဘောက်ချာများ</button>' +
      '<div class="vperson' + (cur.role === 'akan' ? ' akan' : '') + '">' + esc(displayName) + '</div>';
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
    recs.forEach(function (r) { Q('delete', '3d_records', r.id, r); });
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
    var badA = recs[0].agentId ? agentClosedViolation(recs[0].agentId, r.items, menuLineId) : null;
    if (badA) { $('lmHint').textContent = 'ပိတ်ဂဏန်း ' + (badA.all || [badA.n]).join('/') + exclTag(badA); return; }
    var first = recs[0];
    var idx = state.records.indexOf(first);
    state.records = state.records.filter(function (x) { return x.lineId !== menuLineId; });
    var newLineId = uid();
    var newRecs = r.items.map(function (it) {
      return {
        id: uid(), sessionId: first.sessionId, personId: first.personId,
        batchNo: first.batchNo, lineId: newLineId, number: it.number,
        amount: it.amount, formula: r.formula, isFormula: r.kind !== 'single', agentId: state.agentCode || null
      };
    });
    recs.forEach(function (r0) { Q('delete', '3d_records', r0.id, r0); });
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
    $('pmTitle').textContent = p.name;
    $('pmView').style.display = 'block';
    $('pmEdit').style.display = 'none';
    $('personMenu').style.display = 'flex';
  }
  on('pmCloseBtn', 'click', closePersonMenu);
  on('personMenu', 'click', function (e) { if (e.target === $('personMenu')) closePersonMenu(); });
  on('pmDelBtn', 'click', function () {
    var p = person(menuPersonId); if (!p) return closePersonMenu();
    var n = state.records.filter(function (r) { return r.personId === p.id; }).length;
    if (!confirm('ဒီ လူ ဖျက် မလား? ' + p.name + (n ? ' — စာရင်း ' + n + ' ကွက် ပါ ပျက် မယ်' : ''))) return;
    state.records.filter(function (r) { return r.personId === p.id; }).forEach(function (r) { Q('delete', '3d_records', r.id, r); });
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
    $('pmPayout').value = p.payout + (p.tote ? '-' + p.tote : '');
    $('pmComm').value = p.commission;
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
      $('pmHint').textContent = 'အမည် / အဆ / ကော် အကုန် ဖြည့်ပါ';
      return;
    }
    p.name = name; p.payout = payout; p.tote = tote;
    p.commission = Number(normNum(commRaw));
    p.closedLimit = null; // Pho Oct 25: no per-person hot limit on Agent side (clears old 0s on edit).
    Q('update', '3d_people', p.id, p);
    save(); render(); closePersonMenu();
  });

  /* ---------- summary (အချုပ်) ---------- */
  function renderDaily() {
    var s = sess();
    var recs = sessRecords();
    if (!recs.length) { $('dailyBox').innerHTML = '<div class="empty">စာရင်း မရှိသေး</div>'; return; }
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
    state.people.forEach(function (p) {
      var d = byPerson[p.id];
      if (!d) return;
      var pay = d.win * p.payout + d.tote * (p.tote || 0);
      // Agent's people are bettors: PLUS rule (bet×(1−comm%) − payout).
      var net = d.bet * (1 - p.commission / 100) - pay;
      T.bet += d.bet; T.win += d.win; T.tote += d.tote; T.net += net;
      var nc = net < 0 ? 'neg' : (net > 0 ? 'pos' : '');
      rows += '<tr><td>' + esc(p.name) + '</td><td>' + fmt(d.bet) + '</td><td>' + fmt(d.win) +
        '</td><td>' + fmt(d.tote) +
        '</td><td class="' + nc + '">' + fmt(net) + '</td></tr>';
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

  /* ---------- settings ---------- */
  on('syncNowBtn', 'click', syncNowUI);
  $('resetBtn').addEventListener('click', function () {
    if (!confirm('အကုန် ရှင်းမလား?')) return;
    localStorage.removeItem(LS_KEY);
    localStorage.removeItem('3dAgentQueue');
    localStorage.removeItem('3dAgentAuth');
    localStorage.removeItem('3dAgentMeta');
    location.reload();
  });


  /* ---------- closed-session blocked list (Pho Oct 31) ----------
     Unsent bets for a closed session live here — never auto-deleted.
     The agent sees exactly what didn't go through, with per-batch
     detail, until he taps the delete button himself. */
  function renderBlocked() {
    var box = $('blockedBox'); if (!box) return;
    var groups = (window.Sync3D && window.Sync3D.getBlocked) ? window.Sync3D.getBlocked() : [];
    if (!groups.length) { box.innerHTML = ''; return; }
    var html = '<div class="empty" style="border-color:#c0392b;color:#ececec"><b>ပိတ်ပြီမို့ စာရင်းများမရတော့ပါ။</b></div>';
    groups.forEach(function (g) {
      var p = person(g.personId);
      var s = (state.sessions || []).find(function (x) { return x.id === g.sessionId; });
      var total = g.lines.reduce(function (a, l) { return a + (l.amount || 0); }, 0);
      html += '<div class="empty" style="text-align:left;margin-top:10px">';
      html += '<b>' + esc(p ? p.name : '—') + '</b> · ' + esc(s ? s.date : '') + ' · NO ' + g.batchNo + ' · ' + (g.op === 'delete' ? 'ဖျက်မှု မရပါ' : 'ထိုးကွက် မပို့ပါ');
      g.lines.forEach(function (l) {
        var label = (l.isFormula && l.formula) ? l.formula : (l.number == null ? '—' : l.number);
        html += '<div>' + esc(label) + ' — ' + fmt(l.amount || 0) + '</div>';
      });
      html += '<div><b>စုစုပေါင်း ' + fmt(total) + '</b></div>';
      html += '<button class="danger" data-blockdel="' + esc(g.key) + '">❌ဖျက်</button></div>';
    });
    box.innerHTML = html;
    box.querySelectorAll('[data-blockdel]').forEach(function (b) {
      b.addEventListener('click', function () {
        var key = b.getAttribute('data-blockdel');
        var g = groups.find(function (x) { return x.key === key; });
        if (!g) return;
        var msg = g.op === 'delete'
          ? 'ဒီသတိပေးချက်ကို ဖျက်မှာလား? စာရင်းက Master မှာ ကျန်နေမယ်။'
          : 'ဒီစာရင်းကို ဖျက်မှာလား? Master ကို ဘယ်တော့မှ မရောက်တော့ဘူး။';
        if (!confirm(msg)) return;
        if (window.Sync3D && window.Sync3D.removeBlocked) window.Sync3D.removeBlocked(key);
        save(); render();
      });
    });
  }

  /* ---------- render all ---------- */
  function render() {
    renderSessions();
    renderHome();
    renderPeople();
    renderDaily();
    renderVoucher();
    renderBlocked();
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
    var KEY = 'boardRestore_3dAgent_v1', TTL = 12 * 60 * 60 * 1000;
    var restoring = false, restoreDone = false, cancelled = false, lastCore = '';
    function el(id) { return document.getElementById(id); }
    function hash(s) { s = String(s || ''); var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
    function owner() { try { return hash(state.agentCode || ''); } catch (e) { return ''; } }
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
          renderEntryPersonPanel();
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
    if (state.agentCode) setTimeout(tryRestore, 0); // after go(home) below
    else {
      var _brPoll = setInterval(function () {
        if (restoreDone) { clearInterval(_brPoll); return; }
        if (state.agentCode) { clearInterval(_brPoll); tryRestore(); }
      }, 500);
      setTimeout(function () { clearInterval(_brPoll); }, 120000);
    }
  } catch (e) {}
})();

  if (state.agentCode) {
    go('home');
    if (window.Sync3D) {
      var creds0 = window.Sync3D.codeToCreds(state.agentCode);
      if (creds0) {
        window.Sync3D.login(creds0.email, creds0.password).then(function () {
          return setupTrial(state.agentCode);
        }).then(function (ok) {
          if (!ok) return;
          window.Sync3D.repushOnce(state, 'agent'); /* push pre-sync local data once */
          window.Sync3D.syncNow(state, syncAfter, state.agentCode).then(function (r) { handleTrialBlocked(r); renderSyncStatus(); render(); });
          window.Sync3D.startAutoSync(state, syncAfter, state.agentCode, function (r) { handleTrialBlocked(r); renderSyncStatus(); render(); });
        }).catch(function () { renderSyncStatus(); });
      }
    }
  } else go('login');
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
