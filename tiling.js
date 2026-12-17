// tiling.js — shared tiling generation + board geometry for the chess pages.
//
// Five tilings, all with unit (long) edge length:
//   zh     : regular pentagons + thin (36°) rhombs, 5-fold rosette, after the floor of
//            the Pilgrimage Church of St John of Nepomuk at Zelená hora
//   p2     : Penrose kites & darts (Robinson-triangle deflation, halves paired on their axis)
//   p3     : Penrose thin & fat rhombs (Robinson-triangle deflation, halves paired on their base)
//   t10p2  : Type 10 convex pentagons (R. James), general shape — wallpaper group p2 (2222)
//   t10cmm : Type 10 pentagons with δ = 90° (square minus a corner) — cmm (2*22)
//
// Tiling.makeBoard({kind, size, seed}) crops a seeded square window and returns a
// board with adjacency (edge / corner), vertex fans, and "straight line" helpers
// used by the game rules.
(function (root) {
'use strict';

const PHI = (1 + Math.sqrt(5)) / 2;
const TAU = 2 * Math.PI;
const D2R = Math.PI / 180;

// ── Seeded RNG ────────────────────────────────────────────────────────────────
function rngFromSeed(seed) {
  const str = String(seed);
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  let a = (h ^= h >>> 16) >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── Vector helpers ────────────────────────────────────────────────────────────
const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const mul = (v, s) => ({ x: v.x * s, y: v.y * s });
const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
function centroid(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p.x; y += p.y; }
  return { x: x / pts.length, y: y / pts.length };
}
function signedArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}
function pointInPoly(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
  }
  return inside;
}
function distToSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  const t = L < 1e-12 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function edgeDist(p, pts) {
  let m = Infinity;
  for (let i = 0; i < pts.length; i++) m = Math.min(m, distToSeg(p, pts[i], pts[(i + 1) % pts.length]));
  return m;
}

// ── Tiling metadata ───────────────────────────────────────────────────────────
// avgArea (edge = 1) lets the size slider mean "about N tiles across" for every tiling.
const KINDS = {
  zh: { name: 'Pentagons', full: 'Zelená Hora — pentagons & thin rhombs', avgArea: 1.333,
        types: { pent: 'Pentagon', rhomb: 'Thin rhomb' } },
  p2: { name: 'P2', full: 'Penrose P2 — kites & darts', avgArea: 1.3143,
        types: { kite: 'Kite', dart: 'Dart' } },
  p3: { name: 'P3', full: 'Penrose P3 — thin & fat rhombs', avgArea: 0.8123,
        types: { fat: 'Fat rhomb', thin: 'Thin rhomb' } },
  // Type 10 convex-pentagon tilings (periodic). Corners mostly join only three tiles,
  // so they use their own pawn-capture and knight rules (sparseCorners).
  t10p2: { name: 'p2 · 2222', full: 'Type 10 pentagons — p2 (2222)', avgArea: 0.85, sparseCorners: true,
           types: { q1: 'Pentagon (class 1)', q2: 'Pentagon (class 2)', q3: 'Mirrored pentagon (class 3)' } },
  t10cmm: { name: 'cmm · 2*22', full: 'Type 10 pentagons — cmm (2*22)', avgArea: 0.875, sparseCorners: true,
            types: { q1: 'Pentagon (class 1)', q2: 'Pentagon (class 2)', q3: 'Pentagon (class 3)' } },
};

// ── Robinson triangles (P2 / P3) ──────────────────────────────────────────────
// A half-tile is {k:'A'|'O', p:[p0,p1,p2]} — A = acute golden triangle (36° apex),
// O = obtuse golden gnomon (108° apex). p0 is always the apex.
//
// P2: p0–p1 is the half-tile's axis (paired with its mirror there).
//   A(a,t,s) → A(s,P,t), A(s,P,Q), O(Q,a,P)   P = a+(t−a)/φ,  Q = a+(s−a)/φ²
//   O(r,h,w) → A(h,r,U), O(U,w,r)             U = h+(w−h)/φ
// P3 (Preshing): p1–p2 (the base) is shared with the mirror half.
//   A(a,b,c) → A(c,P,b), O(P,c,a)             P = a+(b−a)/φ
//   O(a,b,c) → O(R,c,a), O(Q,R,b), A(R,Q,a)   Q = b+(a−b)/φ,  R = b+(c−b)/φ
function deflateP2(tris) {
  const out = [];
  for (const T of tris) {
    const [x, y, z] = T.p;
    if (T.k === 'A') {
      const P = lerp(x, y, 1 / PHI), Q = lerp(x, z, 1 / (PHI * PHI));
      out.push({ k: 'A', p: [z, P, y] }, { k: 'A', p: [z, P, Q] }, { k: 'O', p: [Q, x, P] });
    } else {
      const U = lerp(y, z, 1 / PHI);
      out.push({ k: 'A', p: [y, x, U] }, { k: 'O', p: [U, z, x] });
    }
  }
  return out;
}
function deflateP3(tris) {
  const out = [];
  for (const T of tris) {
    const [A, B, C] = T.p;
    if (T.k === 'A') {
      const P = lerp(A, B, 1 / PHI);
      out.push({ k: 'A', p: [C, P, B] }, { k: 'O', p: [P, C, A] });
    } else {
      const Q = lerp(B, A, 1 / PHI), R = lerp(B, C, 1 / PHI);
      out.push({ k: 'O', p: [R, C, A] }, { k: 'O', p: [Q, R, B] }, { k: 'A', p: [R, Q, A] });
    }
  }
  return out;
}
// Initial "sun" patches, scaled by sc. P2: 5 kites (edge 1·sc after scaling: long φ, short 1).
function sunP2(sc) {
  const out = [], O = { x: 0, y: 0 };
  for (let i = 0; i < 5; i++) {
    const th = i * TAU / 5, T = { x: PHI * sc * Math.cos(th), y: PHI * sc * Math.sin(th) };
    for (const sg of [-1, 1]) {
      const a = th + sg * Math.PI / 5;
      out.push({ k: 'A', p: [O, T, { x: PHI * sc * Math.cos(a), y: PHI * sc * Math.sin(a) }] });
    }
  }
  return out;
}
function sunP3(sc) {
  const out = [], O = { x: 0, y: 0 };
  for (let i = 0; i < 10; i++) {
    let B = { x: sc * Math.cos(i * Math.PI / 5), y: sc * Math.sin(i * Math.PI / 5) };
    let C = { x: sc * Math.cos((i + 1) * Math.PI / 5), y: sc * Math.sin((i + 1) * Math.PI / 5) };
    if (i % 2 === 0) { const t = B; B = C; C = t; }
    out.push({ k: 'A', p: [O, B, C] });
  }
  return out;
}
function ptKey(p) { return Math.round(p.x * 1e5) + ',' + Math.round(p.y * 1e5); }
function segKey(p, q) { const a = ptKey(p), b = ptKey(q); return a < b ? a + '|' + b : b + '|' + a; }

