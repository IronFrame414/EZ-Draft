// EZD-1420 (S22 Field tasks Layout, Controls, States, Permissions, Validation; board S22FieldTasks; AC-EZD-1420-1
// "AI drafts for a kitchen appear grouped by phase"). Rendered to markup with the office messages. Expected values:
// the board's and the spec's words (Draft tasks with AI, From Demo + New objects and room templates, Needs
// connection, Add task, Publish all drafts, Publish to crew, Published / Drafts / Done on site, Published tasks reach
// phones with the next field pack issue), the default phases Demo, Rough-in, Inspection, Drywall, Finish (S15h), and
// "Controls the user lacks are hidden" (S22 Permissions).
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { groupTasks, type FieldTasksList, type OfficeTask } from '../../lib/field-tasks/office';
import { catalogFor } from '../../server/messages/catalog';
import { FieldTaskInspector, FieldTasksBoard, FieldTasksPanel, TaskPhotoThumbs } from './FieldTasks';
import { phaseShown, type FieldTasksState } from './state';

const KITCHEN = 'k1';
const PROJECT = '00000000-0000-4000-8000-000000000001';

const task = (o: Partial<OfficeTask> & Pick<OfficeTask, 'id' | 'textEn'>): OfficeTask => ({
  roomId: KITCHEN,
  room: 'Kitchen',
  phase: 'Rough-in',
  phasePosition: 1,
  position: 0,
  status: 'draft',
  linkedObjects: [],
  photos: 0,
  done: null,
  fromAi: true,
  ...o,
});

const TASKS = [
  task({ id: 'd1', textEn: 'Remove base cabinets', phase: 'Demo', phasePosition: 0 }),
  task({ id: 'r1', textEn: 'Run dedicated 20A GFCI circuit to dishwasher DW24.', position: 0 }),
  task({
    id: 'r2',
    textEn: 'Run 50A range circuit to RNG30.',
    position: 1,
    linkedObjects: ['gone'],
  }),
  task({
    id: 'r3',
    textEn: 'Move sink drain 3" right.',
    position: 2,
    status: 'done',
    done: { by: 'Ana Ruiz', at: '2026-10-10T15:00:00Z' },
  }),
  task({ id: 'r4', textEn: 'Add blocking for wall cabinets.', position: 3, status: 'published' }),
];

function stateOf(
  o: {
    canEdit?: boolean;
    online?: boolean;
    taskId?: string | null;
    tasks?: OfficeTask[];
    hasSentVersion?: boolean;
  } = {},
) {
  const tasks = o.tasks ?? TASKS;
  const canEdit = o.canEdit ?? true;
  const list: FieldTasksList = {
    canEdit,
    tasks: canEdit ? tasks : tasks.filter((t) => t.status !== 'draft'),
    templates: [],
    lastIssue: { issuedAt: '2026-10-08T15:00:00Z', by: 'Josh Bishop', versionNo: 2 },
    hasSentVersion: o.hasSentVersion ?? false,
  };
  const groups = groupTasks(
    [{ id: KITCHEN, name: 'Kitchen', roomType: 'kitchen' }],
    [],
    list.tasks,
  );
  const online = o.online ?? true;
  const noop = async () => {};
  const state: FieldTasksState = {
    list,
    failed: false,
    groups,
    choice: phaseShown(groups, { roomKey: KITCHEN, phase: 'Rough-in' }),
    choose: () => {},
    taskId: o.taskId ?? null,
    selectTask: () => {},
    checked: new Set(),
    toggleChecked: () => {},
    online,
    mayEdit: canEdit && online,
    drafting: false,
    draftFailed: false,
    picking: false,
    busy: false,
    error: null,
    reload: () => {},
    draft: noop,
    add: async () => true,
    change: async () => true,
    remove: noop,
    publish: noop,
    startPick: () => {},
    endPick: noop,
  };
  return state;
}

const render = (ui: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      {ui}
    </MessagesProvider>,
  );

const has = (id: string) => id !== 'gone';

