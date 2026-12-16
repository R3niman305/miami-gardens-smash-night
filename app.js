import { config } from './config.js';
import { createStore, DEFAULT_STATE } from './store.js';
import { resolve, upNext, isFinished, standings, cleanResults, payout, BYE } from './bracket.js';

const E = config.event;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Math.round(n).toLocaleString('en-US');

const ROSTER = ['Mario', 'Donkey Kong', 'Link', 'Samus', 'Dark Samus', 'Yoshi', 'Kirby', 'Fox', 'Pikachu', 'Luigi', 'Ness', 'Captain Falcon', 'Jigglypuff', 'Peach', 'Daisy', 'Bowser', 'Ice Climbers', 'Sheik', 'Zelda', 'Dr. Mario', 'Pichu', 'Falco', 'Marth', 'Lucina', 'Young Link', 'Ganondorf', 'Mewtwo', 'Roy', 'Chrom', 'Mr. Game & Watch', 'Meta Knight', 'Pit', 'Dark Pit', 'Zero Suit Samus', 'Wario', 'Snake', 'Ike', 'Pokémon Trainer', 'Diddy Kong', 'Lucas', 'Sonic', 'King Dedede', 'Olimar', 'Lucario', 'R.O.B.', 'Toon Link', 'Wolf', 'Villager', 'Mega Man', 'Wii Fit Trainer', 'Rosalina & Luma', 'Little Mac', 'Greninja', 'Mii Brawler', 'Mii Swordfighter', 'Mii Gunner', 'Palutena', 'Pac-Man', 'Robin', 'Shulk', 'Bowser Jr.', 'Duck Hunt', 'Ryu', 'Ken', 'Cloud', 'Corrin', 'Bayonetta', 'Inkling', 'Ridley', 'Simon', 'Richter', 'King K. Rool', 'Isabelle', 'Incineroar', 'Piranha Plant', 'Joker', 'Hero', 'Banjo & Kazooie', 'Terry', 'Byleth', 'Min Min', 'Steve', 'Sephiroth', 'Pyra / Mythra', 'Kazuya', 'Sora', 'Random'];

// ---------- example tournament (made-up players, shown until the real bracket starts) ----------
const EX = (() => {
  const players = [['Brisa', 'Pikachu'], ['Dade Kid', 'Cloud'], ['Coco Loco', 'Kirby'], ['Tito Z', 'Mario'], ['Nova', 'Joker'], ['Rook', 'Snake'], ['Juls', 'Peach'], ['Pibe', 'Wolf']]
    .map(([tag, main], i) => ({ id: 'ex' + (i + 1), tag, main }));
  const seeds = players.map(p => p.id);
  const upsets = new Set(['W1_1', 'W3_0', 'L3_0']);
  const steps = [], res = {};
  let b = resolve(seeds, res), n = 0;
  while (!isFinished(b)) {
    const m = upNext(b)[0];
    const fav = seeds.indexOf(m.p1) < seeds.indexOf(m.p2) ? m.p1 : m.p2;
    const w = upsets.has(m.id) ? (fav === m.p1 ? m.p2 : m.p1) : fav;
    const lg = m.bestOf === 5 ? [2, 1, 2][n % 3] : [1, 0, 1, 0, 0][n % 5];
    res[m.id] = { w, sc: [m.bestOf === 5 ? 3 : 2, lg], t: n };
    steps.push(m.id); n++;
    b = resolve(seeds, res);
  }
  return { players, seeds, res, steps, pm: Object.fromEntries(players.map(p => [p.id, p])) };
})();
const exResults = k => Object.fromEntries(EX.steps.slice(0, k).map(id => [id, EX.res[id]]));
let exK = EX.steps.length, exTimer = null, exFlash = null;

// ---------- state ----------
let store = null;
const S = { players: [], state: { ...DEFAULT_STATE }, contacts: null, auth: { uid: null, isAdmin: false }, conn: 'connecting', ready: false };
let route = 'home', flashId = null, prevResults = null, seedDraft = null, onlyHere = false, armed = null, regMode = null;
const ROUTES = ['home', 'register', 'players', 'bracket', 'standings', 'rules', 'admin'];

const pm = () => Object.fromEntries(S.players.map(p => [p.id, p]));
const nameOf = (id, map) => id === BYE ? 'Bye' : map[id]?.tag ?? 'Removed player';
const started = () => Array.isArray(S.state.seeds) && S.state.seeds.length > 0;
const liveBracket = () => started() ? resolve(S.state.seeds, S.state.results || {}) : null;
const me = () => S.players.find(p => p.id === (S.auth.uid || store?.myId()));
const entrants = () => started() ? S.state.seeds.length : S.players.length;

