// EZD-3154 (AC-EZD-3154-3): starting detection on a plan image underlay. Drawn to scale is offered only when the
// underlay has a scale; both modes start the same import, Drawn to scale also naming the image in toScaleIds.
import { describe, expect, it, vi } from 'vitest';
import { layoutDetectBody, layoutDetectModes, startLayoutDetect } from './layout-detect';

const P = '11111111-1111-4111-8111-111111111111';
const IMG = '22222222-2222-4222-8222-222222222222';

const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('EZD-3154 layout detection start', () => {
  it('AC-EZD-3154-3: Drawn to scale is offered only with a scale', () => {
    expect(layoutDetectModes(true)).toEqual(['hand_sketch', 'to_scale']);
    expect(layoutDetectModes(false)).toEqual(['hand_sketch']);
  });

  it('the body names the image for a layout read, and for drawn to scale also in toScaleIds', () => {
    expect(layoutDetectBody(IMG, 'hand_sketch')).toEqual({ sourceFileIds: [IMG], layoutIds: [IMG] });
    expect(layoutDetectBody(IMG, 'to_scale')).toEqual({
      sourceFileIds: [IMG],
      layoutIds: [IMG],
      toScaleIds: [IMG],
    });
  });

  it('posts to the import start and answers the job id', async () => {
    const f = answer(202, { projectId: P, sourceFileIds: [IMG], jobId: 'job-1' });
    expect(await startLayoutDetect(P, IMG, 'to_scale', f)).toEqual({ ok: true, jobId: 'job-1' });
    const [url, init] = vi.mocked(f).mock.calls[0]!;
    expect(url).toBe(`/api/projects/${P}/imports`);
    expect(JSON.parse(String(init?.body))).toEqual({ sourceFileIds: [IMG], layoutIds: [IMG], toScaleIds: [IMG] });
  });

  it('a refusal answers its message: no scale, no AI key, anything else the database message', async () => {
    const noScale = answer(409, { error: { code: 'scale_not_set', message_key: 'error.layout_scale_not_set' } });
    expect(await startLayoutDetect(P, IMG, 'to_scale', noScale)).toEqual({
      ok: false,
      messageKey: 'error.layout_scale_not_set',
    });
    const noKey = answer(409, { error: { code: 'ai_key_not_set', message_key: 'error.layout_ai_key_not_set' } });
    expect(await startLayoutDetect(P, IMG, 'hand_sketch', noKey)).toEqual({
      ok: false,
      messageKey: 'error.layout_ai_key_not_set',
    });
    expect(await startLayoutDetect(P, IMG, 'hand_sketch', answer(500, {}))).toEqual({
      ok: false,
      messageKey: 'error.db_unavailable',
    });
  });
});
