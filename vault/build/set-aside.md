# Set-aside tickets

Tickets set aside after a failed try. A failed try is assessed and retried on Fable; a ticket is set aside only when its assessment says it needs a fact nobody in the repo can supply or a design decision only Josh can make (needs Josh), or after its third failed try (for overwatch: fix the blocker and retry). Each keeps its branch and worktree.
To retry one, run `node scripts/loop.mjs --retry <ticket>` (the loop picks it up again).

## EZD-2138 · Fix: the editor's first download no longer holds the Sentry error SDK on the GitHub runner build (EZD-020 E7)
- When: 2026-12-12T16:08:59Z
- Reason: check red after merging newer develop (try 4 (retried), claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry)
- For: for overwatch: fix the blocker and retry
- Assessment (needs a fact or a design decision only Josh has?): no · vault/plans/EZD-2138.md, Attempt 4
- Branch: t/EZD-2138 · worktree: .claude/worktrees/EZD-2138
- Last output:
```
 transparent: false,
  alphaHash: false,
  blendSrc: 204,
  blendDst: 205,
  blendEquation: 100,
  blendSrcAlpha: null,
  blendDstAlpha: null,
  blendEquationAlpha: null,
  blendColor: Color { isColor: true, r: 0, g: 0, b: 0 },
  blendAlpha: 0,
  depthFunc: 3,
  depthTest: true,
  depthWrite: true,
  stencilWriteMask: 255,
  stencilFunc: 519,
  stencilRef: 0,
  stencilFuncMask: 255,
  stencilFail: 7680,
  stencilZFail: 7680,
  stencilZPass: 7680,
  stencilWrite: false,
  clippingPlanes: null,
  clipIntersection: false,
  clipShadows: false,
  shadowSide: null,
  colorWrite: true,
  precision: null,
  polygonOffset: false,
  polygonOffsetFactor: 0,
  polygonOffsetUnits: 0,
  dithering: false,
  alphaToCoverage: false,
  premultipliedAlpha: false,
  forceSinglePass: false,
  allowOverride: true,
  visible: true,
  toneMapped: true,
  userData: {},
  version: 0,
  _alphaTest: 0,
  isMeshStandardMaterial: true,
  defines: { STANDARD: '' },
  color: Color { isColor: true, r: 1, g: 1, b: 1 },
  roughness: 0.9,
  metalness: 0,
  map: null,
  lightMap: null,
  lightMapIntensity: 1,
  aoMap: null,
  aoMapIntensity: 1,
  emissive: Color { isColor: true, r: 0, g: 0, b: 0 },
  emissiveIntensity: 1,
  emissiveMap: null,
  bumpMap: null,
  bumpScale: 1,
  normalMap: null,
  normalMapType: 0,
  normalScale: Vector2 { x: 1, y: 1 },
  displacementMap: null,
  displacementScale: 1,
  displacementBias: 0,
  roughnessMap: null,
  metalnessMap: null,
  alphaMap: null,
  envMap: null,
  envMapRotation: Euler { isEuler: true, _x: 0, _y: 0, _z: 0, _order: 'XYZ' },
  envMapIntensity: 1,
  wireframe: false,
  wireframeLinewidth: 1,
  wireframeLinecap: 'round',
  wireframeLinejoin: 'round',
  flatShading: false,
  fog: true
}
stderr | src/lazy/exporters/usdz.test.ts > EZD-1014 USDZ export > is in metres with Y up, and a 120" wall spans 3.048 m in its points
THREE.USDZExporter: USDZ does not support double sided materials MeshStandardMaterial {
  isMaterial: true,
  uuid: 'a84cd237-cf8c-4f6d-9637-81d100a13a3c',
  name: '',
  type: 'MeshStandardMaterial',
  blending: 1,
  side: 2,
  vertexColors: false,
  opacity: 1,
  transparent: false,
  alphaHash: false,
  blendSrc: 204,
  blendDst: 205,
  blendEquation: 100,
  blendSrcAlpha: null,
  blendDstAlpha: null,
  blendEquationAlpha: null,
  blendColor: Color { isColor: true, r: 0, g: 0, b: 0 },
  blendAlpha: 0,
  depthFunc: 3,
  depthTest: true,
  depthWrite: true,
  stencilWriteMask: 255,
  stencilFunc: 519,
  stencilRef: 0,
  stencilFu
```

