// Build lanes (Josh 2026-11-16): tickets that build at the same time never edit the same file.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { SHARED_OK, WORDING_FILE, claimFiles, drift, impliedFiles, overlaps, parseFootprint, placeholderCovers, readClaims, schedule, sharedSet, withClaims } from '../lanes.mjs';
import { WORDING } from '../../../vault/tools/assumptions-index.mjs';

const T = (id) => ({ id });

test('a migration implies the generated database types; a dependency change implies the lockfile and architecture doc', () => {
  assert.deepEqual(impliedFiles(['supabase/migrations/<new>.sql']), ['app/src/server/db/database.types.ts', 'supabase/migrations/<new>.sql']);
  assert.deepEqual(impliedFiles(['app/package.json']), ['app/package.json', 'docs/architecture.md', 'pnpm-lock.yaml']);
});

test('the shared assumptions file is never a clash', () => {
  assert.deepEqual(impliedFiles(['vault/build/assumptions.md', 'a.ts']), ['a.ts']);
  assert.deepEqual(overlaps(['vault/build/assumptions.md'], { B: { files: ['vault/build/assumptions.md'] } }, 'A'), []);
});

test('paths are normalized: quotes, ./, line numbers; absolute and parent paths are dropped', () => {
  assert.deepEqual(impliedFiles(['`./app/x.ts:12-20`', '/etc/passwd', '../x', 'app/y.ts']), ['app/x.ts', 'app/y.ts']);
});

test('the same file in two footprints is a clash', () => {
  assert.deepEqual(overlaps(['app/a.ts', 'app/b.ts'], { B: { files: ['app/b.ts'] } }, 'A'), [{ file: 'app/b.ts', holder: 'B' }]);
  assert.deepEqual(overlaps(['app/a.ts'], { B: { files: ['app/b.ts'] } }, 'A'), []);
});

// EZD-1941 (audit W2): a ticket holds the single migration file it adds, not the folder.
test('two different new migrations do not clash; the same migration file still does', () => {
  assert.deepEqual(overlaps(['supabase/migrations/20261116000000_a.sql'], { B: { files: ['supabase/migrations/<new>.sql'] } }, 'A'), []);
  assert.deepEqual(overlaps(['supabase/migrations/20261116000000_a.sql'], { B: { files: ['supabase/migrations/20261116000100_b.sql'] } }, 'A'), []);
  assert.deepEqual(overlaps(['supabase/migrations/20261116000000_a.sql'], { B: { files: ['supabase/migrations/20261116000000_a.sql'] } }, 'A'),
    [{ file: 'supabase/migrations/20261116000000_a.sql', holder: 'B' }]);
});

test('a ticket never clashes with its own claim', () => {
  assert.deepEqual(overlaps(['app/a.ts'], { A: { files: ['app/a.ts'] } }, 'A'), []);
});

test('schedule fills free lanes in order, skipping a ticket that overlaps a running or just-chosen one', () => {
  const footprints = { A: { files: ['x.ts'] }, B: { files: ['x.ts', 'y.ts'] }, C: { files: ['z.ts'] }, D: { files: ['w.ts'] } };
  const r = schedule({ candidates: [T('A'), T('B'), T('C'), T('D')], footprints, claims: {}, free: 2 });
  assert.deepEqual(r.start.map((t) => t.id), ['A', 'C']);
  assert.equal(r.waiting[0].id, 'B');
  assert.match(r.waiting[0].reason, /x\.ts \(A\)/);
});

test('schedule respects files held by running tickets and skips tickets with no footprint', () => {
  const footprints = { A: { files: ['x.ts'] }, C: { files: ['z.ts'] } };
  const r = schedule({ candidates: [T('A'), T('B'), T('C')], footprints, claims: { R: { files: ['x.ts'] } }, free: 3 });
  assert.deepEqual(r.start.map((t) => t.id), ['C']);
  assert.deepEqual(r.waiting.map((w) => w.id), ['A', 'B']);
});

