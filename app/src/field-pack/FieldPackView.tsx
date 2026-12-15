'use client';
// EZD-1404 (S17 Layout "Phone 390x844. Not the editor shell"; Controls "Revision badge", "Project title / subtitle",
// "Room chips", "Tab: Plan / 3D / Measure / Tasks / Photo"; States "No set sent yet"; board S17Field): the field
// pack's phone shell. Header: offline icon and revision badge (tap shows the revision note and date), project title,
// subtitle "Field pack · issued <date> · A3.0 Proposed plan" (S17 Decision 9), room chips with All; tab bar Plan,
// 3D, Measure, Tasks (open count), Photo (hidden without Photo notes). No Back to EZ Binder in v1 (Q-0190, Q-0401).
// The tab contents are EZD-1405 (Plan, 3D), EZD-1406 (Measure), EZD-1409 (Tasks) and EZD-1410 (Photo).
// EZD-1409: the Tasks tab (TasksPanel) shows the pack's tasks with this phone's checks, photos and edits laid over
// them (tasks-view.ts); the tab badge counts the open ones.
// EZD-1405: the Plan tab (PlanPanel: the drawing, its Layers sheet, elevations, finishes, detail bubbles) and the 3D tab
// (View3dPanel, loaded on the tab's first tap: LazyPart.tsx); both follow the room chip. The Layers switches live here
// for this visit (plan-layers.ts). The Tasks tab's panel loads on its first tap too, which keeps the page's first
// download within its budget (11 Budgets download.field-pack).
// EZD-1406: the Measure tab (MeasurePanel), loaded on its first tap too; it follows the room chip and the Layers
// switches, and compares with the tolerance the pack carries.
// EZD-1424: the Measure tab's Field measure button opens the project's Field measure screen.
// EZD-1411: the Measure sheet's Save PDF is told which PDF is this pack's (`pdf`: the project, the issue, the language).
// EZD-1410: the Photo tab (PhotoPanel, loaded on its first tap; shown only with Photo notes). The photo pins the plans
// draw are the pack's and this phone's still queued ones (photo-pins.ts planPins).
// EZD-2141 (Q-0926): the panel carries the height of the space between the header and the tab bar as
// --field-free-height, so on a screen larger than a phone the plan canvas can fill it (plan/FieldPlan.module.css).
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Disclaimer } from '../components/disclaimer/Disclaimer';
import { Icon } from '../components/icon/Icon';
import { PhoneFrame } from '../components/phone/PhoneFrame';
import { PhoneHeader } from '../components/phone/PhoneHeader';
import { useT } from '../lib/messages';
import type { Language } from '../lib/messages/types';
import type { FieldPackView as PackData, SendCan } from './types';
import { ALL_ROOMS, packDate, packTitle, packTabs, type FieldPackTab } from './pack-view';
import { NO_OVERLAY, openCount, overlayTasks, type TaskOverlay } from './tasks-view';
import type { TaskDeps } from './task-actions';
import type { TaskActions } from './TasksPanel';
import { PlanPanel } from './PlanPanel';
import { DEFAULT_LAYERS, toggleLayer, type FieldLayer } from './plan-layers';
import { LazyPart, measureModule, photoPanelModule, tasksPanelModule, view3dModule } from './LazyPart';
import { planPins, type PlanPin } from './photo-pins';
import type { FieldSync } from '../lib/outbox/field-sync';
import type { Phone3dModule } from './View3dPanel';
import { Skeleton } from '../components/states/Skeleton';
import type { LazyModule } from '../lib/lazy/lazy-module';
import styles from './FieldPack.module.css';

const NO_PINS: readonly PlanPin[] = [];
// EZD-2141: the custom property the plan canvas reads (plan/FieldPlan.module.css).
const FREE_HEIGHT = '--field-free-height';

const TAB_ICON: Record<FieldPackTab, Parameters<typeof Icon>[0]['name']> = {
  plan: 'grid_on',
  '3d': 'category',
  measure: 'straighten',
  tasks: 'assignment',
  photo: 'photo_camera',
};

