// EZD-919 (S12 Controls Comparison table, Mismatch row, Update plan to match, Keep plan, flag to supplier; Decisions 1,
// 6, 9; AC-EZD-919-1, -2; vault/build/assumptions/EZD-919.md Settled rows): the server side of comparing and resolving
// mismatches. Reads go through the member's own client (the markup, order_line and supplier_flag select policies);
// writes go only through save_objects (saveObjects), settle_supplier_tag_update, flag_supplier_mismatch and
// sync_supplier_mismatches (20261205233000_supplier_mismatch.sql), which check the switch, scope and lock again.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { EmailInputError, sendEmail, toSubjectLine } from '../email/send';
import type { SendEmailInput, SendEmailResult } from '../email/types';
import { appOrigin } from '../errors/app-origin';
import { captureToSentry } from '../errors/sentry';
import { getT } from '../messages/get-t';
import { saveObjects } from '../model/model';
import { supplierFileHasEmail } from '../storage/source-files';
import { effectiveValue } from '../../lib/defaults/values';
import { loadTenantDefaults } from '../defaults/defaults';
import { clientLinkPath, newClientToken } from '../sends/token';
import {
  fillerLineOf,
  fillerWidth,
  inchesText as formatInches,
  openMismatches,
  planBoxes,
  type CompareData,
  type OrderLine,
} from '../../lib/supplier/compare';
import {
  boxPlace,
  type PlanBox,
  type SupplierPlan,
  type SupplierTag,
  type TagStatus,
} from '../../lib/supplier/tags';
import { readPlanObjects, readSupplierPlan } from './plan';
import { listSupplierTags } from './supplier-tags';
import { planUpdateFor } from './update-plan';

type Db = SupabaseClient<Database>;

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;
const rpc = (client: Db): Rpc => client.rpc.bind(client) as unknown as Rpc;

const inch = (n: number) => `${formatInches(n)}"`;

// The Defaults "Share link expiry" (S15d:46), as sends.ts reads it for a client send (not imported from there: the
// client send's messages would come with it to the supplier page's API answers).
async function linkExpiryDays(client: Db): Promise<number> {
  const v = effectiveValue('share_link_expiry', await loadTenantDefaults(client));
  if (typeof v !== 'number') throw new Error('share_link_expiry_missing');
  return v;
}

/**
 * The compare data of one supplier file (GET supplier-tags): the project's order lines (report upload order, then line
 * order), each tag's order line, the latest flag of each flagged tag and whether the file has a supplier email. The
 * caller has checked See company costs (order reports are cost files, Q-0323).
 */
export async function readCompareData(client: Db, projectId: string, sourceFileId: string): Promise<CompareData> {
  const [lines, tags, flags, hasEmail] = await Promise.all([
    client
      .from('order_line')
      .select('id, source_file_id, line_no, code, width, face, finish')
      .eq('project_id', projectId)
      .order('source_file_id')
      .order('line_no')
      .limit(5000),
    client
      .from('markup')
      .select('id, order_line_id')
      .eq('project_id', projectId)
      .eq('kind', 'cabinet_tag')
      .eq('source_file_id', sourceFileId)
      .not('order_line_id', 'is', null),
    client
      .from('supplier_flag')
      .select('markup_id, sent_at')
      .eq('project_id', projectId)
      .order('sent_at', { ascending: true }),
    supplierFileHasEmail(client, projectId, sourceFileId),
  ]);
  if (lines.error) throw lines.error;
  if (tags.error) throw tags.error;
  if (flags.error) throw flags.error;
  const tagLines: Record<string, string> = {};
  for (const t of tags.data) if (t.order_line_id !== null) tagLines[t.id] = t.order_line_id;
  const flagged: Record<string, string> = {};
  for (const f of flags.data) flagged[f.markup_id] = f.sent_at;
  return {
    lines: lines.data.map(
      (l): OrderLine => ({
        id: l.id,
        sourceFileId: l.source_file_id,
        lineNo: l.line_no,
        code: l.code,
        width: l.width === null ? null : Number(l.width),
        face: l.face,
        finish: l.finish,
      }),
    ),
    tagLines,
    flags: flagged,
    supplierEmail: hasEmail,
  };
}

