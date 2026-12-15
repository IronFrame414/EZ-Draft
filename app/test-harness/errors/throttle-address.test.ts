// EZD-2160 (AC-EZD-2160-2: the counting tests are steady whatever other test files ran before them): the
// addresses of the client link counting tests are their own. No database.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { clientLinkKey } from '../../src/server/errors/client-link-throttle';
import { THROTTLE_TEST_PREFIX, throttleTestAddresses } from './throttle-address';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const COUNTING_TESTS = [
  'src/app/api/share-links/resolve/route.test.ts',
  'src/server/errors/client-link-throttle.db.test.ts',
];

function testFiles(rel: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(path.join(appDir, rel), { withFileTypes: true })) {
    const r = `${rel}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name !== 'node_modules') testFiles(r, out);
    } else if (/\.(test|spec)\.tsx?$/.test(e.name)) out.push(r);
  }
  return out;
}

describe('EZD-2160 addresses of the client link counting tests', () => {
  it('A1 one file never gets the same address twice, even when the draw repeats', () => {
    const draws = [7, 7, 7, 8, 0xffff, 0xffff];
    let i = 0;
    const next = throttleTestAddresses(() => draws[i++]);
    const got = draws.map(() => next());
    expect(got).toEqual([
      '2001:db8:2160:7::1',
      '2001:db8:2160:8::1',
      '2001:db8:2160:9::1',
      '2001:db8:2160:a::1',
      '2001:db8:2160:ffff::1',
      '2001:db8:2160:1::1',
    ]);
  });

  it('A2 each address has its own count key', () => {
    const next = throttleTestAddresses();
    const keys = Array.from({ length: 200 }, () =>
      clientLinkKey(new Headers({ 'x-forwarded-for': next() }), {}),
    );
    for (const key of keys) expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(new Set(keys).size).toBe(200);
  });

  it('A3 only the two counting tests use the range, and both draw every address from it', () => {
    const users = [...testFiles('src'), ...testFiles('test-harness'), ...testFiles('e2e')]
      .filter((f) => f !== 'test-harness/errors/throttle-address.test.ts')
      .filter((f) => {
        const text = fs.readFileSync(path.join(appDir, f), 'utf8');
        return text.includes(THROTTLE_TEST_PREFIX) || text.includes('throttleTestAddresses');
      })
      .sort();
    expect(users).toEqual(COUNTING_TESTS);
    for (const f of COUNTING_TESTS) {
      const text = fs.readFileSync(path.join(appDir, f), 'utf8');
      expect(text, f).toContain('const address = throttleTestAddresses();');
      expect(text, f).not.toMatch(/198\.1[89]\./);
    }
  });
});
