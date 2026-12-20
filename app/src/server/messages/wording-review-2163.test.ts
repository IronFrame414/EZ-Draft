// EZD-2163 (AC-EZD-2163-1, AC-EZD-2163-3): the eleven rows of the 2026-12-17 wording review read as their Change text
// says. Expected text: vault/build/wording-for-josh.md rows 3890c8a4, cf8e1374, 9a057b6c, f9f07e47, c2966f33,
// 8ef9984b, 690714e4, 8f4eb691, 23213057, bacec7dc (the date row ea9895dc is tested in jobs/handlers/scope-date.test.ts).
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fieldPackFileName } from '../field-pack/pdf-file';
import { en } from './catalogs/en';
import { es } from './catalogs/es';

const EN = en as Record<string, unknown>;
const ES = es as Record<string, unknown>;

describe('EZD-2163 AC-EZD-2163-1: the reviewed wording, in English', () => {
  it.each([
    // 3890c8a4 (EZD-2044)
    ['office.fixtures.wall_fixture_hint', 'Height is to its center from the floor. Click a wall on the side it goes.'],
    // f9f07e47 (EZD-1603)
    ['error.read_not_found', "That page reading isn't available. Read the page again."],
    // 9a057b6c (EZD-717)
    ['office.issue.failed', 'The set could not be issued. Try again.'],
    ['office.issue.pdf_failed', 'The PDF could not be made. Try again.'],
    // c2966f33 (EZD-2036)
    ['field.event.render.client_ready', 'Render marked client-ready'],
    ['field.event.render.model_changed', 'Model changed since render'],
    // 23213057 (EZD-1710): the print table's first column; the list on board S15gCode keeps "ID".
    ['office.code_rules.print_col_id', 'Rule'],
    ['office.code_rules.col_id', 'ID'],
  ])('%s', (key, text) => {
    expect(EN[key]).toBe(text);
  });

  it('cf8e1374 (EZD-672): the outlet count has words for one and for more', () => {
    expect(EN['office.check_detail.ne4_087.fail']).toEqual({
      one: '{object} shares its circuit with 1 other outlet',
      other: '{object} shares its circuit with {others} other outlets',
    });
  });

  it('bacec7dc (EZD-2020): the digest body names the public error report address', () => {
    expect(EN['office.alert.digest.body']).toBe(
      'These errors were reported by a browser through the public error report address. Anyone can send such a report, so they are unverified. Browser reports come as one email per hour; repeats are counted but not emailed.',
    );
  });

  it('no English message keeps the old words', () => {
    const all = JSON.stringify(EN);
    for (const old of ['to its centre', 'other outlet(s)', 'could not issue', 'error tunnel', "That read isn't available"])
      expect(all).not.toContain(old);
  });
});

describe('EZD-2163 AC-EZD-2163-1, AC-EZD-2163-3: the reviewed wording, in Spanish', () => {
  it.each([
    // f9f07e47 (EZD-1603)
    ['error.read_not_found', 'Esa lectura no está disponible. Vuelve a leer la página.'],
    // 8ef9984b (EZD-2036)
    ['field.event.render.model_changed', 'El modelo cambió desde el render'],
    ['field.event.field_pack.issued', 'Paquete de obra emitido'],
    // 690714e4 (EZD-1411)
    ['field.event.field_pack.responsibility_acknowledged', 'Responsabilidad aceptada al emitir el paquete de obra'],
    ['field.event.field_pack.pdf_saved', 'PDF del paquete de obra guardado'],
    ['field.pack.pdf_not_saved', 'El PDF aún no está guardado en este teléfono. Conéctate para descargarlo.'],
    // 8f4eb691 (EZD-2025)
    [
      'field.measure.send_failed',
      'No se pudieron guardar los cuartos en este teléfono para enviarlos. Libera espacio e inténtalo de nuevo.',
    ],
  ])('%s', (key, text) => {
    expect(ES[key]).toBe(text);
  });

  it('no "paquete de campo", "Conéctese" or "las habitaciones en este teléfono" is left in es.ts', () => {
    const all = JSON.stringify(ES);
    expect(all).not.toMatch(/paquete de campo/i);
    expect(all).not.toContain('Conéctese');
    expect(all).not.toContain('las habitaciones en este teléfono');
  });

  it('690714e4: the Spanish PDF file name says "paquete de obra"; the English one is unchanged', () => {
    expect(fieldPackFileName('Cocina', 'Versión 3', 'es')).toBe('Cocina paquete de obra Versión 3.pdf');
    expect(fieldPackFileName('Kitchen remodel', 'Version 3', 'en')).toBe('Kitchen remodel field pack Version 3.pdf');
  });
});

// AC-EZD-2163-4: "the 11 rows leave wording-for-josh.md after assumptions-index runs". That list is generated from the
// ticket files' "## Open" rows (vault/tools/assumptions-index.mjs), and the build loop keeps develop's copy of it on a
// branch, so this reads the ticket files: each row is open in none of them and settled in its own, text unchanged (its
// id is the first 8 hex of the sha1 of the row line, as rowId in assumptions-index.mjs). The other half of the
// criterion, a reason in the commit message for each changed test and no test loosened, is the reviewer's check.
describe('EZD-2163 AC-EZD-2163-4: the eleven reviewed rows are settled, so they leave the wording list', () => {
  const dir = fileURLToPath(new URL('../../../../vault/build/assumptions/', import.meta.url));
  const rowId = (line: string) => createHash('sha1').update(line).digest('hex').slice(0, 8);
  const open = new Map<string, string>();
  const settled = new Map<string, string>();
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.md'))) {
    let inSettled = false;
    for (const line of readFileSync(dir + name, 'utf8').split('\n')) {
      if (/^## /.test(line)) inSettled = /^## Settled\b/.test(line);
      else if (line.startsWith('|')) (inSettled ? settled : open).set(rowId(line), name.slice(0, -3));
    }
  }

  it.each([
    ['3890c8a4', 'EZD-2044'],
    ['cf8e1374', 'EZD-672'],
    ['9a057b6c', 'EZD-717'],
    ['f9f07e47', 'EZD-1603'],
    ['c2966f33', 'EZD-2036'],
    ['8ef9984b', 'EZD-2036'],
    ['690714e4', 'EZD-1411'],
    ['8f4eb691', 'EZD-2025'],
    ['ea9895dc', 'EZD-735'],
    ['23213057', 'EZD-1710'],
    ['bacec7dc', 'EZD-2020'],
  ])('row %s (%s) is settled and no longer open', (id, ticket) => {
    expect(open.has(id)).toBe(false);
    expect(settled.get(id)).toBe(ticket);
  });
});

// AC-EZD-2163-5 ("The gate passes."): this file and the other EZD-2163 tests (jobs/handlers/scope-date.test.ts, the
// NE4-087 cases in editor/check/CheckResultsPanel.test.tsx, the print column in e2e/settings-code-edition.spec.ts) run
// in the gate's test and e2e steps, so the gate passes only with the reviewed wording in place.
