// EZD-3093 (AC-EZD-3093-1; audit decision on spec Q4: three-edge-projection "installs from the GitHub tag, pinned to a
// commit"): check C1 takes a Dependencies Version that is a GitHub source pinned to one full commit, the same text as
// the package.json spec, and still refuses a branch, a tag, a short commit or a mismatch.
// Fixture repos are built in a temporary directory; nothing is written into the repository.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..', '..', '..');
const checkScript = path.join(root, 'scripts', 'conventions', 'check.mjs');
const tmpRoots = [];
after(() => {
  for (const d of tmpRoots) rmSync(d, { recursive: true, force: true });
});

const COMMIT = '6389f52b04d2104953d96aa104b82b1508c20dd5';
const PIN = `github:gkjohnson/three-edge-projection#${COMMIT}`;

function repo(rowVersion, spec) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd3093-'));
  tmpRoots.push(dir);
  const rows = [
    ['pnpm', '9.1.0'],
    ['three-edge-projection', rowVersion],
  ];
  const files = {
    'docs/architecture.md': [
      '# Architecture (fixture)',
      '',
      '## Dependencies',
      '',
      '| Package | Version | Used in | Why | Added by |',
      '| --- | --- | --- | --- | --- |',
      ...rows.map(([n, v]) => `| \`${n}\` | \`${v}\` | app | fixture | EZD-3093 |`),
      '',
    ].join('\n'),
    'pnpm-workspace.yaml': 'packages:\n  - app\n  - packages/*\n  - worker\n  - spikes/*\n',
    'package.json': JSON.stringify({ name: 'ezdraft', private: true, packageManager: 'pnpm@9.1.0' }),
    'app/package.json': JSON.stringify({
      name: '@ezdraft/app',
      private: true,
      dependencies: { 'three-edge-projection': spec },
    }),
  };
  for (const [rel, content] of Object.entries(files)) {
    const p = path.join(dir, rel);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
  return dir;
}

function run(dir) {
  const r = spawnSync(process.execPath, [checkScript, dir], { encoding: 'utf8' });
  return { code: r.status, out: `${r.stdout || ''}${r.stderr || ''}` };
}

test('EZD-3093 C1 passes a GitHub source pinned to a full commit, listed with the same text', () => {
  const r = run(repo(PIN, PIN));
  assert.equal(r.code, 0, r.out);
});

test('EZD-3093 C1 still fails a GitHub branch, tag or short commit as the Version', () => {
  for (const v of [
    'github:gkjohnson/three-edge-projection',
    'github:gkjohnson/three-edge-projection#main',
    'github:gkjohnson/three-edge-projection#v0.0.12',
    `github:gkjohnson/three-edge-projection#${COMMIT.slice(0, 7)}`,
  ]) {
    const r = run(repo(v, v));
    assert.equal(r.code, 1, `${v}\n${r.out}`);
    assert.ok(r.out.includes('[C1]') && r.out.includes('non-exact Version'), `${v}\n${r.out}`);
  }
});

test('EZD-3093 C1 fails a package.json pin that differs from the row', () => {
  const r = run(repo(PIN, `github:gkjohnson/three-edge-projection#${'0'.repeat(40)}`));
  assert.equal(r.code, 1, r.out);
  assert.ok(r.out.includes('[C1]') && r.out.includes('three-edge-projection'), r.out);
});
