'use client';

// EZD-917 (S12 Controls "Tag filter chip: All / Flagged (n) | Filters tag list", "Tag row | Click selects the tag in
// rendering, plan box, and inspector. Shows code, location, link or error icon. | Flagged rows amber", "Linked / flagged
// counts | Left panel footer | 13 linked · 2 flagged"; board S12 left panel; vault/build/assumptions/EZD-917.md Settled
// "Flagged in the tag list"): the open file's tags under the Supplier files list.
import { useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import { isFlagged, tagCounts, type SupplierTag } from '../../lib/supplier/tags';
import { Icon } from '../icon/Icon';
import styles from './SupplierTags.module.css';

export function SupplierTagList({
  tags,
  selectedId,
  onSelect,
  locationOf,
}: {
  tags: readonly SupplierTag[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  // The row's location: the linked box's run and place ("Back wall run · box 3"); null before a link.
  locationOf: (tag: SupplierTag) => string | null;
}): ReactElement {
  const t = useT();
  const [flaggedOnly, setFlaggedOnly] = useState(false);
  const counts = tagCounts(tags);
  const shown = flaggedOnly ? tags.filter(isFlagged) : tags;
  return (
    <section className={styles.tagList} data-testid="supplier-tag-list">
      <div className={styles.tagListHeader}>
        <h3 className={styles.tagListTitle}>{t('office.supplier.tags_title', { n: tags.length })}</h3>
        <div className={styles.chips} role="group">
          <button
            type="button"
            className={styles.chip}
            aria-pressed={!flaggedOnly}
            data-testid="supplier-tag-filter-all"
            onClick={() => setFlaggedOnly(false)}
          >
            {t('office.supplier.filter_all')}
          </button>
          <button
            type="button"
            className={styles.chip}
            aria-pressed={flaggedOnly}
            data-testid="supplier-tag-filter-flagged"
            onClick={() => setFlaggedOnly(true)}
          >
            {t('office.supplier.filter_flagged', { n: counts.flagged })}
          </button>
        </div>
      </div>
      <ul className={styles.tagRows}>
        {shown.map((tag) => (
          <li key={tag.id}>
            <button
              type="button"
              className={styles.tagRow}
              data-testid="supplier-tag-row"
              data-tag-id={tag.id}
              data-status={tag.status}
              data-flagged={isFlagged(tag) ? 'true' : undefined}
              aria-current={tag.id === selectedId ? 'true' : undefined}
              onClick={() => onSelect(tag.id)}
            >
              <span className={styles.tagRowCode}>{tag.code}</span>
              <span className={styles.tagRowWhere}>{locationOf(tag) ?? ''}</span>
              <Icon
                name={isFlagged(tag) ? 'error' : tag.status === 'linked' ? 'add_link' : 'sell'}
                size={16}
              />
            </button>
          </li>
        ))}
      </ul>
      <p className={styles.counts} data-testid="supplier-tag-counts">
        <span className={styles.countLinked}>
          {t('office.supplier.count_linked', { n: counts.linked })}
        </span>
        <span className={styles.countFlagged}>
          {t('office.supplier.count_flagged', { n: counts.flagged })}
        </span>
      </p>
    </section>
  );
}
