// EZD-3094 (AC-EZD-3094-3; EZD-235b serveJobs; ticket: "The worker reports an error as a message; it never hangs the
// caller"): the hidden-line job answers through serveJobs with the same segments the function returns, an empty list
// for a model with no solids, and worker.job_failed for input it cannot draw.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel, SAMPLE_KITCHEN_WALL_HEIGHT } from '@ezdraft/geometry/fixtures';
import { serveJobs, type JobReply, type JobScope } from './serve-jobs';
import { HIDDEN_LINE_JOB, runHiddenLine, solidContextOf } from './hidden-line-job';
import { hiddenLineDrawing } from '../lazy/edge-projection/hidden-line';
import { parseStoredObject, type ModelObject } from '@ezdraft/geometry';

// The sample kitchen seen from the south, looking north at its middle, up up.
const CAMERA = { position: [72, -400, 48], target: [72, 84, 48], up: [0, 0, 1] };

function fakeScope() {
  const replies: JobReply[] = [];
  let settle: () => void = () => {};
  const scope: JobScope = {
    onmessage: null,
    postMessage(message) {
      replies.push(message);
      settle();
    },
  };
  serveJobs(scope, { [HIDDEN_LINE_JOB]: (input) => runHiddenLine(input) });
  return {
    async ask(id: number, input: unknown): Promise<JobReply> {
      const replied = new Promise<void>((r) => (settle = r));
      scope.onmessage!({ data: { id, kind: HIDDEN_LINE_JOB, input } });
      await replied;
      return replies.at(-1)!;
    },
  };
}

describe('EZD-3094 hidden-line worker job', () => {
  it('AC-EZD-3094-3 the worker answers with the same segments the function returns', async () => {
    const objects = sampleKitchenModel();
    const reply = await fakeScope().ask(1, { objects, camera: CAMERA });
    expect(reply.ok).toBe(true);
    const output = (reply as { output: unknown }).output as unknown[];
    expect(output.length).toBeGreaterThan(0);
    // The function on the same model, with the 3D view's heights (the kitchen room's 96" ceiling).
    const parsed: ModelObject[] = objects.flatMap((o) => {
      const p = parseStoredObject(o);
      return p.ok ? [p.object] : [];
    });
    const ctx = solidContextOf(parsed, {});
    expect(ctx.ceilingAt({ x: 72, y: 84 })).toBe(SAMPLE_KITCHEN_WALL_HEIGHT);
    expect(reply).toEqual({
      id: 1,
      ok: true,
      output: hiddenLineDrawing(objects, CAMERA as never, ctx),
    });
  }, 60000);

  it('AC-EZD-3094-3 a model with no solids is answered with an empty list', async () => {
    const scope = fakeScope();
    expect(await scope.ask(2, { objects: [], camera: CAMERA })).toEqual({ id: 2, ok: true, output: [] });
    const floorOnly = sampleKitchenModel().filter((o) => o.type === 'floor' || o.type === 'room');
    expect(await scope.ask(3, { objects: floorOnly, camera: CAMERA })).toEqual({
      id: 3,
      ok: true,
      output: [],
    });
  });

  it('input it cannot draw is answered with an error message, never left unanswered', async () => {
    const scope = fakeScope();
    const failed = (id: number) => ({ id, ok: false, error: 'worker.job_failed' });
    expect(await scope.ask(4, null)).toEqual(failed(4));
    expect(await scope.ask(5, { objects: [] })).toEqual(failed(5));
    expect(await scope.ask(6, { objects: [], camera: { ...CAMERA, up: [0, 0, 'x'] } })).toEqual(failed(6));
    // The camera's up lies along its view direction: there is no drawing up.
    const straightDown = { position: [0, 0, 100], target: [0, 0, 0], up: [0, 0, 1] };
    expect(await scope.ask(7, { objects: sampleKitchenModel(), camera: straightDown })).toEqual(failed(7));
  });

  it('an object that does not parse is left out', async () => {
    const objects = sampleKitchenModel();
    const broken = [...objects, { id: 'x', type: 'wall', schema_version: 7, data: {} }, 'junk'];
    const top = { position: [72, 84, 500], target: [72, 84, 0], up: [0, 1, 0] };
    expect(await runHiddenLine({ objects: broken, camera: top })).toEqual(
      await runHiddenLine({ objects, camera: top }),
    );
  }, 60000);
});
