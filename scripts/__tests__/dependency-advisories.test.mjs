// EZD-425: the lockfile holds only patched versions of the packages named by four advisories.
// Fixed-in versions come from the advisories themselves (ticket spec_ref, 2026-11-19):
//   GHSA-mfr8-8qww-v76h, GHSA-vc7v-qv4w-wrv8  next >=16.4.5
//   GHSA-3g3m-2fjr-6pw4                       glob >=14.0.2 (affected >=9.0.0 <=14.0.1)
//   GHSA-g3hv-75wg-m249                       minimatch >=11.0.1 (affected >=7.0.0 <11.0.1), via glob
// EZD-1934: the whole workspace, dev-only paths included (workbox-build's glob, typescript-estree's minimatch
// under eslint-config-next), is held to the same ranges by the pnpm-workspace.yaml overrides.
// Reads pnpm-lock.yaml only; never calls the npm registry.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const lock = readFileSync(fileURLToPath(new URL('../../pnpm-lock.yaml', import.meta.url)), 'utf8');
const appPkg = JSON.parse(readFileSync(fileURLToPath(new URL('../../app/package.json', import.meta.url)), 'utf8'));

function cmp(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if (pa[i] !== pb[i]) return pa[i] - pb[i];
  return 0;
}

function lockedVersions(name) {
  const re = new RegExp(`^  '?${name.replace('/', '\\/')}@(\\d+\\.\\d+\\.\\d+)[(:']`, 'gm');
  return [...new Set([...lock.matchAll(re)].map((m) => m[1]))];
}

test('next is pinned and locked at 16.4.5 or later', () => {
  assert.ok(cmp(appPkg.dependencies.next, '16.4.5') >= 0, `app/package.json next ${appPkg.dependencies.next}`);
  const versions = lockedVersions('next');
  assert.ok(versions.length > 0);
  for (const v of versions) assert.ok(cmp(v, '16.4.5') >= 0, `next ${v} in pnpm-lock.yaml`);
});

test('every locked glob in the affected major range is 14.0.2 or later', () => {
  const versions = lockedVersions('glob');
  assert.ok(versions.length > 0);
  for (const v of versions) {
    const affected = cmp(v, '9.0.0') >= 0 && cmp(v, '14.0.1') <= 0;
    assert.ok(!affected, `glob ${v} in pnpm-lock.yaml`);
  }
});

test('every glob takes minimatch 11.0.1 or later', () => {
  const snapshots = [...lock.matchAll(/^  glob@[^\n]*:\n    dependencies:\n((?:      [^\n]*\n)+)/gm)];
  assert.ok(snapshots.length > 0);
  for (const s of snapshots) {
    const mm = /minimatch: (\d+\.\d+\.\d+)/.exec(s[1]);
    assert.ok(mm, 'glob depends on minimatch');
    assert.ok(cmp(mm[1], '11.0.1') >= 0, `glob takes minimatch ${mm[1]}`);
  }
});

test('the three Sentry app packages stay at one version', () => {
  const d = appPkg.dependencies;
  assert.equal(d['@sentry/core'], d['@sentry/nextjs']);
  assert.equal(d['@sentry/browser'], d['@sentry/nextjs']);
});

// EZD-1934: any package, any path. Affected ranges from the advisories: glob >=9.0.0 <=14.0.1, minimatch >=7.0.0 <11.0.1.
test('no glob or minimatch in an advisory range is locked or depended on anywhere in the workspace', () => {
  const affected = {
    glob: (v) => cmp(v, '9.0.0') >= 0 && cmp(v, '14.0.1') <= 0,
    minimatch: (v) => cmp(v, '7.0.0') >= 0 && cmp(v, '11.0.1') < 0,
  };
  for (const [name, isAffected] of Object.entries(affected)) {
    const packages = lockedVersions(name);
    assert.ok(packages.length > 0, `${name} is in pnpm-lock.yaml`);
    const deps = [...lock.matchAll(new RegExp(`^ +${name}: '?(\\d+\\.\\d+\\.\\d+)`, 'gm'))].map((m) => m[1]);
    const imports = [...lock.matchAll(new RegExp(`^ +${name}:\\n +specifier: [^\\n]*\\n +version: (\\d+\\.\\d+\\.\\d+)`, 'gm'))].map(
      (m) => m[1],
    );
    for (const v of [...packages, ...deps, ...imports]) assert.ok(!isAffected(v), `${name} ${v} in pnpm-lock.yaml`);
  }
});