// ---------- shared pieces ----------
function srcText(src, b) {
  if (src.win) return 'Winner of ' + b.byId[src.win].label;
  if (src.lose) return 'Loser of ' + b.byId[src.lose].label;
  return 'TBD';
}
function matchHTML(m, b, map, o) {
  const seedOf = id => { const i = b.seeds.indexOf(id); return i < 0 ? '' : i + 1; };
  const done = m.status === 'done';
  const games = id => done && m.sc ? (id === m.winner ? m.sc[0] : m.sc[1]) : '';
  const row = (id, src) => {
    const known = id && id !== BYE;
    const cls = done ? (id === m.winner ? ' win' : ' lose') : '';
    const who = known ? esc(nameOf(id, map)) : `<span class="tbd">${esc(srcText(src, b))}</span>`;
    return `<span class="p${cls}"><i>${known ? seedOf(id) : ''}</i><b>${who}</b><em>${games(id)}</em></span>`;
  };
  const live = o.current === m.id && m.status === 'ready';
  const next = !live && o.next === m.id;
  const chip = live ? `<span class="chip hot">Live · ${esc(E.station)}</span>` : next ? '<span class="chip sun">Up next</span>' : m.id === 'GF2' && m.status === 'pending' ? '<span class="chip dim">If needed</span>' : '';
  const click = o.admin && (m.status === 'ready' || done);
  const tag = click ? 'button' : 'div';
  return `<${tag} class="m s-${m.status}${live ? ' live' : ''}${o.flash === m.id ? ' flash' : ''}" data-mid="${m.id}"${click ? ' type="button" data-act="report" aria-label="Report ' + esc(m.label) + '"' : ''}>${chip ? `<span class="m-h">${chip}</span>` : ''}${row(m.p1, m.a)}${row(m.p2, m.b)}</${tag}>`;
}
function bracketHTML(b, map, o = {}) {
  const vis = m => !['void', 'bye', 'skip'].includes(m.status);
  const cols = (side, rounds) => rounds.map(r => {
    const ms = b.matches.filter(m => m.side === side && m.round === r && vis(m));
    if (!ms.length) return '';
    return `<div class="col"><h4>${esc(ms[0].label)} ${ms[0].bestOf === 5 ? '<small>Best of 5</small>' : ''}</h4><div class="ms">${ms.map(m => matchHTML(m, b, map, o)).join('')}</div></div>`;
  }).join('');
  const range = n => Array.from({ length: n }, (_, i) => i + 1);
  return `<h3 class="sec">Winners side</h3><div class="bk scroll">${cols('W', range(b.k))}</div>
    <h3 class="sec">Losers side</h3><div class="bk scroll">${cols('L', range(b.LR))}</div>
    <h3 class="sec">Grand Final</h3><div class="bk scroll">${cols('GF', [1, 2])}</div>`;
}
function standingsHTML(b, map) {
  const st = standings(b), fin = isFinished(b), pay = payout(b.n);
  const prize = r => !fin ? '' : r.rank === 1 ? money(pay.first) : r.rank === 2 ? money(pay.second) : r.rank === 3 ? money(pay.third) : '';
  const played = b.matches.filter(m => m.status === 'done').length, total = 2 * b.n - 2;
  const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  let top = '';
  if (fin) {
    const by = r => st.find(x => x.rank === r);
    const g = (r, cls, amt) => { const x = by(r); return `<div class="${cls}"><span class="pl">${ordinal(r)}</span><b>${esc(nameOf(x.id, map))}</b><small>${esc(map[x.id]?.main || '')}</small><span class="amt">${money(amt)}</span></div>`; };
    top = `<div class="podium">${g(1, 'g1', pay.first)}${g(2, 'g2', pay.second)}${g(3, 'g3', pay.third)}</div>`;
  } else {
    const alive = st.filter(r => r.alive).length;
    top = `<p><b>${played}</b> of ${total}${played >= total ? '+' : ''} sets played · <b>${alive}</b> players still in</p><div class="progress"><span style="width:${Math.min(100, played / total * 100)}%"></span></div>
      <p class="muted">Payout at the end: 1st ${money(pay.first)} · 2nd ${money(pay.second)} · 3rd ${money(pay.third)}</p>`;
  }
  const rows = st.map(r => {
    const gp = r.gw + r.gl;
    return `<div class="r"><span class="place${r.alive ? ' alive' : ''}">${r.alive ? 'Still in' : ordinal(r.rank)}</span>
      <span class="who"><b>${esc(nameOf(r.id, map))}</b><small>${esc(map[r.id]?.main || '')}</small></span>
      <span class="rec">Sets ${r.sw}–${r.sl} · Games ${r.gw}–${r.gl}<span class="gb"><span style="width:${gp ? Math.round(r.gw / gp * 100) : 0}%"></span></span></span>
      <span class="money">${prize(r)}</span></div>`;
  }).join('');
  return `${top}<div class="rank"><div class="r hd"><span>Place</span><span>Player</span><span>Record · games won</span><span style="text-align:right">Prize</span></div>${rows}</div>`;
}
function potHTML(current) {
  const rows = [6, 7, 8, 9, 10].map(n => {
    const p = payout(n), w = p.pot / payout(10).pot * 100;
    return `<div class="row${n === current ? ' me' : ''}"><span class="lab">${n} players<small>${money(p.pot)} pot</small></span>
      <span class="bar" style="width:${w}%"><span class="s1" style="width:60%">${money(p.first)}</span><span class="s2" style="width:30%">${money(p.second)}</span><span class="s3" style="width:10%"></span></span></div>`;
  }).join('');
  return `<div class="pot">${rows}</div><div class="legend"><span><i style="background:var(--sun)"></i>1st, 60%</span><span><i style="background:var(--pink)"></i>2nd, 30%</span><span><i style="background:var(--fire)"></i>3rd, 10% ($12–$20)</span></div>`;
}
function nowHTML(b, map) {
  const nx = upNext(b);
  const cur = S.state.current && b.byId[S.state.current]?.status === 'ready' ? b.byId[S.state.current] : null;
  const head = cur || nx[0];
  const recent = b.matches.filter(m => m.status === 'done').sort((x, y) => (y.t || 0) - (x.t || 0)).slice(0, 4);
  if (isFinished(b)) {
    const champ = standings(b)[0];
    return `<div class="now"><span class="chip sun">Champion</span><div class="vs"><span></span><b>${esc(nameOf(champ.id, map))}</b><span></span></div></div>`;
  }
  const card = head ? `<div class="now"><span class="chip ${cur ? 'hot' : 'sun'}">${cur ? 'Playing now · ' + esc(E.station) : 'Up next'}</span> <span class="muted">${esc(head.label)} · best of ${head.bestOf}</span>
      <div class="vs"><b>${esc(nameOf(head.p1, map))}<small>${esc(map[head.p1]?.main || '')}</small></b><em>vs</em><b>${esc(nameOf(head.p2, map))}<small>${esc(map[head.p2]?.main || '')}</small></b></div></div>` : '';
  const later = nx.filter(m => m !== head).slice(0, 3).map(m => `<li><span>${esc(nameOf(m.p1, map))} vs ${esc(nameOf(m.p2, map))}</span><span class="muted">${esc(m.label)}</span></li>`).join('');
  const res = recent.map(m => `<li><span><b>${esc(nameOf(m.winner, map))}</b> beat ${esc(nameOf(m.loser, map))}</span><span class="muted">${m.sc ? m.sc.join('–') : ''}</span></li>`).join('');
  return `<div class="nowgrid"><div>${card}${later ? `<h3 style="margin-top:18px">After that</h3><ul class="list">${later}</ul>` : ''}</div>
    <div><h3>Latest results</h3>${res ? `<ul class="list">${res}</ul>` : '<p class="muted">No sets finished yet.</p>'}</div></div>`;
}

