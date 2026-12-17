// EZD-2188 (AC-EZD-2188-2; 11 Operations "Exports, imports, renders and AI reads run in the background queue and
// never block the editor"): while a large reference drawing converts, the server's other work gets its turn. The
// fault found (vault/build/assumptions/EZD-2188.md): the conversion ran from start to end without returning to the
// event loop, so every other request to the same server waited until it ended.
// Expected numbers: the drawing is the benchmark generator's, 100 units of 100 entities = 10,000 entities
// (benchmark-dxf.ts BENCHMARK_DXF_ENTITIES = units x 100). The conversion stands aside after each of its four
// whole-file steps (decode, entity limit, parse, raw scan) and takes a turn after every CONVERT_SLICE_ENTITIES =
// 2,000 entities drawn: 4 + 10,000 / 2,000 = 9 times at least (more follow, one per viewport and per layer packed).
// A request is answered over several turns of the event loop, so the second test follows one that needs 4 turns
// in a row (one per whole-file step) and must be done before the drawing starts to be packed, that is before the
// conversion ends.
import { describe, expect, it } from 'vitest';
import { generateBenchmarkDxf } from '../../references/benchmark-dxf';
import { CONVERT_SLICE_ENTITIES, convertReferenceDxf } from './convert';
import { EVENT_LOOP_PAUSE_MS, eventLoopPause, eventLoopTurn } from './event-loop-turn';

const UNITS = 100;
const ENTITIES = UNITS * 100;
const bytes = new TextEncoder().encode(generateBenchmarkDxf(UNITS));

describe('EZD-2188 a reference conversion lets other work run', () => {
  it('the slice is 2,000 entities', () => {
    expect(CONVERT_SLICE_ENTITIES).toBe(2000);
  });

  it('other work waiting on the event loop runs at least 9 times while 10,000 entities convert', async () => {
    // "Other work": a task that asks for the event loop again each time it has run, as a waiting request does.
    let ran = 0;
    let live = true;
    const other = () => {
      if (!live) return;
      ran += 1;
      setImmediate(other);
    };
    setImmediate(other);
    const before = ran;
    const converted = await convertReferenceDxf(bytes);
    const during = ran - before;
    live = false;
    expect(during).toBeGreaterThanOrEqual(4 + ENTITIES / CONVERT_SLICE_ENTITIES);
    // The whole drawing was still converted: every entity is read or counted as not read.
    const read = converted.manifest.layers.reduce((n, l) => n + l.entityCount, 0);
    const notRead = Object.values(converted.manifest.notRead).reduce((n, c) => n + c, 0);
    expect(read + notRead).toBe(ENTITIES);
  });

  it('a request that needs 4 turns of the event loop is answered before the conversion ends', async () => {
    let answered = false;
    const request = (async () => {
      for (let turn = 0; turn < 4; turn++) await eventLoopTurn();
      answered = true;
    })();
    await convertReferenceDxf(bytes);
    expect(answered).toBe(true);
    await request;
  });

  it('a job stands aside for 20 ms after a long step, and a turn or a pause lets a waiting timer run', async () => {
    expect(EVENT_LOOP_PAUSE_MS).toBe(20);
    let ran = 0;
    setTimeout(() => (ran += 1), 0);
    await eventLoopPause();
    expect(ran).toBe(1);
    setImmediate(() => (ran += 1));
    await eventLoopTurn();
    expect(ran).toBe(2);
  });

  it('gives the same buffers and manifest on every run', async () => {
    const a = await convertReferenceDxf(bytes);
    const b = await convertReferenceDxf(bytes);
    expect(b.manifest).toEqual(a.manifest);
    expect([...b.files.keys()]).toEqual([...a.files.keys()]);
    for (const [name, file] of a.files) expect(Buffer.from(b.files.get(name)!).equals(Buffer.from(file))).toBe(true);
  });
});
