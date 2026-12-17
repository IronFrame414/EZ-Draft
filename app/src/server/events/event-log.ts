// EZD-109 (vault/plans/EZD-109.md Build step 5; Q-0695 decisions 03 row 33; Q-0735 (a)): the event log rule for
// every registered event and the default sink that writes the `sink` ones. Permission, role, membership,
// scope and invite changes are `transaction`: their definer function writes the row inside the change's own
// transaction (supabase/migrations/*event_log*.sql), so the sink skips them. Every other event is written
// here after the action has committed, through public.log_event under the signed-in person's session; a
// failed write is reported and never thrown, so the action stands.
import type { SupabaseClient } from '@supabase/supabase-js';
import { headers } from 'next/headers';
import { isIPv4, isIPv6 } from 'node:net';
import { createSessionClient } from '../auth/supabase-server';
import type { Database, Json } from '../db/database.types';
import { reportError } from '../errors/report';
import type { EventName } from '../../lib/events/registry';
import type { EmittedEvent, EventSink } from './emit';

export type EventLogMode = 'sink' | 'transaction' | 'none';

export type EventObjectType =
  | 'tenant'
  | 'project'
  | 'customer'
  | 'model_object'
  | 'app_user'
  | 'membership'
  | 'role'
  | 'library_item'
  | 'submittal_profile';

export type EventLogObject = { type: EventObjectType; id: string };

export type EventLogRule<N extends EventName> =
  | {
      mode: 'sink';
      object: (event: EmittedEvent<N>) => EventLogObject;
      // EZD-1214: a sink event that one definer function also writes in its own transaction, for an actor with no
      // session (the signed-out client's approval). That path never emits, so no change is written twice.
      sql?: true;
    }
  | { mode: 'transaction' }
  | { mode: 'none' };

export type EventLogRules = { readonly [N in EventName]: EventLogRule<N> };

// The same text as the event_log.action check (20261113140000_create_event_log.sql).
export const EVENT_ACTION_PATTERN = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
export const EVENT_ACTION_MAX = 64;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function projectOrTenant(event: EmittedEvent<EventName>): EventLogObject {
  return event.projectId !== null
    ? { type: 'project', id: event.projectId }
    : { type: 'tenant', id: event.tenantId };
}

const SINK = { mode: 'sink', object: projectOrTenant } as const;
const TRANSACTION = { mode: 'transaction' } as const;