// ---------- views ----------
const V = {};
V.home = {
  shell: () => `
  <section class="hero"><div class="wrap">
    <figure class="flyer"><img src="flyer.jpg" width="823" height="900" alt="Event flyer: Super Smash Bros. Ultimate tournament, December 27, Miami Gardens, Florida"></figure>
    <div>
      <div class="status" id="h-status"></div>
      <h1>Miami Gardens Smash Night</h1>
      <p class="lede">Smash Ultimate singles, double elimination, Omega stages only. $20 buy-in, and the top 3 get paid in cash the same night.</p>
      <dl class="facts"><dt>When</dt><dd>${esc(E.dateText)}, ${esc(E.timeText)}</dd><dt>Where</dt><dd><a href="${esc(E.mapsUrl)}" target="_blank" rel="noopener">${esc(E.address)}</a></dd><dt>Buy-in</dt><dd>$${E.buyIn} at the venue, cash or Venmo</dd><dt>Bring</dt><dd>Your own controller</dd></dl>
      <div class="countdown" id="h-count"></div>
      <div class="cta" id="h-cta"></div>
      <div class="stats" id="h-stats"></div>
    </div>
  </div></section>
  <section class="band" id="h-live" hidden><div class="wrap"><div class="head"><h2>Live from the venue</h2><a href="#bracket">Full bracket</a></div><div id="h-now"></div></div></section>
  <section class="band"><div class="wrap two">
    <div><h2>The pot grows with every player</h2><p class="muted">Pot = $${E.buyIn} × players. 1st gets 60%, 2nd 30%, 3rd 10%. Your count is highlighted.</p><div id="h-pot"></div></div>
    <div><h2>How the night runs</h2><ol class="steps">
      <li><b>7:00 PM</b><p><strong>Check in and pay</strong>$${E.buyIn} buy-in in cash or Venmo before your first match.</p></li>
      <li><b>Warm-up</b><p><strong>Timed Two Lives free-for-all</strong>About 20–25 minutes. Pick 2 characters; the 2 lowest scores each game lose one. Just for fun.</p></li>
      <li><b>Bracket</b><p><strong>Double elimination, 1v1</strong>Best of 3. Winners Final, Losers Final and Grand Final are best of 5. Follow it live here.</p></li>
      <li><b>Payout</b><p><strong>Cash to the top 3</strong>Right after Grand Finals.</p></li>
    </ol></div>
  </div></section>`,
  fill() {
    const b = liveBracket(), fin = b && isFinished(b);
    const st = fin ? '<span class="chip sun">Final results are in</span>' : b ? '<span class="chip hot">Bracket is live</span>' : S.state.regOpen ? '<span class="chip sun">Registration open</span>' : '<span class="chip dim">Registration closed</span>';
    $('#h-status').innerHTML = st + `<span class="chip dim">${E.expected} players expected</span>`;
    const mine = me();
    $('#h-cta').innerHTML = b ? '<a class="btn" href="#bracket">Live bracket</a><a class="btn ghost" href="#standings">Standings</a>'
      : mine ? `<a class="btn" href="#register">You're in as ${esc(mine.tag)}</a><a class="btn ghost" href="#bracket">Example bracket</a>`
      : S.state.regOpen ? '<a class="btn" href="#register">Register free</a><a class="btn ghost" href="#bracket">See an example bracket</a>'
      : '<a class="btn ghost" href="#players">See who\'s in</a>';
    const n = entrants(), p = payout(n);
    $('#h-stats').innerHTML = `<div><b>${n}</b><span>${b ? 'in the bracket' : 'registered'}</span></div><div><b>${money(p.pot)}</b><span>pot at ${n} players</span></div><div><b>${money(p.first)}</b><span>to 1st place</span></div>`;
    $('#h-pot').innerHTML = potHTML(n);
    const live = $('#h-live');
    live.hidden = !b;
    if (b) $('#h-now').innerHTML = nowHTML(b, pm());
    tick();
  },
};
function tick() {
  const el = $('#h-count');
  if (!el) return;
  const ms = new Date(E.start) - Date.now(), end = new Date(E.end) - Date.now();
  if (ms > 0) {
    const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4);
    el.innerHTML = [[d, 'days'], [h, 'hours'], [m, 'min']].map(([v, l]) => `<div><b>${v}</b><span>${l}</span></div>`).join('');
  } else el.innerHTML = end > 0 ? '<span class="chip hot">Happening now</span>' : '<span class="chip dim">This event has ended</span>';
}
setInterval(tick, 30000);

