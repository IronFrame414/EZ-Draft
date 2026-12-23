# kitchen-3d.model.json

EZD-1001c's 3D test model (vault/build/assumptions/EZD-1001c.md Settled, "Fixture kitchen"): one floor with a
12'-0" x 10'-0" kitchen and a 5'-0" x 8'-0" bath, walls 4 1/2" thick and 8'-0" high.

- Cabinet run on the kitchen's north wall, from (0, 120) east, fronts facing south: base B36 (catalog item
  c…01), sink base SB36 and a 24" x 84" tall box; uppers two W3630 (12" deep, 30" high).
- Countertop A over the two base boxes (72" x 25 1/2", 1 1/2" thick, material c…02) with a 30" x 18" sink cutout.
- Fixtures: the sink in the cutout, a range (catalog item c…03), a refrigerator and a dishwasher.
- Devices: a receptacle typed at 42", a receptacle and a switch with no height, and a recessed light.
  EZD-3014b: stored at version 9 in the new shapes. Each wall device is hosted on the inside face it stood 1" off
  (north y = 120 at 42", south y = 0 at 16", west x = 0 at 48": the usual heights of the two that had none), the light
  on the ceiling at its point; each run member is hosted on the north wall's south face at its offset from that wall's
  start (x = 146.25), with its group (base, tall, wall).
- A tile shower in the bath: 4" x 4" curb, an 18" x 14" x 17" bench, a 12" x 24" niche at 48" and two 30" glass
  pieces.

The catalog items are not model objects; the tests give them through a stub (c…01 has a texture, c…02 a
thumbnail only, c…03 a height of 40" and no image).