// One entry per EVENTS key, in EVENTS order. A new event fails typecheck until it has one; the ticket that
// narrows an event's payload sets its object.
export const EVENT_LOG: EventLogRules = {
  // EZD-717: public.issue_permit_set writes the row in the issue's own transaction.
  'plan_set.issued': TRANSACTION,
  // EZD-1211: public.approve_selection_set writes the row in the approval's own transaction.
  'selection.approved': TRANSACTION,
  // EZD-718: the permit_revision insert trigger writes the row in the send's or issue's own transaction.
  'revision.created': TRANSACTION,
  'change_order.sent': SINK,
  // EZD-1611c: public.save_takeoff_snapshot writes the row in the same transaction as the takeoff row.
  'takeoff.updated': TRANSACTION,
  'model.exported': SINK,
  'field_task.completed': SINK,
  'field.conflict_flagged': SINK,
  // EZD-1204: public.add_client_comment writes the row in the comment's own transaction.
  'client.commented': TRANSACTION,
  'customer.synced': SINK,
  'user.synced': SINK,
  // EZD-1117: written in the charge's own transaction (private.charge_render_allowance).
  'render_allowance.refilled': TRANSACTION,
  // EZD-125 (Q-0697 decisions 10): written by the lock functions in the lock transaction.
  'lock.acquired': TRANSACTION,
  'lock.released': TRANSACTION,
  'lock.requested': TRANSACTION,
  'lock.auto_released': TRANSACTION,
  'lock.request_declined': TRANSACTION,
  'lock.conflict': SINK,
  // Q-0735 (a): an autosave writes no row.
  'model.saved': { mode: 'none' },
  // EZD-313: written after Finish import commits, under the finishing member.
  'import.completed': {
    mode: 'sink',
    object: (e) => ({ type: 'project', id: e.payload.projectId }),
  },
  // EZD-302: emitted by the import job, which has no member session to write the log row with (log_event is for
  // signed-in members); the import.started row already records who started the import.
  'import.ready': { mode: 'none' },
  // EZD-908: public.save_reference_version writes the row in the new version's own transaction.
  'reference.version_uploaded': TRANSACTION,
  // EZD-910: public.decide_reference_version writes the row in the accept's own transaction.
  'reference.version_accepted': TRANSACTION,
  // EZD-906: public.finish_import writes the row in the finish's own transaction.
  'reference.layer_converted': TRANSACTION,
  // EZD-911: written by the exports route once the markup run is queued, under the member who exported.
  'markup.exported': SINK,
  // EZD-1109 (S08 Events emitted): Generate queued a render, on the project.
  'render.requested': SINK,
  // EZD-1110: the render_finished trigger writes the row in the render's own transaction, as the system.
  'render.completed': TRANSACTION,
  'render.failed': TRANSACTION,
  // EZD-1114: public.set_render_approval writes the row in the move's own transaction, on the project.
  'render.approved': TRANSACTION,
  'render.client_ready': TRANSACTION,
  'render.rejected': TRANSACTION,
  // EZD-1115: public.run_render_check (the render_check job, as the system) and public.set_render_model_change write
  // the row in their own transaction, on the project.
  'render.model_changed': TRANSACTION,
  'render.outdated': TRANSACTION,
  'render.hidden_from_client': TRANSACTION,
  // EZD-1112: public.create_render_comment writes the row in the pin's own transaction, on the project.
  'render.comment_created': TRANSACTION,
  // EZD-1116: written by the download route after the labeled image is made, under the member, on the project.
  'render.downloaded': SINK,
  // EZD-1213: written by the render send route after the link is made (and emailed), under the member, on the project.
  'render.sent': SINK,
  // EZD-1502: written by public.save_translation_draft in the save's transaction (the job has no session).
  'translation.created': TRANSACTION,
  'translation.approved': SINK,
  'field.measurement_submitted': SINK,
  'field.measurement_approved': SINK,
  'field.measurement_rejected': SINK,
  'field.measure_sent': SINK,
  // EZD-1421: written by issue_field_pack in the issue's transaction.
  'field_pack.issued': TRANSACTION,
  // EZD-1411: written after the Save PDF field action is recorded.
  'field_pack.pdf_saved': SINK,
  // EZD-1410: written after the photo_pin field action is recorded.
  'field_photo.added': SINK,
  'offline_change.synced': SINK,
  // EZD-1412: written after a field action made on an older version is recorded.
  'offline_change.conflicted': SINK,
  // EZD-1201: written by sweep_share_link_reminders in the reminder transaction.
  'share_link.expiring': TRANSACTION,
  // EZD-1208: written by choose_selection in the choice transaction.
  'selection.option_chosen': TRANSACTION,
  // EZD-1210: written by verify_client_email in the check's transaction, once per send.
  'client.verified': TRANSACTION,
  // EZD-1209: written by choose_selection beside selection.option_chosen for an edge offer.
  'edge_profile.chosen': TRANSACTION,
  // EZD-123: written by run_version_cleanup in the run transaction.
  'cleanup.due': TRANSACTION,
  'code_check.completed': SINK,
  'code_warning.accepted': SINK,
  'design_option.created': SINK,
  // EZD-1214: also written by the selection_set insert trigger (approved, archived) in the approval's transaction.
  'design_option.updated': { ...SINK, sql: true },
  // EZD-1006: written on the project after the save or delete has committed.
  'camera_view.saved': SINK,
  'camera_view.deleted': SINK,
  // EZD-121 (Q-0700 03): written by send_to_client in the send transaction.
  'version.sent': TRANSACTION,
  'version.snapshot_named': SINK,
  'version.reverted': SINK,
  // EZD-123: written by run_version_cleanup and save_cleanup_choices in their own transactions.
  'cleanup.deleted': TRANSACTION,
  'room.closure_overridden': {
    mode: 'sink',
    object: (e) => ({ type: 'model_object', id: e.payload.roomId }),
  },
  // EZD-5605 (S03c "Accepted changes are marked as AI in the event log"): written under the saving member.
  'model.ai_change_accepted': SINK,
  // EZD-215 (07 Q-0708 "each writes an event_log row"): written after the save under the saving member, on the wall.
  'wall.engineer_required': {
    mode: 'sink',
    object: (e) => ({ type: 'model_object', id: e.payload.wallId }),
  },
  'wall.engineer_note_attached': {
    mode: 'sink',
    object: (e) => ({ type: 'model_object', id: e.payload.wallId }),
  },
  'catalog_item.created': SINK,
  // EZD-1607: an item detail save, star or Delete.
  'catalog_item.updated': SINK,
  // EZD-1608: an accepted price check result.
  'catalog_price.refreshed': SINK,
  // EZD-810: the row's object is the placed detail.
  'detail.placed': { mode: 'sink', object: (e) => ({ type: 'model_object', id: e.payload.detailId }) },
  // EZD-813: the row's object is the extruded detail.
  'detail.extruded': { mode: 'sink', object: (e) => ({ type: 'model_object', id: e.payload.detailId }) },
  // EZD-801: the row's object is the detail (a model object).
  'detail.created': { mode: 'sink', object: (e) => ({ type: 'model_object', id: e.payload.detailId }) },
  'detail.updated': { mode: 'sink', object: (e) => ({ type: 'model_object', id: e.payload.detailId }) },
  // EZD-917: the row's object is the linked plan box (a model object).
  'supplier_tag.linked': { mode: 'sink', object: (e) => ({ type: 'model_object', id: e.payload.boxId }) },
  // EZD-919: the tag is a markup row, not an event object type; the row names the project (payload: tag, sent_package).
  'supplier_mismatch.flagged': SINK,
  // Written by link_app_user and accept_invite in the acceptance transaction.
  'user.joined': TRANSACTION,
  'tenant.updated': { mode: 'sink', object: (e) => ({ type: 'tenant', id: e.tenantId }) },
  'tenant.defaults_updated': { mode: 'sink', object: (e) => ({ type: 'tenant', id: e.tenantId }) },
  'tenant.code_edition_updated': {
    mode: 'sink',
    object: (e) => ({ type: 'tenant', id: e.tenantId }),
  },
  // EZD-709 (S15b Events emitted): Settings > Title block saved.
  'tenant.title_block_updated': {
    mode: 'sink',
    object: (e) => ({ type: 'tenant', id: e.tenantId }),
  },
  // EZD-708c: Add to E2.0 or Update E2.0, on the project.
  'sheet.updated': SINK,
  // EZD-614 (S15e Events emitted): Settings > Catalog saved.
  'catalog.settings_updated': {
    mode: 'sink',
    object: (e) => ({ type: 'tenant', id: e.tenantId }),
  },
  // EZD-1102 (S15f Events emitted): Settings > Render models saved.
  'render.model_config_updated': {
    mode: 'sink',
    object: (e) => ({ type: 'tenant', id: e.tenantId }),
  },
  // EZD-125 (Q-0697 decisions 10): written by cancel_edit_request in the lock transaction.
  'lock.request_cancelled': TRANSACTION,
  // EZD-712 (S15c Events emitted): Settings > Sheet presets.
  'submittal_profile.created': {
    mode: 'sink',
    object: (e) => ({ type: 'submittal_profile', id: e.payload.profileId }),
  },
  'submittal_profile.updated': {
    mode: 'sink',
    object: (e) => ({ type: 'submittal_profile', id: e.payload.profileId }),
  },
  'submittal_profile.deleted': {
    mode: 'sink',
    object: (e) => ({ type: 'submittal_profile', id: e.payload.profileId }),
  },
  'customer.created': {
    mode: 'sink',
    object: (e) => ({ type: 'customer', id: e.payload.customerId }),
  },
  'customer.updated': {
    mode: 'sink',
    object: (e) => ({ type: 'customer', id: e.payload.customerId }),
  },
  'project.created': {
    mode: 'sink',
    object: (e) => ({ type: 'project', id: e.payload.projectId }),
  },
  // EZD-711: the property appraiser import, on the project.
  'property_record.imported': {
    mode: 'sink',
    object: (e) => ({ type: 'project', id: e.payload.projectId }),
  },
  // EZD-130: Project settings saved.
  'project.updated': {
    mode: 'sink',
    object: (e) => ({ type: 'project', id: e.payload.projectId }),
  },
  // EZD-124 (Q-0708; Q-0700 decisions 03): written by the card menu's definer functions in their transaction.
  'project.renamed': TRANSACTION,
  'project.status_changed': TRANSACTION,
  'project.archived': TRANSACTION,
  'project.restored': TRANSACTION,
  'project.deleted': TRANSACTION,
  'import.started': {
    mode: 'sink',
    object: (e) => ({ type: 'project', id: e.payload.projectId }),
  },
  // EZD-2180: written by the references route once the conversion is queued, under the member, on the project.
  'reference.uploaded': {
    mode: 'sink',
    object: (e) => ({ type: 'project', id: e.payload.projectId }),
  },
  'user.language_changed': {
    mode: 'sink',
    object: (e) => ({ type: 'app_user', id: e.payload.appUserId }),
  },
  // Written by the member and role definer functions in the change's transaction
  // (20261113140003_member_and_role_event_log.sql).
  'user_permission.updated': TRANSACTION,
  'user.deactivated': TRANSACTION,
  'user.reactivated': TRANSACTION,
  'user.removed': TRANSACTION,
  // Written by the invite definer functions (20261113150001_create_invite_functions.sql).
  'user.invited': TRANSACTION,
  'user.invite_resent': TRANSACTION,
  'user.invite_cancelled': TRANSACTION,
  'role.created': TRANSACTION,
  'role.updated': TRANSACTION,
  'role.deleted': TRANSACTION,
  // Written by save_member_scope and create_project (20261113160000, 20261113160001).
  'user.scope_changed': TRANSACTION,
  // EZD-105b: written by record_member_password_set when it ends the member's sessions.
  'user.password_set': TRANSACTION,
  // EZD-131: written after the library route's write commits.
  'library.item_created': {
    mode: 'sink',
    object: (e) => ({ type: 'library_item', id: e.payload.itemId }),
  },
  'library.item_updated': {
    mode: 'sink',
    object: (e) => ({ type: 'library_item', id: e.payload.itemId }),
  },
  'library.item_deleted': {
    mode: 'sink',
    object: (e) => ({ type: 'library_item', id: e.payload.itemId }),
  },
  // EZD-313: written after Cancel import commits.
  'import.cancelled': {
    mode: 'sink',
    object: (e) => ({ type: 'project', id: e.payload.projectId }),
  },
  // EZD-409: one row per save that wrote cabinet objects, on the project (at most one per save, within the
  // rows-per-save budget Q-0735 keeps for model.saved).
  'cabinet_schedule.updated': SINK,
  // EZD-1201: written by resolve_share_link and renew_share_link in their own transactions.
  'share_link.viewed': TRANSACTION,
  'share_link.expired': TRANSACTION,
  'share_link.renewed': TRANSACTION,
  // EZD-417: written by save_edge_offer in its own transaction.
  'edge_profile.offered': TRANSACTION,
  // EZD-1711: written by billing_apply_subscription in its own transaction.
  'billing.status_changed': TRANSACTION,
  // EZD-736: an issue's tick is written by issue_permit_set in the issue's transaction; an export's by the sink.
  'plan_set.responsibility_acknowledged': TRANSACTION,
  'export.responsibility_acknowledged': SINK,
  // EZD-1411: the tick on Issue field pack, written after the issue commits.
  'field_pack.responsibility_acknowledged': SINK,
};

