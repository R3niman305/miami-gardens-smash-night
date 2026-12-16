// Double-elimination bracket engine. Pure functions, no DOM.
// A bracket is defined by an ordered list of player ids (seed 1 first).
// Results are stored as { [matchId]: { w: winnerId, sc: [winnerGames, loserGames], t: ms } }.
// Everything else (who plays whom, byes, standings) is derived.

export const BYE = '__bye__';

export function seedOrder(size) {
  let o = [1];
  while (o.length < size) {
    const m = o.length * 2 + 1;
    o = o.flatMap(s => [s, m - s]);
  }
  return o;
}

export function bracketSize(n) {
  let s = 4;
  while (s < n) s *= 2;
  return s;
}

// Build the match graph for a bracket of `size` slots (power of two, >= 4).
export function buildMatches(size) {
  const k = Math.log2(size);
  const ms = [];
  const add = m => { ms.push(m); return m; };
  const order = seedOrder(size);
  // Winners side
  for (let r = 1; r <= k; r++) {
    const count = size >> r;
    for (let i = 0; i < count; i++) {
      add({
        id: `W${r}_${i}`, side: 'W', round: r, idx: i,
        a: r === 1 ? { seed: order[2 * i] } : { win: `W${r - 1}_${2 * i}` },
        b: r === 1 ? { seed: order[2 * i + 1] } : { win: `W${r - 1}_${2 * i + 1}` },
      });
    }
  }
  // Losers side: 2(k-1) rounds
  const LR = 2 * (k - 1);
  for (let j = 1; j <= LR; j++) {
    if (j === 1) {
      const count = size >> 2;
      for (let i = 0; i < count; i++) add({ id: `L1_${i}`, side: 'L', round: 1, idx: i, a: { lose: `W1_${2 * i}` }, b: { lose: `W1_${2 * i + 1}` } });
    } else if (j % 2 === 0) {
      const m = j / 2; // receives losers of winners round m+1
      const count = size >> (m + 1);
      for (let i = 0; i < count; i++) {
        let p = i;
        if (count > 1) p = m % 2 === 1 ? count - 1 - i : (i + count / 2) % count;
        add({ id: `L${j}_${i}`, side: 'L', round: j, idx: i, a: { win: `L${j - 1}_${i}` }, b: { lose: `W${m + 1}_${p}` } });
      }
    } else {
      const m = (j - 1) / 2;
      const count = size >> (m + 2);
      for (let i = 0; i < count; i++) add({ id: `L${j}_${i}`, side: 'L', round: j, idx: i, a: { win: `L${j - 1}_${2 * i}` }, b: { win: `L${j - 1}_${2 * i + 1}` } });
    }
  }
  add({ id: 'GF1', side: 'GF', round: 1, idx: 0, a: { win: `W${k}_0` }, b: { win: `L${LR}_0` } });
  add({ id: 'GF2', side: 'GF', round: 2, idx: 0, a: { reset: 'a' }, b: { reset: 'b' } });

  for (const m of ms) {
    m.bestOf = 3;
    if ((m.side === 'W' && m.round === k) || (m.side === 'L' && m.round === LR) || m.side === 'GF') m.bestOf = 5;
    m.label = roundLabel(m.side, m.round, k, LR);
  }
  return { size, k, LR, matches: ms };
}

export function roundLabel(side, r, k, LR) {
  if (side === 'GF') return r === 1 ? 'Grand Final' : 'Grand Final Reset';
  if (side === 'W') {
    if (r === k) return 'Winners Final';
    if (r === k - 1) return 'Winners Semis';
    return `Winners Round ${r}`;
  }
  if (r === LR) return 'Losers Final';
  if (r === LR - 1) return 'Losers Semis';
  return `Losers Round ${r}`;
}