describe('EZD-1420 Tasks tab', () => {
  it('lists the kitchen with its five phases and counts, Draft tasks with AI and the footer', () => {
    const html = render(<FieldTasksPanel state={stateOf()} has={has} roomType="kitchen" />);
    expect(html).toContain('Draft tasks with AI');
    expect(html).toContain('From Demo + New objects and room templates');
    const phases = [...html.matchAll(/data-phase="([^"]+)"/g)].map((m) => m[1]);
    expect(phases).toEqual(['Demo', 'Rough-in', 'Inspection', 'Drywall', 'Finish']);
    expect(html).toContain('1 · Demo');
    expect(html).toContain('2 · Rough-in');
    expect(html).toMatch(/Published<\/span><span>1<\/span>/);
    expect(html).toMatch(/Drafts<\/span><span>3<\/span>/);
    expect(html).toMatch(/Done on site<\/span><span>1<\/span>/);
    expect(html).toContain('Kitchen template in Libraries');
  });

  it('crew: no Draft tasks with AI and no Drafts count', () => {
    const html = render(
      <FieldTasksPanel state={stateOf({ canEdit: false })} has={has} roomType="kitchen" />,
    );
    expect(html).not.toContain('Draft tasks with AI');
    expect(html).not.toContain('Drafts');
  });

  it('offline: Draft tasks with AI is off with Needs connection', () => {
    const html = render(
      <FieldTasksPanel state={stateOf({ online: false })} has={has} roomType="kitchen" />,
    );
    expect(html).toContain('Needs connection');
    expect(html).toMatch(/data-testid="field-tasks-draft" disabled=""/);
  });
});

describe('EZD-1420 task list', () => {
  it('shows the chosen phase with its tasks in order, states, Add task and Publish all drafts', () => {
    const html = render(
      <FieldTasksBoard projectId={PROJECT} onMessage={() => {}} state={stateOf()} has={has} />,
    );
    expect(html).toContain('Kitchen · Rough-in');
    expect(html).toContain('4 tasks · 2 AI drafts to review');
    const rows = [...html.matchAll(/data-testid="field-task-row" data-status="([a-z]+)"/g)].map(
      (m) => m[1],
    );
    expect(rows).toEqual(['draft', 'draft', 'done', 'published']);
    expect(html.indexOf('Run dedicated 20A')).toBeLessThan(html.indexOf('Run 50A range'));
    expect(html).toContain('Add task');
    // The shown phase's drafts only (board S22: the button counts the phase, the footer the project).
    expect(html).toMatch(/Publish all drafts <b>2<\/b>/);
    expect(html).toContain('Ana Ruiz · Oct 10');
    // The field pack bar: the last issue and the drafts not published.
    expect(html).toContain(
      'Last issued Oct 8 · Version 2 · Josh Bishop · crews see changes only after the next issue',
    );
    expect(html).toContain('3 drafts not published');
  });

  it('flags a task whose linked object was deleted', () => {
    const html = render(
      <FieldTasksBoard projectId={PROJECT} onMessage={() => {}} state={stateOf()} has={has} />,
    );
    expect(html.match(/data-testid="field-task-missing-link"/g)).toHaveLength(1);
    expect(html).toContain('A linked object was deleted. Check this task.');
  });

  it('crew sees published and done tasks only, with no edit controls', () => {
    const html = render(
      <FieldTasksBoard
        projectId={PROJECT}
        onMessage={() => {}}
        state={stateOf({ canEdit: false })}
        has={has}
      />,
    );
    expect(html).not.toContain('Add task');
    expect(html).not.toContain('Publish all drafts');
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain('drafts not published');
    expect([...html.matchAll(/data-status="([a-z]+)"/g)].map((m) => m[1])).toEqual([
      'done',
      'published',
    ]);
  });

  it('a room with no tasks shows the empty line', () => {
    const html = render(
      <FieldTasksBoard
        projectId={PROJECT}
        onMessage={() => {}}
        state={stateOf({ tasks: [] })}
        has={has}
      />,
    );
    expect(html).toContain('Draft tasks with AI or add a task');
  });
});

