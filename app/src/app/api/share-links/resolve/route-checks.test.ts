// EZD-2160: a static check, no database. It reads route.test.ts, the app Vitest config, the client count's module
// and its migration as text.
//   - AC-EZD-2160-2: R1 to R4 still prove what EZD-2006 wrote (one slot per call, calls pass up to the limit and the
//     next is refused with 429, malformed bodies count, one address over the limit does not stop another). The other
//     half of the criterion, 10 passing runs in a row while another lane's gate runs, is a run and not a test: its
//     record is in vault/build/assumptions/EZD-2160.md.
//   - AC-EZD-2160-3: no timeout is raised, the limit and window are unchanged, no check is loosened. Before this
//     ticket the file had one time limit of its own, 60000 ms on its beforeAll, its tests ran under the project's
//     15000 ms testTimeout, and it held 11 expect( calls (counted in the file on develop before this ticket's
//     change). The limit is 600 per address per rolling hour (vault/build/assumptions/EZD-2101.md). The one-line
//     reason for the test change is in the ticket's commit message, which a test cannot read; the reviewer checks it.
//   - AC-EZD-2160-4 (the gate passes): the gate's test step runs the app Vitest project, which takes every
//     src/**/*.test.ts and test-harness/**/*.test.ts file, so route.test.ts, this file and the step log's tests are
//     in it.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CLIENT_LINK_LIMIT } from '../../../../server/errors/client-link-throttle';

const here = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(here, '..', '..', '..', '..', '..');
const repo = path.resolve(appDir, '..');
const source = fs.readFileSync(path.join(here, 'route.test.ts'), 'utf8');
const config = fs.readFileSync(path.join(appDir, 'vitest.config.mts'), 'utf8');
const migration = fs.readFileSync(
  path.join(repo, 'supabase', 'migrations', '20261214120001_client_link_throttle.sql'),
  'utf8',
);

/** The file without its comments, so a word in a comment is never read as code. */
const code = source
  .split('\n')
  .filter((line) => !/^\s*(\/\/|\/\*\*|\*)/.test(line))
  .join('\n');

/** The body of one test, from its title to the next test (or the end of the file). */
function body(title: string): string {
  const start = code.indexOf(title);
  expect(start, title).toBeGreaterThan(-1);
  const next = code.indexOf("\n  it('", start + title.length);
  return code.slice(start, next === -1 ? undefined : next);
}

const R1 = "it('R1 each call takes one slot of the address and passes while slots are left'";
const R2 = "it('R2 past 600 calls in the hour the route answers 429 and takes no more slots'";
const R3 =
  "it('R3 a malformed body counts too, and one address over the limit does not stop another'";
const R4 =
  "it('R4 calls in a row from one address near the limit: the 600th passes, the 601st is refused'";

