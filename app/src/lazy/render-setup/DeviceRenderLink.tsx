'use client';
// EZD-1105 (vault/build/assumptions/EZD-1105.md Settled "Where the link shows": "Under the Photoreal card (EZD-1109),
// with Run photoreal renders, desktop only: hidden on the phone layout and on iPad ... Disabled for a site-photo angle
// and with no angle"; "What it renders": "Progress reads '{n} of {N} passes'. Leaving the Render tab, or Cancel, stops
// and discards"; "Unsupported browser"; "Wording for Josh to confirm"; Q-0781: built from the written spec in the
// style of the board's Quality cards). Render on this device: the link, then the progress with Cancel and the traced
// image as it builds, then the saved line. The path tracer itself is loaded only on the press (device-render.ts).
import { useEffect, useRef, useSyncExternalStore, type ReactElement } from 'react';
import type { ValueStore } from '../../editor/shared/value-store';
import { useDeviceLayout } from '../../lib/device/useDeviceLayout';
import { useT } from '../../lib/messages';
import type { RenderSetupState } from './angle';
import { angleTraceable, isIpad, type DeviceRender, type DeviceScene } from './device-render';
import { useSetup } from './StepBar';
import styles from './RenderSetup.module.css';

export type DeviceRenderInputs = {
  /** The 3D scene's model and the angle's camera now; null while there is no 3D scene for the angle. */
  scene(s: RenderSetupState): DeviceScene | null;
  designOptionId(): string | null;
  visibleObjectIds(s: RenderSetupState): readonly string[] | null;
  /** After a save: the Renders list is read again. */
  onSaved(): void;
};

const onIpad = (): boolean =>
  typeof navigator !== 'undefined' &&
  isIpad({ userAgent: navigator.userAgent, maxTouchPoints: navigator.maxTouchPoints });

export function DeviceRenderLink({
  device,
  setup,
  inputs,
}: {
  device: DeviceRender;
  setup: ValueStore<RenderSetupState>;
  inputs: DeviceRenderInputs;
}): ReactElement | null {
  const t = useT();
  const layout = useDeviceLayout();
  const state = useSyncExternalStore(device.subscribe, device.get, device.get);
  const s = useSetup(setup);
  const shown = useRef<HTMLCanvasElement>(null);
  // Leaving the Render tab (the panel goes) stops the trace and discards it.
  useEffect(() => () => device.stop(), [device]);
  if (layout === 'phone' || onIpad()) return null;

  const busy = state.status === 'tracing' || state.status === 'saving';
  const ready = angleTraceable(s.angle) && inputs.scene(s) !== null;
  const press = () => {
    const scene = inputs.scene(setup.get());
    if (scene === null) return;
    const now = setup.get();
    void device.start({
      setup: now,
      scene,
      designOptionId: inputs.designOptionId(),
      visibleObjectIds: inputs.visibleObjectIds(now),
      onPass: (canvas) => {
        const c = shown.current;
        if (c === null) return;
        if (c.width !== canvas.width) c.width = canvas.width;
        if (c.height !== canvas.height) c.height = canvas.height;
        c.getContext('2d')?.drawImage(canvas, 0, 0);
      },
      onSaved: inputs.onSaved,
    });
  };

  return (
    <div className={styles.device} data-testid="render-device" data-device-state={state.status}>
      {!busy ? (
        <button
          type="button"
          className={styles.link}
          data-testid="render-device-link"
          disabled={!ready}
          onClick={press}
        >
          {t('office.render_setup.device.link')}
        </button>
      ) : null}
      {!ready && !busy ? (
        <p className={styles.deviceNote} data-testid="render-device-pick">
          {t('office.render_setup.device.pick_view')}
        </p>
      ) : null}
      {state.status === 'unsupported' ? (
        <p className={styles.deviceNote} role="status" data-testid="render-device-unsupported">
          {t('office.render_setup.device.unsupported')}
        </p>
      ) : null}
      {state.status === 'tracing' ? (
        <>
          <p className={styles.deviceNote} role="status" data-testid="render-device-progress">
            {t('office.render_setup.device.progress', { n: state.pass, total: state.passes })}
          </p>
          <p className={styles.deviceNote}>{t('office.render_setup.device.keep_open')}</p>
          <button
            type="button"
            className={styles.link}
            data-testid="render-device-cancel"
            onClick={() => device.cancel()}
          >
            {t('common.cancel')}
          </button>
        </>
      ) : null}
      {state.status === 'saving' ? (
        <p className={styles.deviceNote} role="status" data-testid="render-device-saving">
          {t('office.render_setup.device.saving')}
        </p>
      ) : null}
      {state.status === 'saved' ? (
        <p className={styles.deviceNote} role="status" data-testid="render-device-saved">
          {t('office.render_setup.device.saved', { n: state.renderNo })}
        </p>
      ) : null}
      {state.status === 'failed' ? (
        <p className={styles.error} role="alert" data-testid="render-device-failed">
          {t('office.render_setup.device.failed')}
        </p>
      ) : null}
      <canvas
        ref={shown}
        className={styles.deviceCanvas}
        data-testid="render-device-canvas"
        hidden={
          state.status === 'idle' || state.status === 'unsupported' || state.status === 'failed'
        }
      />
    </div>
  );
}
