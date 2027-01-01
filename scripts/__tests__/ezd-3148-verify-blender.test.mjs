// EZD-3148 AC-EZD-3148-1, -3: the worker's verify-blender command as a person runs it, a process of its own
// (pnpm --filter @ezdraft/worker worker verify-blender <Blender path>), with the committed fake program in place of
// Blender. Its exit code is 0 when the three scenes rendered and 1 when one failed; every scene still runs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const worker = path.join(root, 'worker');
const fake = path.join(worker, 'src', 'fixtures', 'fake-blender.mjs');

function verify(env) {
  const out = mkdtempSync(path.join(tmpdir(), 'ezd-3148-out-'));
  const home = mkdtempSync(path.join(tmpdir(), 'ezd-3148-home-'));
  try {
    const r = spawnSync(
      process.execPath,
      ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'src/cli.ts', 'verify-blender', fake, '--out', out],
      { cwd: worker, encoding: 'utf8', env: { ...process.env, HOME: home, FAKE_BLENDER_VERSION: '5.3.1', ...env } },
    );
    return { status: r.status, lines: r.stdout.split('\n').filter(Boolean), images: readdirSync(out).sort(), home: readdirSync(home) };
  } finally {
    rmSync(out, { recursive: true, force: true });
    rmSync(home, { recursive: true, force: true });
  }
}

test('AC-EZD-3148-1 three scenes, one line each, three images, exit 0', () => {
  const r = verify({});
  assert.equal(r.status, 0);
  assert.deepEqual(
    r.lines.filter((l) => /^\d-[a-z]+: /.test(l)).map((l) => l.split(':')[0]),
    ['1-neutral', '2-materials', '3-preview'],
  );
  assert.ok(r.lines.filter((l) => /^\d-[a-z]+: done, \d+ x \d+, /.test(l)).length === 3);
  assert.deepEqual(r.images, ['1-neutral.png', '2-materials.png', '3-preview.png']);
  assert.deepEqual(r.home, []);
});

test('AC-EZD-3148-3 a scene that fails to render gives exit 1 and the others still render', () => {
  const r = verify({ FAKE_BLENDER_FAIL: '1-neutral' });
  assert.equal(r.status, 1);
  assert.ok(r.lines.includes('1-neutral: failed (blender_exit_nonzero)'));
  assert.deepEqual(r.images, ['2-materials.png', '3-preview.png']);
});
