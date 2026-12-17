# Tiling Chess — Requirements Spec

## Overview

Two browser pages built on five non-square tilings:

| Key  | Tiling | Tiles | Notes |
|------|--------|-------|-------|
| `zh` | **Zelená Hora**: regular pentagons + thin 36° rhombs | pentagon, thin rhomb | Replaces Penrose P1. Based on the 18th-century floor at the Pilgrimage Church of St John of Nepomuk, Zelená Hora (Czech Republic). Not a Penrose tiling. |
| `p2` | **Penrose P2** | kite, dart | |
| `p3` | **Penrose P3** | fat rhomb, thin rhomb | |
| `t10p2` | **Type 10 pentagons, p2 (2222)** | one convex pentagon and its mirror image | Richard James's 1975 pentagon in its general form. Periodic. The seed picks the pentagon's shape. |
| `t10cmm` | **Type 10 pentagons, cmm (2*22)** | a square with one corner cut off | The same tiling with D = 90°. Periodic. |

- **`index.html`** is the tiling explorer: it shows the board graph and the lines pieces move along.
- **`game.html`** plays **chess** on any of the five tilings, in two-player or vs-AI mode, with a rules sidebar that explains and draws how each rule converts. (Checkers was removed.)

---

## Shared controls (both pages)

- **Tiling toggle:** Zelená Hora / Penrose P2 / Penrose P3 / p2 · 2222 / cmm · 2*22.
- **Size slider:** about N tiles across a square board.
  - Demo page: N = 4–30.
  - Game page: N = 8–20.
