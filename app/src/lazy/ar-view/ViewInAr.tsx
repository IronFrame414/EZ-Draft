'use client';
// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing (EZD-1019): go"; vault/build/assumptions/EZD-1019.md Settled
// "Parts that do not wait on the spike"; Q-0771 "View in AR", built from the written spec in the style of the nearest
// board): the View in AR entry of the 3D toolbar (iPad) and the phone 3D viewer. Hidden where the browser has no AR
// Quick Look (`relList.supports('ar')`, ar-link.ts). The entry is a button in its toolbar's style; what AR Quick Look
// opens is a hidden `<a rel="ar">` beside it whose one child is an `<img>`, as WebKit asks. The link is prepared when
// the entry shows (the stored link only, so a tap opens it at once); a tap with no ready link (none stored, the model
// changed, or the signed link is old) prepares one, building the USDZ in the browser when none is stored, then opens
// it after the wait, as model-viewer does. EZD-2192: a link already opened stays valid after a model change until the
// next one is opened or the screen closes (ar-link-hold.ts); the change only makes the next tap prepare a new link.
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { Objects } from '../../editor/model/patches';
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalogs/en';
import { arHref, arSupported, prepareArSource, sourceFresh, type ArSource, type ArSourceDeps } from './ar-link';
import { createArLinkHold, type ArLinkHold } from './ar-link-hold';
import styles from './ViewInAr.module.css';

const noSubscribe = () => () => {};
const supportedNow = () => arSupported();
const notOnServer = () => false;

// The `<img>` child the link needs: a 1 px transparent GIF (the entry's own icon is on the button).
const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** The model the entry shows in AR (the open session's routed store). */
export type ArModel = {
  getState(): { objects: Objects };
  subscribe(listener: () => void): () => void;
};

export type ViewInArProps = {
  readonly projectId: string;
  readonly model: ArModel;
  /** The entry's words: its name, while the link is made, and when it could not be made. */
  readonly labels: { readonly view: MessageKey; readonly preparing: MessageKey; readonly failed: MessageKey };
  readonly className?: string;
  /** Drawn before the entry, only when it is shown (the toolbar's divider). */
  readonly before?: ReactNode;
  /** The icon's class and size, and whether the name is drawn beside it (the toolbar) or only named (the phone). */
  readonly iconClassName?: string;
  readonly iconSize?: number;
  readonly showLabel?: boolean;
  // Tests give these; the app uses the feature test, the export route and the browser exporter.
  readonly supported?: () => boolean;
  readonly deps?: ArSourceDeps;
};

export function ViewInAr(props: ViewInArProps): ReactElement | null {
  // A given feature test (tests) answers on the server render too.
  const shown = useSyncExternalStore(noSubscribe, props.supported ?? supportedNow, props.supported ?? notOnServer);
  return shown ? <Entry {...props} /> : null;
}

function Entry({
  projectId,
  model,
  labels,
  className,
  before,
  iconClassName,
  iconSize = 16,
  showLabel = false,
  deps,
}: ViewInArProps): ReactElement {
  const t = useT();
  const link = useRef<HTMLAnchorElement | null>(null);
  const [hold] = useState<ArLinkHold>(() => createArLinkHold());
  const pending = useRef<Promise<ArSource | null | undefined> | null>(null);
  const [state, setState] = useState<'idle' | 'preparing' | 'failed'>('idle');
  const live = useRef(true);
  const depsRef = useRef(deps);
  useEffect(() => {
    depsRef.current = deps;
  });

  // Undefined: the model changed while the link was made, so it was dropped (the caller asks again). `build`: with no
  // stored link, build the USDZ in the browser (on a tap only; ahead, only the stored link is asked for).
  const start = useCallback(
    (build: boolean): Promise<ArSource | null | undefined> => {
      const run: Promise<ArSource | null | undefined> = prepareArSource(
        projectId,
        () => model.getState().objects,
        { ...depsRef.current, ...(build ? {} : { build: null }) },
      ).then((s) => {
        if (pending.current !== run || !live.current) {
          hold.discard(s);
          return undefined;
        }
        hold.prepared(s);
        // A look-ahead that found nothing is done; the tap asks again.
        if (s === null) pending.current = null;
        return s;
      });
      pending.current = run;
      return run;
    },
    [projectId, model, hold],
  );

  const prepare = useCallback(
    (build: boolean): Promise<ArSource | null | undefined> => {
      const inFlight = pending.current;
      if (inFlight === null) return start(build);
      if (!build) return inFlight;
      // A look-ahead in flight that finds no stored link is followed by a build.
      return inFlight.then((s) => (s === null ? start(true) : s));
    },
    [start],
  );

  useEffect(() => {
    live.current = true;
    prepare(false).catch(() => {
      pending.current = null;
    });
    // The link opens the model as it was; a change makes it out of date (a link already opened stays valid).
    const off = hold.follow(model, () => {
      pending.current = null;
    });
    return () => {
      live.current = false;
      off();
      pending.current = null;
      hold.close();
    };
  }, [model, prepare, hold]);

  const open = (s: ArSource) => {
    const a = link.current;
    if (a === null) return;
    hold.handOut(s);
    a.href = arHref(s.url);
    // As model-viewer does for a USDZ it builds itself: the local file carries a name.
    if (s.local) a.setAttribute('download', 'model.usdz');
    else a.removeAttribute('download');
    a.click();
  };

  const tap = () => {
    if (state === 'preparing') return;
    const ready = hold.ready();
    if (sourceFresh(ready, Date.now())) {
      setState('idle');
      open(ready);
      return;
    }
    if (ready !== null) {
      pending.current = null;
      hold.outOfDate();
    }
    setState('preparing');
    const once = (retry: boolean): Promise<ArSource | null> =>
      prepare(true).then((s) => (s !== undefined ? s : retry ? once(false) : null));
    once(true).then(
      (s) => {
        if (!live.current) return;
        if (s === null) {
          pending.current = null;
          setState('failed');
          return;
        }
        setState('idle');
        open(s);
      },
      () => {
        pending.current = null;
        if (live.current) setState('failed');
      },
    );
  };

  const label = t(state === 'preparing' ? labels.preparing : labels.view);
  return (
    <>
      {before}
      <button
        type="button"
        className={className}
        aria-label={label}
        title={label}
        aria-busy={state === 'preparing'}
        disabled={state === 'preparing'}
        data-testid="view-in-ar"
        onClick={tap}
      >
        <ArIcon className={iconClassName} size={iconSize} />
        {showLabel ? label : null}
      </button>
      {/* AR Quick Look opens this link; WebKit asks for exactly one img child. A download name only on a USDZ built here. */}
      <a ref={link} rel="ar" className={styles.link} tabIndex={-1} aria-hidden="true" data-testid="view-in-ar-link">
        <img src={PIXEL} alt="" width={1} height={1} />
      </a>
      {state === 'failed' ? (
        <span role="alert" className={styles.failed} data-testid="view-in-ar-failed">
          {t(labels.failed)}
        </span>
      ) : null}
    </>
  );
}

/** The View in AR icon: a cube in a frame (the toolbar's 16 px line icons). */
export function ArIcon({ className, size = 16 }: { className?: string; size?: number }): ReactElement {
  return (
    <svg className={className} viewBox="0 0 16 16" width={size} height={size} aria-hidden="true">
      <path d="M1.5 4.5v-3h3M11.5 1.5h3v3M14.5 11.5v3h-3M4.5 14.5h-3v-3" />
      <path d="M8 4 11.5 6v4L8 12 4.5 10V6zM4.5 6 8 8l3.5-2M8 8v4" />
    </svg>
  );
}
