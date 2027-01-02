// EZD-3149 (2.5D build spec Decisions "AI images: Not used for client renders, because generated images lose accuracy";
// "Image rules": "No generative AI changes the image"; audit decision "3. AI render code": "Leave it switched off; we
// may end up needing it"; AC-EZD-3149-1..3; vault/build/assumptions/EZD-3149.md). The one switch for the AI render
// path: off unless the server environment variable AI_CLIENT_RENDERS holds exactly `on`. Read on every call (never at
// load), only on the server. While it is off:
// - a request or retry of a non-bundle render is refused 409 ai_renders_off and makes no render row
//   (api/projects/[id]/renders, its [renderId]/retry and [renderId]/regenerate routes);
// - the render job fails a non-bundle render with ai_renders_off before any provider, stub adapter or key is touched
//   (jobs/handlers/render.ts, and render-provider.ts as a backstop);
// - the Render view shows only the bundle controls, with no tier price, credit or allowance line, and the Settings
//   Render models page is not linked and answers not found (EZD-2240: Settings > Render worker, the worker card, stays).
// The providers, tiers, allowances, credits and their tables stay; their tests run with it on (app/vitest.config.mts,
// app/playwright.config.ts). Bundle renders and the browser path tracer are not AI images and never read it.
import 'server-only';
import type { PermissionKey } from '../../lib/permissions/catalog';

export const AI_SWITCH_ENV = 'AI_CLIENT_RENDERS';
export const AI_SWITCH_ON = 'on';

/** The refusal code of every AI render way in while the switch is off. */
export const AI_RENDERS_OFF = 'ai_renders_off';

type Env = Record<string, string | undefined>;

/** Whether AI client renders are on: only when AI_CLIENT_RENDERS is exactly `on`. */
export function aiRendersOn(env: Env = process.env): boolean {
  return env[AI_SWITCH_ENV] === AI_SWITCH_ON;
}

/** Whether a render's inputs mark it a bundle render (public.set_render_bundle); a bundle render is never an AI one. */
export function isBundleInputs(inputs: unknown): boolean {
  return (
    typeof inputs === 'object' &&
    inputs !== null &&
    (inputs as { renderKind?: unknown }).renderKind === 'bundle'
  );
}

/** The route answer while the switch is off (no-store, as every render route answers). */
export function aiRendersOffResponse(): Response {
  return Response.json(
    { error: { code: AI_RENDERS_OFF, message_key: 'error.invalid_input' } },
    { status: 409, headers: { 'Cache-Control': 'no-store' } },
  );
}

/**
 * A permission check with settings_render_models closed while the switch is off. EZD-2240: the Settings nav and the
 * /settings index no longer use it (they drop the Render models section by its aiOnly flag, so Render worker, under the
 * same switch, stays); kept for its test.
 */
export function settingsCan(can: (p: PermissionKey) => boolean): (p: PermissionKey) => boolean {
  const on = aiRendersOn();
  return (p) => (p === 'settings_render_models' && !on ? false : can(p));
}
