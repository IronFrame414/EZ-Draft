// EZD-920 (vault/build/assumptions/EZD-920.md Settled "What is suggested": "the tenant's catalog items of Cabinets (line
// + finish = door style and colour), Countertops and Hardware (id, name, brand, finish; no prices)"; EZD-009 Step 5 job
// payload limit 16,384 bytes): the candidates a read sends.
import { describe, expect, it } from 'vitest';
import { MAX_PAYLOAD_BYTES } from '../jobs/payload-limit';
import { finishCandidates } from './finish-suggestions';

const id = (n: number) => `b0000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const row = (n: number, category: string, line: string | null, finish: string | null, name = `Item ${n}`) => ({
  id: id(n),
  category,
  name,
  brand: null,
  finish,
  line,
});

describe('EZD-920 finish candidates', () => {
  it('a cabinet line and finish is sent once (case ignored); other categories are left out', () => {
    const out = finishCandidates([
      row(1, 'cabinets', 'Avalon', 'White'),
      row(2, 'cabinets', 'avalon', 'WHITE'),
      row(3, 'cabinets', 'Avalon', 'Dove'),
      row(4, 'countertops', null, 'Honed'),
      row(5, 'tile', null, null),
      row(6, 'hardware', null, null),
    ]);
    expect(out.map((c) => [c.id, c.category])).toEqual([
      [id(1), 'cabinets'],
      [id(3), 'cabinets'],
      [id(4), 'countertops'],
      [id(6), 'hardware'],
    ]);
  });

  it('at most 30 per category, and a large catalog still fits the job payload', () => {
    const long = 'x'.repeat(200);
    const rows = [
      ...Array.from({ length: 80 }, (_, i) => row(i + 1, 'cabinets', `Line ${i} ${long}`, long, long)),
      ...Array.from({ length: 80 }, (_, i) => row(i + 101, 'countertops', null, long, long)),
      ...Array.from({ length: 80 }, (_, i) => row(i + 201, 'hardware', long, long, long)),
    ];
    const out = finishCandidates(rows);
    for (const c of ['cabinets', 'countertops', 'hardware']) {
      expect(out.filter((x) => x.category === c).length).toBeLessThanOrEqual(30);
      expect(out.filter((x) => x.category === c).length).toBeGreaterThan(0);
    }
    expect(out.every((c) => c.name.length <= 60 && (c.finish ?? '').length <= 60)).toBe(true);
    const payload = JSON.stringify({
      purpose: 'supplier.suggest_finishes',
      input: { sourceFileId: id(999), image: { bucket: 'sources', path: `${id(997)}/${id(998)}/${id(999)}` }, items: out },
    });
    expect(new TextEncoder().encode(payload).byteLength).toBeLessThanOrEqual(MAX_PAYLOAD_BYTES);
    // A small catalog is sent whole.
    expect(finishCandidates(rows.slice(0, 30)).length).toBe(30);
  });
});
