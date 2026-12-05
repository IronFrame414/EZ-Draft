// EZD-2002 (audit 2026-11-27 A1; AC-EZD-2002-1), moved here unchanged by EZD-1403 (11 Budgets: the editor's first
// download had no room for the phone's field pack wait): the field pack read waits FIELD_WAIT_MS for the network.
// When it has not answered by then, answers with a server error (5xx) or fails, the stored pack answers (when there
// is one); a whole answer that lands after the stored pack answered is stored and handed to the `fresh` listeners,
// so the screen shows it in place. The phone's field pack screen makes its cache here; the editor's has none.
import {
  createProjectCache,
  type FieldPackContext,
  type FieldPackRead,
  type ProjectCache,
} from './project-cache';
import { FIELD_WAIT_MS } from './sw-constants.mjs';
import { isStorable } from './sw-rules.mjs';

export const fieldPackRead: FieldPackRead = async (c: FieldPackContext) => {
  const { attempt, href, readStored, fromStored, keep } = c;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<{ late: true }>((resolve) => {
    timer = setTimeout(() => resolve({ late: true }), FIELD_WAIT_MS);
  });
  const first = await Promise.race([
    attempt.then(
      (response) => ({ response }),
      (error: unknown) => ({ error }),
    ),
    late,
  ]);
  clearTimeout(timer);
  if ('late' in first) {
    const stored = await readStored();
    if (!stored) {
      const response = await attempt;
      if (isStorable(response)) void keep(href, response.clone());
      return response;
    }
    void attempt
      .then(async (response) => {
        if (!isStorable(response)) return;
        await keep(href, response.clone());
        const body: unknown = await response.json();
        c.fresh(href, body);
      })
      .catch(() => {});
    return fromStored(stored);
  }
  if ('error' in first) {
    const stored = await readStored();
    if (!stored) throw first.error;
    return fromStored(stored);
  }
  const response = first.response;
  if (response.status >= 500) {
    const stored = await readStored();
    return stored ? fromStored(stored) : response;
  }
  if (isStorable(response)) void keep(href, response.clone());
  return response;
};

// The project cache with the field pack read.
export function createFieldPackCache(
  opts: Omit<NonNullable<Parameters<typeof createProjectCache>[0]>, 'fieldPack'> = {},
): ProjectCache {
  return createProjectCache({ ...opts, fieldPack: fieldPackRead });
}