// Generate kites/darts or rhombs covering the disk (cx, cy, R), edge length 1.
function robinsonTiles(kind, cx, cy, R) {
  const isP2 = kind === 'p2';
  const R0 = isP2 ? PHI : 1;             // sun radius in final edge units before scaling
  const need = Math.hypot(cx, cy) + R + 3;
  const k = Math.max(2, Math.ceil(Math.log(need / R0) / Math.log(PHI)));
  const sc = Math.pow(PHI, k);
  let tris = isP2 ? sunP2(sc) : sunP3(sc);
  const deflate = isP2 ? deflateP2 : deflateP3;
  for (let i = 0; i < k; i++) {
    tris = deflate(tris);
    // Prune triangles that cannot reach the disk (children stay inside parents).
    tris = tris.filter(t => {
      const c = centroid(t.p);
      let r = 0;
      for (const p of t.p) r = Math.max(r, Math.hypot(p.x - c.x, p.y - c.y));
      return Math.hypot(c.x - cx, c.y - cy) <= R + r + 1e-9;
    });
  }
  // Pair halves into full tiles.
  const pe = isP2 ? [0, 1] : [1, 2];
  const other = 3 - pe[0] - pe[1];
  const groups = new Map();
  for (const t of tris) {
    const key = segKey(t.p[pe[0]], t.p[pe[1]]) + t.k;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const tiles = [];
  for (const g of groups.values()) {
    if (g.length !== 2) continue;                    // unpaired halves only occur at the patch edge
    const [a, b] = g;
    const pts = [a.p[other], a.p[pe[0]], b.p[other], a.p[pe[1]]];
    const type = isP2 ? (a.k === 'A' ? 'kite' : 'dart') : (a.k === 'A' ? 'thin' : 'fat');
    tiles.push({ type, pts });
  }
  return tiles;
}

// ── Zelená Hora: pentagons + thin rhombs, grown outward with 5-fold symmetry ──
// Only two vertex types are allowed (as on the church floor):
//   P P P t  — three pentagons and a rhomb's 36° tip
//   P P o    — two pentagons and a rhomb's 144° corner
// Forced vertices are completed first; otherwise the nearest open vertex is
// completed preferring a pentagon. The growth closes up without conflicts.
const ZH_ANG = { P: 108, t: 36, o: 144 };
const ZH_WORDS = (() => {
  const s = new Set();
  for (const T of [['P', 'P', 'P', 't'], ['P', 'P', 'o']])
    for (let i = 0; i < T.length; i++) s.add([...T.slice(i), ...T.slice(0, i)].join(''));
  return s;
})();
function zhBuildPoly(v, dir, angles) {
  const pts = [v];
  let p = v, d = dir;
  for (let i = 0; i < angles.length - 1; i++) {
    p = { x: p.x + Math.cos(d * D2R), y: p.y + Math.sin(d * D2R) };
    pts.push(p);
    d += 180 - angles[i + 1];
  }
  return pts;
}
function zhTileAt(v, dir, kind) {
  if (kind === 'P') return { type: 'pent', pts: zhBuildPoly(v, dir, [108, 108, 108, 108, 108]) };
  if (kind === 't') return { type: 'rhomb', pts: zhBuildPoly(v, dir, [36, 144, 36, 144]) };
  return { type: 'rhomb', pts: zhBuildPoly(v, dir, [144, 36, 144, 36]) };
}
function convexOverlap(A, B) {
  for (const P of [A, B]) {
    for (let i = 0; i < P.length; i++) {
      const a = P[i], b = P[(i + 1) % P.length];
      const nx = a.y - b.y, ny = b.x - a.x;
      let mn1 = Infinity, mx1 = -Infinity, mn2 = Infinity, mx2 = -Infinity;
      for (const p of A) { const d = p.x * nx + p.y * ny; if (d < mn1) mn1 = d; if (d > mx1) mx1 = d; }
      for (const p of B) { const d = p.x * nx + p.y * ny; if (d < mn2) mn2 = d; if (d > mx2) mx2 = d; }
      if (mx1 <= mn2 + 1e-7 || mx2 <= mn1 + 1e-7) return false;
    }
  }
  return true;
}
function zhTiles(maxR) {
  const tiles = [], verts = new Map(), grid = new Map(), open = new Set();
  const gk = (x, y) => Math.floor(x / 2) + ',' + Math.floor(y / 2);
  function canPlace(t) {
    const c = centroid(t.pts), gx = Math.floor(c.x / 2), gy = Math.floor(c.y / 2);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const L = grid.get((gx + i) + ',' + (gy + j));
      if (L) for (const id of L) if (convexOverlap(t.pts, tiles[id].pts)) return false;
    }
    return true;
  }
  function addTile(t) {
    const id = tiles.length;
    tiles.push(t);
    const c = centroid(t.pts), g = gk(c.x, c.y);
    if (!grid.has(g)) grid.set(g, []);
    grid.get(g).push(id);
    const n = t.pts.length;
    for (let i = 0; i < n; i++) {
      const v = t.pts[i], prev = t.pts[(i + n - 1) % n], next = t.pts[(i + 1) % n];
      const k = ptKey(v);
      if (!verts.has(k)) verts.set(k, { pos: v, c: [] });
      const a1 = Math.atan2(next.y - v.y, next.x - v.x) / D2R;
      const a2 = Math.atan2(prev.y - v.y, prev.x - v.x) / D2R;
      const span = ((a2 - a1) % 360 + 360) % 360;
      const kind = t.type === 'pent' ? 'P' : (Math.abs(span - 36) < 1 ? 't' : 'o');
      verts.get(k).c.push({ s: ((a1 % 360) + 360) % 360, span, kind });
      open.add(k);
    }
  }
  function analyse(v) {
    const c = v.c.slice().sort((a, b) => a.s - b.s);
    const gaps = [];
    for (let i = 0; i < c.length; i++) {
      const end = c[i].s + c[i].span;
      const nx = c[(i + 1) % c.length].s + (i + 1 === c.length ? 360 : 0);
      if (nx - end > 0.5) gaps.push({ start: end % 360, size: nx - end, idx: i });
    }
    return { c, gaps };
  }
  function completions(an) {
    if (an.gaps.length !== 1) return null;
    const g = an.gaps[0], c = an.c, n = c.length, word = [];
    for (let i = 1; i <= n; i++) word.push(c[(g.idx + i) % n].kind);
    const out = [];
    (function rec(seq, rem) {
      if (Math.abs(rem) < 0.5) { if (ZH_WORDS.has([...word, ...seq].join(''))) out.push(seq.slice()); return; }
      for (const k of ['P', 't', 'o']) if (ZH_ANG[k] <= rem + 0.5) { seq.push(k); rec(seq, rem - ZH_ANG[k]); seq.pop(); }
    })([], g.size);
    return out;
  }
  function placeSym(t) {
    const seen = new Set();
    for (let r = 0; r < 5; r++) {
      const a = r * TAU / 5, ca = Math.cos(a), sa = Math.sin(a);
      const tt = { type: t.type, pts: t.pts.map(p => ({ x: p.x * ca - p.y * sa, y: p.x * sa + p.y * ca })) };
      const k = ptKey(centroid(tt.pts));
      if (seen.has(k)) continue;
      seen.add(k);
      if (!canPlace(tt)) return false;
      addTile(tt);
    }
    return true;
  }
  const R0 = 1 / (2 * Math.sin(Math.PI / 5));
  const seedPts = [];
  for (let i = 0; i < 5; i++) seedPts.push({ x: R0 * Math.cos(Math.PI / 2 + i * TAU / 5), y: R0 * Math.sin(Math.PI / 2 + i * TAU / 5) });
  addTile({ type: 'pent', pts: seedPts });
  for (let step = 0; step < 100000; step++) {
    let best = null;
    for (const k of open) {
      const v = verts.get(k);
      const r = Math.hypot(v.pos.x, v.pos.y);
      if (r > maxR) continue;
      const an = analyse(v);
      if (an.gaps.length === 0) { open.delete(k); continue; }
      const comps = completions(an);
      if (!comps || comps.length === 0) continue;   // cannot complete here; leave as boundary
      const score = (comps.length === 1 ? 0 : 1000) + r;
      if (!best || score < best.score) best = { v, an, comps, score };
    }
    if (!best) break;
    const seq = best.comps.length === 1 ? best.comps[0] : (best.comps.find(s => s[0] === 'P') || best.comps[0]);
    if (!placeSym(zhTileAt(best.v.pos, best.an.gaps[0].start, seq[0]))) break;
  }
  return tiles;
}

