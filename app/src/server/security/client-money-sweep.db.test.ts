// EZD-1705 AC-EZD-1705-2 ("No client-link response (pages, API routes, selections PDF) contains a company cost, and
// none contains a sell price except the EZD-1609 allowance summary page; no field-pack response contains any cost or
// price, for any user"; vault/build/assumptions/EZD-1705.md Settled "AC-2 money sweep"; 11 Security "Company costs are
// never sent to client views"; 13b R2, R29).
//
// Fixture (company A, made through the app's own send path, sendToClient, so `shared` is what production freezes): a
// catalog tile with cost 4321.87 and sell 9876.53 in allowance category Tile, the project's price snapshot of it (cost
// 3456.78, sell 8765.43), a Tile allowance budget of 5432.19, a design option group whose option A has an internal cost
// line of 2345.67, and a client-ready render costing 13.57 USD. The send shares the tile offer, the option group and
// the render. Each amount is a sentinel: it must not appear in any answer, in any format.
//
// Client link (signed out): every route under app/src/app/api/c/ (a coverage check fails on a new one), the page's
// own loaders (loadSupplierNote, loadClientPage, resolveRenderLink), a render-only link (EZD-1213), and the Selections
// PDF itself. JSON answers fail on a MONEY_FIELDS key of either class, on any key named cost, sell, markup or price,
// and on a sentinel value. The one sell price the client page carries by design is an edge choice's priceDeltaTotal
// (S18b Decision 2; assumptions EZD-1208, EZD-1215); it is allowed there only (Open row of this ticket). The PDF:
// no page has "$" or a sentinel, except that the EZD-1609 Allowance summary page, the last page of a send with the
// box ticked, may show sell-side amounts (the snapshot sell and the budget), never a cost.
//
// Field pack: every route under app/src/app/api/projects/[id]/field-pack/ (coverage check), for a crew member without
// either money switch and for a member holding every switch; the issued PDF's text too. Nothing may carry a money
// key, a sentinel or "$".
import { randomInt, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { listRouteMethods } from '../../../test-harness/money/routes';
import { moneyViolations } from '../../../test-harness/money/scan';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { PERMISSION_KEYS, type PermissionKey } from '../../lib/permissions/catalog';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { MONEY_FIELDS } from '../db/money-fields';
import { getHandlers } from '../jobs/handlers';
import { writeSelectionsFile } from '../jobs/handlers/selections-pdf';
import { createRenderLink } from '../renders/render-link';
import { loadClientPage } from '../sends/client-page';
import { saveFinishOffer } from '../sends/composer';
import { resolveRenderLink } from '../sends/resolve';
import { sendToClient } from '../sends/sends';
import { loadSupplierNote } from '../sends/supplier-note';
import { newClientToken } from '../sends/token';

const state = vi.hoisted(() => ({ store: new Map<string, string>() }));

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));

vi.mock('../events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../events')>();
  const inner = actual.createEmitter({ sinks: [] }).emit;
  return { ...actual, emit: vi.fn((...args: Parameters<typeof inner>) => inner(...args)) };
});

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...state.store].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: unknown) => {
      const maxAge = (options as { maxAge?: number } | undefined)?.maxAge;
      if (value === '' || maxAge === 0) state.store.delete(name);
      else state.store.set(name, value);
    },
  }),
  headers: async () => new Headers({ 'x-forwarded-for': `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}` }),
}));

// ---- sentinels ------------------------------------------------------------------------------------------------------

const COST = { catalog: 4321.87, snapshot: 3456.78, optionLine: 2345.67, render: 13.57 } as const;
const SELL = { catalog: 9876.53, snapshot: 8765.43, budget: 5432.19 } as const;

function variants(n: number): string[] {
  const fixed = n.toFixed(2);
  const grouped = n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [...new Set([fixed, grouped, String(n)])];
}

/** The sentinels found in a text, by name. */
function sentinelsIn(text: string, which: Record<string, number>): string[] {
  return Object.entries(which)
    .filter(([, n]) => variants(n).some((v) => text.includes(v)))
    .map(([k]) => k);
}

const ALL_SENTINELS = {
  ...Object.fromEntries(Object.entries(COST).map(([k, v]) => [`cost.${k}`, v])),
  ...Object.fromEntries(Object.entries(SELL).map(([k, v]) => [`sell.${k}`, v])),
};
const COST_SENTINELS = Object.fromEntries(Object.entries(COST).map(([k, v]) => [`cost.${k}`, v]));