test('drift lists changed files outside the claim and those another ticket holds', () => {
  const claims = { A: { files: ['a.ts'] }, B: { files: ['b.ts'] } };
  const d = drift(['a.ts', 'b.ts', 'c.ts', 'vault/build/assumptions.md'], claims, 'A');
  assert.deepEqual(d.unclaimed, ['b.ts', 'c.ts']);
  assert.deepEqual(d.clashes, [{ file: 'b.ts', holder: 'B' }]);
});

test('parseFootprint reads the last files object', () => {
  const fp = parseFootprint('thinking {"files":["old.ts"]}\nmore\n{"files":["app/a.ts","supabase/migrations/<new>.sql"],"notes":"two"}');
  assert.deepEqual(fp.files, ['app/a.ts', 'app/src/server/db/database.types.ts', 'supabase/migrations/<new>.sql']);
  assert.equal(fp.notes, 'two');
  assert.equal(parseFootprint('no json here'), null);
});

test('EZD-2059 parseFootprint: notes holding {a,b}, the EZD-812 answer from loop.log 2026-12-02 (AC-EZD-2059-1, AC-EZD-2059-2)', () => {
  const answer = 'I read the plan and the spec.\n{"files":["app/src/editor/plan/underlay.ts","app/e2e/detail-editor.spec.ts","vault/build/assumptions/EZD-812.md","vault/build/wording-for-josh.md"],"notes":"No migration: per the settled EZD-812 assumption, the underlay {sourceFileId,page,calibration} is kept in the page JSON."}';
  const fp = parseFootprint(answer);
  assert.ok(fp);
  assert.deepEqual(fp.files, ['app/e2e/detail-editor.spec.ts', 'app/src/editor/plan/underlay.ts', 'vault/build/assumptions/EZD-812.md', 'vault/build/wording-for-josh.md']);
  assert.equal(fp.notes, 'No migration: per the settled EZD-812 assumption, the underlay {sourceFileId,page,calibration} is kept in the page JSON.');
});

test('EZD-2059 parseFootprint: notes holding ] and } and escaped quotes (AC-EZD-2059-1, AC-EZD-2059-2)', () => {
  const fp = parseFootprint('{"files":["a.ts"],"notes":"keeps arr[0]} and \\"quoted {x\\" text"}');
  assert.deepEqual(fp.files, ['a.ts']);
  assert.equal(fp.notes, 'keeps arr[0]} and "quoted {x" text');
});

test('EZD-2059 parseFootprint: a files entry with brackets (AC-EZD-2059-1, AC-EZD-2059-2)', () => {
  const fp = parseFootprint('{"files":["app/src/app/api/projects/[id]/route.ts","app/src/app/[slug]/page.tsx"],"notes":"routes"}');
  assert.deepEqual(fp.files, ['app/src/app/[slug]/page.tsx', 'app/src/app/api/projects/[id]/route.ts']);
  assert.equal(fp.notes, 'routes');
});

test('EZD-2059 parseFootprint: text after the object, and the last of two objects wins (AC-EZD-2059-1, AC-EZD-2059-2)', () => {
  const fp = parseFootprint('Draft: {"files":["old.ts"],"notes":"draft {x}"}\nFinal:\n{"files":["new.ts"],"notes":"final {y}"}\nThat is all } done.');
  assert.deepEqual(fp.files, ['new.ts']);
  assert.equal(fp.notes, 'final {y}');
});

test('EZD-2059 parseFootprint: null when no object parses (AC-EZD-2059-1, AC-EZD-2059-2)', () => {
  assert.equal(parseFootprint(''), null);
  assert.equal(parseFootprint('no json here { } ]'), null);
  assert.equal(parseFootprint('{"files":["a.ts"],"notes":"cut off {sourceFileId,page'), null);
  assert.equal(parseFootprint('{"files":"a.ts"}'), null);
});

