'use client';
// EZD-703 (S13 Rail: Viewport "Add or edit a viewport; set scale per viewport", "Plans 1/4\", elevations 1/2\"
// default"; S13 Permissions "Edit sheets (viewports ...): Edit model, plus edit lock"; S13 States "View-only":
// annotation tools disabled): the open sheet's viewports, each with its type, view, floor and scale. With Edit model
// and the lock each is a picker and the sheet can gain or lose a viewport; otherwise the same rows are read only.
// The sheet rail comes with EZD-704, so the tool sits in the left panel under the sheet list until then
// (vault/build/assumptions/EZD-703.md).
// EZD-707 (R24 "any other wall is added with Add elevation"; AC-EZD-707-3): with Edit model and the lock, the sheet's
// first elevation viewport carries an Add elevation picker of the floor's walls it does not draw yet; picking one
// adds that wall's elevation to the sheet.
// EZD-2146 (S13 Rail: Viewport "Add or edit a viewport"; AC-EZD-2146-2): Viewport on the sheet rail starts this tool:
// each press brings the section into view and puts the focus on Add viewport (on the section when it has none).
// EZD-3095 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export"; AC-EZD-3095-2, -4): with Edit model and the
// lock, Add 3D line drawing opens a small form (PlaceForm.tsx View3dPlaceForm) choosing one of the project's saved 3D
// views; Place adds it to the open sheet as a '3d' viewport. A 3D viewport's row shows its saved view (a picker with
// the lock) and its floor; a deleted saved view is said so in the row while the viewport draws empty.
import { useEffect, useRef, type ReactElement } from 'react';
import {
  SHEET_VIEWS,
  VIEWPORT_KINDS,
  VIEWPORT_SCALES,
  type SheetView,
  type ViewportKind,
  type ViewportScale,
} from '@ezdraft/geometry';
import { useT } from '../../lib/messages';
import { newViewport, viewportScaleLabel } from '../../lib/sheets/viewport';
import { View3dPlaceForm } from './PlaceForm';
import type { MessageKey } from '../../server/messages/catalog';
import type { SheetsScreen } from './sheets-screen-store';
import { useSheetsScreen } from './use-sheets-screen';
import styles from './SheetsScreen.module.css';

const KIND_KEYS: Record<ViewportKind, MessageKey> = {
  plan: 'office.sheets.add.plan',
  elevation: 'office.sheets.add.elevation',
  '3d': 'office.sheets.add.3d',
};
// The kinds a plan or elevation viewport can change to: a 3D line drawing is added with its saved view instead.
const MODEL_KINDS = VIEWPORT_KINDS.filter((k) => k !== '3d');

const VIEW_KEYS: Record<SheetView, MessageKey> = {
  existing: 'office.sheets.viewport.view.existing',
  demo: 'office.sheets.viewport.view.demo',
  proposed: 'office.sheets.viewport.view.proposed',
};