// ── Type 10 pentagons (Richard E. James III, 1975) ───────────────────────────
// Angles E = 90°, A = 180°−δ, B = 90°+δ/2, C = 180°−δ/2, D = δ;
// sides a = EA = e = DE = 1 = b + d, with b = AB, c = BC, d = CD.
// δ = 90° is a unit square with one corner cut off: the cmm (2*22) tiling. Any other δ
// (roughly 55°–125°) gives the p2 (2222) tiling. It is 3-isohedral with six tiles per
// period, and not edge-to-edge: the mirrored class (q3) has another tile's A and D
// corners meeting in the middle of both of its long sides.
function t10Canon(deg) {
  const dl = deg * D2R;
  const u1 = { x: Math.cos(dl), y: Math.sin(dl) }, u2 = { x: -Math.sin(dl / 2), y: Math.cos(dl / 2) };
  const u3 = { x: -Math.sin(dl), y: Math.cos(dl) };
  // b·u1 + c·u2 + (1−b)·u3 = D − A = (−1, 1)
  const m00 = u1.x - u3.x, m01 = u2.x, m10 = u1.y - u3.y, m11 = u2.y;
  const r0 = -1 - u3.x, r1 = 1 - u3.y, det = m00 * m11 - m01 * m10;
  const b = (r0 * m11 - m01 * r1) / det, c = (m00 * r1 - r0 * m10) / det;
  const B = { x: 1 + b * u1.x, y: b * u1.y };
  return [{ x: 0, y: 0 }, { x: 1, y: 0 }, B, add(B, mul(u2, c)), { x: 0, y: 1 }];   // E A B C D
}
// One period, reconstructed from the published cmm tiling and checked for every δ:
// tile k has handedness T10_HAND[k] and class T10_TYPE[k]. Recipe [from, to, vi, vi2, vj, vj2]:
// tile `to` puts its corner vj on corner vi of tile `from`, with its edge vj→vj2 along the
// edge vi→vi2 (corners 0..4 = E A B C D). Tiles 6 and 7 are tile 0 shifted by the two
// lattice vectors.
const T10_HAND = [-1, -1, 1, -1, -1, 1];
const T10_TYPE = ['q1', 'q1', 'q3', 'q2', 'q2', 'q3'];
const T10_STEPS = [[0, 2, 2, 1, 0, 4], [2, 3, 2, 3, 2, 3], [3, 6, 1, 0, 4, 0], [2, 5, 3, 4, 4, 3],
                   [5, 7, 0, 1, 3, 4], [0, 1, 3, 2, 2, 3], [0, 4, 1, 0, 4, 0]];
