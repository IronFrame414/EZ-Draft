// EZD-168 Step 1 (vault/plans/EZD-168.md): the `private` functions each API role may execute. The audit
// (`auditRls`, audit.ts) fails on any other `private` function an API role can run, on any PUBLIC
// execute, and on an entry here that the role can no longer execute.
// A ticket that grants execute on a `private` function to an API role adds its entry here with a reason
// in the same commit and the docs line; the security-reviewer approves it.
export type ApiRole = 'anon' | 'authenticated' | 'service_role';
export type PrivateExecuteEntry = { fn: string; reason: string };

export const API_ROLES: readonly ApiRole[] = ['anon', 'authenticated', 'service_role'];

const GATE =
  'PostgREST runs it as the request role before every request (pgrst.db_pre_request; EZD-006; Q-0087 (ii)).';
const POLICY_HELPER = 'RLS helper called by table policies as the querying user (EZD-006 Step 3).';
const ONE_OFF =
  'RLS helper granted to authenticated by EZD-006 for one-off checks (docs/architecture.md Row-level security, Helpers).';
const OBJECT_NUMBER_INDEX =
  'Evaluated as the writing role by the model_object_number_idx index on every model_object insert and update; service_role holds insert and update on model_object (EZD-294).';
const EVENT_LOG_PROJECT_INDEX =
  'Evaluated as the writing role by the event_log_project_at_idx index on every event_log insert; service_role holds insert on event_log (EZD-2036).';
const REALTIME_POLICY = 'Called by the realtime.messages policies as the joining user (EZD-018).';

export const PRIVATE_EXECUTE: Record<ApiRole, readonly PrivateExecuteEntry[]> = {
  anon: [{ fn: 'private.api_request_gate()', reason: GATE }],
  authenticated: [
    { fn: 'private.all_projects()', reason: POLICY_HELPER },
    { fn: 'private.api_request_gate()', reason: GATE },
    { fn: 'private.app_user_id()', reason: POLICY_HELPER },
    {
      fn: 'private.camera_view_granted()',
      reason:
        'Called by the camera_view insert, update and delete policies as the querying member: their own Edit model switch (EZD-1006).',
    },
    {
      fn: 'private.camera_view_thumb_allowed(text)',
      reason:
        'Called by the media saved-view thumbnail insert policy as the uploading member (EZD-1006).',
    },
    {
      fn: 'private.camera_view_thumb_removable(text)',
      reason:
        'Called by the media saved-view thumbnail delete policy as the removing member (EZD-1006).',
    },
    {
      fn: 'private.can_see_invite_link(uuid)',
      reason:
        'Called by list_users (security invoker) as the viewing member for canCopyLink: last sender or active Owner preset (EZD-105; Q-0706).',
    },
    { fn: 'private.can_see_project(uuid)', reason: ONE_OFF },
    {
      fn: 'private.catalog_file_upload_allowed(text, text)',
      reason:
        'Called by the media catalog file insert policy as the uploading or signing member: company, own Edit catalog switch, a listed item they can see (EZD-2117).',
    },
    {
      fn: 'private.catalog_item_file_readable(text)',
      reason:
        'Called by the restrictive media select policy storage_media_catalog_file_scope as the reading member: company, and the project in scope for an item saved to one project (EZD-2164).',
    },
    {
      fn: 'private.field_photo_upload_allowed(text)',
      reason: 'Called by the media field photo insert policy as the signing member (EZD-1402).',
    },
    {
      fn: 'private.library_usage_counts()',
      reason:
        'Read through the security-invoker view public.library_usage as the member: per library id, a count of the company projects holding a copy, nothing else (EZD-817).',
    },
    { fn: 'private.listed_project_ids()', reason: POLICY_HELPER },
    {
      fn: 'private.model_export_path_allowed(text)',
      reason: 'Called by the exports 3D model insert and select policies as the signing member (EZD-1014).',
    },
    {
      fn: 'private.option_snapshot_copy_allowed(text)',
      reason: 'Called by the exports option snapshot insert policy as the sending member (EZD-1206).',
    },
    {
      fn: 'private.option_snapshot_upload_allowed(text)',
      reason: 'Called by the media option snapshot insert policy as the uploading member (EZD-1206).',
    },
    {
      fn: 'private.owner_password_refusal(uuid)',
      reason:
        'Called by list_users (security invoker) as the viewing member for canSetPassword; the same rule as owner_password_target (EZD-105b; Q-0096 P4).',
    },
    { fn: 'private.realtime_can_receive(text)', reason: REALTIME_POLICY },
    { fn: 'private.realtime_can_track(text)', reason: REALTIME_POLICY },
    {
      fn: 'private.realtime_topic_id(text, text)',
      reason:
        'Granted to authenticated with the realtime_can_* helpers (EZD-018, 20261022120000_create_realtime_topic_helpers.sql).',
    },
    {
      fn: 'private.render_bundle_upload_allowed(text)',
      reason: 'Called by the renders bundle model.glb and materials.json insert policy as the signing member (EZD-3137).',
    },
    {
      fn: 'private.render_device_upload_allowed(text)',
      reason: 'Called by the device render full.png insert policy as the signing member (EZD-1105).',
    },
    {
      fn: 'private.render_input_upload_allowed(text)',
      reason: 'Called by the renders guide image and mask insert policy as the signing member (EZD-1109).',
    },
    {
      fn: 'private.render_labelled_upload_allowed(text)',
      reason: 'Called by the renders labelled image insert policy as the sending member (EZD-1213).',
    },
    {
      fn: 'private.require_api_gate()',
      reason:
        'Called by the <table>_api_gate restrictive policies as the querying user (EZD-190; Q-0330).',
    },
    {
      fn: 'private.selection_image_upload_allowed(text, text)',
      reason:
        'Called by the media selection image insert policy as the uploading member: company, the server upload only, own Edit catalog switch for the company folder, Edit model and the project in scope for a project folder (EZD-3131).',
    },
    {
      fn: 'private.selections_pdf_has_allowance_summary(text)',
      reason:
        'Called by the exports selections select policy as the signing member, to ask for See sell prices (EZD-2147).',
    },
    { fn: 'private.session_is_live()', reason: ONE_OFF },
    {
      fn: 'private.site_photo_upload_allowed(text)',
      reason: 'Called by the media site photo insert policy as the signing member (EZD-1106).',
    },
    {
      fn: 'private.storage_request_from_server()',
      reason:
        'Called by the media logo insert and delete policies as the uploading member (EZD-295).',
    },
    { fn: 'private.tenant_id()', reason: POLICY_HELPER },
    { fn: 'private.tenant_user_ids()', reason: POLICY_HELPER },
    {
      fn: 'private.thumbnail_upload_allowed(text)',
      reason: 'Called by the media thumb insert policy as the signing member (EZD-224).',
    },
  ],
  service_role: [
    { fn: 'private.api_request_gate()', reason: GATE },
    { fn: 'private.event_log_project_id(text, uuid, jsonb)', reason: EVENT_LOG_PROJECT_INDEX },
    { fn: 'private.object_number(text, jsonb)', reason: OBJECT_NUMBER_INDEX },
    { fn: 'private.object_number_key(text, jsonb)', reason: OBJECT_NUMBER_INDEX },
  ],
};
