import type { ItemCategory } from '../catalog/catalog';
import type { CustomerEventField } from '../customers/customers';
import type { LibraryEventKind } from '../libraries/libraries';
import type { Language } from '../profile/profile';
import type { PermissionKey } from '../permissions/catalog';

// EZD-1009 (S07 Events emitted; vault/build/assumptions.md EZD-1009 "When the events fire").
export type DesignOptionEvent = {
  optionId: string;
  groupId: string;
  label: 'A' | 'B' | 'C';
  status: 'draft' | 'sent' | 'approved' | 'archived';
};

export type EventKind = 'webhook' | 'internal' | 'log_only';

// EZD-1314 (07 Hooks, Canonical names): a name no code emits yet carries `later` (the ticket in tickets.json that
// will emit it; that ticket removes the mark) or `notInV1` (the decision that keeps it out of v1). A name with an
// emitter carries neither. `registry-audit.test.ts` checks all three.
export type EventEntry = { kind: EventKind; later?: `EZD-${string}`; notInV1?: `Q-${string}` };

export const EVENTS = {
  // Outbound webhooks to EZ Binder, and Added in Round 24 under Delivery rules (07 Hooks)
  // EZD-717: written to the event log by public.issue_permit_set; delivery to EZ Binder stays out of v1 (Q-0190).
  'plan_set.issued': { kind: 'webhook' },
  // EZD-1211: written to the event log by public.approve_selection_set in the approval's transaction; delivery to
  // EZ Binder stays out of v1 (Q-0190).
  'selection.approved': { kind: 'webhook' },
  // EZD-718: written to the event log by the permit_revision insert trigger (20261202180000_revision_changes.sql) when
  // Rev 1+ is numbered; delivery to EZ Binder stays out of v1 (Q-0190).
  'revision.created': { kind: 'webhook' },
  'change_order.sent': { kind: 'webhook', notInV1: 'Q-0190' },
  // EZD-1611c: written to the event log by public.save_takeoff_snapshot when the takeoff_snapshot job stores a sent
  // or issued version's takeoff; delivery to EZ Binder stays out of v1 (Q-0190).
  'takeoff.updated': { kind: 'webhook' },
  // EZD-1014: written to the event log by POST /api/projects/[id]/exports/model/complete once both 3D model files are
  // stored; delivery to EZ Binder stays out of v1 (Q-0190).
  'model.exported': { kind: 'webhook' },
  // EZD-1409 (07 field_task.completed "task, room, photos, by, at"): a task checked off on a phone, once synced.
  'field_task.completed': { kind: 'webhook' },
  // EZD-1407 (S17 Events "field.conflict_flagged: project, room, object, measured, drawing, delta, photo, note,
  // user"): a Flag conflict from a phone, once synced.
  'field.conflict_flagged': { kind: 'webhook' },
  // EZD-1204: written to the event log by public.add_client_comment with the comment's ids and pin (never the text);
  // delivery to EZ Binder stays out of v1 (Q-0190).
  'client.commented': { kind: 'webhook' },
  'customer.synced': { kind: 'webhook', notInV1: 'Q-0190' },
  'user.synced': { kind: 'webhook', notInV1: 'Q-0190' },
  // EZD-1117: written to the event log by private.charge_render_allowance (20261209050000_render_allowance_spend.sql).
  'render_allowance.refilled': { kind: 'webhook' },
  // Internal app events (07 Hooks)
  'lock.acquired': { kind: 'internal' },
  'lock.released': { kind: 'internal' },
  'lock.requested': { kind: 'internal' },
  'lock.auto_released': { kind: 'internal' },
  'lock.request_declined': { kind: 'internal' },
  // EZD-1403: the sync-conflicts route, for the drain after an offline auto release.
  'lock.conflict': { kind: 'internal' },
  'model.saved': { kind: 'internal' },
  'import.completed': { kind: 'internal' },
  'import.ready': { kind: 'internal' },
  // EZD-908: public.save_reference_version writes it with the new version's row.
  'reference.version_uploaded': { kind: 'internal' },
  // EZD-910: public.decide_reference_version writes it when a newer version is accepted.
  'reference.version_accepted': { kind: 'internal' },
  // EZD-906: public.finish_import writes it when a finished import converted reference layers.
  'reference.layer_converted': { kind: 'internal' },
  // EZD-911: the exports route writes it when an Export markup run is queued.
  'markup.exported': { kind: 'internal' },
  // EZD-1109: the renders route writes it when Generate queues a render (S08 Events emitted). EZD-1118 (Settled
  // "render.requested": "Kind internal (as render.completed)").
  'render.requested': { kind: 'internal' },
  // EZD-1110: written to the event log by the render_finished trigger (20261208130000_render_finished.sql) when a
  // render becomes Needs review or fails.
  'render.completed': { kind: 'internal' },
  'render.failed': { kind: 'internal' },
  // EZD-1114: written in SQL only (public.set_render_approval), one per move of the two-step approval.
  'render.approved': { kind: 'internal' },
  'render.client_ready': { kind: 'internal' },
  'render.rejected': { kind: 'internal' },
  // EZD-1115: written in SQL only, render.model_changed by public.run_render_check (the render_check job) and
  // render.outdated by public.set_render_model_change (20261209010000_render_model_change.sql).
  'render.model_changed': { kind: 'internal' },
  'render.outdated': { kind: 'internal' },
  'render.hidden_from_client': { kind: 'internal' },
  // EZD-1112 (vault/build/assumptions/EZD-1112.md Settled "Pins": "render.comment_created goes to the event log
  // only"): written by public.create_render_comment (20261208210000_render_comment_write.sql).
  'render.comment_created': { kind: 'log_only' },
  // EZD-1116 (S08b Events emitted "render.downloaded (new) on Download"; not in the Hooks internal list, so log only):
  // the download route writes it once the labeled image is made.
  'render.downloaded': { kind: 'log_only' },
  // EZD-1213 (S08b Events emitted "render.sent (new) on Send image"; assumptions EZD-1213 Settled "Events"): Send image
  // and Copy link, log only.
  'render.sent': { kind: 'log_only' },
  // EZD-1502: emitted by the translation_draft job for each stored Spanish draft.
  'translation.created': { kind: 'internal' },
  'translation.approved': { kind: 'internal', notInV1: 'Q-0234' },
  // EZD-1407 (S17 Events field.measurement_submitted): a Send measurement from a phone, once synced.
  'field.measurement_submitted': { kind: 'internal' },
  // EZD-1413 (S21 Events): emitted by the field-measurements decide route once the decision is recorded.
  'field.measurement_approved': { kind: 'internal' },
  'field.measurement_rejected': { kind: 'internal' },
  'field.measure_sent': { kind: 'internal' },
  // EZD-1421 (07 field_pack.issued; S22 Issue field pack): written as the event_log row by issue_field_pack in the
  // issue's transaction.
  'field_pack.issued': { kind: 'internal' },
  // EZD-1411 (S17 Events "field_pack.pdf_saved (new)"; assumptions EZD-1411 Settled "Offline Save PDF"): Save PDF on
  // the phone, a pdf_saved field action (queued offline), emitted by the field-actions route when it is recorded.
  'field_pack.pdf_saved': { kind: 'internal' },
  // EZD-1410 (S17 Events "field_photo.added (new)"; vault/build/assumptions/EZD-1410.md Settled "Capture and pin"): a
  // photo pin from a phone, emitted by the field-actions route when its photo_pin action is recorded.
  'field_photo.added': { kind: 'internal' },
  // EZD-1402 (phase-14 EZD-1402 "offline_change.synced"): a queued field action recorded on reconnect.
  'offline_change.synced': { kind: 'internal' },
  // EZD-1412 (S17 Events "offline_change.conflicted (new)"): a queued field action made on an older version, recorded
  // but not applied, emitted by the field-actions route.
  'offline_change.conflicted': { kind: 'internal' },
  // EZD-1201 (07 share_link.expiring): written as the event_log row by sweep_share_link_reminders.
  'share_link.expiring': { kind: 'internal' },
  // EZD-1208 (S18 Events "selection.option_chosen (new)"; S18b Events): written as the event_log row by
  // choose_selection in the choice's transaction. EZD-1207 (assumptions EZD-1207 Settled "The EZD-1207 and EZD-1208
  // rows differ on selection.option_chosen"): log_only, also for an option group's choice; no notification.
  'selection.option_chosen': { kind: 'log_only' },
  // EZD-1210 (S18 Events "client.verified (new)"): written as the event_log row by verify_client_email, once per send.
  'client.verified': { kind: 'internal' },
  // EZD-1209 (S04b Events "edge profile chosen"; assumptions EZD-1209 Settled "edge_profile.chosen"): written as the
  // event_log row by choose_selection beside selection.option_chosen, for an edge offer only. log_only (the same
  // EZD-1207 Settled row).
  'edge_profile.chosen': { kind: 'log_only' },
  // EZD-123 (S20 Events emitted): written as event_log rows by run_version_cleanup and save_cleanup_choices.
  'cleanup.due': { kind: 'internal' },
  // EZD-612 (07 code_check.completed "with warning count"; assumptions EZD-611a, EZD-612 events row): a Check run,
  // and one warning accepted with a note (ids only, never the note).
  'code_check.completed': { kind: 'internal' },
  'code_warning.accepted': { kind: 'internal' },
  'design_option.created': { kind: 'internal' },
  'design_option.updated': { kind: 'internal' },
  // EZD-1006 (S07 Events "camera_view.saved (new), camera_view.deleted (new)"; vault/build/assumptions/EZD-1006.md
  // Settled "Events"): a saved view made or overwritten, and one deleted; none on rename.
  'camera_view.saved': { kind: 'internal' },
  'camera_view.deleted': { kind: 'internal' },
  'version.sent': { kind: 'internal' },
  'version.snapshot_named': { kind: 'internal' },
  'version.reverted': { kind: 'internal' },
  'cleanup.deleted': { kind: 'internal' },
  'room.closure_overridden': { kind: 'internal' },
  // EZD-5605 (Q-0638 gap 11; S03c "Accepted changes are marked as AI in the event log"): an Assistant change the
  // user accepted, saved through the objects route; ids and count only, never prompt or reply text.
  'model.ai_change_accepted': { kind: 'internal' },
  // EZD-215 (07 Q-0708; phase-02.md:33): a saved "Engineer required" note is new, or its "Engineer letter on file"
  // was ticked.
  'wall.engineer_required': { kind: 'internal' },
  'wall.engineer_note_attached': { kind: 'internal' },
  // Canonical names: screen events that write the event log only (07 Hooks)
  // EZD-1606 (S09 Events emitted "catalog_item.created (new)"): POST /api/catalog saved an Add product card; event
  // log only.
  'catalog_item.created': { kind: 'log_only' },
  // EZD-1607 (S09 Events emitted "catalog_item.updated (new)"; vault/build/assumptions/EZD-1607.md Settled "Item detail
  // layout and edits"): PATCH or DELETE /api/catalog/[id] changed an item; event log only.
  'catalog_item.updated': { kind: 'log_only' },
  // EZD-1608 (S09 Events emitted "catalog_price.refreshed (new)"; vault/build/assumptions/EZD-1608.md Settled
  // "catalog_price.refreshed payload"): a member accepted a price check result; event log only.
  'catalog_price.refreshed': { kind: 'log_only' },
  // EZD-810 (S10 Events emitted "detail.placed (new): detail id, sheet number, callout locations"; Settled "Creates
  // the callout"): the objects route saved a detail whose placement is new or changed; event log only.
  'detail.placed': { kind: 'log_only' },
  // EZD-813 (S10 Events emitted "detail.extruded (new)"): the objects route saved a detail with an extrusion that is
  // new or has a new length; event log only.
  'detail.extruded': { kind: 'log_only' },
  // EZD-801 (S10 Events emitted; vault/build/assumptions/EZD-801.md "detail.created / detail.updated"): the objects
  // route saved a new detail, or a change to one; event log only.
  'detail.created': { kind: 'log_only' },
  'detail.updated': { kind: 'log_only' },
  // EZD-917 (S12 Events emitted "supplier_tag.linked (new)"; assumptions EZD-917 Settled "supplier_tag.linked"): the
  // supplier-tags route linked a tag to a plan box; event log only.
  'supplier_tag.linked': { kind: 'log_only' },
  // EZD-919 (S12 Events emitted "supplier_mismatch.flagged (new)"; assumptions EZD-919 Settled
  // "supplier_mismatch.flagged"): Keep plan, flag to supplier sent the note; event log only.
  'supplier_mismatch.flagged': { kind: 'log_only' },
  'user.joined': { kind: 'log_only' },
  'tenant.updated': { kind: 'log_only' },
  // EZD-116 (S15d Events emitted): Settings > Defaults saved; the keys whose stored value changed.
  'tenant.defaults_updated': { kind: 'log_only' },
  // EZD-613 (S15g Events emitted): Settings > Code edition saved; what changed.
  'tenant.code_edition_updated': { kind: 'log_only' },
  // EZD-709 (S15b Events emitted "tenant.title_block_updated (new)"): Settings > Title block saved.
  'tenant.title_block_updated': { kind: 'log_only' },
  // EZD-708c (S06 Events emitted "sheet.updated (new) on Add to E2.0"): Add to E2.0 or Update E2.0 placed a panel's
  // schedule and load calc on the panel sheet; the sheet's number and the panel.
  'sheet.updated': { kind: 'log_only' },
  // EZD-614 (S15e Events emitted "catalog.settings_updated (new)"): Settings > Catalog saved (the Appliance rating
  // defaults card); the appliance types added, changed or removed.
  'catalog.settings_updated': { kind: 'log_only' },
  // EZD-1102 (S15f Events emitted "render.model_config_updated (new)"): Settings > Render models saved.
  'render.model_config_updated': { kind: 'log_only' },
  // EZD-125 (Q-0697 decisions 10): Cancel request; written as the event_log row by cancel_edit_request.
  'lock.request_cancelled': { kind: 'log_only' },
  // EZD-712 (S15c Events emitted): Settings > Sheet presets.
  'submittal_profile.created': { kind: 'log_only' },
  'submittal_profile.updated': { kind: 'log_only' },
  'submittal_profile.deleted': { kind: 'log_only' },
  'customer.created': { kind: 'log_only' },
  'customer.updated': { kind: 'log_only' },
  'project.created': { kind: 'log_only' },
  // EZD-711 (phase-07 EZD-711 "property_record.imported"): a member saved the confirmed appraiser fields.
  'property_record.imported': { kind: 'log_only' },
  // EZD-130 (Q-0697 decisions 03): Project settings saved; the changed keys.
  'project.updated': { kind: 'log_only' },
  // EZD-124 (Q-0708; Q-0700 decisions 03): the card menu's writes. Written only as the event_log row inside each
  // definer function (project.deleted in the delete's own transaction); never emitted.
  'project.renamed': { kind: 'log_only' },
  'project.status_changed': { kind: 'log_only' },
  'project.archived': { kind: 'log_only' },
  'project.restored': { kind: 'log_only' },
  'project.deleted': { kind: 'log_only' },
  // EZD-301 (S01 Events emitted): the Upload step's files are stored and the import begins.
  'import.started': { kind: 'log_only' },
  // EZD-2180 (S11 Events "reference.uploaded (new)"; vault/build/assumptions/EZD-901a.md Settled "Event": log_only, like
  // import.started): POST /api/projects/[id]/references writes it once Upload DXF or Upload again queues the conversion.
  'reference.uploaded': { kind: 'log_only' },
  'user.language_changed': { kind: 'log_only' },
  // EZD-106 (S15 Events emitted; Q-0706 decisions 03 row 50): the Users page member writes.
  'user_permission.updated': { kind: 'log_only' },
  'user.deactivated': { kind: 'log_only' },
  'user.reactivated': { kind: 'log_only' },
  'user.removed': { kind: 'log_only' },
  // EZD-105 (S15 Events emitted; Q-0695 decisions 03 row 33): the invite writes.
  'user.invited': { kind: 'log_only' },
  'user.invite_resent': { kind: 'log_only' },
  'user.invite_cancelled': { kind: 'log_only' },
  // EZD-107 (S15 Events emitted; Q-0695 decisions 03 row 33): custom role writes.
  'role.created': { kind: 'log_only' },
  'role.updated': { kind: 'log_only' },
  'role.deleted': { kind: 'log_only' },
  // EZD-129 (S15 Decision 13; Q-0202; Q-0695 decisions 03 row 33): a member's Project access changed.
  'user.scope_changed': { kind: 'log_only' },
  // EZD-105b (Q-0096 P7; Q-0695 decisions 03 row 33): an Owner set a member's password. Written only as the
  // event_log row inside record_member_password_set; never emitted.
  'user.password_set': { kind: 'log_only' },
  // EZD-131 (S15h Events emitted): Settings > Libraries writes.
  'library.item_created': { kind: 'log_only' },
  'library.item_updated': { kind: 'log_only' },
  'library.item_deleted': { kind: 'log_only' },
  // EZD-313 (S02 Events emitted "import.cancelled (new)"): Cancel import discarded an import's detected items.
  'import.cancelled': { kind: 'log_only' },
  // EZD-409 (S04 Events emitted "cabinet_schedule.updated (new)"): a save changed the project's cabinets.
  'cabinet_schedule.updated': { kind: 'log_only' },
  // EZD-1201 (S18 Events emitted "share_link.viewed (new); share_link.expired (new); share_link.renewed (new)"):
  // written only as the event_log row by resolve_share_link and renew_share_link; never emitted.
  'share_link.viewed': { kind: 'log_only' },
  'share_link.expired': { kind: 'log_only' },
  'share_link.renewed': { kind: 'log_only' },
  // EZD-417 (S04b Events emitted "edge_profile.offered (new)"): written only as the event_log row by save_edge_offer,
  // with ids only (the rates are sell prices).
  'edge_profile.offered': { kind: 'log_only' },
  // EZD-1711 (07 "(new) write the event log only"; Settled "Events"): written only as the event_log row by
  // billing_apply_subscription when a company's subscription status changes; never emitted.
  'billing.status_changed': { kind: 'log_only' },
  // EZD-736 (Q-0209 "Before every PDF export and every permit issue the user ticks ... Name and time are saved in the
  // project history"; assumptions EZD-736 Settled): the responsibility tick. An issue's is written as the event_log row
  // by issue_permit_set in the issue's transaction; a PDF export's is emitted by the exports route once the job is
  // queued. Actor, time and IP are the row's own.
  'plan_set.responsibility_acknowledged': { kind: 'log_only' },
  'export.responsibility_acknowledged': { kind: 'log_only' },
  // EZD-1411 (Q-0209; assumptions EZD-1411 Settled "Responsibility box"): the tick on Issue field pack, where the field
  // pack PDFs are made; emitted by the issue route once the issue is written.
  'field_pack.responsibility_acknowledged': { kind: 'log_only' },
} as const satisfies Record<string, EventEntry>;