// ---- scanners -------------------------------------------------------------------------------------------------------

const MONEY_KEY = /cost|sell|markup|price/i;
// S18b Decision 2: an edge choice's priceDeltaTotal is the one price the client page shows.
const EDGE_PRICE_PATH = /\.offers\[\d+\]\.choices\[\d+\]\.priceDeltaTotal$/;

/** Keys named like money anywhere in a JSON value, but the edge choice total inside an edge_profile offer. */
function moneyNamedKeys(body: unknown, allowEdgePrice: boolean): string[] {
  const found: string[] = [];
  const walk = (value: unknown, at: string, edgeOffer: boolean): void => {
    if (Array.isArray(value)) {
      value.forEach((item, i) => walk(item, `${at}[${i}]`, edgeOffer));
    } else if (value !== null && typeof value === 'object') {
      const rec = value as Record<string, unknown>;
      const isEdge = edgeOffer || rec.kind === 'edge_profile';
      for (const [key, inner] of Object.entries(rec)) {
        const here = `${at}.${key}`;
        const allowed = allowEdgePrice && isEdge && EDGE_PRICE_PATH.test(here);
        if (MONEY_KEY.test(key) && !allowed) found.push(here);
        walk(inner, here, isEdge);
      }
    }
  };
  walk(body, '$', false);
  return found;
}

type Scanned = { status: number; problems: string[]; body: unknown };

/** Every money problem of one answer: registry keys of both classes, money-named keys, sentinel values. */
function scanJson(label: string, body: unknown, opts: { allowEdgePrice: boolean; noDollar?: boolean }): string[] {
  const text = JSON.stringify(body) ?? '';
  return [
    ...moneyViolations(body, MONEY_FIELDS, ['company_cost', 'sell_price']),
    ...moneyNamedKeys(body, opts.allowEdgePrice),
    ...sentinelsIn(text, ALL_SENTINELS).map((s) => `value ${s}`),
    ...(opts.noDollar && text.includes('$') ? ['"$"'] : []),
  ].map((p) => `${label}: ${p}`);
}

async function scanResponse(
  label: string,
  res: Response,
  opts: { allowEdgePrice: boolean; noDollar?: boolean },
): Promise<Scanned> {
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('application/json')) {
    const text = await res.text();
    const body: unknown = text === '' ? null : JSON.parse(text);
    return { status: res.status, problems: scanJson(label, body, opts), body };
  }
  if (type.includes('application/pdf')) {
    const pages = await pdfPages(new Uint8Array(await res.arrayBuffer()));
    return { status: res.status, problems: scanPdfPages(label, pages, { allowanceLast: false }), body: pages };
  }
  // Anything else (an image, a redirect): no JSON to walk; the bytes must not spell a sentinel.
  const text = Buffer.from(await res.arrayBuffer()).toString('latin1');
  return {
    status: res.status,
    problems: sentinelsIn(text, ALL_SENTINELS).map((s) => `${label}: value ${s}`),
    body: null,
  };
}

async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const pdf = await getDocument({ data: bytes, disableFontFace: true, useSystemFonts: false }).promise;
  const pages: string[] = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    pages.push(
      ((await page.getTextContent()).items as { str?: string }[]).map((i) => i.str ?? '').join(' ').replace(/\s+/g, ' '),
    );
  }
  return pages;
}

/** No "$" and no sentinel on any page; with allowanceLast, the last page is the Allowance summary and may hold sell. */
function scanPdfPages(label: string, pages: string[], opts: { allowanceLast: boolean }): string[] {
  const problems: string[] = [];
  pages.forEach((text, i) => {
    const summary = opts.allowanceLast && i === pages.length - 1;
    if (summary) {
      for (const s of sentinelsIn(text, COST_SENTINELS)) problems.push(`${label} p${i + 1}: value ${s}`);
      return;
    }
    if (text.includes('$')) problems.push(`${label} p${i + 1}: "$"`);
    for (const s of sentinelsIn(text, ALL_SENTINELS)) problems.push(`${label} p${i + 1}: value ${s}`);
  });
  return problems;
}

// ---- sessions for member routes -------------------------------------------------------------------------------------