// The first x-forwarded-for entry when it is one IPv4 or IPv6 address (no port, brackets or zone id), else
// null. Never the throttle's /64 key (Q-0695). Always castable to inet.
export function eventLogIp(h: Headers): string | null {
  const raw = h.get('x-forwarded-for');
  if (raw === null) return null;
  const first = (raw.split(',')[0] ?? '').trim();
  if (first === '' || first.includes('%')) return null;
  if (!isIPv4(first) && !isIPv6(first)) return null;
  return first;
}

// The request's client address; null outside a request.
export async function requestIp(): Promise<string | null> {
  try {
    return eventLogIp(await headers());
  } catch {
    return null;
  }
}

// EZD-2036 (Q-0915): the Project history ties a row to its project by its object or by details.projectId
// (20261203120000_project_history.sql). An event emitted on a project whose object is something else (a wall, a
// detail, a room) carries the project id in its details too, unless its payload already names one.
export function logDetails(event: EmittedEvent<EventName>, object: EventLogObject): unknown {
  const payload = event.payload as unknown;
  if (event.projectId === null || object.type === 'project') return payload;
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return payload;
  if (Object.hasOwn(payload, 'projectId')) return payload;
  return { ...payload, projectId: event.projectId };
}

export type EventLogSinkDeps = {
  client?: () => SupabaseClient<Database>;
  requestIp?: () => Promise<string | null>;
  report?: typeof reportError;
  rules?: EventLogRules;
};

