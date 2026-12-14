'use client';

// EZD-914 (S12 Layout "Standard editor shell ... rail shows Supplier markup active and omits Fixtures"; "Left panel:
// Supplier files list with Upload; source note"; 04 Tool rail "Mode rails (Ceiling, Detail, Reference, Supplier markup,
// Sheets) show their own tools plus Select, Check and Help"; Q-0781 no board for the empty screen): the Supplier markup
// screen at /projects/[id]/supplier. Its rail has Select (back to the plan) and Supplier markup, on; the left panel is
// the Supplier files panel.
// EZD-1987 (audit F10; S12 board): the editor header card on top: wordmark back to Projects, the project name and
// client, and the view tabs with Plan on as a link back to the project's editor (vault/build/assumptions.md EZD-1987).
// EZD-917 (S12 Layout "Canvas split: tool bar and hint; rendering card (left); plan card with linked boxes (right)";
// S12 Controls Tool: Tag, Tool: Link, Tag row, Plan card box click; S12 Permissions "Tag, link, Read codes: Add
// markup, plus edit lock"; AC-EZD-917-1; vault/build/assumptions/EZD-917.md Settled rows): opening a supplier rendering
// shows the tool bar, the rendering card with its tags and the plan card; the tag list sits under the files. Tag places
// a tag on a click and a typed code; Link (or Tag, right after a tag is placed) completes a link on a box click. A
// selected tag and its box are marked together. Compare is EZD-919 and stays off here.
// EZD-918 (S12 Controls Tool: Read codes "AI reads codes and positions; results shown as suggested tags to confirm. AI
// never edits silently"; Decisions 3; S12 Permissions "Tag, link, Read codes: Add markup, plus edit lock"; S12 States
// "Offline: Read codes ... disabled with a Needs connection note"; AC-EZD-918-1; vault/build/assumptions/EZD-918.md
// Settled rows): Read codes on an open supplier image starts the read; while it runs the panel shows "Reading codes…";
// its suggestions are drawn dashed on the rendering and listed under the tags, each with Confirm (one tag) and Skip.
// EZD-919 (S12 Layout "Inspector: tag header; linked box card; 2020 report vs plan comparison; mismatches list; info
// note; mismatch actions"; S12 Controls Comparison table, Mismatch row, Update plan to match, Keep plan, flag to
// supplier, Tool: Compare; Decisions 9; AC-EZD-919-1, -2; vault/build/assumptions/EZD-919.md Settled rows): the inspector
// compares the selected tag's order line with its box and lists the file's open mismatches. Update plan to match swaps
// the box and the plan card and fit chip refresh from the answer; Keep plan, flag sends the note and shows Flagged
// with Copy link. A tag whose line differs from its box shows as a mismatch everywhere. Compare selects the first open
// mismatch.
// EZD-922b (S12 States Empty, Loading, View-only, Offline; S12 Validation; AC-EZD-922b-1..5; vault/build/assumptions/
// EZD-922b.md Settled "View-only", "Offline"): with no supplier files the canvas asks for an upload too; an open order
// report shows its read state and, while it is read, a bar with the job's percent (OrderReportCard). Without Add
// markup, or with the lock held elsewhere, Tag, Link, Read codes and Update plan are off and the hint says why; Compare,
// selection and Flag (Flag to supplier only) stay on. Offline, Read codes, Flag, Read order report and Upload are off.
// EZD-920 (S12 Controls "Suggested catalog matches"; Decisions 5 "With no tag selected, the inspector shows Suggested
// finishes"; Q-0785; AC-EZD-920-1 "Skipped suggestions are not saved"; vault/build/assumptions/EZD-920.md): with no tag
// selected on an open rendering, the inspector shows its Suggested finishes above the mismatches. The read starts by
// itself the first time a rendering with none (or a failed one) opens for a viewer who may tag, online; Confirm saves
// the finish for the file, Confirm and apply also sets it on the model, and Skip only hides the suggestion here.
import { appNavigate } from '../../../../../lib/nav/app-navigate';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { useT } from '../../../../../lib/messages';
import { useOnline } from '../../../../../lib/network/online';
import { EditorFrame } from '../../../../../components/shell/EditorFrame';
import { EditorHeader } from '../../../../../components/shell/EditorHeader';
import { HeaderCard } from '../../../../../components/shell/HeaderCard';
import { Wordmark } from '../../../../../components/shell/Wordmark';
import type { EditorView } from '../../../../../components/shell/editor-views';
import { StatusBar, StatusItem } from '../../../../../components/shell/StatusBar';
import { ToolRail } from '../../../../../components/shell/ToolRail';
import type { RailTool } from '../../../../../components/shell/rail-types';
import {
  DEFAULT_BINDINGS,
  commandForKey,
  keyLabel,
  type ShortcutBindings,
} from '../../../../../lib/defaults/shortcut-keys';
import { Icon } from '../../../../../components/icon/Icon';
import { SupplierFilesPanel, type SupplierFile } from '../../../../../components/supplier/SupplierFilesPanel';
import { SupplierTagList } from '../../../../../components/supplier/SupplierTagList';
import { RenderingCard, type RenderingFile } from '../../../../../components/supplier/RenderingCard';
import { PlanCard } from '../../../../../components/supplier/PlanCard';
import { SuggestedTags } from '../../../../../components/supplier/SuggestedTags';
import {
  NO_COMPARE_DATA,
  openMismatches,
  planCallouts,
  planBoxes,
  shownStatus,
  type CompareData,
} from '../../../../../lib/supplier/compare';
import {
  decideSuggestion,
  fetchReadCodes,
  followReadCodes,
  startReadCodes,
} from '../../../../../components/supplier/read-codes-client';
import {
  confirmFinish,
  fetchFinishes,
  followFinishes,
  startFinishes,
} from '../../../../../components/supplier/finishes-client';
import type { FinishKind, FinishesState } from '../../../../../lib/supplier/finishes';
import tagStyles from '../../../../../components/supplier/SupplierTags.module.css';
import {
  boxPlace,
  boxStatuses,
  ghostBox,
  selectionOf,
  type ReadCodesState,
  type SupplierPlan,
  type SupplierTag,
  type TagSelection,
} from '../../../../../lib/supplier/tags';
import type { MessageKey } from '../../../../../server/messages/catalog';
import styles from './SupplierMarkupScreen.module.css';

