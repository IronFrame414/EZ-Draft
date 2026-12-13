// EZD-2154: the git fixture's `recommitHolding` (the hash search behind release.test.mjs `retipHolding`).
// The release tests timed out as a whole file on busy lane gates because that search started two git
// processes per candidate message. These tests pin what the fixture must still give (a real commit on HEAD
// whose hash holds the text, same tree and parent, clean work tree) and the fixed number of git processes.
// `git` is real, in temporary repositories; nothing reaches the network. Node 22 built-ins only.
//
// AC-EZD-2154-1: the cause and its evidence are on file in vault/build/assumptions/EZD-2154.md (U5).
// AC-EZD-2154-2 (5 runs in a row under load, no expectation removed): what made a run slow was the number of git
//   processes the search started, which grew with luck and slowed with load. U4 pins that number at 4 for any
//   number of candidates; U6 pins that release.test.mjs uses this search and keeps its 38 tests, its 380 checks
//   and the 10 runs of E4. The 5 timed runs themselves are in the assumptions file (a test cannot load the Mac).
// AC-EZD-2154-3: no time limit is raised (U7). Expected values are the ones in force before this ticket
//   (commit 3845ff26f): 60 s for the CLI and the migration check, 300 s a file in the scripts stage.
// AC-EZD-2154-4 (the gate passes): the gate's scripts tests stage runs this file and release.test.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { REPO_ROOT, makeRepo, git, commitFiles, recommitHolding } from './git-fixture.mjs';

const read = (rel) => readFileSync(path.join(REPO_ROOT, rel), 'utf8');

function makeTwoCommits(t) {
  const repo = makeRepo();
  t.after(() => repo.cleanup());
  const c1 = commitFiles(repo.work, { 'a.txt': 'one\n' }, 'C1');
  const c2 = commitFiles(repo.work, { 'b.txt': 'two\n' }, 'C2');
  git(repo.work, 'push', '-q', 'origin', 'main');
  return { ...repo, c1, c2 };
}

