// EZD-2071 (AC-EZD-2071-2): what the lane's Storage stack says about itself, so a storage test waits on that
// instead of a fixed time. `GET <api>/storage/v1/status` answers 200 once Storage takes requests; the Date header
// of that answer is the stack's own clock (whole seconds), the clock a signed link's `exp` is checked against.
// A wait ends the moment the state is reached. It gives up at `withinMs`, which the caller sets inside its own
// test or hook limit, and then says what Storage last answered.
export type StorageState = {
  // The status call answered 200.
  ready: boolean;
  // HTTP status of the status call; null when the call itself failed.
  status: number | null;
  // The stack's clock in whole seconds since the epoch; null when no usable Date header came back.
  clockSeconds: number | null;
};

export type StorageStateOptions = {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
};

export type StorageWaitOptions = StorageStateOptions & {
  withinMs: number;
  pollMs?: number;
};

const DEFAULT_POLL_MS = 100;

function statusUrl(baseUrl: string | undefined): string {
  const base = baseUrl ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) throw new Error('storage_state_no_url');
  return `${base.replace(/\/+$/, '')}/storage/v1/status`;
}

export async function readStorageState(opts: StorageStateOptions = {}): Promise<StorageState> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(statusUrl(opts.baseUrl), { cache: 'no-store' });
  } catch {
    return { ready: false, status: null, clockSeconds: null };
  }
  await response.arrayBuffer();
  const date = Date.parse(response.headers.get('date') ?? '');
  return {
    ready: response.status === 200,
    status: response.status,
    clockSeconds: Number.isNaN(date) ? null : Math.floor(date / 1000),
  };
}

async function waitFor<S>(
  read: () => Promise<S>,
  reached: (state: S) => boolean,
  describe: (state: S) => string,
  what: string,
  opts: { withinMs: number; pollMs?: number },
): Promise<S> {
  const pollMs = opts.pollMs ?? DEFAULT_POLL_MS;
  const giveUpAt = Date.now() + opts.withinMs;
  for (;;) {
    const state = await read();
    if (reached(state)) return state;
    if (Date.now() + pollMs > giveUpAt) {
      throw new Error(`storage_state_not_reached: ${what}; last ${describe(state)}`);
    }
    await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
}

export function waitForStorageState(
  reached: (state: StorageState) => boolean,
  what: string,
  opts: StorageWaitOptions,
): Promise<StorageState> {
  return waitFor(
    () => readStorageState(opts),
    reached,
    (s) => `status ${s.status ?? 'no answer'}, clock ${s.clockSeconds ?? 'unknown'}`,
    what,
    opts,
  );
}

// Storage takes requests.
export function waitForStorageReady(opts: StorageWaitOptions): Promise<StorageState> {
  return waitForStorageState((s) => s.ready, 'Storage ready', opts);
}

// Storage is ready and its clock has reached `epochSeconds`: a token whose `exp` is that second is now expired
// for Storage (a token is expired from the second of its `exp` on).
export function waitForStorageClock(
  epochSeconds: number,
  opts: StorageWaitOptions,
): Promise<StorageState> {
  return waitForStorageState(
    (s) => s.ready && s.clockSeconds !== null && s.clockSeconds >= epochSeconds,
    `Storage clock at ${epochSeconds}`,
    opts,
  );
}

// A resumable (TUS) upload as Storage holds it: the answer to a HEAD on the upload's own address, signed with the
// upload's token as the browser signs it.
export type ResumableUploadState = {
  // HTTP status of the HEAD; null when the call itself failed.
  status: number | null;
  // Bytes Storage has stored for the upload; null when no usable Upload-Offset header came back.
  offset: number | null;
};

export async function readResumableUploadState(
  resumeUrl: string,
  token: string,
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<ResumableUploadState> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await fetchImpl(resumeUrl, {
      method: 'HEAD',
      headers: { 'Tus-Resumable': '1.0.0', 'x-signature': token },
    });
  } catch {
    return { status: null, offset: null };
  }
  const raw = response.headers.get('upload-offset')?.trim() ?? '';
  return { status: response.status, offset: /^\d+$/.test(raw) ? Number(raw) : null };
}

// Storage answers 200 for the upload and holds exactly `offset` bytes of it: the upload is there, free to be
// continued, at that offset.
export function waitForResumableUploadOffset(
  resumeUrl: string,
  token: string,
  offset: number,
  opts: { fetchImpl?: typeof fetch; withinMs: number; pollMs?: number },
): Promise<ResumableUploadState> {
  return waitFor(
    () => readResumableUploadState(resumeUrl, token, opts),
    (s) => s.status === 200 && s.offset === offset,
    (s) => `status ${s.status ?? 'no answer'}, offset ${s.offset ?? 'unknown'}`,
    `upload at offset ${offset}`,
    opts,
  );
}