describe('EZD-1420 task inspector', () => {
  it('a draft: English text, linked objects, Pick on plan, Delete and Publish to crew', () => {
    const html = render(<FieldTaskInspector state={stateOf({ taskId: 'r2' })} has={has} />);
    expect(html).toContain('Kitchen · Rough-in');
    expect(html).toContain('task 2 of 4');
    expect(html).toContain('Run 50A range circuit to RNG30.');
    expect(html).toContain('Linked objects');
    expect(html).toContain('A linked object was deleted. Check this task.');
    expect(html).toContain('Pick on plan');
    expect(html).toContain('Delete');
    expect(html).toContain('Publish to crew');
    expect(html).toContain('Published tasks reach phones with the next field pack issue.');
  });

  it('a published task has no Publish to crew; crew gets a read-only text', () => {
    expect(
      render(<FieldTaskInspector state={stateOf({ taskId: 'r4' })} has={has} />),
    ).not.toContain('Publish to crew');
    const crew = render(
      <FieldTaskInspector state={stateOf({ taskId: 'r4', canEdit: false })} has={has} />,
    );
    expect(crew).toContain('readOnly=""');
    expect(crew).not.toContain('Delete');
    expect(crew).not.toContain('Pick on plan');
  });
});

// EZD-1421 (S22 Controls "Issue field pack": the Field pack bar's primary button; "Needs at least one published task
// or a sent version. Offline: disabled with a 'Needs connection' note"; Permissions: Edit field tasks, controls the
// user lacks are hidden; assumptions EZD-1421 wording "Publish a task or send a version first.").
describe('EZD-1421 Issue field pack button', () => {
  const button = (html: string) =>
    html.match(/<button[^>]*data-testid="field-tasks-issue"[^>]*>/)?.[0] ?? null;

  // EZD-1411 (Q-0209; assumptions EZD-1411 Settled "Responsibility box"): with a published task the box and its
  // sentence sit above Issue field pack, unticked, and Issue waits for the tick (the tick is e2e).
  it('shows Issue field pack in the Field pack bar with the responsibility box, waiting for the tick', () => {
    const html = render(
      <FieldTasksBoard projectId={PROJECT} onMessage={() => {}} state={stateOf()} has={has} />,
    );
    expect(html).toContain('Issue field pack');
    const b = button(html);
    expect(b).not.toBeNull();
    expect(b).toContain('disabled');
    expect(html).not.toContain('data-testid="field-tasks-issue-note"');
    const box = html.match(/<label[^>]*data-testid="field-tasks-issue-acknowledge"[^>]*>.*?<\/label>/)?.[0] ?? '';
    expect(box).toContain(
      'I understand EZ Draft does not guarantee code compliance or acceptance by any building department. All responsibility for these drawings and calculations is mine.',
    );
    expect(box).not.toContain('checked');
    expect(html.indexOf('field-tasks-issue-acknowledge')).toBeLessThan(html.indexOf('data-testid="field-tasks-issue"'));
  });

  it('is disabled with "Needs connection" offline', () => {
    const html = render(
      <FieldTasksBoard
        projectId={PROJECT}
        onMessage={() => {}}
        state={stateOf({ online: false })}
        has={has}
      />,
    );
    expect(button(html)).toContain('disabled');
    expect(html).toMatch(/data-testid="field-tasks-issue-note">Needs connection</);
  });

  it('with no published task and no sent version it is disabled with the reason', () => {
    const drafts = TASKS.filter((x) => x.status === 'draft');
    const html = render(
      <FieldTasksBoard
        projectId={PROJECT}
        onMessage={() => {}}
        state={stateOf({ tasks: drafts })}
        has={has}
      />,
    );
    expect(button(html)).toContain('disabled');
    expect(html).toContain('Publish a task or send a version first.');
  });

  it('a sent version is enough without a published task', () => {
    const drafts = TASKS.filter((x) => x.status === 'draft');
    const html = render(
      <FieldTasksBoard
        projectId={PROJECT}
        onMessage={() => {}}
        state={stateOf({ tasks: drafts, hasSentVersion: true })}
        has={has}
      />,
    );
    // EZD-1411: ready, so no reason; Issue waits only for the responsibility box.
    expect(html).not.toContain('data-testid="field-tasks-issue-note"');
    expect(html).toContain('data-testid="field-tasks-issue-acknowledge"');
  });

  it('is hidden without Edit field tasks', () => {
    const html = render(
      <FieldTasksBoard
        projectId={PROJECT}
        onMessage={() => {}}
        state={stateOf({ canEdit: false })}
        has={has}
      />,
    );
    expect(html).not.toContain('Issue field pack');
  });
});