const SELECT: RailTool = {
  kind: 'tool',
  id: 'select',
  icon: 'arrow_selector_tool',
  label: 'office.tool.select',
};
const SUPPLIER: RailTool = {
  kind: 'tool',
  id: 'supplier-markup',
  icon: 'photo_library',
  label: 'office.tool.supplier_markup',
};
// The tabs the editor always shows (3D waits for its plan canvas there); each one opens the project's editor.
const VIEWS: EditorView[] = ['plan', 'sheets'];

type Tool = 'tag' | 'link';

type Opened =
  | { state: 'loading'; file: SupplierFile }
  | { state: 'failed'; file: SupplierFile }
  | {
      state: 'ready';
      file: RenderingFile;
      tags: SupplierTag[];
      canTag: boolean;
      lockEpoch: number | null;
      compare: CompareData;
      canUpdatePlan: boolean;
      canFlag: boolean;
    };

const TAGGABLE = new Set(['image', 'supplier_pdf']);

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  credentials: 'same-origin',
  body: JSON.stringify(body),
});

// The inspector is in its own chunk, downloaded when a file is opened (rule 11: the page's first load stays small).
const TagInspector = lazy(() =>
  import('../../../../../components/supplier/TagInspector').then((m) => ({ default: m.TagInspector })),
);
// EZD-922b: the order report card too, downloaded when a report is opened.
const OrderReportCard = lazy(() =>
  import('../../../../../components/supplier/OrderReportCard').then((m) => ({ default: m.OrderReportCard })),
);
// EZD-920: Suggested finishes too, downloaded when a rendering is opened.
const SuggestedFinishes = lazy(() =>
  import('../../../../../components/supplier/SuggestedFinishes').then((m) => ({ default: m.SuggestedFinishes })),
);

