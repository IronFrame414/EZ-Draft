// EZD-2017 (flaky-test audit 2026-11-27 row 10): the body of an over-limit put, made as it is sent instead of held
// in memory, and stopped as soon as the server has answered. `sendUntilAnswered` wraps the request: when the answer
// comes back before the last byte has gone out, nothing more is made or sent.
import { spawn } from 'node:child_process';
import type { Readable, Writable } from 'node:stream';

export const STREAM_CHUNK_BYTES = 65536;

export type OverLimitBody = {
  stream: ReadableStream<Uint8Array>;
  // Bytes handed to the request so far.
  sent: () => number;
  // True once `stop` has been called or the request gave the stream up.
  stopped: () => boolean;
  // No byte is handed over after this.
  stop: () => void;
};

export function overLimitBody(
  totalBytes: number,
  opts: { fill?: number; delayMs?: number } = {},
): OverLimitBody {
  const chunk = new Uint8Array(STREAM_CHUNK_BYTES).fill(opts.fill ?? 0x61);
  const delayMs = opts.delayMs ?? 0;
  let sent = 0;
  let stopped = false;
  const stream = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
        const left = totalBytes - sent;
        if (stopped || left <= 0) {
          controller.close();
          return;
        }
        const part = left >= chunk.length ? chunk : chunk.subarray(0, left);
        sent += part.length;
        controller.enqueue(part);
      },
      cancel() {
        stopped = true;
      },
    },
    // Nothing is made ahead of the request asking for it.
    { highWaterMark: 0 },
  );
  return {
    stream,
    sent: () => sent,
    stopped: () => stopped,
    stop: () => {
      stopped = true;
    },
  };
}

// Runs the request and stops the body the moment the request settles, whatever the answer was.
export async function sendUntilAnswered<T>(
  body: OverLimitBody,
  send: (stream: ReadableStream<Uint8Array>) => PromiseLike<T>,
): Promise<T> {
  try {
    return await send(body.stream);
  } finally {
    body.stop();
  }
}

// EZD-2096 (AC-EZD-2096-1): the over-limit put goes to the lane's Storage service itself, not through the lane's
// API gateway. The gateway takes in the whole body before it passes a request on (EZD-2054); Storage refuses on
// the Content-Length header before it reads the body. The Storage container publishes no port, so the request
// travels over a byte pipe into the container (`docker exec -i <container> nc 127.0.0.1 5000`) as plain HTTP/1.1.

// The port Storage listens on inside its container, and the API port of lane 0 with the step between lanes
// (supabase/config.toml [api] port; scripts/db/lane.mjs STACK_PORT_STEP, MAX_LANE).
export const STORAGE_PORT = 5000;
const BASE_API_PORT = 54321;
const LANE_PORT_STEP = 100;
const MAX_LANE = 4;

// A byte pipe to the Storage service's HTTP port: what is written to `input` reaches Storage, what Storage answers
// comes out of `output`.
export type StoragePipe = {
  input: Writable;
  output: Readable;
  close: () => void;
  // EZD-2157: what the pipe's own process said and how it ended, for the error when no answer came back.
  detail?: () => string;
};

export type DeclaredPut = {
  // Path on the Storage service, for example /object/sources/<object path>.
  path: string;
  // The Content-Length the request declares.
  declaredBytes: number;
  headers: Record<string, string>;
};

export type DeclaredAnswer = {
  status: number;
  text: string;
  json: () => unknown;
};

// The Storage container of the stack the API URL belongs to (the CLI's name, scripts/db/lane.mjs stackContainer):
// lane 0 is supabase_storage_<project id>, lane n adds -lane<n>.
export function storageContainer(apiUrl: string, projectId = 'ezdraft'): string {
  const port = Number(new URL(apiUrl).port);
  const lane = (port - BASE_API_PORT) / LANE_PORT_STEP;
  if (!Number.isInteger(lane) || lane < 0 || lane > MAX_LANE) {
    throw new Error(`storage_container_unknown_port: ${port}`);
  }
  return lane === 0 ? `supabase_storage_${projectId}` : `supabase_storage_${projectId}-lane${lane}`;
}