// Sound because emit builds event.name and event.payload from one call, so a rule only sees its own event.
function ruleFor(rules: EventLogRules, name: EventName): EventLogRule<EventName> {
  return rules[name] as unknown as EventLogRule<EventName>;
}

export function createEventLogSink(deps: EventLogSinkDeps = {}): EventSink {
  const client = deps.client ?? (() => createSessionClient());
  const ip = deps.requestIp ?? requestIp;
  const report = deps.report ?? reportError;
  const rules = deps.rules ?? EVENT_LOG;

  const fail = async (event: EmittedEvent<EventName>, code: string, cause: string) => {
    try {
      await report(new Error(code), {
        source: 'function',
        location: 'events.event_log',
        tags: { 'ezd.event': event.name, 'ezd.cause': cause },
      });
    } catch {
      /* reportError never throws; guarded so the sink never does either */
    }
  };

  return async (event) => {
    const rule = ruleFor(rules, event.name);
    if (rule.mode !== 'sink') return;
    try {
      const object = rule.object(event);
      if (!UUID.test(object.id)) {
        await fail(event, 'event_log_object_invalid', 'object_id');
        return;
      }
      const address = await ip();
      const { error } = await client().rpc('log_event', {
        p_tenant_id: event.tenantId,
        p_action: event.name,
        p_object_type: object.type,
        p_object_id: object.id,
        p_details: logDetails(event, object) as Json,
        // p_ip takes null when there is no client address; the generated argument types do not say so.
        p_ip: address as string,
      });
      if (error) await fail(event, 'event_log_write_failed', error.code || 'unknown');
    } catch {
      await fail(event, 'event_log_write_failed', 'thrown');
    }
  };
}

export const eventLogSink: EventSink = createEventLogSink();
