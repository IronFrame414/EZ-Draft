// EZD-1106 (S08 Data shown; S08 States "No saved views and no photos: left panel shows 'Save a view in 3D or add a site
// photo'", "Photo uploading: progress"): what the Render setup's left panel and canvas share for one editor page: the
// saved views, the site photos (and whether the viewer may upload one), and the upload in progress. Kept per page by
// the page's setup store, so the two lazy parts read one copy.
// EZD-1117: and "Allowance left" (left panel footer and status bar), read again when a render finishes.
import type { ValueStore } from '../../editor/shared/value-store';
import { createListeners } from '../../editor/shared/value-store';
import type { SavedView } from '../scene-3d/saved-views';
import {
  readAllowanceLeft,
  readSitePhotos,
  readViews,
  SitePhotoUploadError,
  uploadSitePhoto,
  type PhotoPreparer,
  type SitePhotoRow,
} from './api';
import { chooseAngle, type RenderSetupState } from './angle';

export type LoadStatus = 'loading' | 'ready' | 'failed';

export type UploadState =
  | { readonly status: 'idle' }
  | { readonly status: 'uploading'; readonly progress: number }
  | { readonly status: 'failed'; readonly file: Blob & { name: string } }
  | { readonly status: 'wrong_type' };

export type SetupDataState = {
  readonly views: { readonly status: LoadStatus; readonly list: readonly SavedView[] };
  readonly photos: {
    readonly status: LoadStatus;
    readonly list: readonly SitePhotoRow[];
    readonly canUpload: boolean;
  };
  readonly upload: UploadState;
  /** Dollars left; null when hidden (no See company costs, no allowance set, or not read). Absent: not read. */
  readonly allowance?: { readonly status: LoadStatus; readonly leftUsd: number | null };
};

export type SetupData = {
  /** Absent on stand-ins that read no allowance. */
  readonly projectId?: string;
  get(): SetupDataState;
  subscribe(listener: () => void): () => void;
  loadViews(): Promise<void>;
  loadPhotos(): Promise<void>;
  loadAllowance?(): Promise<void>;
  /** Uploads a photo and, once it is in, chooses it as the angle. */
  upload(file: Blob & { name: string }): Promise<void>;
  /**
   * The chosen photo's image did not load (its link ran out, or the job replaced the browser's JPEG with the display
   * copy between the list and the image request): reads the list again and gives the angle the photo's new link. At
   * most PHOTO_REFRESHES times per photo, so a photo whose copy is truly gone does not ask forever.
   */
  refreshPhoto(sitePhotoId: string): Promise<void>;
};

export const PHOTO_REFRESHES = 2;

// EZD-2087: the waits between the list reads that look for an uploaded photo's link, while the Before image is still
// the browser's own JPEG (see `upload`). About 15 s in all; the job that writes the display copy takes a second or two.
export const PHOTO_LINK_DELAYS_MS: readonly number[] = [500, 1000, 2000, 4000, 8000];

export type SetupDataDeps = {
  projectId: string;
  setup: ValueStore<RenderSetupState>;
  fetchImpl?: typeof fetch;
  prepare?: PhotoPreparer;
  retryDelaysMs?: readonly number[];
  /** PHOTO_LINK_DELAYS_MS unless given (tests). */
  linkDelaysMs?: readonly number[];
};

