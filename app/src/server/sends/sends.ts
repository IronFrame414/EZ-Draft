// EZD-111 (vault/plans/EZD-111.md P111 S2-S5; Decided D-Order, D-Email, D-Email throw, D-Mark failure, D-Expiry;
// Q-0700; Q-0701; 03b rule 11): a send to the project's client. Every write goes through the member's session
// client to send_to_client, which checks Send to client and project scope again and reads the recipient itself.
// The row and its checkpoint exist before the email, so the emailed link always resolves; a failed email keeps
// email_sent_at null and the caller still gets the link (Copy link). The token and the link leave here only in
// the result and the email; nothing in this file logs.
import type { SupabaseClient } from '@supabase/supabase-js';
import { effectiveValue } from '../../lib/defaults/values';
import type { ClientSend, SendHolder, SendRecipient, SendSet } from '../../lib/sends/sends';
import { loadTenantDefaults } from '../defaults/defaults';
import { requestIp } from '../events/event-log';
import type { Database, Json } from '../db/database.types';
import { EmailInputError, sendEmail, toSubjectLine } from '../email/send';
import type { SendEmailInput, SendEmailResult } from '../email/types';
import { appOrigin } from '../errors/app-origin';
import { captureToSentry } from '../errors/sentry';
import { getT } from '../messages/get-t';
import { readObject, uploadObject } from '../storage/objects';
import { freezeShared, type ComposerTicks } from './composer';
import { clientLinkPath, newClientToken } from './token';

export type ReadRecipientResult =
  | { ok: true; recipient: SendRecipient | null }
  | { ok: false; code: 'project_not_found' };

// The project's client as the member's session sees it (RLS: project scope, own company).
export async function readSendRecipient(
  client: SupabaseClient<Database>,
  projectId: string,
): Promise<ReadRecipientResult> {
  const project = await client.from('project').select('customer_id').eq('id', projectId).maybeSingle();
  if (project.error) throw project.error;
  if (project.data === null) return { ok: false, code: 'project_not_found' };
  const customerId = project.data.customer_id;
  if (customerId === null) return { ok: true, recipient: null };
  const customer = await client
    .from('customer')
    .select('name, email')
    .eq('id', customerId)
    .maybeSingle();
  if (customer.error) throw customer.error;
  if (customer.data === null) return { ok: true, recipient: null };
  return { ok: true, recipient: { name: customer.data.name, email: customer.data.email } };
}

// The Defaults "Share link expiry" (S15d:46): the company's stored value, else the registry default (30 days).
export async function shareLinkExpiryDays(client: SupabaseClient<Database>): Promise<number> {
  const v = effectiveValue('share_link_expiry', await loadTenantDefaults(client));
  if (typeof v !== 'number') throw new Error('share_link_expiry_missing');
  return v;
}

export type ClientSendOutcome =
  | { ok: true; send: ClientSend }
  | { ok: false; code: 'permission_denied' | 'project_not_found' | 'no_client' | 'invalid_input' };

type SendRow = {
  sent_package_id: string;
  model_version_id: string;
  version_no: number;
  // EZD-719: the Rev the send was numbered after Rev 0, null before.
  rev_no: number | null;
  expires_at: string;
  project_name: string;
  recipient: SendRecipient;
  company: { name: string; reply_to: string | null };
  sender_email: string | null;
  holder: { name: string; saved_at: string | null } | null;
  // EZD-1206: the option groups as frozen (empty without any), and the send's company and sender for their events.
  option_groups?: FrozenOptionGroup[];
  tenant_id?: string;
  sender_id?: string;
};

type FrozenOptionGroup = {
  groupId: string;
  uploadId: string;
  options: { optionId: string; label: 'A' | 'B' | 'C'; snapshot: { full: string; thumb: string } }[];
};

type OptionEmit = (
  name: 'design_option.updated',
  payload: { optionId: string; groupId: string; label: 'A' | 'B' | 'C'; status: 'sent' },
  ctx: { tenantId: string; projectId: string; actorId: string | null },
) => Promise<unknown>;

