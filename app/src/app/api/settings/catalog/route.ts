// EZD-1609 (S15e Settings: Catalog; AC-EZD-1609-1 "A custom category in use cannot be removed"; Events emitted
// "catalog.settings_updated (new)"; vault/build/assumptions/EZD-1609.md Settled rows): the Categories, Allowance
// categories and Suppliers parts of Settings > Catalog.
// GET: settings_catalog (403 without it); `{ settings }`.
// PUT: settings_catalog (403), then the body `{ categories?, allowanceCategories?, suppliers? }` (400 invalid_input;
// 409 name_taken when a name repeats in its list), then save_catalog_settings under the member's session. A custom
// category (or allowance category) to remove that items still use is refused 409 `category_in_use`
// (`allowance_in_use`) with `items`, the count, and `which`, its key (name). `catalog.settings_updated` is emitted when
// a part changed (no money); a failed emit is reported and does not fail the save.
// EZD-1617 (S15e Pricing "Default markup % ... Hidden without See sell prices"; 13b R2): a category row's `markup` is
// read and written only with See sell prices; a PUT with one from a member without it is refused 403 before any write.
// The settings returned carry `markupPct` per category only with See sell prices.
import { can, requireApiPermission } from '../../../../server/permissions';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { loadCatalogSettings, saveCatalogSettings } from '../../../../server/catalog/catalog-settings';
import { errorType } from '../../../../server/errors/fingerprint';
import { reportError } from '../../../../server/errors/report';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { emit } from '../../../../server/events';
import { parseCatalogSettingsBody } from '../../../../lib/catalog/settings';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/settings/catalog';
const EMIT_FAILED = 'catalog_settings_event_failed';

const fail = (status: number, code: string, messageKey = `error.${code}`, extra: Record<string, unknown> = {}) =>
  Response.json({ error: { code, message_key: messageKey, ...extra } }, { status, headers });

export async function GET(): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_catalog');
    if (p instanceof Response) return p;
    const settings = await loadCatalogSettings(createSessionClient(), { withSell: can(p.ctx, 'see_sell_prices') });
    return Response.json({ settings }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}

export async function PUT(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('settings_catalog');
    if (p instanceof Response) return p;

    let raw: unknown;
    try {
      raw = await request.json();
    } catch {
      return fail(400, 'invalid_input');
    }
    const parsed = parseCatalogSettingsBody(raw);
    if (!parsed.ok) {
      return parsed.code === 'name_taken'
        ? fail(409, 'name_taken', 'office.catalog_settings.name_taken')
        : fail(400, 'invalid_input');
    }

    const withSell = can(p.ctx, 'see_sell_prices');
    if (!withSell && (parsed.body.categories ?? []).some((c) => 'markup' in c)) {
      return fail(403, 'permission_denied', 'error.not_authorized');
    }

    const client = createSessionClient();
    const saved = await saveCatalogSettings(client, parsed.body);
    if (!saved.ok) {
      switch (saved.code) {
        case 'permission_denied':
          return fail(403, 'permission_denied', 'error.not_authorized');
        case 'invalid_input':
          return fail(400, 'invalid_input');
        case 'name_taken':
          return fail(409, 'name_taken', 'office.catalog_settings.name_taken');
        case 'category_in_use':
          return fail(409, 'category_in_use', 'office.catalog_settings.category_in_use', {
            items: saved.items,
            which: saved.which,
          });
        case 'allowance_in_use':
          return fail(409, 'allowance_in_use', 'office.catalog_settings.allowance_in_use', {
            items: saved.items,
            which: saved.which,
          });
      }
    }

    if (saved.changed.length > 0) {
      try {
        await emit(
          'catalog.settings_updated',
          { section: 'catalog', parts: saved.changed },
          { tenantId: saved.tenantId, actorId: p.session.appUserId },
        );
      } catch (e) {
        try {
          await reportError(new Error(EMIT_FAILED), {
            source: 'function',
            location: ROUTE,
            tags: { 'ezd.cause': errorType(e) },
          });
        } catch {
          /* reportError never throws; guarded as route-failure.ts does */
        }
      }
    }

    return Response.json({ settings: await loadCatalogSettings(client, { withSell }) }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
