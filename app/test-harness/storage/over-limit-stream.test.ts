// EZD-2017 (AC-EZD-2017-1, AC-EZD-2017-2). The slow condition of audit row 10 is reproduced with a stub server and
// a fixed delay per chunk: a body that takes far longer to send than the server takes to refuse. Expected values:
// the sizes below and the stub's own answer (413); nothing here reaches a live service.
import { createServer, type Server } from 'node:http';
import { connect, createServer as createTcpServer, type AddressInfo, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  overLimitBody,
  putWithDeclaredLength,
  sendUntilAnswered,
  storageContainer,
  STREAM_CHUNK_BYTES,
  type StoragePipe,
} from './over-limit-stream';

const N = 52428800;

const read = async (stream: ReadableStream<Uint8Array>) => {
  let bytes = 0;
  let chunks = 0;
  let last: Uint8Array | undefined;
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.length;
    chunks += 1;
    last = value;
  }
  return { bytes, chunks, last };
};

describe('EZD-2017 over-limit body stream', () => {
  let early: Server;
  let late: Server;
  let lateReceived = 0;
  const urlOf = (server: Server) => `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;

  beforeAll(async () => {
    // Refuses on the headers alone and never reads the body.
    early = createServer((_req, res) => {
      res.writeHead(413, { 'content-type': 'text/plain' }).end('too large');
    });
    // Reads every byte, then refuses (how the local Storage gateway behaves).
    late = createServer((req, res) => {
      lateReceived = 0;
      req.on('data', (part: Buffer) => {
        lateReceived += part.length;
      });
      req.on('end', () => {
        res.writeHead(413, { 'content-type': 'text/plain' }).end('too large');
      });
    });
    await Promise.all(
      [early, late].map(
        (server) => new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve)),
      ),
    );
  });

  afterAll(async () => {
    for (const server of [early, late]) {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  const post = (url: string) => (stream: ReadableStream<Uint8Array>) =>
    fetch(url, {
      method: 'POST',
      body: stream,
      duplex: 'half',
      headers: { 'content-type': 'application/pdf' },
    } as RequestInit);

  it('S1 the stream carries exactly the bytes asked for, one byte over the limit', async () => {
    const body = overLimitBody(N + 1);
    const got = await read(body.stream);
    expect(got.bytes).toBe(52428801);
    expect(body.sent()).toBe(52428801);
    // 800 full chunks of 65536 bytes and one last byte.
    expect(STREAM_CHUNK_BYTES).toBe(65536);
    expect(got.chunks).toBe(801);
    expect(got.last).toEqual(new Uint8Array([0x61]));
  });

  it('S2 nothing is made before the request asks for it, and nothing after stop', async () => {
    const body = overLimitBody(N + 1);
    expect(body.sent()).toBe(0);
    const reader = body.stream.getReader();
    const first = await reader.read();
    expect(first.value?.length).toBe(65536);
    expect(body.sent()).toBe(65536);
    body.stop();
    expect(body.stopped()).toBe(true);
    expect((await reader.read()).done).toBe(true);
    expect(body.sent()).toBe(65536);
  });

  it('S3 a refusal that comes before the body is through stops the stream', async () => {
    // 801 chunks at 5 ms each is over 4 s of sending; the stub refuses at once.
    const body = overLimitBody(N + 1, { delayMs: 5 });
    const started = Date.now();
    const res = await sendUntilAnswered(body, post(urlOf(early)));
    const took = Date.now() - started;
    expect(res.status).toBe(413);
    expect(body.stopped()).toBe(true);
    const atAnswer = body.sent();
    expect(atAnswer).toBeLessThan(N + 1);
    expect(took).toBeLessThan(4000);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(body.sent()).toBe(atAnswer);
  }, 30000);

  it('S4 a server that reads the whole body first still gets every byte, then refuses', async () => {
    const body = overLimitBody(N + 1);
    const res = await sendUntilAnswered(body, post(urlOf(late)));
    expect(res.status).toBe(413);
    expect(body.sent()).toBe(52428801);
    expect(lateReceived).toBe(52428801);
  }, 60000);

  it('S5 the stream is stopped when the request fails', async () => {
    const body = overLimitBody(N + 1, { delayMs: 5 });
    await expect(
      sendUntilAnswered(body, () => Promise.reject(new Error('connection lost'))),
    ).rejects.toThrow('connection lost');
    expect(body.stopped()).toBe(true);
    expect(body.sent()).toBe(0);
  });
});

// EZD-2096 (AC-EZD-2096-1). The direct put is tried against stub servers on a local socket, never a live
// service. Expected values: the request the helper is asked to send, the stubs' own answers, the sizes above and
// the container names of scripts/db/lane.mjs (stackContainer; API port 54321 + 100 per lane).
describe('EZD-2096 put with a declared length, straight to the service', () => {
  type Stub = {
    port: number;
    close: () => Promise<void>;
    head: () => string;
    received: () => number;
  };
  const stubs: Stub[] = [];

  // `mode` says what the stub does once the request head is in: refuse and never read the body, read the whole
  // declared body and then refuse, or close without a word.
  const stub = async (mode: 'refuse' | 'read-all' | 'hang-up'): Promise<Stub> => {
    let head = '';
    let received = 0;
    const sockets = new Set<Socket>();
    const answer = (socket: Socket) => {
      const text = JSON.stringify({ statusCode: '413', error: 'Payload too large' });
      socket.write(
        `HTTP/1.1 400 Bad Request\r\nConnection: close\r\ncontent-type: application/json\r\n` +
          `content-length: ${Buffer.byteLength(text)}\r\n\r\n${text}`,
      );
    };
    const server = createTcpServer((socket) => {
      sockets.add(socket);
      socket.on('error', () => undefined);
      let bytes = Buffer.alloc(0);
      let declared = -1;
      socket.on('data', (part: Buffer) => {
        if (declared >= 0) {
          received += part.length;
          if (received >= declared) answer(socket);
          return;
        }
        bytes = Buffer.concat([bytes, part]);
        const end = bytes.indexOf('\r\n\r\n');
        if (end < 0) return;
        head = bytes.subarray(0, end).toString('latin1');
        if (mode === 'hang-up') {
          socket.destroy();
        } else if (mode === 'refuse') {
          socket.pause();
          answer(socket);
        } else {
          declared = Number(/^content-length: (\d+)$/im.exec(head)?.[1]);
          received = bytes.length - end - 4;
        }
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const made: Stub = {
      port: (server.address() as AddressInfo).port,
      head: () => head,
      received: () => received,
      close: async () => {
        for (const socket of sockets) socket.destroy();
        await new Promise((resolve) => server.close(resolve));
      },
    };
    stubs.push(made);
    return made;
  };

  const pipeTo = (port: number): StoragePipe => {
    const socket = connect(port, '127.0.0.1');
    return { input: socket, output: socket, close: () => socket.destroy() };
  };

  const put = {
    path: '/object/sources/t/p/file.pdf',
    declaredBytes: N + 1,
    headers: { Authorization: 'Bearer token', 'Content-Type': 'application/pdf' },
  };

  afterAll(async () => {
    await Promise.all(stubs.map((s) => s.close()));
  });

  it('S6 the container is the Storage service of the stack the API URL belongs to', () => {
    expect(storageContainer('http://127.0.0.1:54321')).toBe('supabase_storage_ezdraft');
    expect(storageContainer('http://127.0.0.1:54421')).toBe('supabase_storage_ezdraft-lane1');
    expect(storageContainer('http://127.0.0.1:54721')).toBe('supabase_storage_ezdraft-lane4');
    expect(() => storageContainer('http://127.0.0.1:54821')).toThrow(
      'storage_container_unknown_port',
    );
    expect(() => storageContainer('http://127.0.0.1:54350')).toThrow(
      'storage_container_unknown_port',
    );
  });

  it('S7 a service that refuses on the declared length gets only a small part of the body', async () => {
    const server = await stub('refuse');
    const body = overLimitBody(N + 1);
    const res = await putWithDeclaredLength(pipeTo(server.port), put, body);
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ statusCode: '413', error: 'Payload too large' });
    expect(server.head().split('\r\n')).toEqual([
      'POST /object/sources/t/p/file.pdf HTTP/1.1',
      'Host: storage',
      'Authorization: Bearer token',
      'Content-Type: application/pdf',
      'Content-Length: 52428801',
      'Connection: close',
    ]);
    expect(body.stopped()).toBe(true);
    // Under a quarter of the declared 52,428,801 bytes: 13,107,200.
    const atAnswer = body.sent();
    expect(atAnswer).toBeLessThan(13107200);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(body.sent()).toBe(atAnswer);
  }, 30000);

  it('S8 a service that reads the whole body first gets every declared byte, then refuses', async () => {
    const server = await stub('read-all');
    const body = overLimitBody(N + 1);
    const res = await putWithDeclaredLength(pipeTo(server.port), put, body);
    expect(res.status).toBe(400);
    expect(body.sent()).toBe(52428801);
    expect(server.received()).toBe(52428801);
  }, 60000);

  it('S9 a pipe that closes without an answer fails and stops the body', async () => {
    const server = await stub('hang-up');
    const body = overLimitBody(N + 1);
    await expect(putWithDeclaredLength(pipeTo(server.port), put, body)).rejects.toThrow(
      'storage_pipe_closed_without_answer',
    );
    expect(body.stopped()).toBe(true);
    expect(body.sent()).toBeLessThan(13107200);
  }, 30000);

  // EZD-2157: with headFirstMs the body waits for the answer to the head.
  it('S10 with headFirstMs a service that refuses on the declared length gets no body byte', async () => {
    const server = await stub('refuse');
    const body = overLimitBody(N + 1);
    const res = await putWithDeclaredLength(pipeTo(server.port), put, body, { headFirstMs: 30000 });
    expect(res.status).toBe(400);
    expect(res.json()).toEqual({ statusCode: '413', error: 'Payload too large' });
    expect(body.sent()).toBe(0);
    expect(body.stopped()).toBe(true);
  }, 20000);

  it('S11 with headFirstMs a service that reads the whole body first still gets every declared byte', async () => {
    const server = await stub('read-all');
    const body = overLimitBody(N + 1);
    const res = await putWithDeclaredLength(pipeTo(server.port), put, body, { headFirstMs: 200 });
    expect(res.status).toBe(400);
    expect(body.sent()).toBe(52428801);
    expect(server.received()).toBe(52428801);
  }, 60000);

  it('S12 with headFirstMs a pipe that closes without an answer fails at once, not after the hold', async () => {
    const server = await stub('hang-up');
    const body = overLimitBody(N + 1);
    await expect(
      putWithDeclaredLength(pipeTo(server.port), put, body, { headFirstMs: 30000 }),
    ).rejects.toThrow('storage_pipe_closed_without_answer');
    expect(body.sent()).toBe(0);
  }, 20000);
});
