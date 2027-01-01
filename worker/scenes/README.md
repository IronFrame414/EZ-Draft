# Fixed scenes for a Blender upgrade (EZD-3148)

Each folder is a render job as the worker downloads it (worker/src/runner.ts JOB_FILES): `model.glb`, `materials.json`,
`scene.json` and, where a material names one, `images/<stored path>`. They were built once from the sample kitchen
(packages/geometry/src/fixtures/sample-kitchen.ts) with the app's bundle builder (app/src/lazy/render-setup/bundle.ts),
seen from the south-east corner at 62" toward the north-west cabinets (plan (125, 15, 62) to (45, 150, 40), 60°):

- `1-neutral`: no selections, every surface neutral; 1920 x 1080.
- `2-materials`: a navy color on every cabinet front, a plank product image on the floor, a 3" x 6" offset tile on the
  north wall's inside face up to 54", and a stone slab on every counter; 1920 x 1080.
- `3-preview`: the same as `2-materials` at the Preview size, 640 x 360.

They stay as committed, so a change in the bundle code does not move them. `references/<scene>.png` holds the image the
pinned Blender rendered of each; `output/` is where `verify-blender` writes (not committed). The upgrade steps are in
docs/architecture.md, under Dependencies, below the Blender row.
