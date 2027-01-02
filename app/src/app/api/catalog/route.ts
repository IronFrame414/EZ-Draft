// EZD-401 (S09 Permissions "View catalog drawer: View projects"; 03c catalog_item): the company catalog for the
// read-only picker. Order: 401, 403 (no View projects), then the session client (RLS: the claim tenant).
// 200 `{ items }` with no money fields.
// EZD-406 (S04 Controls "Catalog > Cost ... Hidden without See company costs"): a member with See company costs
// also gets each item's `unitCost` (the box inspector's Cost row); without it the key is never sent.
// EZD-1601 (S09 Data shown, Permissions; Controls "Recently added"): `?view=drawer` is the catalog drawer's
// read, 200 `{ items, library: { name, sharedWith }, recentlyAddedWindow }`; each item adds sku, lead time,
// created date, Standard spec, thumbnail and its project, plus `sellPrice` only with See sell prices.
// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602"): `?view=specs` is the plan's read
// of the items' install specs, 200 `{ specs: { [itemId]: { cutout?, volts?, amps?, boxCoverage? } } }`; no money
// (EZD-2179: boxCoverage, a tile item's SF per box, read by the takeoff).
// EZD-2242: `?view=takeoff&project=<id>&ids=<id>,<id>` is the live takeoff's read of the takeoff items of the items
// its model links (uuids only, 500 at most), in the company library or that project's own items: 200
// `{ items: { [itemId]: [{ name, unit, quantity }] } }`, an item with none left out; 400 invalid_input without a
// project id. No money.
// EZD-3057: `?view=cabinets` is the Plan Cabinet tool's picker read, 200 `{ cabinets: [{ id, name, subcategory, model, width,
// depth, height, installSpecs: { group, counter } }] }`: the company library's live standard cabinet configurations; no
// money.
// EZD-1606 (S09 Decision 5; AC-EZD-1606-1 "An item saved with the box off appears only in this project"): the plain
// list holds the company library and, with `?project=<id>`, that project's own items; never another project's.
// (EZD-1607: an item deleted from the catalog stays in the plain list as `deleted: true`, so objects already using it
// keep their name and cost; the pickers leave it out. The drawer read never holds it.)
// The drawer read adds `may: { editCatalog, seeSellPrices }`. POST JSON `{ projectId, library, item }` saves an Add
// product card (S09 "Add to catalog", "Add and place", "Save to company library"): 401, 403 without Edit catalog, 400
// invalid_input, 403 / 404 project_not_found (out of scope), 404 read_not_found (the card's read is not the caller's),
// then 201 `{ item }` as the drawer reads it, and catalog_item.created (item id and group, no money).
// EZD-1609: `item.category` is a standard key or one of the company's custom keys (400 invalid_input otherwise). With
// `projectId: null` (the company catalog page) the item is typed by hand: `library` true and `item.readId` null, saved
// to the company library with no project check; any other mix of the three is 400 invalid_input.
import { z } from 'zod';
import { CATALOG_CATEGORIES, isCustomCategoryKey } from '../../../lib/catalog/catalog';
import { modelCatalogItemIds } from '../../../lib/catalog/creates-takeoff';
import { endedSessionResponse } from '../../../server/auth/ended-session';
import { createSessionClient } from '../../../server/auth/supabase-server';
import {
  createCatalogItem,
  listCatalogItems,
  loadCatalogSpecs,
  loadDrawerCatalog,
} from '../../../server/catalog/catalog';
import { loadCatalogTakeoffItems } from '../../../server/catalog/takeoff-items';
import { listStandardCabinets } from '../../../server/catalog/standard-cabinet-list';
import { viewDataFields } from '../../../server/catalog/view-data';
import { utilityDataFields } from '../../../server/catalog/utility-data';
import { createsDataFields } from '../../../server/catalog/creates-takeoff';
import { reportError } from '../../../server/errors/report';
import { reportRouteFailure } from '../../../server/errors/route-failure';
import { emit } from '../../../server/events';
import { can, requireApiPermission, requirePermission } from '../../../server/permissions';

export const dynamic = 'force-dynamic';

const headers = { 'Cache-Control': 'no-store' };
const ROUTE = '/api/catalog';

export async function GET(request?: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('view_projects');
    if (p instanceof Response) return p;
    const view = request === undefined ? null : new URL(request.url).searchParams.get('view');
    if (view === 'specs') {
      const specs = await loadCatalogSpecs(createSessionClient());
      return Response.json({ specs }, { status: 200, headers });
    }
    // EZD-3057: the Plan Cabinet tool's picker, the standard cabinet configurations with the box each places.
    if (view === 'cabinets') {
      const cabinets = await listStandardCabinets(createSessionClient());
      return Response.json({ cabinets }, { status: 200, headers });
    }
    // EZD-2242: the live takeoff's read of the takeoff items of the items its model links, and only those.
    if (view === 'takeoff') {
      const params = new URL(request!.url).searchParams;
      const project = params.get('project');
      if (project === null || !z.uuid().safeParse(project).success)
        return fail(400, 'invalid_input');
      const ids = modelCatalogItemIds(
        (params.get('ids') ?? '')
          .split(',')
          .map((id) => ({ data: { attributes: { catalogItemId: id.trim() } } })),
      );
      const rows = await loadCatalogTakeoffItems(createSessionClient(), ids, {
        projectId: project,
      });
      const items = Object.fromEntries(rows.map((r) => [r.id, r.takeoffItems]));
      return Response.json({ items }, { status: 200, headers });
    }
    if (view === 'drawer') {
      const drawer = await loadDrawerCatalog(createSessionClient(), {
        withCost: can(p.ctx, 'see_company_costs'),
        withSell: can(p.ctx, 'see_sell_prices'),
      });
      const may = {
        editCatalog: can(p.ctx, 'edit_catalog'),
        seeSellPrices: can(p.ctx, 'see_sell_prices'),
      };
      return Response.json({ ...drawer, may }, { status: 200, headers });
    }
    const project = request === undefined ? null : new URL(request.url).searchParams.get('project');
    const items = await listCatalogItems(createSessionClient(), {
      withCost: can(p.ctx, 'see_company_costs'),
      projectId: project !== null && z.uuid().safeParse(project).success ? project : null,
    });
    return Response.json({ items }, { status: 200, headers });
  } catch (e) {
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return Response.json(
      { error: { code: 'db_unavailable', message_key: 'error.db_unavailable' } },
      { status: 500, headers },
    );
  }
}