test('EZD-2154 recommitHolding puts a real commit holding the text on HEAD, same tree and parent', (t) => {
  const R = makeTwoCommits(t);
  const treeBefore = git(R.work, 'rev-parse', 'HEAD^{tree}');
  const sha = recommitHolding(R.work, '403', (n) => `C2 add note 1.${n}`, 4000);

  assert.match(sha, /^[0-9a-f]{40}$/, 'a 40 character hash');
  assert.ok(sha.includes('403'), `the hash holds 403: ${sha}`);
  assert.notEqual(sha, R.c2, 'HEAD is a new commit');
  assert.equal(git(R.work, 'rev-parse', 'HEAD'), sha, 'HEAD is the returned commit');
  assert.equal(git(R.work, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'still on main');
  assert.equal(git(R.work, 'cat-file', '-t', sha), 'commit', 'git reads it as a commit');
  assert.equal(git(R.work, 'rev-parse', 'HEAD^{tree}'), treeBefore, 'same tree');
  assert.equal(git(R.work, 'rev-parse', 'HEAD^'), R.c1, 'same parent');
  assert.match(git(R.work, 'log', '-1', '--format=%B'), /^C2 add note 1\.[0-9]+$/, 'the message is one of the candidates');
  assert.equal(git(R.work, 'log', '-1', '--format=%an <%ae>'), 'EZ Draft Test <test@example.test>', 'same author');
  assert.equal(git(R.work, 'status', '--porcelain'), '', 'the work tree is clean');
  git(R.work, 'fsck', '--strict', '--no-dangling');
  // The fixture's next step: the new tip can be force-pushed.
  git(R.work, 'push', '-q', '-f', 'origin', 'main');
  assert.equal(git(R.origin, 'rev-parse', 'main'), sha, 'origin main is the new tip');
});

test('EZD-2154 recommitHolding gives a different commit for a different message series', (t) => {
  const R = makeTwoCommits(t);
  const first = recommitHolding(R.work, '403', (n) => `C2 add note 1.${n}`, 4000);
  const second = recommitHolding(R.work, '403', (n) => `C2 add note 2.${n}`, 4000);
  assert.notEqual(first, second, 'two series, two tips');
  assert.ok(second.includes('403'), `the second hash holds 403: ${second}`);
  assert.equal(git(R.work, 'rev-parse', 'HEAD^'), R.c1, 'the parent is still C1');
});

test('EZD-2154 recommitHolding stops after `tries` candidates and leaves HEAD alone', (t) => {
  const R = makeTwoCommits(t);
  // `zz` is not hexadecimal, so no hash can hold it.
  assert.throws(() => recommitHolding(R.work, 'zz', (n) => `C2 add note 1.${n}`, 25), {
    message: 'no commit hash holding zz in 25 tries',
  });
  assert.equal(git(R.work, 'rev-parse', 'HEAD'), R.c2, 'HEAD is unchanged');
});

test('EZD-2154 U4 recommitHolding starts 4 git processes, however many candidates it takes (AC-EZD-2154-2)', (t) => {
  const R = makeTwoCommits(t);
  // A `git` earlier on PATH that writes one line per start, then runs the real git.
  const found = spawnSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' });
  const realGit = found.stdout.trim();
  assert.ok(realGit && existsSync(realGit), `real git found: ${realGit}`);
  const shimDir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2154-'));
  const log = path.join(shimDir, 'calls.log');
  const savedPath = process.env.PATH;
  t.after(() => {
    process.env.PATH = savedPath;
    rmSync(shimDir, { recursive: true, force: true });
  });
  writeFileSync(log, '');
  writeFileSync(path.join(shimDir, 'git'), `#!/bin/sh\necho "$*" >> '${log}'\nexec '${realGit}' "$@"\n`);
  chmodSync(path.join(shimDir, 'git'), 0o755);
  process.env.PATH = `${shimDir}${path.delimiter}${savedPath}`;

  let asked = 0;
  const sha = recommitHolding(
    R.work,
    '403',
    (n) => {
      asked = n;
      return `C2 add note 1.${n}`;
    },
    4000,
  );
  process.env.PATH = savedPath;

  assert.ok(sha.includes('403'), `the hash holds 403: ${sha}`);
  const starts = readFileSync(log, 'utf8').split('\n').filter(Boolean);
  // cat-file (read HEAD), hash-object (write the commit), reset --soft (move HEAD), rev-parse (read it back).
  assert.equal(starts.length, 4, `4 git processes for ${asked} candidates: ${JSON.stringify(starts)}`);
  assert.equal(starts.filter((l) => l.includes('--amend')).length, 0, 'no commit --amend');
});

test('EZD-2154 U5 the cause of the time-outs is on file with the slow test and its timing (AC-EZD-2154-1)', () => {
  const row = read('vault/build/assumptions/EZD-2154.md')
    .split('\n')
    .find((l) => l.startsWith('| EZD-2154 |') && l.includes('AC-EZD-2154-1'));
  assert.ok(row, 'a row of EZD-2154 names AC-EZD-2154-1');
  assert.ok(row.includes('retipHolding'), 'it names the slow fixture step');
  assert.ok(row.includes('EZD-257 E4 the T8 record-failure case passes on 10 fresh release runs'), 'it names the slow test');
  assert.match(row, /E4 alone [0-9.]+ s/, 'it gives the slow test\'s timing');
  assert.match(row, /whole file [0-9.]+ s/, 'it gives the whole file\'s timing');
  assert.match(row, /[0-9]+ git processes/, 'it gives the git process count');
  assert.ok(row.includes('--test-timeout=300000'), 'it names the limit the file passed');
});

test('EZD-2154 U6 release.test.mjs searches in process and keeps every test and check (AC-EZD-2154-2)', () => {
  const src = read('scripts/release/__tests__/release.test.mjs');
  assert.ok(!src.includes("'--amend'"), 'no git commit --amend per candidate');
  assert.ok(
    src.includes('recommitHolding(R.work, text, (n) => `C2 add note ${retipRuns}.${n}`, 4000)'),
    'retipHolding uses recommitHolding with the same messages and the same 4000 cap',
  );
  // Counts of the file before this ticket (commit 3845ff26f): 38 tests, 380 assert calls.
  assert.equal(src.match(/^\s*test\(/gm).length, 38, '38 tests');
  assert.equal(src.match(/assert(\.[a-zA-Z]+)?\(/g).length, 380, '380 assert calls');
  assert.ok(
    src.includes('for (let i = 0; i < 10; i += 1) tips.push(await runLaterCase(mod, bs, t, LATER_CASE_C));'),
    'E4 still makes 10 fresh release runs',
  );
  assert.ok(src.includes("assert.equal(new Set(tips).size, 10, `10 distinct tips: ${JSON.stringify(tips)}`);"), 'E4 still wants 10 distinct tips');
  assert.ok(src.includes("assert.ok(R.tip.includes('403'), `(c) the tip holds 403: ${R.tip}`);"), 'case (c) still wants 403 in the tip');
});

test('EZD-2154 U7 no time limit is raised: 60 s for the CLI and the check, 300 s a file in the gate (AC-EZD-2154-3)', () => {
  const limits = (src) => [...src.matchAll(/\btimeout: ([0-9_]+)/g)].map((m) => Number(m[1].replaceAll('_', '')));
  assert.deepEqual(limits(read('scripts/release/__tests__/release.test.mjs')), [60000], 'release.test.mjs: one limit, 60 s');
  assert.deepEqual(limits(read('scripts/release/__tests__/git-fixture.mjs')), [60000], 'git-fixture.mjs: one limit, 60 s');
  const stage = [...read('scripts/check.mjs').matchAll(/--test-timeout=([0-9]+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(stage, [300000], 'scripts tests stage: 300 s a file');
});
