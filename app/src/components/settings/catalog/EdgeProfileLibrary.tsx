'use client';

// EZD-1617 (S15e Decision 3 "The edge profile library (eased, bevel, half bullnose, full bullnose, ogee, mitered apron,
// custom: name and section drawing) is managed here"; board S15eCatalog "Edge profile library"; vault/build/assumptions/
// EZD-1617.md Settled "Edge profile library", "Board button 'Edit in Detail'"): the card on Settings > Catalog. Every
// profile is listed as Standard or Custom; the six standard ones are fixed. "Custom profile" adds one with Name,
// Thickness and Radius (lengths, Q-0561), drawn as a simple section; a custom profile's fields save with "Save profile";
// "Replace drawing" uploads an SVG (the server cleans it); "Remove profile" is refused while a top offers it. The card
// saves on its own, apart from the page footer (assumptions EZD-1617 Open).
import { formatLength, parseLength } from '@ezdraft/geometry';
import { useRef, useState } from 'react';
import type { EdgeProfile } from '../../../editor/countertops/edge-profile';
import { EDGE_LENGTH_MAX_IN } from '../../../lib/catalog/edge-library';
import { cleanName, SETTINGS_NAME_MAX } from '../../../lib/catalog/settings';
import { useT } from '../../../lib/messages';
import { Icon } from '../../icon/Icon';
import styles from './CatalogSettings.module.css';

/** A library row with how many tops (and projects) offer it. */
export type EdgeLibraryProfile = EdgeProfile & { tops: number; projects: number };

type Form = { name: string; thickness: string; radius: string };
type ErrorKey =
  | 'office.catalog_settings.name_invalid'
  | 'office.catalog_settings.name_taken'
  | 'office.length.refused'
  | 'office.catalog_settings.edge_in_use'
  | 'office.catalog_settings.edge_drawing_not_svg'
  | 'office.catalog_settings.edge_drawing_unreadable'
  | 'office.catalog_settings.edge_save_failed';

const lengthText = (inches: number | null | undefined) =>
  inches === null || inches === undefined ? '' : formatLength(inches, 16);

/** Typed length to inches; null when refused. Thickness above 0, radius 0 or more, both at most 12". */
export function edgeLength(text: string, kind: 'thickness' | 'radius'): number | null {
  const r = parseLength(text, kind === 'thickness' ? 'positive' : 'other');
  if (!r.ok || r.inches > EDGE_LENGTH_MAX_IN || r.inches < 0) return null;
  return r.inches;
}

const svgSrc = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