const fail = (status: number, code: string, messageKey = `error.${code}`) =>
  Response.json({ error: { code, message_key: messageKey } }, { status, headers });

// The item write trigger's refusal of a category that is neither standard nor one of the company's own.
const isCategoryRefusal = (e: unknown): boolean =>
  e !== null &&
  typeof e === 'object' &&
  (e as { code?: unknown }).code === '23514' &&
  (e as { message?: unknown }).message === 'catalog_item_category';

const text = (max: number) => z.string().trim().min(1).max(max).nullable();
const length = z.number().positive().finite().nullable();
const money = z.number().nonnegative().max(9_999_999_999.99).finite().nullable();
const span = z.strictObject({ width: length, depth: length });

// EZD-1609 (Settled "Where custom categories are stored": "a standard key, or a custom key of the same company"): a
// custom key has the key's form here; that it is one of the caller's company is the item write trigger's check
// (23514 catalog_item_category), answered as 400 invalid_input.
const category = z.union([z.enum(CATALOG_CATEGORIES), z.string().refine(isCustomCategoryKey)]);

const itemSchema = z.strictObject({
  // null: typed by hand on the company catalog page (EZD-1609), with no read behind it.
  readId: z.uuid().nullable(),
  name: z.string().trim().min(1).max(200),
  category,
  subcategory: text(80),
  brand: text(120),
  model: text(120),
  sku: text(120),
  finish: text(120),
  width: length,
  depth: length,
  height: length,
  unitCost: money.optional(),
  markupPct: z.number().nonnegative().max(99_999.99).finite().nullable().optional(),
  sellPrice: money.optional(),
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
  aiConfidence: z.record(
    z.string(),
    z.strictObject({
      level: z.enum(['high', 'check', 'guess']),
      reason: z.string().max(500).nullable(),
    }),
  ),
  // EZD-3027: the view data (optional; an unknown sheet role in planSymbols is invalid_input).
  ...viewDataFields,
  // EZD-3028: the electrical and plumbing data (a value the database would refuse is invalid_input).
  ...utilityDataFields,
  // EZD-3029: the created items and takeoff items (an entry outside the shapes, or a list too long, is invalid_input).
  ...createsDataFields,
});

const bodySchema = z
  .strictObject({
    // null: the company catalog page (Settings > Catalog > Open catalog, EZD-1609), where there is no project.
    projectId: z.uuid().nullable(),
    // S09 "Save to company library ... Default on".
    library: z.boolean(),
    item: itemSchema,
  })
  // With no project the item is typed by hand and goes to the company library; in a project it comes from a read.
  .refine((b) =>
    b.projectId === null ? b.library && b.item.readId === null : b.item.readId !== null,
  );

export async function POST(request: Request): Promise<Response> {
  try {
    const p = await requireApiPermission('edit_catalog');
    if (p instanceof Response) return p;
    const body = bodySchema.safeParse(await request.json().catch(() => null));
    if (!body.success) return fail(400, 'invalid_input');
    const { projectId, library, item } = body.data;
    // The project must be in the member's scope; a company library item typed by hand has none.
    const denied =
      projectId === null ? null : requirePermission(p.ctx, 'view_projects', { projectId });
    if (denied) return denied;
    // The card's Sell price is shown, not typed (assumptions EZD-1605 "Sell and markup"): the server works it out.
    const { sellPrice: _shown, ...fields } = item;
    void _shown;
    const saved = await createCatalogItem(
      createSessionClient(),
      { ...fields, projectId, library },
      { seeCosts: can(p.ctx, 'see_company_costs'), seeSell: can(p.ctx, 'see_sell_prices') },
    );
    if (saved === null) return fail(404, 'read_not_found');
    try {
      await emit(
        'catalog_item.created',
        { itemId: saved.item.id, category: saved.item.category },
        { tenantId: saved.tenantId, projectId, actorId: p.session.appUserId },
      );
    } catch {
      await reportError(new Error('catalog_item_created_emit_failed'), {
        source: 'function',
        location: ROUTE,
      });
    }
    return Response.json({ item: saved.item }, { status: 201, headers });
  } catch (e) {
    if (isCategoryRefusal(e)) return fail(400, 'invalid_input');
    if (e !== null && typeof e === 'object' && (e as { code?: unknown }).code === '42501') {
      const ended = await endedSessionResponse(e);
      return ended ?? fail(403, 'permission_denied', 'error.not_authorized');
    }
    const ended = await endedSessionResponse(e);
    if (ended) return ended;
    await reportRouteFailure(e, ROUTE);
    return fail(500, 'db_unavailable');
  }
}