// EZD-1206 (Settled "Option status Sent with no lock and a frozen version"; assumptions EZD-1206 Open "design_option
// .updated after the commit"): design_option.updated, status sent, for each option sent. A sink event (the objects
// route emits it too), so it is emitted here after the send committed, not written by send_to_client. A failed emit is
// reported; the send stands. The events module loads here only: the client page imports this file.
async function optionsSentEvents(row: SendRow, projectId: string, given?: OptionEmit) {
  const groups = row.option_groups ?? [];
  if (groups.length === 0 || !row.tenant_id) return;
  const emit: OptionEmit = given ?? (await import('../events')).emit;
  for (const g of groups) {
    for (const o of g.options) {
      try {
        await emit(
          'design_option.updated',
          { optionId: o.optionId, groupId: g.groupId, label: o.label, status: 'sent' },
          { tenantId: row.tenant_id, projectId, actorId: row.sender_id ?? null },
        );
      } catch {
        captureToSentry(new Error('design_option_event_failed'), { source: 'function', location: 'sends.option_events' });
      }
    }
  }
}

// EZD-1206 (assumptions EZD-1206 Settled "The 3D layout snapshot per option"): each sent option's two snapshots are
// copied from the upload (media/<tenant>/<project>/option-snapshots/<upload>/<L>-1600.jpg, -400.jpg) into the send's
// folder (exports/.../sent/<sent_package>/option-<L>-1600.jpg, -400.jpg) under the member's session, before the
// email, so the emailed link finds them. A copy that fails is reported; the send stands (the page then shows the
// option with no picture).
async function copyOptionSnapshots(client: SupabaseClient<Database>, projectId: string, groups: FrozenOptionGroup[]) {
  const copies: { from: string; to: string }[] = [];
  for (const g of groups) {
    for (const o of g.options) {
      const tenant = o.snapshot.full.split('/')[0];
      const dir = `${tenant}/${projectId}/option-snapshots/${g.uploadId}/${o.label}`;
      copies.push({ from: `${dir}-1600.jpg`, to: o.snapshot.full }, { from: `${dir}-400.jpg`, to: o.snapshot.thumb });
    }
  }
  const results = await Promise.allSettled(
    copies.map(async (c) => {
      const bytes = await readObject(client, { bucket: 'media', path: c.from });
      if (bytes === null) throw new Error('option_snapshot_missing');
      await uploadObject(client, { bucket: 'exports', path: c.to }, bytes, 'image/jpeg');
    }),
  );
  if (results.some((r) => r.status === 'rejected')) {
    captureToSentry(new Error('option_snapshot_copy_failed'), { source: 'function', location: 'sends.option_snapshots' });
  }
}

