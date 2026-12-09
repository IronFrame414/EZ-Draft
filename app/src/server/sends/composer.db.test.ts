// EZD-1215 (AC-EZD-1215-1 "A send with two sheets and three groups shows exactly those on the client page, in the set
// order"; S18 Data shown; S18b Step indicator "Order set by the contractor"; vault/build/assumptions/EZD-1215.md
// Settled rows "What is stored on sent_package", "Finish offers", "Test for AC-EZD-1215-1", "Money in the send";
// assumptions EZD-1208 "A new send must not wipe earlier client choices"; CLAUDE.md rule 4). Against the local
// database, with a real send through the member's session:
//   - two ticked permit sheets (ticked in reverse) and three ordered groups (a finish offer, the edge offer, another
//     finish offer; a fourth offer left unticked): the client data route gives exactly A1.0 then A3.0 (set order,
//     the default permit set S13 Decision 1) and exactly those three offers in that order;
//   - the frozen offers carry no cost, sell or markup: edge choices carry only the per-profile total ($0, $25 and $40
//     per LF on a top with 205" exposed: 0, 427.08, 683.33; EZD-1209's fixture and numbers);
//   - a second send keeps the client's edge choice when its choices did not change, and not a finish choice whose items
//     did;
//   - ticks not in their list refuse the send and write nothing;
//   - finish offers: 1 to 4 items, a label of 1 to 60 characters, the company's items only; another company can
//     neither change nor delete them; Send to client is required.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { GET } from '../../app/api/c/[token]/route';
import { POST as CHOOSE } from '../../app/api/c/[token]/selections/route';
import type { ClientPageView } from '../../components/client/client-page-model';
import type { Database } from '../db/database.types';
import { MONEY_FIELDS } from '../db/money-fields';
import { deleteFinishOffer, readComposer, saveFinishOffer } from './composer';
import { sendToClient } from './sends';

const ENV = { EMAIL_TRANSPORT: 'stub', EMAIL_FROM: 'EZ Draft Test <test@example.test>' };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;

function tokenOf(link: string): string {
  return link.slice(link.lastIndexOf('/') + 1);
}

