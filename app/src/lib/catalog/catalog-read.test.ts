// EZD-1603 (vault/build/assumptions/EZD-1603.md Settled "Who sees the pending card" (supplier = the link's host
// without "www."; before the read, the link's last path word with dashes as spaces), "Status line numbers" ("{n}
// fields filled" counts fields with a read value; seconds with one decimal)).
import { describe, expect, it } from 'vitest';
import { elapsedSeconds, filledCount, linkWords, sourceLink, supplierOf, type ReadFields } from './catalog-read';

const EMPTY: ReadFields = {
  name: null,
  brand: null,
  model: null,
  width: null,
  depth: null,
  height: null,
  finish: null,
  leadTime: null,
  category: null,
  subcategory: null,
};

describe('EZD-1603 catalog read helpers', () => {
  it('supplier is the host without www.', () => {
    expect(supplierOf('https://www.fergusonhome.example/kitchen/faucets/x')).toBe('fergusonhome.example');
    expect(supplierOf('shop.example.com/p/1')).toBe('shop.example.com');
  });

  it('the product before the read is the last path word with dashes as spaces', () => {
    expect(linkWords('https://www.example.com/kitchen/faucets/pull-down-kitchen-faucet')).toBe('pull down kitchen faucet');
    expect(linkWords('https://example.com/p/7594-mb.html?x=1')).toBe('7594 mb');
    expect(linkWords('https://example.com/')).toBe('');
  });

  it('counts rows with a read value; W x D x H is one row; the price counts', () => {
    expect(filledCount(EMPTY, null)).toBe(0);
    expect(filledCount({ ...EMPTY, name: 'Faucet', depth: 9.75 }, null)).toBe(2);
    expect(filledCount({ ...EMPTY, width: 1, depth: 2, height: 3, category: 'tile' }, 12)).toBe(3);
  });

  it('seconds with one decimal', () => {
    expect(elapsedSeconds(2400)).toBe('2.4');
    expect(elapsedSeconds(2449)).toBe('2.4');
    expect(elapsedSeconds(2450)).toBe('2.5');
    expect(elapsedSeconds(12000)).toBe('12.0');
  });
});

// EZD-1604 (reviewer finding: a refused link must not be kept as the source of a later text or screenshot read).
// Expected: the server's pageUrl rules (http or https, no user name, a host, at most 2,048 characters).
describe('EZD-1604 sourceLink', () => {
  it('keeps a page link the server takes', () => {
    expect(sourceLink('https://shop.example.com/p#specs')).toBe('https://shop.example.com/p');
    expect(sourceLink(' http://127.0.0.1:4100/kitchen/faucet ')).toBe('http://127.0.0.1:4100/kitchen/faucet');
    expect(sourceLink('shop.example.com/p')).toBe('https://shop.example.com/p');
  });

  it('keeps nothing for a string the server refuses as invalid_url', () => {
    for (const raw of ['kohler faucet', 'ftp://x.example/p', 'https://user:pw@shop.example.com/p', 'javascript:alert(1)', '', `https://a.example/${'x'.repeat(2048)}`]) {
      expect(sourceLink(raw)).toBeNull();
    }
  });
});
