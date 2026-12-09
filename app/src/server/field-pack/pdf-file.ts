// EZD-1411 (S17 Save PDF; vault/build/assumptions/EZD-1411.md Settled "Pages and size", wording row): the field pack
// PDF's names and place, shared by the export job that writes it (jobs/handlers/field-pack-pdf.ts) and the route that
// serves it (api/projects/[id]/field-pack/pdf). No PDF code here, so the route carries none.

export const FIELD_PACK_LANGUAGES = ['en', 'es'] as const;
export type FieldPackLanguage = (typeof FIELD_PACK_LANGUAGES)[number];

/** The stored file's key: field-pack-en, field-pack-es. */
export const fieldPackFileKey = (language: FieldPackLanguage): string => `field-pack-${language}`;

/** The issue's file for a language: <tenant>/<project>/<job>/field-pack-<lang>.pdf in the exports bucket. */
export function fieldPackPdfPath(
  job: { tenant_id: string; project_id: string; id: string },
  language: FieldPackLanguage,
): string {
  return `${job.tenant_id}/${job.project_id}/${job.id}/${fieldPackFileKey(language)}.pdf`;
}

// The words the PDF prints, in its language: the phone header's own words for them (its label, issued date, version
// and Tasks tab in the field catalogs), held here because the job writes them on the server and no page needs them
// (CLAUDE.md rule 11: a page sends only its own messages).
export const FIELD_PACK_WORDS: Readonly<
  Record<FieldPackLanguage, { label: string; issued: string; version: string; tasks: string; file: string }>
> = {
  en: { label: 'Field pack', issued: 'issued {date}', version: 'Version {n}', tasks: 'Tasks', file: 'field pack' },
  es: {
    label: 'Paquete de obra',
    issued: 'emitido {date}',
    version: 'Versión {n}',
    tasks: 'Tareas',
    file: 'paquete de campo',
  },
};

const fill = (s: string, values: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ''));

/** "Field pack · issued Oct 8 · Version 3" ("Paquete de obra · emitido 8 oct · Versión 3"). */
export function fieldPackSubtitle(language: FieldPackLanguage, date: string, label: string | null): string {
  const w = FIELD_PACK_WORDS[language];
  return [w.label, fill(w.issued, { date }), label].filter((s): s is string => s !== null).join(' · ');
}

/** "Version 3" ("Versión 3"); null for a version with no send number. */
export const fieldPackLabel = (versionNo: number | null, language: FieldPackLanguage): string | null =>
  versionNo === null ? null : fill(FIELD_PACK_WORDS[language].version, { n: versionNo });

/** "Kitchen remodel field pack Version 3.pdf"; a slash or backslash in the name becomes "-". */
export function fieldPackFileName(projectName: string, label: string | null, language: FieldPackLanguage): string {
  const name = projectName.trim().replace(/[\\/]/g, '-');
  return `${[name, FIELD_PACK_WORDS[language].file, label].filter((s) => s !== null && s !== '').join(' ')}.pdf`;
}

/** The download header: RFC 6266, an ASCII fallback and the UTF-8 name. */
export function attachment(name: string): string {
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