function jarOver(store: Map<string, string>): SessionCookieJar {
  return {
    getAll: () => [...store].map(([name, value]) => ({ name, value })),
    set: (name, value, options) => {
      if (value === '' || options?.maxAge === 0) store.delete(name);
      else store.set(name, value);
    },
    isHttps: () => false,
  };
}

async function cookiesFor(email: string): Promise<Map<string, string>> {
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({ type: 'magiclink', email });
  if (linkError || !link.properties) throw new Error(`generateLink failed: ${linkError?.message}`);
  const store = new Map<string, string>();
  const { error } = await createSessionClient(jarOver(store)).auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'magiclink',
  });
  if (error) throw new Error(`verifyOtp failed: ${error.message}`);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return store;
}

const APP_SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const BASE = 'http://localhost:3000';
const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const ip = () => `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;
const tokenOf = (link: string) => link.slice(link.lastIndexOf('/') + 1);
const asDb = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const JSON_HEADERS = { 'content-type': 'application/json' };

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;
const call = (h: unknown, req: Request, params: Record<string, string>) =>
  (h as Handler)(req, { params: Promise.resolve(params) });

// The route files this sweep calls, by method (the coverage checks compare these with the app).
const CLIENT_ROUTES = [
  'GET app/src/app/api/c/[token]/route.ts',
  'GET app/src/app/api/c/[token]/comments/route.ts',
  'POST app/src/app/api/c/[token]/comments/route.ts',
  'GET app/src/app/api/c/[token]/renders/route.ts',
  'GET app/src/app/api/c/[token]/sheets/route.ts',
  'POST app/src/app/api/c/[token]/selections/route.ts',
  'POST app/src/app/api/c/[token]/verify-email/route.ts',
  'POST app/src/app/api/c/[token]/approve/route.ts',
  'GET app/src/app/api/c/[token]/selections-pdf/route.ts',
  // EZD-3135b: the client page's Surfaces card, its read and its Approve.
  'GET app/src/app/api/c/[token]/surfaces/route.ts',
  'POST app/src/app/api/c/[token]/surfaces/route.ts',
];
const FIELD_PACK_ROUTES = [
  'GET app/src/app/api/projects/[id]/field-pack/route.ts',
  'POST app/src/app/api/projects/[id]/field-pack/issue/route.ts',
  'GET app/src/app/api/projects/[id]/field-pack/pdf/[issueId]/[lang]/route.ts',
];

async function png(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([
      {
        input: { create: { width: width - 10, height: 2, channels: 4, background: { r: 20, g: 23, b: 28, alpha: 1 } } },
        left: 5,
        top: Math.floor(height / 2),
      },
    ])
    .png()
    .toBuffer();
}

describe('EZD-1705 client link and field pack money sweep @security', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let project = '';
  let sender: Session;
  const customerEmail = `jo-${randomUUID().slice(0, 8)}@example.test`;
  const tile = randomUUID();
  const group = randomUUID();
  const optionA = randomUUID();
  const optionB = randomUUID();
  let finishOfferId = '';
  let renderId = '';
  const written: { bucket: string; path: string }[] = [];

  const send = async (withRender: boolean, withOptions = true): Promise<{ id: string; token: string; shared: Record<string, unknown> }> => {
    const uploadId = randomUUID();
    const jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: { r: 200, g: 200, b: 200 } } })
      .jpeg()
      .toBuffer();
    for (const l of ['A', 'B']) {
      for (const size of [1600, 400]) {
        const p = `${tA}/${project}/option-snapshots/${uploadId}/${l}-${size}.jpg`;
        const { error } = await sender.serverDb.storage.from('media').upload(p, jpeg, { contentType: 'image/jpeg' });
        expect(error).toBeNull();
        written.push({ bucket: 'media', path: p });
      }
    }
    const r = await sendToClient(
      asDb(sender),
      {
        projectId: project,
        note: null,
        ticks: {
          renders: withRender ? [renderId] : [],
          sheets: [],
          offers: [finishOfferId],
          optionGroups: withOptions ? [{ groupId: group, uploadId, specs: {} }] : [],
        },
      },
      { env: ENV, requestIp: async () => null, kick: () => {}, emit: (async () => {}) as never },
    );
    if (!r.ok) throw new Error('send refused: ' + r.code);
    const [row] = await harnessSql()<{ id: string; shared: Record<string, unknown> }[]>`
      select id, shared from public.sent_package where project_id = ${project}::uuid order by created_at desc limit 1`;
    return { id: row!.id, token: tokenOf(r.send.link), shared: row!.shared };
  };

  const chooseAll = async (token: string, shared: Record<string, unknown>): Promise<Response[]> => {
    const { POST } = await import('../../app/api/c/[token]/selections/route');
    const out: Response[] = [];
    const offers = (shared.offers ?? []) as { offerId: string; choices: { key: string }[] }[];
    const groups = (shared.optionGroups ?? []) as { offerId: string }[];
    for (const o of offers) {
      out.push(
        await call(
          POST,
          new Request(`${BASE}/api/c/${token}/selections`, {
            method: 'POST',
            headers: { ...JSON_HEADERS, 'x-forwarded-for': ip() },
            body: JSON.stringify({ offerId: o.offerId, choice: o.choices[0]!.key }),
          }),
          { token },
        ),
      );
    }
    for (const g of groups) {
      out.push(
        await call(
          POST,
          new Request(`${BASE}/api/c/${token}/selections`, {
            method: 'POST',
            headers: { ...JSON_HEADERS, 'x-forwarded-for': ip() },
            body: JSON.stringify({ offerId: g.offerId, choice: optionA }),
          }),
          { token },
        ),
      );
    }
    return out;
  };

  const approve = async (token: string): Promise<Response> => {
    const { POST } = await import('../../app/api/c/[token]/approve/route');
    return call(
      POST,
      new Request(`${BASE}/api/c/${token}/approve`, {
        method: 'POST',
        headers: { ...JSON_HEADERS, 'x-forwarded-for': ip() },
        body: JSON.stringify({
          email: customerEmail,
          printedName: 'Jo Client',
          signature: (await png(40, 20)).toString('base64'),
          timeZone: 'America/New_York',
        }),
      }),
      { token },
    );
  };

  const selectionsPdf = async (sendId: string): Promise<string[]> => {
    const out = await writeSelectionsFile(adminDb() as never, { tenantId: tA, projectId: project, sentPackageId: sendId });
    written.push({ bucket: 'exports', path: out.path });
    const { data, error } = await adminDb().storage.from('exports').download(out.path);
    if (error || data === null) throw error ?? new Error('no pdf');
    return pdfPages(new Uint8Array(await data.arrayBuffer()));
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    const m = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, m.membershipId, [...PERMISSION_KEYS]);
    sender = await signIn(m.email);
    const sql = harnessSql();

    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email) values (${tA}::uuid, 'Jo Client', ${customerEmail})
      returning id`;
    const created = await sender.serverDb.rpc('create_project', {
      p_name: 'Sweep kitchen',
      p_address: '1 Sweep St',
      p_type: 'kitchen',
      p_customer_id: c!.id,
      p_scope_of_work: null as never,
    });
    expect(created.error).toBeNull();
    project = (created.data as { project_id: string }[])[0]!.project_id;

    // Money: catalog cost and sell, price snapshot, allowance budget.
    const [cat] = await sql<{ id: string }[]>`
      insert into public.allowance_category (tenant_id, name) values (${tA}::uuid, 'Tile') returning id`;
    await sql`
      insert into public.catalog_item (id, tenant_id, category, name, unit_cost, sell_price, allowance_category)
      values (${tile}::uuid, ${tA}::uuid, 'tile', 'Sweep Porcelain', ${COST.catalog}, ${SELL.catalog}, 'Tile')`;
    await sql`
      insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
      values (${tA}::uuid, ${project}::uuid, ${tile}::uuid, ${COST.snapshot}, ${SELL.snapshot})`;
    await sql`
      insert into public.allowance_budget (tenant_id, project_id, allowance_category_id, budget_amount)
      values (${tA}::uuid, ${project}::uuid, ${cat!.id}::uuid, ${SELL.budget})`;

    // The design option group, with an internal cost line on option A.
    const lock = await sender.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-sweep' });
    expect(lock.error).toBeNull();
    const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    const saved = await sender.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epoch,
      p_changes: [
        [optionA, 'A', 'Tile floor'],
        [optionB, 'B', 'Wood floor'],
      ].map(([id, label, name]) => ({
        id,
        base_seq: 0,
        deleted: false,
        type: 'design_option',
        schema_version: CURRENT_SCHEMA_VERSION,
        data: { groupId: group, groupName: 'Floor', label, name, status: 'draft', modelDelta: [] },
      })),
    });
    expect(saved.error).toBeNull();
    await sql`
      insert into public.design_option_cost_line (tenant_id, project_id, option_id, item, qty, unit_cost)
      values (${tA}::uuid, ${project}::uuid, ${optionA}::uuid, 'Tile labor', 1, ${COST.optionLine})`;

    const offer = await saveFinishOffer(asDb(sender), {
      projectId: project,
      offerId: null,
      label: 'Floor tile',
      items: [tile],
    });
    if (!offer.ok) throw new Error('finish offer refused: ' + offer.code);
    finishOfferId = offer.offer.id;

    // A first send makes the version the render belongs to.
    await send(false);
    const [v] = await sql<{ id: string }[]>`
      select model_version_id as id from public.sent_package where project_id = ${project}::uuid
      order by created_at desc limit 1`;
    renderId = randomUUID();
    const dir = `${tA}/${project}/${renderId}`;
    const image = await png(64, 48);
    const jpg = await sharp(image).flatten({ background: '#ffffff' }).jpeg().toBuffer();
    for (const [name, bytes, type] of [
      ['full.png', image, 'image/png'],
      ['1600.jpg', jpg, 'image/jpeg'],
      ['400.jpg', jpg, 'image/jpeg'],
    ] as const) {
      const up = await adminDb().storage.from('renders').upload(`${dir}/${name}`, bytes, {
        contentType: type,
        upsert: true,
      });
      if (up.error) throw new Error('render file upload failed');
      written.push({ bucket: 'renders', path: `${dir}/${name}` });
    }
    const render = await adminDb()
      .from('render')
      .insert({
        id: renderId,
        tenant_id: tA,
        project_id: project,
        model_version_id: v!.id,
        tier: 'standard',
        style: 'Daylight',
        render_no: 9000 + randomInt(0, 900),
        status: 'client_ready',
        output_path: `${dir}/full.png`,
        preview_path: `${dir}/1600.jpg`,
        thumb_path: `${dir}/400.jpg`,
        cost_usd: COST.render,
        model_checked_at: '9999-12-31T00:00:00Z',
      });
    if (render.error) throw new Error(`render insert failed: ${render.error.code}`);
  }, 300000);

  afterAll(async () => {
    try {
      const byBucket = new Map<string, string[]>();
      for (const w of written) byBucket.set(w.bucket, [...(byBucket.get(w.bucket) ?? []), w.path]);
      for (const [bucket, paths] of byBucket) await adminDb().storage.from(bucket).remove(paths);
      await adminDb().from('job').delete().eq('tenant_id', tA);
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('the sweep calls every client-link and field-pack route method the app has', () => {
    const all = listRouteMethods(APP_SRC).map((r) => `${r.method} ${r.file}`);
    const client = all.filter((r) => r.includes(' app/src/app/api/c/'));
    const field = all.filter((r) => r.includes('/field-pack/'));
    expect([...client].sort()).toEqual([...CLIENT_ROUTES].sort());
    expect([...field].sort()).toEqual([...FIELD_PACK_ROUTES].sort());
  });

  it('the scanners catch a cost key, a money-named key, a sentinel value and "$" on a non-summary PDF page', () => {
    expect(scanJson('t', { item: { unit_cost: 1 } }, { allowEdgePrice: true }).length).toBeGreaterThan(0);
    expect(scanJson('t', { item: { optionPrice: 1 } }, { allowEdgePrice: true })).toEqual(['t: $.item.optionPrice']);
    expect(scanJson('t', { note: `about ${COST.optionLine}` }, { allowEdgePrice: true })).toEqual([
      't: value cost.optionLine',
    ]);
    expect(
      scanJson(
        't',
        { offers: [{ kind: 'edge_profile', choices: [{ key: 'ogee', priceDeltaTotal: 120 }] }] },
        { allowEdgePrice: true },
      ),
    ).toEqual([]);
    expect(
      scanJson('t', { offers: [{ kind: 'finish', choices: [{ key: 'x', priceDeltaTotal: 120 }] }] }, {
        allowEdgePrice: true,
      }),
    ).toEqual(['t: $.offers[0].choices[0].priceDeltaTotal']);
    expect(scanPdfPages('p', ['Tile $1.00', 'Allowance summary $8,765.43'], { allowanceLast: true })).toEqual([
      'p p1: "$"',
    ]);
    expect(scanPdfPages('p', ['ok', 'Allowance summary 4,321.87'], { allowanceLast: true })).toEqual([
      'p p2: value cost.catalog',
    ]);
  });

  it('no client-link answer, page load or selections PDF carries a cost; only the allowance summary page carries sell', async () => {
    const problems: string[] = [];
    const statuses: Record<string, number> = {};
    const s1 = await send(true);
    const mark = await sender.serverDb.rpc('mark_send_allowance_summary', { p_sent_package: s1.id } as never);
    expect(mark.error).toBeNull();
    const [after] = await harnessSql()<{ shared: Record<string, unknown> }[]>`
      select shared from public.sent_package where id = ${s1.id}::uuid`;
    s1.shared = after!.shared;
    // The frozen send itself names the tile, the option group and the render (so every answer below had money near).
    expect(JSON.stringify(s1.shared)).toContain(tile);
    expect(JSON.stringify(s1.shared)).toContain(group);
    expect(JSON.stringify(s1.shared)).toContain(renderId);
    const t = s1.token;
    const opts = { allowEdgePrice: true };
    const record = async (label: string, res: Response) => {
      const r = await scanResponse(label, res, opts);
      statuses[label] = r.status;
      problems.push(...r.problems);
      return r;
    };

    // The page's own loaders, as page.tsx calls them.
    problems.push(...scanJson('page loadSupplierNote', await loadSupplierNote(t), opts));
    const page = await loadClientPage(t, { view: true });
    expect(page.status).toBe('active');
    problems.push(...scanJson('page loadClientPage', page, opts));
    problems.push(...scanJson('page resolveRenderLink', await resolveRenderLink(t), opts));

    const get = async (sub: string) => {
      const mod = (await import(
        /* @vite-ignore */ `../../app/api/c/[token]${sub}/route`
      )) as Record<string, unknown>;
      return call(mod.GET, new Request(`${BASE}/api/c/${t}${sub}`, { headers: { 'x-forwarded-for': ip() } }), {
        token: t,
      });
    };
    const page200 = await record('GET /api/c/[token]', await get(''));
    expect(page200.status).toBe(200);
    expect(JSON.stringify(page200.body)).toContain('Sweep Porcelain');
    const renders = await record('GET renders', await get('/renders'));
    expect(renders.status).toBe(200);
    expect(JSON.stringify(renders.body)).toContain(renderId);
    await record('GET sheets', await get('/sheets'));
    await record('GET comments', await get('/comments'));
    const comments = await import('../../app/api/c/[token]/comments/route');
    await record(
      'POST comments',
      await call(
        comments.POST,
        new Request(`${BASE}/api/c/${t}/comments`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'x-forwarded-for': ip() },
          body: JSON.stringify({ renderId, x: 0.5, y: 0.5, text: 'Can the tile run to the wall?' }),
        }),
        { token: t },
      ),
    );
    // EZD-3135b: the Surfaces card, with one frozen surface naming the priced tile, read and approved.
    const surfaceObject = randomUUID();
    await harnessSql()`
      update public.sent_package set shared = shared || jsonb_build_object('surfaces', ${harnessSql().json([
        { objectId: surfaceObject, slotKey: 'floor', room: 'Kitchen', label: 'Floor', selectionId: tile,
          name: 'Sweep Porcelain', kind: 'tile_plank', swatch: null, thumbPath: null },
      ] as never)}::jsonb) where id = ${s1.id}::uuid`;
    const surfaces = await record('GET surfaces', await get('/surfaces'));
    expect(JSON.stringify(surfaces.body)).toContain('Sweep Porcelain');
    const surfaceRoute = await import('../../app/api/c/[token]/surfaces/route');
    await record(
      'POST surfaces',
      await call(
        surfaceRoute.POST,
        new Request(`${BASE}/api/c/${t}/surfaces`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'x-forwarded-for': ip() },
          body: JSON.stringify({ objectId: surfaceObject, slotKey: 'floor' }),
        }),
        { token: t },
      ),
    );
    const chosen = await chooseAll(t, s1.shared);
    for (const [i, res] of chosen.entries()) {
      const r = await record(`POST selections ${i}`, res);
      expect(r.status, `selection ${i}`).toBe(200);
    }
    const verify = await import('../../app/api/c/[token]/verify-email/route');
    const v = await record(
      'POST verify-email',
      await call(
        verify.POST,
        new Request(`${BASE}/api/c/${t}/verify-email`, {
          method: 'POST',
          headers: { ...JSON_HEADERS, 'x-forwarded-for': ip() },
          body: JSON.stringify({ email: customerEmail }),
        }),
        { token: t },
      ),
    );
    expect(v.status).toBe(200);
    const a = await record('POST approve', await approve(t));
    expect(a.status).toBe(200);
    // The approved page, and the selections PDF link (the job has not run: preparing, or the file once written).
    problems.push(...scanJson('page loadClientPage approved', await loadClientPage(t), opts));
    const preparing = await record('GET selections-pdf (preparing)', await get('/selections-pdf'));
    expect(preparing.body).toEqual({ status: 'preparing' });
    const ticked = await selectionsPdf(s1.id);
    const readyPdf = await record('GET selections-pdf', await get('/selections-pdf'));
    expect(readyPdf.status).toBe(200);
    expect(ticked.at(-1)).toContain('Allowance summary');
    expect(ticked.at(-1)).toContain('8,765.43');
    problems.push(...scanPdfPages('selections PDF (allowance ticked)', ticked, { allowanceLast: true }));

    // A send without the allowance box: no "$" on any page. The approved option group is not sent again (EZD-1214).
    const s2 = await send(true, false);
    for (const res of await chooseAll(s2.token, s2.shared)) expect((await record('POST selections s2', res)).status).toBe(200);
    expect((await record('POST approve s2', await approve(s2.token))).status).toBe(200);
    const unticked = await selectionsPdf(s2.id);
    expect(unticked.join(' ')).toContain('Sweep Porcelain');
    problems.push(...scanPdfPages('selections PDF (unticked)', unticked, { allowanceLast: false }));

    // A supplier note link (EZD-919 Keep plan, flag to supplier): the page's other branch, SupplierNote.
    const supplier = newClientToken();
    await harnessSql()`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, note)
      select tenant_id, project_id, model_version_id, 'supplier', '["orders@supplier.example.test"]'::jsonb,
        ${supplier.hash}, now() + interval '30 days', 'Tag B24: the plan shows a 24 in base, the order line a 21 in base.'
      from public.sent_package where id = ${s1.id}::uuid`;
    const note = await loadSupplierNote(supplier.token);
    expect(note?.note).toContain('Tag B24');
    problems.push(...scanJson('supplier note loadSupplierNote', note, opts));

    // A render-only link (EZD-1213): its page loaders and its image answer.
    const link = await createRenderLink(
      asDb(sender),
      { projectId: project, renderId, email: false },
      { env: ENV, emit: (async () => {}) as never },
    );
    if (!link.ok) throw new Error('render link refused: ' + link.code);
    const rt = tokenOf(link.result.link);
    problems.push(...scanJson('render link resolveRenderLink', await resolveRenderLink(rt), opts));
    problems.push(...scanJson('render link loadClientPage', await loadClientPage(rt), opts));
    const main = await import('../../app/api/c/[token]/route');
    const img = await record(
      'GET /api/c/[render token]',
      await call(main.GET, new Request(`${BASE}/api/c/${rt}`, { headers: { 'x-forwarded-for': ip() } }), {
        token: rt,
      }),
    );
    expect(img.status).toBeLessThan(400);

    // Each route answered as its header documents, so every scan above read a real answer.
    expect(statuses).toMatchObject({
      'GET sheets': 200,
      'GET comments': 200,
      'POST comments': 201,
      'GET selections-pdf (preparing)': 200,
      'GET selections-pdf': 200,
      'GET surfaces': 200,
      'POST surfaces': 200,
    });
    expect(problems).toEqual([]);
  }, 300000);

  it('no field pack answer or field pack PDF carries any cost or price, for a crew member or a member with every switch', async () => {
    const [fp] = (await createProjects(tA, 1)) as [string];
    const floor = randomUUID();
    await seedFieldPack(harnessSql(), {
      tenantId: tA,
      projectId: fp,
      rooms: ['Kitchen'],
      floor,
      taskCount: 1,
      objects: [
        {
          id: randomUUID(),
          type: 'wall',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: {
            geometry: { start: { x: 0, y: 0 }, end: { x: 150, y: 0 } },
            status: 'new',
            level: floor,
            attributes: {
              thickness: 4.5,
              thicknessSide: 'right',
              height: 96,
              topCutToCeiling: false,
              bearing: false,
              layers: [{ material: 'stud', thickness: 4.5 }],
              finishItemId: { left: tile, right: tile },
            },
          },
        },
      ],
    });
    const actors: { name: string; member: Member; granted: PermissionKey[] }[] = [];
    const crew = await createMember({ tenantId: tA, scope: 'listed', listed: [fp] });
    const crewGrant: PermissionKey[] = ['view_projects', 'check_off_tasks', 'edit_field_tasks'];
    await setPermissions(tA, crew.membershipId, crewGrant);
    actors.push({ name: 'crew (no money switch)', member: crew, granted: crewGrant });
    const full = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, full.membershipId, [...PERMISSION_KEYS]);
    actors.push({ name: 'member with every switch', member: full, granted: [...PERMISSION_KEYS] });
    expect(crewGrant).not.toContain('see_company_costs');
    expect(crewGrant).not.toContain('see_sell_prices');

    const packRoute = await import('../../app/api/projects/[id]/field-pack/route');
    const issueRoute = await import('../../app/api/projects/[id]/field-pack/issue/route');
    const pdfRoute = await import('../../app/api/projects/[id]/field-pack/pdf/[issueId]/[lang]/route');
    const opts = { allowEdgePrice: false, noDollar: true };
    const problems: string[] = [];

    for (const actor of actors) {
      state.store = await cookiesFor(actor.member.email);
      const issued = await scanResponse(
        `${actor.name} POST issue`,
        await call(
          issueRoute.POST,
          new Request(`${BASE}/api/projects/${fp}/field-pack/issue`, {
            method: 'POST',
            headers: JSON_HEADERS,
            body: JSON.stringify({ acknowledged: true }),
          }),
          { id: fp },
        ),
        opts,
      );
      problems.push(...issued.problems);
      expect(issued.status, `${actor.name} issue`).toBe(200);
      const issueId = (issued.body as { issueId: string }).issueId;

      const pack = await scanResponse(
        `${actor.name} GET field-pack`,
        await call(packRoute.GET, new Request(`${BASE}/api/projects/${fp}/field-pack`), { id: fp }),
        opts,
      );
      problems.push(...pack.problems);
      expect(pack.status).toBe(200);
      expect(JSON.stringify(pack.body)).toContain('Sweep Porcelain');

      // The issue's PDF job, run here, then the PDF answer in both languages.
      const [job] = await harnessSql()<{ id: string; tenant_id: string; project_id: string; payload: unknown }[]>`
        select j.id, j.tenant_id, j.project_id, j.payload
        from public.field_pack_issue i join public.job j on j.id = i.pdf_job_id
        where i.id = ${issueId}::uuid`;
      const handler = getHandlers().export!;
      const outcome = (await handler.run({
        job: { ...job!, kind: 'export', attempts: 1, created_at: new Date().toISOString() },
        payload: handler.payload.parse(job!.payload),
        state: null,
        progress: async () => {},
        timeLeft: () => Number.MAX_SAFE_INTEGER,
        sleep: async () => {},
        signal: new AbortController().signal,
      } as never)) as { done?: { files?: { bucket: string; path: string }[] } };
      for (const f of outcome.done?.files ?? []) written.push({ bucket: f.bucket, path: f.path });
      for (const lang of ['en', 'es']) {
        const res = await call(
          pdfRoute.GET,
          new Request(`${BASE}/api/projects/${fp}/field-pack/pdf/${issueId}/${lang}`),
          { id: fp, issueId, lang },
        );
        expect(res.headers.get('content-type') ?? '', `${actor.name} pdf ${lang}`).toContain('application/pdf');
        const r = await scanResponse(`${actor.name} GET field-pack pdf ${lang}`, res, opts);
        expect(r.status).toBe(200);
        problems.push(...r.problems);
      }
    }
    state.store = new Map();
    expect(problems).toEqual([]);
  }, 300000);
});