function t10Place(cp, hand, vj, vj2, P, dir) {
  const M = p => (hand > 0 ? p : { x: p.x, y: -p.y });
  const w0 = M(cp[vj]), w1 = M(cp[vj2]);
  const th = Math.atan2(dir.y, dir.x) - Math.atan2(w1.y - w0.y, w1.x - w0.x);
  const cs = Math.cos(th), sn = Math.sin(th);
  const R = p => ({ x: cs * p.x - sn * p.y, y: sn * p.x + cs * p.y });
  const t = sub(P, R(w0));
  return cp.map(p => add(R(M(p)), t));
}
function t10Cell(deg) {
  const cp = t10Canon(deg), pos = [];
  pos[0] = t10Place(cp, T10_HAND[0], 0, 1, { x: 0, y: 0 }, { x: 1, y: 0 });
  for (const [i, j, vi, vi2, vj, vj2] of T10_STEPS)
    pos[j] = t10Place(cp, T10_HAND[j % 6], vj, vj2, pos[i][vi], sub(pos[i][vi2], pos[i][vi]));
  return {
    tiles: pos.slice(0, 6),
    v1: sub(pos[6][0], pos[0][0]), v2: sub(pos[7][0], pos[0][0]),
    centre: lerp(pos[0][2], pos[0][3], 0.5),      // a 2-fold rotation centre (middle of edge c)
  };
}
// Tiles whose centroid lies within R of (cx, cy).
function t10Tiles(deg, cx, cy, R) {
  const cell = t10Cell(deg), out = [];
  const det = cell.v1.x * cell.v2.y - cell.v1.y * cell.v2.x;
  // lattice coordinates of the centre, and a range wide enough to cover the disk
  const li = ((cx - cell.centre.x) * cell.v2.y - (cy - cell.centre.y) * cell.v2.x) / det;
  const lj = ((cy - cell.centre.y) * cell.v1.x - (cx - cell.centre.x) * cell.v1.y) / det;
  const span = Math.ceil((R + 3) / Math.min(Math.abs(det) / Math.hypot(cell.v1.x, cell.v1.y),
                                             Math.abs(det) / Math.hypot(cell.v2.x, cell.v2.y))) + 1;
  for (let i = Math.floor(li) - span; i <= Math.ceil(li) + span; i++)
    for (let j = Math.floor(lj) - span; j <= Math.ceil(lj) + span; j++) {
      const sh = add(mul(cell.v1, i), mul(cell.v2, j));
      cell.tiles.forEach((poly, k) => {
        const pts = poly.map(p => add(p, sh)), c = centroid(pts);
        if (Math.hypot(c.x - cx, c.y - cy) <= R) out.push({ type: T10_TYPE[k], pts });
      });
    }
  return out;
}

