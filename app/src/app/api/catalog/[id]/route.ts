// EZD-1607 (S09 Controls "Product card | Click: opens item detail/edit"; Decisions 4, 8 and 11; Permissions "View catalog
// drawer: View projects", "Cost: See company costs. Sell price, markup and allowance amounts: See sell prices", "Add
// product, edit fields ...: Edit catalog"; Events emitted "catalog_item.updated (new)"; vault/build/assumptions/EZD-1607.md
// Settled rows): one catalog item, for the item detail card.
//   GET: 401, 403 without View projects, 404 catalog_item_not_found (malformed id, missing, deleted, or not visible:
//        another company's or a project out of scope), then 200 `{ item }`, its money per the member's switches.
//   PATCH JSON (any of the Add product card's fields, and `isStandardSpec` for the star): 401, 403 without Edit catalog,
//        404 for a malformed id, 400 invalid_input, 404 catalog_item_not_found, then 200 `{ item }`. Money the member
//        cannot see is ignored. A save that changes something emits catalog_item.updated (the item, its group and the
//        changed field names; never values or money).
//   DELETE: 401, 403 without Edit catalog, 404 catalog_item_not_found, then 204: the item is hidden (deleted_at), and
//        catalog_item.updated names the field `deleted` (vault/build/assumptions/EZD-1607.md).
import { z } from 'zod';
import { CATALOG_CATEGORIES, isCustomCategoryKey, type ItemCategory } from '../../../../lib/catalog/catalog';
import { endedSessionResponse } from '../../../../server/auth/ended-session';
import { createSessionClient } from '../../../../server/auth/supabase-server';
import {
  deleteCatalogItem,
  loadItemDetail,
  updateCatalogItem,
} from '../../../../server/catalog/catalog';
import { viewDataFields } from '../../../../server/catalog/view-data';
import { utilityDataFields } from '../../../../server/catalog/utility-data';
import { createsDataFields } from '../../../../server/catalog/creates-takeoff';
import { reportError } from '../../../../server/errors/report';
import { reportRouteFailure } from '../../../../server/errors/route-failure';
import { emit } from '../../../../server/events';
import { can, requireApiPermission } from '../../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog/[id]';

type Ctx = { params: Promise<{ id: string }> };

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

const notFound = () => fail(404, 'catalog_item_not_found');

async function failure(e: unknown): Promise<Response> {
  // EZD-1609: the item write trigger refused a category that is neither standard nor one of the company's own.
  if (
    e !== null &&
    typeof e === 'object' &&
    (e as { code?: unknown }).code === '23514' &&
    (e as { message?: unknown }).message === 'catalog_item_category'
  ) {
    return fail(400, 'invalid_input');
  }
  if (e !== null && typeof e === 'object' && (e as { code?: unknown }).code === '42501') {
    const ended = await endedSessionResponse(e);
    return ended ?? fail(403, 'permission_denied', 'error.not_authorized');
  }
  const ended = await endedSessionResponse(e);
  if (ended) return ended;
  await reportRouteFailure(e, ROUTE);
  return fail(500, 'db_unavailable');
}

async function emitUpdated(
  payload: { itemId: string; category: ItemCategory; fields: string[] },
  ctx: { tenantId: string; projectId: string | null; actorId: string },
): Promise<void> {
  try {
    await emit('catalog_item.updated', payload, ctx);
  } catch {
    await reportError(new Error('catalog_item_updated_emit_failed'), { source: 'function', location: ROUTE });
  }
}

export async function GET(_request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return notFound();
    const item = await loadItemDetail(createSessionClient(), id, {
      seeCosts: can(p.ctx, 'see_company_costs'),
      seeSell: can(p.ctx, 'see_sell_prices'),
    });
    if (item === null) return notFound();
    return Response.json({ item }, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}

// The same limits as the Add product save (POST /api/catalog).
const text = (max: number) => z.string().trim().min(1).max(max).nullable();
const length = z.number().positive().finite().nullable();
const money = z.number().nonnegative().max(9_999_999_999.99).finite().nullable();
const span = z.strictObject({ width: length, depth: length });

const editSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(200),
    // EZD-1609: a standard key, or a custom key (the item write trigger checks it is the company's own).
    category: z.union([z.enum(CATALOG_CATEGORIES), z.string().refine(isCustomCategoryKey)]),
    subcategory: text(80),
    brand: text(120),
    model: text(120),
    sku: text(120),
    finish: text(120),
    width: length,
    depth: length,
    height: length,
    unitCost: money,
    markupPct: z.number().nonnegative().max(99_999.99).finite().nullable(),
    leadTimeText: text(120),
    leadTimeDays: z.number().int().nonnegative().nullable(),
    supplier: text(120),
    allowanceCategory: text(120),
    sourceUrl: z.string().trim().min(1).max(2048).nullable(),
    installSpecs: z.strictObject({
      roughIn: span.optional(),
      cutout: span.optional(),
      volts: z.union([z.literal(120), z.literal(240)]).optional(),
      amps: z.number().positive().finite().optional(),
      // EZD-2179: a tile item's coverage per box, SF.
      boxCoverage: z.number().positive().max(1000).finite().optional(),
      gas: z.boolean().optional(),
      water: z.boolean().optional(),
      drain: z.boolean().optional(),
    }),
    isStandardSpec: z.boolean(),
    // EZD-3027: the view data (an unknown sheet role in planSymbols is invalid_input).
    ...viewDataFields,
    // EZD-3028: the electrical and plumbing data (a value the database would refuse is invalid_input).
    ...utilityDataFields,
    // EZD-3029: the created items and takeoff items (an entry outside the shapes, or a list too long, is invalid_input).
    ...createsDataFields,
  })
  .partial();

export async function PATCH(request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return notFound();
    const body = editSchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const saved = await updateCatalogItem(createSessionClient(), id, body.data, {
      seeCosts: can(p.ctx, 'see_company_costs'),
      seeSell: can(p.ctx, 'see_sell_prices'),
    });
    if (saved === null) return notFound();
    if (saved.fields.length > 0) {
      await emitUpdated(
        { itemId: saved.item.id, category: saved.item.category, fields: saved.fields },
        { tenantId: saved.tenantId, projectId: saved.projectId, actorId: p.session.appUserId },
      );
    }
    return Response.json({ item: saved.item }, { status: 200, headers });
  } catch (e) {
    return failure(e);
  }
}

export async function DELETE(_request: Request, ctx: Ctx): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const { id } = await ctx.params;
    if (!z.uuid().safeParse(id).success) return notFound();
    const gone = await deleteCatalogItem(createSessionClient(), id);
    if (gone === null) return notFound();
    await emitUpdated(
      { itemId: id, category: gone.category as ItemCategory, fields: ['deleted'] },
      { tenantId: gone.tenantId, projectId: gone.projectId, actorId: p.session.appUserId },
    );
    return new Response(null, { status: 204, headers });
  } catch (e) {
    return failure(e);
  }
}
