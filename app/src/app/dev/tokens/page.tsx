import type { CSSProperties } from 'react';
import { notFound } from 'next/navigation';
import { TOKENS } from '../../../styles/tokens';
import { COLOR_TOKENS, type ColorTokenName } from '../../../styles/color-tokens';
import { CONTROL_MIN, TEXT_MIN, contrastRatio } from '../../../styles/contrast';
import { ICON_NAMES } from '../../../components/icon/icon-names.generated';
import { Icon } from '../../../components/icon/Icon';
import styles from './page.module.css';

const SPECIMEN_TEXT = '0123456789 12\' 6 1/2" · á é í ó ú ü ñ ¿ ¡ × ° …';

const SPECIMENS = [
  { font: 'sans', weight: 400 },
  { font: 'sans', weight: 500 },
  { font: 'sans', weight: 600 },
  { font: 'mono', weight: 400 },
  { font: 'mono', weight: 500 },
] as const;

// EZD-2139 (Josh Q-0924): each text token on white and on the panel colour, with its ratio worked out from the
// token values. Reading text needs 4.5:1; the outline token is for control outlines and switch tracks (3:1).
const CONTRAST_BACKGROUNDS: readonly ColorTokenName[] = ['--ez-surface', '--ez-canvas'];
const CONTRAST_ROWS: readonly { name: ColorTokenName; use: 'text' | 'disabled' | 'outline' }[] = [
  { name: '--ez-ink', use: 'text' },
  { name: '--ez-slate-700', use: 'text' },
  { name: '--ez-slate-500', use: 'text' },
  { name: '--ez-slate-450', use: 'text' },
  { name: '--ez-cobalt-text', use: 'text' },
  { name: '--ez-red-text', use: 'text' },
  { name: '--ez-amber-text', use: 'text' },
  { name: '--ez-green', use: 'text' },
  { name: '--ez-slate-400', use: 'disabled' },
  { name: '--ez-slate-300', use: 'disabled' },
  { name: '--ez-red', use: 'disabled' },
  { name: '--ez-amber', use: 'disabled' },
  { name: '--ez-input-outline', use: 'outline' },
];
const USE_LABEL = { text: 'Reading text', disabled: 'Disabled only', outline: 'Outline' } as const;

function ContrastTable() {
  return (
    <div className={styles.contrast} data-contrast-table="">
      {CONTRAST_ROWS.map((row) => (
        <div
          key={row.name}
          className={styles.contrastRow}
          data-contrast={row.name}
          data-use={row.use}
        >
          <span className={styles.name}>{row.name}</span>
          <span className={styles.value}>{USE_LABEL[row.use]}</span>
          {CONTRAST_BACKGROUNDS.map((bg) => {
            const ratio = contrastRatio(COLOR_TOKENS[row.name], COLOR_TOKENS[bg]);
            const min = row.use === 'outline' ? CONTROL_MIN : TEXT_MIN;
            const style: CSSProperties =
              row.use === 'outline'
                ? { background: `var(${bg})`, border: `2px solid var(${row.name})` }
                : { background: `var(${bg})`, color: `var(${row.name})` };
            return (
              <div
                key={bg}
                className={styles.contrastSample}
                style={style}
                data-on={bg}
                data-ratio={ratio.toFixed(2)}
                data-pass={ratio >= min ? 'true' : 'false'}
              >
                {row.use === 'outline' ? '' : 'Sample text'}
                <span className={styles.ratio}>{`${ratio.toFixed(2)}:1`}</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

const FRAME_HEIGHT = ['--ez-header-height', '--ez-status-bar-height'];

function sampleFor(token: (typeof TOKENS)[number]) {
  const v = `var(${token.name})`;
  switch (token.group) {
    case 'color':
    case 'status': {
      const swatch = <div className={styles.swatch} style={{ background: v }} />;
      if (token.name === '--ez-amber' || token.name === '--ez-green') {
        return (
          <>
            {swatch}
            <div
              className={styles.textSample}
              style={{ color: v, background: `var(${token.name}-tint)` }}
            >
              Sample text
            </div>
          </>
        );
      }
      return swatch;
    }
    case 'radius':
      return (
        <div className={`${styles.swatch} ${styles.frameSample}`} style={{ borderRadius: v }} />
      );
    case 'shadow':
      return <div className={styles.swatch} style={{ boxShadow: v }} />;
    case 'type':
      return <div style={{ fontSize: v }}>Sample text</div>;
    case 'frame': {
      const style: CSSProperties = FRAME_HEIGHT.includes(token.name) ? { height: v } : { width: v };
      const cls = FRAME_HEIGHT.includes(token.name) ? styles.heightSample : styles.widthSample;
      return <div className={`${cls} ${styles.frameSample}`} style={style} />;
    }
  }
}

export default function Page() {
  if (process.env.VERCEL_ENV === 'production') notFound();
  return (
    <main className={styles.page}>
      <div className={styles.specimens}>
        {SPECIMENS.map((s) => (
          <div
            key={`${s.font}-${s.weight}`}
            data-font={s.font}
            data-weight={s.weight}
            style={{
              fontFamily: s.font === 'sans' ? 'var(--ez-font-sans)' : 'var(--ez-font-mono)',
              fontWeight: s.weight,
            }}
          >
            {SPECIMEN_TEXT}
          </div>
        ))}
      </div>
      <ContrastTable />
      <div className={styles.grid}>
        {TOKENS.map((token) => (
          <div
            key={token.name}
            className={styles.token}
            data-token={token.name}
            data-value={token.value}
          >
            <span className={styles.name}>{token.name}</span>
            <span className={styles.value}>{token.value}</span>
            {sampleFor(token)}
          </div>
        ))}
      </div>
      <div className={styles.grid}>
        {ICON_NAMES.map((name) => (
          <div key={name} className={styles.icon} data-icon={name}>
            <Icon name={name} size={20} />
            <span className={styles.name}>{name}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
