// EZD-1021 (vault/build/assumptions/EZD-1021.md Settled "Writer, schema and units": "A hand-written IFC4 ... STEP
// writer in the worker"; 11 rule 3): the one-shot IFC worker. One request (the open model's objects and the file's
// project id, name and time), one reply: the file's bytes (transferred) or { ok: false, error }.
import type { Objects } from '../editor/model/patches';
import { writeIfcModel } from './ifc-model';

export type IfcExportJob = { objects: Objects; projectId: string; name: string; now: number };
export type IfcExportReply = { ok: true; ifc: Uint8Array } | { ok: false; error: string };

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<IfcExportJob>) => void) | null;
  postMessage(m: IfcExportReply, transfer?: Transferable[]): void;
};

scope.onmessage = (event) => {
  let reply: IfcExportReply;
  try {
    const { objects, projectId, name, now } = event.data;
    const { text } = writeIfcModel(objects, { projectId, name, now: new Date(now) });
    reply = { ok: true, ifc: new TextEncoder().encode(text) };
  } catch (e) {
    reply = { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
  scope.postMessage(reply, reply.ok ? [reply.ifc.buffer as ArrayBuffer] : []);
};
