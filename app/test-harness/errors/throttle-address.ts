// EZD-2160 (vault/build/assumptions/EZD-2160.md): addresses for the tests that count the client link slots of one
// address exactly (resolve/route.test.ts, client-link-throttle.db.test.ts). Other database test files call the
// client routes from random 198.18.x.y and 198.19.x.y addresses, hold no lock, and leave their slot rows behind
// (about 125 address keys in one run of the 198.18 files alone), so a counting test that drew from the same range
// sometimes found a slot it did not take ("expected 2 to be 1"). These addresses are in a range no other test
// file uses (throttle-address.test.ts checks that), and one file never gets the same address twice.
import { randomInt } from 'node:crypto';

/** The first three groups of every address: the IPv6 documentation range, with this ticket's number. */
export const THROTTLE_TEST_PREFIX = '2001:db8:2160';

/** A source of addresses for one test file: each has its own /64 (so its own count key), never repeated. */
export function throttleTestAddresses(
  draw: () => number = () => randomInt(1, 0x10000),
): () => string {
  const given = new Set<number>();
  return () => {
    if (given.size >= 0xffff) throw new Error('throttleTestAddresses: no address left');
    let n = draw();
    while (given.has(n)) n = (n % 0xffff) + 1;
    given.add(n);
    return `${THROTTLE_TEST_PREFIX}:${n.toString(16)}::1`;
  };
}