// Resolve every match given seeds (player ids) and results.
// Returns { size, k, LR, matches: [...], byId } where each match gains
// p1, p2 (id | BYE | null), status ('pending'|'ready'|'done'|'bye'|'void'|'skip'), winner, loser, sc.
export function resolve(seeds, results = {}) {
  const n = seeds.length;
  const g = buildMatches(bracketSize(n));
  const byId = {};
  for (const m of g.matches) byId[m.id] = { ...m, p1: null, p2: null, status: 'pending', winner: null, loser: null, sc: null, t: null };

  const slot = (src, m) => {
    if (src.seed) return src.seed <= n ? seeds[src.seed - 1] : BYE;
    if (src.win) { const s = settle(src.win); return s.winner; }
    if (src.lose) { const s = settle(src.lose); return s.loser; }
    if (src.reset) { const gf = settle('GF1'); return src.reset === 'a' ? gf.p1 : gf.p2; }
    return null;
  };
  const done = new Set();
  function settle(id) {
    const m = byId[id];
    if (done.has(id)) return m;
    done.add(id);
    m.p1 = slot(m.a, m);
    m.p2 = slot(m.b, m);
    if (id === 'GF2') {
      const gf = settle('GF1');
      if (gf.status !== 'done') { m.status = 'pending'; m.p1 = m.p2 = null; return m; }
      if (gf.winner === gf.p1) { m.status = 'skip'; return m; }
    }
    if (m.p1 == null || m.p2 == null) { m.status = 'pending'; return m; }
    if (m.p1 === BYE && m.p2 === BYE) { m.status = 'void'; m.winner = BYE; m.loser = BYE; return m; }
    if (m.p1 === BYE || m.p2 === BYE) {
      m.status = 'bye';
      m.winner = m.p1 === BYE ? m.p2 : m.p1;
      m.loser = BYE;
      return m;
    }
    const r = results[id];
    if (r && (r.w === m.p1 || r.w === m.p2)) {
      m.status = 'done';
      m.winner = r.w;
      m.loser = r.w === m.p1 ? m.p2 : m.p1;
      m.sc = Array.isArray(r.sc) ? r.sc : null;
      m.t = r.t || null;
    } else {
      m.status = 'ready';
    }
    return m;
  }
  for (const m of g.matches) settle(m.id);
  const matches = g.matches.map(m => byId[m.id]);
  // depth = scheduling order hint (longest chain of real dependencies)
  const depth = {};
  const dep = id => {
    if (depth[id] != null) return depth[id];
    const m = byId[id];
    let d = 0;
    for (const s of [m.a, m.b]) {
      const src = s.win || s.lose || (s.reset ? 'GF1' : null);
      if (src) d = Math.max(d, dep(src) + (['bye', 'void'].includes(byId[src].status) ? 0 : 1));
    }
    return (depth[id] = d);
  };
  for (const m of matches) m.depth = dep(m.id);
  return { size: g.size, k: g.k, LR: g.LR, n, matches, byId, seeds };
}

// Drop results that no longer fit the bracket (after a result upstream changed).
export function cleanResults(seeds, results) {
  let cur = { ...results };
  for (let pass = 0; pass < 40; pass++) {
    const b = resolve(seeds, cur);
    let changed = false;
    for (const id of Object.keys(cur)) {
      const m = b.byId[id];
      if (!m || m.status !== 'done' || m.winner !== cur[id].w) { delete cur[id]; changed = true; }
    }
    if (!changed) return cur;
  }
  return cur;
}

// Matches that can be played now, in a sensible play order.
export function upNext(b) {
  return b.matches
    .filter(m => m.status === 'ready')
    .sort((x, y) => x.depth - y.depth || (x.side === y.side ? 0 : x.side === 'W' ? -1 : 1) || x.round - y.round || x.idx - y.idx);
}

export function isFinished(b) {
  const g1 = b.byId.GF1, g2 = b.byId.GF2;
  return g1.status === 'done' && (g2.status === 'skip' || g2.status === 'done');
}

// Standings: placement for every seeded player.
// Placement groups: champion, runner-up, then by the losers round they were knocked out in.
export function standings(b) {
  const rec = {};
  for (const id of b.seeds) rec[id] = { id, sw: 0, sl: 0, gw: 0, gl: 0, out: null, rank: null, alive: true };
  for (const m of b.matches) {
    if (m.status !== 'done') continue;
    const w = rec[m.winner], l = rec[m.loser];
    if (!w || !l) continue;
    w.sw++; l.sl++;
    if (m.sc) { w.gw += m.sc[0]; w.gl += m.sc[1]; l.gw += m.sc[1]; l.gl += m.sc[0]; }
  }
  // elimination score: higher is better (losers round knocked out in; LR+1 runner-up; LR+2 champion)
  for (const m of b.matches) {
    if (m.status === 'done' && m.side === 'L' && rec[m.loser]) rec[m.loser].out = m.round;
  }
  if (isFinished(b)) {
    const last = b.byId.GF2.status === 'done' ? b.byId.GF2 : b.byId.GF1;
    rec[last.loser].out = b.LR + 1;
    rec[last.winner].out = b.LR + 2;
  }
  const list = Object.values(rec);
  for (const r of list) r.alive = r.out == null;
  // rank the eliminated; alive players get best possible rank
  for (const r of list) {
    if (r.out == null) continue;
    r.rank = 1 + list.filter(o => o.out == null || o.out > r.out).length;
  }
  const aliveCount = list.filter(r => r.alive).length;
  for (const r of list) if (r.alive) r.best = 1, r.worst = aliveCount;
  list.sort((x, y) => (x.rank ?? 0) - (y.rank ?? 0) || y.sw - x.sw || (y.gw - y.gl) - (x.gw - x.gl) || b.seeds.indexOf(x.id) - b.seeds.indexOf(y.id));
  return list;
}

export const payout = n => ({ pot: 20 * n, first: 12 * n, second: 6 * n, third: 2 * n });
