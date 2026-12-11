// EZD-1714 (AC-EZD-1714-2 "every extra needs the confirm"; AC-EZD-1714-4 "a company in its trial cannot render and
// sees a notice"; vault/build/assumptions/EZD-1714.md "Fix and Regenerate on a render that would be an extra"): Fix and
// Regenerate have no confirm, so the render view says why a credit refusal stopped them; other failures keep the
// generic message.
import { describe, expect, it, vi } from 'vitest';
import { catalogFor } from '../../../../../../server/messages/catalog';
import { pageMessages } from '../../../../../../server/messages/page-messages';
import { runFix, runRegenerate } from './fix';
import { actionErrorKey } from './render-view';

const BASE = '/api/projects/p/renders/r';
const answer = (status: number, body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
const refusal = (code: string) => ({ error: { code, message_key: 'x' } });

describe('EZD-1714 Fix and Regenerate credit refusals', () => {
  it('AC-EZD-1714-4 a trialing company: Regenerate fails with render_trial and shows the trial notice', async () => {
    const e = await runRegenerate({ base: BASE, fetchImpl: answer(403, refusal('render_trial')) }).catch(
      (x: unknown) => x,
    );
    expect((e as Error).message).toBe('render_trial');
    const en = catalogFor('office', 'en') as Record<string, string>;
    expect(en[actionErrorKey(e)]).toBe(
      "Renders aren't included in the free trial. They start when your paid plan begins.",
    );
  });

  it('AC-EZD-1714-2 an extra: Regenerate and Fix fail with render_extra_confirm and point to Render setup', async () => {
    const regen = await runRegenerate({
      base: BASE,
      fetchImpl: answer(409, refusal('render_extra_confirm')),
    }).catch((x: unknown) => x);
    expect((regen as Error).message).toBe('render_extra_confirm');
    const fix = await runFix({
      base: BASE,
      strokes: [],
      instructions: '',
      fetchImpl: answer(409, refusal('render_extra_confirm')),
    }).catch((x: unknown) => x);
    expect((fix as Error).message).toBe('render_extra_confirm');
    expect(actionErrorKey(fix)).toBe('office.render_setup.extra.refused');
  });

  it('any other failure keeps the generic message', async () => {
    const e = await runRegenerate({ base: BASE, fetchImpl: answer(500, refusal('db_unavailable')) }).catch(
      (x: unknown) => x,
    );
    expect((e as Error).message).toBe('http_500');
    expect(actionErrorKey(e)).toBe('office.render_view.action_failed');
    expect(actionErrorKey('not an error')).toBe('office.render_view.action_failed');
  });

  it('the render view page sends both refusal messages', () => {
    const page = pageMessages('render_view') as Record<string, unknown>;
    expect(page['office.render_setup.trial']).toBeDefined();
    expect(page['office.render_setup.extra.refused']).toBeDefined();
  });
});
