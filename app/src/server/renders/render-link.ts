// EZD-1213 (S08b Send image "Emails the image to the client", Copy link "Copies a link to the image", both "Send to
// client. Only for client-ready renders"; S08b Events "render.sent (new) on Send image"; Q-0700; Q-0701; vault/build/
// assumptions/EZD-1213.md Settled rows): a client link to one client-ready render.
// create_render_link (20261210060000_render_link.sql) checks Send to client, scope and the render's state again, and
// with email refuses a project with no client email before anything is written. Then the labelled image (the full file
// with the S08b label, EZD-1116's compositor) is written once beside the render, before any email, so the link always
// finds it. Send image emails the link to the client with a copy to the sender; Copy link only answers it. Each press
// is a new token. render.sent is written last; a failed emit is reported and the link stands. The token and the link
// leave here only in the result and the email; nothing in this file logs.
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { EmailInputError, sendEmail, toSubjectLine } from '../email/send';
import type { SendEmailInput, SendEmailResult } from '../email/types';
import { appOrigin } from '../errors/app-origin';
import { captureToSentry } from '../errors/sentry';
import { getT } from '../messages/get-t';
import { clientLinkPath, newClientToken } from '../sends/token';
import { readObject, statObject, uploadObject } from '../storage/objects';
import { burnLabel } from './download';
import { RENDERS_BUCKET } from './paths';

type Db = SupabaseClient<Database>;

export type RenderLinkFailure =
  | 'permission_denied'
  | 'project_not_found'
  | 'render_not_found'
  | 'render_not_client_ready'
  | 'no_client'
  | 'invalid_input';

export type RenderLinkResult = {
  link: string;
  /** Send image only: whether the email went. Copy link: false. */
  emailSent: boolean;
  /** Send image only: the client's name for "Sent to {client}.". */
  recipientName: string | null;
  expiresAt: string;
};

export type RenderLinkOutcome =
  { ok: true; result: RenderLinkResult } | { ok: false; code: RenderLinkFailure };

type Row = {
  render_link_id: string;
  tenant_id: string;
  sender_id: string;
  expires_at: string;
  output_path: string;
  labelled_path: string;
  project_name: string;
  recipient: { name: string; email: string } | null;
  company: { name: string; reply_to: string | null };
  sender_email: string | null;
};

export type RenderSentEmit = (
  name: 'render.sent',
  payload: { renderId: string; shareLinkId: string; emailed: boolean },
  ctx: { tenantId: string; projectId: string; actorId: string | null },
) => Promise<unknown>;

const CONTENT_TYPE: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  webp: 'image/webp',
};

/** The labelled image beside the render, written once under the member's session (the storage policy allows only
 * a client-ready render's labelled path, for a member with Send to client). A second writer racing this one is fine:
 * the file is then there. */
export async function ensureLabelledImage(
  client: Db,
  outputPath: string,
  labelledPath: string,
): Promise<void> {
  const target = { bucket: RENDERS_BUCKET, path: labelledPath } as const;
  if ((await statObject(client, target)) !== null) return;
  const full = await readObject(client, { bucket: RENDERS_BUCKET, path: outputPath });
  if (full === null) throw new Error('render_full_missing');
  const image = await burnLabel(full);
  const ext = labelledPath.slice(labelledPath.lastIndexOf('.') + 1);
  try {
    await uploadObject(client, target, image.bytes, CONTENT_TYPE[ext] ?? image.contentType);
  } catch (e) {
    if ((await statObject(client, target)) !== null) return;
    throw e;
  }
}

export async function createRenderLink(
  client: Db,
  input: { projectId: string; renderId: string; email: boolean },
  deps: {
    send?: (input: SendEmailInput) => Promise<SendEmailResult>;
    env?: Record<string, string | undefined>;
    emit?: RenderSentEmit;
  } = {},
): Promise<RenderLinkOutcome> {
  const env = deps.env ?? process.env;
  const send = deps.send ?? ((i: SendEmailInput) => sendEmail(i, { env }));
  const { token, hash } = newClientToken();

  const { data, error } = await client.rpc('create_render_link', {
    p_project: input.projectId,
    p_render: input.renderId,
    p_token_hash: hash,
    p_email: input.email,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002')
      return {
        ok: false,
        code: error.message === 'render_not_found' ? 'render_not_found' : 'project_not_found',
      };
    if (error.code === 'P0001' && error.message === 'no_client')
      return { ok: false, code: 'no_client' };
    if (error.code === 'P0001' && error.message === 'render_not_client_ready')
      return { ok: false, code: 'render_not_client_ready' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const row = data as unknown as Row;
  await ensureLabelledImage(client, row.output_path, row.labelled_path);
  const link = appOrigin(env) + clientLinkPath(token);

  let emailSent = false;
  if (input.email && row.recipient !== null) {
    const t = getT('office', 'en');
    const company = row.company.name;
    const project = row.project_name;
    try {
      const result = await send({
        to: row.recipient.email,
        // Q-0701 (07; EZD-389): the sender gets a copy to forward.
        sentBy: row.sender_email ? { email: row.sender_email } : null,
        subject: toSubjectLine(t('office.render_view.send.email_subject', { company, project })),
        paragraphs: [t('office.render_view.send.email_body', { company, project })],
        link: { url: link, label: t('office.render_view.send.email_link') },
        company: { name: company, replyTo: row.company.reply_to },
        lang: 'en',
        idempotencyKey: 'render_link:' + row.render_link_id,
      });
      emailSent = result.status === 'sent';
    } catch (e) {
      if (!(e instanceof EmailInputError)) throw e;
    }
  }

  try {
    const emit: RenderSentEmit = deps.emit ?? (await import('../events')).emit;
    await emit(
      'render.sent',
      { renderId: input.renderId, shareLinkId: row.render_link_id, emailed: emailSent },
      { tenantId: row.tenant_id, projectId: input.projectId, actorId: row.sender_id },
    );
  } catch {
    captureToSentry(new Error('render_sent_emit_failed'), {
      source: 'function',
      location: 'render_link.emit',
    });
  }

  return {
    ok: true,
    result: {
      link,
      emailSent,
      recipientName: input.email ? (row.recipient?.name ?? null) : null,
      expiresAt: row.expires_at,
    },
  };
}
