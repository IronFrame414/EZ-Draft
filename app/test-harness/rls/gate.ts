// EZD-006 Step 7 (vault/plans/EZD-006.md; Q-0087 (ii)): the `public` RPCs that `anon` or `authenticated`
// may execute. T22 (c) calls each without the gate header and expects 42501; T22 (j) fails when the
// catalog holds a callable `public` function that is not listed. A ticket that adds such a function
// adds it here in its own commit (EZD-007: current_app_user_id, link_app_user; EZD-009: enqueue_job).
export type GatedRpcCall = { fn: string; args: Record<string, unknown> };

export const GATED_RPC_CALLS: GatedRpcCall[] = [
  // EZD-3146: the renders' Out of date computed field (authenticated only, security invoker).
  { fn: 'render_out_of_date', args: { r: null } },
  // EZD-124: the project card menu (authenticated only).
  { fn: 'rename_project', args: { p_project: null, p_name: null } },
  { fn: 'set_project_status', args: { p_project: null, p_status: null } },
  { fn: 'archive_project', args: { p_project: null } },
  { fn: 'restore_project', args: { p_project: null } },
  { fn: 'delete_project', args: { p_project: null, p_confirm_name: null } },
  // EZD-137: Mark complete and Reopen (authenticated only).
  { fn: 'complete_project', args: { p_project: null } },
  { fn: 'reopen_project', args: { p_project: null } },
  // EZD-313: Finish import and Cancel import (authenticated only).
  { fn: 'finish_import', args: { p_project: null, p_job: null, p_objects: null } },
  { fn: 'cancel_import', args: { p_project: null, p_job: null } },
  // EZD-314: Retry of a failed import (authenticated only).
  { fn: 'retry_import', args: { p_project: null, p_job: null } },
  // EZD-309: the import review's batched save (authenticated only).
  {
    fn: 'save_import_review',
    args: { p_project: null, p_job: null, p_mode: null, p_changes: null },
  },
  // EZD-111 (vault/plans/EZD-111.md Shared lists): the send functions (authenticated) and the client-link
  // resolver (anon only).
  {
    fn: 'send_to_client',
    args: { p_project: null, p_token_hash: null, p_note: null, p_expiry_days: null },
  },
  { fn: 'mark_sent_package_emailed', args: { p_sent_package: null } },
  { fn: 'resolve_sent_package', args: { p_token_hash: null } },
  // EZD-1201: the share link functions (authenticated) and the share link status (anon only);
  // sweep_share_link_reminders is service_role only.
  { fn: 'resolve_share_link', args: { p_token_hash: null, p_view: null } },
  // EZD-1202: the client page's fields (anon only).
  { fn: 'client_page', args: { p_token_hash: null } },
  // EZD-2032: the client page's Plans tab (anon only).
  { fn: 'client_sheets', args: { p_token_hash: null } },
  // EZD-2032: the storage policy check for a live client link's sheet images (anon only).
  { fn: 'client_sheet_object_readable', args: { p_name: null } },
  // EZD-1203: the client page's render gallery and the storage policy check for its files (anon only).
  { fn: 'client_renders', args: { p_token_hash: null } },
  { fn: 'client_render_object_readable', args: { p_bucket: null, p_name: null } },
  // EZD-1213: Send image and Copy link (authenticated), the render-only link's answer and the storage policy check for
  // its labelled image (anon only).
  {
    fn: 'create_render_link',
    args: { p_project: null, p_render: null, p_token_hash: null, p_email: null },
  },
  { fn: 'resolve_render_link', args: { p_token_hash: null } },
  { fn: 'render_link_object_readable', args: { p_name: null } },
  // EZD-1206: the client page's option groups and the storage policy check for their snapshots (anon only), and the
  // members' read of each option group's newest send (authenticated).
  { fn: 'client_option_groups', args: { p_token_hash: null } },
  { fn: 'client_option_snapshot_readable', args: { p_name: null } },
  { fn: 'design_option_send_status', args: { p_project: null } },
  // EZD-1208: the client's selection choice (anon only) and the members' read of a project's choices (authenticated).
  { fn: 'choose_selection', args: { p_token_hash: null, p_offer: null, p_choice: null } },
  { fn: 'project_selections', args: { p_project: null } },
  // EZD-3135a: the send's frozen surfaces (authenticated), the client's surface approval (anon only) and the members'
  // read of the approvals (authenticated).
  { fn: 'freeze_send_surfaces', args: { p_sent_package: null, p_surfaces: null } },
  { fn: 'approve_surface', args: { p_token_hash: null, p_object: null, p_slot: null } },
  { fn: 'project_surface_approvals', args: { p_project: null } },
  // EZD-3135b: the client page's frozen surfaces and the storage policy check for their images (anon only).
  { fn: 'client_surfaces', args: { p_token_hash: null } },
  { fn: 'client_surface_image_readable', args: { p_name: null } },
  // EZD-1204: the client's comments and replies (anon only).
  { fn: 'client_comments', args: { p_token_hash: null } },
  {
    fn: 'add_client_comment',
    args: {
      p_token_hash: null,
      p_render: null,
      p_sheet: null,
      p_parent: null,
      p_x: null,
      p_y: null,
      p_text: null,
      // EZD-1216: the client's pen strokes.
      p_strokes: null,
    },
  },
  // EZD-1210: the client's email check before signing (anon only).
  { fn: 'verify_client_email', args: { p_token_hash: null, p_email: null } },
  // EZD-1211: the client's Approve (anon only) and the members' read of the client sends' offers (authenticated).
  {
    fn: 'approve_selection_set',
    args: { p_token_hash: null, p_email: null, p_printed_name: null, p_tz: null, p_ip: null, p_set_id: null },
  },
  { fn: 'project_selection_offers', args: { p_project: null } },
  // EZD-1212: the client's Selections PDF file (anon only) and the members' newest approved send (authenticated).
  { fn: 'client_selections_pdf', args: { p_token_hash: null } },
  { fn: 'project_selections_pdf', args: { p_project: null } },
  { fn: 'renew_share_link', args: { p_sent_package: null, p_expiry_days: null, p_ip: null } },
  { fn: 'revoke_share_link', args: { p_sent_package: null } },
  { fn: 'list_share_links', args: { p_project: null } },
  // EZD-417: the edge profile library (seeds a company's first read) and Edit offered edges (authenticated only).
  { fn: 'edge_profile_library', args: {} },
  {
    fn: 'save_edge_offer',
    args: { p_project: null, p_piece: null, p_choices: null, p_rates: null },
  },
  // EZD-1215: the Send composer's finish offers (authenticated only).
  { fn: 'save_finish_offer', args: { p_project: null, p_offer: null, p_label: null, p_items: null } },
  { fn: 'delete_finish_offer', args: { p_project: null, p_offer: null } },
  // EZD-711: the property appraiser import's save (authenticated only).
  {
    fn: 'set_property_record',
    args: {
      p_project: null,
      p_parcel_no: null,
      p_owner: null,
      p_legal_description: null,
      p_year_built: null,
      p_living_area: null,
      p_source_url: null,
    },
  },
  // EZD-611a: a code check run is stored (authenticated only).
  {
    fn: 'record_code_check_run',
    args: { p_project: null, p_model_version: null, p_edition: null, p_warnings: null },
  },
  // EZD-612: a warning accepted with a note, and acceptances carried to the next run (authenticated only).
  { fn: 'accept_code_warning', args: { p_run: null, p_rule: null, p_object: null, p_note: null } },
  { fn: 'carry_code_check_acceptances', args: { p_run: null } },
  // EZD-122: Name snapshot and Revert (authenticated only).
  { fn: 'name_snapshot', args: { p_project: null, p_version: null, p_name: null } },
  // EZD-3038a: set and reopen the Original layout (authenticated only).
  { fn: 'set_original_layout', args: { p_project: null } },
  { fn: 'reopen_original_layout', args: { p_project: null } },
  // EZD-2036: the Project history read (authenticated only).
  { fn: 'list_project_history', args: { p_project: null, p_page: 1 } },
  {
    fn: 'revert_to_version',
    args: { p_project: null, p_version: null, p_lock_epoch: null, p_objects: null, p_label: null },
  },
  // EZD-123: the cleanup sheet's Save choices (authenticated only).
  {
    fn: 'save_cleanup_choices',
    args: { p_project: null, p_lock_epoch: null, p_keep: null, p_delete: null },
  },
  // EZD-5601 step 2 (vault/plans/EZD-5601.md): the user's own Anthropic key functions, authenticated only.
  { fn: 'get_my_ai_key', args: {} },
  {
    fn: 'save_my_ai_key',
    args: {
      p_tenant_id: null,
      p_app_user_id: null,
      p_ciphertext: null,
      p_secret_version: null,
      p_last4: null,
    },
  },
  { fn: 'delete_my_ai_key', args: {} },
  { fn: 'take_ai_key_attempt', args: {} },
  {
    fn: 'rewrap_my_ai_key',
    args: { p_old_version: null, p_ciphertext: null, p_secret_version: null },
  },
  // EZD-5602 E2 (vault/plans/EZD-5602.md section 4): the assistant's slot and usage functions, authenticated only.
  { fn: 'take_ai_assistant_slot', args: {} },
  { fn: 'release_ai_assistant_slot', args: { p_slot_id: null } },
  { fn: 'record_ai_usage', args: { p_model: null, p_cost_usd: null } },
  // EZD-106 (vault/plans/EZD-106.md Part a): the Users page member writes, authenticated only.
  {
    fn: 'save_member',
    args: {
      p_membership_id: null,
      p_role_id: null,
      p_language: null,
      p_granted: null,
      p_ip: null,
    },
  },
  { fn: 'deactivate_member', args: { p_membership_id: null, p_ip: null } },
  { fn: 'reactivate_member', args: { p_membership_id: null, p_ip: null } },
  { fn: 'remove_member', args: { p_membership_id: null, p_ip: null } },
  // EZD-105b: the Owner-set password check and record, authenticated only.
  { fn: 'owner_password_target', args: { p_membership_id: null } },
  { fn: 'record_member_password_set', args: { p_membership_id: null, p_ip: null } },
  // EZD-129 (S15 Decision 13; Q-0202): a member's Project access read and save, the project choices for its
  // picker, and the wizard's Foreman candidates, authenticated only.
  { fn: 'member_scope', args: { p_membership_id: null } },
  {
    fn: 'save_member_scope',
    args: { p_membership_id: null, p_scope: null, p_project_ids: null, p_ip: null },
  },
  { fn: 'list_scope_projects', args: { p_search: '' } },
  { fn: 'list_foreman_candidates', args: {} },
  // EZD-107: the custom role reads and writes, authenticated only.
  { fn: 'list_roles', args: {} },
  { fn: 'create_role', args: { p_name: null, p_granted: null, p_ip: null } },
  { fn: 'update_role', args: { p_role_id: null, p_name: null, p_granted: null, p_ip: null } },
  { fn: 'delete_role', args: { p_role_id: null, p_ip: null } },
  // EZD-105 (S15 Invite user; Q-0695 rows 61-63): the invite writes and the link read, authenticated only.
  // accept_invite and invite_status are service_role only (the invitee has no session yet).
  {
    fn: 'create_invite',
    args: {
      p_email: null,
      p_name: null,
      p_role_id: null,
      p_language: null,
      p_scope: null,
      p_secret: null,
      p_token_sha256: null,
      p_ip: null,
    },
  },
  {
    fn: 'resend_invite',
    args: { p_membership_id: null, p_secret: null, p_token_sha256: null, p_ip: null },
  },
  { fn: 'cancel_invite', args: { p_membership_id: null, p_ip: null } },
  { fn: 'invite_link_secret', args: { p_membership_id: null } },
  // EZD-138 (Q-0216; Q-0695 row 61): the pending rows' link and code, authenticated only. invite_code_take is
  // service_role only (the invitee has no session yet).
  { fn: 'invite_links_for_viewer', args: { p_membership_ids: [] } },
  // EZD-109 (vault/plans/EZD-109.md section 3): the default event sink's event_log writer, authenticated only.
  // EZD-109 also gave the seven member and role writes above their trailing p_ip.
  {
    fn: 'log_event',
    args: {
      p_tenant_id: null,
      p_action: null,
      p_object_type: null,
      p_object_id: null,
      p_details: null,
      p_ip: null,
    },
  },
  // EZD-108 E4 (vault/plans/EZD-108.md): the own-profile functions, authenticated only.
  { fn: 'update_my_profile', args: { p_language: 'en', p_ipad_input_mode: 'finger' } },
  { fn: 'current_user_has_password', args: {} },
  { fn: 'health', args: {} },
  // EZD-007b (vault/plans/EZD-007b.md section 3): the linking and access functions, authenticated only.
  { fn: 'current_app_user_id', args: {} },
  { fn: 'link_app_user', args: {} },
  // EZD-009 Step 2 (vault/plans/EZD-009.md): enqueue_job, authenticated only.
  {
    fn: 'enqueue_job',
    args: { p_kind: 'test', p_project_id: null, p_payload: {}, p_max_attempts: 5 },
  },
  // EZD-024 Re-validation V3 (vault/plans/EZD-024.md): the error alert functions, executable by anon,
  // authenticated and service_role.
  {
    fn: 'record_error_alert',
    args: {
      p_kind: 'error',
      p_source: 'browser',
      p_fingerprint: '0'.repeat(64),
      p_title: 'Error: gate',
      p_ref: null,
      p_tenant_id: null,
      p_project_id: null,
    },
  },
  {
    fn: 'release_error_alert_email',
    args: {
      p_alert_id: '00000000-0000-4000-8000-000000000000',
      p_claim: '00000000-0000-4000-8000-000000000000',
    },
  },
  // EZD-033 Step 5 (vault/plans/EZD-033.md): the sign-in throttle functions, executable by anon and
  // authenticated.
  {
    fn: 'sign_in_throttle_take',
    args: { p_kind: 'link', p_email_key: null, p_ip_key: '0'.repeat(64) },
  },
  {
    fn: 'sign_in_throttle_settle',
    args: { p_attempt_id: '00000000-0000-4000-8000-000000000000', p_ip_attempt_id: null },
  },
  // EZD-143 D4, D11 (vault/plans/EZD-143.md): the error tunnel per-address count, anon only.
  { fn: 'error_tunnel_take', args: { p_ip_key: '0'.repeat(64), p_events: 1 } },
  // EZD-2101: the client link routes' per-address count, anon only.
  { fn: 'client_link_take', args: { p_ip_key: '0'.repeat(64), p_events: 1 } },
  // EZD-102 section 3 (vault/plans/EZD-102.md): the member's permission set, authenticated only.
  { fn: 'current_permissions', args: {} },
  // EZD-2156: who is calling, in one call (app user, company, membership, permissions), authenticated only.
  { fn: 'request_context', args: {} },
  // EZD-1713: finishing an onboarding step, authenticated only. signup_request, signup_status, signup_discard
  // and finish_company_signup are service_role only (the person signing up has no session yet).
  { fn: 'onboarding_advance', args: { p_step: null } },
  // EZD-1711: the company's billing state, authenticated only.
  { fn: 'billing_gate', args: {} },
  // EZD-1712: the company's seat counts for the meter, authenticated only.
  { fn: 'billing_seats', args: {} },
  // EZD-112 section 3 (vault/plans/EZD-112.md): the company identity write path, authenticated only.
  {
    fn: 'update_tenant_identity',
    args: { p_name: 'x', p_license_no: null, p_contact: {}, p_set_logo: false, p_logo_path: null },
  },
  // EZD-116: the Defaults write path, authenticated only.
  { fn: 'update_tenant_defaults', args: { p_set: {}, p_remove: [] } },
  // EZD-613: the Code edition write path, authenticated only.
  { fn: 'update_tenant_code_edition', args: { p_code_edition: null, p_optional_load_calc: null } },
  // EZD-1710: Mark verified and Edit rule on a code rule, authenticated only.
  { fn: 'mark_code_rule_verified', args: { p_rule_id: 'R3-049', p_note: null } },
  { fn: 'edit_code_rule', args: { p_rule_id: 'R3-049', p_section_next: null, p_note: null } },
  // EZD-709: the Title block write path, authenticated only.
  { fn: 'update_tenant_title_block', args: { p_show_company: true } },
  // EZD-614: the Appliance rating defaults write path (Settings > Catalog), authenticated only.
  { fn: 'save_appliance_rating_defaults', args: { p_rows: [] } },
  // EZD-1609: the Catalog settings write path and the item counts it shows, authenticated only.
  { fn: 'save_catalog_settings', args: { p_settings: {} } },
  { fn: 'catalog_settings_counts', args: {} },
  // EZD-1617: the Edge profile library writes (Settings > Catalog) and its usage counts, authenticated only.
  { fn: 'add_edge_profile', args: { p_name: null, p_thickness: null, p_radius: null, p_svg: null } },
  {
    fn: 'update_edge_profile',
    args: { p_id: null, p_name: null, p_thickness: null, p_radius: null, p_svg: null },
  },
  { fn: 'delete_edge_profile', args: { p_id: null } },
  { fn: 'edge_profile_usage', args: {} },
  { fn: 'mark_send_allowance_summary', args: { p_sent_package: '00000000-0000-4000-8000-000000000000' } },
  // EZD-1102: the Render models write path, authenticated only.
  { fn: 'save_render_settings', args: { p_tiers: [], p_allowance: null } },
  // EZD-1117: the render allowance summary (S15f This period, Refill history), authenticated only.
  { fn: 'render_allowance_summary', args: {} },
  // EZD-1714: render credits (the quote, the decision before a render is queued and the credit lines), authenticated
  // only; render_extra_usage_read is service_role only.
  { fn: 'render_credit_quote', args: { p_tier: 'fast', p_count: 1, p_redo_of: null } },
  {
    fn: 'render_credit_assign',
    args: { p_renders: ['00000000-0000-4000-8000-000000000000'], p_confirm_extra: false, p_redo_of: null },
  },
  { fn: 'render_credit_summary', args: {} },
  // EZD-1104a: the local render worker (anon only) and the worker card's functions (authenticated only).
  {
    fn: 'render_worker_exchange',
    args: { p_token_hash: '0'.repeat(64), p_key_hash: '0'.repeat(64), p_name: 'gate' },
  },
  {
    fn: 'render_worker_heartbeat',
    args: {
      p_key_hash: '0'.repeat(64),
      p_gpu_label: null,
      p_gpu_memory_gb: null,
      p_worker_version: null,
      p_runner: null,
      p_tiers: [],
      p_routable: false,
    },
  },
  { fn: 'render_worker_claim', args: { p_key_hash: '0'.repeat(64) } },
  {
    fn: 'render_worker_complete',
    args: { p_key_hash: '0'.repeat(64), p_job: null, p_run: null },
  },
  // EZD-3143: the worker reports a failed bundle claim (anon only).
  {
    fn: 'render_worker_fail',
    args: { p_key_hash: '0'.repeat(64), p_job: null, p_run: null, p_code: 'runner_failed' },
  },
  { fn: 'render_worker_connect', args: { p_token_hash: '0'.repeat(64) } },
  { fn: 'set_render_local_first', args: { p_on: true } },
  { fn: 'render_worker_summary', args: {} },
  // EZD-2240: Settings > Render worker's Revoke.
  { fn: 'render_worker_revoke', args: {} },
  { fn: 'render_worker_offline', args: {} },
  // EZD-3144: the Render view's waiting note (authenticated only).
  { fn: 'render_worker_waiting', args: { p_project: null } },
  // EZD-1101: request and retry a render, authenticated only.
  { fn: 'request_render', args: { p_project: null, p_tier: 'fast' } },
  { fn: 'retry_render', args: { p_render: null } },
  { fn: 'queue_render', args: { p_render: null } },
  // EZD-1109: point an unqueued render at its uploaded mask, authenticated only.
  { fn: 'set_render_mask', args: { p_render: null } },
  // EZD-3137: record an unqueued render's uploaded bundle (model.glb, materials.json), authenticated only.
  // EZD-3145: with the render's quality level.
  { fn: 'set_render_bundle', args: { p_render: null, p_quality: null } },
  // EZD-1105: Render on this device: make, complete-check and fail a device render, authenticated only.
  { fn: 'start_device_render', args: { p_project: null } },
  { fn: 'device_render_uploaded', args: { p_render: null } },
  { fn: 'fail_device_render', args: { p_render: null } },
  // EZD-1111: set a render's code and name (Render view), authenticated only.
  { fn: 'update_render_label', args: { p_render: null } },
  // EZD-1112: add, resolve and delete a render comment pin (Render view), authenticated only.
  { fn: 'create_render_comment', args: { p_render: null, p_x: null, p_y: null, p_text: null } },
  { fn: 'set_render_comment_resolved', args: { p_comment: null, p_resolved: null } },
  { fn: 'delete_render_comment', args: { p_comment: null } },
  // EZD-1204: a member's reply in a client pin's thread (Render view), authenticated only.
  { fn: 'reply_render_comment', args: { p_parent: null, p_text: null } },
  // EZD-1114: Approve, Reject, Mark client-ready and Hide from client (Render view), authenticated only.
  { fn: 'set_render_approval', args: { p_render: null, p_action: null } },
  // EZD-1115: Keep as-is, Mark outdated, Hide from client until re-rendered (Render view), authenticated only.
  { fn: 'set_render_model_change', args: { p_render: null, p_choice: null } },
  // EZD-712: the Sheet presets (submittal profile) write paths, authenticated only.
  { fn: 'create_submittal_profile', args: { p_department: 'Gate', p_source: null } },
  {
    fn: 'update_submittal_profile',
    args: { p_id: '00000000-0000-0000-0000-000000000000', p_changes: {} },
  },
  { fn: 'set_default_submittal_profile', args: { p_id: '00000000-0000-0000-0000-000000000000' } },
  {
    fn: 'archive_submittal_profile',
    args: { p_id: '00000000-0000-0000-0000-000000000000', p_archived: true },
  },
  { fn: 'delete_submittal_profile', args: { p_id: '00000000-0000-0000-0000-000000000000' } },
  {
    fn: 'set_project_submittal_profile',
    args: {
      p_project: '00000000-0000-0000-0000-000000000000',
      p_profile: '00000000-0000-0000-0000-000000000000',
    },
  },
  // EZD-113 section 3 (vault/plans/EZD-113.md): the customer list, authenticated only.
  { fn: 'list_customers', args: { p_search: '', p_archived: false, p_page: 1 } },
  // EZD-104 (vault/plans/EZD-104.md): the Users page functions, authenticated only.
  { fn: 'list_users', args: { p_search: '', p_page: 1 } },
  { fn: 'touch_last_active', args: {} },
  // EZD-110a section 3 (vault/plans/EZD-110a.md): the notification functions, authenticated only.
  { fn: 'list_notifications', args: { p_before_created_at: null, p_before_id: null } },
  { fn: 'open_notification', args: { p_id: '00000000-0000-4000-8000-000000000000' } },
  { fn: 'mark_all_notifications_read', args: {} },
  // EZD-140 section 3 (vault/plans/EZD-140.md): the notification settings save, authenticated only.
  { fn: 'save_my_notification_settings', args: { p_settings: [] } },
  // EZD-230 (Q-0122): the user's own rail tool order (authenticated only).
  { fn: 'update_my_rail_order', args: { p_order: [] } },
  // EZD-117a section 3 (vault/plans/EZD-117a.md; E3): the Projects list and count, authenticated only.
  // EZD-117b section 3 (vault/plans/EZD-117b.md; E3): both take p_search from M3.
  { fn: 'list_projects', args: { p_sort: 'edited', p_search: '' } },
  { fn: 'count_projects', args: { p_search: '' } },
  // EZD-2148: the lock holders of the cards on the Projects page (authenticated only).
  { fn: 'list_project_lock_holders', args: { p_project_ids: [] } },
  // EZD-128 (vault/plans/EZD-128.md Build step 14): the project switcher's recent list, authenticated only.
  { fn: 'record_project_open', args: { p_project: '00000000-0000-4000-8000-000000000000' } },
  { fn: 'list_recent_projects', args: { p_limit: 8 } },
  // EZD-118 section 3
  {
    fn: 'create_project',
    args: {
      p_name: 'x',
      p_address: 'x',
      p_type: 'kitchen',
      p_customer_id: null,
      p_scope_of_work: null,
    },
  },
  // EZD-221a section 3 (vault/plans/EZD-221a.md): the template create function, authenticated only.
  {
    fn: 'create_project_with_objects',
    args: {
      p_name: 'x',
      p_address: 'x',
      p_type: 'kitchen',
      p_customer_id: null,
      p_scope_of_work: null,
      p_objects: [],
    },
  },
  // EZD-120a section 3 (vault/plans/EZD-120a.md): the model save and checkpoint functions, authenticated only.
  {
    fn: 'save_objects',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_lock_epoch: 0, p_changes: [] },
  },
  { fn: 'create_checkpoint', args: { p_project: '00000000-0000-4000-8000-000000000000' } },
  // EZD-224 C5 (vault/plans/EZD-224.md): the checkpoint thumbnail functions, authenticated only.
  {
    fn: 'start_checkpoint_thumbnail',
    args: {
      p_project: '00000000-0000-4000-8000-000000000000',
      p_version: '00000000-0000-4000-8000-000000000000',
    },
  },
  {
    fn: 'set_checkpoint_thumbnail',
    args: {
      p_project: '00000000-0000-4000-8000-000000000000',
      p_version: '00000000-0000-4000-8000-000000000000',
    },
  },
  // EZD-2117: pointing a catalog item at its uploaded spec sheet (authenticated only).
  {
    fn: 'set_catalog_spec_sheet',
    args: { p_item: '00000000-0000-4000-8000-000000000000', p_path: null },
  },
  // EZD-3131: the company selections catalog writes (authenticated only, own Edit catalog switch).
  {
    fn: 'add_company_selection',
    args: { p_id: null, p_kind: 'color', p_name: 'Probe', p_data: {} },
  },
  {
    fn: 'update_company_selection',
    args: { p_id: '00000000-0000-4000-8000-000000000000', p_name: 'Probe', p_data: {} },
  },
  { fn: 'delete_company_selection', args: { p_id: '00000000-0000-4000-8000-000000000000' } },
  // EZD-125 (Q-0697): the edit lock functions, authenticated only (sweep_edit_locks is service_role only).
  {
    fn: 'acquire_edit_lock',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_device_id: null, p_ip: null },
  },
  {
    fn: 'release_edit_lock',
    args: {
      p_project: '00000000-0000-4000-8000-000000000000',
      p_reason: 'stop_editing',
      p_lock_epoch: null,
      p_ip: null,
    },
  },
  {
    fn: 'request_edit_lock',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_minutes: 5, p_ip: null },
  },
  {
    fn: 'cancel_edit_request',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_ip: null },
  },
  {
    fn: 'respond_edit_request',
    args: {
      p_project: '00000000-0000-4000-8000-000000000000',
      p_request: '00000000-0000-4000-8000-000000000000',
      p_response: 'keep',
      p_ip: null,
    },
  },
  { fn: 'read_edit_lock', args: { p_project: '00000000-0000-4000-8000-000000000000' } },
  // EZD-219 step 1 (vault/plans/EZD-219.md): the plan scale setter, authenticated only.
  {
    fn: 'set_plan_scale',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_scale: 0.5 },
  },
  // EZD-214: the phase view setter, authenticated only.
  {
    fn: 'set_phase_default',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_phase: 'existing' },
  },
  // EZD-299a section 4 T17 (vault/plans/EZD-299a.md): the sync conflict functions, authenticated only.
  {
    fn: 'record_sync_conflicts',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_changes: [], p_payload: {} },
  },
  { fn: 'list_my_sync_conflicts', args: {} },
  { fn: 'delete_my_sync_conflict', args: { p_id: '00000000-0000-4000-8000-000000000000' } },
  {
    fn: 'save_objects_resolving',
    args: {
      p_project: '00000000-0000-4000-8000-000000000000',
      p_lock_epoch: 0,
      p_changes: [],
      p_resolves: [],
    },
  },
  // EZD-236 section 3 (vault/plans/EZD-236.md; E1): the benchmark project function, authenticated only.
  { fn: 'create_benchmark_project', args: { p_changes: [] } },
  // EZD-135 section 3 (vault/plans/EZD-135.md): the System status backup function, authenticated only.
  { fn: 'system_backup_status', args: {} },
  // EZD-237 section 3 C1 (vault/plans/EZD-237.md): the benchmark run functions, authenticated only.
  { fn: 'record_benchmark_run', args: { p_device: {}, p_app_version: 'dev-0', p_results: {} } },
  { fn: 'list_benchmark_runs', args: { p_page: 1 } },
  // EZD-130: the Project settings write, authenticated only.
  {
    fn: 'update_project_settings',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_changes: {} },
  },
  // EZD-620: the project code fields write, authenticated only.
  {
    fn: 'update_project_code_fields',
    args: { p_project: '00000000-0000-4000-8000-000000000000', p_changes: {} },
  },
  // EZD-1415: the field measure save, authenticated only.
  { fn: 'save_field_measure_session', args: { p_project: null, p_rooms: null } },
  // EZD-1419: the office reopens sent field measure rooms, authenticated only.
  { fn: 'reopen_field_measure_session', args: { p_project: null } },
  // EZD-1422: the wizard's field measure request, its Resend and Cancel, authenticated only.
  { fn: 'request_field_measure', args: { p_project: null, p_membership: null } },
  { fn: 'resend_field_measure_request', args: { p_project: null } },
  { fn: 'cancel_field_measure_request', args: { p_project: null } },
  // EZD-1402: the field action photo start and record, authenticated only.
  { fn: 'start_field_photo', args: { p_project: null, p_action: null, p_kind: null, p_ext: null } },
  {
    fn: 'sync_field_action',
    args: {
      p_id: null,
      p_project: null,
      p_device: null,
      p_kind: null,
      p_ops: null,
      p_base_version: null,
      p_queued_at: null,
      p_photo: null,
    },
  },
  // EZD-1412: the phone's Discard of its own action made on an older version, authenticated only.
  { fn: 'discard_field_action', args: { p_project: null, p_id: null, p_kind: null } },
  // EZD-1418: the import of a recorded field measure send, authenticated only.
  { fn: 'create_field_measure_import', args: { p_project: null, p_change: null, p_items: null } },
  // EZD-1409: the phone's Edit text of a field task, authenticated only.
  { fn: 'edit_field_task', args: { p_project: null, p_task: null, p_text: null } },
  // EZD-1420: the office's Add task, edit, reorder, delete and publish of field tasks, authenticated only.
  {
    fn: 'add_field_task',
    args: {
      p_project: null,
      p_room_id: null,
      p_room: null,
      p_phase: null,
      p_phase_position: null,
      p_text: null,
    },
  },
  { fn: 'update_field_task', args: { p_project: null, p_task: null, p_text: null, p_links: null } },
  { fn: 'move_field_task', args: { p_project: null, p_task: null, p_position: null } },
  { fn: 'delete_field_task', args: { p_project: null, p_task: null } },
  { fn: 'publish_field_tasks', args: { p_project: null, p_ids: null } },
  // EZD-1421: Issue field pack, authenticated only.
  { fn: 'issue_field_pack', args: { p_project: null, p_ip: null } },
  // EZD-717: Issue Rev 0 and Rev N, and the issue's export job record, authenticated only.
  {
    fn: 'issue_permit_set',
    args: { p_project: null, p_description: null, p_electrical: null, p_ip: null },
  },
  { fn: 'attach_permit_revision_export', args: { p_revision: null, p_job: null } },
  // EZD-903: the reference's alignment and floor, authenticated only.
  {
    fn: 'set_reference_alignment',
    args: { p_project: null, p_reference: null, p_alignment: null, p_floor: null },
  },
  // EZD-718: the draft revision's changed objects, authenticated only.
  { fn: 'revision_draft_objects', args: { p_project: null } },
  { fn: 'revision_removed_objects', args: { p_project: null } },
  // EZD-907: reference markup add, delete and comment edit, authenticated only.
  {
    fn: 'add_markup',
    args: {
      p_project: null,
      p_reference: null,
      p_kind: null,
      p_geometry: null,
      p_text: null,
      p_lock_epoch: null,
    },
  },
  { fn: 'delete_markup', args: { p_project: null, p_markup: null, p_lock_epoch: null } },
  { fn: 'edit_markup_comment', args: { p_project: null, p_markup: null, p_text: null } },
  // EZD-2037: a plan sketch on the markup layer, authenticated only.
  {
    fn: 'add_plan_sketch',
    args: { p_project: null, p_floor: null, p_geometry: null, p_lock_epoch: null },
  },
  // EZD-909a: queue a reference version pair's diff, authenticated only.
  { fn: 'request_reference_diff', args: { p_project: null, p_from: null, p_to: null } },
  // EZD-910: Keep or Accept a reference version, authenticated only.
  { fn: 'decide_reference_version', args: { p_project: null, p_version: null, p_decision: null } },
  // EZD-917: a supplier cabinet tag and its link to a plan box, authenticated only.
  {
    fn: 'add_supplier_tag',
    args: {
      p_project: null,
      p_source_file: null,
      p_view: null,
      p_geometry: null,
      p_code: null,
      p_lock_epoch: null,
    },
  },
  {
    fn: 'link_supplier_tag',
    args: { p_project: null, p_tag: null, p_box: null, p_lock_epoch: null },
  },
  // EZD-918: Confirm and Skip of a Read codes suggestion, authenticated only.
  {
    fn: 'confirm_supplier_suggestion',
    args: { p_project: null, p_job: null, p_index: null, p_code: null, p_lock_epoch: null },
  },
  {
    fn: 'skip_supplier_suggestion',
    args: { p_project: null, p_job: null, p_index: null, p_lock_epoch: null },
  },
  // EZD-919: Keep plan, flag to supplier, its email stamp, the tag after Update plan to match and the review pill's
  // recompute (authenticated); the supplier note page's read (anon only).
  {
    fn: 'flag_supplier_mismatch',
    args: { p_project: null, p_tag: null, p_token_hash: null, p_note: null, p_expiry_days: null },
  },
  { fn: 'mark_supplier_flag_emailed', args: { p_sent_package: null } },
  { fn: 'settle_supplier_tag_update', args: { p_project: null, p_tag: null, p_lock_epoch: null } },
  { fn: 'sync_supplier_mismatches', args: { p_project: null, p_source_file: null, p_open: null } },
  { fn: 'supplier_note', args: { p_token_hash: null } },
  // EZD-1608: the price snapshot of a save, and Accept or Reject of a price check, authenticated only.
  { fn: 'snapshot_project_prices', args: { p_project: null, p_items: null } },
  { fn: 'decide_price_check', args: { p_check: null, p_accept: null } },
  // EZD-920: Confirm (and Confirm and apply) of a suggested finish, authenticated only.
  {
    fn: 'confirm_supplier_finish',
    args: {
      p_project: null,
      p_job: null,
      p_kind: null,
      p_item: null,
      p_applied: null,
      p_lock_epoch: null,
    },
  },
  // EZD-1010: an option's cost lines and Duplicate option's copy of them, authenticated only.
  {
    fn: 'set_design_option_cost_lines',
    args: { p_project: null, p_option: null, p_lines: null, p_lock_epoch: null },
  },
  {
    fn: 'copy_design_option_cost_lines',
    args: { p_project: null, p_from: null, p_to: null, p_lock_epoch: null },
  },
  // EZD-1413: Approve or Reject of a field measurement, authenticated only.
  {
    fn: 'decide_field_measurement',
    args: {
      p_project: null,
      p_measurement: null,
      p_decision: null,
      p_object: null,
      p_note: null,
      p_lock_epoch: null,
    },
  },
  // EZD-1414: Mark resolved on a field conflict, authenticated only.
  { fn: 'resolve_field_conflict', args: { p_project: null, p_pin: null } },
  // EZD-1503: the Spanish of an issue's detail keynotes for the phone, authenticated only.
  { fn: 'field_pack_keynotes_es', args: { p_issue: null } },
];
