'use client';
// EZD-1612 (S19 "Waste factor input per material ... editable per project"; S19 Decision 2 "per-project overrides
// need Edit model and the edit lock"; S15d Waste factors; board S19 inspector; vault/build/assumptions/EZD-1612.md):
// the takeoff inspector's "Waste by material" section, for the Takeoff screen (EZD-1613) to mount. Each waste row
// shows the company value and the project's value; a member with Edit model who holds the edit lock types the
// project's value, saved on blur or Enter through the project settings PATCH. A row with no value shows "Set in
// Defaults" (or the line to ask the supervisor). The pattern rows show the company value only. "Reset to company
// defaults" writes the company values as the project's copy. A save hands the new settings to `onSaved`; the host
// (EZD-1613) re-reads the project's effective defaults there (ProjectDefaults.refresh), as the live takeoff reads
// them and they otherwise refresh only on a resync.
import { useEffect, useState, type ReactElement } from 'react';
import { useT } from '../../lib/messages';
import type { ProjectSettings, ProjectSettingsPatch } from '../../lib/projects/project-settings';
import { saveFailure } from '../../lib/projects/project-settings';
import type { MessageKey } from '../../server/messages/catalog';
import { SetInDefaults } from '../settings/defaults/SetInDefaults';
import { InlineError } from '../states/InlineError';
import { StateButton } from '../states/StateButton';
import styles from './WasteByMaterial.module.css';
import { patternRows, resetPatch, wastePatch, wasteRows, wasteText } from './waste-by-material';

const settingsUrl = (id: string) => `/api/projects/${encodeURIComponent(id)}/settings`;

export type WasteSave =
  | { ok: true; settings: ProjectSettings }
  | { ok: false; message: MessageKey; fields?: Record<string, MessageKey> };

// One PATCH of the project settings; a refusal maps as EZD-130's dialog maps it.
export async function saveWaste(
  doFetch: typeof fetch,
  projectId: string,
  body: ProjectSettingsPatch,
): Promise<WasteSave> {
  try {
    const res = await doFetch(settingsUrl(projectId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
    if (res.ok) return { ok: true, settings: (await res.json()) as ProjectSettings };
    const failure = saveFailure(res.status, await res.json().catch(() => null));
    if (failure.kind === 'fields') {
      return {
        ok: false,
        message: 'office.project_settings.save_failed',
        fields: failure.fields as Record<string, MessageKey>,
      };
    }
    return { ok: false, message: failure.message };
  } catch {
    return { ok: false, message: 'office.project_settings.save_failed' };
  }
}

export type WasteByMaterialProps = {
  projectId: string;
  // This tab holds the edit lock, and its epoch (EditorSession.lock.holding, model.lockEpoch).
  holding: boolean;
  lockEpoch: number;
  // The member holds the Defaults switch (settings_defaults): "Set in Defaults" is a link.
  canManageDefaults: boolean;
  onSaved?: (s: ProjectSettings) => void;
  fetchImpl?: typeof fetch;
};

type Load = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; settings: ProjectSettings };

export function WasteByMaterial({
  projectId,
  holding,
  lockEpoch,
  canManageDefaults,
  onSaved,
  fetchImpl,
}: WasteByMaterialProps): ReactElement {
  const doFetch = fetchImpl ?? fetch;
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [fields, setFields] = useState<Record<string, MessageKey>>({});
  const [error, setError] = useState<MessageKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    doFetch(settingsUrl(projectId), { credentials: 'same-origin', cache: 'no-store' })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const settings = (await res.json()) as ProjectSettings;
        if (live) setLoad({ status: 'ready', settings });
      })
      .catch(() => {
        if (live) setLoad({ status: 'failed' });
      });
    return () => {
      live = false;
    };
  }, [doFetch, projectId, attempt]);

  const settings = load.status === 'ready' ? load.settings : null;

  const send = async (body: ProjectSettingsPatch) => {
    setBusy(true);
    setError(null);
    const r = await saveWaste(doFetch, projectId, body);
    setBusy(false);
    if (r.ok) {
      setLoad({ status: 'ready', settings: r.settings });
      setDrafts({});
      setFields({});
      onSaved?.(r.settings);
      return;
    }
    // A refused value shows on its row; any other failure (stale lock, no permission, save failed) under the section.
    if (r.fields && Object.keys(r.fields).length > 0) setFields((f) => ({ ...f, ...r.fields }));
    else setError(r.message);
  };

  const commit = (key: string) => {
    if (!settings) return;
    const text = drafts[key];
    if (text === undefined) return;
    const p = wastePatch(settings, key, text, lockEpoch);
    if (!p.ok) {
      setFields({ ...fields, [key]: p.message });
      return;
    }
    if (p.body === null) {
      setFields(Object.fromEntries(Object.entries(fields).filter(([k]) => k !== key)));
      return;
    }
    void send(p.body);
  };

  return (
    <WasteByMaterialContent
      load={load}
      editable={settings !== null && settings.can.typeAndDefaults && holding}
      canManageDefaults={canManageDefaults}
      drafts={drafts}
      fields={fields}
      error={error}
      busy={busy}
      onDraft={(key, text) => setDrafts({ ...drafts, [key]: text })}
      onCommit={commit}
      onReset={() => {
        if (!settings) return;
        const body = resetPatch(settings, lockEpoch);
        if (body !== null) void send(body);
      }}
      onRetry={() => {
        setLoad({ status: 'loading' });
        setAttempt((n) => n + 1);
      }}
    />
  );
}

