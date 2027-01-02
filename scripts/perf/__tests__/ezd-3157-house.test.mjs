// EZD-3157 (AC-EZD-3157-1 to -3; 2.5D build spec "Performance targets for one floor of a house (about 40 walls and 300
// items)": "Full sheet set regenerated | Under 2 s", "PDF export of the full set | Under 10 s", "Takeoff and code check
// update | Under 100 ms"; decision "Code checks (reversal 7)": the 100 ms target is takeoff only). node:test, Node
// built-ins only. The earlier rows' values are copied from scripts/perf/budgets.mjs as it stood before this ticket
// (their sources: 11 Budgets, Q-0586, and the measured + 10% rows of EZD-1995, EZD-1996 and EZD-2000).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';

const budgets = () => import('../budgets.mjs');
const registry = () => import('../registry.mjs');
const config = () => import('../perf.config.mjs');
const check = () => import('../check.mjs');
const house = () => import('../house-run.mjs');
const facts = () => import('../pdf-facts.mjs');

const HOUSE = '3c1d2e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f';

// Every row before EZD-3157 with its value (null: a relative or recorded-only row).
const EARLIER = {
  'download.projects-settings': 300000,
  'download.editor': 500000,
  'download.client-link': 200000,
  'download.field-pack': 200000,
  'download.sign-in': 200000,
  'download.sign-in-css': Math.ceil(4163 * 1.1),
  'download.terms': Math.ceil(171401 * 1.1),
  'download.import-review': Math.ceil(307401 * 1.1),
  'download.supplier': Math.ceil(192455 * 1.1),
  'download.editor-document': Math.ceil(69274 * 1.1),
  'inline-messages.projects-page': Math.ceil(24161 * 1.1),
  'inline-messages.editor-page': Math.ceil(34585 * 1.1),
  'inline-messages.projects-settings': Math.ceil(14018 * 1.1),
  'inline-messages.editor': Math.ceil(24612 * 1.1),
  'react-commits.pan': 0,
  'long-tasks.pan': 0,
  'long-tasks.load': null,
  'long-tasks.worker-job': 0,
  'frame.desktop': 1000 / 60,
  'frame.ipad': 1000 / 30,
  'frame.max': 100,
  'tool-pick': 50,
  'tab-switch': 150,
  'tab-first-3d': 1000,
  'open.cached': 1000,
  'open.cold': 2500,
  'projects.first-cards': 1000,
  autosave: 300,
  'rows-per-save': null,
  'buffers-per-edit': null,
  'draw-calls.frame': null,
  'contents.office': 0,
  'contents.editor': 0,
  'contents.field-pack': 0,
  'contents.client-link': 0,
  'contents.sign-in': 0,
};

const NEW = [
  ['sheets.regenerate', 2000, 'Full sheet set regenerated'],
  ['pdf-export.full-set', 10000, 'PDF export of the full set'],
  ['takeoff.update', 100, 'Takeoff and code check update'],
];

const ROWS = [
  ['sheets-regenerate-ms', 'sheets.regenerate'],
  ['pdf-export-full-set-ms', 'pdf-export.full-set'],
  ['takeoff-update-ms', 'takeoff.update'],
];

