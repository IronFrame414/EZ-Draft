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
import type { ExportEntry, ExportFilesResult } from '../../components/shell/ExportMenu';
import {
  browserExportDeps,
  downloadAll,
  downloadCsv,
  outputChoice,
  runPermitExport,
  type ExportDeps,
  type ExportSync,
} from '../../components/shell/export-actions';
import type { Objects } from '../../editor/model/patches';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { withScreenMessages } from '../../lib/messages/screen-messages';
import type { MessageKey } from '../../server/messages/catalog';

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
  readonly toast: (key: MessageKey) => void;
  readonly deps?: ExportDeps;
};

/** The menu's entries, in the 08 Exports order. */
export function exportEntries(input: ExportEntriesInput): ExportEntry[] {
  const { projectId, t, toast } = input;
  const deps = input.deps ?? browserExportDeps;
  const permitSet = async (): Promise<ExportFilesResult | void> => {
    toast('office.export_menu.generating');
    const run = await runPermitExport(projectId, input.sync(), deps, outputChoice.chosen(projectId));
    if (run.outcome !== 'done') {
      toast(run.outcome === 'unsaved' ? 'office.export_menu.unsaved' : 'office.export_menu.failed');
      return;
    }
    const files = run.files;
    if (files.length === 1) {
      deps.download(files[0]!.url, files[0]!.name);
      return;
    }
    return {
      title: t('office.export_menu.files', { n: files.length }),
      downloadAllLabel: t('office.export_menu.download_all'),
      files,
      downloadAll: () => void downloadAll(files, deps),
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
    { id: 'cabinet_csv', label: t('office.export_menu.cabinet_csv'), run: cabinetCsv },
  ];
}
