'use client';

// EZD-721 (04 Header card "Export | Opens export menu (section 7)"; 08 Exports; Q-0098 `download` icon; Q-0055 icon
// only below the desktop width; Q-0769 built in the style of the nearest approved menu): the header's Export button
// and the list of outputs under it. The caller draws it only for a member who may export (AC-EZD-721-1). The entries
// load on the first press (`load`, with their messages, so the page sends none of them); the list opens once they are
// there, and an empty list draws no menu. An entry is pressed once at a time: it stays disabled while its export runs.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { HeaderButton } from './HeaderButton';
import styles from './ExportMenu.module.css';

export type ExportEntry = {
  readonly id: string;
  readonly label: string;
  /** Runs the export; the entry is disabled until the promise settles. */
  readonly run: () => Promise<void> | void;
};

/** Loads the entries' code and messages; answers a reader of the entries, called while the menu is open. */
export type ExportEntriesLoad = () => Promise<() => readonly ExportEntry[]>;

export function ExportMenu({ load }: { load: ExportEntriesLoad }): ReactElement {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [entriesOf, setEntriesOf] = useState<(() => readonly ExportEntry[]) | null>(null);
  const [busy, setBusy] = useState<ReadonlySet<string>>(() => new Set());
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (wrap.current !== null && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    if (entriesOf !== null) {
      setOpen(true);
      return;
    }
    // A failed load leaves the menu closed; the next press tries again.
    load().then(
      (read) => {
        setEntriesOf(() => read);
        setOpen(true);
      },
      () => {},
    );
  };
  const entries = open && entriesOf !== null ? entriesOf() : [];

  const press = (entry: ExportEntry) => {
    setOpen(false);
    setBusy((b) => new Set(b).add(entry.id));
    const done = () =>
      setBusy((b) => {
        const next = new Set(b);
        next.delete(entry.id);
        return next;
      });
    Promise.resolve()
      .then(() => entry.run())
      .then(done, done);
  };

  return (
    <div className={styles.wrap} ref={wrap}>
      <HeaderButton
        ref={button}
        icon="download"
        data-testid="header-export"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        {t('office.header.export')}
      </HeaderButton>
      {open && entries.length > 0 ? (
        <div className={styles.menu} role="menu" aria-label={t('office.header.export')} data-testid="export-menu">
          {entries.map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="menuitem"
              className={styles.item}
              data-export={entry.id}
              disabled={busy.has(entry.id)}
              onClick={() => press(entry)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
