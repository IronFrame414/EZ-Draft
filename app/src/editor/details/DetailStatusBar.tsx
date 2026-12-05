'use client';
// EZD-801 (S10 Layout "status bar has no Existing/Proposed toggle and shows View, Scale, Line role, Parts, Warnings,
// zoom"; S10 Controls Status bar fields; board S10Detail "View Detail D-3 · section  Scale NTS  Line role Cut 0.50
// Parts 8 · 3 hatches  Warnings 1  200%"; vault/build/assumptions/EZD-801.md Settled "Status bar"). The zoom
// is the canvas's, 100% until the canvas zooms.
// EZD-809 (S10 Status bar fields "Warnings count opens the warning"): the count of legibility warnings; with any, it
// is a button that opens the first in the inspector.
import type { DetailData, LineRole } from '@ezdraft/geometry';
import { StatusBar, StatusItem } from '../../components/shell/StatusBar';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { PEN_WIDTH_MM, scaleKey } from './detail-model';
import styles from './DetailEditor.module.css';

export function DetailStatusBar({
  detail,
  role,
  zoom = 100,
  warnings = 0,
  onOpenWarning,
}: {
  detail: DetailData | null;
  role: LineRole;
  zoom?: number;
  /** EZD-809 (S10 Status bar fields "Warnings count opens the warning"): the count, and what opens the first. */
  warnings?: number;
  onOpenWarning?: () => void;
}) {
  const t = useT();
  if (detail === null) return <StatusBar />;
  return (
    <StatusBar
      start={
        <>
          <StatusItem label="office.detail.status.view">
            {t(
              detail.start === 'cut'
                ? 'office.detail.status.view_section'
                : 'office.detail.status.view_value',
              { n: detail.number },
            )}
          </StatusItem>
          <StatusItem label="office.detail.status.scale">{t(scaleKey(detail.scale))}</StatusItem>
          <StatusItem label="office.detail.status.line_role">
            {t('office.detail.status.line_role_value', {
              role: t(`office.detail.role.${role}` as MessageKey),
              width: PEN_WIDTH_MM[role],
            })}
          </StatusItem>
          <StatusItem label="office.detail.status.parts">
            {t('office.detail.status.parts_value', {
              parts: detail.parts.length,
              hatches: detail.hatches.length,
            })}
          </StatusItem>
          <StatusItem label="office.detail.status.warnings">
            {warnings > 0 && onOpenWarning !== undefined ? (
              <button
                type="button"
                className={styles.warningCount}
                aria-label={t('office.detail.warning.count', { n: warnings })}
                data-testid="detail-warning-count"
                onClick={onOpenWarning}
              >
                {warnings}
              </button>
            ) : (
              <span data-testid="detail-warning-count">{warnings}</span>
            )}
          </StatusItem>
        </>
      }
      end={<span data-testid="detail-zoom">{`${zoom}%`}</span>}
    />
  );
}
