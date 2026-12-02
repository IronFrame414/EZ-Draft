// EZD-1209 (AC-EZD-1209-1 "Choosing Half bullnose updates the S04b status and top schedule, also while another user
// holds the edit lock: the choice is written only as a selection row and the holder's next save keeps it"; S18b
// Layout, Events; S04b Events "edge_profile.chosen (new) when the client chooses"; vault/build/assumptions/EZD-1209.md
// Settled rows; CLAUDE.md rule 4). Against the local database:
//   - a holder of the edit lock saves a top (154" × 25 1/2", back on the wall, 1 1/2" overhang, 3 cm Quartz); a member
//     with Send to client offers Eased, Half bullnose and Ogee at $0, $25 and $40 per LF; a client send freezes the
//     offer. The client page carries the top: "Quartz", "3" cm, "1 1/2", about 17 LF (205"), the mini plan, and each
//     offered profile's section drawing;
//   - the client chooses Half bullnose while the holder keeps the lock: one selection row; selection.option_chosen and
//     edge_profile.chosen event_log rows with the $427.08 total (25 × 205 / 12 = 427.083); selection.option_chosen on
//     project:<id> with ids only (no price); no model object and no offer row changes;
//   - the holder's next save keeps the choice: the members' read (project_selections, what the editor's pill, offered
//     list and schedule read) still gives Half bullnose, and the saved top still has no profile in the model;
//   - a frozen offer without pieceId finds its top through the live offer; another company's send never finds this
//     company's offer or catalog material.
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { randomInt, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { GET } from '../../app/api/c/[token]/route';
import { POST } from '../../app/api/c/[token]/selections/route';
import type { ClientPageView } from '../../components/client/client-page-model';
import { newClientToken } from '../sends/token';
import { listProjectSelections } from '../sends/selections';

const address = () => `198.19.${randomInt(0, 256)}.${randomInt(1, 255)}`;

async function choose(token: string, body: unknown): Promise<Response> {
  return POST(
    new Request(`http://localhost:3000/api/c/${token}/selections`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': address() },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ token }) },
  );
}

async function page(token: string): Promise<ClientPageView> {
  const res = await GET(
    new Request(`http://localhost:3000/api/c/${token}`, { headers: { 'x-forwarded-for': address() } }),
    { params: Promise.resolve({ token }) },
  );
  expect(res.status).toBe(200);
  return ((await res.json()) as { page: ClientPageView }).page;
}

const edge = (kind: 'wall' | 'exposed', overhang: number) => ({
  kind,
  overhang,
  backsplashHeight: kind === 'wall' ? 4 : null,
  profileId: null,
});

// The top: back side on the wall, the other three exposed: 25.5 + 154 + 25.5 = 205" exposed.
const topData = (level: string, materialItemId: string, name = 'Sink wall') => ({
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
    name,
    materialItemId,
    thickness: 1.1811,
    edges: [edge('wall', 0), edge('exposed', 1.5), edge('exposed', 1.5), edge('exposed', 1.5)],
  },
});

// $0, $25 and $40 per LF × 205/12 LF: Included, $427.08, $683.33 (EZD-417 edgeOfferTotal, half up to the cent).
const CHOICES = [
  { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
  { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 427.08 },
  { key: 'ogee', label: 'Ogee', priceDeltaTotal: 683.33 },
];

// EZD-2057: where the Half bullnose price shows up in a value, at any depth. A key named like money (price, total,
// amount, cost, delta, cents) or a value that is the price in any form the code could make (427.08 or the unrounded
// 25 × 205 / 12 as a number or string, 42708 cents, "$427.08") counts; a random uuid or timestamp that merely holds the digits 427 does not.
const PRICE_KEY = /price|total|amount|cost|delta|cents/i;
const PRICE_TEXT = /427\.08|^\s*\$?\s*42708\s*$/;
function priceLeaks(value: unknown, path = '$'): string[] {
  if (typeof value === 'number') return Math.round(value * 100) === 42708 || value === 42708 ? [path] : [];
  if (typeof value === 'string') return PRICE_TEXT.test(value) ? [path] : [];
  if (Array.isArray(value)) return value.flatMap((v, i) => priceLeaks(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) => [
      ...(PRICE_KEY.test(k) ? [`${path}.${k}`] : []),
      ...priceLeaks(v, `${path}.${k}`),
    ]);
  }
  return [];
}

// AC-EZD-2057-3: this file (these tests and the AC-EZD-1209-1 checks that use priceLeaks) runs in the gate's database
// tests and must pass there.
describe('EZD-2057 the no-price check', () => {
  it('AC-EZD-2057-2 passes a payload whose uuid and timestamp hold 427', () => {
    const payload = {
      offerId: 'c246d1fa-bc60-4279-8427-0b4270427ab1',
      sentPackageId: '4274274a-4270-4427-a427-427042704270',
      choice: 'half_bullnose',
      chosenAt: '2026-12-01T14:27:08.427+00:00',
    };
    expect(priceLeaks(payload)).toEqual([]);
    expect(priceLeaks([payload])).toEqual([]);
  });

  it('AC-EZD-2057-2 fails a payload carrying the price under a new key, in any form', () => {
    const base = { offerId: randomUUID(), choice: 'half_bullnose', chosenAt: '2026-12-01T17:38:00Z' };
    expect(priceLeaks({ ...base, extra: 427.08 })).toEqual(['$.extra']);
    expect(priceLeaks({ ...base, extra: '427.08' })).toEqual(['$.extra']);
    expect(priceLeaks({ ...base, extra: '$427.08' })).toEqual(['$.extra']);
    expect(priceLeaks({ ...base, extra: 427.083 })).toEqual(['$.extra']);
    expect(priceLeaks({ ...base, extra: 42708 })).toEqual(['$.extra']);
    expect(priceLeaks({ ...base, extra: (25 * 205) / 12 })).toEqual(['$.extra']);
    expect(priceLeaks({ ...base, extra: String((25 * 205) / 12) })).toEqual(['$.extra']);
    expect(priceLeaks({ ...base, nested: { deeper: ['427.08'] } })).toEqual(['$.nested.deeper[0]']);
    expect(priceLeaks([{ ...base, priceDeltaTotal: 0 }])).toEqual(['$[0].priceDeltaTotal']);
    expect(priceLeaks({ ...base, lineTotal: null })).toEqual(['$.lineTotal']);
  });
});

describe('EZD-1209 edge choice', () => {
  let tenant = '';
  let other = '';
  let holder: Member;
  let sender: Member;
  let hs: Session;
  let ss: Session;
  let project = '';
  let otherProject = '';
  let piece = '';
  let offerId = '';
  let epoch = 0;
  let quartz = '';
  let release: (() => Promise<void>) | null = null;

  const createProject = async (s: Session, name: string) => {
    const r = await s.serverDb.rpc('create_project', {
      p_name: name,
      p_address: '1 Test St',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    expect(r.error).toBeNull();
    return (r.data as { project_id: string }[])[0]!.project_id;
  };

  const floorOf = async (p: string) =>
    (
      await harnessSql()<{ object_id: string }[]>`
        select object_id from public.model_object where project_id = ${p}::uuid and type = 'floor' limit 1`
    )[0]!.object_id;

  const saveTop = async (baseSeq: number, name: string) => {
    const r = await hs.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: epoch,
      p_changes: [
        {
          id: piece,
          base_seq: baseSeq,
          deleted: false,
          type: 'countertop_piece',
          schema_version: CURRENT_SCHEMA_VERSION,
          data: topData(await floorOf(project), quartz, name),
        },
      ],
    });
    expect(r.error).toBeNull();
    expect((r.data as { status: string }).status).toBe('saved');
  };

  // A client send of the project's current objects (as send_to_client freezes them), with the given offers.
  const clientSend = async (t: string, p: string, offers: unknown[]) => {
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      select ${p}::uuid, ${t}::uuid,
        jsonb_build_object('objects', coalesce(jsonb_agg(jsonb_build_object('id', o.object_id, 'type', o.type,
          'schema_version', o.schema_version, 'data', o.data) order by o.object_id), '[]'::jsonb)),
        1, true,
        (select coalesce(max(version_no), 0) + 1 from public.model_version where project_id = ${p}::uuid), now()
      from public.model_object o where o.project_id = ${p}::uuid and not o.deleted
      returning id`;
    const { token, hash } = newClientToken();
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package
        (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, created_by, shared)
      values (${t}::uuid, ${p}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
        now() + interval '30 days', ${sender.appUserId}::uuid, ${sql.json({ offers } as never)})
      returning id`;
    return { id: row!.id, token };
  };

  const edgeOffer = (opts: { pieceId?: string; offerId?: string } = {}) => ({
    offerId: opts.offerId ?? offerId,
    ...(opts.pieceId === undefined ? {} : { pieceId: opts.pieceId }),
    kind: 'edge_profile',
    label: 'Countertop edge',
    choices: CHOICES,
  });

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    holder = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, holder.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    sender = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, sender.membershipId, ['view_projects', 'send_to_client', 'see_sell_prices']);
    const otherMember = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, otherMember.membershipId, ['view_projects', 'edit_model', 'create_projects']);
    hs = await signIn(holder.email);
    ss = await signIn(sender.email);
    const os = await signIn(otherMember.email);
    const sql = harnessSql();
    [{ id: quartz }] = await sql<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name) values (${tenant}::uuid, 'countertops', 'Quartz')
      returning id`;

    project = await createProject(hs, 'Hendricks kitchen');
    otherProject = await createProject(os, 'Other kitchen');
    const lock = await hs.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-a' });
    expect(lock.error).toBeNull();
    epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);
    piece = randomUUID();
    await saveTop(0, 'Sink wall');

    const lib = await ss.serverDb.rpc('edge_profile_library');
    expect(lib.error).toBeNull();
    const idOf = (key: string) => (lib.data as { id: string; key: string }[]).find((p) => p.key === key)!.id;
    const offer = await ss.serverDb.rpc('save_edge_offer', {
      p_project: project,
      p_piece: piece,
      p_choices: [idOf('eased'), idOf('half_bullnose'), idOf('ogee')],
      p_rates: [0, 25, 40],
    });
    expect(offer.error).toBeNull();
    offerId = (offer.data as { offer: { id: string } }).offer.id;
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

  it('the client page carries the top: material, thickness, overhang, about 17 LF, mini plan, section drawings', async () => {
    const { token } = await clientSend(tenant, project, [edgeOffer({ pieceId: piece })]);
    const offer = (await page(token)).offers[0]!;
    expect(offer.top).toEqual({
      materialName: 'Quartz',
      thicknessCm: '3',
      overhang: '1 1/2',
      exposedLf: 17,
      plan: {
        width: 64,
        height: 16,
        outline: 'M3 12.6 L61 12.6 L61 3 L3 3 Z',
        exposed: 'M61 12.6 L61 3 M61 3 L3 3 M3 3 L3 12.6',
      },
    });
    const [lib] = await harnessSql()<{ svg: Record<string, string> }[]>`
      select jsonb_object_agg(key, section_svg) as svg from public.edge_profile where tenant_id = ${tenant}::uuid`;
    expect(offer.choices.map((c) => [c.key, c.sectionSvg])).toEqual([
      ['eased', lib!.svg.eased],
      ['half_bullnose', lib!.svg.half_bullnose],
      ['ogee', lib!.svg.ogee],
    ]);
    // The seeded half bullnose drawing (20261122160000_edge_profile.sql).
    expect(offer.choices[1]!.sectionSvg).toContain('M0 10 H50 A10 10 0 0 1 60 20 V30 H0 Z');
  });

  it('AC-EZD-1209-1 @smoke Half bullnose chosen while another member holds the lock; the holder’s next save keeps it', async () => {
    const sql = harnessSql();
    const { id, token } = await clientSend(tenant, project, [edgeOffer({ pieceId: piece })]);
    const since = (await sql<{ now: Date }[]>`select clock_timestamp() as now`)[0]!.now;
    const [lockBefore] = await sql<{ holder: string | null }[]>`
      select holder_app_user_id as holder from public.edit_lock where project_id = ${project}::uuid`;
    expect(lockBefore?.holder).toBe(holder.appUserId);
    const [objBefore] = await sql<{ seq: number; data: unknown }[]>`
      select updated_seq as seq, data from public.model_object where object_id = ${piece}::uuid`;

    expect((await choose(token, { offerId, choice: 'half_bullnose' })).status).toBe(200);

    // Written only as the selection row: the model object and the offer row are as they were.
    expect(
      (await sql<{ choice: string }[]>`select choice from public.selection where sent_package_id = ${id}::uuid`).map(
        (r) => r.choice,
      ),
    ).toEqual(['half_bullnose']);
    const [objAfter] = await sql<{ seq: number; data: unknown }[]>`
      select updated_seq as seq, data from public.model_object where object_id = ${piece}::uuid`;
    expect(objAfter).toEqual(objBefore);
    const [offerRow] = await sql<{ status: string }[]>`select status from public.selection_offer where id = ${offerId}::uuid`;
    expect(offerRow?.status).toBe('open');

    // edge_profile.chosen beside selection.option_chosen, both with the total.
    const details = { projectId: project, sentPackageId: id, offerId, kind: 'edge_profile', choice: 'half_bullnose', priceDeltaTotal: 427.08 };
    const events = await sql<{ action: string; details: unknown }[]>`
      select action, details from public.event_log
      where tenant_id = ${tenant}::uuid and object_id = ${id}::uuid order by action`;
    expect(events).toEqual([
      { action: 'edge_profile.chosen', details },
      { action: 'selection.option_chosen', details },
    ]);

    // Pushed on project:<id> with ids only.
    const pushed = await sql<{ payload: Record<string, unknown> }[]>`
      select payload from realtime.messages
      where topic = ${'project:' + project} and event = 'selection.option_chosen' and inserted_at >= ${since}`;
    expect(pushed).toHaveLength(1);
    expect(pushed[0]!.payload).toMatchObject({ offerId, sentPackageId: id, choice: 'half_bullnose' });
    expect(Object.keys(pushed[0]!.payload).sort()).toEqual(
      expect.arrayContaining(['chosenAt', 'choice', 'offerId', 'sentPackageId']),
    );
    // AC-EZD-2057-1: no money-named key and no price value at any depth; random ids and timestamps do not count.
    expect(priceLeaks(pushed[0]!.payload)).toEqual([]);

    // The holder saves the top again under the same lock: the choice stays.
    await saveTop(objBefore!.seq, 'Sink wall run');
    const [saved] = await sql<{ data: { attributes: { name: string; edges: { profileId: string | null }[] } } }[]>`
      select data from public.model_object where object_id = ${piece}::uuid`;
    expect(saved!.data.attributes.name).toBe('Sink wall run');
    expect(saved!.data.attributes.edges.map((e) => e.profileId)).toEqual([null, null, null, null]);
    const read = await listProjectSelections(hs.serverDb, project);
    expect(read?.find((r) => r.offerId === offerId)?.choice).toBe('half_bullnose');
    // AC-EZD-2057-1: the members' read carries no price either, by the same exact check.
    expect(priceLeaks(read)).toEqual([]);
  });

  it('a frozen offer without pieceId finds its top through the live offer', async () => {
    const { token } = await clientSend(tenant, project, [edgeOffer()]);
    expect((await page(token)).offers[0]!.top?.exposedLf).toBe(17);
  });

  it('another company’s send finds neither this company’s offer nor its catalog material', async () => {
    const sql = harnessSql();
    // Another company's top that names this company's catalog item, and its send naming this company's offer id.
    const otherPiece = randomUUID();
    const otherFloor = await floorOf(otherProject);
    await sql`
      insert into public.model_object (object_id, project_id, tenant_id, type, schema_version, data, updated_seq)
      values (${otherPiece}::uuid, ${otherProject}::uuid, ${other}::uuid, 'countertop_piece', ${CURRENT_SCHEMA_VERSION},
        ${sql.json(topData(otherFloor, quartz) as never)}, 1)`;
    const withPiece = await clientSend(other, otherProject, [edgeOffer({ pieceId: otherPiece })]);
    const own = (await page(withPiece.token)).offers[0]!;
    expect(own.top?.exposedLf).toBe(17);
    expect(own.top?.materialName).toBeNull();
    const viaOffer = await clientSend(other, otherProject, [edgeOffer()]);
    expect((await page(viaOffer.token)).offers[0]!.top).toBeUndefined();
  });
});
