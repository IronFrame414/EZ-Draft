// EZD-1021 (Q-0220 IFC export; vault/build/assumptions/EZD-1021.md Settled "Proposed model only, from the Export menu
// with Export permission; no event"): the Export menu's IFC step. The open model's objects go to the IFC worker
// (workers/ifc-export.worker.ts, which holds the writer, so it is in no page's first load) and come back as the file's
// bytes. Nothing is stored and no server is asked: the file is built from the model in the browser, as the cabinet
// schedule CSV is, so it also works offline.
import type { Objects } from '../../editor/model/patches';
import type { IfcExportJob, IfcExportReply } from '../../workers/ifc-export.worker';

export const IFC_MIME = 'application/x-step';

export type IfcFileInput = { readonly projectId: string; readonly name: string };

/** The IFC file of the objects, written in its worker; rejects when the worker fails. */
export function ifcInWorker(objects: Objects, input: IfcFileInput): Promise<Uint8Array> {
  const worker = new Worker(new URL('../../workers/ifc-export.worker.ts', import.meta.url), { type: 'module' });
  return new Promise<Uint8Array>((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<IfcExportReply>) => {
      if (e.data.ok) resolve(e.data.ifc);
      else reject(new Error('ifc_failed', { cause: new Error(e.data.error) }));
    };
    worker.onerror = (e) => reject(new Error('ifc_failed', { cause: new Error(e.message) }));
    const job: IfcExportJob = { objects, projectId: input.projectId, name: input.name, now: Date.now() };
    worker.postMessage(job);
  }).finally(() => worker.terminate());
}

/** Hands the browser the file's bytes as a download named `name`. */
export function downloadIfc(bytes: Uint8Array, name: string, download: (url: string, name: string) => void): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: IFC_MIME }));
  download(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