- **Seed:**
  - The seed sets which patch of the infinite tiling is used, its rotation, and the crop (for Type 10 p2 also the pentagon's shape).
  - It is shown on the page and has a **New seed** button.
  - The URL hash stores the state, so links are shareable: `#seed=…&t=zh|p2|p3|t10p2|t10cmm&n=…` (the game page adds `ai=1`).
- **Navigation:** each page links to the other, carrying the seed and tiling.

---

## Tiling generation (`tiling.js`)

### Penrose P2 / P3

- Robinson-triangle deflation from a 10-triangle "sun".
  - The triangles are pruned to a disk around a seeded window at each step, which keeps generation fast.
- **P3** uses the standard rules (Preshing). Half-tiles pair along their base.
- **P2** uses the kite/dart half-tile rules:
  - `A(a,t,s) → A(s,P,t), A(s,P,Q), O(Q,a,P)`, where `P = a+(t−a)/φ` and `Q = a+(s−a)/φ²`.
  - `O(r,h,w) → A(h,r,U), O(U,w,r)`, where `U = h+(w−h)/φ`.
  - Half-tiles pair along their axis.
- Half-tiles are merged **only with their true partner** across the pairing edge; unpaired halves at the patch edge are dropped.
  - The old code merged halves across any shared edge, which produced malformed tiles. That was the original bug.
- The window centre is far from the sun's centre (seeded), so different seeds give different-looking patches.

### Zelená Hora (pentagons + thin rhombs)

- Growth by constraint, starting from a central pentagon. Placement is 5-fold symmetric, so the rosette centre matches the church floor.
- The only allowed vertex configurations are:
  - 3 pentagons + a rhomb's 36° tip;
  - 2 pentagons + a rhomb's 144° corner.
- Forced vertices are filled first. Overlaps are rejected with a convex SAT test.
- The seeded window stays near the rosette.

### Type 10 pentagons (p2 and cmm)

- The pentagon (Richard E. James III, 1975):
  - angles E = 90°, A = 180° − D, B = 90° + D/2, C = 180° − D/2, with D free;
  - sides EA = DE = AB + CD.
- D = 90° gives a unit square with one corner cut off at 45°: the **cmm (2\*22)** tiling. Any other D (about 55°–125°) gives the **p2 (2222)** tiling.
  - For p2 the seed picks D from 66°–84° or 96°–114°, so the board never looks almost like cmm.
- **Construction:**
  - The 6-tile period was reconstructed from the published cmm picture.
  - Of the 64 ways to label each tile's corners or mirror it, exactly one (and its overall mirror image) stays consistent when D ≠ 90°.
  - That labelling is stored as a short placement recipe: each tile is placed by matching one corner and edge of an already placed tile.
  - The result was verified gap- and overlap-free for D from 56° to 124°.
- **Structure:**
  - 3-isohedral: three classes of tile, shaded differently. The third class is the mirror image.
  - Not edge-to-edge: two neighbours' corners (A and D) meet halfway along both long sides of each mirrored tile.
  - Every corner joins three tiles, except the centres of the 2×2 blocks, which join four.
- **Window:**
  - The board is centred on a 2-fold rotation centre (the seed picks one of the four classes), so every Type 10 board is symmetric under a half turn and both armies face identical terrain.
  - Rotation: random for p2; quarter turns for cmm, so its tiles stay axis-aligned.

### Board

- A random rotation, then a square crop `[0,S]²` by tile centroid, keeping the largest edge-connected component.
  - `S = N·√(average tile area)`, so N is roughly the number of tiles across.
- **Graph:**
  - Vertices are snapped together.
  - Each tile stores:
    - `en`: edge-neighbours (tiles sharing a full edge);
    - `cn`: corner-only neighbours;
    - `kn`: `en ∪ cn`.
  - Each vertex stores its fan of tiles in angular order, and whether it is fully surrounded.
- **T-junctions:** a corner lying inside another tile's edge splits that edge, so every edge is shared by exactly two tiles. The inserted corner is flagged as straight, and no bishop line starts there.
- Each tile has a label point (the interior point farthest from its edges, because darts are concave) and an inradius, used for drawing pieces.

### Lines (straight-line movement)

Each tile has one line out through each edge ("rook lines") and one through each corner ("bishop lines"). Lines may branch, and the module returns them as a forest. How a line continues depends on the tiling:

| Tiling | Rook lines | Bishop lines |
|--------|-----------|--------------|
| ZH | **Through the middle.** A rhomb is crossed edge→opposite edge. A pentagon is crossed edge→opposite *corner*, and a pentagon's corner continues to its opposite edge. Past a corner, the line enters the tile directly across the fan; with two middle tiles it takes the one the direction points into. A corner joining only 3 tiles stops the line. | Same rule, starting through a corner. |
| P2 | **Ruler-straight ray** from the label point through the edge midpoint, visiting every tile it crosses. A ray that grazes a corner snaps through it. | Ruler-straight ray through the corner. |
| P3 | **Ribbons**: rhomb → opposite parallel edge (de Bruijn ribbons). Every rhomb sits on two ribbons, so a rook has 4 directions. | Ruler-straight ray through the corner. P3 corners often join only 3 tiles, so corner-to-corner chaining fails there. |
| Type 10 | **Straight out of the tile**: a ray perpendicular to the edge. It starts from the label point if that line crosses the edge well inside it, otherwise from the edge's midpoint. On cmm this gives exact rows and columns that never run along tile edges. | Ray along the corner's angle bisector. |

---

## Page 1: Tiling explorer (`index.html`)

- Shared controls, plus two checkboxes: **adjacency graph** and **lines from selected tile**.
- Tile fill shows the tile type.
- **Clicking a tile** highlights:
  - the tile itself;
  - its edge-neighbours and corner-neighbours, in different colours;
  - its rook and bishop lines (green / blue / grey when a tile is on both).
- **Info panel:**
  - a description of the tiling and counts of each tile type;
  - for the selected tile: type, ID, edge and corner neighbours, the tiles around each corner, knight targets, and rook and bishop reach;
  - a colour key.

---

## Page 2: Game (`game.html`)

### Controls & status

- Shared controls, plus:
  - an **Opponent** select: Two players / AI (the AI plays Teal);
  - a **Restart** button.
- Changing tiling, size or seed builds a new board and starts a new game.
- **Status line:** whose turn it is, a Check! warning, "AI thinking…", and piece counts.
- Gold (Team A) starts at the bottom and moves first, upward. Teal (Team B) starts at the top.
- **Rows:** a tile's row number is its edge-graph distance from that side's edge of the board. Each side's promotion zone is the opponent's row 0, tinted in the mover's colour.

### Chess

How each rule converts:

| Piece | Rule |
|-------|------|
| King | One step onto any tile touching it (edge or corner). |
| Rook | Slides along its rook lines. Stops at the first piece, and captures it if it is an enemy. |
| Bishop | Slides along its bishop lines. |
| Queen | Rook lines + bishop lines. |
| Knight | Leaps to tiles exactly **2 king-steps** and **3 edge-steps** away. On a square board this gives exactly the knight's L. **Type 10:** tiles exactly 3 edge-steps away that are on none of its own rook or bishop lines (the hexagonal-chess knight; on a square board this is also the knight's L). |
| Pawn | **Push:** to an empty edge-neighbour within 60° of forward. If there is none, it may push to the most-forward neighbour, as long as that is within 85°. It may take a double step from its starting tile. **Capture:** onto a corner-neighbour within 60° of forward. **Type 10:** push only to the most-forward edge-neighbour (and any within 5° of it); capture onto the other edge-neighbours within 90° of forward, or a corner-neighbour within 60°, as in hexagonal chess. **Promotion:** auto-queens on the far row. |