export type WasteByMaterialContentProps = {
  load: Load;
  // Edit model on the project and the edit lock held here.
  editable: boolean;
  canManageDefaults: boolean;
  drafts: Record<string, string>;
  fields: Record<string, MessageKey>;
  error: MessageKey | null;
  busy: boolean;
  onDraft: (key: string, text: string) => void;
  onCommit: (key: string) => void;
  onReset: () => void;
  onRetry: () => void;
};

const pct = (v: number) => `${v}%`;

export function WasteByMaterialContent(p: WasteByMaterialContentProps): ReactElement {
  const t = useT();
  if (p.load.status === 'failed') {
    return (
      <div className={styles.section} data-testid="waste-by-material" data-load="failed">
        <InlineError message="office.project_settings.load_failed" onRetry={p.onRetry} />
      </div>
    );
  }
  const s = p.load.status === 'ready' ? p.load.settings : null;
  const rows = s ? wasteRows(s) : [];
  const patterns = s ? patternRows(s) : [];
  const canReset = s !== null && p.editable && !p.busy;
  return (
    <div data-testid="waste-by-material" data-load={p.load.status}>
      <div className={styles.section}>
        <div className={styles.head}>
          <span>{t('office.takeoff.waste.title')}</span>
          <span className={styles.num}>{t('office.takeoff.waste.company')}</span>
          <span className={styles.num}>{t('office.takeoff.waste.project')}</span>
        </div>
        {rows.map((r) => {
          const invalid = p.fields[r.key];
          return (
            <div key={r.key} className={styles.row} data-testid={`waste-row-${r.key}`}>
              <span>{t(r.label)}</span>
              {r.company === null ? (
                <span className={styles.none} data-testid="waste-company">
                  {t('office.takeoff.waste.none')}
                </span>
              ) : (
                <span className={styles.company} data-testid="waste-company">
                  {pct(r.company)}
                </span>
              )}
              {r.project === null ? (
                <span className={styles.link}>
                  <SetInDefaults canManage={p.canManageDefaults} />
                </span>
              ) : (
                <input
                  className={styles.input}
                  data-testid="waste-project"
                  aria-label={`${t(r.label)} ${t('office.takeoff.waste.project')}`}
                  inputMode="decimal"
                  value={p.drafts[r.key] ?? wasteText(r.key, r.project)}
                  disabled={!p.editable || p.busy}
                  aria-invalid={invalid ? true : undefined}
                  onChange={(e) => p.onDraft(r.key, e.target.value)}
                  onBlur={() => p.onCommit(r.key)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') p.onCommit(r.key);
                  }}
                />
              )}
              {invalid ? (
                <p className={styles.error} role="alert">
                  {t(invalid)}
                </p>
              ) : null}
            </div>
          );
        })}
        {patterns.map((r) => (
          <div key={r.key} className={styles.row} data-testid={`waste-row-${r.key}`}>
            <span>{t(r.label)}</span>
            {r.company === null ? (
              <span className={styles.none} data-testid="waste-company">
                {t('office.takeoff.waste.none')}
              </span>
            ) : (
              <span className={styles.company} data-testid="waste-company">
                {pct(r.company)}
              </span>
            )}
            {r.company === null ? (
              <span className={styles.link}>
                <SetInDefaults canManage={p.canManageDefaults} />
              </span>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      {p.error ? <InlineError message={p.error} /> : null}
      <p className={styles.note}>{t('office.takeoff.waste.note')}</p>
      {p.editable ? (
        <div className={styles.actions}>
          <StateButton data-testid="waste-reset" disabled={!canReset} onClick={() => p.onReset()}>
            {t('office.takeoff.waste.reset')}
          </StateButton>
        </div>
      ) : null}
    </div>
  );
}
