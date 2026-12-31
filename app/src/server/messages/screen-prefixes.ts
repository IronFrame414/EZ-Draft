// EZD-1995 (AC-EZD-1995-1; Q-0814): the screen messages each lazy screen loads with its code, by key prefix: what
// the screen uses beyond the shared common. and error. messages every page already has. One entry per file in
// app/src/lib/messages/screens/. This file imports nothing: the app build's loader
// (app/tools/screen-messages-loader.cjs) reads it on its own. page-messages-coverage.test.ts fails, naming the prefix
// to add here, when a screen can use a message that neither its list nor the page that opens it holds.
export const SCREEN_MESSAGES = {
  'assistant-panel': [
    'office.assistant.',
    'office.profile.',
  ],
  'cabinet-run': [
    'office.cabinets.',
    // EZD-2065: the catalog lines, no longer in the editor page's first messages.
    'office.catalog.',
    // EZD-734: the tile layout's sign-off line under the wall tile bar.
    'office.left_panel.tile_',
  ],
  // EZD-1616 (assumptions EZD-1601 "Drawer screen messages"): the catalog drawer, loaded when Catalog is first opened.
  'catalog-drawer': [
    'office.catalog.categories',
    'office.catalog.category.',
    'office.catalog.load_failed',
    'office.catalog_drawer.',
    // EZD-1602: dropping a cabinet card names the cabinet library row it inserts.
    'office.cabinets.library.row.',
    // EZD-1606: the Add product card, hosted by the editor's drawer.
    'office.add_product.',
  ],
  // EZD-641: the scope of work match lines of the code check list, loaded when the list first opens.
  // EZD-611b: and the list's line naming the never-run rules (office.check_panel.*).
  // EZD-2065: and the list's own words (office.check.*); the editor page keeps only its pill and retry.
  // EZD-2064: and each rule's own detail line (office.check_detail.*).
  'check-panel': [
    'office.check.',
    'office.check_detail.',
    'office.check_panel.',
    'office.scope_match.',
  ],
  'code-fields': [
    'office.code.',
    'office.code_project.',
  ],
  'conflict-panel': [
    'office.conflicts.',
    // EZD-1413: its rows' relative times (lib/notifications/time.ts), no longer in the editor page's first messages.
    'office.notifications.time.',
  ],
  'countertops': [
    'office.cabinets.library.row.base_1',
    'office.cabinets.library.row.base_2',
    'office.cabinets.library.row.blind_corner',
    'office.cabinets.library.row.dishwasher_panel',
    'office.cabinets.library.row.drawer_base',
    'office.cabinets.library.row.end_panel',
    'office.cabinets.library.row.filler',
    'office.cabinets.library.row.sink_base',
    'office.cabinets.library.row.tall',
    'office.cabinets.library.row.wall',
    // EZD-2065: the catalog lines, no longer in the editor page's first messages.
    'office.catalog.',
    'office.countertops.',
    'office.render_models.tier.',
    'office.render_models.tier_hint.',
  ],
  // EZD-721: the header Export menu's entries and what a press says, loaded on the first press of Export.
  // EZD-3043: the Elevation screen's wall picker, Previous and Next, and its empty state.
  'elevation-view': [
    'office.elevation_view.',
    // EZD-3048: the ten model layers' names, the Elevation panel's Layers rows (editor/layers/model-layer-names.ts).
    'office.model_layers.',
    // EZD-3049: the Electrical tool's kind chooser names the kinds as the device inspector does.
    'office.fixtures.detail.',
    // EZD-3050: the Plumbing tool's kind chooser names the shower head and handle as the Fixtures panel does.
    'office.fixtures.kind.shower_head',
    'office.fixtures.kind.shower_handle',
    // EZD-3056: the drawing's zoom stack is the Plan's (editor/plan/ZoomStack.tsx), with its words.
    'office.plan.zoom_in',
    'office.plan.zoom_out',
    'office.plan.fit',
  ],
  'export-menu': [
    'office.export_menu.',
  ],
  // EZD-2065: and the inspector field and pin kind words it shares, no longer in the editor page's first messages.
  'fixtures-panel': [
    'office.fixtures.',
    'office.inspector.field',
    'office.pin.kind',
  ],
  'help-panel': [
    'office.help.',
    // EZD-2146: the key list's rows for the sheet rail's Viewport, Title block and Symbol key.
    'office.sheet_keys.',
  ],
  // EZD-2065 (AC-EZD-2065-1): the inspector's own words, loaded with it (with inspector-panel, editor-lazy-parts.tsx)
  // rather than with the editor page. A list of its own: together with the Code section's messages (inspector-panel)
  // one slice would hold more than a tenth of the catalog (screen-messages.test.ts).
  'inspector-fields': [
    'office.beam.',
    'office.catalog.',
    'office.ceiling.framing.',
    'office.device.',
    'office.engineer.',
    // EZD-2114: the duct run inspector's words, and the equipment and register names it shows at the run's ends.
    'office.duct_run.',
    'office.fixtures.mechanical.',
    'office.fixtures.mount_height',
    'office.inspector.',
    'office.pin.',
    // EZD-3066: the inspector with nothing selected.
    'office.nothing_selected.',
    // EZD-3066: the answers of the project settings save a Nothing selected default makes (field and save refusals).
    'office.project_settings.address_required',
    'office.project_settings.default_required',
    'office.project_settings.name_required',
    'office.project_settings.permit_date_invalid',
    'office.project_settings.save_failed',
    'office.project_settings.too_long',
    'office.review.gap_back',
    'office.tools.gap.',
  ],
  'inspector-panel': [
    // EZD-516: the beam inspector's Client selections section.
    'office.beam_finish.',
    // EZD-1011: Make options A / B / C and the new options' names (inspector only, not every office page).
    'office.beam_options.',
    'office.code.',
    'office.code_object.',
  ],
  'lock-ui': [
    'office.customers.',
    'office.field_measure_request.',
    // EZD-2065: the lock banner, prompt and presence words, no longer in the editor page's first messages.
    'office.lock.',
    'office.new_project.address',
    'office.new_project.customer',
    'office.new_project.customer_line',
    'office.new_project.customer_more',
    'office.new_project.customer_none',
    'office.new_project.customer_placeholder',
    'office.new_project.name',
    'office.new_project.scope',
    'office.new_project.type',
    'office.new_project.type_',
    'office.project_settings.',
    'office.projects.load_error',
    'office.projects.no_match',
    'office.projects.search_label',
    'office.projects.search_placeholder',
    'office.scope_trades.',
    'office.switcher.',
  ],
  'my-profile': [
    'office.company.',
    'office.profile.',
  ],
  'new-project': [
    'office.company.',
    'office.customers.',
    'office.dxf.',
    'office.new_project.',
    'office.pdf_scale.',
    'office.property_record.',
    'office.scope_trades.',
    'office.supplier.',
    'office.upload.',
  ],
  'reference': [
    'office.reference.',
  ],
  // EZD-1106: the Render tab's setup (Step 1: angle), loaded when Render is first pressed; it reuses the 3D saved
  // views' title, mode lines and name prompt.
  'render-setup': [
    'office.render_setup.',
    'office.scene3d_layers.views.title',
    'office.scene3d_layers.views.mode_',
    'office.scene3d_layers.views.load_failed',
    'office.scene3d_layers.views.name_label',
    'office.scene3d_layers.views.name_default',
    'office.scene3d_layers.views.save_failed',
    // Model view's pointer surface and hint strip (lazy/scene-3d/Navigation3d.tsx).
    'office.scene3d_layers.cam.',
    // EZD-1108: Tap surface's finish picker (components/catalog/CatalogPicker.tsx).
    'office.catalog.categories',
    'office.catalog.empty',
    'office.catalog.line',
    'office.catalog.load_failed',
  ],
  // EZD-2065 (AC-EZD-2065-1): the room fields, floor tile, transitions and photos, loaded with the room fields (with
  // room-fields, room-fields-module.ts) rather than with the editor page. A list of its own: together with the room
  // Code section's messages (room-fields) one slice would hold more than a tenth of the catalog.
  'room-details': [
    'office.cabinets.tile.pattern.',
    'office.left_panel.',
    'office.pin.',
  ],
  'room-fields': [
    'office.code.',
    'office.code_object.',
  ],
  'send-dialog': [
    // EZD-1215: the composer's finish offer groups.
    'office.catalog.category.',
    'office.customers.',
    'office.field_measure_request.',
    'office.new_project.address',
    'office.new_project.customer',
    'office.new_project.customer_line',
    'office.new_project.customer_more',
    'office.new_project.customer_none',
    'office.new_project.customer_placeholder',
    'office.new_project.name',
    'office.new_project.scope',
    'office.new_project.type',
    'office.new_project.type_',
    'office.project_settings.',
    'office.scope_trades.',
    'office.send.',
    'office.share.',
    'office.sheets.set.client',
    'office.sheets.set.permit',
  ],
  'sheets-screen': [
    // EZD-611b: the Issue checklist shows the code check list.
    'office.check.',
    'office.check_detail.',
    'office.check_panel.',
    'office.issue.',
    'office.issue_checklist.',
    'office.property_record.',
    'office.revision_log.',
    // EZD-641: the issue checklist's Review list shows the scope of work match lines.
    'office.scope_match.',
    'office.sheets.',
  ],
  // EZD-1420: the Tasks tab, task list and task inspector, loaded when the Tasks tab first opens.
  'field-tasks': [
    'office.field_tasks.',
    'office.left_panel.room_type.',
  ],
  // EZD-1613: the Takeoff tab's screen (left panel part, table, inspector), loaded when the tab first opens; the
  // fixture and device kinds name the count lines; the waste inputs save through Project settings, whose refusals
  // name the office.project_settings keys below.
  'takeoff-screen': [
    'office.fixtures.detail.',
    'office.fixtures.kind.',
    'office.project_settings.address_required',
    'office.project_settings.default_required',
    'office.project_settings.name_required',
    'office.project_settings.permit_date_invalid',
    'office.project_settings.save_failed',
    'office.project_settings.too_long',
    'office.takeoff.',
  ],
  // EZD-1413: the field measurements review (left panel and inspector), loaded when it first opens; walls and openings
  // are named as the Conflicts panel names them, fixtures by kind; the Approve conflict list uses EZD-310's lines.
  'field-measurements': [
    'office.conflicts.object.',
    'office.field_measurements.',
    'office.fixtures.kind.',
    // Its rows' relative times (lib/notifications/time.ts).
    'office.notifications.time.',
    'office.review.conflict_',
    'office.review.corner_',
  ],
  // EZD-1414: the Field conflicts list (left panel), loaded when it first opens; objects are named as the field
  // measurements review names them.
  'field-conflicts': [
    'office.conflicts.object.',
    'office.field_conflicts.',
    // The deltas and lengths are written by the review screen's helpers (editor/field-measurements/review-ui.ts).
    'office.field_measurements.decide_failed',
    'office.field_measurements.object.',
    'office.fixtures.kind.',
    'office.notifications.time.',
  ],
  // EZD-2036: the Versions tab's Project history link, loaded with the tab, so the editor page sends nothing new.
  // EZD-2065: and the panel's own words, no longer in the editor page's first messages.
  'versions-panel': [
    'office.history.link',
    'office.versions.',
  ],
  // EZD-1005: the 3D Layers rows, loaded with the 3D scene on the first press of 3D.
  // EZD-1013: the phone 3D viewer, loaded on the phone notice's View in 3D.
  // EZD-1413: the bell list's own lines, loaded when the bell is first opened (pages/shared.ts BELL keeps the rest).
  'notification-panel': [
    'office.notifications.empty',
    'office.notifications.mark_all_read',
    'office.notifications.note_line',
    'office.notifications.read',
    'office.notifications.show_older',
    'office.notifications.time.',
    'office.notifications.unread',
  ],
  'phone-3d': [
    'field.phone3d.',
  ],
  'scene-3d-layers': [
    'office.scene3d_layers.',
    // EZD-3042: the ten model layers' names, the 3D Layers rows (editor/layers/model-layer-names.ts).
    'office.model_layers.',
    // EZD-1007: the 3D inspector's Finish picker (components/catalog/CatalogPicker.tsx).
    'office.catalog.categories',
    'office.catalog.empty',
    'office.catalog.line',
    'office.catalog.load_failed',
    // EZD-1714: the renders route's credit refusals (render_trial, render_extra_confirm).
    'office.render_setup.trial',
    'office.render_setup.extra.refused',
  ],
} as const satisfies Record<string, readonly string[]>;

export type MessageScreen = keyof typeof SCREEN_MESSAGES;