export async function sendToClient(
  client: SupabaseClient<Database>,
  // EZD-719: set is the Sheets screen's chosen set (sent_package.sheet_set_kind, sheet_set_id); null elsewhere.
  // EZD-1215: ticks are the composer's ticked renders, sheets and offers; the server freezes them into
  // sent_package.shared (composer.ts). Absent (a caller without the composer), the send shares nothing more.
  input: { projectId: string; note: string | null; set?: SendSet | null; ticks?: ComposerTicks | null },
  deps: {
    send?: (input: SendEmailInput) => Promise<SendEmailResult>;
    env?: Record<string, string | undefined>;
    requestIp?: () => Promise<string | null>;
    // EZD-2032: the job runner start after the client sheet images job is queued (tests pass a no-op).
    kick?: () => void;
    // EZD-1206: what sends design_option.updated: the app's emitter by default; tests pass one writing through their session.
    emit?: OptionEmit;
  } = {},
): Promise<ClientSendOutcome> {
  const env = deps.env ?? process.env;
  const send = deps.send ?? ((i: SendEmailInput) => sendEmail(i, { env }));
  const trimmed = input.note === null ? '' : input.note.trim();
  const note = trimmed === '' ? null : trimmed;
  // EZD-1215: no sheet ticked means no set goes with the send (no Plans tab, no sheet images job).
  let set: SendSet | null = input.set ?? null;
  let shared: unknown = null;
  if (input.ticks) {
    const frozen = await freezeShared(client, input.projectId, set, input.ticks);
    if (!frozen.ok) return { ok: false, code: frozen.code };
    shared = frozen.shared;
    set = frozen.set;
  }
  const { token, hash } = newClientToken();
  const days = await shareLinkExpiryDays(client);

  const { data, error } = await client.rpc('send_to_client', {
    p_project: input.projectId,
    p_token_hash: hash,
    // The generated type has no null for a text argument; the function takes null for "no note".
    p_note: note as string,
    p_expiry_days: days,
    // EZD-121: the event_log version.sent row's address; null outside a request (the argument types say inet).
    p_ip: (await (deps.requestIp ?? requestIp)()) as string,
    ...(set ? { p_sheet_set_kind: set.kind, p_sheet_set_id: set.id ?? undefined } : {}),
    ...(shared === null ? {} : { p_shared: shared as Json }),
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'project_not_found' };
    if (error.code === 'P0001' && error.message === 'no_client') return { ok: false, code: 'no_client' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const row = data as unknown as SendRow;
  const link = appOrigin(env) + clientLinkPath(token);

  // EZD-3135a: every client send freezes the surfaces of its version that hold a selection, before the email. The
  // send is already made, so a failure is reported and the send still succeeds (the page then lists no surface).
  try {
    // Loaded here, as the job queue below: the client page imports this file, and the model code stays out of it.
    const { freezeSendSurfaces } = await import('./surfaces');
    await freezeSendSurfaces(client, {
      projectId: input.projectId,
      sentPackageId: row.sent_package_id,
      modelVersionId: row.model_version_id,
    });
  } catch {
    captureToSentry(new Error('send_surfaces_freeze_failed'), { source: 'function', location: 'sends.surfaces' });
  }

  if (Array.isArray(row.option_groups) && row.option_groups.length > 0) {
    await copyOptionSnapshots(client, input.projectId, row.option_groups);
    await optionsSentEvents(row, input.projectId, deps.emit);
  }

  // EZD-2032 (AC-EZD-2032-1): a send of a sheet set queues the client sheet images job for the Plans tab. The send is
  // already made, so a failed queue is reported and the send still succeeds; the page then has no Plans tab
  // (vault/build/assumptions/EZD-2032.md).
  if (set) {
    try {
      // Loaded here, not at the top: share-links.ts (and so the client page) imports this file, and the job registry
      // (PDF and image code) must not come with it.
      const { enqueueJob } = await import('../jobs/enqueue');
      await enqueueJob(
        client,
        { kind: 'client_sheet_images', projectId: input.projectId, payload: { sentPackageId: row.sent_package_id } },
        deps.kick ? { kick: deps.kick } : {},
      );
    } catch {
      captureToSentry(new Error('client_sheet_images_enqueue_failed'), {
        source: 'function',
        location: 'sends.sheet_images',
      });
    }
  }

  const t = getT('office', 'en');
  const company = row.company.name;
  const project = row.project_name;
  const paragraphs = [
    t('office.send.email_greeting', { client: row.recipient.name }),
    t('office.send.email_body', { company, project }),
  ];
  if (note !== null) paragraphs.push(note);
  let emailSent = false;
  try {
    const result = await send({
      to: row.recipient.email,
      // Q-0701 (07; EZD-389): the sender gets a copy to forward.
      sentBy: row.sender_email ? { email: row.sender_email } : null,
      subject: toSubjectLine(t('office.send.email_subject', { company, project })),
      paragraphs,
      link: { url: link, label: t('office.send.email_link') },
      company: { name: company, replyTo: row.company.reply_to },
      lang: 'en',
      idempotencyKey: 'sent_package:' + row.sent_package_id,
    });
    emailSent = result.status === 'sent';
  } catch (e) {
    if (!(e instanceof EmailInputError)) throw e;
  }

  if (emailSent) {
    const mark = await client.rpc('mark_sent_package_emailed', {
      p_sent_package: row.sent_package_id,
    });
    if (mark.error) {
      captureToSentry(new Error('sent_package_mark_failed'), {
        source: 'function',
        location: 'sends.mark',
      });
    }
  }

  const holder: SendHolder | null =
    row.holder === null ? null : { name: row.holder.name, savedAt: row.holder.saved_at };
  return {
    ok: true,
    send: {
      id: row.sent_package_id,
      modelVersionId: row.model_version_id,
      versionNo: row.version_no,
      revNo: row.rev_no ?? null,
      link,
      emailSent,
      recipient: row.recipient,
      holder,
      expiresAt: row.expires_at,
    },
  };
}
