// EZD-701 (AC-EZD-701-1, -2). Expected sets: S13 Decision 1 and 09h Sheet set rules, Q-0779 (the RCP only with the
// Reflected ceiling plan box ticked), Q-0764 (the other boxes do not change the set).
// EZD-3075a (AC-EZD-3075a-1): the numbers, titles and order are the ticket's new list (spec "Sheets and export" changed
// by the audit's decision 2): A-0 Cover, A-1 Existing layout, A-2 Floor plan, A-3 Elevations, A-4 Details, D-1
// Demolition plan, E-1 Electrical and lighting plan, E-2 Panel + load calc, R-1 Finish schedule + renders, X-1 Custom
// last; the kept RCP is A-6 (vault/build/assumptions/EZD-3075a.md).
// EZD-3090a (spec "Out of scope": the reflected ceiling plan; AC-EZD-3090a-1): the RCP sheet is gone, so the
// Reflected ceiling plan box adds no sheet.
import { describe, expect, it } from 'vitest';
import { defaultSheetSet, defaultSheetSetData, sheetsForSet } from './sheet-set';

const BASE = ['A-0', 'A-1', 'A-2', 'A-3', 'A-4', 'D-1', 'E-1', 'E-2', 'R-1', 'X-1'];

describe('EZD-701 default sheet set', () => {
  it('AC-1: no boxes ticked gives the ten default sheets, no RCP', () => {
    const set = defaultSheetSet([]);
    expect(set.map((s) => s.number)).toEqual(BASE);
    expect(set.map((s) => s.title)).toEqual([
      'Cover',
      'Existing layout',
      'Floor plan',
      'Elevations',
      'Details',
      'Demolition plan',
      'Electrical and lighting plan',
      'Panel + load calc',
      'Finish schedule + renders',
      'Custom',
    ]);
    expect(set.every((s) => s.viewports.length === 0)).toBe(true);
  });

  it('EZD-3090a: the Reflected ceiling plan box adds no sheet', () => {
    const set = defaultSheetSet(['rcp']);
    expect(set.map((s) => s.number)).toEqual(BASE);
    expect(set.map((s) => s.title)).not.toContain('RCP');
  });

  it('the Electrical, Plumbing, Mechanical and Reflected ceiling plan boxes do not change the set', () => {
    expect(defaultSheetSet(['electrical', 'plumbing', 'mechanical']).map((s) => s.number)).toEqual(BASE);
    expect(defaultSheetSet(['electrical', 'plumbing', 'mechanical', 'rcp']).map((s) => s.number)).toEqual(BASE);
  });

  it('groups the sheets Architectural, Demolition, Electrical, Renderings, Custom', () => {
    expect(defaultSheetSet(['rcp']).map((s) => s.group)).toEqual([
      ...Array<string>(5).fill('architectural'),
      'demolition',
      'electrical',
      'electrical',
      'renderings',
      'custom',
    ]);
  });
});

// EZD-726 (AC-EZD-726-1). Expected sets: S13 Decision 10 (the client set holds the renders and finish schedule, now
// R-1; countertop sheets come with EZD-720), S13 Decision 1 and Q-0779 for the permit set.
describe('EZD-726 sheets of each set', () => {
  it('the permit set is the default set', () => {
    expect(sheetsForSet('permit', []).map((s) => s.number)).toEqual(BASE);
    expect(sheetsForSet('permit', ['rcp']).map((s) => s.number)).toEqual(BASE);
  });

  it('the client set holds R-1 Finish schedule + renders, whatever the scope boxes, and not X-1', () => {
    const r1 = {
      number: 'R-1',
      title: 'Finish schedule + renders',
      group: 'renderings',
      viewports: [],
    };
    expect(sheetsForSet('client', [])).toEqual([r1]);
    expect(sheetsForSet('client', ['rcp', 'electrical', 'plumbing', 'mechanical'])).toEqual([r1]);
  });

  // EZD-3088a: both kinds now start at 11x17 (spec "Scale and paper": "11x17 by default"; audit decision 4).
  it('an unchanged set: permit and client 11x17, key on every sheet, never issued (03d; EZD-3088a)', () => {
    const rest = {
      sheetIds: [],
      keyPlacement: 'every_sheet',
      submittalProfileId: null,
      lastIssuedVersionId: null,
    };
    expect(defaultSheetSetData('permit')).toEqual({ kind: 'permit', size: '11x17', ...rest });
    expect(defaultSheetSetData('client')).toEqual({ kind: 'client', size: '11x17', ...rest });
  });
});

