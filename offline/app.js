/* 3D Master Offline v2.25 - phone-local only, no network (localStorage, PIN/license gate via gate.js). Ported from web Master v58 + parser v27. Network/sync code stripped; Master's own people, ledger, vouchers and limits kept. */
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
  function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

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
    var s = { id: uid(), date: nextDraw(todayISO()), limit: 50000, winning: null, closed: false };
    return { people: [], sessions: [s], currentSessionId: s.id, records: [] };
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
  // v2.24 (Pho Dec 9 22:02: "ဂဏန်းပြုတ်ကျန်ခဲ့ပြီ"): ✅-deduct records were
  // saved with formula '' so the voucher line label (lineRecs[0].formula)
  // rendered blank — the numbers were saved but never displayed. New ✅
  // records now carry formula = the number itself (see confirmOverDeduct).
  // Repair the already-saved ones on boot, once, idempotently: ONLY records
  // with formula '' && !isFormula && a non-empty number can be ✅ records
  // (normal entry always sets formula from the parser), so nothing else is
  // touched. save() below persists the repair.
  (function repairBlankFormula() {
    if (!state.records) return;
    state.records.forEach(function (r) {
      if (r.formula === '' && !r.isFormula && r.number) r.formula = String(r.number);
    });
  })();
  var memFallback = null;
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); }
    catch (e) { memFallback = JSON.stringify(state); }
  }
  save();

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
    currentSec = secName;
    document.querySelectorAll('.sec').forEach(function (el) { el.classList.remove('on'); });
    $('sec-' + secName).classList.add('on');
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
      var s = { id: uid(), date: nd, limit: 50000, winning: null, closed: false };
      state.sessions.push(s);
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
  // v2.21 (Pho Dec 9 21:38: "ဒိုင်အောက်ဆုံးပို့ အမြဲတမ်း"): hedge bookies
  // (အကန်) ALWAYS go to the very bottom of every people list — bettors
  // first in their existing order, then akan in their existing order.
  // Stable partition: no bettor-vs-bettor or akan-vs-akan order change.
  function sortedPeople() {
    var bet = [], ak = [];
    state.people.forEach(function (p) { (p.role === 'akan' ? ak : bet).push(p); });
    return bet.concat(ak);
  }
  // v2.26 (Pho Dec 10: native select popups ignore per-<option> colors —
  // the live 2D screenshot showed "ချက်စု (အကန်)" BLACK in the native
  // white radio-sheet popup). Person pickers are now a custom button +
  // dropdown panel (2D Agent Offline pattern, Pho Oct 29 TEST8): the
  // hidden native <select> stays the single source of truth; the button
  // shows the pick; the panel rows are real HTML, so akan names render
  // orange. Applies to entry, voucher and over pickers.
  var AKAN_ORANGE = '#fb923c';
  function _personPick(which) {
    return {
      sel: $(which === 'entry' ? 'entryPerson' : 'overBookie'),
      field: $(which === 'entry' ? 'entryPersonField' : 'overBookieField'),
      panel: $(which === 'entry' ? 'entryPersonPanel' : 'overBookiePanel')
    };
  }
  function personFieldPlaceholder(which) {
    return which === 'over' ? '-- အကန်ဒိုင်ရွေးရန် --' : '—';
  }
  // Sync the visible button from the hidden select: picked name + ▾, and
  // orange text when the pick is an akan (adapted from v2.25's
  // paintPersonSelect, which painted the now-hidden select itself).
  function syncPersonField(which) {
    var p = _personPick(which);
    if (!p.sel || !p.field) return;
    var opt = p.sel.options ? p.sel.options[p.sel.selectedIndex] : null;
    p.field.textContent = ((opt && opt.value) ? opt.textContent : personFieldPlaceholder(which)) + ' ▾';
    p.field.style.color = (opt && opt.dataset && opt.dataset.akan === '1') ? AKAN_ORANGE : '';
  }
  function renderPersonPanel(which) {
    var p = _personPick(which);
    if (!p.sel || !p.field || !p.panel) return;
    syncPersonField(which);
    var cur = p.sel.value || '';
    var html = '';
    Array.from(p.sel.options).forEach(function (o, idx) {
      if (!o.value) return; // over placeholder row: the closed field shows it, the panel lists bookies only
      var isNew = o.value === '__new__';
      var hl = o.value === cur ? 'background:#1e3a5f;font-weight:bold;' : '';
      var col = isNew ? 'color:#c9a227;font-weight:bold;' : ((o.dataset && o.dataset.akan) ? 'color:#fb923c;' : '');
      html += '<div class="prow2" data-idx="' + idx + '" style="' + hl + col + '">' + esc(o.textContent) + '</div>';
    });
    p.panel.innerHTML = html;
  }
  function hidePersonPanels() {
    ['entry', 'over'].forEach(function (w) {
      var p = _personPick(w);
      if (p.panel) p.panel.style.display = 'none';
    });
  }
  function togglePersonPanel(which) {
    var p = _personPick(which);
    if (!p.panel) return;
    if (p.panel.style.display === 'block') { p.panel.style.display = 'none'; return; }
    hidePersonPanels();
    renderPersonPanel(which);
    p.panel.style.display = 'block';
  }
  function pickPersonPanel(which, idx) {
    var p = _personPick(which);
    if (!p.sel || !p.sel.options[idx]) return;
    p.sel.value = p.sel.options[idx].value;
    // Fire the select's own change listeners (hideExcl, onEntryPersonChange,
    // renderVoucher, parseBoard) exactly as a native pick would.
    p.sel.dispatchEvent(new Event('change', { bubbles: true }));
    hidePersonPanels();
    renderPersonPanel(which);
  }
  function renderPeople() {
    // entry + voucher dropdowns - Master's own people.
    var vis = sortedPeople();
    var opts = vis.map(function (p) {
      return '<option value="' + p.id + '"' + (p.role === 'akan' ? ' data-akan="1" style="color:#fb923c"' : '') + '>' + esc(p.name) + (p.role === 'akan' ? ' (အကန်)' : '') + '</option>';
    }).join('');
    var ep = $('entryPerson');
    var keepE = ep.value;
    ep.innerHTML = (vis.length ? opts : '<option value="">—</option>') + '<option value="__new__">+ လူသစ်…</option>';
    if (keepE && (keepE === '__new__' || person(keepE))) ep.value = keepE;
    if (ep.value === '__new__') entryNewPersonShow(true); else entryNewPersonShow(false);
    hidePersonPanels(); // v2.26: panels are transient — a re-render closes them
    syncPersonField('entry');
    // v2.20 (Pho Dec 9 21:15–21:23): over-limit hedge — the bookie is picked
    // from the app's own akan names only, never typed free. Rebuilt on
    // every render so a newly added akan person appears at once; the
    // picked name is kept while the person is still an akan.
    var ob = $('overBookie');
    if (ob) {
      var keepOb = ob.value;
      ob.innerHTML = '<option value="">-- အကန်ဒိုင်ရွေးရန် --</option>' +
        sortedPeople().filter(function (p) { return p.role === 'akan'; })
          .map(function (p) { return '<option value="' + p.id + '" data-akan="1" style="color:#fb923c">' + esc(p.name) + '</option>'; }).join('');
      if (keepOb && state.people.some(function (p) { return p.id === keepOb && p.role === 'akan'; })) ob.value = keepOb;
      syncPersonField('over');
    }
    // list
    var listVis = sortedPeople();
    $('peopleList').innerHTML = listVis.map(function (p) {
      return '<div class="prow" data-pid="' + p.id + '">' + (p.role === 'akan' ? '<span class="tag">အကန်</span>' : '') + '<span class="nm">' + esc(p.name) + '</span>' +
        '<span>အဆ ' + esc(fmt(p.payout)) + (p.tote ? '-' + esc(fmt(p.tote)) : '') + '</span><span>ကော် ' + esc(fmt(p.commission)) + '%</span>' + (p.closedLimit != null ? '<span>ပိတ် ' + esc(fmt(p.closedLimit)) + '</span>' : '') + '</div>';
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
  // v2.26: wire the three picker buttons + panel row picks (once at boot).
  // A tap anywhere outside a picker wrap closes all panels.
  on('entryPersonField', 'click', function () { togglePersonPanel('entry'); });
  on('overBookieField', 'click', function () { togglePersonPanel('over'); });
  ['entry', 'over'].forEach(function (w) {
    var p = _personPick(w);
    if (p.panel) p.panel.addEventListener('click', function (e) {
      var r = e.target && e.target.closest ? e.target.closest('.prow2') : null;
      if (r) pickPersonPanel(w, Number(r.getAttribute('data-idx')));
    });
  });
  document.addEventListener('click', function (e) {
    if (!e.target || !e.target.closest || !e.target.closest('.pwrap')) hidePersonPanels();
  });
  window.togglePersonPanel = togglePersonPanel; // harness + console
  window.pickPersonPanel = pickPersonPanel; // harness + console
  window.renderPersonPanel = renderPersonPanel; // harness + console
  window.syncPersonField = syncPersonField; // harness + console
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
    var np = { id: uid(), name: name, payout: payout, tote: tote, commission: comm, role: $('pRole').value, closedLimit: closedLimit };
    state.people.push(np);
    $('pName').value = ''; $('pPayout').value = ''; $('pComm').value = ''; if (pcEl) pcEl.value = '';
    $('peopleStatus').textContent = '';
    save(); render();
  });

  /* ---------- inline new person (Pho Nov 22, Offline v2.10) ----------
     "+ လူသစ်…" in the entry dropdown creates the person right
     there — name only (ported from Online Agent v20, Pho Oct 30:
     payout/commission edited later in the people list). An
     exact-match name selects the existing bettor instead of a
     duplicate. '__new__' can never save as a person (saveBtn guard
     above + save validation). */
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
    syncPersonField('entry');
    parseBoard();
  }
  function confirmEntryNewPerson() {
    var inp = $('entryNewPersonName');
    var name = (inp && inp.value ? inp.value : '').trim();
    if (!name) { $('entryStatus').textContent = 'နာမည် ထည့်ပါ'; return; }
    var existing = state.people.find(function (p) { return (p.name || '').trim() === name; });
    var sel = $('entryPerson');
    if (existing) {
      if (inp) inp.value = '';
      save(); render();
      if (sel) sel.value = existing.id;
      syncPersonField('entry');
      entryNewPersonShow(false);
      parseBoard();
      return;
    }
    var np = { id: uid(), name: name, payout: 0, tote: 0, commission: 0, role: 'bettor', closedLimit: null };
    state.people.push(np);
    if (inp) inp.value = '';
    save(); render();
    if (sel) sel.value = np.id;
    syncPersonField('entry');
    entryNewPersonShow(false);
    parseBoard();
  }
  $('entryNewPersonOk').addEventListener('click', confirmEntryNewPerson);
  $('entryNewPersonCancel').addEventListener('click', cancelEntryNewPerson);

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
  $('entryPerson').addEventListener('change', function () { syncPersonField('entry'); });

  /* ---------- paste (v2.14, Pho Dec 9: Paste + Share + Print, same as
     2D Agent Offline v1.0.17 / Football Ledger v2.64) ----------
     The APK's WebView never grants navigator.clipboard.readText(), so a
     JS Paste always failed there (web only). Order: (a) native bridge
     DeviceBridge.getClipboardText, (b) navigator.clipboard.readText(),
     (c) long-press hint. Read ONLY on Paste tap — opening the board,
     typing, or saving must NEVER pull clipboard text on its own, and
     nothing auto-inserts (Pho: "တန်းထည့်တော့ ဘာဖြစ်ဖြစ် Paste မချလဲ
     ဝင်နေတာပဲ"). A bridge string (even "") is authoritative — an empty
     clipboard pastes nothing and does NOT fall through to readText;
     only a missing/throwing bridge falls through. (Pho's Dec 9 order
     to add Paste here SUPERSEDES the Oct 25 "long-press paste only, no
     paste button" rule for this app.) */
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
    // Web path: navigator.clipboard.readText() (asks permission in Chrome).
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
    var ss = $('scanStatus'); if (ss) { ss.textContent = ''; ss.style.display = 'none'; }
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

  /* ---------- photo scan intake (Pho Oct 22) ----------
     Offline scan is a stub (no engine): picking a photo only shows the
     not-available message. scanCleanup is kept for the online apps'
     shared code shape; it is not called by the offline stub.
     Cleanup never invents an amount: bare numbers are grouped into one
     list line WITHOUT a price; totals/symbol-only lines are dropped. */
  function scanCleanup(text) {
    var out = [], bareRun = [];
    function flushBare() {
      if (bareRun.length) { out.push(bareRun.join(',')); bareRun = []; }
    }
    String(text || '').split(/\r?\n/).forEach(function (ln) {
      var t = ln.trim();
      if (!/[0-9\u1040-\u1049]/.test(t)) return; // no digits: drop
      // Strip a leading Latin name word (not a lone R/r marker).
      var lead = t.match(/^[A-Za-z]+(?=\s)/);
      if (lead && lead[0] !== 'R' && lead[0] !== 'r') t = t.slice(lead[0].length).trim();
      // Strip a trailing lone R/r (noise; a real split has an amount after R).
      t = t.replace(/\s+[Rr]$/, '');
      // Keep only digits, Burmese, and the parser's own separators/markers.
      var norm = t.replace(/[^0-9\u1000-\u109F=.,\/\-Rr@(){}~:* ]/g, '').replace(/\s+/g, ' ').trim();
      if (!norm) return;
      // 3 digits with trailing dot/dash: bare number, as before.
      var tb = norm.match(/^([0-9\u1040-\u1049]{3})[-.]$/);
      if (tb) { bareRun.push(tb[1]); return; }
      // Digits (and spaces) only: one group -> bare (3) or total (drop);
      // several groups -> a spaced single/list: emit, parser decides.
      if (/^[0-9\u1040-\u1049\s]+$/.test(norm)) {
        var parts = norm.split(' ');
        if (parts.length === 1) {
          if (parts[0].length === 3) { bareRun.push(parts[0]); return; }
          return;
        }
      } else {
        // Single number + dash + amount: dash was the old scan's '='.
        var dm = norm.match(/^([0-9\u1040-\u1049]{3})\s*-\s*([0-9\u1040-\u1049]{3,})$/);
        if (dm) { flushBare(); out.push(dm[1] + '=' + dm[2]); return; }
      }
      flushBare();
      out.push(norm); // parser decides green/red on the board
    });
    flushBare();
    return out.length ? out.join('\n') + '\n' : '';
  }
  window.ScanClean = scanCleanup;

  // Real Scan (Dec 14 2026) replaces the Nov 1 offline stub below.
