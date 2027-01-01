#!/usr/bin/env node
// EZD-3140: a fake Blender program for blender-runner.test.ts; tests never start Blender. It appends its arguments to
// fake-calls.jsonl in the job folder (the argument after "--"), then acts on fake-mode.txt there:
//   ok       copy the committed test PNG to render.png and exit 0
//   exit     print noisy output naming paths outside the job folder, then exit 3
//   missing  exit 0 and write nothing
//   notpng   write text to render.png and exit 0
// EZD-3142: `--version` prints "Blender <FAKE_BLENDER_VERSION>" (the test sets it; the pinned version is written only
// in worker/src/blender-version.ts) and a build line, as Blender does, and exits 0; with no version set it exits 1.
// EZD-3148 (verify-blender.test.ts): a folder with no fake-mode.txt (a fixed scene's copy) is "ok", or "exit" when its
// name holds FAKE_BLENDER_FAIL; each such run appends the folder's name to the file FAKE_BLENDER_LOG names, if set.
// "ok" copies the image FAKE_BLENDER_IMAGE names instead of the test PNG when it is set.
import { appendFileSync, copyFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';

const args = process.argv.slice(2);
if (args[0] === '--version') {
  const version = process.env.FAKE_BLENDER_VERSION;
  if (!version) process.exit(1);
  process.stdout.write(`Blender ${version}\n\tbuild date: 2026-07-14\n\tbuild hash: 0123456789ab\n`);
  process.exit(0);
}
const folder = args[args.indexOf('--') + 1];
appendFileSync(join(folder, 'fake-calls.jsonl'), `${JSON.stringify(args)}\n`);
const modeFile = join(folder, 'fake-mode.txt');
let mode;
if (existsSync(modeFile)) mode = readFileSync(modeFile, 'utf8').trim();
else {
  const name = basename(folder);
  if (process.env.FAKE_BLENDER_LOG) appendFileSync(process.env.FAKE_BLENDER_LOG, `${name}\n`);
  const fail = process.env.FAKE_BLENDER_FAIL;
  mode = fail && name.includes(fail) ? 'exit' : 'ok';
}

if (mode === 'ok') {
  copyFileSync(process.env.FAKE_BLENDER_IMAGE || new URL('./test-image.png', import.meta.url), join(folder, 'render.png'));
  process.exit(0);
}
if (mode === 'missing') process.exit(0);
if (mode === 'notpng') {
  writeFileSync(join(folder, 'render.png'), 'not a png');
  process.exit(0);
}
if (mode === 'exit') {
  const script = args[args.indexOf('--python') + 1];
  process.stdout.write('Blender 4.5.0 (hash 0123456789ab)\n');
  process.stdout.write(`Read prefs: "/Users/someone/Library/Application Support/Blender/4.5/config/userpref.blend"\n`);
  for (let i = 1; i <= 400; i++) process.stdout.write(`Fra:1 Mem:12.00M | Sample ${i}/1024 | /opt/secret/cache\n`);
  process.stderr.write(`Traceback (most recent call last):\n  File "${script}", line 10, in <module>\n`);
  process.stderr.write(`  program ${process.argv[1]}\n  opened ${join(folder, 'scene.json')}\n`);
  process.stderr.write(`FileNotFoundError: '/Users/someone/private/model.glb'\n`);
  process.stderr.write('build_scene: last line\n');
  process.exit(3);
}
process.exit(9);