// EZD-702a (S13 Controls: Sheet row dot, Previous / Next, sheet label "4 of 10", Add sheet types, draft watermark
// "REV n DRAFT · NOT FOR CONSTRUCTION"; S13 Validation Numbering: Rev 0 at permit issue; S13 size toggle 24x36 / 11x17).
import {
  ADD_SHEET_TYPES,
  draftRevision,
  draftWatermark,
  neighbourSheet,
  paperInches,
  sheetDot,
  sheetPosition,
} from './sheet-set';

describe('EZD-702a Sheets screen helpers', () => {
  const withRcp = defaultSheetSet(['rcp']);
  const base = defaultSheetSet([]);

  it('A-2 is 3 of 10 with the RCP box (EZD-3090a: it adds no sheet) and without', () => {
    expect(sheetPosition(withRcp, 'A-2')).toEqual({ index: 3, of: 10 });
    expect(sheetPosition(withRcp, 'A-6')).toBeNull();
    expect(sheetPosition(base, 'A-2')).toEqual({ index: 3, of: 10 });
    expect(sheetPosition(base, 'A-6')).toBeNull();
    expect(sheetPosition(base, 'A3.0')).toBeNull();
  });

  it('Previous and Next walk the set order and stop at the ends', () => {
    expect(neighbourSheet(withRcp, 'A-4', 1)?.number).toBe('D-1');
    expect(neighbourSheet(base, 'A-4', 1)?.number).toBe('D-1');
    expect(neighbourSheet(withRcp, 'D-1', -1)?.number).toBe('A-4');
    expect(neighbourSheet(withRcp, 'A-0', -1)).toBeNull();
    expect(neighbourSheet(withRcp, 'R-1', 1)?.number).toBe('X-1');
    expect(neighbourSheet(withRcp, 'X-1', 1)).toBeNull();
  });

  it('the Add sheet picker offers plan, elevation, details, schedule, renders, blank', () => {
    expect([...ADD_SHEET_TYPES]).toEqual(['plan', 'elevation', 'details', 'schedule', 'renders', 'blank']);
  });

  it('a sheet with open items needs approval; otherwise it is ready to issue', () => {
    expect(sheetDot({ openItems: 0, delta: null })).toBe('ready');
    expect(sheetDot({ openItems: 2, delta: null })).toBe('needs_approval');
  });

  it('a set never issued drafts Rev 0 and its watermark says so', () => {
    expect(draftRevision({ lastIssuedVersionId: null })).toBe(0);
    expect(draftWatermark(0)).toBe('REV 0 DRAFT · NOT FOR CONSTRUCTION');
    expect(draftWatermark(1)).toBe('REV 1 DRAFT · NOT FOR CONSTRUCTION');
  });

  it('24x36 is ARCH D landscape and 11x17 tabloid landscape', () => {
    expect(paperInches('24x36')).toEqual({ width: 36, height: 24 });
    expect(paperInches('11x17')).toEqual({ width: 17, height: 11 });
  });
});

// EZD-3088a (ticket EZD-3088a "All sheets are landscape: 11 x 8 1/2, 17 x 11 and 36 x 24 inches"; spec "Scale and
// paper"): the paper of each set size.
describe('EZD-3088a paper inches', () => {
  it('8.5x11 is 11 x 8.5, 11x17 is 17 x 11, 24x36 is 36 x 24, landscape', () => {
    expect(paperInches('8.5x11')).toEqual({ width: 11, height: 8.5 });
    expect(paperInches('11x17')).toEqual({ width: 17, height: 11 });
    expect(paperInches('24x36')).toEqual({ width: 36, height: 24 });
  });
});