async function page(token: string): Promise<ClientPageView> {
  const res = await GET(
    new Request(`http://localhost:3000/api/c/${token}`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { page: ClientPageView }).page;
}

async function choose(token: string, offerId: string, choice: string): Promise<number> {
  const res = await CHOOSE(
    new Request(`http://localhost:3000/api/c/${token}/selections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address() },
      body: JSON.stringify({ offerId, choice }),
    }),
    { params: Promise.resolve({ token }) },
  );
  return res.status;
}

const edge = (kind: 'wall' | 'exposed', overhang: number) => ({
  kind,
  overhang,
  backsplashHeight: kind === 'wall' ? 4 : null,
  profileId: null,
});

// EZD-1209's top: back side on the wall, the other three exposed: 25.5 + 154 + 25.5 = 205" exposed.
const topData = (level: string, materialItemId: string) => ({
  geometry: {
    outline: [
      { x: 0, y: 0 },
      { x: 154, y: 0 },
      { x: 154, y: 25.5 },
      { x: 0, y: 25.5 },
    ],
  },
  status: 'new',
  level,
  attributes: {
    label: 'A',
    name: 'Sink wall',
    materialItemId,
    thickness: 1.1811,
    edges: [edge('wall', 0), edge('exposed', 1.5), edge('exposed', 1.5), edge('exposed', 1.5)],
  },
});

// Every key a frozen offer or choice may carry (assumptions EZD-1208 "Which offers a send carries"; EZD-1209 pieceId).
const OFFER_KEYS = new Set(['offerId', 'kind', 'label', 'pieceId', 'choices']);
const CHOICE_KEYS = new Set(['key', 'label', 'catalogItemId', 'thumbPath', 'brand', 'finish', 'priceDeltaTotal']);

// EZD-1202's no-cost check (client-page.db.test.ts): no key of MONEY_FIELDS (EZD-133) and no cost, sell, markup or
// price key, here with the edge total as the one allowed key (Settled "Money in the send").
const norm = (k: string) => k.toLowerCase().replace(/[_-]/g, '');
const MONEY_KEYS = new Set(MONEY_FIELDS.flatMap((f) => [norm(f.column), ...f.responseKeys.map(norm)]));
const ALLOWED = new Set(['pricedeltatotal']);
function keysOf(value: unknown, out: string[] = []): string[] {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      out.push(k);
      keysOf(v, out);
    }
  }
  return out;
}
const moneyKeys = (value: unknown) =>
  keysOf(value).filter(
    (k) => !ALLOWED.has(norm(k)) && (MONEY_KEYS.has(norm(k)) || /cost|sell|markup|price/i.test(k)),
  );

describe('EZD-1215 Send to client composer (database)', () => {
  let tenant = '';
  let other = '';
  let project = '';
  let sender: Session;
  let outsider: Session;
  let viewer: Session;
  let piece = '';
  let edgeOffer = '';
  let doors = '';
  let pulls = '';
  let spare = '';
  const items: Record<string, string> = {};
  let otherItem = '';
  let release: (() => Promise<void>) | null = null;

  const send = async (ticks: { renders?: string[]; sheets?: string[]; offers?: string[] }) => {
    const r = await sendToClient(
      db(sender),
      {
        projectId: project,
        note: null,
        set: { kind: 'permit', id: null },
        ticks: { renders: ticks.renders ?? [], sheets: ticks.sheets ?? [], offers: ticks.offers ?? [] },
      },
      { env: ENV, requestIp: async () => null, kick: () => {} },
    );
    return r;
  };

  const sharedOf = async (id: string) =>
    (await harnessSql()<{ shared: Record<string, unknown> | null }[]>`
      select shared from public.sent_package where id = ${id}::uuid`)[0]!.shared;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'edit_model',
      'create_projects',
      'send_to_client',
    ]);
    const v = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, v.membershipId, ['view_projects']);
    const o = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, o.membershipId, ['view_projects', 'send_to_client']);
    sender = await signIn(m.email);
    viewer = await signIn(v.email);
    outsider = await signIn(o.email);

    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tenant}::uuid, 'Zed Co', 'zedco@example.test') returning id`;
    const created = await sender.serverDb.rpc('create_project', {
      p_name: 'Hendricks kitchen',
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: c!.id,
      p_scope_of_work: null as never,
    });
    expect(created.error).toBeNull();
    project = (created.data as { project_id: string }[])[0]!.project_id;

    for (const [name, category, brand, finish] of [
      ['Quartz', 'countertops', null, null],
      ['Shaker door', 'cabinets', 'Acme', 'White'],
      ['Slab door', 'cabinets', 'Acme', 'Walnut'],
      ['Bar pull', 'hardware', 'Top Knobs', 'Brass'],
      ['Cup pull', 'hardware', null, 'Black'],
      ['Knob', 'hardware', null, null],
    ] as const) {
      const [row] = await sql<{ id: string }[]>`
        insert into public.catalog_item (tenant_id, category, name, brand, finish, unit_cost, sell_price, markup_pct)
        values (${tenant}::uuid, ${category}, ${name}, ${brand}, ${finish}, 111.11, 222.22, 33)
        returning id`;
      items[name] = row!.id;
    }
    [{ id: otherItem }] = await sql<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name) values (${other}::uuid, 'hardware', 'Theirs')
      returning id`;

    // The top, saved under the lock.
    const lock = await sender.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
    expect(lock.error).toBeNull();
    const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    const [floor] = await sql<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor' limit 1`;
    piece = randomUUID();
    const saved = await sender.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epoch,
      p_changes: [
        {
          id: piece,
          base_seq: 0,
          deleted: false,
          type: 'countertop_piece',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: topData(floor!.object_id, items.Quartz!),
        },
      ],
    });
    expect(saved.error).toBeNull();

    // Eased, Half bullnose and Ogee at $0, $25 and $40 per LF (EZD-1209's fixture).
    const lib = await sender.serverDb.rpc('edge_profile_library');
    expect(lib.error).toBeNull();
    const idOf = (key: string) => (lib.data as { id: string; key: string }[]).find((p) => p.key === key)!.id;
    const offer = await sender.serverDb.rpc('save_edge_offer', {
      p_project: project,
      p_piece: piece,
      p_choices: [idOf('eased'), idOf('half_bullnose'), idOf('ogee')],
      p_rates: [0, 25, 40],
    });
    expect(offer.error).toBeNull();
    edgeOffer = (offer.data as { offer: { id: string } }).offer.id;

    const finish = async (label: string, names: string[]) => {
      const r = await saveFinishOffer(db(sender), {
        projectId: project,
        offerId: null,
        label,
        items: names.map((n) => items[n]!),
      });
      if (!r.ok) throw new Error('finish offer refused: ' + r.code);
      return r.offer.id;
    };
    doors = await finish('Cabinet doors', ['Shaker door', 'Slab door']);
    pulls = await finish('Hardware', ['Bar pull', 'Cup pull']);
    spare = await finish('Knobs', ['Knob']);
  }, 240000);

  afterAll(async () => {
    try {
      if (tenant) await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
      await cleanup();
      await closeHarness();
    } finally {
      await release?.();
    }
  });

  it('the composer lists the open edge offer first, then the finish offers, by name only', async () => {
    const c = await readComposer(db(sender), project);
    expect(c).not.toBeNull();
    expect(c!.offers.map((o) => [o.id, o.kind, o.label])).toEqual([
      [edgeOffer, 'edge_profile', 'Countertop edge'],
      [doors, 'finish', 'Cabinet doors'],
      [pulls, 'finish', 'Hardware'],
      [spare, 'finish', 'Knobs'],
    ]);
    expect(c!.offers[0]!.items.map((i) => i.name)).toEqual(['Eased', 'Half bullnose', 'Ogee']);
    expect(c!.offers[1]!.items.map((i) => i.name)).toEqual(['Shaker door', 'Slab door']);
    // S13 Decision 1: the default permit set, in set order.
    expect(c!.sets.find((s) => s.kind === 'permit')!.sheets.slice(0, 4).map((s) => s.number)).toEqual([
      'A0.0',
      'A1.0',
      'A2.0',
      'A3.0',
    ]);
    expect(c!.renders).toEqual([]);
    // No money in the members' read.
    expect(JSON.stringify(c)).not.toMatch(/price|cost|sell|markup|rate|total|delta/i);
  });

  it('AC-EZD-1215-1 @smoke a send with two sheets and three groups shows exactly those on the client page, in the set order', async () => {
    const r = await send({ sheets: ['A3.0', 'A1.0'], offers: [pulls, edgeOffer, doors] });
    if (!r.ok) throw new Error('send refused: ' + r.code);
    const view = await page(tokenOf(r.send.link));
    expect(view.sheets).toEqual(['A1.0', 'A3.0']);
    expect(view.offers.map((o) => o.offerId)).toEqual([pulls, edgeOffer, doors]);
    expect(view.offers.map((o) => o.label)).toEqual(['Hardware', 'Countertop edge', 'Cabinet doors']);
    expect(view.sharesSheets).toBe(true);

    const [row] = await harnessSql()<{ sheet_set_kind: string | null }[]>`
      select sheet_set_kind from public.sent_package where id = ${r.send.id}::uuid`;
    expect(row!.sheet_set_kind).toBe('permit');
    expect(await sharedOf(r.send.id)).toMatchObject({ sheets: ['A1.0', 'A3.0'], renders: [] });
  });

  it('the frozen offers carry no cost, sell or markup; an edge choice carries only its total', async () => {
    const r = await send({ offers: [edgeOffer, doors] });
    if (!r.ok) throw new Error('send refused: ' + r.code);
    const shared = (await sharedOf(r.send.id)) as { offers: Record<string, unknown>[] };
    for (const o of shared.offers) {
      for (const k of Object.keys(o)) expect(OFFER_KEYS.has(k), k).toBe(true);
      for (const c of o.choices as Record<string, unknown>[]) {
        for (const k of Object.keys(c)) expect(CHOICE_KEYS.has(k), k).toBe(true);
        if (o.kind !== 'edge_profile') expect(c).not.toHaveProperty('priceDeltaTotal');
      }
    }
    // $0, $25, $40 per LF × 205/12 LF, half up to the cent (EZD-1209 Settled "Edge price total and LF numbers").
    expect(shared.offers[0]).toEqual({
      offerId: edgeOffer,
      kind: 'edge_profile',
      label: 'Countertop edge',
      pieceId: piece,
      choices: [
        { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
        { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 427.08 },
        { key: 'ogee', label: 'Ogee', priceDeltaTotal: 683.33 },
      ],
    });
    expect(shared.offers[1]).toEqual({
      offerId: doors,
      kind: 'finish',
      label: 'Cabinet doors',
      choices: [
        { key: items['Shaker door'], label: 'Shaker door', catalogItemId: items['Shaker door'], brand: 'Acme', finish: 'White' },
        { key: items['Slab door'], label: 'Slab door', catalogItemId: items['Slab door'], brand: 'Acme', finish: 'Walnut' },
      ],
    });
    // The catalog's cost, sell price and markup (111.11, 222.22, 33) are nowhere in the send.
    expect(JSON.stringify(shared)).not.toMatch(/111\.11|222\.22|markup|cost|sell/i);
    // No sheet ticked: the send carries no set and queues no sheet images.
    const [row] = await harnessSql()<{ sheet_set_kind: string | null }[]>`
      select sheet_set_kind from public.sent_package where id = ${r.send.id}::uuid`;
    expect(row!.sheet_set_kind).toBeNull();
    expect((await page(tokenOf(r.send.link))).sharesSheets).toBe(false);
  });

  it('the client page of a composer send carries no cost data; the edge total is the one price key', async () => {
    const r = await send({ sheets: ['A1.0'], offers: [edgeOffer, doors, pulls] });
    if (!r.ok) throw new Error('send refused: ' + r.code);
    const token = tokenOf(r.send.link);
    const res = await GET(
      new Request(`http://localhost:3000/api/c/${token}`, { headers: { 'x-forwarded-for': address() } }),
      { params: Promise.resolve({ token }) },
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    const body = JSON.parse(text) as { page: ClientPageView };
    expect(body.page.offers).toHaveLength(3);
    expect(moneyKeys(body)).toEqual([]);
    expect(keysOf(body).filter((k) => norm(k) === 'pricedeltatotal')).toHaveLength(3);
    // The items' cost, sell price and markup (111.11, 222.22, 33 %) are nowhere on the page.
    expect(text).not.toMatch(/111\.11|222\.22/);
    expect(moneyKeys(await sharedOf(r.send.id))).toEqual([]);
  });

  it('a new send keeps the client’s choice for an unchanged offer, and not for one whose items changed', async () => {
    const first = await send({ offers: [edgeOffer, pulls] });
    if (!first.ok) throw new Error('send refused');
    const t1 = tokenOf(first.send.link);
    expect(await choose(t1, edgeOffer, 'half_bullnose')).toBe(200);
    expect(await choose(t1, pulls, items['Cup pull']!)).toBe(200);

    // The pulls offer changes its items; the edge offer does not.
    const changed = await saveFinishOffer(db(sender), {
      projectId: project,
      offerId: pulls,
      label: 'Hardware',
      items: [items['Cup pull']!, items.Knob!],
    });
    expect(changed.ok).toBe(true);

    const second = await send({ offers: [edgeOffer, pulls] });
    if (!second.ok) throw new Error('send refused');
    const view = await page(tokenOf(second.send.link));
    expect(view.selections).toEqual({ [edgeOffer]: 'half_bullnose' });
    expect(view.selectionsLocked).toBe(false);
  });

  it('ticks that are not in their list refuse the send and write nothing', async () => {
    const count = async () =>
      Number(
        (await harnessSql()<{ n: number }[]>`
          select count(*)::int as n from public.sent_package where project_id = ${project}::uuid`)[0]!.n,
      );
    const before = await count();
    expect(await send({ sheets: ['Z9.9'] })).toEqual({ ok: false, code: 'invalid_input' });
    expect(await send({ offers: [randomUUID()] })).toEqual({ ok: false, code: 'invalid_input' });
    expect(await send({ renders: [randomUUID()] })).toEqual({ ok: false, code: 'invalid_input' });
    expect(await count()).toBe(before);
  });

  it('a finish offer takes 1 to 4 of the company’s items and a label of 1 to 60 characters', async () => {
    const base = { projectId: project, offerId: null };
    const four = ['Shaker door', 'Slab door', 'Bar pull', 'Cup pull'].map((n) => items[n]!);
    const ok = await saveFinishOffer(db(sender), { ...base, label: 'x'.repeat(60), items: four });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect((await deleteFinishOffer(db(sender), project, ok.offer.id)).ok).toBe(true);
    for (const bad of [
      { label: 'Hardware', items: [] },
      { label: 'Hardware', items: [...four, items.Knob!] },
      { label: ' ', items: [items.Knob!] },
      { label: 'x'.repeat(61), items: [items.Knob!] },
      { label: 'Hardware', items: [otherItem] },
      { label: 'Hardware', items: [items.Knob!, items.Knob!] },
    ]) {
      expect(await saveFinishOffer(db(sender), { ...base, ...bad })).toEqual({ ok: false, code: 'invalid_input' });
    }
  });

  it('CLAUDE.md rule 4: another company can neither read, change nor delete this company’s finish offers', async () => {
    const read = await outsider.serverDb.from('selection_offer').select('id').eq('id', spare);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    expect(await readComposer(db(outsider), project)).toBeNull();
    expect(
      await saveFinishOffer(db(outsider), { projectId: project, offerId: spare, label: 'Mine', items: [otherItem] }),
    ).toEqual({ ok: false, code: 'project_not_found' });
    expect(await deleteFinishOffer(db(outsider), project, spare)).toEqual({ ok: false, code: 'project_not_found' });
    const [row] = await harnessSql()<{ label: string; choices: string[] }[]>`
      select label, choices from public.selection_offer where id = ${spare}::uuid`;
    expect(row).toEqual({ label: 'Knobs', choices: [items.Knob] });
  });

  it('a member without Send to client cannot make or delete a finish offer', async () => {
    expect(
      await saveFinishOffer(db(viewer), { projectId: project, offerId: null, label: 'Knobs', items: [items.Knob!] }),
    ).toEqual({ ok: false, code: 'permission_denied' });
    expect(await deleteFinishOffer(db(viewer), project, spare)).toEqual({ ok: false, code: 'permission_denied' });
  });
  it('an edge offer whose top left the model is not listed, and ticking it refuses the send', async () => {
    await harnessSql()`update public.model_object set deleted = true where object_id = ${piece}::uuid`;
    const c = await readComposer(db(sender), project);
    expect(c!.offers.map((o) => o.id)).not.toContain(edgeOffer);
    expect(await send({ offers: [edgeOffer] })).toEqual({ ok: false, code: 'invalid_input' });
  });
});
