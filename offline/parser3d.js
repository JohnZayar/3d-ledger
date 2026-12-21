/* 3D formula parser — implements ONLY the confirmed canon (Pho, Oct 22, 2026).
 * Parser v39 (audit, Dec 21): (1) dot separator + jammed amount —
 * '456.7891000' = 456,789 @1000 (2 / 2,000), same as the comma form;
 * the dot-amount branch was stealing it as 456 @7,891,000. A tail of
 * 7+ digits after the dot is member + jammed 4+-digit amount (the
 * v35 jammed rule); a shorter tail stays dot-amount ('740.1000',
 * '123.456500' @456,500 unchanged). Jammed list split likewise:
 * '456.7891000r500' = list split 12 / 7,000, not 456 @7,891,000.
 * (2) A bare comma-grouped amount alone ('1,234,500', '1,000,500')
 * is RED — it was inventing a number (123 @4,500 / 100 @500) via
 * the single-jammed branch. Comma-grouped amount after a number
 * stays ('123=1,234,500' @1,234,500).
 * Parser v38 (Pho, Dec 18): money is 50-steps, minimum 50 —
 * 50/100/150/200/250/300/350/400/450/500...; 67 is not money, 567 is
 * not money. ANY amount position (straight =, r/R/@/အာ/star, split
 * both sides, formula, jammed, bracket, dae/kyan, range) carrying an
 * amount < 50 or not a multiple of 50 makes the WHOLE line red —
 * enforced once in finishItems so no branch can guess past it.
 * '345.67r1000' (was green 6 / 5,067, 67 stolen as straight kyat)
 * and '345.6r1000' are red; '123=67' / '123=567' / '123=40' red.
 * Member-vs-money canon unchanged: '123456=1000' = 123+456 @1000
 * (Pho confirmed), '188=117r2000' 117 is a number, '436-567r200'
 * 567 is a member. Display stays verbatim.
 * Parser v37 (Pho, Dec 17): four supplied forms, all previously red or
 * green-but-wrong. (1) Chained '=' member + reverse tail:
 * '188=117r2000' = 188/818/881/117/171/711, 6 / 12,000 (was 3 / 4,117 —
 * 117 stolen as a straight amount; a 3-digit non-multiple-of-50 after
 * '=' before r/R/@/အာ is a MEMBER, same money rule as v36; explicit
 * ကျန် split amounts unchanged). (2) '* = ** = R' (Pho's words,
 * reversing the Oct 22 separator-only rule for the amount position):
 * '200*1000' and '200**1000' = 200/020/002, 3 / 3,000 (was straight
 * 1 / 1,000); '200*500' = 3 / 1,500. '*' between members stays a
 * separator ('123*456=500' list, '123*456r1000' listperm,
 * '123*500r100' listperm over 123+500 unchanged); only '*'/'**'
 * immediately before the FINAL amount reads as R. (3) Extra ', .'
 * tolerated: '123=234=475=,2000,r,5000' = 18 / 81,000 split, same as
 * without the extras; stray ', .' around '=' / r / amounts and
 * doubled/mixed separator runs between members read as one separator
 * ('188..117r2000' listperm 6 / 12,000, was split 3 / 4,117), while
 * the ellipsis amount tail stays ('963.963...500' list @500) and
 * slash members are untouched ('123,/23=500'). (4) Comma-grouped
 * amounts: '117 r 50,000' = 3 / 150,000; proper thousands grouping
 * only ('50,00' / '5,0000' stay red), and a 3-digit first group after
 * a member separator stays members ('123,456=500' list unchanged).
 * Display stays verbatim; only the parse copy is normalized.
 * Parser v36 (Pho, Dec 14): duplicates NEVER merge — every written
 * member expands independently and overlaps are kept
 * ('963.658.963.651R5500' = 24 / 132,000, was 18 / 99,000 with the
 * second 963 dropped). Member union + permutation tail + triple-string
 * reverse no longer dedupe; split branches no longer steal a 3-digit
 * non-money tail (110/120/963... are numbers, never money — Pho's
 * multiple-of-50 rule) as a straight amount. Distinct perms within
 * ONE number (112 -> 3) and Rule B adjacent same-set grouping in
 * split pricing are canon and unchanged.
 * Parser v35 (Pho, Dec 14): separator rewrite — between numbers any
 * of , . ~ _ / * ' " - • ` ´ ; between number and amount space = - /
 * ( ) { } [ ] any. New here: ' " • ` ´ between numbers, [ ] amount
 * brackets (straight + split), stray ) } ] amount separator.
 * Display stays verbatim; only the parse copy is normalized.
 * Parser v34 (Pho, Dec 14): hyphen amount writing — slips write
 * '352-11000' (number-amount, already parsed) and '436-500r200'
 * (straight 500 + reverse 200, 6 numbers / 1,500). The single-number
 * hyphen split is new: before, '436-500r200' misread as listperm over
 * 436+500 @200 (9 / 1,800). Exactly ONE hyphen only — hyphen lists
 * keep their canon ('790-321-657-700' red, '377-213-684-500r100'
 * listperm). '957 500' space form already parsed, re-verified.
 * Parser v33 (Pho, Dec 14): amount tail after a separator — a 4+-digit
 * amount after a separator is the amount, split tail included
 * ('377.213.684.3000r1000' = 15, 21,000; dot+space split likewise
 * '377.213.684. 3000r1000'). A 3-digit tail is still a member, so
 * '123.456.500' and '576.879.009.756.400' stay invalid (Nov 28 canon).
 * Parser v32 (Pho, Nov 28): separator before the reverse marker is the same
 * reverse — '245.790.657.r1000', '546,r1500', '789-097-654-r4500' now parse
 * (the member loop treats a reverse tail after a separator as the tail,
 * instead of trying to read 'r1000' as another member and failing).
 * v32b: amount tail after a separator — a space and/or '=' after the
 * separator marks the amount ('576.879.009.756. 400', '456.667,879,=400',
 * '576-800-865-790- 700', '790-321-657-=700'); a bare number after a
 * separator (no space, no '=') is still a member, so '123.456.500'
 * stays invalid.
 * Parser v31 (Pho, Nov 22): red-lines fix — the multi-number split
 * branches stole single-number r-splits with 4+-digit amounts
 * ('671 10000r2000' read 100 as a 2nd number, amount '00' -> red),
 * so the single-number split now runs BEFORE them; it also tolerates
 * a stray '/' or '.' between number and amount ('414/ 10000r1000',
 * '670 .10000r2000'); the split branches accept '/' or '.' before
 * the first amount ('413 885 000 113 /10000r1000' -> 13, 49000).
 * Parser v30 (Pho, Nov 1): range-as-series + bare-dae —
 * '220မှ229ထိ=100' IS 22နောက်စီးရီး, '022မှ922ထိ=100' IS
 * 22ထိပ်စီးရီး (10 each; ends must differ in one digit
 * 0<->9, else red); bare-dae = straight ('257ဒဲ့1500',
 * list + dae + amount); dae+ar split untouched.
 * Parser v29 (Pho, Nov 1): stray-character tolerance —
 * '_' -> space, '.' removed only next to '=' ('137.=' ->
 * '137='); list dots untouched; display stays verbatim.
 * Parser v28 (Pho, Nov 1): single-number spaced split —
 * '104=500 R 200' / '104 500r200' / '104 500 R 200' parse as
 * straight @A + 5 perms @B (6), never listperm 9; placed
 * before the member loop so no earlier branch is stolen.
 * Parser v27 (Pho, Oct 25): trailing {-...} exclusion — numbers
 * listed after the amount in braces are removed from the expansion:
 * "5ထိပ်5500{-500}" (99 numbers), "5ပွင့် 6500{-447/474/744}"
 * (97 numbers); separators '/' ',' or space; non-members ignored;
 * excluding everything (or a malformed list) is invalid.
 * Parser v26 (Pho, Oct 25): bare ဘရိတ် REMOVED — bare ဘရိတ် does
 * not exist ('အလွတ်ဘရိတ်မရှိဖျက်'); digit + ဘရိတ် ONLY
 * (1ဘရိတ်…9ဘရိတ်, 0/10ဘရိတ်; digit + ပွင့် likewise).
 * Parser v25 (Pho, Oct 25): digit + ဘရိတ် = numbers whose digits
 * sum to a number ending in that digit (sum mod 10) — every form
 * is 100 numbers; 10ဘရိတ် = 0ဘရိတ် (sums 0/10/20); bare ဘရိတ်
 * = 1ဘရိတ် (sums 1/11/21) — SUPERSEDED by v26 (bare removed).
 * Parser v24 (Pho, Oct 25): ဘရိတ် = ပွင့် = numbers whose digits
 * sum to 1, 11, or 21 (3 + 69 + 28 = 100 numbers).
 * Parser v23 (Pho, Oct 25): digit + အပါ = all 3-digit numbers
 * containing that digit (271 numbers, triples included: 1အပါ
 * includes 111).
 * Parser v22 (Pho, Oct 25): အခွ = XYX split pair (first = last,
 * middle different, triples excluded) — 010-090, 101-191, ...,
 * 909-989 = 90 numbers.
 * Parser v21 (Pho, Oct 25): ရာပြည့် = 100..900 (9 numbers, 000 NOT
 * included — distinct from the ထွိုင် triples set).
 * Parser v20 (Pho, Oct 25): '=' as the amount separator after
 * space-joined subjects — "325.625 963=500" (was invalid: the member
 * loop breaks at the space, and no subjects branch took '=').
 * Parser v19 (Pho, Oct 24): parenthesized / braced amounts — "123.456(500)",
 * "123.456{500}", "345,769 543-211(150r100)" (bettors write amounts in
 * brackets; plain 123.456.500 with no amount is NOT their writing).
 * Parser v18 (Pho, Oct 24, item 4): mixed-separator subjects + space
 * amount (+ R split) — "304. 863 346 1000 R 250" and siblings.
 * Parser v17 (Pho, Oct 24): ':' and '/' join the list-separator set
 * (slash-lists only when NOT an any-digit form, which matchMember takes
 * first; '/' is deliberately NOT in the chained-= follow set, so the
 * =A/B slash-split tail keeps working; separator runs are same-char
 * only, so a mixed run like ',/' still splits members instead of
 * triggering the ellipsis tail rule); ရှေ့ (=ထိပ်) and လယ် (=အလယ်)
 * are aliases in the series + positional branches.
 *
 * Pure function:
 *   parseLine(line) -> { ok, items: [{number, amount}], formula, count, total, kind }
 *   - number: 3-char string, leading zeros kept ("023")
 *   - amount: per-ကွက် (every expanded number gets the full amount)
 *   - formula: the line verbatim as typed (for voucher display)
 *   - kind: 'single' | 'perm' | 'series' | 'triples' | null
 *
 * Canon:
 *   123=500 / 123-500 / 123 500        single
 *   123@500 (also R r * အာ)            all distinct permutations
 *   /23, 2/3, 23/  + amount            slash = any digit 0-9 in that spot (10)
 *   /// + amount                       the ten triples 000,111,...,999
 * Burmese digits in the input are normalized before parsing.
 * Anything else is invalid — never guessed.
 */
