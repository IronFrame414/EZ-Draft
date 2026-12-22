// EZD-721 (04 Header card "Export | Opens export menu (section 7)"; 08 Exports; assumptions EZD-721 Settled "Permit set
// (PDF) from EZD-715 and Cabinet schedule (CSV) from EZD-409, each hidden without Export; each later output adds its
// own entry"): the Export menu's entries, loaded with their messages on the first press of Export (11 rule 7; Q-0814: a
// page sends only its own messages), so neither is in the editor's first load. The feature (editor/features/
// export-menu.tsx) shows the menu only with Export; each later output adds its entry here.
// - Permit set (PDF): drains the outbox, runs the export job and downloads its files (components/shell/export-actions).
// - Cabinet schedule (CSV): the schedule of every floor of the open model, as the schedule's own Export CSV (EZD-409);
//   its code and the cabinet messages load on its first press.
// EZD-723 (assumptions EZD-723 Settled "the Export menu's Permit set entry uses the choice"; "The result lists each PDF
// with its own link plus 'Download all'"): the permit set sends the Sheets inspector's Output choice as its split (none
// chosen: the profile's split). One file downloads at once; more than one are listed with "{n} files" and Download all.
// EZD-735 (AC-EZD-735-1; assumptions EZD-735 Settled "A 'Scope PDF' entry in the Export menu ..., needing Export
// permission: a small dialog with a Version select and Download; the EZD-715 job builds it"): Scope PDF, after the
// permit set (the two PDFs together). Its press reads the project's sent versions and revisions and opens the dialog
// (components/shell/ScopePdfDialog); Download runs the job for the picked one and downloads its one file.
// EZD-736 (Q-0209 "Before every PDF export ... the user ticks"; AC-EZD-736-1; assumptions EZD-736 Settled "Export: a PDF
// entry opens a short dialog with the box and an Export button"): Permit set (PDF) opens its dialog
// (components/shell/PermitPdfDialog); Export, enabled once the box is ticked, runs the export as before. The Scope PDF
// dialog carries the same box. Both send acknowledged: true with the export (export-actions). Cabinet schedule (CSV) is
// not a PDF and has no box.
// EZD-913 (08 Exports "CAD | DXF | Model and sheets as DXF | Export"; assumptions EZD-913 Settled "Export menu entry
// 'CAD (DXF)' ... Offline: disabled with 'Needs connection'"): CAD (DXF), after the PDFs and before the CSV (08 Exports
// order). It says "Generating DXF…", runs the export job for the open floor and downloads its one file. It needs the
// server, so it is disabled offline with "Needs connection". Not a PDF: no box.
// EZD-815 (08 Exports "Detail | On sheet A5.0 and as PDF | Print preview at 24×36, 11×17, phone | Export";
// vault/build/assumptions/EZD-815.md Settled "Export entry and job": "The Export menu gains 'Detail (PDF)' while a
// detail is open, with 24x36, 11x17 and Phone; hidden without Export ... after the EZD-736 responsibility tick"):
// Detail (PDF) is listed only while the detail editor has a detail open (`detail`), after the Scope PDF (the PDFs
// together). Its press opens the Scope PDF's dialog with a Page size select (24x36, 11x17, Phone) and the
// responsibility box; Export runs the job for the open detail and downloads its one file. It needs the server, so it
// is disabled offline with "Needs connection", as CAD (DXF) is.
// EZD-1613 (S19 Decision 1 "Takeoff opens from a Takeoff item in the header Export menu"; vault/build/assumptions/
// EZD-1613.md Settled "Where it opens"): Takeoff, last, opens the Plan left panel's Takeoff tab (`openTakeoff`); it is
// listed only when the editor gives that opener. It works offline (the takeoff is computed in the browser).
// EZD-1014 (08 Exports "3D for EZ Binder | GLB (compressed)", "iPhone AR | USDZ", needing Export; Q-0771 "3D model ...
// export entries" built with no board in the style of this menu; vault/build/assumptions/EZD-1014.md Settled "After
// export the menu offers both files as 900 s signed downloads", "No responsibility tick"): 3D model (GLB, USDZ), after
// CAD (DXF) (08 Exports order). It says "Generating 3D model…", runs the export (model-export-run runModelExport; the
// exporters, gltf-transform and the Draco worker load on its first press, lazy/exporters) and lists both files with
// Download all. It needs the server, so it is disabled offline with "Needs connection".
// EZD-1021 (Q-0220 "In v1: ... IFC export"; Q-0771 "3D model and IFC export entries" built with no board in the style
// of this menu; vault/build/assumptions/EZD-1021.md Settled "Proposed model only, from the Export menu with Export
// permission; no event"): BIM model (IFC), after the 3D model. It says "Generating IFC…", has the IFC worker write the
// file from the open model (ifc-export-run; the writer loads with the worker on its press) and downloads it. Built in
// the browser, so it works offline and stores nothing. Not a PDF: no box.
// EZD-1212 (08 Exports "Selections PDF · Send to client"; assumptions EZD-1212 Settled "Who downloads, and the Q-0209
// box": "a 'Selections PDF' entry in the Export menu (EZD-721), for members with Send to client, for the newest approved
// send; this entry takes the EZD-736 box"): Selections PDF, after the Scope and Detail PDFs, listed only when the
// editor says the member holds Send to client (`canSendToClient`). Its press opens the Permit set's dialog (the box and
// Export); Export asks for the file made at approval and downloads it, or says it is still being made or that no send
// is approved yet. It needs the server, so it is disabled offline with "Needs connection".
// EZD-2147 (Josh Q-0933; assumptions EZD-2147): when the newest approved send has the allowance summary and the member
// lacks See sell prices, the route refuses (403) and Export says why, in the menu's "needs the ... permission" style.
// AC-EZD-2147-2: the editor asks the route (GET) when the menu loads; when that is the case the entry is listed disabled
// with the same reason (`selectionsNeedsSellPrices`), and the 403 message stays as the fallback.
import { createElement } from 'react';
import type { ExportEntry, ExportFilesResult, ExportPanelResult } from '../../components/shell/ExportMenu';
import { PermitPdfDialog } from '../../components/shell/PermitPdfDialog';
import { ScopePdfDialog, type ScopePdfImages, type ScopePdfPicks } from '../../components/shell/ScopePdfDialog';
import {
  browserExportDeps,
  downloadAll,
  downloadCsv,
  outputChoice,
  readScopeRenderOptions,
  readScopeVersionOptions,
  runCadExport,
  runDetailExport,
  runPermitExport,
  runScopeExport,
  runSelectionsPdf,
  selectionsPdfNeedsSellPrices as readSelectionsPdfNeedsSellPrices,
  type DetailPage,
  type ExportDeps,
  type ExportSync,
} from '../../components/shell/export-actions';
import { downloadIfc, ifcInWorker, type IfcFileInput } from './ifc-export-run';
import { runModelExport } from './model-export-run';
import type { Objects } from '../../editor/model/patches';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { MessageKey } from '../../server/messages/catalog';