V.register = {
  shell: () => `<section class="band"><div class="wrap reg"><div id="r-main"></div>
    <aside><h2>Who's in</h2><div id="r-list"></div><h3>Before you come</h3><ul class="list">
      <li><span>Buy-in</span><span>$${E.buyIn}, cash or Venmo</span></li><li><span>Controller</span><span>Bring your own</span></li>
      <li><span>Doors</span><span>${esc(E.timeText)}</span></li><li><span>Rules</span><span><a href="#rules">Read them</a></span></li></ul></aside></div></section>
    <datalist id="roster">${ROSTER.map(r => `<option value="${esc(r)}">`).join('')}</datalist>`,
  fill() {
    const mine = me();
    const mode = mine ? (regMode === 'edit' ? 'edit' : 'me') : started() || !S.state.regOpen ? 'closed' : 'form';
    const main = $('#r-main');
    if (main.dataset.mode !== mode || mode === 'me' || mode === 'closed') {
      main.dataset.mode = mode;
      main.innerHTML = mode === 'form' || mode === 'edit' ? formHTML(mode === 'edit' ? mine : null)
        : mode === 'me' ? `<div class="card done-card"><span class="chip sun">You're registered</span><h1 style="margin-top:12px">${esc(mine.tag)}</h1><p class="lede">${mine.main ? 'Main: ' + esc(mine.main) + '. ' : ''}See you ${esc(E.dateText)} at ${esc(E.timeText)}. Bring $${E.buyIn} and your controller.</p>
            ${started() ? '<p>The bracket has started. <a href="#bracket">Find your next set</a>.</p>' : `<div class="row-btns"><button class="btn ghost small" data-act="edit-me">Edit my entry</button><button class="btn danger small" data-act="withdraw">${armed === 'withdraw' ? 'Tap again to withdraw' : 'Withdraw'}</button></div>`}</div>`
        : `<h1>Registration is closed</h1><p class="lede">${started() ? 'The bracket has started.' : 'The TO closed online sign-ups.'} Walk-ins can still ask the TO at the venue.</p><a class="btn" href="#bracket">Go to the bracket</a>`;
      if (mode === 'form' || mode === 'edit') restoreDraft();
    }
    const list = S.players.slice().sort((a, b) => a.createdAt - b.createdAt);
    $('#r-list').innerHTML = `<p class="muted">${list.length} registered · ${E.expected} expected</p><div class="taglist">${list.map(p => `<span>${esc(p.tag)}</span>`).join('') || '<span class="muted" style="background:none;padding:0">Nobody yet. Be the first.</span>'}</div>`;
  },
};
function formHTML(p) {
  return `<form id="reg-form" novalidate><h1>${p ? 'Edit your entry' : 'Register'}</h1>
    <p class="lede">${p ? 'Change your tag or main.' : `Free to sign up here. Pay the $${E.buyIn} buy-in at the venue before your first match.`}</p>
    <label>Gamer tag<input id="f-tag" maxlength="24" autocomplete="nickname" required value="${esc(p?.tag || '')}"></label>
    <label>Main character <small>pick or type</small><input id="f-main" list="roster" maxlength="30" value="${esc(p?.main || '')}"></label>
    ${p ? '' : `<label>Phone or Instagram <small>optional, only the TO sees it</small><input id="f-contact" maxlength="80" autocomplete="tel"></label>
    <label class="check"><input type="checkbox" id="f-ok"> I'll pay the $${E.buyIn} buy-in at the venue before my first match.</label>`}
    <p class="err" id="f-err" role="alert"></p>
    <div class="row-btns"><button class="btn" type="submit" id="f-go">${p ? 'Save' : 'Register'}</button>${p ? '<button class="btn ghost" type="button" data-act="cancel-edit">Cancel</button>' : ''}</div></form>`;
}
const DRAFT = 'mgsn-reg-draft';
function saveDraft() { try { sessionStorage.setItem(DRAFT, JSON.stringify({ tag: $('#f-tag')?.value, main: $('#f-main')?.value })); } catch {} }
function restoreDraft() {
  if (regMode === 'edit') return;
  try { const d = JSON.parse(sessionStorage.getItem(DRAFT)); if (d) { if (d.tag) $('#f-tag').value = d.tag; if (d.main) $('#f-main').value = d.main; } } catch {}
}

V.players = {
  shell: () => `<section class="band"><div class="wrap"><div class="head"><h1>Players</h1><p id="p-sub"></p></div><div id="p-meter"></div><div class="pgrid" id="p-grid"></div></div></section>`,
  fill() {
    const map = pm(), mine = me();
    const ids = started() ? S.state.seeds : S.players.slice().sort((a, b) => a.createdAt - b.createdAt).map(p => p.id);
    $('#p-sub').textContent = started() ? `${ids.length} in the bracket, in seed order` : `${ids.length} registered · ${E.expected} expected`;
    const n = ids.length;
    $('#p-meter').innerHTML = started() ? '' : `<div class="meter" aria-hidden="true">${Array.from({ length: Math.max(10, n) }, (_, i) => `<i class="${i < n ? 'on' : ''}${i === 5 || i === 9 ? ' goal' : ''}"></i>`).join('')}</div>`;
    $('#p-grid').innerHTML = ids.map((id, i) => {
      const p = map[id] || { tag: 'Removed player', main: '' };
      return `<div class="pc${mine && mine.id === id ? ' me' : ''}"><span class="av">${started() ? i + 1 : esc((p.tag || '?').trim()[0]?.toUpperCase() || '?')}</span><b>${esc(p.tag)}</b><small>${esc(p.main || 'Main TBD')}${mine && mine.id === id ? ' · you' : ''}</small></div>`;
    }).join('') || `<p class="muted">Nobody has registered yet. <a href="#register">Register</a>.</p>`;
  },
};

V.bracket = {
  shell: () => `<section class="band"><div class="wrap"><div class="head"><h1 id="b-title">Bracket</h1><div id="b-tools"></div></div><p id="b-sub" class="muted"></p><div id="b-now"></div><div id="b-body" style="margin-top:24px"></div></div></section>`,
  fill() {
    const b = liveBracket();
    if (b) {
      stopExample();
      const nx = upNext(b)[0];
      $('#b-title').textContent = isFinished(b) ? 'Final bracket' : 'Live bracket';
      $('#b-sub').textContent = `${b.n} players · double elimination · updates on its own${S.auth.isAdmin ? ' · tap a set to report it' : ''}`;
      $('#b-tools').innerHTML = '';
      $('#b-now').innerHTML = nowHTML(b, pm());
      $('#b-body').innerHTML = bracketHTML(b, pm(), { admin: S.auth.isAdmin, current: S.state.current, next: S.state.current ? null : nx?.id, flash: flashId });
    } else {
      const eb = resolve(EX.seeds, exResults(exK));
      $('#b-title').textContent = 'Example bracket';
      $('#b-sub').innerHTML = 'Made-up players, so you can see how it works. The real bracket appears here once the TO starts it, and updates live as sets finish.';
      $('#b-tools').innerHTML = exampleTools();
      $('#b-now').innerHTML = '';
      $('#b-body').innerHTML = bracketHTML(eb, EX.pm, { next: upNext(eb)[0]?.id, flash: exFlash });
    }
  },
};
V.standings = {
  shell: () => `<section class="band"><div class="wrap"><div class="head"><h1 id="s-title">Standings</h1><div id="s-tools"></div></div><p id="s-sub" class="muted"></p><div id="s-body"></div></div></section>`,
  fill() {
    const b = liveBracket();
    if (b) {
      stopExample();
      $('#s-title').textContent = isFinished(b) ? 'Final standings' : 'Live standings';
      $('#s-sub').textContent = 'Placements fill in as players are knocked out. Prize money is paid in cash after Grand Finals.';
      $('#s-tools').innerHTML = '';
      $('#s-body').innerHTML = standingsHTML(b, pm());
    } else {
      $('#s-title').textContent = 'Example standings';
      $('#s-sub').textContent = 'From the example bracket with 8 made-up players ($160 pot). Your real results show here during the event.';
      $('#s-tools').innerHTML = exampleTools();
      $('#s-body').innerHTML = standingsHTML(resolve(EX.seeds, exResults(exK)), EX.pm);
    }
  },
};
function exampleTools() {
  const running = !!exTimer;
  return `<button class="btn small${running ? ' ghost' : ''}" data-act="ex-play">${running ? 'Stop replay' : 'Replay it live'}</button>`;
}
function stopExample() { if (exTimer) { clearInterval(exTimer); exTimer = null; exK = EX.steps.length; exFlash = null; } }

V.rules = {
  shell: () => `<section class="band"><div class="wrap"><div class="head"><h1>Rules</h1><p>The TO's call is final on anything not covered here.</p></div><div class="rules">
    <div class="card"><h3>Format</h3><ul><li>Double elimination, 1v1.</li><li>All sets best of 3.</li><li>Winners Final, Losers Final and Grand Final are best of 5.</li><li>Grand Final: if the player from losers side wins the first set, the bracket resets and a second best of 5 decides it.</li></ul></div>
    <div class="card"><h3>Game settings</h3><ul><li>3 stock, 7-minute timer</li><li>Items off, stage hazards off</li><li>Final Smash meter off, spirits off</li><li>Launch rate 1.0x, stage morph off</li></ul></div>
    <div class="card"><h3>Stages: Omega form only</h3><ul><li>Every game is on the Ω (Omega) form of a stage: one flat platform, no side platforms.</li><li>Battlefield forms and normal layouts aren't allowed.</li><li>On stage select, press X twice, then pick the stage.</li><li>Game 1: agree on a stage or pick Random (Omega). After that, the loser of the last game picks.</li></ul></div>
    <div class="card"><h3>Characters</h3><ul><li>Game 1: both players pick at the same time (blind pick on request).</li><li>After each game the winner may keep or switch first, then the loser may switch.</li></ul></div>
    <div class="card"><h3>Conduct and timing</h3><ul><li>Report your result to the TO right after your set.</li><li>10 minutes late to a called set means you forfeit that set.</li><li>Bring your own controller. Pausing mid-game costs a stock unless it was an accident and both players agree.</li></ul></div>
    <div class="card"><h3>Prizes</h3><ul><li>$${E.buyIn} buy-in, paid before your first match.</li><li>Pot = $${E.buyIn} × players: 1st 60%, 2nd 30%, 3rd 10%.</li>${[6, 7, 8, 9, 10].map(n => { const p = payout(n); return `<li>${n} players (${money(p.pot)}): ${money(p.first)} / ${money(p.second)} / ${money(p.third)}</li>`; }).join('')}<li>Paid in cash right after Grand Finals.</li></ul></div>
    <div class="card"><h3>Warm-up: Timed Two Lives</h3><ul><li>Free-for-all, Time mode, 2 minutes. Score = KOs minus falls.</li><li>Everyone picks 2 characters. After each game the 2 lowest scores lose their current character (ties at the bottom all lose one).</li><li>Lose your second character and you're out. With 3 or fewer left, only the lowest score loses one.</li><li>Last player standing wins. Just for fun: it doesn't affect seeding or prizes.</li></ul></div>
  </div></div></section>`,
  fill() {},
};

V.admin = {
  shell: () => `<section class="band"><div class="wrap admin" id="a-root"></div></section>`,
  fill() {
    const root = $('#a-root');
    if (!S.auth.isAdmin) {
      root.dataset.mode = 'login';
      root.innerHTML = `<div class="card" style="max-width:560px"><h1>TO sign-in</h1><p class="lede">Only the tournament organizer's Google account can report scores and manage players.</p>
        ${S.auth.email ? `<p>Signed in as ${esc(S.auth.email)}, which isn't the TO account.</p><button class="btn ghost" data-act="signout">Sign out</button>` : '<button class="btn" data-act="signin">Sign in with Google</button>'}
        <p class="err" id="a-err" role="alert"></p></div>`;
      return;
    }
    if (root.dataset.mode !== 'admin') {
      root.dataset.mode = 'admin';
      root.innerHTML = `<div class="head"><h1>TO console</h1><p id="a-who"></p></div>
        <div class="grid2"><article class="card" id="a-event"></article>
        <article class="card"><h2>Add a walk-in</h2><form id="walkin" novalidate><label>Gamer tag<input id="w-tag" maxlength="24"></label><label>Main <small>optional</small><input id="w-main" list="roster" maxlength="30"></label><label>Contact <small>optional, private</small><input id="w-contact" maxlength="80"></label><div class="row-btns"><button class="btn" type="submit">Add player</button>${store.mode === 'demo' ? '<button class="btn ghost" type="button" data-act="demo-fill">Add 8 sample players</button>' : ''}</div><p class="err" id="w-err"></p></form></article></div>
        <article class="card"><div class="head"><h2>Players</h2><p id="a-pcount"></p></div><div id="a-players"></div></article>
        <article class="card"><div class="head"><h2>Bracket</h2><p id="a-bsub"></p></div><div id="a-bracket"></div></article>
        <datalist id="roster">${ROSTER.map(r => `<option value="${esc(r)}">`).join('')}</datalist>`;
    }
    const map = pm(), list = S.players.slice().sort((a, b) => a.createdAt - b.createdAt);
    const paid = list.filter(p => p.paid).length, here = list.filter(p => p.checkedIn).length;
    $('#a-who').textContent = store.mode === 'demo' ? 'Demo mode: open to anyone on this device' : 'Signed in as ' + (S.auth.email || '');
    $('#a-event').innerHTML = `<h2>Event</h2><div class="kv"><div><b>${list.length}</b><span>registered</span></div><div><b>${here}</b><span>checked in</span></div><div><b>${paid}</b><span>paid</span></div></div>
      <p>Cash collected: <b>${money(paid * E.buyIn)}</b>. ${started() ? `Bracket pot: <b>${money(payout(S.state.seeds.length).pot)}</b>.` : ''}</p>
      <div class="row-btns"><button class="tog" aria-pressed="${!!S.state.regOpen}" data-act="toggle-reg">${S.state.regOpen ? 'Registration open' : 'Registration closed'}</button>
      ${store.mode === 'demo' ? `<button class="btn danger small" data-act="demo-reset">${armed === 'demo-reset' ? 'Tap again to erase demo data' : 'Erase demo data'}</button>` : '<button class="btn ghost small" data-act="signout">Sign out</button>'}</div>`;
    $('#a-pcount').textContent = `${list.length} total`;
    $('#a-players').innerHTML = list.map(p => `<div class="arow"><span class="t"><b>${esc(p.tag)}</b><small>${esc(p.main || 'No main')}${S.contacts?.[p.id] ? ' · ' + esc(S.contacts[p.id]) : ''}</small></span>
      <span class="acts" style="justify-content:flex-start"><button class="tog" aria-pressed="${p.paid}" data-act="paid" data-id="${esc(p.id)}">Paid</button><button class="tog" aria-pressed="${p.checkedIn}" data-act="here" data-id="${esc(p.id)}">Here</button></span>
      <span class="acts"><button class="btn danger small" data-act="remove" data-id="${esc(p.id)}"${started() && S.state.seeds.includes(p.id) ? ' disabled title="In the bracket"' : ''}>${armed === 'rm:' + p.id ? 'Tap again' : 'Remove'}</button></span></div>`).join('') || '<p class="muted">No players yet.</p>';
    const ab = $('#a-bracket');
    if (!started()) {
      const pool = list.filter(p => !onlyHere || p.checkedIn).map(p => p.id);
      seedDraft = (seedDraft || []).filter(id => pool.includes(id));
      for (const id of pool) if (!seedDraft.includes(id)) seedDraft.push(id);
      const n = seedDraft.length;
      $('#a-bsub').textContent = `Seed ${n} players, then start`;
      ab.innerHTML = `<p class="muted">Seed 1 is the strongest player. With ${n} players the bracket has ${n < 3 ? '—' : 2 * n - 2} sets (+1 if Grand Final resets), and top seeds get byes when the count isn't 4, 8 or 16.</p>
        <label class="check"><input type="checkbox" id="only-here" ${onlyHere ? 'checked' : ''}> Only players marked Here</label>
        <div>${seedDraft.map((id, i) => `<div class="seedrow"><span class="n">${i + 1}</span><span><b>${esc(nameOf(id, map))}</b> <small class="muted">${esc(map[id]?.main || '')}</small></span><span><button class="icon" data-act="up" data-i="${i}" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>↑</button> <button class="icon" data-act="down" data-i="${i}" aria-label="Move down" ${i === n - 1 ? 'disabled' : ''}>↓</button></span></div>`).join('')}</div>
        <div class="row-btns"><button class="btn ghost small" data-act="shuffle">Shuffle</button><button class="btn" data-act="start" ${n < 3 || n > 16 ? 'disabled' : ''}>${armed === 'start' ? `Tap again to start with ${n} players` : 'Start bracket'}</button></div>
        <p class="muted" style="margin-top:12px">Starting closes registration and locks the player list. Pot: ${money(payout(n).pot)} → ${money(payout(n).first)} / ${money(payout(n).second)} / ${money(payout(n).third)}.</p>`;
    } else {
      const b = liveBracket(), nx = upNext(b);
      const cur = S.state.current && b.byId[S.state.current]?.status === 'ready' ? b.byId[S.state.current] : null;
      const vs = m => `${esc(nameOf(m.p1, map))} vs ${esc(nameOf(m.p2, map))}`;
      const done = b.matches.filter(m => m.status === 'done').sort((x, y) => (y.t || 0) - (x.t || 0)).slice(0, 5);
      $('#a-bsub').textContent = isFinished(b) ? 'Finished' : `${b.matches.filter(m => m.status === 'done').length} sets reported`;
      ab.innerHTML = `${cur ? `<div class="now" style="margin-bottom:14px"><span class="chip hot">On ${esc(E.station)}</span> <b>${vs(cur)}</b> <span class="muted">${esc(cur.label)}</span><div class="row-btns"><button class="btn" data-act="report" data-mid="${cur.id}">Report result</button><button class="btn ghost small" data-act="uncall">Take off station</button></div></div>` : ''}
        <h3>Ready to play</h3><ul class="list">${nx.filter(m => m !== cur).map(m => `<li><span><b>${vs(m)}</b><br><small class="muted">${esc(m.label)} · best of ${m.bestOf}</small></span><span class="acts" style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end"><button class="btn ghost small" data-act="call" data-mid="${m.id}">Call to station</button><button class="btn small" data-act="report" data-mid="${m.id}">Report</button></span></li>`).join('') || `<li class="muted">${isFinished(b) ? 'All done. Pay out the top 3.' : 'Waiting on the sets in progress.'}</li>`}</ul>
        <h3 style="margin-top:20px">Recent results</h3><ul class="list">${done.map(m => `<li><span><b>${esc(nameOf(m.winner, map))}</b> beat ${esc(nameOf(m.loser, map))} ${m.sc ? m.sc.join('–') : ''}<br><small class="muted">${esc(m.label)}</small></span><button class="btn ghost small" data-act="report" data-mid="${m.id}">Edit</button></li>`).join('') || '<li class="muted">None yet.</li>'}</ul>
        <p class="muted">You can also tap any set on the <a href="#bracket">Bracket</a> page to report or fix it.</p>
        <div class="row-btns"><button class="btn danger small" data-act="reset-bracket">${armed === 'reset-bracket' ? 'Tap again: erase all results and unseed' : 'Reset bracket'}</button></div>`;
    }
  },
};

// ---------- report dialog ----------
let dlgState = null;
function openReport(mid) {
  const b = liveBracket();
  const m = b?.byId[mid];
  if (!m || !['ready', 'done'].includes(m.status)) return;
  const map = pm();
  dlgState = { mid, w: m.status === 'done' ? m.winner : null, sc: m.sc ? m.sc.slice() : null, m };
  drawReport(map);
  $('#dlg').showModal();
}
function drawReport(map = pm()) {
  const { m, w, sc } = dlgState;
  const opts = m.bestOf === 5 ? [[3, 0], [3, 1], [3, 2]] : [[2, 0], [2, 1]];
  const side = id => `<button type="button" aria-pressed="${w === id}" data-act="d-win" data-id="${esc(id)}">${esc(nameOf(id, map))}</button>`;
  $('#dlg').innerHTML = `<form method="dialog" class="dlg" id="dlg-form"><h2>${esc(m.label)}</h2><p class="muted">Best of ${m.bestOf}. Who won?</p>
    <div class="pick">${side(m.p1)}${side(m.p2)}</div>
    <p class="muted" style="margin:0">Score (winner first)</p><div class="scores">${opts.map(o => `<button type="button" aria-pressed="${!!sc && sc[0] === o[0] && sc[1] === o[1]}" data-act="d-sc" data-sc="${o.join(',')}">${o.join('–')}</button>`).join('')}</div>
    <p class="err" id="d-err"></p>
    <div class="row-btns"><button type="button" class="btn" data-act="d-save">Save result</button><button type="button" class="btn ghost" data-act="d-close">Cancel</button>${m.status === 'done' ? '<button type="button" class="btn danger small" data-act="d-clear">Clear result</button>' : ''}</div>
    ${m.status === 'done' ? '<p class="muted" style="margin-top:12px">Changing a result also clears any later sets it affects.</p>' : ''}</form>`;
}
async function saveResults(results, extra = {}) {
  const seeds = S.state.seeds;
  const clean = cleanResults(seeds, results);
  await store.setState({ results: clean, ...extra });
}

// ---------- actions ----------
const disarm = () => { armed = null; };
const twoStep = (key, fn) => { if (armed === key) { armed = null; return fn(); } armed = key; draw(); setTimeout(() => { if (armed === key) { armed = null; draw(); } }, 4000); };
const A = {
  'ex-play'() {
    if (exTimer) { stopExample(); draw(); return; }
    exK = 0; exFlash = null; draw();
    exTimer = setInterval(() => {
      exK++; exFlash = EX.steps[exK - 1];
      if (exK >= EX.steps.length) { clearInterval(exTimer); exTimer = null; }
      draw();
    }, 1100);
  },
  'edit-me'() { regMode = 'edit'; draw(); },
  'cancel-edit'() { regMode = null; draw(); },
  withdraw() { twoStep('withdraw', async () => { await store.withdraw(); regMode = null; toast('You withdrew. You can register again any time before the bracket starts.'); }); },
  async signin() {
    try { await store.signInAdmin(); } catch (e) { const el = $('#a-err'); if (el) el.textContent = e?.code === 'auth/popup-blocked' ? 'Your browser blocked the sign-in window. Allow pop-ups for this site and try again.' : 'Sign-in didn\'t finish. Try again.'; }
  },
  async signout() { await store.signOut(); },
  async 'toggle-reg'() { await store.setState({ regOpen: !S.state.regOpen }); },
  async paid(el) { const p = S.players.find(x => x.id === el.dataset.id); await store.setPlayer(p.id, { paid: !p.paid }); },
  async here(el) { const p = S.players.find(x => x.id === el.dataset.id); await store.setPlayer(p.id, { checkedIn: !p.checkedIn }); },
  remove(el) { const id = el.dataset.id; twoStep('rm:' + id, () => store.removePlayer(id)); },
  up(el) { const i = +el.dataset.i; [seedDraft[i - 1], seedDraft[i]] = [seedDraft[i], seedDraft[i - 1]]; draw(); },
  down(el) { const i = +el.dataset.i; [seedDraft[i + 1], seedDraft[i]] = [seedDraft[i], seedDraft[i + 1]]; draw(); },
  shuffle() { for (let i = seedDraft.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [seedDraft[i], seedDraft[j]] = [seedDraft[j], seedDraft[i]]; } draw(); },
  start() { twoStep('start', () => store.setState({ seeds: seedDraft.slice(), results: {}, current: null, regOpen: false, startedAt: Date.now() })); },
  'reset-bracket'() { twoStep('reset-bracket', () => store.setState({ seeds: null, results: {}, current: null, startedAt: null })); },
  async call(el) { await store.setState({ current: el.dataset.mid }); },
  async uncall() { await store.setState({ current: null }); },
  report(el) { openReport(el.dataset.mid); },
  'd-win'(el) { dlgState.w = el.dataset.id; drawReport(); },
  'd-sc'(el) { dlgState.sc = el.dataset.sc.split(',').map(Number); drawReport(); },
  'd-close'() { $('#dlg').close(); },
  async 'd-save'() {
    const { mid, w, sc, m } = dlgState;
    if (!w || !sc) { $('#d-err').textContent = !w ? 'Pick the winner.' : 'Pick the score.'; return; }
    const results = { ...(S.state.results || {}), [mid]: { w, sc, t: Date.now() } };
    $('#dlg').close();
    await saveResults(results, S.state.current === mid ? { current: null } : {});
    if (m.id === 'GF1' && w === m.p2) toast('Bracket reset! One more best of 5.');
  },
  async 'd-clear'() {
    const { mid } = dlgState;
    const results = { ...(S.state.results || {}) };
    delete results[mid];
    $('#dlg').close();
    await saveResults(results);
  },
  async 'demo-fill'() {
    const fill = [['Brisa', 'Pikachu'], ['Dade Kid', 'Cloud'], ['Coco Loco', 'Kirby'], ['Tito Z', 'Mario'], ['Nova', 'Joker'], ['Rook', 'Snake'], ['Juls', 'Peach'], ['Pibe', 'Wolf']];
    for (const [tag, main] of fill) await store.addPlayer({ tag, main });
  },
  'demo-reset'() { twoStep('demo-reset', async () => { await store.resetDemo(); seedDraft = null; }); },
};

function bindOnce() {
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = A[el.dataset.act];
    if (fn) { e.preventDefault(); Promise.resolve(fn(el, e)).catch(err => { console.error(err); toast(err?.code === 'permission-denied' ? 'Not allowed. Are you signed in as the TO?' : 'Something went wrong. Try again.'); }); }
  });
  document.addEventListener('change', e => { if (e.target.id === 'only-here') { onlyHere = e.target.checked; draw(); } });
  document.addEventListener('input', e => { if (e.target.closest('#reg-form')) saveDraft(); });
  document.addEventListener('submit', async e => {
    if (e.target.id === 'reg-form') {
      e.preventDefault();
      const tag = $('#f-tag').value.trim(), main = $('#f-main').value.trim(), err = $('#f-err');
      const editing = regMode === 'edit';
      if (!tag) { err.textContent = 'Add your gamer tag.'; $('#f-tag').focus(); return; }
      if (!editing && !$('#f-ok').checked) { err.textContent = 'Tick the box to confirm the $' + E.buyIn + ' buy-in.'; return; }
      if (S.players.some(p => p.tag.toLowerCase() === tag.toLowerCase() && p.id !== me()?.id)) { err.textContent = 'That tag is taken. Add a letter or number.'; return; }
      const go = $('#f-go'); go.disabled = true; err.textContent = '';
      try {
        if (editing) { await store.updateMe({ tag, main }); regMode = null; toast('Saved.'); }
        else {
          await store.register({ tag, main, contact: $('#f-contact').value.trim() });
          try { sessionStorage.removeItem(DRAFT); } catch {}
          toast(`You're in, ${tag}!`);
        }
        draw();
      } catch (x) {
        console.error(x);
        err.textContent = x?.code === 'permission-denied' ? 'Registration is closed.' : x?.code === 'auth/admin-restricted-operation' || x?.code === 'auth/operation-not-allowed' ? 'Sign-ups aren\'t switched on yet. Tell the TO.' : 'Couldn\'t register. Check your connection and try again.';
        go.disabled = false;
      }
    }
    if (e.target.id === 'walkin') {
      e.preventDefault();
      const tag = $('#w-tag').value.trim();
      if (!tag) { $('#w-err').textContent = 'Add a gamer tag.'; return; }
      await store.addPlayer({ tag, main: $('#w-main').value.trim(), contact: $('#w-contact').value.trim() });
      e.target.reset(); $('#w-err').textContent = ''; toast(`Added ${tag}.`);
    }
  });
  addEventListener('hashchange', go);
}