(function (global) {
  'use strict';

  var BURMESE = {
    '၀': '0', '၁': '1', '၂': '2', '၃': '3', '၄': '4',
    '၅': '5', '၆': '6', '၇': '7', '၈': '8', '၉': '9'
  };

  function normalizeDigits(s) {
    return String(s).replace(/[၀-၉]/g, function (c) { return BURMESE[c]; });
  }

  // Distinct permutations of 3 digits, first-occurrence order.
  function perms3(a, b, c) {
    var src = [a, b, c];
    var order = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
    var seen = {}, out = [];
    for (var i = 0; i < order.length; i++) {
      var o = order[i];
      var s = src[o[0]] + src[o[1]] + src[o[2]];
      if (!seen[s]) { seen[s] = 1; out.push(s); }
    }
    return out;
  }

  // Rule B split builder (Pho, Oct 24): consecutive numbers sharing one
  // digit-set form ONE group - straights are the listed members, kyan is the
  // set's remaining perms. A different number in between BREAKS the group:
  // each lone number then carries its own family (its other perms at the
  // second price, cross-listed perms and duplicates kept).
  // 236-263 -> 2 + 4 | 356-563-365 -> 3 + 3 | 895-632-958 -> 3 + 15.
  function splitItems(orderedNums, sAmt, oAmt) {
    var straights = [], kyans = [];
    function keyOf(n) { return n.split('').sort().join(''); }
    var i = 0;
    while (i < orderedNums.length) {
      var key = keyOf(orderedNums[i]), group = [];
      while (i < orderedNums.length && keyOf(orderedNums[i]) === key) { group.push(orderedNums[i]); i++; }
      var listed = {};
      group.forEach(function (n) { listed[n] = 1; straights.push({ number: n, amount: sAmt }); });
      perms3(group[0][0], group[0][1], group[0][2]).forEach(function (pn) {
        if (!listed[pn]) kyans.push({ number: pn, amount: oAmt });
      });
    }
    return { straights: straights, kyans: kyans };
  }

  function finish(numbers, amount, formula, kind) {
    var items = numbers.map(function (n) { return { number: n, amount: amount }; });
    return finishItems(items, formula, kind);
  }

  function finishItems(items, formula, kind) {
    // Parser v38 (Pho, Dec 18): money minimum 50, 50-steps only.
    // Every item amount in every branch passes here; an invalid
    // amount (67, 567, 40, 6...) reddens the whole line.
    for (var fi = 0; fi < items.length; fi++) {
      var fa = items[fi].amount;
      if (!(fa >= 50) || fa % 50 !== 0) return invalid(formula);
    }
    var total = items.reduce(function (a, it) { return a + it.amount; }, 0);
    return {
      ok: true, items: items, formula: formula,
      count: items.length, total: total, kind: kind
    };
  }

  function invalid(formula) {
    return { ok: false, items: [], formula: formula, count: 0, total: 0, kind: null };
  }

  function parseLine(line) {
    var raw = (line == null ? '' : String(line)).trim();
    if (!raw) return invalid(raw);
    var s = normalizeDigits(raw);
    // Stray-character tolerance (Pho, Nov 1): see header v29.
    s = s.replace(/_/g, ' ').replace(/\.=/g, '=').replace(/=\./g, '=');
    // Separator rewrite (Pho, Dec 14, v35): ' " • ` ´ between numbers
    // read as ','; [ ] amount brackets read as ( ); a stray ) } ]
    // between one number and its amount reads as '='.
    s = s.replace(/['"•`´]/g, ',').replace(/\[/g, '(').replace(/\]/g, ')');
    s = s.replace(/^(\d{3})[)}](\d)/, '$1=$2');

    // Parser v39: a bare comma-grouped amount alone is not a bet —
    // no number was written, so never invent one ('1,234,500' was
    // 123 @4,500, '1,000,500' was 100 @500). Red whole line.
    if (/^\d{1,3}(,\d{3})+$/.test(s)) return invalid(raw);

    // --- Parser v37 normalization (Pho, Dec 17) ---
    // (4) Comma-grouped amounts: '117 r 50,000', '123=100,000r50,000',
    // '200*1,000'. Proper thousands grouping only — the lookaheads keep
    // '50,00' / '5,0000' / '50,000,00' unconverted (they stay red).
    // A 3-digit first group right after a member separator is members,
    // not an amount ('123,456=500', '123.234,567r500' unchanged); a
    // 1-2 digit first group can never be a member, so it is an amount
    // wherever it stands after a non-digit.
    s = s.replace(/(^|[^\d,])(\d{1,3}(?:,\d{3})+)(?!\d)(?!,\d)/g,
      function (m0, prev, token) {
        if (token.split(',')[0].length === 3 && '.,-~:/'.indexOf(prev) >= 0) return m0;
        return prev + token.replace(/,/g, '');
      });
    // (3) Extra ', .' (Pho: '(, .) ပိုနေတာ'): leading/trailing strays,
    // strays around '=' and the reverse/kyan markers, and a stray run
    // between an unambiguous amount (not 3 digits — a 3-digit token
    // before ',r' is a member: '123=500,r200' listperm unchanged) and
    // its marker. '123=234=475=,2000,r,5000' -> '123=234=475=2000r5000'.
    s = s.replace(/^[\s,.]+/, '').replace(/[\s,.]+$/, '');
    s = s.replace(/=[,.]+(?=\d)/g, '=');
    s = s.replace(/(\d)[,.]+(?==)/g, '$1');
    s = s.replace(/([rR@])[,.]+(?=\d)/g, '$1');
    s = s.replace(/(အာ|ကျန်|ဒဲ့)[,.]+(?=\d)/g, '$1');
    s = s.replace(/[,.]+(?=ကျန်)/g, '');
    s = s.replace(/(\d+)[,.]+(?=[rR@]|အာ|ကျန်)/g, function (m0, token) {
      return token.length === 3 ? m0 : token;
    });
    // Doubled/mixed separator runs between digits read as ONE
    // separator ('188..117r2000', '188,.117=2000', '188--500r100').
    // A run before the final amount keeps the ellipsis amount tail
    // ('963.963...500' @500, '123,234,.500' @500); a run containing
    // '*' collapses to '*' (the R rule below decides); a run
    // containing '=' collapses to '=' before a final amount
    // ('188==500'). Slash runs are left alone — '/' is member syntax
    // ('123,/23=500', '///'), never an extra separator to swallow.
    s = s.replace(/(\d)([ \t]*[.,\-~:*=][ \t.,\-~:*=]*)(?=\d)/g,
      function (m0, digit, run, offset, full) {
        if (run.replace(/[ \t]/g, '').length < 2) return m0;
        if (run.indexOf('*') >= 0) return digit + '*';
        var after = full.slice(offset + m0.length);
        var tok = after.match(/^\d+/)[0];
        var suffix = after.slice(tok.length);
        if (suffix === '' || /^\s*\{-\d/.test(suffix)) {
          return digit + (run.indexOf('=') >= 0 ? '=' : '..');
        }
        return digit + '.';
      });
    // Extra separator run right before the reverse marker:
    // '188.,r500' / '188==r500' read as '188r500' (same-char runs
    // already parsed via the member loop; mixed runs were red).
    s = s.replace(/(\d)[.,\-~:=]{2,}(?=[rR@])/g, '$1');
    // (2) '* = ** = R' before the FINAL amount (Pho, Dec 17):
    // '200*1000' / '200**1000' / '200*500' are permutation lines.
    // A 3-digit non-multiple-of-50 tail is a member, never money, so
    // '123*117' stays red (list with no amount), and '*' between
    // members is untouched ('123*456=500', '123*500r100').
    s = s.replace(/\*+\s*(\d+)(?=\s*(?:\{-\d|$))/g, function (m0, amt) {
      if (amt.length === 3 && parseInt(amt, 10) % 50 !== 0) return m0;
      return 'r' + amt;
    });
    // (1) Chained '=' member before a reverse tail: a 3-digit
    // non-multiple-of-50 after '=' is a member, not a straight
    // amount ('188=117r2000' -> '188.117r2000' listperm 6 / 12,000;
    // '188=500r200' split unchanged; explicit ကျန် unchanged).
    s = s.replace(/\s*=\s*(\d{3})(?=\s*(?:[rR@]|အာ))/g, function (m0, num) {
      return parseInt(num, 10) % 50 !== 0 ? '.' + num : m0;
    });

    // Exclusion (Pho, Oct 25): a trailing {-...} group removes its
    // numbers from the expansion (applied after the body parses, so
    // it works for every line kind; stacked groups recurse).
    var ex = s.match(/^(.*)\{\s*-\s*([0-9\s\/,]+)\}\s*$/);
    if (ex) {
      var excl = {}, eparts = ex[2].split(/[\s\/,]+/).filter(function (x) { return !!x; });
      for (var ei = 0; ei < eparts.length; ei++) {
        if (!/^\d{3}$/.test(eparts[ei])) return invalid(raw);
        excl[eparts[ei]] = 1;
      }
      if (!eparts.length) return invalid(raw);
      var base = parseLine(ex[1]);
      if (!base.ok) return invalid(raw);
      var kept = base.items.filter(function (it) { return !excl[it.number]; });
      if (!kept.length) return invalid(raw);
      var rr = finishItems(kept, raw, base.kind);
      if (base.head !== undefined) rr.head = base.head;
      return rr;
    }
    var m;

    // Dae + Kyan split pricing (single plain number only, Pho Oct 22):
    // 123dae1000ar500 - straight at the dae amount, remaining perms at second.
    m = s.match(/^(\d)(\d)(\d)\s*ဒဲ့\s*\-?\s*(\d+)\s*(?:အာ|ကျန်)\s*\-?\s*(\d+)$/);
    if (m) {
      var dAmt = parseInt(m[4], 10), rAmt = parseInt(m[5], 10);
      if (!(dAmt > 0) || !(rAmt > 0)) return invalid(raw);
      var straight = m[1] + m[2] + m[3];
      var dItems = [{ number: straight, amount: dAmt }];
      perms3(m[1], m[2], m[3]).forEach(function (pn) {
        if (pn !== straight) dItems.push({ number: pn, amount: rAmt });
      });
      return finishItems(dItems, raw, 'daekyan');
    }

    // Range-as-series (Pho, Nov 1): '220မှ229ထိ=100' IS the series
    // form, only written differently — 220-229 = 22နောက်စီးရီး,
    // 022-922 = 22ထိပ်စီးရီး. The two ends must differ in exactly one
    // digit and that digit must run 0<->9; anything else (e.g.
    // 220မှ225ထိ) stays red rather than guessing a partial range.
    m = s.match(/^(\d)(\d)(\d)\s*မှ\s*(\d)(\d)(\d)\s*ထိ\s*=?\s*(\d+)$/);
    if (m) {
      var rA = [m[1], m[2], m[3]], rB = [m[4], m[5], m[6]], rDiff = -1, rOk = true;
      for (var ri = 0; ri < 3; ri++) {
        if (rA[ri] !== rB[ri]) {
          if (rDiff !== -1) { rOk = false; break; }
          rDiff = ri;
        }
      }
      if (rOk && rDiff !== -1) {
        var d0 = rA[rDiff], d1 = rB[rDiff];
        if (!((d0 === '0' && d1 === '9') || (d0 === '9' && d1 === '0'))) rOk = false;
      }
      if (!rOk || rDiff === -1) return invalid(raw);
      var rAmt = parseInt(m[7], 10);
      if (!(rAmt > 0)) return invalid(raw);
      var rNums = [];
      for (var rk = 0; rk < 10; rk++) {
        var trip = rA.slice(); trip[rDiff] = String(rk); rNums.push(trip.join(''));
      }
      return finish(rNums, rAmt, raw, 'list');
    }

    // Bare dae = straight (Pho, Nov 1): '257ဒဲ့1500' and a dot-list
    // with dae at the end ('...249.ဒဲ့200') read as straight at the
    // amount. The dae+ar split above runs first, so it is untouched.
    m = s.match(/^(\d{3}(?:[\s.,~\-:*/]+\d{3})*)[\s.,~\-:*/]*ဒဲ့\s*(\d+)$/);
    if (m) {
      var daNums = m[1].split(/[\s.,~\-:*/]+/);
      var daAmt = parseInt(m[2], 10);
      if (!(daAmt > 0)) return invalid(raw);
      return finish(daNums, daAmt, raw, daNums.length === 1 ? 'single' : 'list');
    }

    // Bettor typed formats (Pho Oct 22, from forwarded Viber messages):
    // (a) Chained-= list: 750=755=214=1000 -> numbers share the last amount.
    if (s.indexOf('=') !== -1) {
      var parts = s.split('=');
      var lastP = parts[parts.length - 1].trim();
      var headParts = parts.slice(0, -1).map(function (x) { return x.trim(); });
      if (parts.length >= 2 && /^\d+$/.test(lastP) &&
          headParts.every(function (x) { return /^\d{3}$/.test(x); })) {
        var cAmt = parseInt(lastP, 10);
        if (cAmt > 0) return finish(headParts, cAmt, raw, headParts.length === 1 ? 'single' : 'list');
      }
    }
    // (b) Dots split: 387...500r100 -> straight @500, remaining perms @100.
    m = s.match(/^(\d{3})\.{2,}\s*(\d+)\s*(?:r|R|အာ|@)\s*(\d+)$/);
    if (m) {
      var dA2 = parseInt(m[2], 10), rA2 = parseInt(m[3], 10);
      if (!(dA2 > 0) || !(rA2 > 0)) return invalid(raw);
      var st2 = m[1];
      var it2 = [{ number: st2, amount: dA2 }];
      perms3(st2[0], st2[1], st2[2]).forEach(function (pn) {
        if (pn !== st2) it2.push({ number: pn, amount: rA2 });
      });
      var rr2 = finishItems(it2, raw, 'split');
      rr2.head = 1;
      return rr2;
    }
    // (c) Dots straight: 387...500 -> 387 @500.
    m = s.match(/^(\d{3})\.{2,}\s*(\d+)$/);
    if (m) {
      var dA3 = parseInt(m[2], 10);
      if (!(dA3 > 0)) return invalid(raw);
      return finish([m[1]], dA3, raw, 'single');
    }
    // (d) Dot amount (typed like the handwritten slips): 740.1000 / 740. 1000.
    // v39: a 7+-digit tail is NOT an amount — it is a second member
    // with a jammed 4+-digit amount ('456.7891000' = 456,789 @1000,
    // like '456,7891000'); fall through to the jammed branch below.
    // Shorter tails stay dot-amount ('123.456500' = 123 @456,500).
    m = s.match(/^(\d{3})\.\s*(\d+)$/);
    if (m && m[2].length >= 7) m = null;
    if (m) {
      var dA4 = parseInt(m[2], 10);
      if (!(dA4 > 0)) return invalid(raw);
      return finish([m[1]], dA4, raw, 'single');
    }

    // v39 jammed list split: '456.7891000r500' / '456,7891000r500' —
    // last member carries a jammed 4+-digit straight amount, then the
    // reverse marker + second amount; same Rule B split as the spaced
    // '456.789 1000r500' (12 / 7,000). Before, the single-number split
    // / member loop stole it as 456 straight @7,891,000 (6 / 7,893,500).
    m = s.match(/^(\d{3}(?:[.,~\-:*/ ]+\d{3})+)(\d{4,})\s*(?:ကျန်အာ|ကျန်|R|r|အာ|@)\s*(\d+)$/);
    if (m && parseInt(m[2], 10) % 50 === 0) {
      var jSplitNums = m[1].split(/[.,~\-:*/ ]+/).filter(function (x) { return !!x; });
      if (jSplitNums.every(function (x) { return /^\d{3}$/.test(x); })) {
        var jSp = splitItems(jSplitNums, parseInt(m[2], 10), parseInt(m[3], 10));
        var jRr = finishItems(jSp.straights.concat(jSp.kyans), raw, 'split');
        jRr.head = jSplitNums.length;
        return jRr;
      }
    }

    // Single-number spaced split (Pho, Nov 1; moved BEFORE the
    // multi-number split branches in v31, Pho Nov 22): '104=500 R 200',
    // '104 500r200', '104 500 R 200' — one number, an amount, then a
    // split marker and a second amount. The member loop below would
    // misread the amount as a second number and give listperm 9
    // (104 + 500/050/005 @200); the space forms would fail outright.
    // v31: it MUST run before the space/mixed split branches — those
    // greedily read a 4+-digit amount's leading digits as a second
    // number ('671 10000r2000' -> numbers 671+100, amount '00' -> red).
    // v31 also tolerates a stray '/' or '.' between the number and the
    // amount ('414/ 10000r1000', '670 .10000r2000').
    var mEq5 = s.match(/^(\d{3})[\s\/\.]*=\s*(\d+)\s*(?:\u1000\u103b\u1014\u103a\u1021\u102c|\u1000\u103b\u1014\u103a|R|r|\u1021\u102c)\s*(\d+)$/);
    var mSp5 = s.match(/^(\d{3})[\s\/\.]+(\d+)\s*(?:\u1000\u103b\u1014\u103a\u1021\u102c|\u1000\u103b\u1014\u103a|R|r|\u1021\u102c)\s*(\d+)$/);
    // v36 money guard: a 3-digit tail that is not a multiple of 50 is
    // a NUMBER, never money (Pho) — '963.963R500' is listperm over two
    // 963s (12), not a split at amount 963. Fall through to members.
    if (mSp5 && mSp5[2].length === 3 && parseInt(mSp5[2], 10) % 50 !== 0) mSp5 = null;
    // v37 money guard, '=' form: '188=117r2000' is a chained member
    // list, never a split at amount 117 (normalization above already
    // rewrites it; this keeps any missed spelling safe). An explicit
    // ကျန် split amount is the writer's stated price and stays.
    if (mEq5 && mEq5[2].length === 3 && parseInt(mEq5[2], 10) % 50 !== 0 &&
        s.indexOf('ကျန်') === -1) mEq5 = null;
    m = mEq5 || mSp5 ||
        // v34 (Pho, Dec 14): hyphen split writing '436-500r200' — one
        // number, hyphen, straight amount, reverse marker + amount.
        // Exactly one hyphen, and both amounts must be multiples of 50 (Pho:
        // 150/250/350/450 can be money, 110/120/130/160 never —
        // number vs money
        // guard); hyphen LISTS keep their canon below
        // ('790-321-657-700' red; multi-number 3-digit tail listperm).
        s.match(/^(\d{3})\s*-\s*(\d*(?:00|50))\s*(?:\u1000\u103b\u1014\u103a\u1021\u102c|\u1000\u103b\u1014\u103a|R|r|\u1021\u102c)\s*(\d*(?:00|50))$/);
    if (m) {
      var dA5 = parseInt(m[2], 10), rA5 = parseInt(m[3], 10);
      if (!(dA5 > 0) || !(rA5 > 0)) return invalid(raw);
      var st5 = m[1];
      var it5 = [{ number: st5, amount: dA5 }];
      perms3(st5[0], st5[1], st5[2]).forEach(function (pn) {
        if (pn !== st5) it5.push({ number: pn, amount: rA5 });
      });
      var rr5 = finishItems(it5, raw, 'split');
      rr5.head = 1;
      return rr5;
    }

    // Triple-string set (Pho, Dec 14, v35): quick keyboard
    // '123654789 1000' = 123,654,789 @1000 (digit string split in
    // threes); '=amount' same, 'r amount' = perms of each triple.
    m = s.match(/^(\d{6,})\s*=\s*(\d+)$/) || s.match(/^(\d{6,})\s+(\d+)$/);
    if (m && m[1].length % 3 === 0) {
      var tNums = m[1].match(/\d{3}/g), tAmt2 = parseInt(m[2], 10);
      if (tAmt2 > 0) return finish(tNums, tAmt2, raw, 'list');
    }
    m = s.match(/^(\d{6,})\s*(?:R|r|\u1021\u102c)\s*(\d+)$/);
    if (m && m[1].length % 3 === 0) {
      var trNums = m[1].match(/\d{3}/g), trAmt = parseInt(m[2], 10);
      if (trAmt > 0) {
        var allT = [];
        trNums.forEach(function (n) {
          perms3(n[0], n[1], n[2]).forEach(function (pn) { allT.push(pn); });
        });
        return finish(allT, trAmt, raw, 'listperm');
      }
    }

    // Jammed amount tail (Pho, Dec 14, v35): '456.789.0961000' —
    // 1000/1500/2000/1200 (any 4+-digit multiple of 50) jammed onto
    // the last number is direct money. Before, the subjects branch
    // stole digits and gave a green-but-wrong huge total. A writer
    // separator mark ('456.789.096..550') already parsed via the
    // ellipsis tail. Single jammed '4561000' likewise.
    m = s.match(/^(\d{3}(?:[.,~\-:*/ ]+\d{3})+)(\d{4,})$/) ||
        s.match(/^(\d{3})(\d{4,6})$/);
    if (m && parseInt(m[2], 10) % 50 === 0) {
      var jNums = m[1].split(/[.,~\-:*/ ]+/).filter(function (x) { return !!x; });
      var jAmt = parseInt(m[2], 10);
      if (jAmt > 0 && jNums.every(function (x) { return /^\d{3}$/.test(x); }))
        return finish(jNums, jAmt, raw, jNums.length === 1 ? 'single' : 'list');
    }

    // Space-separated subjects (Pho Oct 22): "567 765 15000k1000"-family.
    // Split with optional kyan-count check + stacked marker.
    m = s.match(/^(\d{3}(?:\s+\d{3})+?)(?!\d)[\s\/\.]*(\d+)\s*(?:ကျန်အာ|ကျန်|အာ|R|r|@|\/)\s*(?:(\d+)\s*ကွက်\s*)?(\d+)$/);
    if (m && !(m[2].length === 3 && parseInt(m[2], 10) % 50 !== 0)) {
      var subs2 = m[1].split(/\s+/);
      var sA = parseInt(m[2], 10), oA = parseInt(m[4], 10);
      if (!(sA > 0) || !(oA > 0)) return invalid(raw);
      var spA = splitItems(subs2, sA, oA);
      var items2 = spA.straights.concat(spA.kyans);
      // If the bettor wrote the remaining count (k<n>), it must agree.
      if (m[3] !== undefined && parseInt(m[3], 10) !== spA.kyans.length) return invalid(raw);
      var rS = finishItems(items2, raw, 'split');
      rS.head = subs2.length;
      return rS;
    }
    // Space subjects + ကျန်<count>ကွက် form: "567 765 15000k4q5000".
    m = s.match(/^(\d{3}(?:\s+\d{3})+?)(?!\d)[\s\/\.]*(\d+)ကျန်\s*(\d+)\s*ကွက်\s*(\d+)$/);
    if (m && !(m[2].length === 3 && parseInt(m[2], 10) % 50 !== 0)) {
      var subs3 = m[1].split(/\s+/);
      var sA3 = parseInt(m[2], 10), cnt3 = parseInt(m[3], 10), oA3 = parseInt(m[4], 10);
      if (!(sA3 > 0) || !(oA3 > 0)) return invalid(raw);
      var spB = splitItems(subs3, sA3, oA3);
      var items3 = spB.straights.concat(spB.kyans);
      if (cnt3 !== spB.kyans.length) return invalid(raw);
      var rS3 = finishItems(items3, raw, 'split');
      rS3.head = subs3.length;
      return rS3;
    }
    // v33 guard: (?!) after subjects stops a 4+-digit amount's first
    // 3 digits being stolen as a subject ('377.213.684.3000r1000').
    // Mixed-separator subjects + split (Pho, Oct 24, item 4): bettors
    // write with no discipline, e.g. "304. 863 346 1000 R 250" — dots,
    // spaces and commas mixed between subjects, then a space amount and
    // an R split. Same Rule B math as the space-subjects split above;
    // this branch only ADDS forms (a marker after the amount is required,
    // so it steals nothing the member loop already parses).
    m = s.match(/^(\d{3}(?:[\s.,~\-:*/]+\d{3})+?)(?!\d)\s*=?\s*(\d+)\s*(?:ကျန်အာ|ကျန်|အာ|R|r|@|\/)\s*(?:(\d+)\s*ကွက်\s*)?(\d+)$/);
    if (m && !(m[2].length === 3 && parseInt(m[2], 10) % 50 !== 0)) {
      var subsM = m[1].split(/[\s.,~\-:*/]+/);
      var sAM = parseInt(m[2], 10), oAM = parseInt(m[4], 10);
      if (!(sAM > 0) || !(oAM > 0)) return invalid(raw);
      var spM = splitItems(subsM, sAM, oAM);
      var itemsM = spM.straights.concat(spM.kyans);
      if (m[3] !== undefined && parseInt(m[3], 10) !== spM.kyans.length) return invalid(raw);
      var rSM = finishItems(itemsM, raw, 'split');
      rSM.head = subsM.length;
      return rSM;
    }
    // Parenthesized / braced split amounts (Pho, Oct 24): the (d-new)
    // form with the amount pair in brackets — "345,769 543-211(150r100)"
    // = 4 straights @150 + 17 perms @100 (Rule B, cross-listed kept).
    m = s.match(/^(\d{3}(?:[\s.,~\-:*/]+\d{3})+?)(?!\d)\s*(?:\(\s*|\{\s*)(\d+)\s*(?:ကျန်အာ|ကျန်|အာ|R|r|@|\/)\s*(\d+)\s*(?:\)|\})$/);
    if (m) {
      var subsP = m[1].split(/[\s.,~\-:*/]+/);
      var sAP = parseInt(m[2], 10), oAP = parseInt(m[3], 10);
      if (!(sAP > 0) || !(oAP > 0)) return invalid(raw);
      var spP = splitItems(subsP, sAP, oAP);
      var rSP = finishItems(spP.straights.concat(spP.kyans), raw, 'split');
      rSP.head = subsP.length;
      return rSP;
    }
    // Space subjects, permutation list (v36): "963 658R500" /
    // "963 963R500" — placed AFTER the split branches, so a money
    // amount still reads as split ('436 500r200' = 6/1,500) and only
    // a non-money 3-digit tail falls here as another member.
    // Duplicates expand per occurrence, never merged.
    m = s.match(/^(\d{3}(?:\s+\d{3})+)\s*(?:R|r|\u1021\u102c|@)\s*(\d+)$/);
    if (m) {
      var lpAmt = parseInt(m[2], 10);
      if (!(lpAmt > 0)) return invalid(raw);
      var lpAll = [];
      m[1].split(/\s+/).forEach(function (n) {
        perms3(n[0], n[1], n[2]).forEach(function (pn) { lpAll.push(pn); });
      });
      return finish(lpAll, lpAmt, raw, 'listperm');
    }
    // Space subjects, straight list: "567 765 15000".
    m = s.match(/^(\d{3}(?:\s+\d{3})+?)\s+(\d+)$/);
    if (m) {
      var sA4 = parseInt(m[2], 10);
      if (!(sA4 > 0)) return invalid(raw);
      return finish(m[1].split(/\s+/), sA4, raw, 'list');
    }
    // Mixed-separator subjects, straight list (Pho, Oct 24, item 4
    // sibling): "304. 863 346 1000" = the three numbers at 1000 each.
    // The amount MUST follow a space, so "123.456.500" (dots throughout)
    // stays invalid — it has no amount, only three numbers.
    m = s.match(/^(\d{3}(?:[\s.,~\-:*/]+\d{3})+?)(?!\d)(?:\s+|\s*=\s*)(\d+)$/);
    if (m) {
      var subsN = m[1].split(/[\s.,~\-:*/]+/);
      var sAN = parseInt(m[2], 10);
      if (!(sAN > 0)) return invalid(raw);
      return finish(subsN, sAN, raw, 'list');
    }

    // Parenthesized / braced straight amount (Pho, Oct 24): the (e-new)
    // form with the amount in brackets — "123.456(500)", "123.456{500}".
    m = s.match(/^(\d{3}(?:[\s.,~\-:*/]+\d{3})+?)(?!\d)\s*(?:\(\s*|\{\s*)(\d+)\s*(?:\)|\})$/);
    if (m) {
      var subsQ = m[1].split(/[\s.,~\-:*/]+/);
      var sAQ = parseInt(m[2], 10);
      if (!(sAQ > 0)) return invalid(raw);
      return finish(subsQ, sAQ, raw, 'list');
    }

    // General member-list parser (Pho's symbol canon, Oct 22):
    // line = MEMBERS joined by separators ~ - , . * plus one TAIL.
    // Members: 123 | slash series /23 2/3 23/ | keyword series 29series |
    //          triple set /// or its keyword names (10 numbers).
    // Tails: (=|space) A straight | (@|R|r) A perms | = A (R|r) B split.
    var TRIPLES = ['000', '111', '222', '333', '444', '555', '666', '777', '888', '999'];
    var HUNDREDS = ['100', '200', '300', '400', '500', '600', '700', '800', '900'];
    function matchMember(str) {
      var mm, i;
      if (str.indexOf('///') === 0) return { nums: TRIPLES, len: 3, bareOk: true };
      mm = str.match(/^ထွိုင်ဆယ်ကွက်|^ထွိုင်|^အပူးစုံ/);
      if (mm) return { nums: TRIPLES, len: mm[0].length, bareOk: true };
      // Hundreds-complete (Pho, Oct 25): ရာပြည့် = 100..900 (9 numbers,
      // 000 NOT included — distinct from the ထွိုင် triples set).
      mm = str.match(/^ရာပြည့်/);
      if (mm) return { nums: HUNDREDS, len: mm[0].length, bareOk: true };
      // Pair covers (Pho, Oct 24): bare keyword = whole pair set (100
      // numbers); digit + keyword = that pair digit only (10 numbers).
      // နောက်ပူး = last two equal (XYY); ထိပ်ပူး / ရှေ့ပူး = first two equal (YYX).
      // Triples (000,111,...,999) belong to both bare sets.
      // နောက်ပူး 500 -> 50,000 | 5နောက်ပူး 500 -> 5,000 (055,155,...,955).
      // NOTE: digit+ပူး must precede the positional branch, else "5နောက်"
      // would misread as the 5နောက် positional cover (005...995).
      mm = str.match(/^(\d)(နောက်ပူး|ထိပ်ပူး|ရှေ့ပူး)/);
      if (mm) {
        var pd = mm[1], outd = [], q;
        if (mm[2] === 'နောက်ပူး') {
          for (q = 0; q < 10; q++) outd.push(String(q) + pd + pd);
        } else {
          for (q = 0; q < 10; q++) outd.push(pd + pd + String(q));
        }
        return { nums: outd, len: mm[0].length, bareOk: true };
      }
      mm = str.match(/^(နောက်ပူး|ထိပ်ပူး|ရှေ့ပူး)/);
      if (mm) {
        var out3 = [], pa, pb;
        if (mm[1] === 'နောက်ပူး') {
          for (pa = 0; pa < 10; pa++) for (pb = 0; pb < 10; pb++)
            out3.push(String(pa) + String(pb) + String(pb));
        } else {
          for (pa = 0; pa < 10; pa++) for (pb = 0; pb < 10; pb++)
            out3.push(String(pa) + String(pa) + String(pb));
        }
        return { nums: out3, len: mm[0].length, bareOk: true };
      }
      // Split pair (Pho, Oct 25): အခွ = first = last, middle different,
      // triples excluded — the pair is SPLIT by the middle digit
      // (vs နောက်ပူး XYY pair-together-at-back, ရှေ့ပူး YYX
      // pair-together-at-front). Rows 010-090, 101-191, ...,
      // 909-989 = 90 numbers.
      mm = str.match(/^အခွ/);
      if (mm) {
        var outS = [], sx, sy;
        for (sx = 0; sx < 10; sx++) for (sy = 0; sy < 10; sy++)
          if (sy !== sx) outS.push(String(sx) + String(sy) + String(sx));
        return { nums: outS, len: mm[0].length, bareOk: true };
      }
      // Containing-digit set (Pho, Oct 25): digit + အပါ = all 3-digit
      // numbers containing that digit (271 numbers, triples included:
      // 1အပါ includes 001, 010, 100, 111, ..., 991).
      mm = str.match(/^(\d)အပါ/);
      if (mm) {
        var outA = [], ad = mm[1], ai, ans;
        for (ai = 0; ai < 1000; ai++) {
          ans = (ai < 10 ? '00' : ai < 100 ? '0' : '') + ai;
          if (ans.indexOf(ad) !== -1) outA.push(ans);
        }
        return { nums: outA, len: mm[0].length, bareOk: true };
      }
      // Digit + digit-sum set (Pho, Oct 25): Nဘရိတ် = numbers whose
      // digits sum to a number ending in N (sum mod 10) — 100 each;
      // 10 counts as 0 (10ဘရိတ် = 0ဘရိတ်, sums 0/10/20).
      mm = str.match(/^(10|\d)(ဘရိတ်|ပွင့်)/);
      if (mm) {
        var dd = parseInt(mm[1], 10) % 10, outD = [], di, dj, dk;
        for (di = 0; di < 10; di++) for (dj = 0; dj < 10; dj++) for (dk = 0; dk < 10; dk++) {
          if ((di + dj + dk) % 10 === dd) outD.push('' + di + dj + dk);
        }
        return { nums: outD, len: mm[0].length, bareOk: true };
      }
      // NOTE (Pho, Oct 25): bare ဘရိတ် / ပွင့် does NOT exist — the
      // bare branch was removed in v26; digit + ဘရိတ် ONLY.
      mm = str.match(/^(\d)(\d)\s*(ထိပ်|ရှေ့|အလယ်|အလည်|လယ်|နောက်)စီးရီး/);
      if (mm) {
        var a = mm[1], b = mm[2], out = [];
        if (mm[3] === 'ထိပ်' || mm[3] === 'ရှေ့') { for (i = 0; i < 10; i++) out.push(String(i) + a + b); }
        else if (mm[3] === 'အလယ်' || mm[3] === 'အလည်' || mm[3] === 'လယ်') { for (i = 0; i < 10; i++) out.push(a + String(i) + b); }
        else { for (i = 0; i < 10; i++) out.push(a + b + String(i)); }
        return { nums: out, len: mm[0].length, bareOk: true };
      }
      mm = str.match(/^(\d{0,2})\/(\d{0,2})/);
      if (mm && (mm[1].length + mm[2].length) === 2) {
        var pre = mm[1], post = mm[2], res = [], k;
        var digs = (pre + post).split('');
        if (pre.length === 0) { for (k = 0; k < 10; k++) res.push(String(k) + digs[0] + digs[1]); }
        else if (post.length === 0) { for (k = 0; k < 10; k++) res.push(digs[0] + digs[1] + String(k)); }
        else { for (k = 0; k < 10; k++) res.push(digs[0] + String(k) + digs[1]); }
        return { nums: res, len: mm[0].length, bareOk: true };
      }
      // Positional covers (Pho, Oct 24): 4htate 500 / 7nauk500 / 3alel 600 -
      // one digit fixed in its position, the other two run free (100 numbers).
      mm = str.match(/^(\d)(ထိပ်|ရှေ့|နောက်|အလယ်|အလည်|လယ်)(?!စီးရီး)/);
      if (mm) {
        var d = mm[1], out2 = [], x, y;
        if (mm[2] === 'ထိပ်' || mm[2] === 'ရှေ့') { for (x = 0; x < 100; x++) out2.push(d + (x < 10 ? '0' : '') + x); }
        else if (mm[2] === 'နောက်') { for (x = 0; x < 100; x++) out2.push((x < 10 ? '0' : '') + x + d); }
        else { for (x = 0; x < 10; x++) for (y = 0; y < 10; y++) out2.push(String(x) + d + String(y)); }
        return { nums: out2, len: mm[0].length, bareOk: true };
      }
      mm = str.match(/^\d{3}(?!\d)/);
      if (mm) return { nums: [mm[0]], len: 3 };
      return null;
    }

    var members = [], lastSep = null, pos = 0, rest = null;
    while (true) {
      var mem = matchMember(s.slice(pos));
      if (!mem) return invalid(raw);
      members.push(mem);
      pos += mem.len;
      var savePos = pos;
      while (pos < s.length && s[pos] === ' ') pos++;
      if (pos >= s.length) { rest = ''; break; }
      var ch = s[pos];
      // Chained '=' list with a split tail (Pho ex. 4): 234=890=324=098dae6000ar3000.
      // '=' counts as a member separator only when another member clearly
      // follows: exactly 3 digits, then a separator / '=' / dae keyword -
      // never a split marker (R r @ / kyan ar), which would mean price tail.
      if (ch === '=' && /^=\d{3}(?!\d)/.test(s.slice(pos)) && pos + 4 < s.length &&
          '= -~,. *:ဒ'.indexOf(s[pos + 4]) >= 0) {
        lastSep = '='; pos++; continue;
      }
      if (ch === '-' || ch === '~' || ch === ',' || ch === '.' || ch === '*' || ch === ':' || ch === '/') {
        lastSep = ch;
        var runStart = pos;
        while (pos < s.length && s[pos] === ch) pos++;
        var runLen = pos - runStart;
        var spaceStart = pos;
        while (pos < s.length && s[pos] === ' ') pos++;
        var hadSpace = pos > spaceStart;
        if (pos >= s.length) return invalid(raw);
        // Pho's writing (Oct 23): an ellipsis-style run ("...") before
        // the price means the rest is the TAIL, not more members:
        // 123.235.345.567...5000 = the four numbers at 5000 each.
        if (runLen >= 2) { rest = s.slice(pos); break; }
        // v32 (Pho, Nov 28): a separator before the reverse marker is the
        // same reverse — '245.790.657.r1000', '546,r1500', '789-097-654-r4500'.
        // Without this the loop tries to read 'r1000' as another member and
        // fails (red); the permutation tail regex below handles the rest.
        if (/^(?:@|R|r|အာ)\s*\d+$/.test(s.slice(pos))) { rest = s.slice(pos); break; }
        // v32b (Pho, Nov 28): amount tail after a separator — the amount is
        // marked by a space and/or '=' after the separator ('576.879.009.756. 400',
        // '456.667,879,=400', '576-800-865-790- 700', '790-321-657-=700').
        // A bare number after a separator (no space, no '=') is still a member,
        // so '123.456.500' stays invalid.
        var tailRest = s.slice(pos);
        if (/^=\s*\d+$/.test(tailRest) || (hadSpace && /^\d+$/.test(tailRest))) { rest = tailRest; break; }
        // v33 (Pho, Dec 14): split amount tail after a separator —
        // '377.213.684.3000r1000' (straight 3000 + reverse 1000) and the
        // dot+space form '377.213.684. 3000r1000'. Marked by a space/'='
        // after the separator (any amount, like v32b), or by the first
        // amount being 4+ digits (a member is exactly 3, so it cannot
        // be one). A bare 3-digit first amount stays a member:
        // '377.213.684.500r100' is still listperm over 4 numbers.
        var splitTail = tailRest.match(/^=\s*(\d+)\s*(?:ကျန်အာ|ကျန်|R|r|အာ|@|\/)\s*\d+$/) ||
                        tailRest.match(/^(\d+)\s*(?:ကျန်အာ|ကျန်|R|r|အာ|@|\/)\s*\d+$/);
        // v37 money guard: a 3-digit non-multiple-of-50 first tail is
        // a MEMBER, not a split amount, even when a space marks it
        // ('188 . 117r2000' listperm like '188.117r2000', was split
        // 3 / 4,117; '377.213.684. 475r100' listperm like the
        // no-space form). Explicit ကျန် split amounts stay.
        if (splitTail && splitTail[1].length === 3 &&
            parseInt(splitTail[1], 10) % 50 !== 0 &&
            tailRest.indexOf('ကျန်') === -1 &&
            !/^=?\s*\d+\s*\//.test(tailRest)) splitTail = null;
        if (splitTail && (hadSpace || tailRest[0] === '=' || splitTail[1].length >= 4)) {
          rest = tailRest[0] === '=' ? tailRest : '=' + tailRest; break;
        }
        // v33: bare 4+-digit straight amount after a separator
        // ('377.213.684.3000' = the three @3000); 3-digit stays a member.
        if (/^\d{4,}$/.test(tailRest)) { rest = tailRest; break; }
        // v35 (Pho, Dec 14): '213.456-50' — 50 is money (multiple of
        // 50, and 2 digits can never be a 3-digit member). A 3-digit
        // tail stays a member, so '790-321-657-700' stays red.
        if (tailRest === '50') { rest = tailRest; break; }
        continue;
      }
      rest = s.slice(savePos);
      break;
    }

    // v36: duplicates never merge — S keeps every written occurrence
    // and every formula overlap ('963.963R500' expands both 963s).
    var S = [];
    members.forEach(function (mem2) {
      mem2.nums.forEach(function (n) { S.push(n); });
    });

    if (rest === '') {
      // Dash-amount fallback: exactly 123-500 reads as number + amount.
      if (members.length === 2 && lastSep === '-' && members[1].nums.length === 1) {
        var amt0 = parseInt(members[1].nums[0], 10);
        if (amt0 > 0) return finish(members[0].nums, amt0, raw, members[0].nums.length === 1 ? 'single' : 'list');
      }
      return invalid(raw);
    }

    var tm;
    // Bare amount tail after an ellipsis run: 123.567...5000.
    tm = rest.match(/^(\d+)$/);
    if (tm) {
      var bAmt = parseInt(tm[1], 10);
      if (!(bAmt > 0)) return invalid(raw);
      return finish(S, bAmt, raw, (members.length === 1 && members[0].nums.length === 1) ? 'single' : 'list');
    }
    // Parenthesized / braced amount tail (Pho, Oct 24): 123(500),
    // 123.456{500} — the amount wrapped in () or {}.
    tm = rest.match(/^\s*(?:\(\s*|\{\s*)(\d+)\s*(?:\)|\})$/);
    if (tm) {
      var pAmt = parseInt(tm[1], 10);
      if (!(pAmt > 0)) return invalid(raw);
      return finish(S, pAmt, raw, (members.length === 1 && members[0].nums.length === 1) ? 'single' : 'list');
    }
    // Split tails: = A (marker) B, or a list + dae A ar B (Pho's ex. 4 form),
    // or the amount pair in brackets: 123(150r100).
    tm = rest.match(/^\s*=\s*(\d+)\s*(?:ကျန်အာ|ကျန်|R|r|အာ|@|\/)\s*(\d+)$/) ||
         rest.match(/^\s*ဒဲ့\s*(\d+)\s*(?:အာ|ကျန်)\s*(\d+)$/) ||
         rest.match(/^\s*(?:\(\s*|\{\s*)(\d+)\s*(?:ကျန်အာ|ကျန်|R|r|အာ|@|\/)\s*(\d+)\s*(?:\)|\})$/);
    // v37 money guard: an '=' split tail whose first amount is a
    // 3-digit non-multiple-of-50 is a chained member, not a price
    // (normalization rewrites it to a '.' member; any spelling that
    // still lands here is red, never green-but-wrong). Bracket and
    // ဒဲ့ amount pairs are explicit prices and stay.
    if (tm && /^\s*=/.test(rest) && tm[1].length === 3 &&
        parseInt(tm[1], 10) % 50 !== 0 && rest.indexOf('ကျန်') === -1 &&
        !/^\s*=\s*\d+\s*\//.test(rest)) {
      return invalid(raw);
    }
    if (tm) {
      var sAmt = parseInt(tm[1], 10), oAmt = parseInt(tm[2], 10);
      if (!(sAmt > 0) || !(oAmt > 0)) return invalid(raw);
      // Segments: runs of plain numbers follow Rule B grouping; a block
      // member (series/triple set) keeps the old union behaviour, scoped so
      // its kyan never re-prices a number already listed anywhere.
      var allS = [], allK = [], run = [], listedAll = {};
      members.forEach(function (mem) { mem.nums.forEach(function (n) { listedAll[n] = 1; }); });
      function flushRun() {
        if (!run.length) return;
        var sp = splitItems(run, sAmt, oAmt);
        allS = allS.concat(sp.straights); allK = allK.concat(sp.kyans); run = [];
      }
      members.forEach(function (mem) {
        if (mem.nums.length === 1) { run.push(mem.nums[0]); return; }
        flushRun();
        var bSeen = {};
        mem.nums.forEach(function (n) { if (!bSeen[n]) { bSeen[n] = 1; allS.push({ number: n, amount: sAmt }); } });
        var bK = {};
        mem.nums.forEach(function (n) {
          perms3(n[0], n[1], n[2]).forEach(function (pn) {
            if (!listedAll[pn] && !bK[pn]) { bK[pn] = 1; allK.push({ number: pn, amount: oAmt }); }
          });
        });
      });
      flushRun();
      var rr = finishItems(allS.concat(allK), raw, 'split');
      rr.head = allS.length;
      return rr;
    }
    // Permutation tail: (@|R|r|ar) A
    tm = rest.match(/^\s*(?:@|R|r|အာ)\s*(\d+)$/);
    if (tm) {
      var pAmt = parseInt(tm[1], 10);
      if (!(pAmt > 0)) return invalid(raw);
      var all = [];
      S.forEach(function (n) {
        perms3(n[0], n[1], n[2]).forEach(function (pn) { all.push(pn); });
      });
      return finish(all, pAmt, raw, (members.length === 1 && S.length === 1) ? 'perm' : 'listperm');
    }
    // Straight tail: = A or space A
    tm = rest.match(/^\s*=\s*(\d+)$/) || rest.match(/^\s+(\d+)$/);
    if (!tm && members[members.length - 1].bareOk) tm = rest.match(/^\s*(\d+)$/);
    if (tm) {
      var tAmt = parseInt(tm[1], 10);
      if (!(tAmt > 0)) return invalid(raw);
      return finish(S, tAmt, raw, (members.length === 1 && S.length === 1) ? 'single' : 'list');
    }
    return invalid(raw);
  }


  var api = { parseLine: parseLine, perms3: perms3 };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  global.Parser3D = api;
})(typeof window !== 'undefined' ? window : globalThis);