// Opens the pipe into the container. Only the process started here is stopped by close().
export function storagePipe(container: string): StoragePipe {
  const child = spawn(
    'docker',
    ['exec', '-i', container, 'nc', '127.0.0.1', String(STORAGE_PORT)],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let said = '';
  let ended = 'running';
  child.stderr.on('data', (part: Buffer) => {
    if (said.length < 2000) said += part.toString('utf8');
  });
  child.on('exit', (code, signal) => {
    ended = `exit ${code ?? signal}`;
  });
  return {
    detail: () => `${ended}; ${said.trim() || 'no stderr'}`,
    input: child.stdin,
    output: child.stdout,
    close: () => {
      child.stdin.destroy();
      child.kill();
    },
  };
}

type Parsed = { status: number; text: string } | null;

// A whole HTTP/1.1 answer (status line, headers, Content-Length bytes of body), or null while it is incomplete.
// With `ended`, an answer without a Content-Length is whole when the pipe has closed.
function parseAnswer(bytes: Buffer, ended: boolean): Parsed {
  const headEnd = bytes.indexOf('\r\n\r\n');
  if (headEnd < 0) return null;
  const head = bytes.subarray(0, headEnd).toString('latin1');
  const status = /^HTTP\/1\.[01] (\d{3})/.exec(head);
  if (!status) throw new Error('storage_pipe_bad_answer');
  const rest = bytes.subarray(headEnd + 4);
  const length = /^content-length:\s*(\d+)\s*$/im.exec(head);
  if (length) {
    const n = Number(length[1]);
    if (rest.length < n) return null;
    return { status: Number(status[1]), text: rest.subarray(0, n).toString('utf8') };
  }
  return ended ? { status: Number(status[1]), text: rest.toString('utf8') } : null;
}

// Sends one POST that declares `declaredBytes` and hands the body over chunk by chunk, waiting whenever the pipe
// is full. The moment Storage's answer is whole, the body stops and the pipe closes; the bytes handed over by then
// are body.sent().
export function putWithDeclaredLength(
  pipe: StoragePipe,
  put: DeclaredPut,
  body: OverLimitBody,
  // EZD-2157: `headFirstMs` holds the body back until the service has answered the head, or this long has passed
  // without an answer. A service that refuses on the declared length then gets no body byte at all. Without it,
  // a slow answer (a loaded Mac) let megabytes of body pile up behind the refusal; Storage closed on them, the
  // container's `nc` was stopped mid-write and the answer it had not yet read was lost
  // (storage_pipe_closed_without_answer, sent 8,585,216 bytes, received 0). Not a fixed wait: the answer ends it.
  opts: { headFirstMs?: number } = {},
): Promise<DeclaredAnswer> {
  const headFirstMs = opts.headFirstMs ?? 0;
  return new Promise<DeclaredAnswer>((resolve, reject) => {
    let received = Buffer.alloc(0);
    let settled = false;
    let wake: (() => void) | undefined;
    const reader = body.stream.getReader();

    const settle = (answer: Parsed, error?: Error) => {
      if (settled) return;
      settled = true;
      body.stop();
      wake?.();
      void reader.cancel().catch(() => undefined);
      pipe.close();
      if (answer) {
        const { status, text } = answer;
        resolve({ status, text, json: () => JSON.parse(text) as unknown });
      } else {
        reject(
          error ??
            new Error(
              `storage_pipe_closed_without_answer (sent ${body.sent()} bytes, received ${received.length}; ${pipe.detail?.() ?? 'no detail'})`,
            ),
        );
      }
    };
    const check = (ended: boolean) => {
      try {
        const answer = parseAnswer(received, ended);
        if (answer) settle(answer);
        else if (ended) settle(null);
      } catch (e) {
        settle(null, e as Error);
      }
    };

    pipe.output.on('data', (part: Buffer) => {
      received = Buffer.concat([received, part]);
      check(false);
    });
    pipe.output.on('end', () => check(true));
    // A broken pipe counts as closed: an answer that is already whole stands, anything less fails.
    pipe.output.on('error', () => check(true));
    // Storage closes its side once it has refused; a write after that fails and the answer still stands.
    pipe.input.on('error', () => wake?.());
    pipe.input.on('drain', () => wake?.());

    const head = [
      `POST ${put.path} HTTP/1.1`,
      'Host: storage',
      ...Object.entries(put.headers).map(([name, value]) => `${name}: ${value}`),
      `Content-Length: ${put.declaredBytes}`,
      'Connection: close',
      '',
      '',
    ].join('\r\n');

    void (async () => {
      let room = pipe.input.write(head);
      if (headFirstMs > 0 && !settled) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await new Promise<void>((done) => {
          wake = done;
          timer = setTimeout(done, headFirstMs);
        });
        clearTimeout(timer);
        wake = undefined;
        // A drain during the hold also ends it; the loop below then waits for room as usual.
        room = !pipe.input.writableNeedDrain;
      }
      while (!settled) {
        if (!room) {
          await new Promise<void>((done) => {
            wake = done;
          });
          wake = undefined;
        }
        if (settled || pipe.input.destroyed) return;
        const { done, value } = await reader.read();
        if (done || settled || pipe.input.destroyed) return;
        room = pipe.input.write(value);
      }
    })().catch((e: Error) => settle(null, e));
  });
}