// ── Board construction ────────────────────────────────────────────────────────
// Board coordinates: x right, y down, square [0,S]×[0,S]. Every polygon is stored
// with positive signed area; corner i's interior sector runs (in increasing atan2
// angle) from the direction of vertex i+1 to the direction of vertex i−1.
function makeBoard(opts) {
  const kind = KINDS[opts.kind] ? opts.kind : 'p3';
  const N = Math.max(4, Math.min(30, Math.round(opts.size || 10)));
  const seed = String(opts.seed == null ? 'penrose' : opts.seed);
  const rng = rngFromSeed(kind + ':' + seed);
  const isT10 = kind === 't10p2' || kind === 't10cmm';
  // Type 10: the seed picks the corner angle δ (p2 only), one of the four classes of
  // 2-fold rotation centre to put at the board's middle (so the board is 180°-symmetric:
  // both armies face identical terrain), and a rotation (quarter turns for cmm, whose
  // tiles are axis-aligned squares with a corner cut off).
  let t10 = null;
  if (isT10) {
    let deg = 90;
    if (kind === 't10p2') { const u = rng(); deg = u < 0.5 ? 66 + u * 2 * 18 : 96 + (u - 0.5) * 2 * 18; }
    const cellT = t10Cell(deg), k = Math.floor(rng() * 4);
    const c0 = add(cellT.centre, add(mul(cellT.v1, (k & 1) / 2), mul(cellT.v2, (k >> 1) / 2)));
    t10 = { deg, centre: c0, area: Math.abs(signedArea(cellT.tiles[0])) };
  }
  const cell = Math.sqrt(isT10 ? t10.area : KINDS[kind].avgArea);
  const S = N * cell, half = S / 2;
  const diskR = half * Math.SQRT2 + 2.5;

  // Seeded window: P2/P3 roam far from the 5-fold centre; ZH stays near its rosette.
  let cx, cy, theta;
  if (isT10) {
    cx = t10.centre.x; cy = t10.centre.y;
    theta = kind === 't10cmm' ? Math.floor(rng() * 4) * TAU / 4 : rng() * TAU;
  } else {
    const offA = rng() * TAU;
    const offR = kind === 'zh' ? rng() * 0.18 * S : (0.5 + rng() * 2.5) * S + 4;
    theta = rng() * TAU;
    cx = offR * Math.cos(offA); cy = offR * Math.sin(offA);
  }

  let raw = isT10 ? t10Tiles(t10.deg, cx, cy, diskR)
    : kind === 'zh' ? zhTiles(Math.hypot(cx, cy) + diskR) : robinsonTiles(kind, cx, cy, diskR);

  // Rotate / translate into the board square and keep tiles whose centre lies inside.
  const ct = Math.cos(-theta), st = Math.sin(-theta);
  let tiles = [];
  for (const t of raw) {
    let pts = t.pts.map(p => {
      const x = p.x - cx, y = p.y - cy;
      return { x: x * ct - y * st + half, y: x * st + y * ct + half };
    });
    const c = centroid(pts);
    if (c.x < 0 || c.x > S || c.y < 0 || c.y > S) continue;
    if (signedArea(pts) < 0) pts = pts.reverse();
    tiles.push({ type: t.type, pts });
  }

  // Shared vertex ids (snap within 1e-6).
  const vIndex = new Map(), verts = [];
  function vid(p) {
    const gx = Math.round(p.x * 1e4), gy = Math.round(p.y * 1e4);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
      const L = vIndex.get((gx + i) + ',' + (gy + j));
      if (L) for (const id of L) if (Math.abs(verts[id].x - p.x) < 1e-6 && Math.abs(verts[id].y - p.y) < 1e-6) return id;
    }
    const id = verts.length;
    verts.push({ x: p.x, y: p.y, fan: [], full: false });
    const k = gx + ',' + gy;
    if (!vIndex.has(k)) vIndex.set(k, []);
    vIndex.get(k).push(id);
    return id;
  }
  for (const t of tiles) t.v = t.pts.map(vid);

  // T-junctions: a corner lying inside another tile's edge splits that edge, so every
  // edge is shared by exactly two tiles. The inserted corner is straight (180°) and is
  // flagged in t.straight (no bishop line starts there).
  for (const t of tiles) {
    const pts = [], v = [], straight = [];
    for (let i = 0; i < t.pts.length; i++) {
      const p = t.pts[i], q = t.pts[(i + 1) % t.pts.length];
      pts.push(p); v.push(t.v[i]); straight.push(false);
      const L = Math.hypot(q.x - p.x, q.y - p.y), mid = [];
      const gx0 = Math.round(Math.min(p.x, q.x) * 1e4) - 1, gx1 = Math.round(Math.max(p.x, q.x) * 1e4) + 1;
      const gy0 = Math.round(Math.min(p.y, q.y) * 1e4) - 1, gy1 = Math.round(Math.max(p.y, q.y) * 1e4) + 1;
      // scan candidate vertices: any vertex of the board within the edge's bounding box
      for (const w of verts) {
        const wx = Math.round(w.x * 1e4), wy = Math.round(w.y * 1e4);
        if (wx < gx0 || wx > gx1 || wy < gy0 || wy > gy1) continue;
        const s = ((w.x - p.x) * (q.x - p.x) + (w.y - p.y) * (q.y - p.y)) / (L * L);
        const off = Math.abs((w.x - p.x) * (q.y - p.y) - (w.y - p.y) * (q.x - p.x)) / L;
        if (s > 1e-6 && s < 1 - 1e-6 && off < 1e-6) mid.push({ s, w });
      }
      mid.sort((a, b) => a.s - b.s);
      for (const { w } of mid) { pts.push({ x: w.x, y: w.y }); v.push(verts.indexOf(w)); straight.push(true); }
    }
    t.pts = pts; t.v = v; t.straight = straight;
  }

  // Keep only the largest edge-connected component.
  function edgeMapOf(ts) {
    const m = new Map();
    ts.forEach((t, ti) => {
      for (let i = 0; i < t.v.length; i++) {
        const a = t.v[i], b = t.v[(i + 1) % t.v.length];
        const k = a < b ? a + '_' + b : b + '_' + a;
        if (!m.has(k)) m.set(k, []);
        m.get(k).push([ti, i]);
      }
    });
    return m;
  }
  {
    const em = edgeMapOf(tiles), nb = tiles.map(() => []);
    for (const L of em.values()) if (L.length === 2) { nb[L[0][0]].push(L[1][0]); nb[L[1][0]].push(L[0][0]); }
    const comp = new Array(tiles.length).fill(-1);
    let best = -1, bestSize = 0;
    for (let s = 0; s < tiles.length; s++) {
      if (comp[s] >= 0) continue;
      const q = [s]; comp[s] = s; let size = 0;
      while (q.length) { const u = q.pop(); size++; for (const w of nb[u]) if (comp[w] < 0) { comp[w] = s; q.push(w); } }
      if (size > bestSize) { bestSize = size; best = s; }
    }
    tiles = tiles.filter((t, i) => comp[i] === best);
  }

  // Stable ids: top-to-bottom, left-to-right.
  tiles.forEach(t => { t.c = centroid(t.pts); });
  tiles.sort((a, b) => (Math.round(a.c.y * 4) - Math.round(b.c.y * 4)) || (a.c.x - b.c.x));
  tiles.forEach((t, i) => { t.id = i; t.n = t.pts.length; });

  // Edge neighbours.
  const em = edgeMapOf(tiles);
  for (const t of tiles) { t.e = new Array(t.n).fill(-1); t.ei = new Array(t.n).fill(-1); }
  for (const L of em.values()) {
    if (L.length !== 2) continue;
    const [[a, ai], [b, bi]] = L;
    tiles[a].e[ai] = b; tiles[a].ei[ai] = bi;
    tiles[b].e[bi] = a; tiles[b].ei[bi] = ai;
  }

  // Vertex fans: tiles around each vertex in angular order.
  for (const v of verts) { v.fan = []; v.full = false; }
  for (const t of tiles) {
    for (let i = 0; i < t.n; i++) {
      const v = verts[t.v[i]], nx = t.pts[(i + 1) % t.n], pv = t.pts[(i + t.n - 1) % t.n];
      const a0 = Math.atan2(nx.y - v.y, nx.x - v.x);
      const a1 = Math.atan2(pv.y - v.y, pv.x - v.x);
      const span = ((a1 - a0) % TAU + TAU) % TAU;
      v.fan.push({ t: t.id, ci: i, a0: (a0 + TAU) % TAU, span });
    }
  }
  for (const v of verts) {
    v.fan.sort((p, q) => p.a0 - q.a0);
    const tot = v.fan.reduce((s, f) => s + f.span, 0);
    v.full = Math.abs(tot - TAU) < 1e-6;
  }

  // Corner-only neighbours and king neighbours.
  for (const t of tiles) {
    const en = new Set(t.e.filter(x => x >= 0));
    const cn = new Set();
    for (const vi of t.v) for (const f of verts[vi].fan) if (f.t !== t.id && !en.has(f.t)) cn.add(f.t);
    t.en = [...en];
    t.cn = [...cn];
    t.kn = [...en, ...cn];
  }

  // Label point: interior point farthest from the edges (darts are concave).
  for (const t of tiles) {
    let best = t.c, bestD = pointInPoly(t.c.x, t.c.y, t.pts) ? edgeDist(t.c, t.pts) : -1;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of t.pts) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); }
    const G = 14;
    for (let i = 1; i < G; i++) for (let j = 1; j < G; j++) {
      const p = { x: minX + (maxX - minX) * i / G, y: minY + (maxY - minY) * j / G };
      if (!pointInPoly(p.x, p.y, t.pts)) continue;
      const d = edgeDist(p, t.pts);
      if (d > bestD + 1e-9) { bestD = d; best = p; }
    }
    t.lp = best; t.lr = Math.max(0.05, bestD);
  }

  const adj = new Map();
  for (const t of tiles) adj.set(t.id, new Set(t.en));

  const board = { kind, N, S, cell, seed, tiles, verts, adj, theta, t10 };
  board.lineCache = new Map();
  return board;
}

