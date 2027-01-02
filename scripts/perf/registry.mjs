// EZD-017 Step 3 (vault/plans/EZD-017.md section 3 table R): every measurement the check reports, in order.
// A later ticket adds its collector in scripts/perf/ and switches its row from pending to active. Owner text is
// guidance for later planners, not a contract.
// EZD-235b Build step 9: the two worker-job long-task rows.
// EZD-901b (AC-EZD-901b-3; 11 Budgets "a 150,000-entity reference DXF"): the pan and zoom over the benchmark with its
// reference drawing (perf.config.mjs gives these rows their page), on the pan budgets.
// EZD-1701 (AC-EZD-1701-1): the last pending rows made active on the editor collector (editor-run.mjs).
// EZD-3157 (AC-EZD-3157-2): the sheet set, PDF export and takeoff rows on the house collector (house-run.mjs).
// EZD-3156 (AC-EZD-3156-2, -3): the redraw and rebuild rows on the redraw collector (editor-run.mjs runRedraw).

const row = (id, budget, status, collector, owner, profile = null) =>
  Object.freeze({ id, budget, status, owner, collector, profile });

export const MEASUREMENTS = Object.freeze([
  row(
    'react-commits-during-pan',
    'react-commits.pan',
    'active',
    'pan',
    'EZD-017; EZD-207c pans the benchmark plan',
    'desktop',
  ),
  row(
    'react-commits-during-pan:ipad',
    'react-commits.pan',
    'active',
    'pan',
    'EZD-207c; EZD-356 counts at 1x (R26 R10)',
    'ipad-1x',
  ),
  row('long-tasks-during-pan', 'long-tasks.pan', 'active', 'pan', 'EZD-017', 'desktop'),
  row(
    'long-tasks-during-pan:ipad',
    'long-tasks.pan',
    'active',
    'pan',
    'EZD-207c; EZD-388 counts CPU time × 4 unthrottled (Q-0737)',
    'ipad-cpu',
  ),
  row('long-tasks-during-load', 'long-tasks.load', 'active', 'pan', 'EZD-017', 'desktop'),
  row(
    'long-tasks-during-load:ipad',
    'long-tasks.load',
    'active',
    'pan',
    'EZD-207c; EZD-356 counts at 1x (R26 R10)',
    'ipad-1x',
  ),
  row('frame-times-during-pan', 'frame.desktop', 'active', 'pan', 'EZD-017; EZD-207c', 'desktop'),
  row('frame-times-during-pan:ipad', 'frame.ipad', 'active', 'pan', 'EZD-207c', 'ipad'),
  row(
    'react-commits-during-pan:reference',
    'react-commits.pan',
    'active',
    'pan',
    'EZD-901b (AC-EZD-901b-3): the benchmark with its 150,000-entity reference',
    'desktop',
  ),
  row(
    'long-tasks-during-pan:reference',
    'long-tasks.pan',
    'active',
    'pan',
    'EZD-901b (AC-EZD-901b-3): the benchmark with its 150,000-entity reference',
    'desktop',
  ),
  row(
    'long-tasks-during-pan:reference-ipad',
    'long-tasks.pan',
    'active',
    'pan',
    'EZD-901b (AC-EZD-901b-3): as long-tasks-during-pan:ipad, with the reference',
    'ipad-cpu',
  ),
  row(
    'frame-times-during-pan:reference',
    'frame.desktop',
    'active',
    'pan',
    'EZD-901b (AC-EZD-901b-3): a trend, as frame-times-during-pan',
    'desktop',
  ),
  row('long-tasks-worker-job', 'long-tasks.worker-job', 'active', 'worker-job', 'EZD-235b (Q-0664)', 'desktop'),
  row(
    'long-tasks-worker-job:ipad',
    'long-tasks.worker-job',
    'active',
    'worker-job',
    'EZD-235b (Q-0664); counts at 1x as EZD-356 (R26 R10)',
    'ipad-1x',
  ),
  row(
    'js-size:editor',
    'download.editor',
    'active',
    'js-size',
    'EZD-017; EZD-207c points it at /dev/benchmark-plan (the editor route needs a database, Q-0587)',
  ),
  row('js-size:sign-in', 'download.sign-in', 'active', 'js-size', 'EZD-017 (Q-0072 (a))'),
  row('js-size:auth-confirm', 'download.sign-in', 'active', 'js-size', 'EZD-017 (Q-0072 (a))'),
  row(
    'js-size:projects-settings',
    'download.projects-settings',
    'active',
    'js-size',
    'EZD-020; EZD-117a repoints to /; EZD-103 adds a Settings URL on the same budget',
  ),
  // EZD-1998 (AC-EZD-1998-1): the field rows measure the real field pack and field measure pages of a seeded
  // project (perf.config.mjs `{project}` URLs; the run is given --project and a signed-in --storage-state).
  row('js-size:field-pack', 'download.field-pack', 'active', 'js-size', 'EZD-020; EZD-1998 measures the real page'),
  row('js-size:field-measure', 'download.field-pack', 'active', 'js-size', 'EZD-1998 (AC-EZD-1998-1, AC-EZD-1998-2)'),
  row('js-size:client-link', 'download.client-link', 'active', 'js-size', 'EZD-020; EZD-1202 repoints'),
  // EZD-1996 (AC-EZD-1996-3): the sign-in page's CSS on its own gate row.
  row('css-size:sign-in', 'download.sign-in-css', 'active', 'css-size', 'EZD-1996 (AC-EZD-1996-3)'),
  // EZD-1995 (AC-EZD-1995-3): the screen messages inside each page's HTML, on the pages the download rows measure.
  row(
    'inline-messages:projects-settings',
    'inline-messages.projects-settings',
    'active',
    'inline-messages',
    'EZD-1995 (AC-EZD-1995-3)',
  ),
  row('inline-messages:editor', 'inline-messages.editor', 'active', 'inline-messages', 'EZD-1995 (AC-EZD-1995-3)'),
  row('entry-contents:office', 'contents.office', 'active', 'js-contents', 'EZD-020; EZD-117a, EZD-103 repoint'),
  row('entry-contents:editor', 'contents.editor', 'active', 'js-contents', 'EZD-020; EZD-120b repoints'),
  row(
    'entry-contents:field-pack',
    'contents.field-pack',
    'active',
    'js-contents',
    'EZD-020; EZD-1998 measures the real page',
  ),
  row('entry-contents:field-measure', 'contents.field-pack', 'active', 'js-contents', 'EZD-1998 (AC-EZD-1998-1)'),
  row('entry-contents:client-link', 'contents.client-link', 'active', 'js-contents', 'EZD-020; EZD-1202 repoints'),
  // EZD-2000 (AC-EZD-2000-1 (1)): /auth/confirm's first-load contents, as /sign-in's.
  row('entry-contents:auth-confirm', 'contents.sign-in', 'active', 'js-contents', 'EZD-2000 (Q-0814)'),
  row('entry-contents:sign-in', 'contents.sign-in', 'active', 'js-contents', "EZD-020; EZD-007's page, no repoint"),
  // EZD-1701 (AC-EZD-1701-1): the editor rows, measured on the benchmark project in the real editor (perf.config.mjs
  // `{benchmark}`; scripts/perf/editor-run.mjs). The counts are gate rows at the desktop and iPad profiles (the iPad
  // counts at 1x, as EZD-356, R26 R10); the times are trend rows at the desktop profile.
  ...[
    ['draw-calls-per-frame', 'draw-calls.frame'],
    ['buffers-rebuilt-per-edit', 'buffers-per-edit'],
    ['rows-written-per-save', 'rows-per-save'],
  ].flatMap(([id, budget]) => [
    row(id, budget, 'active', 'editor', 'EZD-1701', 'desktop'),
    row(`${id}:ipad`, budget, 'active', 'editor', 'EZD-1701; counts at 1x as EZD-356 (R26 R10)', 'ipad-1x'),
  ]),
  row('project-open-ms', 'open.cached', 'active', 'editor', 'EZD-1701', 'desktop'),
  row('project-open-cold-ms', 'open.cold', 'active', 'editor', 'EZD-1701', 'desktop'),
  row('tab-switch-ms', 'tab-switch', 'active', 'editor', 'EZD-1701', 'desktop'),
  row('tab-first-3d-ms', 'tab-first-3d', 'active', 'editor', 'EZD-1701; EZD-1001c', 'desktop'),
  row('autosave-ms', 'autosave', 'active', 'editor', 'EZD-1701', 'desktop'),
  row('tool-pick-ms', 'tool-pick', 'active', 'editor', 'EZD-1701', 'desktop'),
  row('projects-first-cards-ms', 'projects.first-cards', 'active', 'editor', 'EZD-1701', 'desktop'),
  // EZD-3157 (AC-EZD-3157-2): the 2.5D timed rows, measured on the seeded one-floor house (EZD-3002; perf.config.mjs
  // `{house}`; scripts/perf/house-run.mjs) with the office session, as trend rows at the desktop profile.
  row('sheets-regenerate-ms', 'sheets.regenerate', 'active', 'house', 'EZD-3157', 'desktop'),
  row('pdf-export-full-set-ms', 'pdf-export.full-set', 'active', 'house', 'EZD-3157', 'desktop'),
  row('takeoff-update-ms', 'takeoff.update', 'active', 'house', 'EZD-3157', 'desktop'),
  // EZD-3156 (AC-EZD-3156-2, -3): the redraw and 3D rebuild times after one hosted item moves, on the same house
  // (perf.config.mjs `{house}`; scripts/perf/editor-run.mjs runRedraw), trend rows at the desktop profile; and that
  // edit's 3D meshes built against the objects it changed, and the React commits in a pan of the house's plan, gate
  // rows at the desktop profile (AC-EZD-3156-3).
  row('plan-redraw-ms', 'redraw.plan', 'active', 'redraw', 'EZD-3156', 'desktop'),
  row('elevation-redraw-ms', 'redraw.elevation', 'active', 'redraw', 'EZD-3156', 'desktop'),
  row('3d-rebuild-ms', 'rebuild.3d', 'active', 'redraw', 'EZD-3156', 'desktop'),
  row('buffers-rebuilt-per-edit:house', 'buffers-per-edit', 'active', 'redraw', 'EZD-3156', 'desktop'),
  row('react-commits-pan:house', 'react-commits.pan', 'active', 'redraw', 'EZD-3156', 'desktop'),
]);
