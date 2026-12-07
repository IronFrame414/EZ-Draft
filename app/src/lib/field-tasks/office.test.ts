// EZD-1420 AC-EZD-1420-1 (grouping half): "AI drafts for a kitchen appear grouped by phase". Expected values: S22
// Layout "rooms, each with its phases from the template (demo → rough-in → inspection → drywall → finish)"; S15h
// default sequence Demo, Rough-in, Inspection, Drywall, Finish (templates.ts DEFAULT_PHASE_NAMES); S22 Validation
// "tasks tied to deleted objects are flagged"; board S22 footer Published / Drafts / Done on site.
import { describe, expect, it } from 'vitest';
import { groupTasks, hasMissingLink, roomsOf, taskCounts, type OfficeTask } from './office';

const task = (o: Partial<OfficeTask> & Pick<OfficeTask, 'id' | 'phase'>): OfficeTask => ({
  roomId: 'k1',
  room: 'Kitchen',
  phasePosition: 0,
  position: 0,
  textEn: 'Task',
  status: 'draft',
  linkedObjects: [],
  photos: 0,
  done: null,
  fromAi: true,
  ...o,
});

describe('EZD-1420 groupTasks', () => {
  it('lists a kitchen with the default five phases, each with its tasks in task order', () => {
    const tasks = [
      task({ id: 'a', phase: 'Rough-in', phasePosition: 1, position: 1, textEn: 'Second' }),
      task({ id: 'b', phase: 'Demo', phasePosition: 0, position: 0 }),
      task({ id: 'c', phase: 'Rough-in', phasePosition: 1, position: 0, textEn: 'First' }),
    ];
    const [kitchen] = groupTasks([{ id: 'k1', name: 'Kitchen', roomType: 'kitchen' }], [], tasks);
    expect(kitchen!.name).toBe('Kitchen');
    expect(kitchen!.count).toBe(3);
    expect(kitchen!.phases.map((p) => p.name)).toEqual([
      'Demo',
      'Rough-in',
      'Inspection',
      'Drywall',
      'Finish',
    ]);
    expect(kitchen!.phases[1]!.tasks.map((t) => t.textEn)).toEqual(['First', 'Second']);
    expect(kitchen!.phases[0]!.tasks.map((t) => t.id)).toEqual(['b']);
    expect(kitchen!.phases[2]!.tasks).toEqual([]);
  });

  it('uses the company template for the room type, and keeps a task whose phase is not in it', () => {
    const templates = [
      {
        roomType: 'kitchen' as const,
        phases: [
          { id: 'p1', name: 'Demo', tasks: [] },
          { id: 'p2', name: 'Cabinets', tasks: [] },
        ],
      },
    ];
    const tasks = [
      task({ id: 'x', phase: 'Paint', phasePosition: 4 }),
      task({ id: 'y', phase: 'cabinets' }),
    ];
    const [kitchen] = groupTasks(
      [{ id: 'k1', name: 'Kitchen', roomType: 'kitchen' }],
      templates,
      tasks,
    );
    expect(kitchen!.phases.map((p) => [p.name, p.tasks.map((t) => t.id)])).toEqual([
      ['Demo', []],
      ['Cabinets', ['y']],
      ['Paint', ['x']],
    ]);
  });

  it('a bedroom uses the Other template, as the AI draft job does', () => {
    const templates = [
      { roomType: 'other' as const, phases: [{ id: 'p1', name: 'Prep', tasks: [] }] },
    ];
    const rooms = roomsOf(
      new Map([
        ['b1', { type: 'room', data: { attributes: { name: 'Bed 2', roomType: 'bedroom' } } }],
      ]),
    );
    expect(rooms).toEqual([{ id: 'b1', name: 'Bed 2', roomType: null }]);
    const [bed] = groupTasks(rooms, templates, [task({ id: 't', roomId: 'b1', phase: 'Prep' })]);
    expect(bed!.phases.map((p) => [p.name, p.tasks.length])).toEqual([['Prep', 1]]);
  });

  it('lists a room with no tasks, and a room the model no longer has after the model rooms', () => {
    const groups = groupTasks(
      [
        { id: 'k1', name: 'Kitchen', roomType: 'kitchen' },
        { id: 'l1', name: 'Laundry', roomType: null },
      ],
      [],
      [task({ id: 'z', roomId: 'gone', room: 'Old bath', phase: 'Demo' })],
    );
    expect(groups.map((g) => [g.name, g.count])).toEqual([
      ['Kitchen', 0],
      ['Laundry', 0],
      ['Old bath', 1],
    ]);
    expect(groups[1]!.phases).toHaveLength(5);
  });
});

describe('EZD-1420 counts, missing links and rooms', () => {
  it('counts published, drafts and done', () => {
    expect(
      taskCounts([
        task({ id: '1', phase: 'Demo' }),
        task({ id: '2', phase: 'Demo', status: 'published' }),
        task({ id: '3', phase: 'Demo', status: 'done' }),
        task({ id: '4', phase: 'Demo' }),
      ]),
    ).toEqual({ published: 1, drafts: 2, done: 1 });
  });

  it('flags a task whose linked object is gone', () => {
    const has = (id: string) => id === 'w1';
    expect(hasMissingLink(task({ id: '1', phase: 'Demo', linkedObjects: ['w1'] }), has)).toBe(
      false,
    );
    expect(hasMissingLink(task({ id: '1', phase: 'Demo', linkedObjects: ['w1', 'w2'] }), has)).toBe(
      true,
    );
    expect(hasMissingLink(task({ id: '1', phase: 'Demo' }), has)).toBe(false);
  });

  it('reads the rooms of the model in order, with their type', () => {
    const objects = new Map<string, { type: string; data: Record<string, unknown> }>([
      ['r1', { type: 'room', data: { attributes: { name: ' Kitchen ', roomType: 'kitchen' } } }],
      ['w1', { type: 'wall', data: {} }],
      ['r2', { type: 'room', data: { attributes: { name: 'Hall', roomType: null } } }],
    ]);
    expect(roomsOf(objects)).toEqual([
      { id: 'r1', name: 'Kitchen', roomType: 'kitchen' },
      { id: 'r2', name: 'Hall', roomType: null },
    ]);
  });
});