// EZD-2116 (AC-EZD-2116-1 "A task with 2 synced photos shows 2 thumbnails in the office Field tasks inspector, and a
// click opens the photo full size through a signed link of limited life"): the thumbnails, each a link that opens
// the photo in a new tab through the route that redirects to a fresh signed link. The fetch is covered by
// e2e/ezd-2116-task-photos.spec.ts.
describe('EZD-2116 task photos in the inspector', () => {
  const A = '11111111-1111-4111-8111-111111111111';
  const B = '22222222-2222-4222-8222-222222222222';
  it('AC-EZD-2116-1 two photos show two thumbnails, each opening the photo full size', () => {
    const html = render(
      <TaskPhotoThumbs
        projectId={PROJECT}
        taskId="r3"
        photos={[
          { changeId: A, at: '2026-12-14T09:00:00Z', url: 'https://storage.test/a.jpg?token=x' },
          { changeId: B, at: '2026-12-14T09:05:00Z', url: 'https://storage.test/b.jpg?token=y' },
        ]}
      />,
    );
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).toContain('src="https://storage.test/a.jpg?token=x"');
    expect(html).toContain(`href="/api/projects/${PROJECT}/field-tasks/r3/photos?open=${A}"`);
    expect(html).toContain(`href="/api/projects/${PROJECT}/field-tasks/r3/photos?open=${B}"`);
    expect(html).toContain('target="_blank"');
    expect(html).toContain('aria-label="Open photo 2 of 2"');
  });

  it('the count still shows above the thumbnails', () => {
    const tasks = TASKS.map((x) => (x.id === 'r3' ? { ...x, photos: 2 } : x));
    const html = render(<FieldTaskInspector state={stateOf({ taskId: 'r3', tasks })} has={has} projectId={PROJECT} />);
    expect(html).toContain('2 photos');
  });
});

// EZD-2134 (AC-EZD-2134-1 "With a task row handle focused"; AC-EZD-2134-3 "No visible control is added; without Edit
// field tasks the keys move nothing"). The handle is the drag handle itself, now a button that takes focus, one per
// row, named for a screen reader in the wording of Settings, Task templates ("Move {name}. Drag, or use the up and
// down arrow keys.", vault/build/assumptions/EZD-2134.md). The key moves run in e2e/ezd-2134-arrow-key-order.spec.ts.
describe('EZD-2134 task row handle', () => {
  const board = (o: Parameters<typeof stateOf>[0] = {}) =>
    render(<FieldTasksBoard projectId="p1" onMessage={() => {}} state={stateOf(o)} has={has} />);
  const handles = (html: string) => html.match(/<button[^>]*data-testid="field-task-handle"[^>]*>/g) ?? [];

  it('AC-EZD-2134-1 with Edit field tasks each row has one handle that takes focus, named for its task', () => {
    const found = handles(board());
    // Rough-in holds r1, r2, r3 and r4 (TASKS above).
    expect(found).toHaveLength(4);
    expect(found.map((h) => /data-handle-for="([^"]+)"/.exec(h)?.[1])).toEqual([
      'r1',
      'r2',
      'r3',
      'r4',
    ]);
    expect(found[3]).toContain(
      'aria-label="Move Add blocking for wall cabinets.. Drag, or use the up and down arrow keys."',
    );
    for (const h of found) expect(h).not.toMatch(/disabled|tabindex="-1"/);
  });

  it('AC-EZD-2134-3 no visible control is added: the handle holds the drag icon only', () => {
    const html = board();
    const inside = html.match(/<button[^>]*data-testid="field-task-handle"[^>]*>(.*?)<\/button>/g) ?? [];
    expect(inside).toHaveLength(4);
    // No text inside the handle: one icon, the drag handle's, as before.
    for (const h of inside) {
      expect(h.replace(/<[^>]+>/g, '').trim()).toBe('');
      expect(h.match(/<svg/g)).toHaveLength(1);
      expect(h).toContain('drag_handle');
    }
  });

  it('AC-EZD-2134-3 without Edit field tasks, and offline, there is no handle to move a task with', () => {
    expect(handles(board({ canEdit: false }))).toHaveLength(0);
    expect(handles(board({ online: false }))).toHaveLength(0);
  });
});

