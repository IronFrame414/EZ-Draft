// EZD-2150: a static check, no database. It reads render-link.db.test.ts and the app Vitest config as text.
//   - AC-EZD-2150-3: no timeout is raised past its value before this ticket and no check is loosened. Before this
//     ticket the file had one time limit of its own, 180000 ms on its beforeAll, and its tests ran under the
//     project's 15000 ms testTimeout; it held 64 expect( calls under the nine EZD-1213 test titles listed below
//     (counted in the file on develop before this ticket's change). The one-line reason for the fixture change is
//     in the ticket's commit message, which a test cannot read; the reviewer checks it.
//   - AC-EZD-2150-4 (the gate passes): the gate's test step runs the app Vitest project, which takes every
//     src/**/*.test.ts file, so render-link.db.test.ts and this file are in it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..', '..', '..');
const source = fs.readFileSync(path.join(here, 'render-link.db.test.ts'), 'utf8');
const config = fs.readFileSync(path.join(appDir, 'vitest.config.mts'), 'utf8');

/** The file without its comments, so a word in a comment is never read as code. */
const code = source
  .split('\n')
  .filter((line) => !/^\s*(\/\/|\/\*\*|\*)/.test(line))
  .join('\n');

const EZD_1213_TITLES = [
  "it('AC-EZD-1213-2 Send image emails the client and the sender, and the link answers the labelled image'",
  "it('Copy link makes a new link each press with no email, also with no client'",
  "it('Send image with no client email is refused before anything is written'",
  "it.each(['needs_review', 'approved', 'rejected', 'outdated', 'hidden'])(",
  "'AC-EZD-1213-1 a %s render cannot be sent'",
  "it('AC-EZD-1213-3 after Hide from client the same link answers the expired page and its file is closed'",
  "it('AC-EZD-1213-4 without Send to client or out of scope no link is made'",
  'it("two companies: B cannot read, make or write A\'s render links, nor read A\'s labelled image without a link"',
  "it('Q-0795 a locked company\\'s link shows \"This link isn\\'t available\" and its file is closed'",
  "describeTenantIsolation('render_link', {",
];
const EXPECTS_BEFORE = 64;
const NEW_TEST_TITLE =
  "it('AC-EZD-2150-2 the fixture and its labelled copy are small files, still a full-size colour image'";

describe('EZD-2150 the render link database tests keep their time limits and checks', () => {
  it('AC-EZD-2150-3 no timeout is raised: the project limit is 15000 ms and the file sets only its 180000 ms setup limit', () => {
    expect(config.match(/testTimeout: *(\d+)/g)).toEqual(['testTimeout: 15000']);
    expect(config).not.toMatch(/hookTimeout|retry/);
    // A time limit on a test or hook is a number as the last argument: "}, 180000);".
    const limits = [...code.matchAll(/\}, *([\d_]+)\);/g)].map((m) => m[1]);
    expect(limits).toEqual(['180000']);
    expect(code).toContain('  beforeAll(async () => {');
    expect(code).not.toMatch(/testTimeout|hookTimeout|setConfig|retry|timeout:/);
  });

  it('AC-EZD-2150-3 no check is loosened: every EZD-1213 test is still there, run, with its 64 checks', () => {
    for (const title of EZD_1213_TITLES) expect(code, title).toContain(title);
    expect(code).not.toMatch(/\.(skip|todo|only|fails|skipIf|runIf)\b/);
    // The checks outside the test this ticket added are as many as before it.
    const start = code.indexOf(NEW_TEST_TITLE);
    expect(start).toBeGreaterThan(-1);
    const end = code.indexOf("  it('Copy link makes a new link each press", start);
    expect(end).toBeGreaterThan(start);
    const rest = code.slice(0, start) + code.slice(end);
    expect(rest.match(/expect\(/g)).toHaveLength(EXPECTS_BEFORE);
    // The image comparison still counts changed pixels the way EZD-1213 wrote it.
    expect(rest).toContain('expect(outsideChanged).toBe(0);');
    expect(rest).toContain('expect(insideChanged).toBeGreaterThan(0);');
    expect(rest).toContain(
      'expect(Buffer.from(await stored.data!.arrayBuffer()).equals(clean)).toBe(true);',
    );
  });

  it('AC-EZD-2150-4 the gate runs these tests: the app Vitest project includes both files', () => {
    expect(config).toContain("include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']");
    for (const name of ['render-link.db.test.ts', 'render-link-timeouts.test.ts']) {
      expect(fs.existsSync(path.join(here, name)), name).toBe(true);
      expect(path.relative(appDir, path.join(here, name)).split(path.sep).join('/')).toMatch(
        /^src\/.+\.test\.ts$/,
      );
    }
  });
});