export function ViewportTool({ screen, canEdit }: { screen: SheetsScreen; canEdit: boolean }): ReactElement | null {
  const t = useT();
  const state = useSheetsScreen(screen);
  const sheet = state.open;
  const sectionRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const calls = state.viewportCalls;
  const seen = useRef(calls);
  useEffect(() => {
    if (calls === seen.current) return;
    seen.current = calls;
    const target = addRef.current ?? sectionRef.current;
    target?.scrollIntoView?.({ block: 'nearest' });
    target?.focus();
  }, [calls]);
  if (state.load !== 'ready' || sheet === null) return null;
  const lowest = state.floors[0]?.id ?? '';
  const firstElevation = state.viewports.findIndex((v) => v.kind === 'elevation');
  return (
    <section
      ref={sectionRef}
      tabIndex={-1}
      className={styles.viewports}
      aria-label={t('office.sheets.viewports')}
      data-testid="sheet-viewports"
    >
      <h3 className={styles.groupLabel}>{t('office.sheets.viewports')}</h3>
      {state.viewports.length === 0 ? <p className={styles.note}>{t('office.sheets.viewport.none')}</p> : null}
      {state.viewports.map((vp, i) => {
        const floor = state.floors.some((f) => f.id === vp.level) ? vp.level! : lowest;
        const is3d = vp.kind === '3d';
        const views = state.savedViews.views;
        const missing =
          is3d &&
          vp.savedView !== undefined &&
          state.savedViews.status === 'ready' &&
          !views.some((v) => v.id.toLowerCase() === vp.savedView!.toLowerCase());
        return (
          <div key={vp.id ?? `default-${i}`} className={styles.viewport} data-testid={`sheet-viewport-${i}`}>
            <label className={styles.viewportField}>
              <span>{t('office.sheets.viewport.kind')}</span>
              <select
                value={vp.kind}
                disabled={!canEdit || is3d}
                data-testid={`sheet-viewport-${i}-kind`}
                onChange={(e) => screen.editViewport({ kind: 'update', index: i, patch: { kind: e.target.value as ViewportKind } })}
              >
                {(is3d ? (['3d'] as const) : MODEL_KINDS).map((k) => (
                  <option key={k} value={k}>
                    {t(KIND_KEYS[k])}
                  </option>
                ))}
              </select>
            </label>
            {is3d ? (
              <label className={styles.viewportField}>
                <span>{t('office.sheets.viewport.saved_view')}</span>
                <select
                  value={vp.savedView ?? ''}
                  disabled={!canEdit}
                  data-testid={`sheet-viewport-${i}-saved-view`}
                  onChange={(e) =>
                    screen.editViewport({ kind: 'update', index: i, patch: { savedView: e.target.value } })
                  }
                >
                  {missing || !views.some((v) => v.id === vp.savedView) ? (
                    <option value={vp.savedView ?? ''} disabled>
                      {missing ? t('office.sheets.viewport.saved_view_missing') : '—'}
                    </option>
                  ) : null}
                  {views.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {missing ? (
              <p className={styles.note} role="status" data-testid={`sheet-viewport-${i}-missing`}>
                {t('office.sheets.viewport.saved_view_missing')}
              </p>
            ) : null}
            {is3d ? null : (
            <label className={styles.viewportField}>
              <span>{t('office.sheets.viewport.view')}</span>
              <select
                value={vp.view}
                disabled={!canEdit}
                data-testid={`sheet-viewport-${i}-view`}
                onChange={(e) => screen.editViewport({ kind: 'update', index: i, patch: { view: e.target.value as SheetView } })}
              >
                {SHEET_VIEWS.map((v) => (
                  <option key={v} value={v}>
                    {t(VIEW_KEYS[v])}
                  </option>
                ))}
              </select>
            </label>
            )}
            {state.floors.length > 1 ? (
              <label className={styles.viewportField}>
                <span>{t('office.sheets.viewport.floor')}</span>
                <select
                  value={floor}
                  disabled={!canEdit}
                  data-testid={`sheet-viewport-${i}-floor`}
                  onChange={(e) => screen.editViewport({ kind: 'update', index: i, patch: { level: e.target.value } })}
                >
                  {state.floors.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {is3d ? null : (
            <label className={styles.viewportField}>
              <span>{t('office.sheets.viewport.scale')}</span>
              <select
                value={vp.scale}
                disabled={!canEdit}
                data-testid={`sheet-viewport-${i}-scale`}
                onChange={(e) => screen.editViewport({ kind: 'update', index: i, patch: { scale: e.target.value as ViewportScale } })}
              >
                {VIEWPORT_SCALES.map((s) => (
                  <option key={s} value={s}>
                    {viewportScaleLabel(s)}
                  </option>
                ))}
              </select>
            </label>
            )}
            {canEdit && i === firstElevation ? (
              <label className={styles.viewportField}>
                <span>{t('office.sheets.viewport.add_elevation')}</span>
                <select
                  value=""
                  data-testid="sheet-elevation-add"
                  disabled={state.elevationWalls.length === 0}
                  onChange={(e) => {
                    if (e.target.value !== '') screen.addElevation(e.target.value);
                  }}
                >
                  <option value="">{t('office.sheets.viewport.add_elevation')}</option>
                  {state.elevationWalls.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.number === null
                        ? t('office.sheets.viewport.wall_unnumbered')
                        : t('office.sheets.viewport.wall', { number: w.number })}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {canEdit ? (
              <button
                type="button"
                className={styles.viewportRemove}
                data-testid={`sheet-viewport-${i}-remove`}
                onClick={() => screen.editViewport({ kind: 'remove', index: i })}
              >
                {t('office.sheets.viewport.remove')}
              </button>
            ) : null}
          </div>
        );
      })}
      {canEdit ? (
        <button
          ref={addRef}
          type="button"
          className={styles.add}
          data-testid="sheet-viewport-add"
          onClick={() => screen.editViewport({ kind: 'add', viewport: newViewport(sheet) })}
        >
          {t('office.sheets.viewport.add')}
        </button>
      ) : null}
      {canEdit && !state.place3d ? (
        <button
          type="button"
          className={styles.add}
          data-testid="sheet-viewport-add-3d"
          onClick={() => screen.startPlace3d()}
        >
          {t('office.sheets.viewport.add_3d')}
        </button>
      ) : null}
      {canEdit && state.place3d ? (
        <View3dPlaceForm
          status={state.savedViews.status}
          views={state.savedViews.views}
          onPlace={(id) => screen.place3d(id)}
          onCancel={() => screen.cancelPlace3d()}
        />
      ) : null}
    </section>
  );
}