- **Setup:**
  - The board is split into 8 equal-width files. In each file, the back piece (R N B Q K B N R) takes the tile nearest its player's edge.
  - Pawns fill every tile that touches the back row, so larger boards get more pawns.
  - Both sides have the same number of pawns; the larger side drops its outermost pawns.
  - If the king would start in check, it swaps with the nearest back piece.
- **Standard check rules:** no move may leave your own king attacked. **Checkmate** wins.
- **Draws:** stalemate, 50 moves (100 plies) without a capture or pawn move, threefold repetition, or insufficient material.
- **Not included:** castling and en passant, because their geometry has no counterpart on an irregular board.
- **AI:**
  - Alpha-beta search to depth 2 (depth 1 when there are more than 45 legal moves), plus a capture quiescence search.
  - Moves are ordered most-valuable-victim / least-valuable-attacker, and the root search stops after 2.5 s.
  - The bishop's value adapts to the tiling: `B = clamp(3.25·(bishop reach / rook reach)/0.62, 1.8, 3.6)`, and `Q = 5 + B + 0.8`.

### Board display

- Tiles are coloured by type.
- Highlights:
  - the selected piece;
  - legal targets (green) and captures (red-orange);
  - a king in check (red);
  - the last move (yellow outline).
- Captured pieces flash and fade out.
- Pieces are discs in their team colour (gold / teal) with chess glyphs.

### Rules sidebar

The sidebar has two tabs: **Rules** and **Move log**.

**Rules tab:**
- A title, and an explanation of how lines work on the current tiling.
- Chips for each topic: Lines, K, Q, R, B, N, P.
- A **live diagram**:
  - a zoomed view of the real board around a sample tile;
  - it draws the chosen rule: lines, move targets, and a forward arrow for pawns;
  - clicking a tile in the diagram moves the sample, and selecting a piece on the board shows that piece's rule.
- Text for the chosen topic, including live statistics: average rook and bishop reach, and the AI's bishop value.
- The general game rules: setup, draws, anything omitted, and (on Type 10 boards) the half-turn symmetry.

**Move log tab:**
- Numbered moves with team, piece and destination, plus captures, check and mate.
- It auto-scrolls to the latest move.

### End of game

A banner shows the winner, or the draw and its reason, with a **Play again** button. Play again keeps the same board.

---

## Technical constraints

- Plain HTML/CSS/JS: no build step, no npm, no external dependencies.
- Shared logic lives in two plain scripts loaded with `<script src>`. They also load as CommonJS modules in Node for testing.
  - This is a deliberate change from the original single-file-per-page rule.
- Must run from `file://` or any static server.
- Target: modern desktop Chrome and Firefox. Mobile is not required.
- Canvas 2D rendering, scaled for the screen's pixel density.
- Generation must be deterministic for a given seed + tiling + size.

---

## File structure

```
index.html    # Page 1: tiling explorer
game.html     # Page 2: chess with rules sidebar
tiling.js     # Tiling generation, board graph, lines, knight targets (window.Tiling)
games.js      # Chess engine + AI (window.Games)
```