// EZD-1014: the 3D model files' code (three's exporters, gltf-transform, the Draco worker) and the checkpoint.
const modelFilesModule = lazyModule(() => import('../exporters'));
const checkpointModule = lazyModule(() => import('../../editor/thumbnail/checkpoint'));

const cabinetCsvModule = lazyModule(() =>
  withScreenMessages(
    import('../../lib/messages/screens/cabinet-run.messages'),
    import('../../components/shell/export-cabinet-csv'),
  ),
);

export type ExportEntriesInput = {
  readonly projectId: string;
  readonly t: (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;
  /** The editor's outbox, read at press time; null when there is none. */
  readonly sync: () => ExportSync | null;
  /** The open model's objects, read at press time; null while the editor is not ready. */
  readonly objects: () => Objects | null;
  /** EZD-913: the open floor's id, read at press time; null for the lowest floor. */
  readonly level?: () => string | null;
  /** EZD-815: the open detail's id, read when the menu opens; absent or null: no detail open, no Detail (PDF). */
  readonly detail?: () => string | null;
  readonly toast: (key: MessageKey) => void;
  /** EZD-1613: opens the Takeoff tab; absent: no Takeoff entry. */
  readonly openTakeoff?: () => void;
  /** EZD-1212: the member holds Send to client for this project; absent or false: no Selections PDF entry. */
  readonly canSendToClient?: boolean;
  /**
   * EZD-2147 (AC-EZD-2147-2): the newest approved send has the allowance summary and the member lacks See sell prices
   * (selectionsPdfNeedsSellPrices, asked when the menu loads); true: the Selections PDF entry is disabled with the reason.
   */
  readonly selectionsNeedsSellPrices?: boolean;
  readonly deps?: ExportDeps;
  /** EZD-1021: writes the IFC file of the objects; absent: the IFC worker. */
  readonly makeIfc?: (objects: Objects, input: IfcFileInput) => Promise<Uint8Array>;
};

/** The menu's entries, in the 08 Exports order. */
/** EZD-2147 (AC-EZD-2147-2): asked by the editor when the menu loads, for a member with Send to client. */
export const selectionsPdfNeedsSellPrices = (
  projectId: string,
  deps: Pick<ExportDeps, 'fetch'> = browserExportDeps,
): Promise<boolean> => readSelectionsPdfNeedsSellPrices(projectId, deps);

export function exportEntries(input: ExportEntriesInput): ExportEntry[] {
  const { projectId, t, toast } = input;
  const deps = input.deps ?? browserExportDeps;
  // Answers the files to list when there is more than one; null when the dialog should simply close.
  const permitExport = async (): Promise<ExportFilesResult | null | false> => {
    toast('office.export_menu.generating');
    const run = await runPermitExport(projectId, input.sync(), deps, outputChoice.chosen(projectId));
    if (run.outcome !== 'done') {
      toast(run.outcome === 'unsaved' ? 'office.export_menu.unsaved' : 'office.export_menu.failed');
      return false;
    }
    const files = run.files;
    if (files.length === 1) {
      deps.download(files[0]!.url, files[0]!.name);
      return null;
    }
    return {
      title: t('office.export_menu.files', { n: files.length }),
      downloadAllLabel: t('office.export_menu.download_all'),
      files,
      downloadAll: () => void downloadAll(files, deps),
    };
  };
  const permitSet = (): ExportPanelResult => {
    const title = t('office.export_menu.permit_pdf');
    return {
      title,
      panel: (close, show) =>
        createElement(PermitPdfDialog, {
          title,
          acknowledgeLabel: t('office.export_menu.acknowledge'),
          exportLabel: t('office.export_menu.permit_export'),
          cancelLabel: t('office.export_menu.permit_cancel'),
          onExport: async () => {
            const files = await permitExport();
            if (files === false) return false;
            if (files === null) return true;
            show(files);
            return false;
          },
          onClose: close,
        }),
    };
  };
  const scopePdf = async (): Promise<ExportPanelResult | void> => {
    // EZD-737: the design options and renders load with the versions; when they cannot be read the dialog offers the
    // drawings only.
    const [versions, imageChoices] = await Promise.all([
      readScopeVersionOptions(projectId, deps.fetch),
      readScopeRenderOptions(projectId, deps.fetch),
    ]);
    if (versions === null) {
      toast('office.export_menu.failed');
      return;
    }
    const options = [
      { value: '', label: t('office.export_menu.scope_working_copy') },
      ...versions.map((v) => ({
        value: v.id,
        label:
          v.kind === 'revision'
            ? t('office.export_menu.scope_rev', { n: v.no })
            : t('office.export_menu.scope_version_no', { n: v.no }),
      })),
    ];
    const images: ScopePdfImages = {
      designOptionLabel: t('office.export_menu.scope_design_option'),
      baseModelLabel: t('office.export_menu.scope_base_model'),
      beforeLabel: t('office.export_menu.scope_before_image'),
      afterLabel: t('office.export_menu.scope_after_image'),
      drawingLabel: t('office.export_menu.scope_drawing'),
      designOptions: (imageChoices?.options ?? []).map((o) => ({ value: o.id, label: o.caption })),
      renders: (imageChoices?.renders ?? []).map((r) => ({
        value: r.id,
        label: r.caption,
        option: r.designOptionId ?? '',
      })),
    };
    const orNull = (v: string) => (v === '' ? null : v);
    const onDownload = async (value: string, picks?: ScopePdfPicks): Promise<boolean> => {
      toast('office.export_menu.generating');
      const run = await runScopeExport(
        projectId,
        input.sync(),
        deps,
        orNull(value),
        picks === undefined
          ? undefined
          : { designOptionId: orNull(picks.designOption), before: orNull(picks.before), after: orNull(picks.after) },
      );
      if (run.outcome !== 'done') {
        toast(run.outcome === 'unsaved' ? 'office.export_menu.unsaved' : 'office.export_menu.failed');
        return false;
      }
      for (const f of run.files) deps.download(f.url, f.name);
      return true;
    };
    const title = t('office.export_menu.scope_pdf');
    return {
      title,
      panel: (close) =>
        createElement(ScopePdfDialog, {
          title,
          versionLabel: t('office.export_menu.scope_version'),
          downloadLabel: t('office.export_menu.scope_download'),
          cancelLabel: t('office.export_menu.scope_cancel'),
          acknowledgeLabel: t('office.export_menu.acknowledge'),
          options,
          onDownload,
          images,
          onClose: close,
        }),
    };
  };
  const cadDxf = async (): Promise<void> => {
    toast('office.export_menu.generating_dxf');
    const run = await runCadExport(projectId, input.sync(), deps, input.level?.() ?? null);
    if (run.outcome !== 'done') {
      toast(run.outcome === 'unsaved' ? 'office.export_menu.unsaved' : 'office.export_menu.failed');
      return;
    }
    for (const f of run.files) deps.download(f.url, f.name);
  };
  // EZD-1014: the checkpoint has no plan thumbnail here (the menu has no plan capture); the files are built from the
  // model as it is once the outbox is drained.
  const model3d = async (): Promise<ExportFilesResult | void> => {
    if (input.objects() === null) return;
    toast('office.export_menu.generating_model');
    const run = await runModelExport(projectId, input.sync(), deps, {
      checkpoint: async () =>
        (await checkpointModule.load()).makeCheckpoint(
          { projectId, capture: async () => null },
          { fetchImpl: deps.fetch },
        ),
      makeFiles: async () => {
        const objects = input.objects();
        if (objects === null) throw new Error('model_not_ready');
        return (await modelFilesModule.load()).makeModelFiles(objects);
      },
    });
    if (run.outcome !== 'done') {
      toast(
        run.outcome === 'unsaved'
          ? 'office.export_menu.unsaved'
          : run.outcome === 'too_large'
            ? 'office.export_menu.model_too_large'
            : 'office.export_menu.failed',
      );
      return;
    }
    const files = run.files;
    return {
      title: t('office.export_menu.files', { n: files.length }),
      downloadAllLabel: t('office.export_menu.download_all'),
      files,
      downloadAll: () => void downloadAll(files, deps),
    };
  };
  const modelIfc = async (): Promise<void> => {
    const objects = input.objects();
    if (objects === null) return;
    toast('office.export_menu.generating_ifc');
    try {
      const bytes = await (input.makeIfc ?? ifcInWorker)(objects, {
        projectId,
        name: t('office.export_menu.ifc_name'),
      });
      downloadIfc(bytes, t('office.export_menu.ifc_file'), deps.download);
    } catch {
      toast('office.export_menu.failed');
    }
  };
  const detailId = input.detail?.() ?? null;
  const detailPages: readonly { value: DetailPage; label: string }[] = [
    { value: '24x36', label: t('office.export_menu.detail_page_24_36') },
    { value: '11x17', label: t('office.export_menu.detail_page_11_17') },
    { value: 'phone', label: t('office.export_menu.detail_page_phone') },
  ];
  const detailPdf = (id: string): ExportPanelResult => {
    const onDownload = async (value: string): Promise<boolean> => {
      const page = detailPages.find((p) => p.value === value)?.value ?? '24x36';
      toast('office.export_menu.generating');
      const run = await runDetailExport(projectId, input.sync(), deps, id, page);
      if (run.outcome !== 'done') {
        toast(run.outcome === 'unsaved' ? 'office.export_menu.unsaved' : 'office.export_menu.failed');
        return false;
      }
      for (const f of run.files) deps.download(f.url, f.name);
      return true;
    };
    const title = t('office.export_menu.detail_pdf');
    return {
      title,
      panel: (close) =>
        createElement(ScopePdfDialog, {
          title,
          versionLabel: t('office.export_menu.detail_page'),
          downloadLabel: t('office.export_menu.permit_export'),
          cancelLabel: t('office.export_menu.permit_cancel'),
          acknowledgeLabel: t('office.export_menu.acknowledge'),
          options: detailPages,
          onDownload,
          onClose: close,
        }),
    };
  };
  const selectionsPdf = (): ExportPanelResult => {
    const title = t('office.export_menu.selections_pdf');
    return {
      title,
      panel: (close) =>
        createElement(PermitPdfDialog, {
          title,
          acknowledgeLabel: t('office.export_menu.acknowledge'),
          exportLabel: t('office.export_menu.permit_export'),
          cancelLabel: t('office.export_menu.permit_cancel'),
          onExport: async () => {
            const run = await runSelectionsPdf(projectId, deps);
            if (run.outcome === 'ready') {
              deps.download(run.url, run.name);
              return true;
            }
            toast(
              run.outcome === 'preparing'
                ? 'office.export_menu.selections_preparing'
                : run.outcome === 'none'
                  ? 'office.export_menu.selections_none'
                  : run.outcome === 'denied'
                    ? 'office.export_menu.selections_needs_sell_prices'
                    : 'office.export_menu.failed',
            );
            return run.outcome !== 'failed';
          },
          onClose: close,
        }),
    };
  };
  const cabinetCsv = async () => {
    const objects = input.objects();
    if (objects === null) return;
    try {
      const mod = await cabinetCsvModule.load();
      const file = mod.cabinetScheduleFile(objects, t);
      downloadCsv(file.name, file.csv);
    } catch {
      toast('office.export_menu.failed');
    }
  };
  return [
    { id: 'permit_pdf', label: t('office.export_menu.permit_pdf'), run: permitSet },
    { id: 'scope_pdf', label: t('office.export_menu.scope_pdf'), run: scopePdf },
    ...(detailId === null
      ? []
      : [
          {
            id: 'detail_pdf',
            label: t('office.export_menu.detail_pdf'),
            offlineHint: t('office.export_menu.needs_connection'),
            run: () => detailPdf(detailId),
          },
        ]),
    ...(input.canSendToClient === true
      ? [
          {
            id: 'selections_pdf',
            label: t('office.export_menu.selections_pdf'),
            offlineHint: t('office.export_menu.needs_connection'),
            ...(input.selectionsNeedsSellPrices === true
              ? { disabledHint: t('office.export_menu.selections_needs_sell_prices') }
              : {}),
            run: selectionsPdf,
          },
        ]
      : []),
    {
      id: 'cad_dxf',
      label: t('office.export_menu.cad_dxf'),
      offlineHint: t('office.export_menu.needs_connection'),
      run: cadDxf,
    },
    {
      id: 'model_3d',
      label: t('office.export_menu.model_3d'),
      offlineHint: t('office.export_menu.needs_connection'),
      run: model3d,
    },
    { id: 'model_ifc', label: t('office.export_menu.model_ifc'), run: modelIfc },
    { id: 'cabinet_csv', label: t('office.export_menu.cabinet_csv'), run: cabinetCsv },
    ...(input.openTakeoff === undefined
      ? []
      : [{ id: 'takeoff', label: t('office.export_menu.takeoff'), run: input.openTakeoff }]),
  ];
}
// EZD-2212 (CLAUDE.md rule 11): the open menu itself, drawn by the header's Export button once this module is loaded.
export { ExportMenuBody } from '../../components/shell/ExportMenuBody';