// ── Straight lines ────────────────────────────────────────────────────────────
// A line leaves a tile through an edge ({k:'e',i}) or a corner ({k:'v',i}).
//  • Through a tile it leaves by the feature opposite to where it came in:
//      quadrilateral: edge → opposite edge, corner → opposite corner
//      pentagon:      edge → opposite corner, corner → opposite edge
//  • Across an edge it enters the neighbour.
//  • Across a corner it enters the tile directly opposite: of the d−1 other tiles
//    around that corner, the middle one (two middles → the line splits). A corner
//    with only edge-neighbours around it (3 tiles) or on the board rim stops the line.
function oppositeFeature(n, entry) {
  if (n % 2 === 0) return { k: entry.k, i: (entry.i + n / 2) % n };
  if (entry.k === 'e') return { k: 'v', i: (entry.i + (n + 1) / 2) % n };
  return { k: 'e', i: (entry.i + (n - 1) / 2) % n };
}
// dir (optional): local travel direction, used to choose between two equally-opposite
// tiles. ideal (optional): {o, d} the true straight line from the start, used when the
// line runs exactly along the edge between the two candidates.
function acrossCorner(board, cur, vId, dir, ideal) {
  const v = board.verts[vId];
  if (!v.full) return [];
  const fan = v.fan, d = fan.length;
  const j = fan.findIndex(f => f.t === cur);
  if (j < 0) return [];
  const m = d - 1;
  const cur_t = board.tiles[cur];
  const cand = (m % 2 === 1 ? [(m - 1) / 2] : [m / 2 - 1, m / 2])
    .map(k => fan[(j + 1 + k) % d])
    .filter(f => f.t !== cur && !cur_t.en.includes(f.t));
  if (cand.length < 2 || !dir) return cand.map(f => f.t);
  // Two middles: take the one the line points into.
  const ang = Math.atan2(dir.y, dir.x);
  const inside = f => { const rel = ((ang - f.a0) % TAU + TAU) % TAU; return rel > 1e-7 && rel < f.span - 1e-7; };
  const hit = cand.filter(inside);
  if (hit.length === 1) return [hit[0].t];
  if (hit.length === 0) {
    const dist = f => { const rel = ((ang - f.a0) % TAU + TAU) % TAU; return Math.min(Math.abs(rel), Math.abs(TAU - rel), Math.abs(rel - f.span), Math.abs(TAU - rel + f.span)); };
    const d0 = dist(cand[0]), d1 = dist(cand[1]);
    if (Math.abs(d0 - d1) > 1e-7) return [d0 < d1 ? cand[0].t : cand[1].t];
  }
  // Exactly along their shared edge: stay closest to the true straight line.
  if (!ideal) return [cand[0].t];
  const off = f => {
    const c = board.tiles[f.t].c;
    return Math.abs((c.x - ideal.o.x) * ideal.d.y - (c.y - ideal.o.y) * ideal.d.x) / Math.hypot(ideal.d.x, ideal.d.y);
  };
  const o0 = off(cand[0]), o1 = off(cand[1]);
  return [o1 < o0 - 1e-6 ? cand[1].t : cand[0].t];
}
// Returns a forest: [{t, kids:[...]}] of tiles along the line(s) leaving `start` via `exit`.
// Ruler-straight ray (used for kites & darts, whose opposite sides are not parallel):
// from the start tile's centre towards the midpoint of edge i or corner i, visiting
// every tile it crosses. Passing within CORNER_EPS of a corner counts as crossing it.
const CORNER_EPS = 0.04;
// Where a ray starts and which way it points.
//  'ray':  from the tile's label point towards the edge's midpoint / the corner.
//  'perp': straight out of the tile: perpendicular to the edge (from the label point when
//          that line crosses the edge well inside it, else from the edge's midpoint), or
//          along the corner's angle bisector. On the cmm board this gives exact rows and
//          columns that never run along tile edges.
function rayStart(board, s0, exit, mode) {
  const unit = v => { const L = Math.hypot(v.x, v.y); return { x: v.x / L, y: v.y / L }; };
  if (mode === 'perp') {
    if (exit.k === 'e') {
      const p = s0.pts[exit.i], q = s0.pts[(exit.i + 1) % s0.n], e = sub(q, p), L = Math.hypot(e.x, e.y);
      const mid = lerp(p, q, 0.5);
      let n = unit({ x: e.y, y: -e.x });
      if ((mid.x - s0.c.x) * n.x + (mid.y - s0.c.y) * n.y < 0) n = mul(n, -1);
      const s = ((s0.lp.x - p.x) * e.x + (s0.lp.y - p.y) * e.y) / L;   // foot of the label point, along the edge
      const o = s > 2 * CORNER_EPS && s < L - 2 * CORNER_EPS ? s0.lp : sub(mid, mul(n, 1e-4));
      return { o, d: n };
    }
    const a = s0.pts[exit.i];
    const u1 = unit(sub(s0.pts[(exit.i + 1) % s0.n], a)), u2 = unit(sub(s0.pts[(exit.i + s0.n - 1) % s0.n], a));
    const d = unit(mul(add(u1, u2), -1));
    return { o: sub(a, mul(d, 1e-4)), d };
  }
  const o = s0.lp;
  let aim;
  if (exit.k === 'e') { const p = s0.pts[exit.i], q = s0.pts[(exit.i + 1) % s0.n]; aim = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; }
  else aim = s0.pts[exit.i];
  const L = Math.hypot(aim.x - o.x, aim.y - o.y);
  return { o, d: { x: (aim.x - o.x) / L, y: (aim.y - o.y) / L } };
}
function rayLine(board, start, exit, mode) {
  const T = board.tiles, V = board.verts;
  const { o, d } = rayStart(board, T[start], exit, mode);
  const path = [], seen = new Set([start]);
  let cur = start, tFrom = 0;
  for (let step = 0; step < 120; step++) {
    const t = T[cur];
    // first boundary crossing of the ray after tFrom
    let best = Infinity, bestEdge = -1;
    for (let i = 0; i < t.n; i++) {
      const a = t.pts[i], b = t.pts[(i + 1) % t.n];
      const ex = b.x - a.x, ey = b.y - a.y;
      const den = d.x * ey - d.y * ex;
      if (Math.abs(den) < 1e-12) continue;
      const wx = a.x - o.x, wy = a.y - o.y;
      const tt = (wx * ey - wy * ex) / den;          // along ray
      const u = (wx * d.y - wy * d.x) / den;         // along edge
      if (tt > tFrom + 1e-7 && u >= -1e-9 && u <= 1 + 1e-9 && tt < best) { best = tt; bestEdge = i; }
    }
    if (bestEdge < 0) break;
    const X = { x: o.x + d.x * best, y: o.y + d.y * best };
    // near a corner?
    let corner = -1;
    for (let i = 0; i < t.n; i++) if (Math.hypot(t.pts[i].x - X.x, t.pts[i].y - X.y) < CORNER_EPS) { corner = i; break; }
    let next = -1, tNext = best;
    if (corner >= 0) {
      const v = V[t.v[corner]];
      if (!v.full) break;
      const ang = Math.atan2(d.y, d.x);
      let bestF = null, bestScore = Infinity;
      for (const f of v.fan) {
        const rel = ((ang - f.a0) % TAU + TAU) % TAU;
        const score = rel <= f.span ? -Math.min(rel, f.span - rel) : Math.min(rel - f.span, TAU - rel);
        if (score < bestScore - 1e-9) { bestScore = score; bestF = f; }
      }
      if (!bestF) break;
      next = bestF.t;
      tNext = (v.x - o.x) * d.x + (v.y - o.y) * d.y;
    } else {
      next = t.e[bestEdge];
    }
    if (next < 0 || next === cur) break;
    if (!seen.has(next)) { seen.add(next); path.push(next); }
    cur = next; tFrom = tNext;
  }
  // as a forest (single chain)
  let forest = [];
  for (let i = path.length - 1; i >= 0; i--) forest = [{ t: path[i], kids: forest }];
  return forest;
}

