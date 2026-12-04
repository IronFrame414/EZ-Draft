'use client';
// EZD-907 (S11 Tab: Markup "List of clouds, comments, pins", Layer row: Markup "Eye toggles markup layer. Shows '2
// clouds · 3 pins'"; AC-EZD-907-3; vault/build/assumptions/EZD-907.md Settled "Markup tab and This project row"): the
// reference panel's Markup tab and the This project Markup row. The tab lists every markup of the reference grouped
// Clouds, Comments, Arrows, Text, Dimensions; a comment row shows its number, author and text, other rows their kind
// and text (a dimension its length). A row click selects the markup and zooms to it.
// EZD-2037 (AC-EZD-2037-2): the project's plan sketches are a last group, Sketches, each row "Sketch".
import { useSyncExternalStore, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import touch from '../../styles/touch.module.css';
import {
  dimLabel,
  firstName,
  groupMarkups,
  isPlanSketch,
  markupAnchor,
  markupCounts,
  type Markup,
  type MarkupKind,
} from './markup';
import type { MarkupStore } from './markup-store';
import { applyAlignment } from './alignment';
import type { ReferenceView } from './reference-view';
import styles from './ReferencePanel.module.css';
import markupStyles from './Markup.module.css';

const GROUP: Record<MarkupKind, MessageKey> = {
  cloud: 'office.reference.group_cloud',
  comment: 'office.reference.group_comment',
  arrow: 'office.reference.group_arrow',
  text: 'office.reference.group_text',
  dim: 'office.reference.group_dim',
  cabinet_tag: 'office.reference.group_cabinet_tag',
  sketch: 'office.reference.group_sketch',
};

export const TOOL_NAME: Record<MarkupKind, MessageKey> = {
  cloud: 'office.reference.tool_cloud',
  comment: 'office.reference.tool_comment',
  arrow: 'office.reference.tool_arrow',
  text: 'office.reference.tool_text',
  dim: 'office.reference.tool_dim',
  cabinet_tag: 'office.reference.tool_cabinet_tag',
  sketch: 'office.tool.sketch',
};

export function useMarkupState(store: MarkupStore) {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** This project's Markup row: eye and "{c} clouds · {p} pins". */
export function MarkupRow(props: {
  store: MarkupStore;
  eyeButton: (o: {
    on: boolean;
    name: string;
    testId: string;
    onClick: () => void;
  }) => ReactElement;
}): ReactElement {
  const t = useT();
  const s = useMarkupState(props.store);
  const name = t('office.reference.markup_row');
  const counts = markupCounts(s.markups);
  return (
    <div
      className={`${styles.layer} ${s.eye ? '' : styles.off}`}
      data-testid="reference-row-markup"
    >
      {props.eyeButton({
        on: s.eye,
        name,
        testId: 'reference-eye-markup',
        onClick: () => props.store.setEye(!s.eye),
      })}
      <span className={styles.swatch} style={{ background: 'var(--ez-red)' }} />
      <span className={styles.name}>{name}</span>
      <span className={styles.count} data-testid="reference-markup-count">
        {`${t('office.reference.markup_clouds', { count: counts.clouds })} · ${t('office.reference.markup_pins', { count: counts.pins })}`}
      </span>
    </div>
  );
}

/** The bubble's head, "{author} · {n}" (board "Josh · 1"); the number alone when the author has no name. */
export function bubbleHead(
  m: Pick<Markup, 'authorName' | 'number'>,
  t: ReturnType<typeof useT>,
): string {
  const who = firstName(m.authorName);
  const n = m.number ?? 0;
  return who === '' ? String(n) : t('office.reference.markup_bubble', { author: who, number: n });
}

function rowText(m: Markup, t: ReturnType<typeof useT>): string {
  if (m.kind === 'comment') {
    // The number is the row's badge: the author and the text follow.
    const who = firstName(m.authorName);
    return [who, m.text ?? ''].filter((x) => x !== '').join(' · ');
  }
  const kind = t(TOOL_NAME[m.kind]);
  if (m.kind === 'dim' && typeof m.geometry.length === 'number')
    return `${kind} ${dimLabel(m.geometry.length)}`;
  return m.text ? `${kind} ${m.text}` : kind;
}

export function MarkupTab(props: { store: MarkupStore; view: ReferenceView }): ReactElement {
  const t = useT();
  const { store, view } = props;
  const s = useMarkupState(store);
  const groups = groupMarkups(s.markups);
  return (
    <div className={styles.body} role="tabpanel" data-testid="reference-markup">
      {groups.length === 0 ? (
        <p className={markupStyles.empty} data-testid="reference-markup-empty">
          {s.status === 'ready' ? t('office.reference.markup_empty') : null}
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.kind} data-testid={`reference-markup-group-${g.kind}`}>
            <span className={styles.lbl}>{t(GROUP[g.kind])}</span>
            <div className={styles.list} role="list">
              {g.items.map((m) => (
                <div role="listitem" key={m.id} className={styles.item}>
                  <button
                    type="button"
                    className={`${markupStyles.row} ${touch.target} ${s.selected === m.id ? styles.selected : ''}`}
                    data-testid={`reference-markup-row-${m.id}`}
                    data-kind={m.kind}
                    aria-pressed={s.selected === m.id}
                    onClick={() => {
                      store.select(m.id);
                      const at = markupAnchor(m);
                      // EZD-2037: a sketch is in plan coordinates already.
                      if (at !== null)
                        store.focus(
                          isPlanSketch(m) ? at : applyAlignment(view.get().alignment, at),
                        );
                    }}
                  >
                    {m.kind === 'comment' ? (
                      <span className={markupStyles.pinBadge}>{m.number}</span>
                    ) : null}
                    <span className={markupStyles.rowText}>{rowText(m, t)}</span>
                  </button>
                </div>
              ))}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
