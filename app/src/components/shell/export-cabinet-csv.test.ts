// EZD-721 (08 Exports "Cabinet schedule / order | CSV | Code, qty, finish, notes"; AC-EZD-409-2 "one row per code"):
// the Export menu's cabinet schedule file counts every run on every floor of the open model, one row per code, named
// with the schedule's own file name. Expected rows worked by hand from the model below.
import { describe, expect, it } from 'vitest';
import { en } from '../../server/messages/catalogs/en';
import type { MessageKey } from '../../server/messages/catalog';
import type { Objects } from '../../editor/model/patches';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { cabinetScheduleFile } from './export-cabinet-csv';
import { boardModel } from '../../editor/cabinets/test-utils/board-run';

const t = (key: MessageKey, params?: Readonly<Record<string, string | number>>) =>
  (en[key] as string).replace(/\{(\w+)\}/g, (_m, n: string) => String(params?.[n]));

describe('EZD-721 cabinet schedule file', () => {
  it('board S04 back wall run: one row per code, sorted by code, named Cabinet schedule.csv', () => {
    // Board S04 back wall run (test-utils/board-run.ts): F3, B15, DW24, SB36, B18, B21 base, W1530 and W3030 upper,
    // all New with no finish, in "Back wall run".
    const file = cabinetScheduleFile(boardModel(), t);
    expect(file.name).toBe('Cabinet schedule.csv');
    expect(file.csv).toBe(
      [
        'Code,Qty,Finish,Notes',
        'B15,1,,Back wall run',
        'B18,1,,Back wall run',
        'B21,1,,Back wall run',
        'DW24,1,,Back wall run',
        'F3,1,,Back wall run',
        'SB36,1,,Back wall run',
        'W1530,1,,Back wall run',
        'W3030,1,,Back wall run',
        '',
      ].join('\r\n'),
    );
  });

  it('a model with no cabinets gives the heading row alone', () => {
    const empty: Objects = new Map<string, ObjectValue>();
    expect(cabinetScheduleFile(empty, t).csv).toBe('Code,Qty,Finish,Notes\r\n');
  });
});