// Which line rule a tiling uses for edge-started (rook) and corner-started (bishop) lines.
//   zh: 'through' both — straight through the middle of every tile (exact for pentagons/rhombs)
//   p2: 'ray' both    — kites/darts have no parallel sides, so lines are ruler-straight rays
//   p3: rook 'ribbon' (opposite, parallel edges), bishop 'ray'
//   t10p2 / t10cmm: 'perp' both — straight out through each side / along each corner's bisector
function lineMode(board, k) {
  if (board.kind === 'p2') return 'ray';
  if (board.kind === 'p3') return k === 'e' ? 'ribbon' : 'ray';
  if (board.kind === 't10p2' || board.kind === 't10cmm') return 'perp';
  return 'through';
}
function lineFrom(board, start, exit) {
  const key = start + ':' + exit.k + exit.i;
  if (board.lineCache.has(key)) return board.lineCache.get(key);
  const mode = lineMode(board, exit.k);
  if (mode === 'ray' || mode === 'perp') { const f = rayLine(board, start, exit, mode); board.lineCache.set(key, f); return f; }
  const T = board.tiles, V = board.verts;
  const seen = new Set();
  let budget = 400;
  function cross(cur, ex, from, depth) {
    const res = [];
    if (depth > 80 || budget <= 0) return res;
    let targets, at;
    const t = T[cur];
    if (ex.k === 'e') {
      const nb = t.e[ex.i];
      if (nb < 0) return res;
      const p = t.pts[ex.i], q = t.pts[(ex.i + 1) % t.n];
      at = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
      targets = [{ t: nb, entry: { k: 'e', i: t.ei[ex.i] } }];
    } else {
      const vId = t.v[ex.i];
      at = V[vId];
      const dir = { x: at.x - from.x, y: at.y - from.y };
      targets = acrossCorner(board, cur, vId, dir, ideal).map(u => ({ t: u, entry: { k: 'v', i: T[u].v.indexOf(vId) } }));
    }
    for (const tg of targets) {
      if (tg.t === start) continue;
      const sk = tg.t + ':' + tg.entry.k + tg.entry.i;
      if (seen.has(sk)) continue;
      seen.add(sk);
      budget--;
      const node = { t: tg.t, kids: [] };
      res.push(node);
      node.kids = cross(tg.t, oppositeFeature(T[tg.t].n, tg.entry), { x: at.x, y: at.y }, depth + 1);
    }
    return res;
  }
  const s0 = T[start], c0 = s0.c;
  let aim;
  if (exit.k === 'e') { const p = s0.pts[exit.i], q = s0.pts[(exit.i + 1) % s0.n]; aim = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }; }
  else aim = s0.pts[exit.i];
  const ideal = { o: c0, d: { x: aim.x - c0.x, y: aim.y - c0.y } };
  const forest = cross(start, exit, c0, 0);
  board.lineCache.set(key, forest);
  return forest;
}
// All rook-style (start through an edge) or bishop-style (start through a corner) lines.
function linesOf(board, tileId, kind) {
  const t = board.tiles[tileId], out = [];
  for (let i = 0; i < t.n; i++) {
    if (kind !== 'edge' && t.straight[i]) continue;   // a T-junction is not a corner of this tile
    const f = lineFrom(board, tileId, { k: kind === 'edge' ? 'e' : 'v', i });
    if (f.length) out.push(f);
  }
  return out;
}
// Flatten a forest into a set of tile ids (ignoring blocking).
function forestTiles(forest, out) {
  out = out || new Set();
  for (const n of forest) { out.add(n.t); forestTiles(n.kids, out); }
  return out;
}

