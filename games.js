// games.js — chess and checkers rules on an aperiodic tiling board (see tiling.js).
//
// Both games share one vocabulary, defined by the tiling's geometry:
//   edge step    → a tile sharing an edge      ("orthogonal")
//   corner step  → a tile sharing only a corner ("diagonal")
//   line         → Tiling.lineFrom: straight continuation tile after tile
//   forward      → towards the opponent's side (Gold moves up, Teal moves down)
//   rows         → layers of tiles counted from each player's edge of the board
(function (root) {
'use strict';
const Tiling = root.Tiling || (typeof require !== 'undefined' ? require('./tiling.js') : null);
const D = Math.PI / 180;

const FWD = { A: { x: 0, y: -1 }, B: { x: 0, y: 1 } };
const other = t => (t === 'A' ? 'B' : 'A');
const TEAM_NAME = { A: 'Gold', B: 'Teal' };

// Cone parameters (degrees) — shown in the rules panel.
const CONES = { pawnPush: 60, pawnCapture: 60, manStep: 80 };

// ── Shared board geometry ─────────────────────────────────────────────────────
function prepare(board) {
  if (board._g) return board._g;
  const T = board.tiles, n = T.length, cell = board.cell;
  // Rows: BFS layers (edge steps) from the tiles hugging each edge of the square.
  function layers(edgeTest) {
    const L = new Array(n).fill(Infinity), q = [];
    for (const t of T) if (edgeTest(t)) { L[t.id] = 0; q.push(t.id); }
    for (let h = 0; h < q.length; h++) {
      const u = q[h];
      for (const w of T[u].en) if (L[w] === Infinity) { L[w] = L[u] + 1; q.push(w); }
    }
    return L;
  }
  const rowA = layers(t => t.c.y > board.S - 0.8 * cell);  // Gold's home edge = bottom
  const rowB = layers(t => t.c.y < 0.8 * cell);              // Teal's home edge = top
  const ang = (a, b, dir) => Tiling.stepAngle(board, a, b, dir) / D;
  const g = { rowA, rowB, push: { A: [], B: [] }, cap: { A: [], B: [] }, man: { A: [], B: [] } };
  for (const team of ['A', 'B']) {
    const f = FWD[team];
    for (const t of T) {
      const ea = t.en.map(x => [x, ang(t.id, x, f)]);
      let push = ea.filter(([, a]) => a <= CONES.pawnPush).map(([x]) => x);
      if (!push.length && ea.length) {
        const m = Math.min(...ea.map(([, a]) => a));
        if (m < 85) push = ea.filter(([, a]) => a <= m + 5).map(([x]) => x);
      }
      g.push[team][t.id] = push;
      g.cap[team][t.id] = t.cn.filter(x => ang(t.id, x, f) <= CONES.pawnCapture);
      g.man[team][t.id] = ea.filter(([, a]) => a < CONES.manStep).map(([x]) => x);
    }
  }
  g.promo = { A: new Set(T.filter(t => rowB[t.id] === 0).map(t => t.id)),
              B: new Set(T.filter(t => rowA[t.id] === 0).map(t => t.id)) };
  // Union of tiles on each tile's rook / bishop lines (fast "could it attack" filter).
  g.edgeLines = []; g.cornerLines = []; g.edgeSet = []; g.cornerSet = [];
  for (const t of T) {
    g.edgeLines[t.id] = Tiling.linesOf(board, t.id, 'edge');
    g.cornerLines[t.id] = Tiling.linesOf(board, t.id, 'corner');
    g.edgeSet[t.id] = Tiling.forestTiles(g.edgeLines[t.id].flat());
    g.cornerSet[t.id] = Tiling.forestTiles(g.cornerLines[t.id].flat());
  }
  g.knight = T.map(t => Tiling.knightTargets(board, t.id));
  g.knightSet = g.knight.map(a => new Set(a));
  g.kingSet = T.map(t => new Set(t.kn));
  // Average reach on an empty board — used to value pieces for this tiling.
  let er = 0, cr = 0;
  for (const t of T) { er += g.edgeSet[t.id].size; cr += g.cornerSet[t.id].size; }
  g.avgRook = er / n; g.avgBishop = cr / n;
  board._g = g;
  return g;
}

// Pick k unused tiles from the given rows (row index array), spread left→right.
function pickSpread(board, rows, startRow, k, used) {
  const T = board.tiles;
  let pool = [];
  for (let r = startRow; pool.length < k && r < startRow + 6; r++) {
    const layer = T.filter(t => rows[t.id] === r && !used.has(t.id));
    if (pool.length + layer.length <= k) { pool.push(...layer); continue; }
    // take the needed number spread across this layer
    layer.sort((a, b) => a.c.x - b.c.x);
    const need = k - pool.length, chosen = [];
    for (let i = 0; i < need; i++) chosen.push(layer[Math.round((i + 0.5) * layer.length / need - 0.5)]);
    pool.push(...chosen);
  }
  pool.sort((a, b) => a.c.x - b.c.x);
  pool = pool.slice(0, k);
  pool.forEach(t => used.add(t.id));
  return pool.map(t => t.id);
}

// Slide along a line forest; push empty tiles and the first enemy tile met.
function slide(forest, at, team, out, from) {
  for (const nd of forest) {
    const p = at[nd.t];
    if (!p) { out.push({ from, to: nd.t }); slide(nd.kids, at, team, out, from); }
    else if (p.team !== team) out.push({ from, to: nd.t, cap: nd.t });
  }
}
function lineHits(forest, at, target) {
  for (const nd of forest) {
    if (nd.t === target) return true;
    if (!at[nd.t] && lineHits(nd.kids, at, target)) return true;
  }
  return false;
}

// ══════════════════════════════════════════════════════════════════════════════
//  CHESS
// ══════════════════════════════════════════════════════════════════════════════
const CHESS_GLYPH = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };
const CHESS_NAME = { K: 'King', Q: 'Queen', R: 'Rook', B: 'Bishop', N: 'Knight', P: 'Pawn' };

class Chess {
  constructor(board) {
    this.kind = 'chess';
    this.board = board;
    this.g = prepare(board);
    const g = this.g;
    // Piece values adapt to how far lines reach on this tiling.
    const bRatio = g.avgBishop / Math.max(1, g.avgRook);
    const B = Math.max(1.8, Math.min(3.6, 3.25 * bRatio / 0.62));
    this.val = { P: 1, N: 3, B: +B.toFixed(2), R: 5, Q: +(5 + B + 0.8).toFixed(2), K: 0 };
    this.reset();
  }
  static minSize() { return 8; }
  reset() {
    const board = this.board, g = this.g, n = board.tiles.length;
    this.at = new Array(n).fill(null);
    this.turn = 'A';
    this.king = { A: -1, B: -1 };
    this.history = [];
    this.half = 0;
    this.rep = new Map();
    // Back pieces: eight equal-width files; in each, the tile nearest the player's edge.
    // Pawns: every tile touching that home row (row 0 + back pieces), so the wall has no
    // gaps on any board size. The side with more pawns drops its outermost ones.
    let id = 0;
    const back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
    const used = new Set(), S = board.S, T = board.tiles;
    const pawns = {};
    for (const team of ['A', 'B']) {
      const dist = t => (team === 'A' ? S - t.lp.y : t.lp.y);
      const rows = team === 'A' ? g.rowA : g.rowB;
      const home = new Set(T.filter(t => rows[t.id] === 0).map(t => t.id));
      for (let f = 0; f < 8; f++) {
        const x0 = f * S / 8, x1 = (f + 1) * S / 8, xm = (x0 + x1) / 2;
        const inFile = T.filter(t => !used.has(t.id) && t.lp.x >= x0 && t.lp.x < x1).sort((a, b) => dist(a) - dist(b));
        const bt = inFile[0] || T.filter(t => !used.has(t.id))
          .sort((a, b) => (dist(a) + Math.abs(a.lp.x - xm)) - (dist(b) + Math.abs(b.lp.x - xm)))[0];
        used.add(bt.id);
        home.add(bt.id);
        this.at[bt.id] = { id: id++, team, type: back[f], moved: false };
        if (back[f] === 'K') this.king[team] = bt.id;
      }
      pawns[team] = T.filter(t => !home.has(t.id) && !used.has(t.id) && t.en.some(x => home.has(x)));
    }
    const K = Math.min(pawns.A.length, pawns.B.length);
    for (const team of ['A', 'B']) {
      const keep = pawns[team].slice().sort((a, b) => Math.abs(a.lp.x - S / 2) - Math.abs(b.lp.x - S / 2)).slice(0, K);
      for (const t of keep) if (!this.at[t.id]) this.at[t.id] = { id: id++, team, type: 'P', moved: false };
    }
    // Never start in check: if a long line slips through, swap the king with another back piece.
    for (let pass = 0; pass < 3; pass++) {
      for (const team of ['A', 'B']) {
        if (!this.attacks(other(team), this.king[team])) continue;
        const k0 = this.king[team];
        const swaps = this.at.map((p, i) => (p && p.team === team && p.type !== 'K' && p.type !== 'P' ? i : -1)).filter(i => i >= 0)
          .sort((a, b) => Math.abs(T[a].lp.x - T[k0].lp.x) - Math.abs(T[b].lp.x - T[k0].lp.x));
        for (const c of swaps) {
          [this.at[c], this.at[k0]] = [this.at[k0], this.at[c]];
          this.king[team] = c;
          if (!this.attacks(other(team), c)) break;
          [this.at[c], this.at[k0]] = [this.at[k0], this.at[c]];
          this.king[team] = k0;
        }
      }
    }
    this.result = null;
    this._bump();
  }
  posKey() { let s = this.turn; for (let i = 0; i < this.at.length; i++) { const p = this.at[i]; if (p) s += i + p.team + p.type; } return s; }
  _bump() { const k = this.posKey(); this.rep.set(k, (this.rep.get(k) || 0) + 1); }

  // Pseudo-legal moves for the piece on tile s.
  pieceMoves(s, out, capturesOnly) {
    const p = this.at[s], g = this.g, at = this.at, team = p.team;
    out = out || [];
    const step = t => { const q = at[t]; if (!q) { if (!capturesOnly) out.push({ from: s, to: t }); } else if (q.team !== team) out.push({ from: s, to: t, cap: t }); };
    switch (p.type) {
      case 'K': for (const t of this.board.tiles[s].kn) step(t); break;
      case 'N': for (const t of g.knight[s]) step(t); break;
      case 'R': for (const f of g.edgeLines[s]) slide(f, at, team, out, s); break;
      case 'B': for (const f of g.cornerLines[s]) slide(f, at, team, out, s); break;
      case 'Q': for (const f of g.edgeLines[s]) slide(f, at, team, out, s); for (const f of g.cornerLines[s]) slide(f, at, team, out, s); break;
      case 'P': {
        const promo = g.promo[team];
        if (!capturesOnly) {
          for (const t of g.push[team][s]) {
            if (at[t]) continue;
            out.push({ from: s, to: t, promo: promo.has(t) ? 'Q' : null });
            if (!p.moved) for (const t2 of g.push[team][t]) if (!at[t2] && t2 !== s) out.push({ from: s, to: t2, promo: promo.has(t2) ? 'Q' : null, dbl: true });
          }
        }
        for (const t of g.cap[team][s]) { const q = at[t]; if (q && q.team !== team) out.push({ from: s, to: t, cap: t, promo: promo.has(t) ? 'Q' : null }); }
        break;
      }
    }
    return out;
  }
  // Does `team` attack tile x?
  attacks(team, x) {
    const g = this.g, at = this.at;
    for (let s = 0; s < at.length; s++) {
      const p = at[s];
      if (!p || p.team !== team) continue;
      switch (p.type) {
        case 'K': if (g.kingSet[s].has(x)) return true; break;
        case 'N': if (g.knightSet[s].has(x)) return true; break;
        case 'P': if (g.cap[team][s].includes(x)) return true; break;
        case 'R': if (g.edgeSet[s].has(x) && g.edgeLines[s].some(f => lineHits(f, at, x))) return true; break;
        case 'B': if (g.cornerSet[s].has(x) && g.cornerLines[s].some(f => lineHits(f, at, x))) return true; break;
        case 'Q':
          if (g.edgeSet[s].has(x) && g.edgeLines[s].some(f => lineHits(f, at, x))) return true;
          if (g.cornerSet[s].has(x) && g.cornerLines[s].some(f => lineHits(f, at, x))) return true;
          break;
      }
    }
    return false;
  }
  inCheck(team) { return this.king[team] >= 0 && this.attacks(other(team), this.king[team]); }
  make(m) {
    const at = this.at, p = at[m.from];
    const u = { m, p, captured: m.cap != null ? at[m.cap] : null, half: this.half, kingOld: this.king[p.team] };
    if (m.cap != null) at[m.cap] = null;
    at[m.from] = null;
    at[m.to] = m.promo ? { id: p.id, team: p.team, type: m.promo, moved: true } : (p.moved ? p : { ...p, moved: true });
    if (p.type === 'K') this.king[p.team] = m.to;
    if (u.captured && u.captured.type === 'K') this.king[u.captured.team] = -1;
    this.half = (m.cap != null || p.type === 'P') ? 0 : this.half + 1;
    this.turn = other(this.turn);
    return u;
  }
  unmake(u) {
    const at = this.at, m = u.m;
    at[m.to] = null;
    at[m.from] = u.p;
    if (u.captured) at[m.cap] = u.captured;
    this.king[u.p.team] = u.kingOld;
    if (u.captured && u.captured.type === 'K') this.king[u.captured.team] = m.cap;
    this.half = u.half;
    this.turn = other(this.turn);
  }
  legalMoves(capturesOnly) {
    const team = this.turn, out = [], res = [];
    for (let s = 0; s < this.at.length; s++) { const p = this.at[s]; if (p && p.team === team) this.pieceMoves(s, out, capturesOnly); }
    for (const m of out) {
      if (capturesOnly && m.cap == null && !m.promo) continue;
      const u = this.make(m);
      if (!this.inCheck(team)) res.push(m);
      this.unmake(u);
    }
    return res;
  }
  movesFrom(s) { return this.legalMoves().filter(m => m.from === s); }
  play(m) {
    const p = this.at[m.from], cap = m.cap != null ? this.at[m.cap] : null;
    this.make(m);
    const check = this.inCheck(this.turn);
    const rec = { m, team: p.team, type: p.type, cap: cap ? cap.type : null, check };
    this.history.push(rec);
    this._bump();
    this.result = this.computeResult();
    rec.mate = this.result && this.result.reason === 'checkmate';
    return rec;
  }
  computeResult() {
    const moves = this.legalMoves();
    if (!moves.length) return this.inCheck(this.turn)
      ? { winner: other(this.turn), reason: 'checkmate' } : { winner: null, reason: 'stalemate' };
    if (this.half >= 100) return { winner: null, reason: '50-move rule' };
    if ((this.rep.get(this.posKey()) || 0) >= 3) return { winner: null, reason: 'threefold repetition' };
    const rest = this.at.filter(p => p && p.type !== 'K');
    if (!rest.length || (rest.length === 1 && (rest[0].type === 'N' || rest[0].type === 'B')))
      return { winner: null, reason: 'insufficient material' };
    return null;
  }
  status() { return { turn: this.turn, check: this.inCheck(this.turn), result: this.result }; }
  describe(rec) {
    const m = rec.m;
    let s = `${CHESS_NAME[rec.type]} #${m.from}→#${m.to}`;
    if (rec.cap) s += ` ×${CHESS_NAME[rec.cap]}`;
    if (m.promo) s += ' =Queen';
    if (rec.mate) s += ' ‡ mate'; else if (rec.check) s += ' + check';
    return s;
  }
  counts() { const c = { A: 0, B: 0 }; for (const p of this.at) if (p) c[p.team]++; return c; }
  glyph(p) { return CHESS_GLYPH[p.type]; }

  // ── AI: alpha-beta (depth 2) + capture quiescence ──
  evaluate() {
    const g = this.g, at = this.at;
    let s = 0;
    for (let i = 0; i < at.length; i++) {
      const p = at[i];
      if (!p) continue;
      let v = this.val[p.type];
      if (p.type === 'P') {
        const rows = p.team === 'A' ? g.rowA : g.rowB, far = p.team === 'A' ? g.rowB : g.rowA;
        v += 0.5 * rows[i] / Math.max(1, rows[i] + far[i]);
      } else if (p.type === 'N' || p.type === 'B') {
        v += 0.02 * Math.min(g.rowA[i], g.rowB[i]);
      }
      s += p.team === this.turn ? v : -v;
    }
    return s;
  }
  orderMoves(ms) {
    const at = this.at, val = this.val;
    return ms.map(m => [m, (m.cap != null ? 10 * val[at[m.cap].type] - val[at[m.from].type] : 0) + (m.promo ? 8 : 0)])
      .sort((a, b) => b[1] - a[1]).map(x => x[0]);
  }
  quiesce(alpha, beta, qd) {
    const stand = this.evaluate();
    if (stand >= beta) return beta;
    if (stand > alpha) alpha = stand;
    if (qd >= 4) return alpha;
    const caps = this.orderMoves(this.legalMoves(true));
    for (const m of caps) {
      const u = this.make(m);
      const sc = -this.quiesce(-beta, -alpha, qd + 1);
      this.unmake(u);
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }
  search(depth, alpha, beta, ply) {
    const moves = this.legalMoves();
    if (!moves.length) return this.inCheck(this.turn) ? -1000 + ply : 0;
    if (depth === 0) return this.quiesce(alpha, beta, 0);
    for (const m of this.orderMoves(moves)) {
      const u = this.make(m);
      const sc = -this.search(depth - 1, -beta, -alpha, ply + 1);
      this.unmake(u);
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }
  aiMove() {
    const moves = this.orderMoves(this.legalMoves());
    if (!moves.length) return null;
    const depth = moves.length > 45 ? 1 : 2;
    const deadline = Date.now() + 2500;
    let best = [], bestSc = -Infinity;
    for (const m of moves) {
      if (best.length && Date.now() > deadline) break;
      const u = this.make(m);
      const sc = -this.search(depth, -Infinity, -bestSc + 1e-9, 1);
      this.unmake(u);
      if (sc > bestSc + 1e-6) { bestSc = sc; best = [m]; } else if (Math.abs(sc - bestSc) <= 1e-6) best.push(m);
    }
    return best[Math.floor(Math.random() * best.length)];
  }
}

// ══════════════════════════════════════════════════════════════════════════════
//  CHECKERS
// ══════════════════════════════════════════════════════════════════════════════
// Men step to a forward edge-neighbour; kings to any edge-neighbour. A capture jumps an
// adjacent enemy along a straight line to the empty tile directly beyond it.
// Captures are compulsory and chain; a man reaching the far row is crowned (turn ends).
class Checkers {
  constructor(board) {
    this.kind = 'checkers';
    this.board = board;
    this.g = prepare(board);
    this.reset();
  }
  static minSize() { return 6; }
  rowsPerSide() { return Math.max(1, Math.round(this.board.N / 4)); }
  reset() {
    const board = this.board, g = this.g, n = board.tiles.length, R = this.rowsPerSide();
    this.at = new Array(n).fill(null);
    this.turn = 'A';
    this.history = [];
    this.quiet = 0;
    this.rep = new Map();
    // Each side fills its first R rows; the larger side drops its front-most tiles so
    // both start with the same number of men.
    const half = board.S / 2;
    const cand = {
      A: board.tiles.filter(t => g.rowA[t.id] < R && g.rowA[t.id] < g.rowB[t.id]),
      B: board.tiles.filter(t => g.rowB[t.id] < R && g.rowB[t.id] < g.rowA[t.id]),
    };
    const K = Math.min(cand.A.length, cand.B.length);
    let id = 0;
    for (const team of ['A', 'B']) {
      const rows = team === 'A' ? g.rowA : g.rowB;
      cand[team].sort((a, b) => (rows[a.id] - rows[b.id]) || (Math.abs(a.c.x - half) - Math.abs(b.c.x - half)));
      for (const t of cand[team].slice(0, K)) this.at[t.id] = { id: id++, team, type: 'M' };
    }
    // Jump geometry: for tile s and edge i → [over, [landing tiles]].
    if (!g.jumps) {
      g.jumps = board.tiles.map(t => {
        const res = [];
        for (let i = 0; i < t.n; i++) {
          const f = Tiling.lineFrom(board, t.id, { k: 'e', i });
          if (!f.length || f[0].t !== t.e[i]) continue;
          const lands = f[0].kids.map(k => k.t);
          if (lands.length) res.push({ over: f[0].t, lands });
        }
        return res;
      });
    }
    this.result = null;
    this._bump();
  }
  posKey() { let s = this.turn; for (let i = 0; i < this.at.length; i++) { const p = this.at[i]; if (p) s += i + p.team + p.type; } return s; }
  _bump() { const k = this.posKey(); this.rep.set(k, (this.rep.get(k) || 0) + 1); }
  canGo(p, s, t) { return p.type === 'K' || this.g.man[p.team][s].includes(t); }
  // All capture sequences for the piece on s: [{from, to, path:[...], caps:[...]}]
  jumpsFrom(s) {
    const at = this.at, p = at[s], g = this.g, out = [];
    const rec = (cur, path, caps) => {
      let any = false;
      for (const j of g.jumps[cur]) {
        const q = at[j.over];
        if (!q || q.team === p.team || caps.includes(j.over)) continue;
        if (!this.canGo(p, cur, j.over)) continue;
        for (const L of j.lands) {
          if (L !== s && at[L]) continue;
          if (path.includes(L) && L !== s) continue;
          any = true;
          const np = [...path, L], nc = [...caps, j.over];
          const crowned = p.type === 'M' && g.promo[p.team].has(L);
          if (crowned || !rec(L, np, nc)) out.push({ from: s, to: L, path: np, caps: nc, crown: crowned });
        }
      }
      return any;
    };
    rec(s, [s], []);
    return out;
  }
  stepsFrom(s) {
    const p = this.at[s], g = this.g, out = [];
    const nbs = p.type === 'K' ? this.board.tiles[s].en : g.man[p.team][s];
    for (const t of nbs) if (!this.at[t]) out.push({ from: s, to: t, path: [s, t], caps: [], crown: p.type === 'M' && g.promo[p.team].has(t) });
    return out;
  }
  legalMoves() {
    const team = this.turn, jumps = [], steps = [];
    for (let s = 0; s < this.at.length; s++) {
      const p = this.at[s];
      if (!p || p.team !== team) continue;
      jumps.push(...this.jumpsFrom(s));
      if (!jumps.length) steps.push(...this.stepsFrom(s));
    }
    return jumps.length ? jumps : steps;
  }
  movesFrom(s) { return this.legalMoves().filter(m => m.from === s); }
  make(m) {
    const at = this.at, p = at[m.from];
    const u = { m, p, caps: m.caps.map(t => [t, at[t]]), quiet: this.quiet };
    for (const t of m.caps) at[t] = null;
    at[m.from] = null;
    at[m.to] = m.crown ? { id: p.id, team: p.team, type: 'K' } : p;
    this.quiet = (m.caps.length || p.type === 'M') ? 0 : this.quiet + 1;
    this.turn = other(this.turn);
    return u;
  }
  unmake(u) {
    const at = this.at;
    at[u.m.to] = null;
    at[u.m.from] = u.p;
    for (const [t, q] of u.caps) at[t] = q;
    this.quiet = u.quiet;
    this.turn = other(this.turn);
  }
  play(m) {
    const p = this.at[m.from];
    const rec = { m, team: p.team, type: p.type, ncap: m.caps.length };
    this.make(m);
    this.history.push(rec);
    this._bump();
    this.result = this.computeResult();
    return rec;
  }
  computeResult() {
    const c = this.counts();
    if (!c[this.turn]) return { winner: other(this.turn), reason: 'no pieces left' };
    if (!this.legalMoves().length) return { winner: other(this.turn), reason: 'no legal moves' };
    if (this.quiet >= 80) return { winner: null, reason: '40 king moves without progress' };
    if ((this.rep.get(this.posKey()) || 0) >= 3) return { winner: null, reason: 'threefold repetition' };
    return null;
  }
  status() { return { turn: this.turn, check: false, result: this.result }; }
  describe(rec) {
    const m = rec.m, nm = rec.type === 'K' ? 'King' : 'Man';
    let s = `${nm} ${m.path.map(t => '#' + t).join(rec.ncap ? '×' : '→')}`;
    if (rec.ncap) s += ` (${rec.ncap} taken)`;
    if (m.crown) s += ' ♛ crowned';
    return s;
  }
  counts() { const c = { A: 0, B: 0 }; for (const p of this.at) if (p) c[p.team]++; return c; }
  glyph(p) { return p.type === 'K' ? '♛' : ''; }
  evaluate() {
    const g = this.g, at = this.at;
    let s = 0;
    for (let i = 0; i < at.length; i++) {
      const p = at[i];
      if (!p) continue;
      let v = p.type === 'K' ? 1.6 : 1;
      if (p.type === 'M') {
        const rows = p.team === 'A' ? g.rowA : g.rowB, far = p.team === 'A' ? g.rowB : g.rowA;
        v += 0.3 * rows[i] / Math.max(1, rows[i] + far[i]);
      }
      s += p.team === this.turn ? v : -v;
    }
    return s;
  }
  search(depth, alpha, beta, ply) {
    const moves = this.legalMoves();
    if (!moves.length) return -1000 + ply;
    if (depth <= 0 && !moves[0].caps.length) return this.evaluate();
    if (depth <= -4) return this.evaluate();
    moves.sort((a, b) => b.caps.length - a.caps.length);
    for (const m of moves) {
      const u = this.make(m);
      const sc = -this.search(depth - 1, -beta, -alpha, ply + 1);
      this.unmake(u);
      if (sc >= beta) return beta;
      if (sc > alpha) alpha = sc;
    }
    return alpha;
  }
  aiMove() {
    const moves = this.legalMoves();
    if (!moves.length) return null;
    const depth = moves.length > 20 ? 3 : 4;
    let best = [], bestSc = -Infinity;
    for (const m of moves) {
      const u = this.make(m);
      const sc = -this.search(depth, -Infinity, -bestSc + 1e-9, 1);
      this.unmake(u);
      if (sc > bestSc + 1e-6) { bestSc = sc; best = [m]; } else if (Math.abs(sc - bestSc) <= 1e-6) best.push(m);
    }
    return best[Math.floor(Math.random() * best.length)];
  }
}

function create(kind, board) { return kind === 'checkers' ? new Checkers(board) : new Chess(board); }

const api = { create, Chess, Checkers, prepare, CONES, FWD, TEAM_NAME, CHESS_GLYPH, CHESS_NAME, other };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Games = api;
})(typeof window !== 'undefined' ? window : this);