// AC-EZD-2059-3: the safeguards around a footprint are unchanged. An answer with no complete object is still no
// footprint (the loop then runs the ticket alone), a ticket with no footprint is still not scheduled beside others,
// and a parsed footprint still feeds the same claims and drift checks.
test('EZD-2059 no footprint still means not scheduled; claims and drift unchanged (AC-EZD-2059-3)', () => {
  const cut = '{"files":["app/e2e/detail-editor.spec.ts"],"notes":"No migration: underlay {sourceFileId,page,calibr';
  assert.equal(parseFootprint(cut), null);
  const fp = parseFootprint('{"files":["x.ts"],"notes":"holds {x}"}');
  const r = schedule({ candidates: [T('A'), T('B')], footprints: { A: fp }, claims: {}, free: 2 });
  assert.deepEqual(r.start.map((t) => t.id), ['A']);
  assert.deepEqual(r.waiting.map((w) => w.id), ['B']);
  const held = schedule({ candidates: [T('A')], footprints: { A: fp }, claims: { R: { files: ['x.ts'] } }, free: 2 });
  assert.deepEqual(held.start, []);
  const d = drift(['x.ts', 'y.ts'], { A: { files: fp.files } }, 'A');
  assert.deepEqual(d.unclaimed, ['y.ts']);
});