describe('EZD-3157 budgets: sheet set, PDF export, takeoff', () => {
  test('AC-1: the three timed rows, ms, as the other timed rows (trend), each with the spec heading as its source', async () => {
    const { BUDGETS } = await budgets();
    for (const [id, value, target] of NEW) {
      const b = BUDGETS[id];
      assert.ok(b, id);
      assert.equal(b.value, value, id);
      assert.equal(b.unit, 'ms', id);
      assert.equal(b.kind, BUDGETS['tab-switch'].kind, id);
      assert.ok(b.source.includes('Performance targets for one floor of a house'), id);
      assert.ok(b.source.includes(target), id);
    }
  });

  test('AC-1: no code-check timing row', async () => {
    const { BUDGETS } = await budgets();
    assert.deepEqual(
      Object.keys(BUDGETS).filter((id) => /code|check/i.test(id)),
      [],
    );
  });

  test('AC-1: every earlier row keeps its value, and there are no other new rows', async () => {
    const { BUDGETS } = await budgets();
    for (const [id, value] of Object.entries(EARLIER)) {
      assert.ok(BUDGETS[id], id);
      assert.equal(BUDGETS[id].value, value, id);
    }
    // EZD-3156 adds its redraw and rebuild rows after this ticket.
    const later = ['redraw.plan', 'redraw.elevation', 'rebuild.3d'];
    assert.deepEqual(
      Object.keys(BUDGETS).sort(),
      [...Object.keys(EARLIER), ...NEW.map(([id]) => id), ...later].sort(),
    );
  });

  test('AC-2: the registry measures each on the house collector at the desktop profile', async () => {
    const { MEASUREMENTS } = await registry();
    const rows = MEASUREMENTS.filter((m) => m.collector === 'house');
    assert.deepEqual(
      rows.map((m) => [m.id, m.budget, m.status, m.profile]),
      ROWS.map(([id, budget]) => [id, budget, 'active', 'desktop']),
    );
  });

  test('AC-2: the config opens each house row on the seeded house with the office session', async () => {
    const { default: cfg } = await config();
    for (const [id] of ROWS) {
      assert.deepEqual(
        cfg.measurements.find((e) => e.id === id),
        { id, url: '/projects/{house}', session: 'office' },
        id,
      );
    }
  });

  test('fillHouse fills {house}, or gives null with no house project', async () => {
    const { fillHouse } = await check();
    assert.equal(fillHouse('/projects/{house}', HOUSE), `/projects/${HOUSE}`);
    assert.equal(fillHouse('/projects/{house}', undefined), null);
    assert.equal(fillHouse('/projects/{benchmark}', undefined), '/projects/{benchmark}');
    assert.equal(fillHouse(undefined, HOUSE), undefined);
  });

  test('jobMs is created_at to finished_at', async () => {
    const { jobMs } = await house();
    assert.equal(jobMs({ createdAt: '2026-12-31T10:00:00.000Z', finishedAt: '2026-12-31T10:00:03.250Z' }), 3250);
    assert.equal(jobMs({ createdAt: '2026-12-31T10:00:00.000Z', finishedAt: null }), null);
    assert.equal(jobMs(undefined), null);
  });

  test('houseInput gives each row its time and details, or names the step that failed', async () => {
    const { houseInput } = await house();
    const run = {
      errors: {},
      sheets: { ms: 812.34, sheets: ['A-0', 'A-1'], drawn: { 'A-0': 'page', 'A-1': 'drawing' }, renders: 1 },
      pdf: {
        ms: 4210,
        jobId: 'j',
        kind: 'export',
        files: 1,
        sheets: ['A-0', 'A-1'],
        bytes: 9000,
        pages: 2,
        textPages: 2,
        fonts: 3,
        images: 0,
      },
      takeoff: { ms: 48.26, object: 'd', changed: 1 },
    };
    const s = houseInput('sheets-regenerate-ms', run, 'desktop');
    assert.equal(s.value, 812.3);
    assert.deepEqual(s.details.sheets, ['A-0', 'A-1']);
    const p = houseInput('pdf-export-full-set-ms', run, 'desktop');
    assert.equal(p.value, 4210);
    assert.equal(p.details.pages, 2);
    assert.equal(p.details.textPages, 2);
    assert.equal(p.details.kind, 'export');
    const t = houseInput('takeoff-update-ms', run, 'desktop');
    assert.equal(t.value, 48.3);
    assert.equal(t.details.edit, 'remove one recessed_light');
    assert.equal(t.details.object, 'd');
    const failed = houseInput('takeoff-update-ms', { errors: { takeoff: 'no takeoff tab' } }, 'desktop');
    assert.equal(failed.error, 'step_failed');
    assert.equal(failed.details.step, 'takeoff');
    assert.equal(failed.details.message, 'no takeoff tab');
    assert.equal(houseInput('sheets-regenerate-ms', { unexpected: true }, 'desktop').error, 'unexpected_error');
    assert.equal(houseInput('pdf-export-full-set-ms', { error: 'no_house_project' }, 'desktop').error, 'no_house_project');
  });
});

