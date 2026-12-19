import { z } from 'zod';
import type { NotificationKind, NotificationParams } from './kinds';

const noParams = z.strictObject({});

export const NOTIFICATION_PARAM_SCHEMAS: Record<NotificationKind, z.ZodType<NotificationParams>> = {
  client_response: z.union([
    z.strictObject({
      action: z.enum(['approved', 'commented']),
      version: z.string().min(1).max(40),
    }),
    // EZD-1208 (assumptions EZD-1208 "Events and notification"): the client chose an item; `item` is the offer label.
    z.strictObject({
      action: z.literal('chose'),
      version: z.string().min(1).max(40),
      item: z.string().min(1).max(100),
    }),
  ]),
  field_conflict: noParams,
  field_measurements_received: noParams,
  render_finished: noParams,
  edit_request: z.strictObject({ name: z.string().min(1).max(100) }),
  // EZD-299a Build step 15 (vault/plans/EZD-299a.md Decided D-Fit; Q-0627).
  sync_conflict: z.strictObject({
    count: z.string().regex(/^[1-9][0-9]{0,3}$/),
    names: z.string().min(1).max(4096),
    more: z.string().regex(/^(0|[1-9][0-9]{0,3})$/),
  }),
  cleanup_due: noParams,
  render_allowance_refilled: noParams,
  field_pack_issued: noParams,
  // EZD-1413: the measured object as the office names it and the office's note (decide_field_measurement).
  field_measurement_rejected: z.strictObject({
    object: z.string().min(1).max(100),
    note: z.string().min(1).max(1000),
  }),
  // EZD-1714: the share of the month's render credits used (render_credit_record).
  render_credits_used: z.strictObject({ percent: z.enum(['80', '100']) }),
  // EZD-2182: Import ready to review carries no params (the link names the import).
  import_ready: noParams,
};
