// EZD-721 (08 Exports "Cabinet schedule / order | CSV and on sheets | Code, qty, finish, notes | Export"; assumptions
// EZD-721 "Cabinet schedule (CSV) from EZD-409"): the Export menu's cabinet schedule file, the same rows and CSV as the
// schedule's own Export CSV (EZD-409, lib/cabinets/cabinet-schedule.ts), across every floor of the open model. Loaded
// on the entry's first press with the cabinet messages (features/export-menu.tsx), so it is not in the editor's first
// load.
import { cabinetSchedule, cabinetScheduleCsv } from '../../lib/cabinets/cabinet-schedule';
import type { MessageKey } from '../../server/messages/catalog';
import { modelObjects } from '../../editor/cabinets/cabinet-view';
import type { Objects } from '../../editor/model/patches';

type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** The file name and CSV text of the open model's cabinet schedule. */
export function cabinetScheduleFile(objects: Objects, t: Translate): { name: string; csv: string } {
  const rows = cabinetSchedule(modelObjects(objects));
  const csv = cabinetScheduleCsv(rows, {
    headers: [
      t('office.cabinets.schedule_code'),
      t('office.cabinets.schedule_qty'),
      t('office.cabinets.schedule_finish'),
      t('office.cabinets.schedule_notes'),
    ],
    existing: (count) => t('office.cabinets.schedule_existing', { count }),
  });
  return { name: t('office.cabinets.schedule_file'), csv };
}