/** A PDF in PDFKit's layout: a catalog, a page tree and one page object per content (FlateDecode when `flate`). */
function pdfOf(contents, { flate = true, fontObj = true } = {}) {
  const parts = ['%PDF-1.3\n'];
  let n = 3;
  const pageIds = [];
  for (const c of contents) {
    const page = n++;
    const stream = n++;
    pageIds.push(page);
    parts.push(`${page} 0 obj\n<< /Type /Page /Parent 2 0 R /Contents ${stream} 0 R >>\nendobj\n`);
    const body = flate ? zlib.deflateSync(Buffer.from(c, 'latin1')) : Buffer.from(c, 'latin1');
    parts.push(
      `${stream} 0 obj\n<< /Length ${body.length}${flate ? ' /Filter /FlateDecode' : ''} >>\nstream\n`,
      body.toString('latin1'),
      '\nendstream\nendobj\n',
    );
  }
  parts.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  parts.push(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`);
  if (fontObj) parts.push(`${n} 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /Inter >>\nendobj\n`);
  parts.push('%%EOF\n');
  return Buffer.from(parts.join(''), 'latin1');
}

const TEXT = 'BT /F1 12 Tf 72 700 Td (A-1 Existing layout) Tj ET';
const HEX_TEXT = 'BT /F1 9 Tf 10 10 Td <0041002D0031> Tj ET';
const LINES_ONLY = '0 0 m 100 100 l S';

describe('EZD-3157 pdfFacts (AC-EZD-3157-3 one page per sheet, vector text)', () => {
  test('counts pages and the pages that show text with a font, compressed or not', async () => {
    const { pdfFacts } = await facts();
    assert.deepEqual(pdfFacts(pdfOf([TEXT, HEX_TEXT, LINES_ONLY])), { pages: 3, textPages: 2, fonts: 1, images: 0 });
    assert.deepEqual(pdfFacts(pdfOf([TEXT, TEXT], { flate: false })), { pages: 2, textPages: 2, fonts: 1, images: 0 });
  });

  test('a page that only paints a picture has no vector text', async () => {
    const { pdfFacts } = await facts();
    const picture = pdfOf(['q 612 0 0 792 0 0 cm /Im1 Do Q'], { fontObj: false });
    assert.deepEqual(pdfFacts(picture), { pages: 1, textPages: 0, fonts: 0, images: 0 });
  });

  test('bytes that are not a PDF', async () => {
    const { pdfFacts } = await facts();
    assert.deepEqual(pdfFacts(Buffer.from('<html></html>')), { error: 'not_pdf' });
  });
});

// EZD-3112 (attempt 1: the perf check counted 18 of 19 exported pages as having text): a stream is read by its
// /Length, so bytes that look like `endobj`, or a last data byte that is a carriage return, do not cut it short.
describe('EZD-3112 pdfFacts reads each stream by its /Length', () => {
  test('a content stream holding the word endobj still shows its text', async () => {
    const { pdfFacts } = await facts();
    const content = 'BT /F1 12 Tf 72 700 Td (see endobj here) Tj ET';
    assert.deepEqual(pdfFacts(pdfOf([content, TEXT], { flate: false })), { pages: 2, textPages: 2, fonts: 1, images: 0 });
    // Stored (level 0) deflate keeps the bytes as they are, so the compressed stream holds `endobj` too.
    const stored = pdfOfBodies([zlib.deflateSync(Buffer.from(content, 'latin1'), { level: 0 })]);
    assert.ok(stored.toString('latin1').includes('(see endobj here)'));
    assert.deepEqual(pdfFacts(stored), { pages: 1, textPages: 1, fonts: 1, images: 0 });
  });

  test('a compressed stream whose last byte is a carriage return keeps that byte', async () => {
    const { pdfFacts } = await facts();
    let body = null;
    for (let i = 0; i < 5000 && body === null; i++) {
      const b = zlib.deflateSync(Buffer.from(`BT /F1 12 Tf 72 700 Td (Sheet${'_'.repeat(i)}) Tj ET`, 'latin1'));
      if (b[b.length - 1] === 0x0d) body = b;
    }
    assert.ok(body !== null, 'a deflate ending in 0x0d');
    assert.deepEqual(pdfFacts(pdfOfBodies([body])), { pages: 1, textPages: 1, fonts: 1, images: 0 });
  });

  test('a /Length held in another object', async () => {
    const { pdfFacts } = await facts();
    const body = zlib.deflateSync(Buffer.from(TEXT, 'latin1'));
    assert.deepEqual(pdfFacts(pdfOfBodies([body], { indirect: true })), { pages: 1, textPages: 1, fonts: 1, images: 0 });
    // Four pages put the later length objects at numbers 11 and 14, past one digit.
    const four = pdfOfBodies([body, body, body, body], { indirect: true });
    assert.ok(four.toString('latin1').includes('/Length 14 0 R'));
    assert.deepEqual(pdfFacts(four), { pages: 4, textPages: 4, fonts: 1, images: 0 });
  });

  test('an image whose bytes hold endobj does not hide the next page', async () => {
    const { pdfFacts } = await facts();
    const image = Buffer.from('\x00\x01 endobj 7 0 obj << /Type /Page >> \xff', 'latin1');
    const pdf = pdfOfBodies([zlib.deflateSync(Buffer.from(TEXT, 'latin1'))], { image });
    assert.deepEqual(pdfFacts(pdf), { pages: 1, textPages: 1, fonts: 1, images: 1 });
  });
});

/** Like pdfOf, from FlateDecode stream bodies as given; `indirect` puts each /Length in its own object. */
function pdfOfBodies(bodies, { indirect = false, image = null } = {}) {
  const parts = ['%PDF-1.3\n'];
  let n = 3;
  const pageIds = [];
  if (image !== null) {
    parts.push(
      `${n++} 0 obj\n<< /Type /XObject /Subtype /Image /Length ${image.length} >>\nstream\n`,
      image.toString('latin1'),
      '\nendstream\nendobj\n',
    );
  }
  for (const body of bodies) {
    const page = n++;
    const stream = n++;
    pageIds.push(page);
    parts.push(`${page} 0 obj\n<< /Type /Page /Parent 2 0 R /Contents ${stream} 0 R >>\nendobj\n`);
    const length = indirect ? `${n} 0 R` : `${body.length}`;
    parts.push(`${stream} 0 obj\n<< /Length ${length} /Filter /FlateDecode >>\nstream\n`, body.toString('latin1'), '\nendstream\nendobj\n');
    if (indirect) parts.push(`${n++} 0 obj\n${body.length}\nendobj\n`);
  }
  parts.push(`1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n`);
  parts.push(`2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((p) => `${p} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`);
  parts.push(`${n} 0 obj\n<< /Type /Font /Subtype /Type0 /BaseFont /Inter >>\nendobj\n`);
  parts.push('%%EOF\n');
  return Buffer.from(parts.join(''), 'latin1');
}