/* ===== 📷 Scan (Dec 14 2026, offline trio): photo -> POST /scan -> lines
   fill the board EDITABLE + preview + written-total cross-check.
   NEVER auto-save: user edits, then taps Save/သိမ်းမည် himself.
   Scan is the ONLY network use in this offline app. ===== */
(function () {
  var SCAN_APP = '3d';
  function scanSay(msg) {
    // ONE status only (Pho Dec 14: warning + 'Scan လုပ်နေတယ်' showed
    // twice). scanStatus and entryStatus sit next to each other, so
    // mirroring msg into both printed every Scan message twice.
    // entryStatus is only a fallback for stale HTML with no scanStatus.
    var el = document.getElementById('scanStatus');
    if (el) { el.textContent = msg; el.style.display = msg ? 'block' : 'none'; return; }
    var es = document.getElementById('entryStatus'); if (es) es.textContent = msg;
  }
  function scanOffline() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  var OFFLINE_MSG = '📴 အင်တာနက် မရှိပါ — Scan က internet ရှိမှ ရမယ်။ ကျန်တာ offline အတိုင်း သုံးလို့ရတယ်။';
  function hideScanChoice() { var c = document.getElementById('scanChoice'); if (c) c.style.display = 'none'; }
  on('scanBtn', 'click', function () {
    if (scanOffline()) { scanSay(OFFLINE_MSG); return; }
    var c = document.getElementById('scanChoice');
    if (!c) { var sf0 = document.getElementById('scanFile'); if (sf0) sf0.click(); return; }
    var open = c.style.display !== 'flex';
    c.style.display = open ? 'flex' : 'none';
  });
  on('scanCamBtn', 'click', function () { hideScanChoice(); openScanCam(); });
  on('scanPhotoBtn', 'click', function () { hideScanChoice(); var sf = document.getElementById('scanFile'); if (sf) sf.click(); });
  on('scanChoiceClose', 'click', hideScanChoice);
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
    if (scanOffline()) { scanSay(OFFLINE_MSG); return; }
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
      if (b) scanHandleFile(b, true); else scanCamFallback('❌ ပုံရိုက်မရပါ — ပြန်ကြိုးစားပါ');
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

  // Low-memory compress (Dec 14): scaled decode FIRST so a full-size
  // camera photo is never held in RAM (that crashed low-memory phones).
  // Chain: createImageBitmap resizeWidth 1280 -> plain bitmap -> Image.
  // Canvas max 1280, JPEG q0.8 via toBlob. On ANY failure reject
  // 'scan-too-large' — the original full file is NEVER sent as fallback.
  function scanShrinkBlob(file) {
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
  function scanCompress(file, preShrunk) {
    // toBlob + FileReader preferred; rejects 'scan-too-large' on any
    // failure — the original full file is NEVER base64'd as fallback.
    return (preShrunk ? Promise.resolve(file) : scanShrinkBlob(file)).then(function (blob) {
      return new Promise(function (resolve, reject) {
        var fr = new FileReader();
        fr.onload = function () {
          var s = String(fr.result || '');
          var i = s.indexOf(',');
          resolve({ b64: (i >= 0 ? s.slice(i + 1) : s), blob: blob });
        };
        fr.onerror = function () { reject(new Error('scan-too-large')); };
        fr.readAsDataURL(blob);
      });
    });
  }
  function scanNum(v) {
    if (v == null || v === '') return null;
    var map = {'၀':'0','၁':'1','၂':'2','၃':'3','၄':'4','၅':'5','၆':'6','၇':'7','၈':'8','၉':'9'};
    var s = String(v).replace(/[၀-၉]/g, function (c) { return map[c]; }).replace(/[^0-9.]/g, '');
    var n = Number(s); return isFinite(n) ? n : null;
  }
  function scanFmt(n) { var s = String(Math.round(Number(n) || 0)); var out = ''; while (s.length > 3) { out = ',' + s.slice(-3) + out; s = s.slice(0, -3); } return s + out; }
  function scanParsedTotal(lines) {
    var count = 0, total = 0, bad = 0;
    lines.forEach(function (ln) {
      var r = null;
      try { r = parseLine(ln); } catch (e) { r = null; }
      if (!r || !r.ok) { bad++; return; }
      count += r.count || 0; total += r.total || 0;
    });
    return { count: count, total: total, bad: bad };
  }
  function scanApplyResult(data, photoBlob) {
    var lines = [];
    if (data && Array.isArray(data.lines)) lines = data.lines.map(function (x) { return String(x).trim(); }).filter(Boolean);
    else if (data && typeof data.text === 'string') lines = data.text.split(/\r?\n/).map(function (x) { return x.trim(); }).filter(Boolean);
    if (!lines.length) { scanSay('⚠️ Scan မှာ လိုင်း မတွေ့ပါ — ပုံ ပြန်ရိုက်ကြည့်ပါ'); return false; }
    var ta = document.getElementById('board');
    if (!ta) return false;
    ta.value = (ta.value && ta.value.trim() ? ta.value.replace(/\n*$/, '\n') : '') + lines.join('\n');
    parseBoard();
    var chk = scanParsedTotal(lines);
    var written = scanNum(data.written_total);
    var msg = '📷 Scan ပြီးပြီ — ' + chk.count + ' ကွက် · ' + scanFmt(chk.total) + ' ကျပ်။ စစ်ပြီး ပြင်လို့ရတယ်၊ သိမ်းဖို့ Save ကိုယ်တိုင် နှိပ်ပါ။';
    if (written != null) {
      msg += (Math.round(written) === Math.round(chk.total))
        ? ' ✅ ဘောက်ချာစုစုပေါင်း ' + scanFmt(written) + ' နဲ့ ကိုက်တယ်။'
        : ' ⚠️ ဘောက်ချာစုစုပေါင်း ' + scanFmt(written) + ' နဲ့ မကိုက်ပါ (Scan ' + scanFmt(chk.total) + ') — သေချာ စစ်ပါ။';
    }
    if (data.uncertain && data.uncertain.length) msg += ' ⚠️ မသေချာ: ' + data.uncertain.join(', ');
    msg = '⚠️ မူရင်းနဲ့စစ်ပြီးမှ Save ပါ။ '+msg;
    if (chk.bad) msg += ' ❌ ' + chk.bad + ' လိုင်း မဝင်ပါ — ပြင်ပါ။';
    scanSay(msg);
    if (photoBlob && typeof showScanPhoto === 'function') showScanPhoto(photoBlob);
    return true;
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

  function scanHandleFile(file, preShrunk) {
    if (!file) return Promise.resolve(false);
    if (scanOffline()) { scanSay(OFFLINE_MSG); return Promise.resolve(false); }
    scanSay('📷 Scan လုပ်နေတယ်… ခဏ စောင့်ပါ');
    var photoBlob = null;
    return scanCompress(file, preShrunk).then(function (c) {
      photoBlob = c.blob;
      return scanSpdMaybeShrink(c.blob).then(function (b) {
        return scanSpdPost(b, SCAN_APP, {}, function () { scanSay('⏳ လိုင်းနှေးနေတယ် — ပြန်ကြိုးစားနေတယ်…'); });
      });
    }).then(function (data) { return scanApplyResult(data, photoBlob); })
    .catch(function (e) {
      scanSay((e && e.scanMsg) ? e.scanMsg : (e && e.message === 'scan-too-large')
        ? '❌ ပုံကြီးလွန်းတယ် — Photo ကနေ ရွေးပါ'
        : scanOffline() ? OFFLINE_MSG : '❌ Scan မရပါ — internet စစ်ပြီး ပြန်ကြိုးစားပါ');
      return false;
    });
  }
  function onScanFileChange() { var f = this.files && this.files[0]; this.value = ''; scanHandleFile(f); }
  on('scanFile', 'change', onScanFileChange);
  on('scanCam', 'change', onScanFileChange);
  window.scanApplyResult = scanApplyResult; // harness + console
  window.scanHandleFile = scanHandleFile;
})();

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
    s.closed = !s.closed; save(); renderCloseToggle(); render();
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

  // v2.22 (Pho Dec 9 21:48): #saveBtn IS the top header button now (right of
  // the keyboard toggle) — the bottom button was deleted; the id was kept so
  // every reference below still works unchanged.
  $('saveBtn').addEventListener('click', function () {
    hideExcl();
    if (winLocked()) { $('entryStatus').textContent = lockPrefix() + ' — ထိုး မရတော့ပါ'; return; }
    var pid = $('entryPerson').value;
    if (!pid || pid === '__new__') return;
    var valid = lastParse.filter(function (r) { return r.ok; });
    if (!valid.length) return;
    var s = sess();
    var newItems = [];
    valid.forEach(function (r) { r.items.forEach(function (it) { newItems.push(it); }); });
    var badC = closedViolation(pid, newItems, null);
    if (badC) { showExcl(badC); return; }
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
          formula: r.formula, isFormula: r.kind !== 'single'
        };
        state.records.push(rec);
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
    if (v > 0) { sess().limit = v; save(); }
    $('limitModal').classList.add('hidden');
    render();
  });

  /* ---------- winning ---------- */
  $('winBtn').addEventListener('click', function () {
    var v = normNum($('winInput').value.trim());
    if (!/^\d{3}$/.test(v)) { $('winStatus').textContent = 'ဂဏန်း ၃ လုံး ထည့်ပါ'; return; }
    sess().winning = v; save();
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
    state.people.forEach(function (p) {
      var d = byPerson[p.id];
      if (!d) return;
      var pay = d.win * p.payout + d.tote * (p.tote || 0);
      // bettors PLUS / akan MINUS (Pho hand-verified Oct 23: NN 104,100 @25% + tote 6,000x10 = -18,075)
      var net = p.role === 'akan'
        ? -d.bet * (1 - p.commission / 100) + pay
        : d.bet * (1 - p.commission / 100) - pay;
      T.bet += d.bet; T.win += d.win; T.tote += d.tote;
      T.net += net;
      var nc = net < 0 ? 'neg' : (net > 0 ? 'pos' : '');
      rows += '<tr><td>' + (p.role === 'akan' ? '<span class="tag">အကန်</span> ' : '') + esc(p.name) + '</td><td>' + fmt(d.bet) + '</td><td>' + fmt(d.win) +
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

  /* ---------- vouchers ---------- */
  /* ---------- voucher copy (Pho Oct 31): Copy on a NO row copies that NO batch ---------- */
  var vcopyTexts = {};
  /* v2.50 (Pho Dec 22 18:26): voucher Copy lines in equals form —
     '253.3000' copies as '253=3000', NOT '253.3000 3,000' (the trailing
     duplicated line total confused other bookies when pasted). No
     (count), no thousands comma in the amount. The candidate line is
     only used if parser v39 re-parses it to EXACTLY the saved records
     (same numbers, same per-kwet amounts, same order, duplicates
     kept); otherwise the line as entered is copied without the old
     trailing total (reverse/split/ဒဲ့ forms, where '=' would change
     the meaning), and if even that does not re-parse (bare inherited
     line, blank formula) it expands to one 'number=amount' per record.
     Share text reuses vcopyTexts, so it inherits this. v2.51: the
     Share receipt image shows the same equals line ONCE per entered
     line (no formula label + expanded number/amount duplicate rows);
     Print keeps its grid rows unchanged. */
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
  var voucherNavPid = null, voucherNavSess = null; // v2.49 per-person file list, no dropdown

  /* ---------- voucher share / print (v2.14, Pho Dec 9: same as
     2D Agent Offline v1.0.17 / Football Ledger v2.64) ----------
     Share sends a receipt PNG of ONE NO batch (canvas, white bg, black
     text, bordered — same numbers/amounts/Total as the voucher text).
     3D voucher groups are expanded to per-number rows in pair order
     (the stored record order), group by group, exactly like the
     on-screen voucher expansion. Fallback chain: image share ->
     text share -> copy fallback. A cancelled share sheet returns
     without falling through. Print builds the print-only receipt
     into #printArea and calls window.print() — the system print
     dialog, the path Pho already confirmed prints to the small
     thermal printer. No shell: the receipt is built first, then
     window.print() runs. */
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
    // Level 1: per-person file cards (2D sample, Pho Dec 22) — only
    // people with records this session, akan orange at very bottom.
    var cur = voucherNavPid ? person(voucherNavPid) : null;
    var curRecs = cur ? recsAll.filter(function (r) { return r.personId === cur.id; }) : [];
    if (!cur || !curRecs.length) {
      voucherNavPid = null;
      var files = sortedPeople().map(function (p) {
        var rs = recsAll.filter(function (r) { return r.personId === p.id; });
        if (!rs.length) return '';
        var nos = {}; rs.forEach(function (r) { nos[r.batchNo] = 1; });
        var total = rs.reduce(function (a, r) { return a + r.amount; }, 0);
        var pct = Number(p.commission) || 0;
        var comm = Math.round(total * pct / 100);
        return '<button type="button" class="vfile" data-vpid="' + esc(p.id) + '">' +
          '<span class="vfile-head"><span class="vfile-name' + (p.role === 'akan' ? ' akan' : '') + '">' + esc(p.name) + (p.role === 'akan' ? ' (အကန်)' : '') + '</span>' +
          '<span class="vfile-count">ဘောက်ချာ ' + Object.keys(nos).length + ' စောင်</span></span>' +
          '<span class="vfile-nums">' +
          '<span><small>တက်ငွေ</small><b>' + fmt(total) + '</b></span>' +
          '<span><small>ကော် ' + pct + '%</small><b>' + fmt(comm) + '</b></span>' +
          '<span><small>ကျန်ငွေ</small><b>' + fmt(total - comm) + '</b></span></span></button>';
      }).join('');
      box.innerHTML = files || '<div class="empty">စာရင်း မရှိသေး</div>';
      box.querySelectorAll('.vfile').forEach(function (btn) {
        btn.addEventListener('click', function () { voucherNavPid = btn.getAttribute('data-vpid'); renderVoucher(); });
      });
      return;
    }
    // Level 2: this person's file — name card, NO batches, Copy pill,
    // ဂဏန်း/ပမာဏ grid, Total row Share/Print (2D sample).
    var vtset = toteSetOf(s);
    var recs = curRecs;
    var bmap = {};
    recs.forEach(function (r) { (bmap[r.batchNo] = bmap[r.batchNo] || []).push(r); });
    var batches = [];
    Object.keys(bmap).map(Number).sort(function (a, b) { return a - b; }).forEach(function (bn) {
      var rows = bmap[bn];
      var lines = [], seen = {};
      rows.forEach(function (r) {
        if (!seen[r.lineId]) { seen[r.lineId] = []; lines.push(seen[r.lineId]); }
        seen[r.lineId].push(r);
      });
      batches.push({ no: bn, lines: lines });
    });
    var html = '<button type="button" class="vback" id="voucherBack">‹ ' + esc(cur.name) + ' ဘောက်ချာများ</button>' +
      '<div class="vperson' + (cur.role === 'akan' ? ' akan' : '') + '">' + esc(cur.name) + (cur.role === 'akan' ? ' (အကန်)' : '') + '</div>';
    batches.forEach(function (b) {
      var key = cur.id + ':' + b.no;
      var body = '<thead><tr><th>ဂဏန်း</th><th>ပမာဏ</th></tr></thead><tbody>', total = 0, tlines = [];
      b.lines.forEach(function (lineRecs, li) {
        var lt = lineRecs.reduce(function (a, r) { return a + r.amount; }, 0);
        total += lt;
        var multi = lineRecs[0].isFormula || lineRecs.length > 1;
        var label = esc(lineRecs[0].formula);
        var amt = (multi ? '(' + lineRecs.length + ') ' : '') + fmt(lt);
        tlines.push(voucherCopyLine(lineRecs)); // v2.50 equals form, no (count)/total duplicate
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
      body += '<tr class="vtot"><td><span class="vbtns vbtns-total"><button class="vbtn vshare" data-no="' + key + '" aria-label="မျှဝေမည်" title="မျှဝေမည်">📤</button><button class="vbtn vprint" data-no="' + key + '" aria-label="ပုံနှိပ်မည်" title="ပုံနှိပ်မည်">🖨️</button></span></td><td class="amt">Total ' + fmt(total) + '</td></tr></tbody>';
      vcopyTexts[key] = cur.name + '\n' + (s.date || '') + '\nNO ' + b.no + '\n' + tlines.join('\n') + '\nTotal ' + fmt(total);
      vshareModels[key] = {
        person: cur.name, date: s.date || '', no: b.no, total: fmt(total),
        // v2.51 Share image: equals form once per line (tlines), no
        // duplicate formula label + expanded number/amount rows.
        groups: b.lines.map(function (lineRecs, li) {
          return { label: '', rows: tlines[li].split('\n').map(function (t) { return { num: t, amt: '' }; }) };
        }),
        // Print keeps its old grid (label + number/amount rows).
        printGroups: b.lines.map(function (lineRecs) {
          var lb = lineRecs[0].formula;
          if (lineRecs[0].isFormula || lineRecs.length > 1) lb += ' (' + lineRecs.length + ')';
          return { label: lb, rows: lineRecs.map(function (r) { return { num: r.number, amt: fmt(r.amount) }; }) };
        })
      };
      html += '<div class="vbatch"><div class="vhead"><span>NO ' + b.no + '</span><button class="vbtn vcopy vcopy-head" data-no="' + key + '" aria-label="Copy" title="Copy">Copy</button></div>' +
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
    var badL = closedViolation(recs[0].personId, r.items, menuLineId);
    if (badL) { $('lmHint').textContent = 'ပိတ်ဂဏန်း ' + (badL.all || [badL.n]).join('/') + exclTag(badL); return; }
    var first = recs[0];
    var idx = state.records.indexOf(first);
    state.records = state.records.filter(function (x) { return x.lineId !== menuLineId; });
    var newLineId = uid();
    var newRecs = r.items.map(function (it) {
      return {
        id: uid(), sessionId: first.sessionId, personId: first.personId,
        batchNo: first.batchNo, lineId: newLineId, number: it.number,
        amount: it.amount, formula: r.formula, isFormula: r.kind !== 'single'
      };
    });
    // Splice back at the same position so voucher line order never moves.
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
    p.name = name; p.role = $('pmRole').value; p.payout = payout; p.tote = tote;
    p.commission = Number(normNum(commRaw));
    var pcv = $('pmClosed').value.trim();
    var cl = Number(normNum(pcv));
    p.closedLimit = (pcv === '' || isNaN(cl)) ? null : cl;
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
    $('entryStatus').textContent = 'ပိတ်ဂဏန်း ' + (bad.all || [bad.n]).join('/');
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
  /* ---------- over-limit ---------- */
  var overLines = '';
  function overRows() {
    // v2.20: fresh recompute every time — the deduct step must see the
    // CURRENT totals, never a stale list. After a deduct the rows are
    // gone, so a second send finds nothing (double-send guard).
    var s = sess();
    var totals = totalsByNumber();
    return Object.keys(totals)
      .filter(function (n) { return totals[n] > s.limit; })
      .sort(function (a, b) { return totals[b] - totals[a]; })
      .map(function (n) { return { n: n, excess: totals[n] - s.limit }; });
  }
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
    var rows = overRows();
    var s = sess();
    overLines = rows.map(function (r) { return r.n + '=' + r.excess; }).join('\n');
    $('overBtnRow').style.display = rows.length ? 'flex' : 'none';
    if (!rows.length) { $('overBox').innerHTML = '<div class="empty">မရှိသေး</div>'; hideOverConfirm(); return; }
    // v2.23 (Pho Dec 9 21:59: "စုစုပေါင်းမဖြုတ်လိုက်ဘူးတယ်မေ့တာကို") — the
    // စုစုပေါင်း column is GONE from the over table: number + excess only
    // ("စုစုပေါင်းမပြဘူးဖြုတ်မယ် ဂဏန်းငွေပဲပြမယ်", Pho Dec 9 21:27).
    var chunkHtml = renderOverChunks(rows);
    // v2.48 (Pho Dec 22): Copy per အစောင် beside Share; bottom whole-list
    // Copy removed in chunk mode (it copied ALL rows, not the sheet).
    $('overBtnRow').style.display = chunkHtml ? 'none' : 'flex';
    if (chunkHtml) { $('overBox').innerHTML = chunkHtml; bindChunkShares(); return; }
    $('overBox').innerHTML = overTableHtml(rows);
  }
  function copyOverRows(rows) {
    var lines = rows.map(function (r) { return r.n + '=' + r.excess; }).join('\n');
    if (!lines) return;
    var ta = $('overText');
    ta.value = lines;
    ta.style.display = 'block';
    ta.focus();
    ta.select();
    try { ta.setSelectionRange(0, ta.value.length); } catch (e) {}
    function done(ok) { $('overStatus').textContent = ok ? 'Copy ပြီး' : 'အပေါ်က စာကို ရွေး copy ပါ'; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(lines).then(function () { done(true); }, function () {
        try { done(document.execCommand('copy')); } catch (e) { done(false); }
      });
    } else {
      try { done(document.execCommand('copy')); } catch (e) { done(false); }
    }
  }
  $('overCopyBtn').addEventListener('click', function () { copyOverRows(overRows()); });
  // v2.20 (Pho Dec 9 21:15–21:23): send the over-limit list to the hedge
  // bookie, then confirm on THIS same over screen before the ledger
  // deducts (option B). Nothing is created until ✅ နှုတ်မယ် is tapped,
  // so a cancelled share can never leave a phantom hedge behind — and a
  // sent list can never be forgotten, because the bar stays until it is
  // answered. The shared text keeps the 3D `n=excess` lines the bookie
  // pastes back, with the bookie's name on top.
  function overShareText(bookieName, rows) {
    // v2.20 (Pho Dec 9 21:27): NO Total line — only number+money lines.
    // "စုစုပေါင်းမပြဘူး ဖြုတ်မယ် ဂဏန်းငွေပဲပြမယ်".
    // v2.24 (Pho Dec 9 22:03): NO bookie line either - it goes directly
    // to the bookie, don't add unnecessary things. Name + date + rows only.
    return bookieName + '\n' + fmtDate(sess().date) + '\n' +
      rows.map(function (r) { return r.n + '=' + r.excess; }).join('\n');
  }
  function overBookie() {
    var p = $('overBookie').value && person($('overBookie').value);
    return (p && p.role === 'akan') ? p : null;
  }
  function showOverConfirm() { $('overConfirmBar').style.display = 'block'; }
  function hideOverConfirm() { $('overConfirmBar').style.display = 'none'; }
  function bindChunkShares() {
    document.querySelectorAll('.overChunkCopy').forEach(function (b) {
      b.addEventListener('click', function () {
        var chunks = overChunks(overRows());
        if (!chunks) return;
        copyOverRows(chunks[Number(b.getAttribute('data-ci'))]);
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
    if (!rows.length) { $('overStatus').textContent = 'အကျွံ မရှိပါ'; return Promise.resolve('no-over'); }
    var p = overBookie();
    if (!p) { $('overStatus').textContent = '❌ ဒိုင် နာမည် ရွေးပါ'; return Promise.resolve('no-bookie'); }
    var res = shareTextBest(overShareText(p.name, rows), 'အကျွံ', btn);
    showOverConfirm();
    return res;
  }
  var overConfirmBusy = false;
  function confirmOverDeduct(btn) {
    if (overConfirmBusy) return Promise.resolve('busy');
    overConfirmBusy = true;
    if (btn) btn.disabled = true;
    try {
      var rows = overRows(); // fresh recompute — double-send guard
      if (overStaged) {
        var fresh = {};
        rows.forEach(function (r) { fresh[r.n] = r.excess; });
        rows = overStaged
          .filter(function (r) { return fresh[r.n] > 0; })
          .map(function (r) { return { n: r.n, excess: Math.min(r.excess, fresh[r.n]) }; });
        overStaged = null;
      }
      if (!rows.length) { hideOverConfirm(); $('overStatus').textContent = 'အကျွံ မရှိပါ'; return Promise.resolve('no-over'); }
      var p = overBookie();
      if (!p) { $('overStatus').textContent = '❌ ဒိုင် နာမည် ရွေးပါ'; return Promise.resolve('no-bookie'); }
      var s = sess();
      var batchNo = 1;
      sessRecords().forEach(function (r) {
        if (r.personId === p.id && r.batchNo >= batchNo) batchNo = r.batchNo + 1;
      });
      var total = 0;
      rows.forEach(function (r) {
        total += r.excess;
        state.records.push({
          id: uid(), sessionId: s.id, personId: p.id, batchNo: batchNo,
          lineId: uid(), number: r.n, amount: r.excess,
          // v2.24 (Pho Dec 9 22:02: "ဂဏန်းပြုတ်ကျန်ခဲ့ပြီ"): formula is the
          // number itself, mirroring a typed direct line — the voucher
          // line label is lineRecs[0].formula, so formula '' rendered
          // blank rows (amounts only). isFormula stays false.
          formula: r.n, isFormula: false
        });
      });
      save(); render();
      hideOverConfirm();
      $('overStatus').textContent = '✅ အထွက် သိမ်းပြီးပြီ — ' + p.name + ' ' + fmt(total);
      return Promise.resolve('saved');
    } finally {
      overConfirmBusy = false;
      if (btn) btn.disabled = false;
    }
  }
  function dismissOverConfirm() { hideOverConfirm(); }
  $('overShareBtn').addEventListener('click', function () { shareOver(this); });
  $('overBookie').addEventListener('change', function () { syncPersonField('over'); });
  $('overConfirmYes').addEventListener('click', function () { confirmOverDeduct(this); });
  $('overConfirmNo').addEventListener('click', function () { dismissOverConfirm(); });
  window.overRows = overRows; // harness + console
  window.renderPeople = renderPeople; // harness + console (v2.25: re-render tint check)
  window.overShareText = overShareText; // harness + console
  window.shareOver = shareOver; // harness + console
  window.confirmOverDeduct = confirmOverDeduct; // harness + console
  window.dismissOverConfirm = dismissOverConfirm; // harness + console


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
      if (kyiLimit > 0) { sess().limit = kyiLimit; save(); }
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
    location.reload();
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
    parseBoard();
  }

/* Board restore (Pho Dec 16): board/entry open -> Viber copy -> return.
   If Android killed the tab meanwhile, reopening lands back on the same
   board (same session + person + unsaved text) ready to Paste. Draft is
   kept ONLY while board/entry is open; leaving it, logout/reset, another
   account, another current session, or 12h expiry discards it. */
(function () {
  try {
    var KEY = 'boardRestore_3dOffline_v1', TTL = 12 * 60 * 60 * 1000;
    var restoring = false, restoreDone = false, cancelled = false, lastCore = '';
    function el(id) { return document.getElementById(id); }
    function hash(s) { s = String(s || ''); var h = 5381; for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0; return h.toString(36); }
    function owner() { try { return hash('local'); } catch (e) { return ''; } }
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
          syncPersonField('entry');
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