export function EdgeProfileLibrary({
  initial,
  readOnly,
  fetchImpl,
}: {
  initial: readonly EdgeLibraryProfile[];
  readOnly: boolean;
  fetchImpl?: typeof fetch;
}) {
  const t = useT();
  const [profiles, setProfiles] = useState<EdgeLibraryProfile[]>(() => [...initial]);
  const [selected, setSelected] = useState<string | null>(initial[0]?.id ?? null);
  const [adding, setAdding] = useState<Form | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const doFetch = fetchImpl ?? fetch;

  const current = profiles.find((p) => p.id === selected) ?? null;
  const formOf = (p: EdgeLibraryProfile): Form => ({
    name: p.name,
    thickness: lengthText(p.thickness),
    radius: lengthText(p.radius),
  });
  const shown = current && current.custom ? (form ?? formOf(current)) : null;
  const standardCount = profiles.filter((p) => !p.custom).length;

  const select = (id: string) => {
    setSelected(id);
    setForm(null);
    setError(null);
  };

  const failure = async (res: Response): Promise<ErrorKey> => {
    try {
      const code = ((await res.json()) as { error?: { code?: string } }).error?.code;
      if (code === 'name_taken') return 'office.catalog_settings.name_taken';
      if (code === 'profile_in_use') return 'office.catalog_settings.edge_in_use';
      if (code === 'drawing_not_svg') return 'office.catalog_settings.edge_drawing_not_svg';
      if (code === 'drawing_unreadable') return 'office.catalog_settings.edge_drawing_unreadable';
    } catch {
      /* not JSON */
    }
    return 'office.catalog_settings.edge_save_failed';
  };

  // The fields as the routes take them; an error key when one is not valid.
  const fieldsOf = (f: Form): { name: string; thickness: number; radius: number } | ErrorKey => {
    const name = cleanName(f.name);
    if (name === null) return 'office.catalog_settings.name_invalid';
    const thickness = edgeLength(f.thickness, 'thickness');
    const radius = edgeLength(f.radius, 'radius');
    if (thickness === null || radius === null) return 'office.length.refused';
    return { name, thickness, radius };
  };

  const send = async (url: string, method: string, body?: unknown): Promise<Response | null> => {
    setBusy(true);
    setError(null);
    try {
      return await doFetch(url, {
        method,
        cache: 'no-store',
        credentials: 'same-origin',
        ...(body === undefined
          ? {}
          : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      });
    } catch {
      setError('office.catalog_settings.edge_save_failed');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const keepUsage = (p: EdgeProfile): EdgeLibraryProfile => {
    const old = profiles.find((o) => o.id === p.id);
    return { ...p, tops: old?.tops ?? 0, projects: old?.projects ?? 0 };
  };

  const add = async () => {
    if (adding === null) return;
    const fields = fieldsOf(adding);
    if (typeof fields === 'string') return setError(fields);
    const res = await send('/api/edge-profiles', 'POST', fields);
    if (res === null) return;
    if (res.status !== 201) return setError(await failure(res));
    const { profile } = (await res.json()) as { profile: EdgeProfile };
    setProfiles((ps) => [...ps, { ...profile, tops: 0, projects: 0 }]);
    setAdding(null);
    select(profile.id);
  };

  const change = async (body: Record<string, unknown>) => {
    if (current === null) return;
    const res = await send(`/api/edge-profiles/${encodeURIComponent(current.id)}`, 'PATCH', body);
    if (res === null) return;
    if (res.status !== 200) return setError(await failure(res));
    const { profile } = (await res.json()) as { profile: EdgeProfile };
    setProfiles((ps) => ps.map((p) => (p.id === profile.id ? keepUsage(profile) : p)));
    setForm(null);
  };

  const saveFields = async () => {
    if (shown === null) return;
    const fields = fieldsOf(shown);
    if (typeof fields === 'string') return setError(fields);
    await change(fields);
  };

  const replaceDrawing = async (f: File) => {
    if (!/\.svg$/i.test(f.name) && f.type !== 'image/svg+xml') {
      return setError('office.catalog_settings.edge_drawing_not_svg');
    }
    let text: string;
    try {
      text = await f.text();
    } catch {
      return setError('office.catalog_settings.edge_drawing_unreadable');
    }
    await change({ sectionSvg: text });
  };

  const remove = async () => {
    if (current === null) return;
    if (current.tops > 0) return setError('office.catalog_settings.edge_in_use');
    const res = await send(`/api/edge-profiles/${encodeURIComponent(current.id)}`, 'DELETE');
    if (res === null) return;
    if (res.status !== 204) return setError(await failure(res));
    const rest = profiles.filter((p) => p.id !== current.id);
    setProfiles(rest);
    select(rest[0]?.id ?? '');
  };

  const field = (
    label:
      | 'office.catalog_settings.edge_name'
      | 'office.catalog_settings.edge_thickness'
      | 'office.catalog_settings.edge_radius',
    key: keyof Form,
    value: Form,
    onChange: (f: Form) => void,
    testid: string,
  ) => (
    <label className={styles.field}>
      <span>{t(label)}</span>
      <input
        className={styles.input}
        data-testid={testid}
        disabled={readOnly || busy}
        maxLength={key === 'name' ? SETTINGS_NAME_MAX : 32}
        value={value[key]}
        onChange={(e) => onChange({ ...value, [key]: e.target.value })}
      />
    </label>
  );

  return (
    <section
      className={styles.card}
      data-testid="edge-library"
      aria-labelledby="edge-library-title"
      data-standard={standardCount}
      data-custom={profiles.length - standardCount}
    >
      <h2 className={styles.title} id="edge-library-title">
        {t('office.catalog_settings.edge_title')}
      </h2>
      <p className={styles.hint}>{t('office.catalog_settings.edge_hint')}</p>
      <ul className={styles.edgeList}>
        {profiles.map((p) => (
          <li key={p.id}>
            <button
              type="button"
              className={`${styles.edgeRow} ${p.id === selected ? styles.edgeSelected : ''}`}
              data-testid="edge-library-row"
              data-key={p.key}
              aria-pressed={p.id === selected}
              onClick={() => select(p.id)}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a data URL drawing; there is nothing to optimise */}
              <img className={styles.edgeThumb} src={svgSrc(p.sectionSvg)} alt="" />
              <span className={styles.edgeName}>{p.name}</span>
              <span className={p.custom ? styles.customBadge : styles.badge}>
                {t(
                  p.custom
                    ? 'office.catalog_settings.custom'
                    : 'office.catalog_settings.edge_standard',
                )}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {readOnly ? null : adding === null ? (
        // In its own row, so the card's touch-target regions stay small (EZD-1980 checks each region centred).
        <div className={styles.edgeAddRow}>
          <button
            type="button"
            className={styles.addDashed}
            data-testid="edge-library-add"
            onClick={() => {
              setAdding({ name: '', thickness: '', radius: '' });
              setError(null);
            }}
          >
            <Icon name="add" size={15} />
            {t('office.catalog_settings.edge_add')}
          </button>
        </div>
      ) : (
        <div className={styles.edgeForm} data-testid="edge-library-new">
          {field('office.catalog_settings.edge_name', 'name', adding, setAdding, 'edge-new-name')}
          <div className={styles.edgePair}>
            {field(
              'office.catalog_settings.edge_thickness',
              'thickness',
              adding,
              setAdding,
              'edge-new-thickness',
            )}
            {field(
              'office.catalog_settings.edge_radius',
              'radius',
              adding,
              setAdding,
              'edge-new-radius',
            )}
          </div>
          <div className={styles.edgeActions}>
            <button
              type="button"
              className={styles.plain}
              data-testid="edge-new-cancel"
              onClick={() => {
                setAdding(null);
                setError(null);
              }}
            >
              {t('office.catalog_settings.edge_cancel')}
            </button>
            <button
              type="button"
              className={styles.plain}
              data-testid="edge-new-save"
              disabled={busy}
              onClick={() => void add()}
            >
              {t('office.catalog_settings.add')}
            </button>
          </div>
        </div>
      )}
      {current ? (
        <div className={styles.edgeDetail} data-testid="edge-library-detail">
          <h3 className={styles.subTitle}>{t('office.catalog_settings.edge_section')}</h3>
          {/* eslint-disable-next-line @next/next/no-img-element -- a data URL drawing; there is nothing to optimise */}
          <img
            className={styles.edgeDrawing}
            data-testid="edge-library-drawing"
            src={svgSrc(current.sectionSvg)}
            alt={current.name}
          />
          {shown === null ? (
            <p className={styles.edgeName} data-testid="edge-library-standard-name">
              {current.name}
            </p>
          ) : (
            <>
              {field('office.catalog_settings.edge_name', 'name', shown, setForm, 'edge-name')}
              <div className={styles.edgePair}>
                {field(
                  'office.catalog_settings.edge_thickness',
                  'thickness',
                  shown,
                  setForm,
                  'edge-thickness',
                )}
                {field(
                  'office.catalog_settings.edge_radius',
                  'radius',
                  shown,
                  setForm,
                  'edge-radius',
                )}
              </div>
              {readOnly ? null : (
                <div className={styles.edgeActions}>
                  <button
                    type="button"
                    className={styles.plain}
                    data-testid="edge-save"
                    disabled={busy || form === null}
                    onClick={() => void saveFields()}
                  >
                    {t('office.catalog_settings.edge_save')}
                  </button>
                  <button
                    type="button"
                    className={styles.plain}
                    data-testid="edge-replace-drawing"
                    disabled={busy}
                    onClick={() => file.current?.click()}
                  >
                    <Icon name="upload" size={15} />
                    {t('office.catalog_settings.edge_replace')}
                  </button>
                  <input
                    ref={file}
                    type="file"
                    accept=".svg,image/svg+xml"
                    hidden
                    data-testid="edge-drawing-file"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (f) void replaceDrawing(f);
                    }}
                  />
                  <button
                    type="button"
                    className={styles.plain}
                    data-testid="edge-remove"
                    disabled={busy || current.tops > 0}
                    onClick={() => void remove()}
                  >
                    {t('office.catalog_settings.edge_remove')}
                  </button>
                </div>
              )}
            </>
          )}
          {current.tops > 0 ? (
            <p className={styles.note} data-testid="edge-library-usage">
              <Icon name="info" size={15} />
              {t('office.catalog_settings.edge_offered', {
                tops: t('office.catalog_settings.edge_tops', { count: current.tops }),
                projects: t('office.catalog_settings.edge_projects', { count: current.projects }),
              })}
            </p>
          ) : null}
        </div>
      ) : null}
      {error ? (
        <p className={styles.error} role="alert" data-testid="edge-library-error">
          {t(error)}
        </p>
      ) : null}
    </section>
  );
}