export function createSetupData(d: SetupDataDeps): SetupData {
  let state: SetupDataState = {
    views: { status: 'loading', list: [] },
    photos: { status: 'loading', list: [], canUpload: false },
    upload: { status: 'idle' },
    allowance: { status: 'loading', leftUsd: null },
  };
  const listeners = createListeners();
  const set = (next: Partial<SetupDataState>) => {
    state = { ...state, ...next };
    listeners.notify();
  };
  const refreshed = new Map<string, number>();
  const fetchImpl = d.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  // EZD-2087 (AC-EZD-2087-1): the list read right after an upload can come back without the photo's link (the job was
  // just then replacing the browser's JPEG with the display copy, so the link asked for was to a file already gone;
  // GitHub run 48739810800). The Before image then shows the browser's own JPEG, which never fails to load, so
  // `refreshPhoto` is never asked: the list is read again here until it has the link, and the angle takes it.
  const takeLink = async (sitePhotoId: string, local: string): Promise<void> => {
    const showsLocal = () => {
      const a = d.setup.get().angle;
      return a?.kind === 'photo' && a.sitePhotoId === sitePhotoId && a.displayUrl === local;
    };
    for (const ms of d.linkDelaysMs ?? PHOTO_LINK_DELAYS_MS) {
      await new Promise((r) => setTimeout(r, ms));
      // Another angle was chosen: the local JPEG stays for the page (a view of this angle may still show it).
      if (!showsLocal()) return;
      await data.loadPhotos();
      const row = state.photos.list.find((p) => p.id === sitePhotoId);
      const now = d.setup.get();
      if (row?.displayUrl == null || !showsLocal() || now.angle?.kind !== 'photo') continue;
      d.setup.set({
        ...now,
        angle: { ...now.angle, displayUrl: row.displayUrl, createdAt: row.createdAt },
      });
      return;
    }
  };

  let allowanceSeq = 0;
  const data: SetupData = {
    projectId: d.projectId,
    get: () => state,
    subscribe: (l) => listeners.add(l),
    async loadViews() {
      set({ views: { ...state.views, status: 'loading' } });
      try {
        set({ views: { status: 'ready', list: await readViews(d.projectId, fetchImpl) } });
      } catch {
        set({ views: { ...state.views, status: 'failed' } });
      }
    },
    async loadPhotos() {
      set({ photos: { ...state.photos, status: 'loading' } });
      try {
        const r = await readSitePhotos(d.projectId, fetchImpl);
        set({ photos: { status: 'ready', list: r.photos, canUpload: r.canUpload } });
      } catch {
        set({ photos: { ...state.photos, status: 'failed' } });
      }
    },
    async loadAllowance() {
      const mine = ++allowanceSeq;
      try {
        const leftUsd = await readAllowanceLeft(d.projectId, fetchImpl);
        if (mine === allowanceSeq) set({ allowance: { status: 'ready', leftUsd } });
      } catch {
        // The last figure stays; a failed read shows nothing new.
        if (mine === allowanceSeq) {
          set({ allowance: { status: 'failed', leftUsd: state.allowance?.leftUsd ?? null } });
        }
      }
    },
    async upload(file) {
      if (state.upload.status === 'uploading') return;
      set({ upload: { status: 'uploading', progress: 0 } });
      try {
        const done = await uploadSitePhoto({
          projectId: d.projectId,
          file,
          fetchImpl,
          ...(d.prepare ? { prepare: d.prepare } : {}),
          ...(d.retryDelaysMs ? { retryDelaysMs: d.retryDelaysMs } : {}),
          onProgress: (progress) => set({ upload: { status: 'uploading', progress } }),
        });
        await data.loadPhotos();
        const row = state.photos.list.find((p) => p.id === done.id);
        const local = row?.displayUrl == null ? URL.createObjectURL(done.jpeg) : null;
        // The photo fixes the angle (S08 "Site photo drop zone"); until the list shows it, the browser's own JPEG.
        d.setup.set(
          chooseAngle(d.setup.get(), {
            kind: 'photo',
            sitePhotoId: done.id,
            name: row?.name ?? file.name,
            displayUrl: row?.displayUrl ?? local!,
            createdAt: row?.createdAt ?? null,
          }),
        );
        set({ upload: { status: 'idle' } });
        if (local !== null) void takeLink(done.id, local);
      } catch (e) {
        set({
          upload:
            e instanceof SitePhotoUploadError && e.code === 'type'
              ? { status: 'wrong_type' }
              : { status: 'failed', file },
        });
      }
    },
    async refreshPhoto(sitePhotoId) {
      const n = refreshed.get(sitePhotoId) ?? 0;
      if (n >= PHOTO_REFRESHES) return;
      refreshed.set(sitePhotoId, n + 1);
      await data.loadPhotos();
      const row = state.photos.list.find((p) => p.id === sitePhotoId);
      const now = d.setup.get();
      if (row?.displayUrl == null || now.angle?.kind !== 'photo') return;
      if (now.angle.sitePhotoId !== sitePhotoId) return;
      d.setup.set({ ...now, angle: { ...now.angle, displayUrl: row.displayUrl } });
    },
  };
  return data;
}

// One per page's setup store.
const perSetup = new WeakMap<ValueStore<RenderSetupState>, SetupData>();

export function setupDataFor(projectId: string, setup: ValueStore<RenderSetupState>): SetupData {
  let data = perSetup.get(setup);
  if (data === undefined) {
    data = createSetupData({ projectId, setup });
    perSetup.set(setup, data);
    void data.loadViews();
    void data.loadPhotos();
    void data.loadAllowance?.();
  }
  return data;
}