export function SupplierMarkupScreen({
  projectId,
  canUpload,
  canReadReport = false,
  project,
  plan: initialPlan,
  bindings = DEFAULT_BINDINGS,
}: {
  projectId: string;
  canUpload: boolean;
  // EZD-922b: Edit model and See company costs, the import that reads an order report (EZD-916).
  canReadReport?: boolean;
  project: { name: string; clientName: string | null } | null;
  plan: SupplierPlan;
  // EZD-1708: the company key map (S15d), for the rail's tooltips and keys.
  bindings?: ShortcutBindings;
}): ReactElement {
  const t = useT();
  // EZD-919: Update plan to match answers the refreshed plan (boxes and fit chips).
  const [plan, setPlan] = useState<SupplierPlan>(initialPlan);
  const [acting, setActing] = useState<'update' | 'flag' | null>(null);
  const [actionNotice, setActionNotice] = useState<MessageKey | null>(null);
  // The link of each flag sent here (Copy link exists only in the flag's answer).
  const [links, setLinks] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<SupplierFile | null>(null);
  // EZD-922b: the number of supplier files once the list is read (0: the canvas asks for an upload).
  const [fileCount, setFileCount] = useState<number | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [tool, setTool] = useState<Tool | null>(null);
  const [view, setView] = useState(1);
  const [picked, setPicked] = useState<TagSelection>({ tagId: null, boxId: null });
  // The tag a box click links: the tag just placed with Tag, or the tag clicked with Link.
  const [linking, setLinking] = useState<string | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  // Read codes on the open file: its state, the suggestion selected, the one being decided and a notice for the list.
  const [read, setRead] = useState<{ fileId: string; state: ReadCodesState } | null>(null);
  const [pickedSuggestion, setPickedSuggestion] = useState<number | null>(null);
  const [deciding, setDeciding] = useState<number | null>(null);
  const [suggestionNotice, setSuggestionNotice] = useState<MessageKey | null>(null);
  // EZD-920: Suggested finishes of the open rendering, the suggestions skipped here (never saved), the one being saved
  // and a notice; the files whose read this page has started (a failed read is started again once per page).
  const [finishes, setFinishes] = useState<{ fileId: string; state: FinishesState } | null>(null);
  const [skippedFinishes, setSkippedFinishes] = useState<ReadonlySet<string>>(() => new Set());
  const [finishBusy, setFinishBusy] = useState<string | null>(null);
  const [finishNotice, setFinishNotice] = useState<{ key: MessageKey; n?: number } | null>(null);
  const finishesStarted = useRef(new Set<string>());
  const online = useOnline();
  const projectHref = `/projects/${projectId}`;
  // EZD-1708 (11 Accessibility "keyboard shortcuts for rail tools"; 04 Tool rail "hovering shows a dark tooltip with
  // name and shortcut"): each rail tool shows its company key, and the Select key does what Select's button does
  // (back to the editor). Supplier markup's key names this screen, which is already open.
  const railTop = useMemo(() => {
    const keyed = (tool: RailTool, id: string): RailTool =>
      bindings[id] ? { ...tool, shortcut: keyLabel(bindings[id]) } : tool;
    return [keyed(SELECT, 'select'), { kind: 'separator' as const }, keyed(SUPPLIER, 'supplier-markup')];
  }, [bindings]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Not while typing in a field (as typed-entry's isTypingTarget, whose module brings the editor's messages).
      const t = e.target as HTMLElement | null;
      const typing = t !== null && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.isContentEditable);
      if (e.defaultPrevented || typing) return;
      if (commandForKey(bindings, e) !== 'select') return;
      e.preventDefault();
      appNavigate(projectHref);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [bindings, projectHref]);
  // The edit lock this screen took (S12 Permissions "Tag, link: Add markup, plus edit lock"): taken once, when the
  // first file opens for a viewer who may tag, as the editor's open does (supplier-tags/lock); null when someone else holds
  // it or the viewer may not take it. Released when the page goes away, as the editor's tab close (Q-0697 04).
  const acquiring = useRef<Promise<number | null> | null>(null);
  const held = useRef<number | null>(null);
  useEffect(() => {
    const onPageHide = () => {
      if (held.current === null) return;
      // Best effort, keepalive: the page is going away, so nothing is awaited.
      void fetch(`/api/projects/${projectId}/supplier-tags/lock`, {
        ...jsonInit('POST', { release: held.current }),
        keepalive: true,
      }).catch(() => {});
    };
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [projectId]);

  const openFile = useCallback(
    async (file: SupplierFile) => {
      setOpen(file);
      setPicked({ tagId: null, boxId: null });
      setLinking(null);
      setNotice(null);
      setView(1);
      setRead(null);
      setPickedSuggestion(null);
      setSuggestionNotice(null);
      setFinishes(null);
      setSkippedFinishes(new Set());
      setFinishNotice(null);
      if (!TAGGABLE.has(file.kind)) return setOpened(null);
      setOpened({ state: 'loading', file });
      if (file.kind === 'image') {
        void fetchReadCodes(projectId, file.id).then((state) => {
          if (state !== null) setRead((r) => (r === null || r.fileId === file.id ? { fileId: file.id, state } : r));
        });
        void fetchFinishes(projectId, file.id).then((state) => {
          if (state !== null) {
            setFinishes((f) => (f === null || f.fileId === file.id ? { fileId: file.id, state } : f));
          }
        });
      }
      try {
        const res = await fetch(`/api/projects/${projectId}/supplier-tags?file=${file.id}`, {
          credentials: 'same-origin',
        });
        if (res.status !== 200) {
          await res.text().catch(() => '');
          return setOpened({ state: 'failed', file });
        }
        const body = (await res.json()) as {
          file: { id: string; kind: 'image' | 'supplier_pdf'; views: number | null; url: string };
          tags: SupplierTag[];
          canTag: boolean;
          lockEpoch: number | null;
          compare?: CompareData;
          canUpdatePlan?: boolean;
          canFlag?: boolean;
        };
        let lockEpoch = body.lockEpoch;
        if (body.canTag) {
          acquiring.current ??= fetch(`/api/projects/${projectId}/supplier-tags/lock`, jsonInit('POST', {}))
            .then(async (r) => (r.status === 200 ? ((await r.json()) as { lockEpoch: number | null }).lockEpoch : null))
            .catch(() => null)
            .then((epoch) => {
              held.current = epoch;
              return epoch;
            });
          // Without Edit model the lock cannot be taken; a project nobody has locked yet (epoch 0) still takes tags.
          lockEpoch = (await acquiring.current) ?? body.lockEpoch;
        }
        setOpened({
          state: 'ready',
          file: { ...body.file, name: file.originalName, supplierName: file.supplierName },
          tags: body.tags,
          canTag: body.canTag,
          lockEpoch,
          compare: body.compare ?? NO_COMPARE_DATA,
          canUpdatePlan: body.canUpdatePlan === true,
          canFlag: body.canFlag === true,
        });
      } catch {
        setOpened({ state: 'failed', file });
      }
    },
    [projectId],
  );

  const ready = opened?.state === 'ready' ? opened : null;
  const storedTags = useMemo(() => ready?.tags ?? [], [ready]);
  const compare = ready?.compare ?? NO_COMPARE_DATA;
  const boxes = useMemo(() => planBoxes(plan), [plan]);
  // Decisions 9: a tag whose order line differs from its box shows as a mismatch until it is resolved.
  const tags = useMemo(
    () => storedTags.map((tag) => ({ ...tag, status: shownStatus(tag, compare, boxes) })),
    [storedTags, compare, boxes],
  );
  const mismatches = useMemo(() => openMismatches(storedTags, compare, boxes), [storedTags, compare, boxes]);
  // S12 Permissions: Add markup plus the edit lock (EZD-907's rule for clouds); otherwise the tools are off.
  const mayTag = ready !== null && ready.canTag && ready.lockEpoch !== null;
  const readState = ready !== null && read !== null && read.fileId === ready.file.id ? read.state : null;
  const runningJob = readState?.status === 'running' ? readState.jobId : null;
  const readFileId = read?.fileId ?? null;

  // A running read is followed until it finishes (also one found running when the file opened).
  useEffect(() => {
    if (runningJob === null || readFileId === null) return;
    const follow = followReadCodes(projectId, readFileId, runningJob);
    void follow.done.then((state) => {
      setRead((r) =>
        r === null || r.fileId !== readFileId
          ? r
          : { fileId: readFileId, state: state ?? { status: 'failed', jobId: runningJob } },
      );
    });
    return follow.stop;
  }, [projectId, readFileId, runningJob]);

  // EZD-920: the open rendering's Suggested finishes; a running read is followed until it finishes.
  const finishState = ready !== null && finishes !== null && finishes.fileId === ready.file.id ? finishes.state : null;
  const finishJob = finishState?.status === 'running' ? finishState.jobId : null;
  const finishFileId = finishes?.fileId ?? null;
  useEffect(() => {
    if (finishJob === null || finishFileId === null) return;
    const follow = followFinishes(projectId, finishFileId, finishJob);
    void follow.done.then((state) => {
      setFinishes((f) =>
        f === null || f.fileId !== finishFileId
          ? f
          : { fileId: finishFileId, state: state ?? { ...f.state, status: 'failed', jobId: finishJob } },
      );
    });
    return follow.stop;
  }, [projectId, finishFileId, finishJob]);

  // The read starts by itself, once per page and file, for a viewer who may tag (Add markup and the lock), online.
  const finishStatus = finishState?.status ?? null;
  const readyImage = ready !== null && ready.file.kind === 'image' ? ready.file.id : null;
  useEffect(() => {
    if (readyImage === null || !mayTag || !online) return;
    if (finishStatus !== 'none' && finishStatus !== 'failed') return;
    if (finishesStarted.current.has(readyImage)) return;
    finishesStarted.current.add(readyImage);
    void startFinishes(projectId, readyImage).then((jobId) => {
      if (jobId === null) return;
      setFinishes((f) =>
        f === null || f.fileId !== readyImage ? f : { fileId: readyImage, state: { ...f.state, status: 'running', jobId } },
      );
    });
  }, [projectId, readyImage, mayTag, online, finishStatus]);

  const decideFinish = async (kind: FinishKind, itemId: string, apply: boolean) => {
    if (ready === null || ready.lockEpoch === null || finishState?.status !== 'done' || finishBusy !== null) return;
    const fileId = ready.file.id;
    const key = `${kind}:${itemId}`;
    setFinishBusy(key);
    setFinishNotice(null);
    const r = await confirmFinish(projectId, {
      jobId: finishState.jobId,
      kind,
      itemId,
      apply,
      lockEpoch: ready.lockEpoch,
    });
    setFinishBusy(null);
    if (!r.ok) {
      setFinishNotice({
        key: r.code === 'nothing_to_apply' ? 'office.supplier.finish_nothing_to_apply' : 'office.supplier.finish_failed',
      });
      return;
    }
    setFinishes((f) =>
      f === null || f.fileId !== fileId
        ? f
        : {
            fileId,
            state: {
              ...f.state,
              kinds: {
                ...f.state.kinds,
                [kind]: f.state.kinds[kind].map((row) =>
                  row.item.id === itemId ? { ...row, confirmed: true, appliedAt: r.appliedAt } : row,
                ),
              },
            },
          },
    );
    if (apply && r.cabinets !== null) setFinishNotice({ key: 'office.supplier.finish_applied', n: r.cabinets });
  };

  const readCodes = async () => {
    if (ready === null || !mayTag || !online) return;
    const fileId = ready.file.id;
    setSuggestionNotice(null);
    setPickedSuggestion(null);
    const jobId = await startReadCodes(projectId, fileId);
    setRead({ fileId, state: jobId === null ? { status: 'failed', jobId: '' } : { status: 'running', jobId } });
  };

  const decide = async (index: number, decision: 'confirm' | 'skip') => {
    if (ready === null || readState?.status !== 'done' || deciding !== null) return;
    const fileId = ready.file.id;
    const jobId = readState.jobId;
    setDeciding(index);
    setSuggestionNotice(null);
    const r = await decideSuggestion(projectId, { jobId, index, decision, lockEpoch: ready.lockEpoch });
    setDeciding(null);
    const drop = () =>
      setRead((x) =>
        x === null || x.fileId !== fileId || x.state.status !== 'done' || x.state.jobId !== jobId
          ? x
          : { fileId, state: { ...x.state, suggestions: x.state.suggestions.filter((s) => s.index !== index) } },
      );
    if (r.ok) {
      drop();
      if (pickedSuggestion === index) setPickedSuggestion(null);
      if (r.tag !== null) {
        putTag(r.tag);
        setPicked({ tagId: r.tag.id, boxId: null });
      }
      return;
    }
    if (r.code === 'handled') drop();
    setSuggestionNotice(
      r.code === 'handled'
        ? 'office.supplier.suggestion_handled'
        : r.code === 'invalid_code'
          ? 'office.supplier.tag_code_refused'
          : 'office.supplier.suggestion_failed',
    );
  };
  const selection = selectionOf(tags, picked);
  const selectedTag = tags.find((tag) => tag.id === selection.tagId) ?? null;
  const ghost = selectedTag === null ? null : ghostBox(selectedTag, tags, plan);

  const putTag = (tag: SupplierTag) =>
    setOpened((o) =>
      o?.state === 'ready'
        ? {
            ...o,
            tags: o.tags.some((x) => x.id === tag.id)
              ? o.tags.map((x) => (x.id === tag.id ? tag : x))
              : [...o.tags, tag],
          }
        : o,
    );

  const place = async (at: { x: number; y: number }, code: string): Promise<MessageKey | null> => {
    if (ready === null || !mayTag) return 'office.supplier.tag_failed';
    try {
      const res = await fetch(
        `/api/projects/${projectId}/supplier-tags`,
        jsonInit('POST', {
          sourceFileId: ready.file.id,
          view,
          x: at.x,
          y: at.y,
          code,
          lockEpoch: ready.lockEpoch,
        }),
      );
      if (res.status !== 201) {
        const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
        return body?.error?.code === 'invalid_code' ? 'office.supplier.tag_code_refused' : 'office.supplier.tag_failed';
      }
      const { tag } = (await res.json()) as { tag: SupplierTag };
      putTag(tag);
      setPicked({ tagId: tag.id, boxId: null });
      setLinking(tag.id);
      return null;
    } catch {
      return 'office.supplier.tag_failed';
    }
  };

  const link = async (tagId: string, boxId: string) => {
    if (ready === null) return;
    setNotice(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/supplier-tags/${tagId}`,
        jsonInit('PATCH', { boxId, lockEpoch: ready.lockEpoch }),
      );
      if (res.status !== 200) {
        const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
        setNotice(body?.error?.code === 'box_taken' ? 'office.supplier.box_taken' : 'office.supplier.tag_failed');
        return;
      }
      const { tag } = (await res.json()) as { tag: { id: string; status: SupplierTag['status']; boxId: string } };
      const before = tags.find((x) => x.id === tag.id);
      if (before) putTag({ ...before, status: tag.status, boxId: tag.boxId });
      setLinking(null);
      setPicked({ tagId: tag.id, boxId: null });
    } catch {
      setNotice('office.supplier.tag_failed');
    }
  };

  const onSelectTag = (id: string) => {
    setPicked({ tagId: id, boxId: null });
    setLinking(tool === 'link' && mayTag ? id : null);
    setActionNotice(null);
  };

  // EZD-919: Update plan to match (Edit model and the lock) and Keep plan, flag (Flag to supplier) on the selected tag.
  const updatePlan = async () => {
    if (ready === null || selectedTag === null || ready.lockEpoch === null || acting !== null) return;
    const tagId = selectedTag.id;
    setActing('update');
    setActionNotice(null);
    try {
      const res = await fetch(
        `/api/projects/${projectId}/supplier-tags/${tagId}/update-plan`,
        jsonInit('POST', { lockEpoch: ready.lockEpoch }),
      );
      if (res.status !== 200) {
        await res.text().catch(() => '');
        setActionNotice('office.supplier.update_failed');
        return;
      }
      const body = (await res.json()) as { tag: { id: string; status: SupplierTag['status'] }; plan: SupplierPlan };
      setPlan(body.plan);
      const before = storedTags.find((x) => x.id === tagId);
      if (before) putTag({ ...before, status: body.tag.status });
    } catch {
      setActionNotice('office.supplier.update_failed');
    } finally {
      setActing(null);
    }
  };

  const flag = async () => {
    if (ready === null || selectedTag === null || acting !== null || !online) return;
    const tagId = selectedTag.id;
    setActing('flag');
    setActionNotice(null);
    try {
      const res = await fetch(`/api/projects/${projectId}/supplier-tags/${tagId}/flag`, jsonInit('POST', {}));
      if (res.status !== 200) {
        const body = (await res.json().catch(() => null)) as { error?: { code?: string } } | null;
        setActionNotice(
          body?.error?.code === 'no_supplier_email' ? 'office.supplier.flag_no_email' : 'office.supplier.flag_failed',
        );
        return;
      }
      const body = (await res.json()) as { flaggedAt: string; link: string; emailSent: boolean };
      setLinks((l) => ({ ...l, [tagId]: body.link }));
      setOpened((o) =>
        o?.state === 'ready'
          ? { ...o, compare: { ...o.compare, flags: { ...o.compare.flags, [tagId]: body.flaggedAt } } }
          : o,
      );
      if (!body.emailSent) setActionNotice('office.supplier.flag_email_failed');
    } catch {
      setActionNotice('office.supplier.flag_failed');
    } finally {
      setActing(null);
    }
  };

  const copyLink = async () => {
    const link = selectedTag === null ? undefined : links[selectedTag.id];
    if (link === undefined) return;
    try {
      await navigator.clipboard.writeText(link);
      setActionNotice('office.supplier.link_copied');
    } catch {
      setActionNotice(null);
    }
  };

  const onBox = (boxId: string) => {
    if (linking !== null && tool !== null && mayTag) return void link(linking, boxId);
    setPicked({ tagId: null, boxId });
  };

  const locationOf = (tag: SupplierTag) => {
    const place = boxPlace(plan, tag.boxId);
    return place === null ? null : t('office.supplier.tag_location', { run: place.run, n: place.n });
  };

  const toolButton = (id: Tool, icon: 'sell' | 'add_link', label: MessageKey) => (
    <button
      type="button"
      className={tagStyles.tool}
      aria-pressed={tool === id}
      disabled={!mayTag}
      data-testid={`supplier-tool-${id}`}
      onClick={() => {
        setTool((x) => (x === id ? null : id));
        setLinking(null);
      }}
    >
      <Icon name={icon} size={18} />
      {t(label)}
    </button>
  );

  return (
    <EditorFrame
      header={
        project === null ? (
          <HeaderCard>
            <Wordmark href="/" />
          </HeaderCard>
        ) : (
          <EditorHeader
            projectsHref="/"
            projectName={project.name}
            subtitle={[project.clientName]}
            activeView="plan"
            views={VIEWS}
            activeHref={projectHref}
            onViewChange={() => appNavigate(projectHref)}
          />
        )
      }
      rail={
        <ToolRail
          top={railTop}
          bottom={[]}
          activeId="supplier-markup"
          onSelect={(id) => {
            if (id === 'select') appNavigate(projectHref);
          }}
        />
      }
      leftPanelLabel="office.shell.left_panel"
      leftPanel={
        <SupplierFilesPanel
          projectId={projectId}
          canUpload={canUpload}
          onOpen={(file) => void openFile(file)}
          onFiles={(files) => setFileCount(files.length)}
        >
          {ready !== null ? (
            <SupplierTagList
              tags={tags}
              selectedId={selection.tagId}
              onSelect={onSelectTag}
              locationOf={locationOf}
            />
          ) : null}
          {readState !== null ? (
            <SuggestedTags
              read={readState}
              canDecide={mayTag && online}
              busy={deciding}
              selectedIndex={pickedSuggestion}
              notice={suggestionNotice}
              onSelect={setPickedSuggestion}
              onDecide={(index, decision) => void decide(index, decision)}
            />
          ) : null}
        </SupplierFilesPanel>
      }
      canvas={
        ready === null && open?.kind === 'order_report' ? (
          <div className={styles.canvas} data-testid="supplier-canvas">
            <Suspense fallback={null}>
              <OrderReportCard
                key={open.id}
                projectId={projectId}
                file={open}
                canRead={canReadReport}
                online={online}
              />
            </Suspense>
          </div>
        ) : ready === null ? (
          <div className={styles.canvas} data-testid="supplier-canvas">
            <p className={styles.hint} role={opened?.state === 'failed' ? 'alert' : undefined}>
              {opened?.state === 'failed'
                ? t('office.supplier.load_failed')
                : open
                  ? open.originalName
                  : fileCount === 0
                    ? t('office.supplier.canvas_empty')
                    : t('office.supplier.canvas_hint')}
            </p>
          </div>
        ) : (
          <div className={styles.split} data-testid="supplier-canvas">
            <div className={tagStyles.toolbar} role="toolbar" aria-label={t('office.supplier.tools_label')}>
              {toolButton('tag', 'sell', 'office.supplier.tool_tag')}
              {toolButton('link', 'add_link', 'office.supplier.tool_link')}
              <button
                type="button"
                className={tagStyles.tool}
                disabled={!mayTag || !online || ready.file.kind !== 'image' || runningJob !== null}
                data-testid="supplier-tool-read-codes"
                onClick={() => void readCodes()}
              >
                <Icon name="auto_awesome" size={18} />
                {t('office.supplier.tool_read_codes')}
              </button>
              {!online ? (
                <span className={tagStyles.offlineNote} data-testid="supplier-read-codes-offline">
                  {t('office.supplier.read_codes_needs_connection')}
                </span>
              ) : null}
              <button
                type="button"
                className={tagStyles.tool}
                disabled={mismatches.length === 0}
                data-testid="supplier-tool-compare"
                onClick={() => {
                  const first = mismatches[0];
                  if (first) onSelectTag(first.tag.id);
                }}
              >
                <Icon name="compare_arrows" size={18} />
                {t('office.supplier.tool_compare')}
              </button>
              <p className={tagStyles.toolHint} data-testid="supplier-tool-hint">
                {notice !== null
                  ? t(notice)
                  : !ready.canTag
                    ? t('office.supplier.view_only')
                    : ready.lockEpoch === null
                    ? t('office.supplier.locked')
                    : tool === 'link'
                    ? t('office.supplier.hint_link')
                    : t('office.supplier.hint_tag')}
              </p>
            </div>
            <div className={styles.cards}>
              <RenderingCard
                file={ready.file}
                tags={tags}
                view={view}
                onView={setView}
                selectedId={selection.tagId}
                onSelectTag={onSelectTag}
                onPlace={tool === 'tag' && mayTag ? place : null}
                suggestions={readState?.status === 'done' ? readState.suggestions : []}
                selectedSuggestion={pickedSuggestion}
                onSelectSuggestion={setPickedSuggestion}
              />
              <PlanCard
                plan={plan}
                boxStatus={boxStatuses(tags)}
                selectedBoxId={selection.boxId}
                ghost={ghost}
                onBox={onBox}
                callouts={planCallouts(mismatches)}
              />
            </div>
          </div>
        )
      }
      inspectorLabel="office.supplier.inspector_label"
      inspector={
        ready !== null ? (
          <Suspense fallback={null}>
            {selectedTag === null && finishState !== null ? (
              <SuggestedFinishes
                state={finishState}
                skipped={skippedFinishes}
                canConfirm={mayTag && online}
                canApply={ready.canUpdatePlan && mayTag && online}
                busy={finishBusy}
                notice={finishNotice}
                onConfirm={(kind, itemId, apply) => void decideFinish(kind, itemId, apply)}
                onSkip={(kind, itemId) => {
                  // AC-EZD-920-1: a skipped suggestion is not saved; it is only hidden on this screen.
                  setSkippedFinishes((s) => new Set(s).add(`${kind}:${itemId}`));
                  setFinishNotice(null);
                }}
              />
            ) : null}
            <TagInspector
              tag={selectedTag}
              tags={tags}
              plan={plan}
              data={compare}
              boxes={boxes}
              mismatches={mismatches}
              supplierName={ready.file.supplierName ?? null}
              projectHref={projectHref}
              onSelectTag={onSelectTag}
              actions={{
                // EZD-922b Settled "View-only": no Add markup, or the lock elsewhere, turns Update plan off too.
                canUpdate: ready.canUpdatePlan && mayTag,
                canFlag: ready.canFlag,
                online,
                busy: acting,
                link: selectedTag === null ? null : (links[selectedTag.id] ?? null),
                notice: actionNotice,
                onUpdate: () => void updatePlan(),
                onFlag: () => void flag(),
                onCopy: () => void copyLink(),
              }}
            />
          </Suspense>
        ) : null
      }
      statusBar={
        <StatusBar
          start={<StatusItem label="office.ceiling.status.view">{t('office.tool.supplier_markup')}</StatusItem>}
        />
      }
    />
  );
}