// EZD-2173 (audit 2026-12-17 A17; AC-EZD-2173-2 "On touch the office Field tasks list shows up and down buttons on
// each row that move it, styled as Send to client's; desktop is unchanged"). The words are Send to client's
// ("Move {label} up", "Move {label} down", EZD-2134) with the task's text; the first row has no up, the last no down.
// The buttons sit in a span the stylesheet hides outside `@media (any-pointer: coarse)` (handle.module.css).
describe('EZD-2173 task row up and down buttons on touch', () => {
  const board = (o: Parameters<typeof stateOf>[0] = {}) =>
    render(<FieldTasksBoard projectId="p1" onMessage={() => {}} state={stateOf(o)} has={has} />);
  const buttons = (html: string, which: 'up' | 'down') =>
    html.match(new RegExp(`<button[^>]*data-testid="field-task-${which}"[^>]*>`, 'g')) ?? [];

  it('AC-EZD-2173-2 each row has up and down, named for its task; the first has no up, the last no down', () => {
    const html = board();
    const up = buttons(html, 'up');
    const down = buttons(html, 'down');
    // Rough-in holds r1, r2, r3 and r4 (TASKS above).
    expect(up).toHaveLength(4);
    expect(down).toHaveLength(4);
    expect(up[1]).toContain('aria-label="Move Run 50A range circuit to RNG30. up"');
    expect(down[1]).toContain('aria-label="Move Run 50A range circuit to RNG30. down"');
    expect(up.map((b) => b.includes('disabled'))).toEqual([true, false, false, false]);
    expect(down.map((b) => b.includes('disabled'))).toEqual([false, false, false, true]);
    expect(html.match(/data-testid="field-task-move"/g)).toHaveLength(4);
  });

  it('AC-EZD-2173-2 without Edit field tasks, and offline, there are no buttons to move a task with', () => {
    expect(buttons(board({ canEdit: false }), 'up')).toHaveLength(0);
    expect(buttons(board({ online: false }), 'down')).toHaveLength(0);
  });
});

describe('EZD-2173 the up and down buttons show on touch only', () => {
  it('AC-EZD-2173-2 hidden by the desktop rule, shown inside any-pointer: coarse', async () => {
    const { readFileSync } = await import('node:fs');
    const css = readFileSync(new URL('./handle.module.css', import.meta.url), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .replace(/\s+/g, ' ');
    const coarseAt = css.indexOf('@media (any-pointer: coarse)', css.indexOf('.moveButtons'));
    expect(coarseAt).toBeGreaterThan(0);
    // The desktop rule, before the touch block: hidden.
    expect(css.slice(0, coarseAt)).toContain('.moveButtons { display: none; }');
    // The touch block: shown in a row, as Send to client's .rowActions.
    expect(css.slice(coarseAt)).toMatch(/\.moveButtons \{ display: inline-flex; gap: 2px; align-items: center; \}/);
  });
});