/**
 * Opens a review item for each open mismatch of the file and resolves the rest (Settled "Review pill"). Answers the
 * number of open items of the file, or null when the caller may not (no Add markup) or the list was refused.
 */
export async function syncMismatches(
  client: Db,
  projectId: string,
  sourceFileId: string,
  openTagIds: readonly string[],
): Promise<number | null> {
  const { data, error } = await rpc(client)('sync_supplier_mismatches', {
    p_project: projectId,
    p_source_file: sourceFileId,
    p_open: openTagIds,
  });
  if (error) {
    if (error.code === '42501' || error.code === 'P0002' || error.code === '22023') return null;
    throw error;
  }
  return typeof data === 'number' ? data : null;
}

type TagRow = {
  id: string;
  code: string;
  source_file_id: string;
  linked_object_id: string | null;
  order_line_id: string | null;
};

async function readTag(client: Db, projectId: string, tagId: string): Promise<TagRow | null> {
  const { data, error } = await client
    .from('markup')
    .select('id, code, source_file_id, linked_object_id, order_line_id')
    .eq('project_id', projectId)
    .eq('id', tagId)
    .eq('kind', 'cabinet_tag')
    .maybeSingle();
  if (error) throw error;
  if (data === null || data.code === null || data.source_file_id === null) return null;
  return data as TagRow;
}

/** The tag's order line and its filler line (the next line of the same report, when it is a filler). */
async function readTagLines(
  client: Db,
  projectId: string,
  lineId: string,
): Promise<{ line: OrderLine; filler: OrderLine | null } | null> {
  const one = await client
    .from('order_line')
    .select('id, source_file_id, line_no, code, width, face, finish')
    .eq('project_id', projectId)
    .eq('id', lineId)
    .maybeSingle();
  if (one.error) throw one.error;
  if (one.data === null) return null;
  const next = await client
    .from('order_line')
    .select('id, source_file_id, line_no, code, width, face, finish')
    .eq('source_file_id', one.data.source_file_id)
    .eq('line_no', one.data.line_no + 1)
    .maybeSingle();
  if (next.error) throw next.error;
  const of = (l: NonNullable<typeof one.data>): OrderLine => ({
    id: l.id,
    sourceFileId: l.source_file_id,
    lineNo: l.line_no,
    code: l.code,
    width: l.width === null ? null : Number(l.width),
    face: l.face,
    finish: l.finish,
  });
  const line = of(one.data);
  const lines = next.data === null ? [line] : [line, of(next.data)];
  return { line, filler: fillerLineOf(line, lines) };
}

export type UpdateOutcome =
  | { ok: true; status: TagStatus }
  | {
      ok: false;
      code:
        | 'permission_denied'
        | 'not_found'
        | 'no_order_line'
        | 'invalid_line'
        | 'stale_lock_epoch'
        | 'save_conflict';
    };

/**
 * Update plan to match (Settled "Update plan to match"): the tag's linked box takes its order line (and filler line),
 * saved through save_objects under the lock, then the tag's status is settled and its review item resolved.
 */
