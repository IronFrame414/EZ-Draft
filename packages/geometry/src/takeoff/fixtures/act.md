# EZD-1611c fixture: ACT ceilings, worked by hand

`act.model.json` is the model; `act.expected.json` holds the settings and the expected lines in the order below (JSON
takes no comments, so the arithmetic is here). Every number is worked by hand from the formulas table (09i Takeoff
rules, ACT rows), the settled rows of vault/build/assumptions/EZD-1611c.md and EZD-511's balancing rule
(ceiling/act-grid.ts header), never from running the code.

Settings: ACT waste 5%, main spacing 48", hanger wire spacing 48", minimum border 1/2 tile. 1 LF = 12 in; pieces are
12 ft (144 in). Along a main the tiles are 24"; across the mains 48" (2 x 4) or 24" (2 x 2).

## Model

- Office: 0..144 x 0..120 (12' x 10'), Existing. New 2 x 4 grid, with the long wall, balanced: the longest edge is the
  first, along +x, so the mains run along the 12' side (the settled test room).
- Hall: 200..320 x 0..72 (10' x 6'), Existing. New 2 x 2 grid, with the long wall, balanced: mains along x.
- Storage: 400..496 x 0..96, Existing, with an Existing 2 x 4 grid: no lines (new work only).

## Office (2 x 4)

Along the mains, L = 144, tile 24, min 12: n = 6, r = 0, so whole tiles to both walls; grid lines (cross tees) at
x = 24, 48, 72, 96, 120: 5 lines, 6 pieces. Across, L = 120, tile 48, min 24: n = 2, r = 24; r / 2 = 12 < 24, so one
tile is given up: borders (24 + 48) / 2 = 36 each, one whole tile; grid lines (mains) at y = 36 and 84: 2 lines,
3 pieces (36, 48, 36).

1. ACT tile: 6 x 3 = **18** cells (6 full, 12 cut); 18 x 1.05 = 18.9, up to **19**.
2. ACT mains: ceil(10' / 4') = 3 mains, each 12' long: 3 x 12 = **36.0 LF**; ceil(36 / 12) = **3 pieces**.
3. Cross tees (4 ft): each of the 5 tee lines crosses the 3 spans wall-36, 36-84, 84-wall: 5 x 3 = **15**.
4. Wall angle: 2 x (12 + 10) = **44.0 LF**; ceil(44 / 12) = 3.67, **4 pieces**.
5. Hanger wire: 3 mains x ceil(12' / 4') = 3 x 3 = **9**.

## Hall (2 x 2)

Along the mains, L = 120, tile 24, min 12: n = 5, r = 0; grid lines at x = 224, 248, 272, 296: 4 lines, 5 pieces.
Across, L = 72, tile 24, min 12: n = 3, r = 0; grid lines at y = 24 and 48: 2 lines, 3 pieces. On a 2 x 2 grid every
other line across is a main, from the first: the main is at y = 24 (y = 48 is a 2 ft tee line).

6. ACT tile: 5 x 3 = **15** cells; 15 x 1.05 = 15.75, up to **16**.
7. ACT mains: ceil(6' / 4') = ceil(1.5) = 2 mains, each 10': **20.0 LF**; ceil(20 / 12) = 1.67, **2 pieces**.
8. Cross tees (4 ft): 4 tee lines x 2 spans (wall-24, 24-wall) = **8**.
9. Cross tees (2 ft): one per 4 ft tee = **8**.
10. Wall angle: 2 x (10 + 6) = **32.0 LF**; ceil(32 / 12) = 2.67, **3 pieces**.
11. Hanger wire: 2 mains x ceil(10' / 4') = 2 x ceil(2.5) = 2 x 3 = **6**.
