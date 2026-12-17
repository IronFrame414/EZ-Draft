'use client';
// EZD-1006 (S07 Layout "Left panel: Saved views (count, thumbnail list)"; Controls "Save view" "prompts for a name",
// "Saved view row" "Click moves camera to the view. Row shows thumbnail, name, mode ... Selected state.", "Saved view
// rename / delete / update (not in mockup)" "Left panel row menu"; Permissions "Edit model. No edit lock needed.";
// board S07ThreeD; Q-0214, Q-0771; vault/build/assumptions/EZD-1006.md): the left panel's Saved views list and the
// toolbar's Save view button. Without Edit model the list still moves the camera, and Save view and the row menu are
// hidden (Q-0214). The name prompt is a small card under the button, in the toolbar's look (Q-0771 "saved-view
// menu"). Rename edits the name in its row; Delete asks first. EZD-2120 (S07 "Warn if a render or client gallery uses
// the view"): when renders use the view, the route refuses the first delete and a warning naming how many renders use
// it asks again; only that second press deletes it.
// EZD-2133 (a11y audit 2026-12-11 A16): the Save view prompt is the shared inline dialog, so closing it (Escape,
// Cancel or a save) puts focus back on Save view.
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactElement,
} from 'react';
import { InlineDialog } from '../../a11y/InlineDialog';
import { Icon } from '../../components/icon/Icon';
import { Menu, MenuItem } from '../../components/menu/Menu';
import { InlineError } from '../../components/states/InlineError';
import { useConfirm } from '../../components/states/ConfirmProvider';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import { modeLineOf, VIEW_NAME_MAX, type SavedView, type SavedViews } from './saved-views';
import toolbar from './Toolbar3d.module.css';
import styles from './SavedViews.module.css';

function useViews(views: SavedViews) {
  return useSyncExternalStore(views.subscribe, views.state, views.state);
}

function ModeLine({ view }: { view: SavedView }): ReactElement {
  const t = useT();
  const line = modeLineOf(view);
  const text =
    line.key === 'orbit'
      ? t('office.scene3d_layers.views.mode_orbit', { angle: line.angle })
      : line.key === 'walk'
        ? t('office.scene3d_layers.views.mode_walk', { eye: line.eye })
        : t('office.scene3d_layers.views.mode_ortho');
  return <span className={styles.mode}>{text}</span>;
}

function Thumb({ view }: { view: SavedView }): ReactElement {
  const [broken, setBroken] = useState(false);
  return (
    <span className={styles.thumb} aria-hidden="true">
      {view.thumbUrl !== null && !broken ? (
        // eslint-disable-next-line @next/next/no-img-element -- a 900 s signed Storage link, not a static asset
        <img
          src={view.thumbUrl}
          alt=""
          width={52}
          height={36}
          data-testid={`scene-3d-view-thumb-${view.id}`}
          onError={() => setBroken(true)}
        />
      ) : null}
    </span>
  );
}

function ViewRow({
  view,
  views,
  selected,
  canEdit,
  onGo,
}: {
  view: SavedView;
  views: SavedViews;
  selected: boolean;
  canEdit: boolean;
  onGo?: (id: string) => void;
}): ReactElement {
  const t = useT();
  const confirm = useConfirm();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(view.name);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (renaming) input.current?.select();
  }, [renaming]);

  const done = (ok: boolean) => setFailed(!ok);
  const rename = async (e?: FormEvent) => {
    e?.preventDefault();
    if (draft.trim() === '' || draft.trim() === view.name) {
      setRenaming(false);
      return;
    }
    const ok = await views.rename(view.id, draft);
    done(ok);
    if (ok) setRenaming(false);
  };
  const remove = async () => {
    const choice = await confirm({
      title: 'office.scene3d_layers.views.delete_title',
      message: 'office.scene3d_layers.views.delete_message',
      params: { name: view.name },
      confirmLabel: 'office.scene3d_layers.views.delete',
      tone: 'danger',
    });
    if (choice !== 'confirm') return;
    const r = await views.remove(view.id);
    if (typeof r === 'boolean') {
      done(r);
      return;
    }
    const again = await confirm({
      title: 'office.scene3d_layers.views.delete_title',
      message: 'office.scene3d_layers.views.delete_in_use',
      params: { name: view.name, count: r.inUse },
      confirmLabel: 'office.scene3d_layers.views.delete',
      tone: 'danger',
    });
    if (again !== 'confirm') return;
    done((await views.remove(view.id, { force: true })) === true);
  };

  return (
    <li
      className={`${styles.row} ${selected ? styles.selected : ''}`}
      data-testid={`scene-3d-view-${view.id}`}
      data-selected={selected ? 'true' : 'false'}
    >
      {renaming ? (
        <form className={styles.renameForm} onSubmit={rename}>
          <Thumb view={view} />
          <input
            ref={input}
            className={styles.renameInput}
            value={draft}
            maxLength={VIEW_NAME_MAX}
            aria-label={t('office.scene3d_layers.views.name_label')}
            data-testid="scene-3d-view-rename-input"
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => void rename()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setDraft(view.name);
                setRenaming(false);
              }
            }}
          />
        </form>
      ) : (
        <button
          type="button"
          className={styles.go}
          aria-pressed={selected}
          data-testid={`scene-3d-view-go-${view.id}`}
          onClick={() => {
            views.go(view.id);
            onGo?.(view.id);
          }}
        >
          <Thumb view={view} />
          <span className={styles.text}>
            <span className={styles.name}>{view.name}</span>
            <ModeLine view={view} />
          </span>
        </button>
      )}
      {canEdit && !renaming ? (
        <Menu
          label={t('office.scene3d_layers.views.menu', { name: view.name })}
          trigger={<Icon name="more_horiz" size={18} />}
          triggerClassName={`${styles.more} ${touch.target}`}
          triggerTestId={`scene-3d-view-menu-${view.id}`}
          contentClassName={styles.menu}
          contentTestId={`scene-3d-view-menu-content-${view.id}`}
        >
          <MenuItem
            className={styles.menuItem}
            testId="scene-3d-view-rename"
            onSelect={() => {
              setDraft(view.name);
              setRenaming(true);
            }}
          >
            {t('office.scene3d_layers.views.rename')}
          </MenuItem>
          <MenuItem
            className={styles.menuItem}
            testId="scene-3d-view-overwrite"
            onSelect={() => void views.overwrite(view.id).then(done)}
          >
            {t('office.scene3d_layers.views.overwrite')}
          </MenuItem>
          <MenuItem
            className={styles.menuItem}
            testId="scene-3d-view-delete"
            onSelect={() => void remove()}
          >
            {t('office.scene3d_layers.views.delete')}
          </MenuItem>
        </Menu>
      ) : null}
      {failed ? (
        <p className={styles.rowFailed} role="alert" data-testid="scene-3d-view-failed">
          {t('office.scene3d_layers.views.change_failed')}
        </p>
      ) : null}
    </li>
  );
}

