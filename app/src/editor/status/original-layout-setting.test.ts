// EZD-3038b (AC-EZD-3038b-1, -2; ticket text: "a button to set the original layout, then a label showing it is set with
// a Reopen action"; wording in vault/build/assumptions/EZD-3038b.md). The Original layout step without React: each
// press asks first, only a confirm reaches the server, the state moves only on the server's answer, and a failure
// shows a message. The server and the confirm dialog are stubs (CLAUDE.md rule 5).
import { describe, expect, it, vi } from 'vitest';
import type { ConfirmChoice, ConfirmOptions } from '../../components/states/confirm-controller';
import type { OriginalLayoutAction, OriginalLayoutAnswer } from '../../lib/plan/original-layout';
import { createT, type Message } from '../../lib/messages';
import { catalogFor, type MessageKey } from '../../server/messages/catalog';
import { confirmOriginalLayout, createOriginalLayoutSetting } from './original-layout-setting';

const V1 = 'a1a1a1a1-0000-4000-8000-000000000001';
const t = createT('en', catalogFor('office', 'en') as Readonly<Record<MessageKey, Message>>);

function setup(answer: OriginalLayoutAnswer, canEdit = true) {
  const post = vi.fn(async (_a: OriginalLayoutAction) => answer);
  const setting = createOriginalLayoutSetting({
    layout: { versionId: null, reopened: false },
    canEdit,
    post,
  });
  return { setting, post };
}

const confirmWith = (choice: ConfirmChoice) => {
  const asked: ConfirmOptions[] = [];
  const fn = vi.fn(async (o: ConfirmOptions) => {
    asked.push(o);
    return choice;
  });
  return { fn, asked };
};

describe('EZD-3038b the Original layout step', () => {
  it('Set asks first in the style of the Send dialog; Cancel leaves it not set and calls nothing', async () => {
    const { setting, post } = setup({ ok: true, state: { versionId: V1, reopened: false } });
    const c = confirmWith('cancel');
    expect(await confirmOriginalLayout(setting, c.fn, 'set')).toBe(false);
    expect(post).not.toHaveBeenCalled();
    expect(setting.get().layout).toEqual({ versionId: null, reopened: false });
    expect(setting.newObjectStatus()).toBe('existing');
    const o = c.asked[0]!;
    expect(t(o.title)).toBe('Set the original layout?');
    expect(t(o.message!)).toBe(
      'The plan as it is now is saved as the Original layout. After this, what you draw is new work and deleting an existing item marks it demo.',
    );
    expect(t(o.confirmLabel)).toBe('Set original layout');
  });

  it('Set confirmed calls the server once and takes its answer: set, and new work is new', async () => {
    const { setting, post } = setup({ ok: true, state: { versionId: V1, reopened: false } });
    const seen: boolean[] = [];
    setting.subscribe(() => seen.push(setting.get().busy));
    expect(await confirmOriginalLayout(setting, confirmWith('confirm').fn, 'set')).toBe(true);
    expect(post.mock.calls).toEqual([['set']]);
    expect(seen).toEqual([true, false]);
    expect(setting.get().layout).toEqual({ versionId: V1, reopened: false });
    expect(setting.newObjectStatus()).toBe('new');
  });

  it('Reopen asks first; confirmed, new work is existing again', async () => {
    const post = vi.fn(async () => ({ ok: true as const, state: { versionId: V1, reopened: true } }));
    const setting = createOriginalLayoutSetting({
      layout: { versionId: V1, reopened: false },
      canEdit: true,
      post,
    });
    const c = confirmWith('confirm');
    expect(await confirmOriginalLayout(setting, c.fn, 'reopen')).toBe(true);
    expect(t(c.asked[0]!.title)).toBe('Reopen the original layout?');
    expect(t(c.asked[0]!.message!)).toBe(
      'While it is reopened, what you draw is existing again. Set it again when the corrections are done; the earlier Original layout is kept in Versions.',
    );
    expect(t(c.asked[0]!.confirmLabel)).toBe('Reopen');
    expect(post.mock.calls).toEqual([['reopen']]);
    expect(setting.newObjectStatus()).toBe('existing');
  });

  it('a refused or failed call leaves the state and shows a message', async () => {
    const refused = setup({ ok: false, messageKey: 'error.original_layout_set' });
    expect(await refused.setting.set()).toBe(false);
    expect(refused.setting.get().layout).toEqual({ versionId: null, reopened: false });
    expect(t(refused.setting.get().error!)).toBe(
      'The original layout is already set. Reopen it to make corrections.',
    );

    const failed = setup({ ok: false, messageKey: null });
    expect(await failed.setting.set()).toBe(false);
    expect(t(failed.setting.get().error!)).toBe("Couldn't save the original layout. Try again.");
    expect(failed.setting.newObjectStatus()).toBe('existing');
  });

  it('a view-only user cannot set or reopen: nothing is asked and nothing is sent', async () => {
    const { setting, post } = setup({ ok: true, state: { versionId: V1, reopened: false } }, false);
    const c = confirmWith('confirm');
    expect(await confirmOriginalLayout(setting, c.fn, 'set')).toBe(false);
    expect(await setting.reopen()).toBe(false);
    expect(c.fn).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });

  it('Set saves the latest edits first, as Send does; still unsaved, nothing is set and a message says so', async () => {
    const post = vi.fn(async () => ({ ok: true as const, state: { versionId: V1, reopened: false } }));
    const unsaved = createOriginalLayoutSetting({
      layout: { versionId: null, reopened: false },
      canEdit: true,
      post,
      flush: async () => false,
    });
    expect(await unsaved.set()).toBe(false);
    expect(post).not.toHaveBeenCalled();
    expect(unsaved.newObjectStatus()).toBe('existing');
    expect(t(unsaved.get().error!)).toBe(
      "Your latest changes aren't saved yet, so the original layout wasn't set. Try again once they save.",
    );

    const order: string[] = [];
    const saved = createOriginalLayoutSetting({
      layout: { versionId: null, reopened: false },
      canEdit: true,
      post: async () => {
        order.push('post');
        return { ok: true, state: { versionId: V1, reopened: false } };
      },
      flush: async () => {
        order.push('flush');
        return true;
      },
    });
    expect(await saved.set()).toBe(true);
    expect(order).toEqual(['flush', 'post']);
  });
});
