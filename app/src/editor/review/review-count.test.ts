// EZD-2227 (AC-EZD-2227-4): the review pill's first read, the count alone (EZD-127: the stored count, hidden at 0),
// apart from the list's read, which loads with the review list (review-api.ts, lazy/review-list).
import { describe, expect, it } from 'vitest';
import { readReviewCount } from './review-count';

const answer = (status: number, body: unknown) =>
  (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('EZD-2227 review count read', () => {
  it('reads the count from the review route without the list', async () => {
    const urls: string[] = [];
    const fetchImpl = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify({ count: 3 }), { status: 200 });
    }) as unknown as typeof fetch;
    expect(await readReviewCount('p 1', undefined, fetchImpl)).toEqual({ count: 3 });
    expect(urls).toEqual(['/api/projects/p%201/review']);
  });

  it('a refused read, a broken answer or a count that is not a whole number reads as null', async () => {
    expect(await readReviewCount('p1', undefined, answer(403, { count: 1 }))).toBeNull();
    expect(await readReviewCount('p1', undefined, answer(200, null))).toBeNull();
    expect(await readReviewCount('p1', undefined, answer(200, { count: -1 }))).toBeNull();
    expect(await readReviewCount('p1', undefined, answer(200, { count: 1.5 }))).toBeNull();
    const failing = (async () => {
      throw new Error('offline');
    }) as unknown as typeof fetch;
    expect(await readReviewCount('p1', undefined, failing)).toBeNull();
  });
});