## History (last 20 retries)

| Ticket | Set aside | Retried | By | Reason |
| --- | --- | --- | --- | --- |
| EZD-2138 | 2026-12-12T09:45:19Z | 2026-12-12T09:48:58Z | josh | check still red after 2 fix rounds (try 3 of 3, claude-fable-5-2; earlier: check still red after 2 fix rounds; for overwatch: fix the blocker and retry) |
| EZD-611b | 2026-12-02T06:37:05Z | 2026-12-02T06:55:05Z | overwatch | develop kept moving: 3 merge rounds (try 3 of 3, claude-fable-5-2; earlier: develop kept moving: 3 merge rounds; for overwatch: fix the blocker and retry) |
| EZD-738 | 2026-12-01T20:11:27Z | 2026-12-01T20:29:25Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-2051 | 2026-12-01T19:53:03Z | 2026-12-01T19:59:14Z | overwatch | develop kept moving: 3 merge rounds (first try: check red after a review fix) |
| EZD-801 | 2026-12-01T18:50:35Z | 2026-12-01T18:59:35Z | overwatch | check red after a review fix (first try: BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the detail editor shell needs ~80 office.editor.detail.* keys and adding them alone to develop fails typecheck; schema, migration, route and DB tests pass; all work is on local branch wip/EZD-801.) |
| EZD-611b | 2026-12-01T18:11:09Z | 2026-12-01T18:29:29Z | overwatch | review still failing after 2 fix rounds (first try: check red after a review fix) |
| EZD-722 | 2026-12-01T17:38:57Z | 2026-12-01T18:00:15Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-2052 | 2026-12-01T16:26:13Z | 2026-12-01T16:29:24Z | overwatch | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-641 | 2026-12-01T13:22:17Z | 2026-12-01T13:30:14Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-2052 | 2026-12-01T12:34:43Z | 2026-12-01T13:00:14Z | josh | check still red after 2 fix rounds (first try: check red after merging newer develop) |
| EZD-2051 | 2026-12-01T12:00:34Z | 2026-12-01T12:30:32Z | josh | check still red after 2 fix rounds (first try: check red after a review fix) |
| EZD-611b | 2026-12-01T10:14:28Z | 2026-12-01T10:15:31Z | josh | check red after a review fix (first try: check red after a review fix) |
| EZD-2051 | 2026-12-01T05:56:45Z | 2026-12-01T06:00:22Z | josh | check red after a review fix (first try: check red after a review fix) |
| EZD-516 | 2026-12-01T04:46:14Z | 2026-12-01T05:00:20Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-1713 | 2026-12-01T02:14:36Z | 2026-12-01T02:30:21Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-641 | 2026-12-01T02:08:56Z | 2026-12-01T02:30:21Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-2049 | 2026-12-01T01:15:49Z | 2026-12-01T01:30:42Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-1713 | 2026-11-30T07:42:34Z | 2026-11-30T22:32:56Z | josh | check red after merging newer develop (first try: check still red after 2 fix rounds) |
| EZD-738 | 2026-11-30T19:54:11Z | 2026-11-30T22:26:21Z | josh | check red after merging newer develop (first try: check red after merging newer develop) |
| EZD-801 | 2026-11-30T19:20:01Z | 2026-11-30T22:26:21Z | josh | check red after a review fix (first try: BLOCKED: needs EZD-2046 (TS2859 on the message-key union): the detail editor shell needs ~80 office.editor.detail.* keys and adding them alone to develop fails typecheck; schema, migration, route and DB tests pass; all work is on local branch wip/EZD-801.) |
