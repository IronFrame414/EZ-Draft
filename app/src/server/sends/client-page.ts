// EZD-1202 (S18 Layout, States; AC-EZD-1202-1; Q-0700 03 row; 03b rule 11; vault/build/assumptions/EZD-1202.md
// Settled "Where the page and its data come from"): the signed-out client page's data. Two independent reads start
// together (CLAUDE.md rule 11): resolve_share_link for the status (expired with the company name, unavailable, not
// found; `view` records share_link.viewed on the page open) and client_page for the fixed field list. Only the
// fields of ClientPageView leave here: no money table is read and no cost field exists to send. The token never
// leaves here and nothing in this file logs.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  toClientApproval,
  toClientOffers,
  toClientSelections,
  toClientSheetNumbers,
  type ClientOffer,
  type ClientPageResult,
  type ClientPageView,
} from '../../components/client/client-page-model';
import { clientEdgeTop } from '../countertops/client-edge-top';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { resolveShareLink } from '../share-links/share-links';
import { hashClientToken, isClientToken } from './token';

type Db = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

type Row = {
  company: string;
  company_phone: string;
  company_email: string;
  project_name: string;
  project_type: string;
  version_no: number | null;
  rev_no: number | null;
  sent_at: string;
  expires_at: string;
  shares_sheets: boolean;
  reminder_lead: number;
  // EZD-1208: the send's frozen offers, the client's choice per offer id, and whether the send is approved.
  offers?: unknown;
  selections?: unknown;
  selections_locked?: boolean;
  // EZD-1209: per frozen edge offer, its top's data in the sent model, the material name and the section drawings.
  edge_tops?: unknown;
  // EZD-1215: the ticked sheet numbers in set order, null without a list.
  sheets?: unknown;
  // EZD-1211: this send's approval record, and the newest approval of an earlier client send of the project.
  approval?: unknown;
  earlier_approved_at?: unknown;
};

type EdgeTopRow = { offerId?: unknown; piece?: unknown; material?: unknown; sections?: unknown };

// EZD-1209 (assumptions EZD-1209 Settled "Cross-section, material line and mini plan"): each edge offer gains its
// top (material line, overhang, exposed LF, mini plan) and each edge choice its section drawing. Only those fields
// are added; a top the sent model does not hold leaves the offer as it was.
function withEdgeTops(offers: ClientOffer[], raw: unknown): ClientOffer[] {
  if (!Array.isArray(raw)) return offers;
  const rows = new Map<string, EdgeTopRow>();
  for (const r of raw as unknown[]) {
    if (r !== null && typeof r === 'object' && typeof (r as EdgeTopRow).offerId === 'string') {
      rows.set(((r as EdgeTopRow).offerId as string).toLowerCase(), r as EdgeTopRow);
    }
  }
  return offers.map((o) => {
    const row = o.kind === 'edge_profile' ? rows.get(o.offerId.toLowerCase()) : undefined;
    if (row === undefined) return o;
    const top = clientEdgeTop(row.piece, typeof row.material === 'string' ? row.material : null);
    const sections =
      row.sections !== null && typeof row.sections === 'object' ? (row.sections as Record<string, unknown>) : {};
    const choices = o.choices.map((c) => {
      const svg = sections[c.key];
      return typeof svg === 'string' && svg.length > 0 ? { ...c, sectionSvg: svg } : c;
    });
    return top === null ? { ...o, choices } : { ...o, choices, top };
  });
}

function toView(row: Row): ClientPageView {
  const sheets = toClientSheetNumbers(row.sheets);
  const approval = toClientApproval(row.approval);
  return {
    ...(sheets === null ? {} : { sheets }),
    ...(approval === null ? {} : { approval }),
    ...(typeof row.earlier_approved_at === 'string' ? { earlierApprovedAt: row.earlier_approved_at } : {}),
    company: row.company,
    contact: { phone: row.company_phone, email: row.company_email },
    project: { name: row.project_name, type: row.project_type },
    version:
      typeof row.rev_no === 'number'
        ? { kind: 'rev', no: row.rev_no, sentAt: row.sent_at }
        : { kind: 'version', no: row.version_no ?? 0, sentAt: row.sent_at },
    expiresAt: row.expires_at,
    reminderLeadDays: row.reminder_lead,
    sharesSheets: row.shares_sheets === true,
    offers: withEdgeTops(toClientOffers(row.offers), row.edge_tops),
    selections: toClientSelections(row.selections),
    selectionsLocked: row.selections_locked === true,
  };
}

export async function loadClientPage(
  token: unknown,
  opts: { view?: boolean; client?: Db } = {},
): Promise<ClientPageResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const [status, page] = await Promise.all([
    resolveShareLink(token, { view: opts.view ?? false, client: db }),
    db.rpc('client_page', { p_token_hash: hashClientToken(token) }),
  ]);
  if (page.error) throw page.error;
  if (status.status === 'expired') return { status: 'expired', company: status.company };
  if (status.status !== 'active') return { status: status.status };
  const row = page.data as Row | null;
  // The link turned off between the two reads.
  if (row === null || typeof row !== 'object') return { status: 'not_found' };
  return { status: 'active', page: toView(row) };
}
