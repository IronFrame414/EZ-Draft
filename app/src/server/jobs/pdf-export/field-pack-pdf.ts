// EZD-1411 (S17 Controls "Save PDF: Downloads the field pack PDF (in the user's language) to the phone"; 08 Exports
// "Field pack | PDF + offline cache | Per-room pages, tasks, in user's language"; vault/build/assumptions/EZD-1411.md
// Settled "Pages and size"): the field pack PDF writer. Pages in, bytes out; no database.
//
// 11x17 landscape (1224 x 792 pt). One page per room: the header (project title, the room, and "Field pack · issued
// <date> · Version N" in the pack's language), the room's plan from the drawing list (EZD-238, as the phone's Plan tab
// builds it: field-pack/plan/plan-drawing.ts planDrawing) fitted to the plan area with its print marks (NTS) and its
// dimensions, then its tasks by phase in the right-hand column, each with a box (ticked when done at issue). Task
// text is the pack's language (Spanish falls back to English until EZD-1502); drawing notes stay English. Tasks that
// do not fit the column continue on a page of their own for the same room. With no room in the pack, one page holds
// the whole floor and every task.
import PDFDocument from 'pdfkit';
import type { DrawingList } from '@ezdraft/geometry';
import { wrapScopeText } from './scope-pdf';
import { printText, textWidth } from './scope-text';
import { drawViewport, fonts, pagePoints, PT_PER_IN, type FontName } from './write-pdf';

export type FieldPackPdfTask = { phase: string; text: string; done: boolean };

export type FieldPackPdfRoom = {
  // The room's name ("Kitchen"); null on the one page of a pack with no room.
  name: string | null;
  // The room's plan: the floor's drawing list cut to the room (empty: no drawing).
  plan: DrawingList;
  // In phase order, then task order.
  tasks: readonly FieldPackPdfTask[];
};

export type FieldPackPdfInput = {
  // The document title (the file name without ".pdf").
  title: string;
  // "Kitchen remodel · Hendricks".
  heading: string;
  // "Field pack · issued Oct 8 · Version 3", in the pack's language.
  subtitle: string;
  // The column heading ("Tasks" / "Tareas").
  tasksHeading: string;
  rooms: readonly FieldPackPdfRoom[];
};

// The page in paper inches (17 x 11) and its layout.
const MARGIN = 0.5;
const H = 11;
const HEADING_BASELINE = 0.8;
const ROOM_BASELINE = 1.1;
const SUBTITLE_BASELINE = 1.35;
const BODY_TOP = 1.6;
// The plan's area, left; the tasks column, right.
export const PLAN_AREA = { x: MARGIN, y: BODY_TOP, width: 10.5, height: H - BODY_TOP - MARGIN } as const;
export const TASKS_X = 11.5;
export const TASKS_WIDTH = 17 - MARGIN - TASKS_X;
const TASK_PT = 10;
const LINE_IN = 14 / 72;
const PHASE_GAP_IN = 0.12;
const BOX_IN = 0.12;
const TEXT_INDENT_IN = 0.22;
const LAST_BASELINE = H - MARGIN;
const INK = '#000000';

const pt = (inches: number) => inches * PT_PER_IN;

type Line = { kind: 'phase'; text: string } | { kind: 'task'; text: string; first: boolean; done: boolean };

// The tasks column as lines: each phase's name, then its tasks wrapped to the column.
function taskLines(
  tasks: readonly FieldPackPdfTask[],
  measure: (s: string) => number,
): Line[] {
  const out: Line[] = [];
  let phase: string | null = null;
  for (const t of tasks) {
    if (t.phase !== phase) {
      phase = t.phase;
      out.push({ kind: 'phase', text: t.phase });
    }
    wrapScopeText([t.text], pt(TASKS_WIDTH - TEXT_INDENT_IN), measure).forEach((text, i) =>
      out.push({ kind: 'task', text, first: i === 0, done: t.done }),
    );
  }
  return out;
}

export function writeFieldPackPdf(input: FieldPackPdfInput): Promise<Uint8Array> {
  const page = pagePoints('11x17');
  // As writePdf: no default Helvetica, no password options.
  const doc = new PDFDocument({
    size: [page.width, page.height],
    margin: 0,
    font: null,
    autoFirstPage: false,
    info: { Title: input.title, Creator: 'EZ Draft', Producer: 'EZ Draft' },
  });
  for (const [name, bytes] of Object.entries(fonts())) doc.registerFont(name, bytes);
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
  const text = (s: string, font: FontName, sizePt: number, x: number, y: number) =>
    printText(doc, font, sizePt, s, pt(x), pt(y), INK);

  const header = (room: string | null) => {
    doc.addPage({ size: [page.width, page.height], margin: 0 });
    doc.outline.addItem(room ?? input.heading);
    text(input.heading, 'instrument-sans-600', 18, MARGIN, HEADING_BASELINE);
    if (room !== null) text(room, 'instrument-sans-600', 14, MARGIN, ROOM_BASELINE);
    text(input.subtitle, 'dm-mono-400', 10, MARGIN, SUBTITLE_BASELINE);
  };

  for (const room of input.rooms) {
    header(room.name);
    doc.addContent('/EZ_field_plan BMC');
    drawViewport(doc, { list: room.plan, scale: null, area: PLAN_AREA });
    doc.addContent('EMC');
    const lines = taskLines(room.tasks, (s) => textWidth(doc, 'dm-mono-400', TASK_PT, s));
    let baseline = BODY_TOP + 0.2;
    text(input.tasksHeading, 'instrument-sans-600', 14, TASKS_X, baseline);
    baseline += LINE_IN * 1.5;
    doc.addContent('/EZ_field_tasks BMC');
    for (const line of lines) {
      if (baseline > LAST_BASELINE) {
        doc.addContent('EMC');
        header(room.name);
        baseline = BODY_TOP + 0.2;
        doc.addContent('/EZ_field_tasks BMC');
      }
      if (line.kind === 'phase') {
        baseline += PHASE_GAP_IN;
        text(line.text, 'instrument-sans-600', 11, TASKS_X, baseline);
      } else {
        if (line.first) {
          const top = pt(baseline) - pt(BOX_IN) * 0.9;
          doc.lineWidth(0.6).undash().strokeColor(INK).rect(pt(TASKS_X), top, pt(BOX_IN), pt(BOX_IN)).stroke();
          if (line.done) {
            const s = pt(BOX_IN);
            doc
              .moveTo(pt(TASKS_X) + s * 0.2, top + s * 0.55)
              .lineTo(pt(TASKS_X) + s * 0.42, top + s * 0.8)
              .lineTo(pt(TASKS_X) + s * 0.85, top + s * 0.2)
              .stroke();
          }
        }
        text(line.text, 'dm-mono-400', TASK_PT, TASKS_X + TEXT_INDENT_IN, baseline);
      }
      baseline += LINE_IN;
    }
    doc.addContent('EMC');
  }
  doc.end();
  return done;
}