test('claimFiles takes free files and refuses held ones', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'lanes-'));
  mkdirSync(path.join(root, 'vault/build'), { recursive: true });
  try {
    withClaims(root, (c) => { c.A = { lane: 0, files: ['a.ts'] }; c.B = { lane: 1, files: ['b.ts'] }; });
    assert.deepEqual(claimFiles(root, 'A', ['c.ts']), { ok: true, added: ['c.ts'], clashes: [] });
    const r = claimFiles(root, 'A', ['b.ts', 'd.ts']);
    assert.equal(r.ok, false);
    assert.deepEqual(r.clashes, [{ file: 'b.ts', holder: 'B' }]);
    assert.deepEqual(readClaims(root).A.files, ['a.ts', 'c.ts']);
    assert.equal(claimFiles(root, 'Z', ['e.ts']).ok, false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('claim.mjs exits 2 and prints the BLOCKED line the loop waits on when a file is held', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'lanes-'));
  mkdirSync(path.join(root, 'vault/build'), { recursive: true });
  try {
    withClaims(root, (c) => { c['EZD-1'] = { lane: 0, files: [] }; c['EZD-2'] = { lane: 1, files: ['b.ts'] }; });
    const cli = path.join(path.dirname(fileURLToPath(import.meta.url)), '../claim.mjs');
    const env = { ...process.env, EZD_BUILD_ROOT: root, EZD_TICKET: 'EZD-1' };
    const held = spawnSync(process.execPath, [cli, 'b.ts'], { env, encoding: 'utf8' });
    assert.equal(held.status, 2);
    assert.match(held.stdout, /^BLOCKED: waits for EZD-2 \(file held\)$/m);
    const free = spawnSync(process.execPath, [cli, 'c.ts'], { env, encoding: 'utf8' });
    assert.equal(free.status, 0);
    assert.deepEqual(readClaims(root)['EZD-1'].files, ['c.ts']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a file in the shared list may be held by two lanes; every other file still clashes', () => {
  const shared = new Set(['vault/build/assumptions.md', 'app/src/editor/ProjectEditor.tsx']);
  const footprints = { A: { files: ['app/src/editor/ProjectEditor.tsx', 'a.ts'] }, B: { files: ['app/src/editor/ProjectEditor.tsx', 'b.ts'] }, C: { files: ['a.ts'] } };
  const r = schedule({ candidates: [T('A'), T('B'), T('C')], footprints, claims: {}, free: 3, shared });
  assert.deepEqual(r.start.map((t) => t.id), ['A', 'B']);
  assert.deepEqual(r.waiting.map((w) => w.id), ['C']);
});

test('two not-yet-named new files in one folder do not clash, new migrations included (EZD-1941)', () => {
  assert.deepEqual(overlaps(['app/src/server/db/<new>'], { B: { files: ['app/src/server/db/<new>'] } }, 'A'), []);
  assert.deepEqual(overlaps(['supabase/migrations/<new>.sql'], { B: { files: ['supabase/migrations/<new>.sql'] } }, 'A'), []);
});

// EZD-1942: a file the branch added in a folder its footprint named with a `<new>` placeholder is in its claim.
test('a new file under a claimed <new> placeholder is not drift; an edited file there still is', () => {
  const claims = { A: { files: ['app/e2e/<new>', 'app/src/lib/x/<new>', 'app/src/y/<new>.spec.ts'] }, B: { files: ['app/e2e/old.spec.ts'] } };
  const changed = ['app/e2e/new-flow.spec.ts', 'app/e2e/old.spec.ts', 'app/src/lib/x/a.test.ts', 'app/src/lib/x/deep/b.test.ts', 'app/src/y/c.spec.ts', 'app/src/y/d.test.ts'];
  const added = ['app/e2e/new-flow.spec.ts', 'app/src/lib/x/a.test.ts', 'app/src/lib/x/deep/b.test.ts', 'app/src/y/c.spec.ts', 'app/src/y/d.test.ts'];
  const d = drift(changed, claims, 'A', undefined, added);
  // old.spec.ts existed (not added); deep/ is a subfolder; d.test.ts does not end with the placeholder's `.spec.ts`.
  assert.deepEqual(d.unclaimed, ['app/e2e/old.spec.ts', 'app/src/lib/x/deep/b.test.ts', 'app/src/y/d.test.ts']);
  assert.deepEqual(d.clashes, [{ file: 'app/e2e/old.spec.ts', holder: 'B' }]);
  // Without the added list (the old call), every file outside the exact names drifts.
  assert.equal(drift(changed, claims, 'A').unclaimed.length, 6);
});

test('placeholderCovers matches the same folder and the suffix after <new>', () => {
  assert.equal(placeholderCovers('app/e2e/<new>', 'app/e2e/a.spec.ts'), true);
  assert.equal(placeholderCovers('app/e2e/<new>.spec.ts', 'app/e2e/a.spec.ts'), true);
  assert.equal(placeholderCovers('app/e2e/<new>.spec.ts', 'app/e2e/a.test.ts'), false);
  assert.equal(placeholderCovers('app/e2e/<new>', 'app/e2e/sub/a.spec.ts'), false);
  assert.equal(placeholderCovers('app/e2e/<new>', 'app/e2eX/a.spec.ts'), false);
  assert.equal(placeholderCovers('app/e2e/a.ts', 'app/e2e/a.ts'), false);
});

test('a new file under a <new> placeholder is still a clash when another lane named the same new path', () => {
  const claims = { A: { files: ['app/e2e/<new>'] }, B: { files: ['app/e2e/foo.spec.ts'] } };
  const d = drift(['app/e2e/foo.spec.ts', 'app/e2e/bar.spec.ts'], claims, 'A', undefined, ['app/e2e/foo.spec.ts', 'app/e2e/bar.spec.ts']);
  assert.deepEqual(d.unclaimed, []);
  assert.deepEqual(d.placed, ['app/e2e/foo.spec.ts', 'app/e2e/bar.spec.ts']);
  assert.deepEqual(d.clashes, [{ file: 'app/e2e/foo.spec.ts', holder: 'B' }]);
});

// EZD-1953 (AC-EZD-1953-3): a builder records its assumptions in vault/build/assumptions/<its ticket>.md, never a
// shared file; that file is its own without a claim, and another ticket's file is still drift.
test('EZD-1953 a ticket\'s own assumptions file is never drift; another ticket\'s is (AC-EZD-1953-3)', () => {
  const claims = { A: { files: ['a.ts'] }, B: { files: ['b.ts'] } };
  const d = drift(['a.ts', 'vault/build/assumptions/A.md', 'vault/build/assumptions/B.md'], claims, 'A', undefined, ['vault/build/assumptions/A.md', 'vault/build/assumptions/B.md']);
  assert.deepEqual(d.unclaimed, ['vault/build/assumptions/B.md']);
  assert.deepEqual(d.clashes, []);
});

// ---------- EZD-2051: the generated wording-for-josh.md never holds a lane ----------
const W = 'vault/build/wording-for-josh.md';

test('EZD-2051 wording-for-josh.md is exempt like assumptions.md, in the built-in set and the repo\'s shared set (AC-EZD-2051-1)', () => {
  assert.equal(WORDING_FILE, W);
  assert.equal(WORDING, W, 'the file the assumptions index generates');
  assert.ok(SHARED_OK.has(W));
  assert.ok(SHARED_OK.has('vault/build/assumptions.md'));
  assert.ok(sharedSet(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')).has(W));
  assert.deepEqual(impliedFiles([W, 'a.ts']), ['a.ts']);
  assert.deepEqual(overlaps([W], { B: { files: [W] } }, 'A'), []);
});

test('EZD-2051 two footprints that both list wording-for-josh.md both start; neither waits (AC-EZD-2051-1)', () => {
  // The 2026-11-30 case: EZD-721 waited only because EZD-620's claim named the file.
  const footprints = { 'EZD-721': { files: [W, 'app/a.ts'] }, 'EZD-1420': { files: [W, 'app/b.ts'] } };
  const held = { 'EZD-620': { files: [W, 'app/c.ts'] } };
  const r = schedule({ candidates: [T('EZD-721'), T('EZD-1420')], footprints, claims: held, free: 2 });
  assert.deepEqual(r.start.map((t) => t.id), ['EZD-721', 'EZD-1420']);
  assert.deepEqual(r.waiting, []);
});

test('EZD-2051 a claim on wording-for-josh.md holds nothing: two tickets both claim it (AC-EZD-2051-1)', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'lanes-'));
  mkdirSync(path.join(root, 'vault/build'), { recursive: true });
  try {
    withClaims(root, (c) => { c.A = { lane: 1, files: [] }; c.B = { lane: 2, files: [] }; });
    assert.deepEqual(claimFiles(root, 'A', [W, 'a.ts']), { ok: true, added: ['a.ts'], clashes: [] });
    assert.deepEqual(claimFiles(root, 'B', [W, 'b.ts']), { ok: true, added: ['b.ts'], clashes: [] });
    assert.deepEqual(readClaims(root), { A: { lane: 1, files: ['a.ts'] }, B: { lane: 2, files: ['b.ts'] } });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('EZD-2051 a branch that changed wording-for-josh.md is not drift and no clash, even against an old claim that lists it (AC-EZD-2051-1)', () => {
  const claims = { A: { files: ['a.ts'] }, B: { files: ['b.ts', W] } };
  const d = drift(['a.ts', W], claims, 'A');
  assert.deepEqual(d, { unclaimed: [], placed: [], clashes: [] });
});

test('EZD-2051 every other claim still holds: a file next to wording-for-josh.md clashes, waits and is drift (AC-EZD-2051-3)', () => {
  const other = 'vault/build/progress.md';
  assert.deepEqual(overlaps([W, other, 'a.ts'], { B: { files: [W, other] } }, 'A'), [{ file: other, holder: 'B' }]);
  const r = schedule({ candidates: [T('A'), T('C')], footprints: { A: { files: [W, 'a.ts'] }, C: { files: [W, 'a.ts'] } }, claims: {}, free: 2 });
  assert.deepEqual(r.start.map((t) => t.id), ['A']);
  assert.deepEqual(r.waiting, [{ id: 'C', reason: 'needs a.ts (A)' }]);
  const d = drift(['a.ts', 'b.ts', 'c.ts', W], { A: { files: ['a.ts'] }, B: { files: ['b.ts'] } }, 'A');
  assert.deepEqual(d.unclaimed, ['b.ts', 'c.ts']);
  assert.deepEqual(d.clashes, [{ file: 'b.ts', holder: 'B' }]);
  // A ticket's own assumptions file is still its own; another ticket's is still drift.
  assert.deepEqual(drift(['vault/build/assumptions/B.md', W], { A: { files: [] } }, 'A').unclaimed, ['vault/build/assumptions/B.md']);
});