export type EventName = keyof typeof EVENTS;

// EZD-112: the company identity fields a `tenant.updated` event names (S15a Events).
export type TenantField = 'name' | 'logo' | 'license_no' | 'contact';

export function isRegisteredEvent(name: string): name is EventName {
  return Object.hasOwn(EVENTS, name);
}

// Each emitting ticket narrows its own entry here.
export interface EventPayloads {
  'plan_set.issued': Record<string, unknown>;
  // EZD-1211 (S18 Events "selection.approved (includes chosen and open items)"): the actor is the client, so the
  // request IP rides here and not in the row's ip column.
  'selection.approved': {
    projectId: string;
    sentPackageId: string;
    selectionSetId: string;
    modelVersionId: string;
    actor: 'client';
    ip: string | null;
    chosen: { label: string; choice: string }[];
    open: string[];
  };
  'revision.created': Record<string, unknown>;
  'change_order.sent': Record<string, unknown>;
  // EZD-1611c (assumptions EZD-1611c "When and how the row is written"): the project, the sent or issued version
  // (its Version N and Rev N numbers, null when it has none) and the number of lines only.
  'takeoff.updated': {
    projectId: string;
    modelVersionId: string;
    versionNo: number | null;
    revNo: number | null;
    lineCount: number;
  };
  // EZD-1014 (assumptions EZD-1014 Settled "model.exported payload and download"): Storage paths, not URLs.
  'model.exported': { projectId: string; modelVersionId: string; glbPath: string; usdzPath: string };
  'field_task.completed': {
    projectId: string;
    taskId: string;
    room: string;
    photos: number;
    by: string;
    at: string;
  };
  // EZD-1407: lengths in inches; photo is the photo's media path or null; pinId is the field_pin row (null when it
  // could not be read back) and changeId the field action.
  'field.conflict_flagged': {
    projectId: string;
    pinId: string | null;
    changeId: string;
    roomId: string | null;
    objectId: string | null;
    measured: number;
    drawing: number;
    delta: number;
    photo: string | null;
    note: string | null;
    by: string;
    at: string;
  };
  'client.commented': {
    projectId: string;
    sentPackageId: string;
    commentId: string;
    parentId?: string;
    renderId?: string;
    sheet?: string;
    pin?: [number, number];
    /** EZD-1216: how many pen strokes the comment carries (the strokes themselves stay on the row). */
    strokes?: number;
  };
  'customer.synced': Record<string, unknown>;
  'user.synced': Record<string, unknown>;
  'render_allowance.refilled': Record<string, unknown>;
  'lock.acquired': Record<string, unknown>;
  'lock.released': Record<string, unknown>;
  'lock.requested': Record<string, unknown>;
  'lock.auto_released': Record<string, unknown>;
  'lock.request_declined': Record<string, unknown>;
  'lock.request_cancelled': Record<string, unknown>;
  // EZD-1403 (S06 Events "lock.conflict (new) on reconnect after an offline auto release"; assumptions EZD-1403):
  // the project and the ids of the objects whose queued changes clashed.
  'lock.conflict': { projectId: string; objectIds: string[] };
  // EZD-120a Build step 5: the ids of the objects one save wrote.
  'model.saved': { objectIds: string[] };
  // EZD-313 (S02 Events emitted "import.completed (new): project id, source_file ids, counts accepted/deleted,
  // model_version_id").
  'import.completed': {
    projectId: string;
    sourceFileIds: string[];
    counts: { accepted: number; deleted: number };
    modelVersionId: string;
  };
  // EZD-302: the import sessions one detection run wrote and what they hold (07 import.ready; S02 summary).
  'import.ready': {
    projectId: string;
    importSessionIds: string[];
    counts: { walls: number; openings: number; rooms: number };
  };
  // EZD-908 (S11 Events; vault/build/assumptions/EZD-908.md Settled "Event"): the reference (its first version's id),
  // the new version's number and its letter.
  'reference.version_uploaded': { referenceId: string; version: number; revLabel: string | null };
  // EZD-910 (S11 Events; vault/build/assumptions/EZD-910.md Settled "Events"): the reference, the version that was
  // current, the accepted version's number and its letter.
  'reference.version_accepted': {
    referenceId: string;
    fromVersion: number;
    toVersion: number;
    revLabel: string | null;
  };
  // EZD-906 (S11 Events; vault/build/assumptions/EZD-906.md Settled "When a layer counts as Converted"): the reference
  // (its first version's id), the converted version's number, its layers that now hold model objects, and the import.
  'reference.layer_converted': {
    referenceId: string;
    version: number;
    layers: string[];
    importSessionId: string;
  };
  // EZD-911 (S11 Export markup; vault/build/assumptions/EZD-911.md Settled "Flow"): the reference, the version shown
  // in the Current select (its number), the format and the markup sent (clouds and comments).
  'markup.exported': {
    referenceId: string;
    version: number;
    format: 'pdf' | 'dxf';
    counts: { clouds: number; comments: number };
  };
  'render.completed': Record<string, unknown>;
  'render.failed': Record<string, unknown>;
  'render.approved': Record<string, unknown>;
  'render.client_ready': Record<string, unknown>;
  'render.rejected': Record<string, unknown>;
  'render.model_changed': Record<string, unknown>;
  'render.outdated': Record<string, unknown>;
  'render.hidden_from_client': Record<string, unknown>;
  'translation.created': Record<string, unknown>;
  'translation.approved': Record<string, unknown>;
  // EZD-1407: as field.conflict_flagged, for the field_measurement row.
  'field.measurement_submitted': {
    projectId: string;
    measurementId: string | null;
    changeId: string;
    roomId: string | null;
    objectId: string | null;
    measured: number;
    drawing: number;
    delta: number;
    photo: string | null;
    note: string | null;
    by: string;
    at: string;
  };
  // EZD-1413: lengths in inches; model is the model's value before the change; objectId null when none was measured.
  'field.measurement_approved': {
    projectId: string;
    measurementId: string;
    objectId: string;
    measured: number;
    model: number;
    by: string;
  };
  'field.measurement_rejected': {
    projectId: string;
    measurementId: string;
    objectId: string | null;
    note: string;
    by: string;
  };
  // EZD-1417 (S17b Events emitted "project, rooms, shapes, values, by, at"): the action id holds the sent rooms
  // whole (offline_change.ops, field_measure_session.rooms); each room here is named with its shape, wall count and
  // how many walls have a value, so the event log row stays under its 16 KB limit (vault/build/assumptions.md).
  'field.measure_sent': {
    projectId: string;
    changeId: string;
    rooms: Array<{
      id: string;
      name: string;
      shape: string | null;
      walls: number;
      measured: number;
    }>;
    by: string;
    at: string;
  };
  'offline_change.synced': {
    id: string;
    kind:
      | 'measurement'
      | 'task_check'
      | 'photo_pin'
      | 'field_measure_send'
      | 'task_photo'
      | 'pdf_saved'
      | 'conflict_flag';
  };
  // EZD-1412: the action, the version it was made on and the newest sent one (Version N or Rev N; null when unnamed).
  'offline_change.conflicted': {
    id: string;
    kind:
      | 'measurement'
      | 'task_check'
      | 'photo_pin'
      | 'field_measure_send'
      | 'task_photo'
      | 'pdf_saved'
      | 'conflict_flag';
    made: { kind: 'version' | 'rev'; no: number } | null;
    current: { kind: 'version' | 'rev'; no: number } | null;
    currentVersionId: string | null;
  };
  // EZD-1411: which issue's PDF, in which language, and the field action that recorded it.
  'field_pack.pdf_saved': { projectId: string; fieldPackIssueId: string; language: 'en' | 'es'; changeId: string };
  // EZD-1410: the pin, the field action that recorded it, where, its photo's path and note, who and when.
  'field_photo.added': {
    projectId: string;
    pinId: string | null;
    changeId: string;
    roomId: string | null;
    xy: { x: number; y: number };
    photo: string | null;
    note: string | null;
    by: string;
    at: string;
  };
  'field_pack.issued': {
    projectId: string;
    fieldPackIssueId: string;
    modelVersionId: string;
    tasks: number;
    notified: number;
  };
  'share_link.expiring': { projectId: string; expiresAt: string };
  'selection.option_chosen': {
    projectId: string;
    sentPackageId: string;
    offerId: string;
    kind: 'edge_profile' | 'finish';
    choice: string;
    priceDeltaTotal?: number;
  };
  'client.verified': { projectId: string; sentPackageId: string };
  'edge_profile.offered': { projectId: string; pieceId: string; choices: string[] };
  'edge_profile.chosen': {
    projectId: string;
    sentPackageId: string;
    offerId: string;
    kind: 'edge_profile';
    choice: string;
    priceDeltaTotal?: number;
  };
  'cleanup.due': { versionIds: string[]; count: number };
  'code_check.completed': {
    runId: string;
    edition: string;
    warningCount: number;
    resultCount: number;
  };
  'code_warning.accepted': { runId: string; ruleId: string; objectId: string };
  // EZD-1009: the saved option, its group and label, and its status after the save.
  'design_option.created': DesignOptionEvent;
  'design_option.updated': DesignOptionEvent;
  // EZD-1006: the view's id and, for saved, whether it overwrote an existing view.
  'camera_view.saved': { viewId: string; overwrite: boolean };
  'camera_view.deleted': { viewId: string };
  'version.sent': Record<string, unknown>;
  'version.snapshot_named': Record<string, unknown>;
  'version.reverted': Record<string, unknown>;
  'cleanup.deleted': { versionIds: string[]; count: number; by: 'run' | 'sheet' };
  'room.closure_overridden': { roomId: string; gapIn: number; userId: string };
  'model.ai_change_accepted': { objectIds: string[]; count: number };
  // EZD-215 (07 Q-0708): fileId null when the note has no letter.
  'wall.engineer_required': { wallId: string; noteId: string; fileId: string | null };
  'wall.engineer_note_attached': { wallId: string; noteId: string; fileId: string | null };
  // EZD-1606 (vault/build/assumptions/EZD-1606.md Settled "Events"): the item and its group; no money.
  'catalog_item.created': { itemId: string; category: ItemCategory };
  // EZD-1607 (Settled "ids and changed field names, no money"): the changed fields by name (`deleted` for Delete).
  'catalog_item.updated': { itemId: string; category: ItemCategory; fields: string[] };
  // EZD-1608 (Settled "Item id, project id, changed field names and discontinued flag, no prices").
  'catalog_price.refreshed': { itemId: string; projectId: string; fields: string[]; discontinued: boolean };
  // EZD-810: the detail, its number, the sheet it is placed on and where its callouts sit (the title bubble's centre,
  // paper inches from the sheet's top-left corner).
  'detail.placed': {
    detailId: string;
    number: number;
    sheet: string;
    callouts: { sheet: string; x: number; y: number }[];
  };
  // EZD-813: the detail, its number, the extruded profile's shape and the length in inches.
  'detail.extruded': { detailId: string; number: number; profileShapeId: string; length: number };
  'detail.created': { detailId: string; number: number };
  'detail.updated': { detailId: string; number: number };
  // EZD-917: the tag (a markup row), the plan box it now holds and the supplier file it is on.
  'supplier_tag.linked': { tagId: string; boxId: string; sourceFileId: string };
  // EZD-919: the flagged tag (a markup row) and the sent_package that carried the note. No money.
  'supplier_mismatch.flagged': { tagId: string; sentPackageId: string };
  'user.joined': { membershipId: string; appUserId: string; via: 'sign_in' | 'invite_link' };
  'tenant.updated': { fields: TenantField[] };
  'tenant.defaults_updated': { keys: string[] };
  'tenant.code_edition_updated': { keys: ('code_edition' | 'optional_load_calc')[] };
  'tenant.title_block_updated': { keys: 'show_company'[] };
  'sheet.updated': { sheet: string; panelId: string };
  // EZD-1609: or the Categories, Allowance categories and Suppliers parts that changed (no money).
  'catalog.settings_updated':
    | { section: 'appliance_ratings'; applianceTypes: string[] }
    // EZD-1617: 'edge_profiles' when the edge profile library changed (Settings › Catalog).
    | { section: 'catalog'; parts: ('categories' | 'allowance_categories' | 'suppliers' | 'edge_profiles')[] };
  // EZD-1109: one render Generate queued, its tier and how many images that press asked for. EZD-1118 (Settled
  // "render.requested": "payload render id, option id and tier, no money"): and the design option it renders, null
  // for none.
  'render.requested': {
    renderId: string;
    designOptionId: string | null;
    tier: 'fast' | 'standard' | 'photoreal';
    count: number;
  };
  // EZD-1112: written in SQL only (public.create_render_comment); the render and the new pin.
  'render.comment_created': { renderId: string; commentId: string };
  // EZD-1116: the render downloaded with its label.
  'render.downloaded': { renderId: string };
  // EZD-1213: the render, its render-only client link (render_link.id) and whether the email went (Copy link: false).
  'render.sent': { renderId: string; shareLinkId: string; emailed: boolean };
  // EZD-1102: the tiers whose model or cost changed, and whether the allowance changed.
  'render.model_config_updated': {
    tiers: ('fast' | 'standard' | 'photoreal')[];
    allowance: boolean;
  };
  // EZD-712: `sourceId` is the profile copied (New profile copies the default; Duplicate the chosen one).
  'submittal_profile.created': { profileId: string; sourceId: string | null };
  // EZD-712: the changed columns, plus `is_default` (Set as default) and `archived_at` (Archive or restore).
  'submittal_profile.updated': { profileId: string; fields: string[] };
  // EZD-712: `movedProjects` is how many projects moved to the default.
  'submittal_profile.deleted': { profileId: string; movedProjects: number };
  'customer.created': { customerId: string };
  'customer.updated': { customerId: string; fields: CustomerEventField[] };
  // EZD-118 Build step 8: no `ezbinderJobId` (Q-0190); `source` only `standalone` (Q-0398).
  // EZD-301: `file` when the project starts from a file (S01 Events emitted).
  // EZD-1422: `field_measure` when the Foreman measures the rooms on the phone (S01 Input source).
  'project.created': { projectId: string; source: 'standalone' | 'file' | 'field_measure' };
  // EZD-130: field names (name, address, scope_of_work, type, customer_id) and per-project default keys.
  // EZD-613 adds code_edition; EZD-739 adds scope_trades (the scope tick boxes).
  'project.updated': { projectId: string; keys: string[] };
  // EZD-711: the confirmed field names and the lead flag; never the owner or other values.
  'property_record.imported': {
    projectId: string;
    recordId: string;
    fields: ('parcelNo' | 'owner' | 'legalDescription' | 'yearBuilt' | 'livingArea')[];
    leadFlag: boolean;
  };
  'project.renamed': { projectId: string; from: string; to: string };
  'project.status_changed': { projectId: string; from: string; to: string };
  'project.archived': { projectId: string };
  'project.restored': { projectId: string };
  'project.deleted': { projectId: string; name: string };
  'import.started': { projectId: string; sourceFileIds: string[] };
  // EZD-2180: the project, the uploaded file and its kind, the letter and the queued conversion job (the reference row
  // is written by that job, so its id does not exist yet).
  'reference.uploaded': {
    projectId: string;
    sourceFileId: string;
    fileKind: 'dxf';
    revLabel: string;
    jobId: string;
  };
  'user.language_changed': { appUserId: string; language: Language };
  // EZD-106: one Save on the Users page inspector (S15: user id, changed permissions, role, actor).
  'user_permission.updated': {
    membershipId: string;
    appUserId: string;
    changedKeys: PermissionKey[];
    roleId: string;
    roleChanged: boolean;
  };
  'user.deactivated': { membershipId: string; appUserId: string };
  'user.reactivated': { membershipId: string; appUserId: string };
  'user.removed': { membershipId: string; appUserId: string };
  // EZD-105: the invited membership (S15 Events emitted).
  'user.invited': {
    membershipId: string;
    appUserId: string;
    roleId: string;
    scope: 'all' | 'listed';
  };
  'user.invite_resent': { membershipId: string; appUserId: string };
  'user.invite_cancelled': { membershipId: string; appUserId: string };
  'user.password_set': { membershipId: string; appUserId: string };
  // EZD-107: the role and what changed (S15 Events emitted; event_log object role).
  'role.created': { roleId: string; name: string };
  'role.updated': { roleId: string; fields: ('name' | 'default_permissions')[] };
  'role.deleted': { roleId: string; name: string };
  'user.scope_changed': {
    membershipId: string;
    appUserId: string;
    oldScope: 'all' | 'listed';
    scope: 'all' | 'listed';
    added: string[];
    removed: string[];
  };
  // EZD-131: the library item and what changed.
  'library.item_created': { itemId: string; kind: LibraryEventKind };
  'library.item_updated': { itemId: string; kind: LibraryEventKind; fields: ('name' | 'data')[] };
  'library.item_deleted': { itemId: string; kind: LibraryEventKind; name: string };
  // EZD-313 (S02 Events emitted import.cancelled): the import whose review was discarded.
  'import.cancelled': { projectId: string; jobId: string };
  // EZD-409: the cabinet runs and members (boxes, fillers, panels, corners, shelves, trim) the save wrote.
  'cabinet_schedule.updated': { objectIds: string[] };
  // EZD-1201: the event_log details; the row's object is the sent_package (the share link).
  'share_link.viewed': { projectId: string };
  'share_link.expired': { projectId: string; expiresAt: string };
  'share_link.renewed': { projectId: string; expiresAt: string };
  // EZD-1711: the event_log details; the row's object is the billing_account (the company). No amounts.
  'billing.status_changed': { oldStatus: string; status: string };
  // EZD-736: the issue's row details (written in SQL), and a PDF export's: which output and its job.
  'plan_set.responsibility_acknowledged': {
    action: 'issue';
    output: 'permit_set';
    permit_revision_id: string;
    rev_no: number;
  };
  'export.responsibility_acknowledged': {
    action: 'export';
    // EZD-911: markup_pdf, the Export markup PDF overlay. EZD-815: detail_pdf, the Detail (PDF) of the open detail.
    // EZD-1212: selections_pdf, the Selections PDF of the newest approved client send (made at approval, no job of
    // the member's), named by the send.
    output: 'permit_set' | 'client_set' | 'scope_pdf' | 'markup_pdf' | 'detail_pdf' | 'selections_pdf';
  } & ({ jobId: string } | { sentPackageId: string });
  'field_pack.responsibility_acknowledged': {
    action: 'issue';
    output: 'field_pack';
    fieldPackIssueId: string;
    jobId: string | null;
  };
}