// BFS distances (bounded) over a neighbour accessor.
function bfs(board, start, nbOf, maxD) {
  const dist = new Map([[start, 0]]);
  let frontier = [start];
  for (let d = 1; d <= maxD; d++) {
    const next = [];
    for (const u of frontier) for (const w of nbOf(board.tiles[u])) if (!dist.has(w)) { dist.set(w, d); next.push(w); }
    frontier = next;
  }
  return dist;
}
// Knight: exactly 2 king-steps away and exactly 3 edge-steps away (on a square grid
// that is precisely the 8 knight squares).
// On tilings where corners almost always join just three tiles (sparseCorners), king
// steps and edge steps coincide and that rule finds almost nothing, so the knight uses
// the hexagonal-chess rule instead: tiles exactly 3 edge-steps away that are on none of
// its own rook or bishop lines. On a square board this rule also gives exactly the 8
// knight squares; on a hexagonal board it gives Gliński's 12.
function knightTargets(board, tileId) {
  const t = board.tiles[tileId];
  if (t._kn) return t._kn;
  const res = [];
  if (KINDS[board.kind].sparseCorners) {
    const onLine = forestTiles(linesOf(board, tileId, 'edge').flat());
    forestTiles(linesOf(board, tileId, 'corner').flat(), onLine);
    for (const [id, d] of bfs(board, tileId, x => x.en, 3)) if (d === 3 && !onLine.has(id)) res.push(id);
  } else {
    const dk = bfs(board, tileId, x => x.kn, 2), de = bfs(board, tileId, x => x.en, 3);
    for (const [id, d] of dk) if (d === 2 && de.get(id) === 3) res.push(id);
  }
  t._kn = res;
  return res;
}

// Angle (radians) between the step from tile a to tile b and a direction vector.
function stepAngle(board, a, b, dir) {
  const A = board.tiles[a].c, B = board.tiles[b].c;
  const dx = B.x - A.x, dy = B.y - A.y;
  const c = (dx * dir.x + dy * dir.y) / (Math.hypot(dx, dy) * Math.hypot(dir.x, dir.y));
  return Math.acos(Math.max(-1, Math.min(1, c)));
}

function tileAt(board, x, y) {
  for (const t of board.tiles) if (pointInPoly(x, y, t.pts)) return t;
  return null;
}

const api = {
  PHI, KINDS, rngFromSeed, makeBoard, lineFrom, linesOf, lineMode, forestTiles, acrossCorner,
  oppositeFeature, knightTargets, bfs, stepAngle, tileAt, centroid, pointInPoly, rayStart,
  // exposed for tests
  _robinsonTiles: robinsonTiles, _zhTiles: zhTiles, _t10Cell: t10Cell, _t10Tiles: t10Tiles, _t10Canon: t10Canon,
};
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else root.Tiling = api;
})(typeof window !== 'undefined' ? window : this);
