'use client';
// EZD-1209 (S18b Layout "material line", "Large cross-section card with dimensions and profile name/description",
// "Mini plan of edges it applies to", "Note on renders"; S18b Controls "Cross-section drawing | Large section of the
// selected profile on the top over a cabinet; dims 1 1/2" (overhang) and 3 cm (thickness); name and one-line
// description | Updates on option change", "Mini plan | Blue edges show where the profile applies", "Render note";
// board S18bClientEdge; vault/build/assumptions/EZD-1209.md Settled rows "Cross-section, material line and mini plan",
// "Render note"): the countertop edge step's own parts, around ChoiceStep's option list. Everything shown comes worked
// out from the server (ClientEdgeTop); a section drawing shows only as an image, so its markup never runs here.
import { useT } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import type { ClientChoice, ClientEdgeTop } from './client-page-model';
import styles from './Selections.module.css';

const DESC: Readonly<Record<string, MessageKey>> = {
  eased: 'client.edge_desc.eased',
  bevel: 'client.edge_desc.bevel',
  half_bullnose: 'client.edge_desc.half_bullnose',
  full_bullnose: 'client.edge_desc.full_bullnose',
  ogee: 'client.edge_desc.ogee',
  mitered_apron: 'client.edge_desc.mitered_apron',
  custom: 'client.edge_desc.custom',
};

// The one-line description of an offered profile (its choice key is the library key); none for another key.
export function edgeDescriptionKey(key: string): MessageKey | null {
  return Object.hasOwn(DESC, key) ? DESC[key]! : null;
}

const svgSrc = (svg: string) => `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;

// A profile's section drawing as an image; an empty box when the send has none.
export function EdgeDrawing({ choice, className }: { choice: ClientChoice | null; className: string }) {
  if (!choice?.sectionSvg) return <span className={className} aria-hidden="true" />;
  return (
    // eslint-disable-next-line @next/next/no-img-element -- a data URL drawing; there is nothing to optimise
    <img
      className={className}
      src={svgSrc(choice.sectionSvg)}
      alt=""
      aria-hidden="true"
      data-testid="edge-section-drawing"
      data-key={choice.key}
    />
  );
}

/** "Quartz · 3 cm thick" (board "Quartz · [Color] · 3 cm thick"); "3 cm thick" when the top has no material. */
export function EdgeMaterialLine({ top }: { top: ClientEdgeTop }) {
  const t = useT();
  return (
    <p className={styles.edgeMaterial} data-testid="edge-material">
      {top.materialName === null
        ? t('client.edge_thickness', { cm: top.thicknessCm })
        : t('client.edge_material', { material: top.materialName, cm: top.thicknessCm })}
    </p>
  );
}

/** The cross-section card: the picked profile on the top over a cabinet, its thickness and overhang, name and line. */
export function EdgeSectionCard({ top, choice }: { top: ClientEdgeTop; choice: ClientChoice | null }) {
  const t = useT();
  const desc = choice === null ? null : edgeDescriptionKey(choice.key);
  return (
    <figure className={styles.edgeCard} data-testid="edge-section" data-key={choice?.key ?? ''}>
      <div className={styles.edgeFigure}>
        <div className={styles.edgeSlab}>
          <EdgeDrawing choice={choice} className={styles.edgeSection} />
          <span className={styles.edgeDimThick} data-testid="edge-dim-thickness">
            {t('client.edge_cm', { cm: top.thicknessCm })}
          </span>
        </div>
        <div className={styles.edgeCabinet}>
          <span>{t('client.edge_cabinet')}</span>
          <span className={styles.edgeDimOverhang} data-testid="edge-dim-overhang">
            {t('client.edge_overhang', { inches: top.overhang })}
          </span>
        </div>
      </div>
      <figcaption className={styles.edgeCaption}>
        <span className={styles.edgeName} data-testid="edge-section-name">
          {choice?.label ?? ''}
        </span>
        {desc === null ? null : <span className={styles.edgeDesc}>{t(desc)}</span>}
      </figcaption>
    </figure>
  );
}

/** The mini plan (exposed edges in blue) with "Applies to the blue edges: about {n} linear ft.", and the render note. */
export function EdgeAppliesTo({ top }: { top: ClientEdgeTop }) {
  const t = useT();
  const { plan } = top;
  return (
    <>
      <div className={styles.edgePlanCard} data-testid="edge-plan">
        <svg
          className={styles.edgePlan}
          viewBox={`0 0 ${plan.width} ${plan.height}`}
          width={plan.width}
          height={plan.height}
          aria-hidden="true"
        >
          <path d={plan.outline} className={styles.edgePlanTop} />
          <path d={plan.exposed} className={styles.edgePlanExposed} data-testid="edge-plan-exposed" />
        </svg>
        <p className={styles.edgePlanText} data-testid="edge-applies">
          {t('client.edge_applies', { n: top.exposedLf })}
        </p>
      </div>
      <p className={styles.edgeNote} data-testid="edge-render-note">
        {t('client.edge_render_note')}
      </p>
    </>
  );
}
