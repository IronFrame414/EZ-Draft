'use client';
// What a phone sees instead of the editor (Q-0056 (a); vault/plans/EZD-014a.md Step 6).
// EZD-1013 (S07 Layout "Phone: full-screen viewport ..."; vault/build/assumptions/EZD-1013.md Settled "Where the phone
// opens the viewer"): with `onView3d` (the editor's session is open), one button under the notice opens the
// full-screen 3D viewer. Without it (no project open yet) the notice is as before.
// EZD-2144 (Q-0929; audit A7 "the editor's phone notice has no way out"): two links under the notice. "Open field
// pack" shows only with `fieldPackHref` (the caller passes it when this member may open this job's field pack);
// "Projects" goes to the Projects list. Neither is prefetched: a phone on the notice loads nothing for a link it has
// not tapped.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { useT } from '../../lib/messages';
import touch from '../../styles/touch.module.css';
import { Disclaimer } from '../disclaimer/Disclaimer';
import { PhoneFrame } from './PhoneFrame';
import { PhoneHeader } from './PhoneHeader';
import styles from './EditorPhoneNotice.module.css';

export type EditorPhoneNoticeProps = {
  title?: string;
  subtitle?: readonly ReactNode[];
  onView3d?: () => void;
  /** This job's field pack, for a member who may open it; without it the link is not shown. */
  fieldPackHref?: string;
};

export function EditorPhoneNotice({
  title,
  subtitle,
  onView3d,
  fieldPackHref,
}: EditorPhoneNoticeProps) {
  const t = useT();
  return (
    <PhoneFrame header={title ? <PhoneHeader title={title} subtitle={subtitle} /> : undefined}>
      <p className={styles.notice} data-phone-notice="">
        {t('field.device.editor_on_phone')}
      </p>
      {onView3d ? (
        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.view3d} ${touch.target}`}
            data-testid="phone-view-3d"
            onClick={onView3d}
          >
            {t('field.device.view_3d')}
          </button>
        </div>
      ) : null}
      <div className={styles.links} data-testid="phone-notice-links">
        {fieldPackHref ? (
          <Link
            className={`${styles.link} ${touch.target}`}
            data-testid="phone-open-field-pack"
            href={fieldPackHref}
            prefetch={false}
          >
            {t('field.device.open_field_pack')}
          </Link>
        ) : null}
        <Link
          className={`${styles.link} ${touch.target}`}
          data-testid="phone-projects"
          href="/"
          prefetch={false}
        >
          {t('field.device.projects')}
        </Link>
      </div>
      <Disclaimer placement="page" />
    </PhoneFrame>
  );
}