export function FieldPackView({
  data,
  language,
  canPhoto,
  icon,
  initialTab = 'plan',
  initialRoom = ALL_ROOMS,
  overlay = NO_OVERLAY,
  taskActions = null,
  taskDeps = null,
  senderFailed = false,
  phone3dModule,
  initialLayers = DEFAULT_LAYERS,
  projectId = '',
  sendCan,
  localPins = NO_PINS,
  onRetryPin = null,
  fieldSync = null,
}: {
  data: PackData;
  language: Language;
  canPhoto: boolean;
  // The header's offline status icon.
  icon?: ReactNode;
  initialTab?: FieldPackTab;
  initialRoom?: string;
  overlay?: TaskOverlay;
  // The task row controls, ready made (tests); null leaves them to `taskDeps`.
  taskActions?: TaskActions | null;
  // EZD-1405: the screen's state for the task row controls, which are made when the Tasks tab loads (TasksTab.tsx);
  // null (and no `taskActions`) shows the tasks with no controls.
  taskDeps?: TaskDeps | null;
  // EZD-2025 (AC-EZD-2025-4): the field sender could not start; the Tasks tab says why its controls are missing.
  senderFailed?: boolean;
  // EZD-1405: tests give the 3D tab's lazy module; the app loads it.
  phone3dModule?: LazyModule<Phone3dModule>;
  initialLayers?: ReadonlySet<FieldLayer>;
  // EZD-1405: the project, for the 3D viewer's View in AR.
  projectId?: string;
  // EZD-1407 (S17 Permissions "Flag conflict to office: Flag conflict. Send measurement: Send field measurement";
  // "Controls the user lacks are hidden"): which of the Measure sheet's two buttons this member holds; neither when
  // left out. The Measure tab's own wiring (its PDF, Field measure address, tolerance) is made in the part that loads
  // with the tab (MeasurePanel.tsx MeasureTab), not in the page's first download.
  sendCan?: SendCan;
  // EZD-1410: this phone's photo pins still queued (FieldPackScreen reads them from the queue), and Retry for one.
  localPins?: readonly PlanPin[];
  onRetryPin?: ((pin: PlanPin) => void) | null;
  // EZD-1410: the screen's field sender, for Save pin.
  fieldSync?: FieldSync | null;
}) {
  const t = useT();
  const [tab, setTab] = useState<FieldPackTab>(initialTab);
  const [room, setRoom] = useState(initialRoom);
  const [noteOpen, setNoteOpen] = useState(false);
  const [layers, setLayers] = useState<ReadonlySet<FieldLayer>>(initialLayers);
  const onToggle = useCallback((layer: FieldLayer) => setLayers((on) => toggleLayer(on, layer)), []);
  const toPlan = useCallback(() => setTab('plan'), []);
  const panelId = useId();
  const pack = data.pack;
  const panel = useRef<HTMLElement | null>(null);
  const hasPack = pack !== null;
  useEffect(() => {
    const el = panel.current;
    const main = el?.parentElement ?? null;
    if (el === null || main === null || typeof ResizeObserver === 'undefined') return;
    const set = () => el.style.setProperty(FREE_HEIGHT, `${main.clientHeight}px`);
    set();
    const o = new ResizeObserver(set);
    o.observe(main);
    return () => o.disconnect();
  }, [hasPack]);
  const title = packTitle(data.projectName, data.clientName);

  if (pack === null) {
    return (
      <PhoneFrame header={<PhoneHeader title={title} end={icon} />}>
        <div className={styles.empty} data-testid="field-pack" data-state="none">
          <p className={styles.emptyText}>{t('field.pack.none')}</p>
        </div>
        <Disclaimer placement="page" />
      </PhoneFrame>
    );
  }

  const revision = pack.revision;
  const badge =
    revision === null ? null : (
      <button
        type="button"
        className={styles.badge}
        aria-expanded={noteOpen}
        data-testid="revision-badge"
        onClick={() => setNoteOpen((o) => !o)}
      >
        {t(revision.kind === 'rev' ? 'field.pack.rev' : 'field.pack.version', { n: revision.no })}
      </button>
    );
  const tasks = overlayTasks(pack.tasks ?? [], overlay);
  const open = pack.tasks === undefined ? pack.openTasks : openCount(tasks);
  const tabs = packTabs({ canPhoto });
  const current = tabs.includes(tab) ? tab : 'plan';
  const pins = planPins(pack.pins, localPins);

  return (
    <PhoneFrame
      header={
        <PhoneHeader
          title={title}
          subtitle={[
            t('field.pack.label'),
            t('field.pack.issued', { date: packDate(pack.issuedAt, language, false) }),
            t('field.pack.sheet_default'),
          ]}
          end={
            <span className={styles.headerEnd}>
              {icon}
              {badge}
            </span>
          }
          below={
            <>
              {noteOpen ? (
                <div className={styles.note} role="note" data-testid="revision-note">
                  <p className={styles.noteDate}>
                    {t('field.pack.revision_issued', {
                      date: packDate(pack.issuedAt, language, true),
                    })}
                  </p>
                  <p className={styles.noteText}>{pack.note ?? t('field.pack.revision_no_note')}</p>
                </div>
              ) : null}
              <div className={styles.chips} role="group" aria-label={t('field.pack.rooms')}>
                {[{ id: ALL_ROOMS, name: t('field.pack.all_rooms') }, ...pack.rooms].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    className={r.id === room ? `${styles.chip} ${styles.chipOn}` : styles.chip}
                    aria-pressed={r.id === room}
                    data-room={r.id}
                    onClick={() => setRoom(r.id)}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            </>
          }
        />
      }
      footer={
        <nav
          className={styles.tabBar}
          role="tablist"
          aria-label={t('field.pack.tabs')}
          onKeyDown={(e) => {
            // Audit 2026-11-27 A13 (WAI-ARIA tabs): arrows move to the next tab and open it; Home and End go to the ends.
            const at = tabs.indexOf(current);
            const to =
              e.key === 'ArrowRight'
                ? (at + 1) % tabs.length
                : e.key === 'ArrowLeft'
                  ? (at - 1 + tabs.length) % tabs.length
                  : e.key === 'Home'
                    ? 0
                    : e.key === 'End'
                      ? tabs.length - 1
                      : null;
            if (to === null) return;
            e.preventDefault();
            const next = tabs[to] as FieldPackTab;
            setTab(next);
            e.currentTarget.querySelector<HTMLElement>(`[data-tab="${next}"]`)?.focus();
          }}
        >
          {tabs.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === current}
              aria-controls={panelId}
              tabIndex={k === current ? 0 : -1}
              // Audit 2026-11-27 A13: the open-task count is part of the tab's name.
              aria-label={
                k === 'tasks' && open > 0 ? t('field.pack.tasks_tab_open', { count: open }) : undefined
              }
              className={k === current ? `${styles.tab} ${styles.tabOn}` : styles.tab}
              data-tab={k}
              onClick={() => setTab(k)}
            >
              <span className={styles.tabIcon}>
                <Icon name={TAB_ICON[k]} size={22} />
                {k === 'tasks' && open > 0 ? (
                  <span className={styles.count} data-testid="open-tasks" aria-hidden="true">
                    {open}
                  </span>
                ) : null}
              </span>
              {t(`field.pack.tab.${k}`)}
            </button>
          ))}
        </nav>
      }
    >
      <section
        ref={panel}
        className={styles.panel}
        role="tabpanel"
        id={panelId}
        aria-label={t(`field.pack.tab.${current}`)}
        data-testid="field-pack"
        data-state="ready"
        data-tab={current}
        data-room={room}
      >
        {current === 'plan' ? (
          <PlanPanel
            model={pack.model}
            room={room}
            layers={layers}
            onToggle={onToggle}
            pins={pins}
            projectId={projectId}
            onRetryPin={onRetryPin}
          />
        ) : null}
        {current === '3d' ? (
          <LazyPart
            module={view3dModule}
            failed="field.phone3d.load_failed"
            busy={<Skeleton height="560px" radius="md" />}
          >
            {(m) => (
              <m.View3dPanel
                projectId={projectId}
                title={title}
                model={pack.model}
                room={room}
                onPlan={toPlan}
                {...(phone3dModule === undefined ? {} : { module: phone3dModule })}
              />
            )}
          </LazyPart>
        ) : null}
        {current === 'measure' ? (
          <LazyPart
            module={measureModule}
            failed="field.pack.load_failed"
            busy={<Skeleton height="560px" radius="md" />}
          >
            {(m) => (
              <m.MeasureTab
                pack={pack}
                projectId={projectId}
                language={language}
                room={room}
                layers={layers}
                onToggle={onToggle}
                sendCan={sendCan}
              />
            )}
          </LazyPart>
        ) : null}
        {current === 'tasks' ? (
          <LazyPart module={tasksPanelModule} failed="field.pack.load_failed">
            {(m) => (
              <m.TasksTab
                deps={taskDeps}
                tasks={tasks}
                room={room}
                language={language}
                canPhoto={canPhoto}
                actions={taskActions}
                senderFailed={senderFailed}
                projectId={projectId}
              />
            )}
          </LazyPart>
        ) : null}
        {current === 'photo' ? (
          <LazyPart
            module={photoPanelModule}
            failed="field.pack.load_failed"
            busy={<Skeleton height="560px" radius="md" />}
          >
            {(m) => (
              <m.PhotoPanel
                pack={pack}
                projectId={projectId}
                room={room}
                layers={layers}
                onToggle={onToggle}
                pins={pins}
                fieldSync={fieldSync}
              />
            )}
          </LazyPart>
        ) : null}
      </section>
      <Disclaimer placement="page" />
    </PhoneFrame>
  );
}