export async function updatePlanToMatch(
  client: Db,
  input: { projectId: string; tagId: string; lockEpoch: number; appUserId: string },
): Promise<UpdateOutcome> {
  const tag = await readTag(client, input.projectId, input.tagId);
  if (tag === null || tag.linked_object_id === null) return { ok: false, code: 'not_found' };
  if (tag.order_line_id === null) return { ok: false, code: 'no_order_line' };
  const lines = await readTagLines(client, input.projectId, tag.order_line_id);
  if (lines === null) return { ok: false, code: 'no_order_line' };
  const objects = await readPlanObjects(client, input.projectId);
  const run = objects.find(
    (o): o is Extract<(typeof objects)[number], { type: 'cabinet_run' }> =>
      o.type === 'cabinet_run' &&
      [...o.data.attributes.base, ...o.data.attributes.upper].some(
        (id) => id.toLowerCase() === tag.linked_object_id!.toLowerCase(),
      ),
  );
  // The box, its run and the run's members (the filler after the box is saved at its own seq when it is updated in
  // place).
  const ids = [
    tag.linked_object_id,
    ...(run === undefined ? [] : [run.id, ...run.data.attributes.base, ...run.data.attributes.upper]),
  ];
  const seqRead = await client
    .from('model_object')
    .select('object_id, updated_seq')
    .eq('project_id', input.projectId)
    .in('object_id', ids);
  if (seqRead.error) throw seqRead.error;
  const seqs = new Map(seqRead.data.map((r) => [r.object_id.toLowerCase(), r.updated_seq]));
  const built = planUpdateFor({
    objects,
    seqs,
    boxId: tag.linked_object_id,
    line: lines.line,
    filler: lines.filler,
    newId: randomUUID,
  });
  if (!built.ok) return { ok: false, code: built.code === 'box_not_found' ? 'not_found' : 'invalid_line' };
  const saved = await saveObjects(
    client,
    input.projectId,
    { lockEpoch: input.lockEpoch, changes: built.update.changes },
    input.appUserId,
  );
  if (!saved.ok) {
    if (saved.code === 'permission_denied') return { ok: false, code: 'permission_denied' };
    if (saved.code === 'project_not_found') return { ok: false, code: 'not_found' };
    if (saved.code === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
    if (saved.code === 'save_conflict') return { ok: false, code: 'save_conflict' };
    return { ok: false, code: 'invalid_line' };
  }
  const { data, error } = await rpc(client)('settle_supplier_tag_update', {
    p_project: input.projectId,
    p_tag: input.tagId,
    p_lock_epoch: input.lockEpoch,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'not_found' };
    throw error;
  }
  const r = data as { status?: string; tag_status?: string };
  if (r.status === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
  if (r.status !== 'ok') throw new Error('settle_supplier_tag_update_unexpected_result');
  return { ok: true, status: r.tag_status as TagStatus };
}

/** "Back wall run · box 3 · SB36 · 36" × 24" × 34 1/2"" for the note, or the code alone for a tag with no box. */
function boxText(plan: SupplierPlan, box: PlanBox | null, code: string): string {
  if (box === null) return code;
  const place = boxPlace(plan, box.id);
  const size = [box.width, box.depth, box.height ?? null].filter((n): n is number => n !== null).map(inch);
  return [place === null ? null : `${place.run} · box ${place.n}`, box.code, size.join(' × ')]
    .filter((s): s is string => s !== null && s !== '')
    .join(' · ');
}

/** "B18 · 18" + F3 · 3"" for the note's order line. */
function lineText(line: OrderLine, filler: OrderLine | null): string {
  const one = (l: OrderLine, w: number | null) => (w === null ? l.code : `${l.code} · ${inch(w)}`);
  const parts = [one(line, line.width)];
  if (filler !== null) parts.push(one(filler, fillerWidth(filler)));
  return parts.join(' + ');
}

/**
 * The note sent to the supplier (Settled "Keep plan, flag to supplier", "Field measure"): the plan box, the report line
 * and the wall length (the host wall's end-to-end length in the model, labelled as measured). Lines without a value
 * are left out. At most 1000 characters (sent_package.note).
 */
export function supplierNote(input: {
  plan: SupplierPlan;
  box: PlanBox | null;
  tagCode: string;
  line: OrderLine | null;
  filler: OrderLine | null;
  wallLength: number | null;
}): string {
  const t = getT('office', 'en');
  const out = [t('office.supplier.flag.note_plan', { box: boxText(input.plan, input.box, input.tagCode) })];
  if (input.line !== null) {
    out.push(
      t('office.supplier.flag.note_line', { n: input.line.lineNo, line: lineText(input.line, input.filler) }),
    );
  }
  if (input.wallLength !== null) out.push(t('office.supplier.flag.note_wall', { length: inch(input.wallLength) }));
  return out.join('\n').slice(0, 1000);
}

export type FlagOutcome =
  | { ok: true; flaggedAt: string; link: string; emailSent: boolean; sentPackageId: string; tenantId: string }
  | { ok: false; code: 'permission_denied' | 'not_found' | 'no_supplier_email' | 'invalid_input' };

/**
 * Keep plan, flag to supplier (Decisions 1, 6, 9; Settled "Keep plan, flag to supplier", "Copy link"): writes the
 * supplier sent_package and the flag, then emails the note to the supplier contact with the sender's copy (Q-0701).
 * The row exists before the email, so the link always resolves; a failed email keeps email_sent_at null and the
 * caller still gets the link (Copy link). The token leaves here only in the result and the email.
 */
export async function flagToSupplier(
  client: Db,
  input: { projectId: string; tagId: string; plan: SupplierPlan },
  deps: {
    send?: (input: SendEmailInput) => Promise<SendEmailResult>;
    env?: Record<string, string | undefined>;
  } = {},
): Promise<FlagOutcome> {
  const env = deps.env ?? process.env;
  const send = deps.send ?? ((i: SendEmailInput) => sendEmail(i, { env }));
  const tag = await readTag(client, input.projectId, input.tagId);
  if (tag === null) return { ok: false, code: 'not_found' };
  const lines = tag.order_line_id === null ? null : await readTagLines(client, input.projectId, tag.order_line_id);
  let box: PlanBox | null = null;
  let wallLength: number | null = null;
  if (tag.linked_object_id !== null) {
    const key = tag.linked_object_id.toLowerCase();
    for (const run of input.plan.runs) {
      const hit = run.boxes.find((b) => b.id.toLowerCase() === key);
      if (hit === undefined) continue;
      box = hit;
      wallLength = run.wall === null ? null : run.wall.to - run.wall.from;
    }
  }
  const note = supplierNote({
    plan: input.plan,
    box,
    tagCode: tag.code,
    line: lines?.line ?? null,
    filler: lines?.filler ?? null,
    wallLength,
  });
  const { token, hash } = newClientToken();
  const days = await linkExpiryDays(client);
  const { data, error } = await rpc(client)('flag_supplier_mismatch', {
    p_project: input.projectId,
    p_tag: input.tagId,
    p_token_hash: hash,
    p_note: note,
    p_expiry_days: days,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'not_found' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const row = data as {
    status: string;
    tenant_id: string;
    sent_package_id: string;
    sent_at: string;
    project_name: string;
    supplier: { name: string | null; email: string };
    company: { name: string; reply_to: string | null };
    sender_email: string | null;
  };
  if (row.status === 'no_supplier_email') return { ok: false, code: 'no_supplier_email' };
  if (row.status !== 'ok') throw new Error('flag_supplier_mismatch_unexpected_result');
  const link = appOrigin(env) + clientLinkPath(token);

  const t = getT('office', 'en');
  let emailSent = false;
  try {
    const result = await send({
      to: row.supplier.email,
      // Q-0701: the sender gets a copy to forward.
      sentBy: row.sender_email ? { email: row.sender_email } : null,
      subject: toSubjectLine(t('office.supplier.flag.email_subject', { project: row.project_name })),
      paragraphs: note.split('\n'),
      link: { url: link, label: t('office.supplier.flag.email_link') },
      company: { name: row.company.name, replyTo: row.company.reply_to },
      lang: 'en',
      idempotencyKey: 'sent_package:' + row.sent_package_id,
    });
    emailSent = result.status === 'sent';
  } catch (e) {
    if (!(e instanceof EmailInputError)) throw e;
  }
  if (emailSent) {
    const mark = await rpc(client)('mark_supplier_flag_emailed', { p_sent_package: row.sent_package_id });
    if (mark.error) {
      captureToSentry(new Error('sent_package_mark_failed'), { source: 'function', location: 'supplier.flag' });
    }
  }
  return {
    ok: true,
    flaggedAt: row.sent_at,
    link,
    emailSent,
    sentPackageId: row.sent_package_id,
    tenantId: row.tenant_id,
  };
}

/**
 * The recompute of Settled "Review pill": on screen open and after each tag, link or update, the file's open
 * mismatches (lib/supplier/compare openMismatches over the tags, their order lines and the plan) become its open
 * supplier_mismatch review items. Answers the open count, or null when the caller may not write them.
 */
export async function recomputeMismatches(
  client: Db,
  projectId: string,
  sourceFileId: string,
  known?: { tags: SupplierTag[]; data: CompareData; plan: SupplierPlan },
): Promise<number | null> {
  const [tags, data, plan] =
    known === undefined
      ? await Promise.all([
          listSupplierTags(client, projectId, sourceFileId),
          readCompareData(client, projectId, sourceFileId),
          readSupplierPlan(client, projectId),
        ])
      : [known.tags, known.data, known.plan];
  const open = openMismatches(tags, data, planBoxes(plan)).map((m) => m.tag.id);
  return syncMismatches(client, projectId, sourceFileId, open);
}