// EZD-428: GHSA-6jpm-p5cq-9q44, terser affected >=5.0.0 <5.51.3, fixed in 5.51.3 (ticket spec_ref, 2026-12-02).
// terser comes in only through @rollup/plugin-terser (workbox-build) and as vite's optional peer; held by the
// pnpm-workspace.yaml override.
// AC-EZD-428-1: what pnpm audit reads, the lockfile, holds no terser in GHSA-6jpm-p5cq-9q44's range.
test('AC-EZD-428-1 no terser in the advisory range is locked or depended on anywhere in the workspace', () => {
  const isAffected = (v) => cmp(v, '5.0.0') >= 0 && cmp(v, '5.51.3') < 0;
  const packages = lockedVersions('terser');
  assert.ok(packages.length > 0, 'terser is in pnpm-lock.yaml');
  const deps = [...lock.matchAll(/^ +terser: '?(\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const peers = [...lock.matchAll(/\(terser@(\d+\.\d+\.\d+)\)/g)].map((m) => m[1]);
  for (const v of [...packages, ...deps, ...peers]) assert.ok(!isAffected(v), `terser ${v} in pnpm-lock.yaml`);
});

const workspaceYaml = readFileSync(fileURLToPath(new URL('../../pnpm-workspace.yaml', import.meta.url)), 'utf8');
const architecture = readFileSync(fileURLToPath(new URL('../../docs/architecture.md', import.meta.url)), 'utf8');

// AC-EZD-428-1: terser is not in any package.json, so it moves by a pnpm override to a patched version.
test('AC-EZD-428-1 terser is held by an override to a patched version', () => {
  const m = /^  terser@>=5\.0\.0 <5\.51\.3: (\d+\.\d+\.\d+)$/m.exec(workspaceYaml);
  assert.ok(m, 'pnpm-workspace.yaml overrides terser@>=5.0.0 <5.51.3');
  assert.ok(cmp(m[1], '5.51.3') >= 0, `override target ${m[1]}`);
  assert.equal(appPkg.dependencies?.terser, undefined);
  assert.equal(appPkg.devDependencies?.terser, undefined);
});

// AC-EZD-428-3: the Dependencies table lists the override with the advisory it answers, at the overridden version.
test('AC-EZD-428-3 docs/architecture.md Dependencies lists the terser override and its advisory', () => {
  const target = /^  terser@>=5\.0\.0 <5\.51\.3: (\d+\.\d+\.\d+)$/m.exec(workspaceYaml)[1];
  const row = architecture.split('\n').find((l) => l.startsWith('| `terser` |'));
  assert.ok(row, 'terser row in Dependencies');
  assert.ok(row.includes(`| \`${target}\` |`), `row version is ${target}`);
  assert.ok(row.includes('terser@>=5.0.0 <5.51.3'), 'row names the override');
  assert.ok(row.includes('GHSA-6jpm-p5cq-9q44'), 'row names the advisory');
});

// AC-EZD-428-2: the terser the PWA service worker build uses (workbox-build -> @rollup/plugin-terser) is the
// patched one and still minifies to code that behaves the same (add(2, 3) is 5).
test('AC-EZD-428-2 the build path terser is patched and keeps behaviour', async () => {
  const fromApp = createRequire(fileURLToPath(new URL('../../app/package.json', import.meta.url)));
  const fromWorkbox = createRequire(fromApp.resolve('workbox-build/package.json'));
  const fromPlugin = createRequire(fromWorkbox.resolve('@rollup/plugin-terser'));
  const entry = fromPlugin.resolve('terser');
  const v = /terser@(\d+\.\d+\.\d+)/.exec(entry);
  assert.ok(v, entry);
  assert.ok(cmp(v[1], '5.51.3') >= 0, `terser ${v[1]} on the build path`);
  const { minify } = await import(entry);
  const source = 'function add(first, second) { return first + second; } globalThis.r = add(2, 3);';
  const { code } = await minify(source);
  assert.ok(code.length < source.length);
  const ctx = vm.createContext({});
  ctx.globalThis = ctx;
  vm.runInContext(code, ctx);
  assert.equal(ctx.r, 5);
});

// EZD-429: GHSA-3924-r96c-gp9w, minimatch affected >=11.0.6 <=11.0.9, fixed in 11.0.10 (ticket spec_ref, 2026-12-05).
// minimatch 11 comes in only through glob and @typescript-eslint/typescript-estree; held by the
// pnpm-workspace.yaml override, widened from the EZD-1934 one so it also covers GHSA-g3hv-75wg-m249's range.
const MINIMATCH_OVERRIDE = /^  minimatch@>=7\.0\.0 <11\.0\.10: (\d+\.\d+\.\d+)$/m;

// AC-EZD-429-1: what pnpm audit reads, the lockfile, holds no minimatch in GHSA-3924-r96c-gp9w's range.
test('AC-EZD-429-1 no minimatch in the advisory range is locked or depended on anywhere in the workspace', () => {
  const isAffected = (v) => cmp(v, '11.0.6') >= 0 && cmp(v, '11.0.9') <= 0;
  const packages = lockedVersions('minimatch');
  assert.ok(packages.length > 0, 'minimatch is in pnpm-lock.yaml');
  const deps = [...lock.matchAll(/^ +minimatch: '?(\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const imports = [...lock.matchAll(/^ +minimatch:\n +specifier: [^\n]*\n +version: (\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const overridden = [...lock.matchAll(/^  minimatch@[^\n:]*: (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]);
  for (const v of [...packages, ...deps, ...imports, ...overridden]) assert.ok(!isAffected(v), `minimatch ${v} in pnpm-lock.yaml`);
});

// AC-EZD-429-1: minimatch is not in any package.json, so it moves by a pnpm override to a patched version.
test('AC-EZD-429-1 minimatch is held by one override to a patched version', () => {
  const entries = workspaceYaml.split('\n').filter((l) => l.startsWith('  minimatch@'));
  assert.equal(entries.length, 1, 'one minimatch override');
  const m = MINIMATCH_OVERRIDE.exec(workspaceYaml);
  assert.ok(m, 'pnpm-workspace.yaml overrides minimatch@>=7.0.0 <11.0.10');
  assert.ok(cmp(m[1], '11.0.10') >= 0, `override target ${m[1]}`);
  assert.equal(appPkg.dependencies?.minimatch, undefined);
  assert.equal(appPkg.devDependencies?.minimatch, undefined);
});

// AC-EZD-429-3: the Dependencies table lists the override with the advisories it answers, at the overridden version.
test('AC-EZD-429-3 docs/architecture.md Dependencies lists the minimatch override and its advisories', () => {
  const target = MINIMATCH_OVERRIDE.exec(workspaceYaml)[1];
  const row = architecture.split('\n').find((l) => l.startsWith('| `minimatch` |'));
  assert.ok(row, 'minimatch row in Dependencies');
  assert.ok(row.includes(`| \`${target}\` |`), `row version is ${target}`);
  assert.ok(row.includes('minimatch@>=7.0.0 <11.0.10'), 'row names the override');
  assert.ok(row.includes('GHSA-3924-r96c-gp9w'), 'row names the advisory');
  assert.ok(row.includes('GHSA-g3hv-75wg-m249'), 'row still names the earlier advisory the override answers');
});

// AC-EZD-429-2: the minimatch on the two paths that use it (lint: typescript-estree; PWA build: workbox-build's
// glob) is the patched one and still matches the same way.
test('AC-EZD-429-2 the lint and build path minimatch is patched and keeps behaviour', async () => {
  const fromApp = createRequire(fileURLToPath(new URL('../../app/package.json', import.meta.url)));
  const fromWorkbox = createRequire(fromApp.resolve('workbox-build/package.json'));
  const fromGlob = createRequire(fromWorkbox.resolve('glob'));
  const fromConfigNext = createRequire(fromApp.resolve('eslint-config-next'));
  const fromTsEslint = createRequire(fromConfigNext.resolve('typescript-eslint'));
  const fromEstree = createRequire(fromTsEslint.resolve('@typescript-eslint/typescript-estree'));
  for (const entry of [fromGlob.resolve('minimatch'), fromEstree.resolve('minimatch')]) {
    const v = /minimatch@(\d+\.\d+\.\d+)/.exec(entry);
    assert.ok(v, entry);
    assert.ok(cmp(v[1], '11.0.10') >= 0, `minimatch ${v[1]} at ${entry}`);
    const { minimatch } = await import(entry);
    assert.equal(minimatch('src/a/b.ts', 'src/**/*.ts'), true);
    assert.equal(minimatch('src/a/b.js', 'src/**/*.ts'), false);
    assert.equal(minimatch('a.png', '*.{png,jpg}'), true);
    assert.equal(minimatch('.hidden', '*'), false);
    assert.equal(minimatch('__proto__', '__proto__'), true);
    assert.equal(minimatch('constructor', '__proto__'), false);
  }
});

// EZD-430: GHSA-rfgr-cjwv-66j6 (ReDoS in range parsing), semver affected >=7.0.0 <7.8.6 (fixed in 7.8.6) and
// >=6.0.0 <6.3.2 (fixed in 6.3.2) (ticket spec_ref, 2026-12-16). semver is in no package.json: 6.x comes in through
// @babel/core (next's styled-jsx) and the eslint plugins, 7.x through sharp and the lint tools; both lines are held
// by pnpm-workspace.yaml overrides.
const SEMVER_OVERRIDES = [
  { line: /^  semver@>=6\.0\.0 <6\.3\.2: (\d+\.\d+\.\d+)$/m, text: 'semver@>=6.0.0 <6.3.2', fixed: '6.3.2', major: 6 },
  { line: /^  semver@>=7\.0\.0 <7\.8\.6: (\d+\.\d+\.\d+)$/m, text: 'semver@>=7.0.0 <7.8.6', fixed: '7.8.6', major: 7 },
];
const semverAffected = (v) =>
  (cmp(v, '6.0.0') >= 0 && cmp(v, '6.3.2') < 0) || (cmp(v, '7.0.0') >= 0 && cmp(v, '7.8.6') < 0);

// AC-EZD-430-1: what pnpm audit reads, the lockfile, holds no semver in either range of GHSA-rfgr-cjwv-66j6.
test('AC-EZD-430-1 no semver in the advisory ranges is locked or depended on anywhere in the workspace', () => {
  const packages = lockedVersions('semver');
  assert.ok(packages.length > 0, 'semver is in pnpm-lock.yaml');
  const deps = [...lock.matchAll(/^ +semver: '?(\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const imports = [...lock.matchAll(/^ +semver:\n +specifier: [^\n]*\n +version: (\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const overridden = [...lock.matchAll(/^  semver@[^\n:]*: (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]);
  const peers = [...lock.matchAll(/\(semver@(\d+\.\d+\.\d+)\)/g)].map((m) => m[1]);
  for (const v of [...packages, ...deps, ...imports, ...overridden, ...peers]) {
    assert.ok(!semverAffected(v), `semver ${v} in pnpm-lock.yaml`);
  }
});

// AC-EZD-430-1: semver is not in any package.json, so each line moves by a pnpm override to a patched version.
test('AC-EZD-430-1 semver 6 and 7 are each held by one override to a patched version', () => {
  const entries = workspaceYaml.split('\n').filter((l) => l.startsWith('  semver@'));
  assert.equal(entries.length, 2, 'two semver overrides');
  for (const o of SEMVER_OVERRIDES) {
    const m = o.line.exec(workspaceYaml);
    assert.ok(m, `pnpm-workspace.yaml overrides ${o.text}`);
    assert.ok(cmp(m[1], o.fixed) >= 0, `override target ${m[1]}`);
    assert.equal(Number(m[1].split('.')[0]), o.major, `override target ${m[1]} stays on ${o.major}.x`);
  }
  const rootPkg = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'));
  for (const pkg of [rootPkg, appPkg]) {
    assert.equal(pkg.dependencies?.semver, undefined);
    assert.equal(pkg.devDependencies?.semver, undefined);
  }
});

// AC-EZD-430-3: the Dependencies table lists both overrides with the advisory they answer, at the overridden versions.
test('AC-EZD-430-3 docs/architecture.md Dependencies lists the semver overrides and their advisory', () => {
  const row = architecture.split('\n').find((l) => l.startsWith('| `semver` |'));
  assert.ok(row, 'semver row in Dependencies');
  assert.ok(row.includes('GHSA-rfgr-cjwv-66j6'), 'row names the advisory');
  for (const o of SEMVER_OVERRIDES) {
    const target = o.line.exec(workspaceYaml)[1];
    assert.ok(row.includes(`\`${target}\``), `row shows ${target}`);
    assert.ok(row.includes(o.text), `row names the override ${o.text}`);
  }
});

// AC-EZD-430-2: the semver on the production paths (6.x: next -> styled-jsx -> @babel/core; 7.x: sharp) is the
// patched one and still compares and matches ranges the same way.
test('AC-EZD-430-2 the production path semver is patched and keeps behaviour', () => {
  const fromApp = createRequire(fileURLToPath(new URL('../../app/package.json', import.meta.url)));
  const fromNext = createRequire(fromApp.resolve('next/package.json'));
  const fromStyledJsx = createRequire(fromNext.resolve('styled-jsx/package.json'));
  const fromBabel = createRequire(fromStyledJsx.resolve('@babel/core'));
  const fromSharp = createRequire(fromApp.resolve('sharp'));
  const paths = [
    { entry: fromBabel.resolve('semver'), fixed: '6.3.2', major: 6 },
    { entry: fromSharp.resolve('semver'), fixed: '7.8.6', major: 7 },
  ];
  for (const p of paths) {
    const v = /semver@(\d+\.\d+\.\d+)/.exec(p.entry);
    assert.ok(v, p.entry);
    assert.equal(Number(v[1].split('.')[0]), p.major, `semver ${v[1]} at ${p.entry}`);
    assert.ok(cmp(v[1], p.fixed) >= 0, `semver ${v[1]} at ${p.entry}`);
    const semver = createRequire(p.entry)(p.entry);
    assert.equal(semver.satisfies('1.2.3', '^1.2.0'), true);
    assert.equal(semver.satisfies('2.0.0', '^1.2.0'), false);
    assert.equal(semver.satisfies('1.2.3', '>=1.0.0 <1.2.3 || 1.2.3'), true);
    assert.equal(semver.satisfies('1.5.0', '1.2.x - 1.4'), false);
    assert.equal(semver.gt('1.10.0', '1.9.9'), true);
    assert.equal(semver.lt('1.0.0-rc.1', '1.0.0'), true);
    assert.equal(semver.valid('not a version'), null);
    assert.equal(semver.coerce('v3.4').version, '3.4.0');
    assert.equal(semver.validRange('>=1.0.0   <2.0.0'), '>=1.0.0 <2.0.0');
  }
});

// EZD-431: GHSA-p4f5-76q4-ffq7 (network-exposed dev server permits remote code execution), vite affected
// >=8.3.0 <8.3.7, fixed in 8.3.7 (ticket spec_ref, 2026-12-16). vite is in no package.json: it comes in through
// vitest and as @sentry/cloudflare's peer (under @sentry/nextjs); held by the pnpm-workspace.yaml override.
const VITE_OVERRIDE = /^  vite@>=8\.3\.0 <8\.3\.7: (\d+\.\d+\.\d+)$/m;
const viteAffected = (v) => cmp(v, '8.3.0') >= 0 && cmp(v, '8.3.7') < 0;

// AC-EZD-431-1: what pnpm audit reads, the lockfile, holds no vite in GHSA-p4f5-76q4-ffq7's range.
test('AC-EZD-431-1 no vite in the advisory range is locked or depended on anywhere in the workspace', () => {
  const packages = lockedVersions('vite');
  assert.ok(packages.length > 0, 'vite is in pnpm-lock.yaml');
  const deps = [...lock.matchAll(/^ +vite: '?(\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const imports = [...lock.matchAll(/^ +vite:\n +specifier: [^\n]*\n +version: (\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const overridden = [...lock.matchAll(/^  vite@[^\n:]*: (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]);
  const peers = [...lock.matchAll(/\(vite@(\d+\.\d+\.\d+)[()]/g)].map((m) => m[1]);
  assert.ok(peers.length > 0, 'vite is a resolved peer in pnpm-lock.yaml');
  for (const v of [...packages, ...deps, ...imports, ...overridden, ...peers]) {
    assert.ok(!viteAffected(v), `vite ${v} in pnpm-lock.yaml`);
  }
});

// AC-EZD-431-1: vite is not in any package.json, so it moves by a pnpm override to a patched version.
test('AC-EZD-431-1 vite is held by one override to a patched version', () => {
  const entries = workspaceYaml.split('\n').filter((l) => l.startsWith('  vite@'));
  assert.equal(entries.length, 1, 'one vite override');
  const m = VITE_OVERRIDE.exec(workspaceYaml);
  assert.ok(m, 'pnpm-workspace.yaml overrides vite@>=8.3.0 <8.3.7');
  assert.ok(cmp(m[1], '8.3.7') >= 0, `override target ${m[1]}`);
  assert.equal(Number(m[1].split('.')[0]), 8, `override target ${m[1]} stays on 8.x`);
  const rootPkg = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'));
  for (const pkg of [rootPkg, appPkg]) {
    assert.equal(pkg.dependencies?.vite, undefined);
    assert.equal(pkg.devDependencies?.vite, undefined);
  }
});

// AC-EZD-431-3: the Dependencies table lists the override with the advisory it answers, at the overridden version.
test('AC-EZD-431-3 docs/architecture.md Dependencies lists the vite override and its advisory', () => {
  const target = VITE_OVERRIDE.exec(workspaceYaml)[1];
  const row = architecture.split('\n').find((l) => l.startsWith('| `vite` |'));
  assert.ok(row, 'vite row in Dependencies');
  assert.ok(row.includes(`| \`${target}\` |`), `row version is ${target}`);
  assert.ok(row.includes('vite@>=8.3.0 <8.3.7'), 'row names the override');
  assert.ok(row.includes('GHSA-p4f5-76q4-ffq7'), 'row names the advisory');
});

// AC-EZD-431-2: the vite on the two paths that take it (unit tests: vitest; production tree: @sentry/nextjs ->
// @sentry/cloudflare's peer) is the patched one and still merges config the same way.
test('AC-EZD-431-2 the vitest and Sentry path vite is patched and keeps behaviour', async () => {
  const fromApp = createRequire(fileURLToPath(new URL('../../app/package.json', import.meta.url)));
  const fromVitest = createRequire(fromApp.resolve('vitest/package.json'));
  const fromSentryNext = createRequire(fromApp.resolve('@sentry/nextjs'));
  const fromCloudflare = createRequire(fromSentryNext.resolve('@sentry/cloudflare'));
  for (const entry of [fromVitest.resolve('vite'), fromCloudflare.resolve('vite')]) {
    const v = /vite@(\d+\.\d+\.\d+)/.exec(entry);
    assert.ok(v, entry);
    assert.equal(Number(v[1].split('.')[0]), 8, `vite ${v[1]} at ${entry}`);
    assert.ok(!viteAffected(v[1]) && cmp(v[1], '8.3.7') >= 0, `vite ${v[1]} at ${entry}`);
    const { mergeConfig } = await import(entry);
    assert.deepEqual(mergeConfig({ test: { include: ['a'] }, define: { A: '1' } }, { test: { include: ['b'] }, define: { B: '2' } }), {
      test: { include: ['a', 'b'] },
      define: { A: '1', B: '2' },
    });
  }
});

// EZD-432: GHSA-p9q2-3w37-w9wr, minimatch affected >=11.0.0 <11.0.25, fixed in 11.0.25 (ticket spec_ref, 2026-12-30).
// minimatch 11 still comes in only through glob and @typescript-eslint/typescript-estree; the EZD-429 override
// (same key, so its tests still hold) now targets a version at or past 11.0.25.
const minimatch432Affected = (v) => cmp(v, '11.0.0') >= 0 && cmp(v, '11.0.25') < 0;

// AC-EZD-432-1: what pnpm audit reads, the lockfile, holds no minimatch in GHSA-p9q2-3w37-w9wr's range.
test('AC-EZD-432-1 no minimatch in the advisory range is locked or depended on anywhere in the workspace', () => {
  const packages = lockedVersions('minimatch');
  assert.ok(packages.length > 0, 'minimatch is in pnpm-lock.yaml');
  const deps = [...lock.matchAll(/^ +minimatch: '?(\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const imports = [...lock.matchAll(/^ +minimatch:\n +specifier: [^\n]*\n +version: (\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const overridden = [...lock.matchAll(/^  minimatch@[^\n:]*: (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]);
  assert.ok(deps.some((v) => v.startsWith('11.')), 'a package depends on minimatch 11');
  for (const v of [...packages, ...deps, ...imports, ...overridden]) assert.ok(!minimatch432Affected(v), `minimatch ${v} in pnpm-lock.yaml`);
});

// AC-EZD-432-1: minimatch is in no package.json, so it moves by the one pnpm override, to a patched 11.x.
test('AC-EZD-432-1 the minimatch override targets a version patched for GHSA-p9q2-3w37-w9wr', () => {
  const entries = workspaceYaml.split('\n').filter((l) => l.startsWith('  minimatch@'));
  assert.equal(entries.length, 1, 'one minimatch override');
  const m = MINIMATCH_OVERRIDE.exec(workspaceYaml);
  assert.ok(m, 'pnpm-workspace.yaml overrides minimatch@>=7.0.0 <11.0.10');
  assert.ok(cmp(m[1], '11.0.25') >= 0, `override target ${m[1]}`);
  assert.equal(Number(m[1].split('.')[0]), 11, `override target ${m[1]} stays on 11.x`);
  const rootPkg = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'));
  for (const pkg of [rootPkg, appPkg]) {
    assert.equal(pkg.dependencies?.minimatch, undefined);
    assert.equal(pkg.devDependencies?.minimatch, undefined);
  }
});

// AC-EZD-432-3: the Dependencies table lists the override at its new version with the advisory it now answers.
test('AC-EZD-432-3 docs/architecture.md Dependencies lists the minimatch override and GHSA-p9q2-3w37-w9wr', () => {
  const target = MINIMATCH_OVERRIDE.exec(workspaceYaml)[1];
  const row = architecture.split('\n').find((l) => l.startsWith('| `minimatch` |'));
  assert.ok(row, 'minimatch row in Dependencies');
  assert.ok(row.includes(`| \`${target}\` |`), `row version is ${target}`);
  assert.ok(row.includes('minimatch@>=7.0.0 <11.0.10'), 'row names the override');
  assert.ok(row.includes('GHSA-p9q2-3w37-w9wr'), 'row names the advisory');
  assert.ok(row.includes('EZD-432'), 'row names the ticket');
});

// AC-EZD-432-2: the minimatch on both paths (lint: typescript-estree; PWA build: workbox-build's glob) is the
// patched one and still matches, compiles and escapes the same way.
test('AC-EZD-432-2 the lint and build path minimatch is patched and keeps behaviour', async () => {
  const fromApp = createRequire(fileURLToPath(new URL('../../app/package.json', import.meta.url)));
  const fromWorkbox = createRequire(fromApp.resolve('workbox-build/package.json'));
  const fromGlob = createRequire(fromWorkbox.resolve('glob'));
  const fromConfigNext = createRequire(fromApp.resolve('eslint-config-next'));
  const fromTsEslint = createRequire(fromConfigNext.resolve('typescript-eslint'));
  const fromEstree = createRequire(fromTsEslint.resolve('@typescript-eslint/typescript-estree'));
  for (const entry of [fromGlob.resolve('minimatch'), fromEstree.resolve('minimatch')]) {
    const v = /minimatch@(\d+\.\d+\.\d+)/.exec(entry);
    assert.ok(v, entry);
    assert.ok(!minimatch432Affected(v[1]) && cmp(v[1], '11.0.25') >= 0, `minimatch ${v[1]} at ${entry}`);
    const { minimatch, Minimatch } = await import(entry);
    assert.equal(minimatch('src/a/b.ts', 'src/**/*.ts'), true);
    assert.equal(minimatch('src/a/b.js', 'src/**/*.ts'), false);
    assert.equal(minimatch('a.jpg', '*.{png,jpg}'), true);
    assert.equal(minimatch('a.gif', '*.{png,jpg}'), false);
    assert.equal(minimatch('.hidden', '*'), false);
    assert.equal(minimatch('.hidden', '*', { dot: true }), true);
    assert.equal(minimatch('a/b/c', '!a/**'), false);
    assert.equal(minimatch('x/b/c', '!a/**'), true);
    assert.equal(minimatch('file3.txt', 'file[0-9].txt'), true);
    assert.equal(minimatch('A.TS', '*.ts', { nocase: true }), true);
    // A large pattern (200 globstar segments) still compiles and matches.
    const many = Array.from({ length: 200 }, () => '**').join('/') + '/*.ts';
    assert.equal(new Minimatch(many).match('a/b/c.ts'), true);
  }
});

// EZD-433: four glob advisories (ticket spec_ref, 2026-12-31). Affected ranges and fixed-in versions:
//   GHSA-c2rc-mfgr-7g6v  >=14.0.0 <14.0.9   fixed in 14.0.9
//   GHSA-hp5p-9wvv-f553  >=14.0.6 <14.0.8   fixed in 14.0.8
//   GHSA-ph72-6qx5-m2gq  >=10.4.0 <=15.0.4  fixed in 15.0.5
//   GHSA-w4g8-mp59-hhc3  >=9.2.0 <15.0.14   fixed in 15.0.14
// glob is in no package.json: it comes in through workbox-build (^11.0.1) and @sentry/bundler-plugins (^14.0.3; the
// latest release still asks ^14), so no parent release takes a patched glob and the pnpm override moves it.
const glob433Advisories = [
  ['GHSA-c2rc-mfgr-7g6v', (v) => cmp(v, '14.0.0') >= 0 && cmp(v, '14.0.9') < 0],
  ['GHSA-hp5p-9wvv-f553', (v) => cmp(v, '14.0.6') >= 0 && cmp(v, '14.0.8') < 0],
  ['GHSA-ph72-6qx5-m2gq', (v) => cmp(v, '10.4.0') >= 0 && cmp(v, '15.0.4') <= 0],
  ['GHSA-w4g8-mp59-hhc3', (v) => cmp(v, '9.2.0') >= 0 && cmp(v, '15.0.14') < 0],
];
const GLOB_OVERRIDE = /^  glob@>=9\.0\.0 <15\.0\.14: (\d+\.\d+\.\d+)$/m;

// AC-EZD-433-1: what pnpm audit reads, the lockfile, holds no glob in any of the four advisory ranges.
test('AC-EZD-433-1 no glob in an advisory range is locked or depended on anywhere in the workspace', () => {
  const packages = lockedVersions('glob');
  assert.ok(packages.length > 0, 'glob is in pnpm-lock.yaml');
  const deps = [...lock.matchAll(/^ +glob: '?(\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const imports = [...lock.matchAll(/^ +glob:\n +specifier: [^\n]*\n +version: (\d+\.\d+\.\d+)/gm)].map((m) => m[1]);
  const overridden = [...lock.matchAll(/^  glob@[^\n:]*: (\d+\.\d+\.\d+)$/gm)].map((m) => m[1]);
  assert.ok(deps.length >= 2, 'workbox-build and @sentry/bundler-plugins depend on glob');
  for (const v of [...packages, ...deps, ...imports, ...overridden]) {
    for (const [id, isAffected] of glob433Advisories) assert.ok(!isAffected(v), `glob ${v} in pnpm-lock.yaml is affected by ${id}`);
  }
});

// AC-EZD-433-1: glob moves by one pnpm override, whose range covers every affected version, to a patched version.
test('AC-EZD-433-1 the glob override covers the advisory ranges and targets a patched glob', () => {
  const entries = workspaceYaml.split('\n').filter((l) => l.startsWith('  glob@'));
  assert.equal(entries.length, 1, 'one glob override');
  const m = GLOB_OVERRIDE.exec(workspaceYaml);
  assert.ok(m, 'pnpm-workspace.yaml overrides glob@>=9.0.0 <15.0.14');
  assert.ok(cmp(m[1], '15.0.14') >= 0, `override target ${m[1]}`);
  for (const [id, isAffected] of glob433Advisories) assert.ok(!isAffected(m[1]), `override target ${m[1]} affected by ${id}`);
  const lockOverride = /^  glob@>=9\.0\.0 <15\.0\.14: (\d+\.\d+\.\d+)$/m.exec(lock);
  assert.ok(lockOverride, 'pnpm-lock.yaml records the same override');
  assert.equal(lockOverride[1], m[1]);
  const rootPkg = JSON.parse(readFileSync(fileURLToPath(new URL('../../package.json', import.meta.url)), 'utf8'));
  for (const pkg of [rootPkg, appPkg]) {
    assert.equal(pkg.dependencies?.glob, undefined);
    assert.equal(pkg.devDependencies?.glob, undefined);
  }
});

// AC-EZD-433-3: the Dependencies table lists the override at its new version with the advisories it answers.
test('AC-EZD-433-3 docs/architecture.md Dependencies lists the glob override and its advisories', () => {
  const target = GLOB_OVERRIDE.exec(workspaceYaml)[1];
  const row = architecture.split('\n').find((l) => l.startsWith('| `glob` |'));
  assert.ok(row, 'glob row in Dependencies');
  assert.ok(row.includes(`| \`${target}\` |`), `row version is ${target}`);
  assert.ok(row.includes('glob@>=9.0.0 <15.0.14'), 'row names the override');
  for (const [id] of glob433Advisories) assert.ok(row.includes(id), `row names ${id}`);
  assert.ok(row.includes('GHSA-3g3m-2fjr-6pw4'), 'row still names the earlier advisory the override answers');
  assert.ok(row.includes('EZD-433'), 'row names the ticket');
});

// AC-EZD-433-2: the glob on both build paths (PWA build: workbox-build's globSync with cwd, follow and ignore;
// Sentry source maps: @sentry/bundler-plugins' glob with absolute and nodir, and escape) is the patched one and
// still finds the same files. Runs on a temporary folder only.
test('AC-EZD-433-2 the workbox-build and Sentry glob is patched and keeps behaviour', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const fromApp = createRequire(fileURLToPath(new URL('../../app/package.json', import.meta.url)));
  const fromWorkbox = createRequire(fromApp.resolve('workbox-build/package.json'));
  const fromNextjs = createRequire(fromApp.resolve('@sentry/nextjs'));
  const fromBundler = createRequire(fromNextjs.resolve('@sentry/bundler-plugins/package.json'));
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'ezd-433-')));
  try {
    for (const dir of ['static/chunks', 'static/css', 'server', 'a[b]']) mkdirSync(path.join(root, dir), { recursive: true });
    for (const f of ['static/chunks/app.js', 'static/chunks/app.js.map', 'static/css/site.css', 'server/page.js', 'a[b]/x.js', 'b.js']) {
      writeFileSync(path.join(root, f), '');
    }
    const sorted = (list) => [...list].map((p) => p.split(path.sep).join('/')).sort();
    for (const entry of [fromWorkbox.resolve('glob'), fromBundler.resolve('glob')]) {
      const v = /glob@(\d+\.\d+\.\d+)/.exec(entry);
      assert.ok(v, entry);
      for (const [id, isAffected] of glob433Advisories) assert.ok(!isAffected(v[1]), `glob ${v[1]} at ${entry} affected by ${id}`);
      const { glob, globSync, escape } = createRequire(entry)(entry);
      // Sentry's ESM build imports the same names from glob's ESM entry.
      const esm = await import(pathToFileURL(path.join(entry.slice(0, entry.indexOf('/glob/') + 6), 'dist/esm/index.min.js')).href);
      for (const name of ['glob', 'globSync', 'escape']) assert.equal(typeof esm[name], 'function', `ESM glob exports ${name}`);
      // workbox-build's call: relative results under cwd, ignore honoured, folders not listed by a file pattern.
      assert.deepEqual(sorted(globSync('**/*.{js,css}', { cwd: root, follow: false, ignore: ['server/**'] })), [
        'a[b]/x.js',
        'b.js',
        'static/chunks/app.js',
        'static/css/site.css',
      ]);
      // An absolute ignore pattern is honoured.
      assert.deepEqual(sorted(globSync('static/**/*.js', { cwd: root, ignore: [path.join(root, 'static/chunks/app.js')] })), []);
      // Sentry's call: absolute paths, files only.
      assert.deepEqual(sorted(await glob(['static/**', 'b.js'], { cwd: root, absolute: true, nodir: true })), [
        `${root}/b.js`,
        `${root}/static/chunks/app.js`,
        `${root}/static/chunks/app.js.map`,
        `${root}/static/css/site.css`,
      ]);
      // Sentry escapes a literal folder name before globbing under it.
      assert.equal(escape('a[b]'), 'a\\[b\\]');
      assert.deepEqual(sorted(globSync(`${escape('a[b]')}/*.js`, { cwd: root })), ['a[b]/x.js']);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
