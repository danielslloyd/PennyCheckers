# Aperiodic Chess & Checkers — Requirements Spec

## Overview

Two browser pages built on three non-square tilings:

| Key  | Tiling | Tiles | Notes |
|------|--------|-------|-------|
| `zh` | **Zelená Hora**: regular pentagons + thin 36° rhombs | pentagon, thin rhomb | Replaces Penrose P1. Based on the 18th-century floor at the Pilgrimage Church of St John of Nepomuk, Zelená Hora (Czech Republic). Not a Penrose tiling. |
| `p2` | **Penrose P2** | kite, dart | |
| `p3` | **Penrose P3** | fat rhomb, thin rhomb | |

- **`index.html`** is the tiling explorer: it shows the board graph and the lines pieces move along.
- **`game.html`** plays **chess** or **checkers** on any of the three tilings, in two-player or vs-AI mode, with a rules sidebar that explains and draws how each rule converts.

---

## Shared controls (both pages)

- **Tiling toggle:** Pentagons (ZH) / P2 / P3.
- **Size slider:** about N tiles across a square board.
  - Demo page: N = 4–30.
  - Game page: N runs from the game's minimum to 20. The minimum is 8 for chess and 6 for checkers.
- **Seed:**
  - The seed sets which patch of the infinite tiling is used, its rotation, and the crop.
  - It is shown on the page and has a **New seed** button.
  - The URL hash stores the state, so links are shareable: `#seed=…&t=zh|p2|p3&n=…` (the game page adds `g=chess|checkers` and `ai=1`).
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
- Each tile has a label point (the interior point farthest from its edges, because darts are concave) and an inradius, used for drawing pieces.

### Lines (straight-line movement)

Each tile has one line out through each edge ("rook lines") and one through each corner ("bishop lines"). Lines may branch, and the module returns them as a forest. How a line continues depends on the tiling:

| Tiling | Rook lines | Bishop lines |
|--------|-----------|--------------|
| ZH | **Through the middle.** A rhomb is crossed edge→opposite edge. A pentagon is crossed edge→opposite *corner*, and a pentagon's corner continues to its opposite edge. Past a corner, the line enters the tile directly across the fan; with two middle tiles it takes the one the direction points into. A corner joining only 3 tiles stops the line. | Same rule, starting through a corner. |
| P2 | **Ruler-straight ray** from the label point through the edge midpoint, visiting every tile it crosses. A ray that grazes a corner snaps through it. | Ruler-straight ray through the corner. |
| P3 | **Ribbons**: rhomb → opposite parallel edge (de Bruijn ribbons). Every rhomb sits on two ribbons, so a rook has 4 directions. | Ruler-straight ray through the corner. P3 corners often join only 3 tiles, so corner-to-corner chaining fails there. |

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
  - a **Game** toggle: Chess / Checkers;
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
| Knight | Leaps to tiles exactly **2 king-steps** and **3 edge-steps** away. On a square board this gives exactly the knight's L. |
| Pawn | **Push:** to an empty edge-neighbour within 60° of forward. If there is none, it may push to the most-forward neighbour, as long as that is within 85°. It may take a double step from its starting tile. **Capture:** onto a corner-neighbour within 60° of forward. **Promotion:** auto-queens on the far row. |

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

### Checkers

Pieces move across **edges**, as in Turkish draughts, not diagonals. Diagonals only exist because of the chessboard's 2-colouring, and these tilings cannot be 2-coloured, because some corners join three tiles.

- **Man:**
  - Steps to an empty edge-neighbour within 80° of forward.
  - Captures by jumping an enemy on such a neighbour, along the straight line through the enemy's tile, to the empty tile beyond.
- **King:** steps and jumps across any edge, one tile at a time.
- **Captures** are compulsory and chain: the player may choose any capture sequence. Crowning ends the move.
- **Setup:** each side fills its nearest `max(1, round(N/4))` rows, and both sides get the same number of men.
- **End of game:**
  - You lose with no pieces or no legal move.
  - Draws: 80 plies without a capture or man move, or threefold repetition.
- **AI:** negamax with alpha-beta to depth 3–4, plus a capture extension.

### Board display

- Tiles are coloured by type.
- Highlights:
  - the selected piece;
  - legal targets (green) and captures (red-orange);
  - a king in check (red);
  - the last move (yellow outline, with a dashed path for multi-jumps).
- Captured pieces flash and fade out.
- Pieces are discs in their team colour (gold / teal) with chess glyphs; a crowned checkers king shows ♛.

### Rules sidebar

The sidebar has two tabs: **Rules** and **Move log**.

**Rules tab:**
- A title, and an explanation of how lines work on the current tiling.
  - The text differs for chess and checkers: checkers explains jumps.
- Chips for each topic:
  - chess: Lines, K, Q, R, B, N, P;
  - checkers: Lines, Man, King.
- A **live diagram**:
  - a zoomed view of the real board around a sample tile;
  - it draws the chosen rule: lines, move targets, ghost enemies for jumps, and a forward arrow;
  - clicking a tile in the diagram moves the sample, and selecting a piece on the board shows that piece's rule.
- Text for the chosen topic, including live statistics: average rook and bishop reach, and the AI's bishop value.
- The general game rules: setup, draws, and anything omitted.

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
game.html     # Page 2: chess / checkers with rules sidebar
tiling.js     # Tiling generation, board graph, lines, knight targets (window.Tiling)
games.js      # Chess and Checkers engines + AIs (window.Games)
```
