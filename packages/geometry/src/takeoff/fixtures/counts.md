# EZD-1611b fixture: one kitchen, worked by hand

`counts.model.json` is the model; `counts.expected.json` holds the settings and the expected lines, in the same order
as below (JSON takes no comments, so the arithmetic for each line is here). Every number is worked by hand from the
formulas table (09i Takeoff rules) and the rows of vault/build/assumptions/EZD-1611b.md, never from running the code.

Settings: countertop waste 10%, wire slack 15%. 1 SF = 144 sq in, 1 LF = 12 in. SF and LF round up to 0.1; wire
totals round up to whole feet. Count lines (EA) have no waste; their total is their count.

## Model

- Kitchen: inside faces 0..240 x 0..144 (20' x 12'), no ceiling set, so its ceiling is flat at the 96" wall height.
- Walls 4 1/2" thick, centred, 96" high, all Existing: south (-2.25,-2.25)-(242.25,-2.25), east
  (242.25,-2.25)-(242.25,146.25), north, west, joined at their ends. A short Existing wall (120,60)-(120,100) stands in
  the room joined to nothing.
- Cabinet run on the north face, start (0,144), along +x. Base row: B36, B36, SB36, F3 (filler), " b36" (code typed
  lower case with a space), B15 (Existing), B18 (Demo), EP24 end panel; all New unless named. Upper row: W3030, W3030.
- Countertops: A "Back wall" (0,144)-(96,144)-(96,118.5)-(0,118.5), edges wall, exposed, exposed, wall; B "Island"
  (150,40)-(222,40)-(222,76)-(150,76), edges exposed, exposed, seating, exposed; C Existing.
- Fixtures: New sink (90,132), New bar sink (186,58), New dishwasher, New refrigerator, Existing range, Demo toilet
  outside the room.
- Devices (EZD-3014b: each wall device is hosted on the wall face it stood by, at its offset and height, so its plan
  place is on that face; lights and the detector are ceiling-hosted at their points): receptacles R1 (132,0) at 16"
  and R2 (228,0) at 16" (it had no height; a receptacle reads 16") on circuit "Kitchen counter" (space 1, no stored
  order), a Demo receptacle between them on that circuit; switch S1 (240,72) on the east wall's inside face at 48"
  and receptacle R3 (122.25,72) on the short wall's east face at 16" on circuit "Island" (space 3, stored order S1,
  R3; model order R3, S1); two New recessed lights; an Existing smoke detector; an Existing receptacle (0,100) on
  the Existing circuit "Old receptacles"; a New receptacle on the east wall's outside face at (244.5,50), outside
  every room. A device on a room's inside face is in that room.
- Panel A (Existing) at (12,1), no height in the model: 60" (assumptions EZD-1611b).

## Kitchen

1. Countertop A: 96 x 25.5 = 2,448 sq in = **17 SF**; x 1.10 = **18.7 SF**.
2. Countertop B: 72 x 36 = 2,592 sq in = **18 SF**; x 1.10 = **19.8 SF**. C is Existing: no line.
3. Edge A: the two exposed edges 25.5 + 96 = 121.5" = 10.125 -> **10.2 LF**.
4. Edge B: all four edges are exposed (seating counts), 2 x (72 + 36) = 216" = **18 LF**.
4a. EZD-3101 countertop length: the New base-row members the counter runs over (cabinets/heights.ts
    cabinetHasCounter: a box with no counter flag that is not tall, a filler, an end panel). Along the run from
    x = 0: B36 0-36, B36 36-72, SB36 72-108, F3 108-111, " b36" 111-147, (B15 Existing 147-162, B18 Demo 162-180),
    EP24 180-180.75. 36 + 36 + 36 + 3 + 36 + 0.75 = 147.75" = 12.31 -> **12.3 LF** (nearest 0.1). No waste.
4b. EZD-3101 countertop area: a member is covered when the middle of its footprint (24" deep off the run line at
    y = 144, so y = 132) is inside a counted piece: A (x 0-96) covers B36 (18), B36 (54) and SB36 (90). B is over no
    cabinet; C is Existing. Left: F3 + " b36" adjoining, 39 x 24 = 936; EP24 alone (B15 is not counted, so a gap),
    0.75 x 24 = 18. A wall run has no overhang. 954 sq in = 6.625 -> **6.6 SF**; x 1.10 = 1,049.4 = 7.29 -> **7.3 SF**.
4c. EZD-3102 backsplash, the north wall's room (left) face, offsets from its start at x = 242.25 running west: the
    New counter members B36 206.25-242.25, B36 170.25-206.25, SB36 134.25-170.25, F3 131.25-134.25, " b36"
    95.25-131.25 and EP24 61.5-62.25 (B15 Existing and B18 Demo are not counted in the new-work scope), 147.75" in all.
    Counter top 34.5 + 1.5 = 36". The two W3030 (182.25-242.25) hang from the default 84" top, bottoms 84 - 30 = 54";
    elsewhere the set height 36 + 18 = 54". So 18" high throughout and no window: 147.75 x 18 = 2,659.5 sq in =
    18.47 -> **18.5 SF** (nearest 0.1). No waste. Key: the wall's id and ":left".
5. Cabinet B36: B36, B36 and " b36" (trimmed, upper case) = **3**. B15 Existing and B18 Demo are left out; the end
   panel is not a box or filler.
6. Cabinet F3: **1**.
7. Cabinet SB36: **1**.
8. Cabinet W3030: **2**. Codes sort as EZD-409's schedule: B36, F3, SB36, W3030.
9. Fixture sink: **2**. The range is Existing.
10. Fixture refrigerator: **1**.
11. Fixture dishwasher: **1**. Kinds in the fixture list's order: sink, refrigerator, dishwasher.
12. Device recessed light: **2**.
13. Device duplex receptacle: R1, R2, R3 = **3** (the Demo one and the Existing one are left out; the one at
    (244.5,50) is in no room).
14. Device single switch: **1**. Kinds in the device list's order. The smoke detector is Existing.
14a. (EZD-3111) Box, wall: one per New wall-hosted device, R1, R2, R3 and S1 = **4** (model order R1, R2, R3, S1).
14b. (EZD-3111) Box, ceiling: the two New recessed lights = **2**. Box types in the box type order: wall, ceiling.
15. Wire "Kitchen counter" (the settled example): no stored order, so model order R1, R2 (Demo left out). Every point
    is taken to the south wall line y = -2.25: panel x = 12, R1 x = 132, R2 x = 228. Legs 120 + 96 = 216". Rise:
    panel (96 - 60) = 36; R1 2 x (96 - 16) = 160; R2 at 16": 160. 216 + 356 = 572" =
    47.67 -> **47.7 LF**; x 1.15 = 54.82 -> **55 LF**.
16. Wire "Island": stored order S1, R3. Panel to S1: S1 is taken to the east wall line x = 242.25 at y = 72; along
    the south wall from x = 12 to the corner, 230.25, then up the east wall from y = -2.25 to 72, 74.25: 304.5" (the
    other way round is 481.5"). S1 to R3: R3 is taken to the short wall, which joins no other, so the straight
    distance (240,72)-(122.25,72) = 117.75". Rise: 36 + 2 x (96 - 48) + 2 x (96 - 16) = 36 + 96 + 160 = 292. 304.5 +
    117.75 + 292 = 714.25" = 59.52 -> **59.6 LF**; x 1.15 = 68.45 -> **69 LF**. The Existing circuit gives no line.

## Not in a room

17. Device duplex receptacle: the New one at (244.5,50) = **1**.
18. (EZD-3111) Box, wall: that receptacle's = **1**.