// ---------- rendering ----------
function go() {
  const h = location.hash.slice(1);
  route = ROUTES.includes(h) ? h : 'home';
  armed = null; regMode = route === 'register' ? regMode : null;
  if (route !== 'bracket' && route !== 'standings') stopExample();
  $('#view').innerHTML = V[route].shell();
  document.querySelectorAll('#nav a').forEach(a => { if (a.getAttribute('href') === '#' + route) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
  draw();
  scrollTo(0, 0);
}
function draw() {
  if (!S.ready) return;
  try { V[route].fill(); } catch (e) { console.error(e); }
  $('#nav-admin').hidden = !S.auth.isAdmin;
}
let toastT = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3500);
}
function setConn(c) {
  S.conn = c;
  const el = $('#live');
  el.className = 'live' + (c === 'live' ? ' on' : c === 'demo' ? ' demo' : '');
  el.innerHTML = `<span>${c === 'live' ? 'Live' : c === 'demo' ? 'Demo mode' : c === 'offline' ? 'Reconnecting…' : 'Connecting…'}</span>`;
  el.title = c === 'live' ? 'Connected: updates appear on their own' : '';
}
function announceChanges(st) {
  const res = st.results || {};
  if (prevResults && st.seeds) {
    const fresh = Object.keys(res).filter(k => !prevResults[k] || prevResults[k].w !== res[k].w || String(prevResults[k].sc) !== String(res[k].sc));
    if (fresh.length) {
      const b = resolve(st.seeds, res), map = pm();
      const m = b.byId[fresh[fresh.length - 1]];
      if (m?.status === 'done') { toast(`${nameOf(m.winner, map)} beat ${nameOf(m.loser, map)} ${m.sc ? m.sc.join('–') : ''} · ${m.label}`); flashId = m.id; setTimeout(() => { flashId = null; }, 2000); }
    }
  }
  prevResults = st.seeds ? res : null;
}

// ---------- boot ----------
(async () => {
  bindOnce();
  try { store = await createStore(config); }
  catch (e) { console.error(e); $('#view').innerHTML = '<section class="band"><div class="wrap"><h1>Can\'t load the site</h1><p>Check your connection and reload.</p></div></section>'; return; }
  if (store.mode === 'demo') {
    $('#notice').hidden = false;
    $('#notice-text').textContent = 'Demo mode: the live database isn\'t connected yet, so sign-ups are saved in this browser only. Anyone here can open the TO console.';
  }
  store.onConn(setConn);
  store.onAuth(a => { S.auth = a; draw(); });
  store.onContacts(c => { S.contacts = c; if (route === 'admin') draw(); });
  store.onPlayers(p => { S.players = p; draw(); });
  store.onState(st => { announceChanges(st); S.state = st; draw(); });
  S.ready = true;
  go();
})();