// EZD-1013 (vault/build/assumptions/EZD-1013.md Settled "Saved views bottom sheet"): the phone sheet lists the same
// rows with `canEdit` false, and `onGo` closes the sheet after a row moves the camera.
export function SavedViewsList({
  views,
  canEdit,
  onGo,
}: {
  views: SavedViews;
  canEdit: boolean;
  onGo?: (id: string) => void;
}): ReactElement {
  const t = useT();
  const state = useViews(views);
  return (
    <section
      className={styles.views}
      data-testid="scene-3d-views"
      aria-labelledby="scene-3d-views-title"
      aria-busy={state.status === 'loading' ? true : undefined}
    >
      <div className={styles.head}>
        <h2 id="scene-3d-views-title" className={styles.title}>
          {t('office.scene3d_layers.views.title')}
        </h2>
        {state.status === 'ready' ? (
          <span className={styles.count} data-testid="scene-3d-views-count">
            {state.views.length}
          </span>
        ) : null}
      </div>
      {state.status === 'failed' ? (
        <div className={styles.failed}>
          <InlineError
            message="office.scene3d_layers.views.load_failed"
            onRetry={() => void views.load()}
          />
        </div>
      ) : state.status === 'ready' && state.views.length === 0 ? (
        <p className={styles.empty} data-testid="scene-3d-views-empty">
          {t('office.scene3d_layers.views.empty')}
        </p>
      ) : (
        <ul className={styles.list}>
          {state.views.map((v) => (
            <ViewRow
              key={v.id}
              view={v}
              views={views}
              selected={state.selected === v.id}
              canEdit={canEdit}
              onGo={onGo}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

// The toolbar's Save view: opens the name prompt; Save sends the camera now. A failed save keeps the prompt open with
// its message.
export function SaveViewButton({ views }: { views: SavedViews }): ReactElement {
  const t = useT();
  const state = useViews(views);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) input.current?.select();
  }, [open]);

  const show = () => {
    setName(t('office.scene3d_layers.views.name_default', { n: state.views.length + 1 }));
    setFailed(false);
    setOpen(true);
  };
  const close = () => {
    setOpen(false);
    setBusy(false);
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || name.trim() === '') return;
    setBusy(true);
    setFailed(false);
    const ok = await views.save(name);
    setBusy(false);
    if (ok) setOpen(false);
    else setFailed(true);
  };

  return (
    <span className={styles.saveWrap}>
      <button
        ref={opener}
        type="button"
        className={toolbar.tool}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-testid="scene-3d-save-view"
        onClick={() => (open ? close() : show())}
      >
        <svg
          className={toolbar.toolIcon}
          viewBox="0 0 16 16"
          width={16}
          height={16}
          aria-hidden="true"
        >
          <path d="M4 2.5h5M4 2.5v11l4-2.5 4 2.5V7.5M12 1.5v4M10 3.5h4" />
        </svg>
        {t('office.scene3d_layers.views.save')}
      </button>
      {open ? (
        <InlineDialog
          asChild
          onClose={close}
          modal={false}
          returnTo={() => opener.current}
          aria-label={t('office.scene3d_layers.views.save')}
        >
          <form className={styles.prompt} data-testid="scene-3d-save-view-prompt" onSubmit={submit}>
            <label className={styles.promptLabel}>
              {t('office.scene3d_layers.views.name_label')}
              <input
                ref={input}
                className={styles.promptInput}
                value={name}
                maxLength={VIEW_NAME_MAX}
                data-testid="scene-3d-save-view-name"
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            {failed ? (
              <p
                className={styles.promptFailed}
                role="alert"
                data-testid="scene-3d-save-view-failed"
              >
                {t('office.scene3d_layers.views.save_failed')}
              </p>
            ) : null}
            <div className={styles.promptButtons}>
              <button type="button" className={styles.secondary} onClick={close}>
                {t('common.cancel')}
              </button>
              <button
                type="submit"
                className={styles.primary}
                disabled={busy || name.trim() === ''}
                data-testid="scene-3d-save-view-submit"
              >
                {t('office.scene3d_layers.views.save')}
              </button>
            </div>
          </form>
        </InlineDialog>
      ) : null}
    </span>
  );
}
