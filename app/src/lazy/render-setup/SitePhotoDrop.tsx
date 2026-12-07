'use client';
// EZD-1106 (S08 Controls "Site photo drop zone / browse | Left panel, Or use | Upload JPG or HEIC. The photo fixes the
// angle. | Any render permission."; S08 States "Photo uploading: progress"; board S08Render "Site photo", "Drop a photo
// or browse · JPG, HEIC"; wording rows "Uploading photo…", "Photo not uploaded." + "Retry", "Choose a JPG or HEIC
// photo."): the drop zone. Shown only to a viewer who holds a render permission (the route says so).
import { useRef, useState, useSyncExternalStore, type ReactElement } from 'react';
import { Icon } from '../../components/icon/Icon';
import { useT } from '../../lib/messages';
import { SITE_PHOTO_ACCEPT } from '../../workers/site-photo-rules';
import type { SetupData } from './setup-data';
import styles from './RenderSetup.module.css';

export function SitePhotoDrop({ data }: { data: SetupData }): ReactElement {
  const t = useT();
  const state = useSyncExternalStore(data.subscribe, data.get, data.get);
  const upload = state.upload;
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const send = (files: FileList | null) => {
    const file = files?.[0];
    if (file) void data.upload(file);
  };
  return (
    <div
      className={styles.drop}
      data-testid="render-photo-drop"
      data-over={over ? true : undefined}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        send(e.dataTransfer.files);
      }}
    >
      <Icon name="add_photo_alternate" size={20} />
      <span>{t('office.render_setup.photo.title')}</span>
      <span className={styles.dropSub}>
        {t('office.render_setup.photo.drop')}{' '}
        <button
          type="button"
          className={styles.link}
          onClick={() => input.current?.click()}
          disabled={upload.status === 'uploading'}
        >
          {t('office.render_setup.photo.browse')}
        </button>{' '}
        · {t('office.render_setup.photo.types')}
      </span>
      <input
        ref={input}
        className={styles.fileInput}
        type="file"
        accept={SITE_PHOTO_ACCEPT}
        tabIndex={-1}
        aria-hidden="true"
        data-testid="render-photo-input"
        onChange={(e) => {
          send(e.currentTarget.files);
          e.currentTarget.value = '';
        }}
      />
      {upload.status === 'uploading' ? (
        <p className={styles.note} role="status" data-testid="render-photo-uploading">
          {t('office.render_setup.photo.uploading')}{' '}
          <progress
            max={1}
            value={upload.progress}
            aria-label={t('office.render_setup.photo.uploading')}
          />
        </p>
      ) : upload.status === 'wrong_type' ? (
        <p className={styles.error} role="alert" data-testid="render-photo-wrong-type">
          {t('office.render_setup.photo.wrong_type')}
        </p>
      ) : upload.status === 'failed' ? (
        <p className={styles.error} role="alert" data-testid="render-photo-failed">
          {t('office.render_setup.photo.failed')}{' '}
          <button
            type="button"
            className={styles.link}
            onClick={() => void data.upload(upload.file)}
          >
            {t('common.retry')}
          </button>
        </p>
      ) : null}
    </div>
  );
}