describe('EZD-2160 the resolve throttle tests keep their checks, limits and time limits', () => {
  it('AC-EZD-2160-2 R1 to R4 still prove what EZD-2006 wrote, and all four run', () => {
    expect(code.match(/\n {2}it\('/g)).toHaveLength(4);
    expect(code).not.toMatch(/\.(skip|todo|only|fails|skipIf|runIf|each)\b/);
    // R1: one slot per call, and the call passes while a slot is left.
    const r1 = body(R1);
    expect(r1).toContain('await prefill(key, 599);');
    expect(r1).toContain('expect(res.status).toBe(404);');
    expect(r1).toContain('expect(await slots(key)).toBe(600);');
    // R2: past the limit the answer is 429 and no slot is taken.
    const r2 = body(R2);
    expect(r2).toContain('await prefill(key, 600);');
    expect(r2).toContain('expect(res.status).toBe(429);');
    expect(r2).toContain(
      "error: { code: 'too_many_requests', message_key: 'error.too_many_requests' },",
    );
    expect(r2).toContain('expect(await slots(key)).toBe(600);');
    // R3: a malformed body counts, and another address is not stopped.
    const r3 = body(R3);
    expect(r3).toContain('expect((await call(resolve(a.x, { nope: true }))).status).toBe(429);');
    expect(r3).toContain('expect((await call(resolve(b.x, { nope: true }))).status).toBe(400);');
    expect(r3).toContain('expect(await slots(b.key)).toBe(1);');
    // R4: calls in a row up to the limit pass (404: no such link) and the next one is refused.
    const r4 = body(R4);
    expect(r4).toContain('await prefill(key, 590);');
    expect(r4).toContain(
      'for (let i = 0; i < 11; i += 1) statuses.push((await call(resolve(x))).status);',
    );
    expect(r4).toContain(
      'const expected = [404, 404, 404, 404, 404, 404, 404, 404, 404, 404, 429];',
    );
    expect(r4).toMatch(
      /expect\(\{ firstUnexpectedCall, statuses \}\)\.toEqual\(\{\s*firstUnexpectedCall: 0,\s*statuses: expected,\s*\}\);/,
    );
    // Every route call goes to the real route, through the step log only.
    expect(code).toMatch(
      /return log\.timed\(\s*'POST resolve',\s*\(\) => POST\(request\),\s*\(res\) => res\.status,?\s*\);/,
    );
    expect(code).toContain("import { POST } from './route';");
  });

  it('AC-EZD-2160-3 no timeout is raised: the project limit is 15000 ms and the file sets only its 60000 ms setup limit', () => {
    expect(config.match(/testTimeout: *(\d+)/g)).toEqual(['testTimeout: 15000']);
    expect(config).not.toMatch(/hookTimeout|retry/);
    // A time limit on a test or hook is a number as the last argument: "}, 60000);".
    const limits = [...code.matchAll(/\}, *([\d_]+)\);/g)].map((m) => m[1]);
    expect(limits).toEqual(['60000']);
    expect(code).not.toMatch(/testTimeout|hookTimeout|setConfig|retry|timeout:/);
  });

  it('AC-EZD-2160-3 the limit and window are unchanged: 600 per address per rolling hour', () => {
    expect(CLIENT_LINK_LIMIT).toBe(600);
    const start = migration.indexOf('create function public.client_link_take(');
    expect(start).toBeGreaterThan(-1);
    const take = migration.slice(start, migration.indexOf('$$;', start));
    expect(take).toContain('if v_count + p_events > 600 then');
    expect(take.match(/interval '1 hour'/g)).toHaveLength(2);
    // No later migration replaces the function.
    const dir = path.join(repo, 'supabase', 'migrations');
    const later = fs
      .readdirSync(dir)
      .filter((f) => f > '20261214120001_client_link_throttle.sql')
      .filter((f) =>
        fs.readFileSync(path.join(dir, f), 'utf8').includes('function public.client_link_take('),
      );
    expect(later).toEqual([]);
  });

  it('AC-EZD-2160-3 no check is loosened: no fewer checks than the 11 before, and none made softer', () => {
    // R1 to R3 keep their 9 checks; R4 had 2 (ten 404s, then 429) and has 2 (the whole list, then 600 slots).
    expect(code.match(/expect\(/g)!.length).toBeGreaterThanOrEqual(11);
    expect((body(R1) + body(R2) + body(R3)).match(/expect\(/g)).toHaveLength(9);
    expect(body(R4).match(/expect\(/g)).toHaveLength(2);
    expect(code).not.toMatch(/toBeOneOf|toBeGreaterThan|toBeLessThan|expect\.any|oneOf|\.not\./);
  });

  it('AC-EZD-2160-4 the gate runs these tests: the app Vitest project includes all three files', () => {
    expect(config).toContain("include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']");
    for (const file of [
      path.join(here, 'route.test.ts'),
      path.join(here, 'route-checks.test.ts'),
      path.join(appDir, 'test-harness', 'steps', 'step-report.test.ts'),
    ]) {
      expect(fs.existsSync(file), file).toBe(true);
      expect(path.relative(appDir, file).split(path.sep).join('/')).toMatch(
        /^(src|test-harness)\/.+\.test\.ts$/,
      );
    }
  });
});
