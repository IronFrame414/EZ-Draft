// Typed copy of tokens.css, same entries in the same order (vault/plans/EZD-010a.md Step 2).
// EZD-1106: the colour values live in color-tokens.ts, the only part the editor's first download needs (11 rule 7).
import { COLOR_TOKENS } from './color-tokens';

export const TOKENS: readonly {
  name: `--ez-${string}`;
  value: string;
  group: 'color' | 'status' | 'radius' | 'shadow' | 'frame' | 'type';
}[] = [
  { name: '--ez-cobalt', value: COLOR_TOKENS['--ez-cobalt'], group: 'color' },
  { name: '--ez-cobalt-text', value: COLOR_TOKENS['--ez-cobalt-text'], group: 'color' },
  { name: '--ez-cobalt-tint', value: COLOR_TOKENS['--ez-cobalt-tint'], group: 'color' },
  { name: '--ez-ink', value: COLOR_TOKENS['--ez-ink'], group: 'color' },
  { name: '--ez-slate-700', value: COLOR_TOKENS['--ez-slate-700'], group: 'color' },
  { name: '--ez-slate-500', value: COLOR_TOKENS['--ez-slate-500'], group: 'color' },
  { name: '--ez-slate-400', value: COLOR_TOKENS['--ez-slate-400'], group: 'color' },
  { name: '--ez-slate-300', value: COLOR_TOKENS['--ez-slate-300'], group: 'color' },
  { name: '--ez-border', value: COLOR_TOKENS['--ez-border'], group: 'color' },
  { name: '--ez-divider', value: COLOR_TOKENS['--ez-divider'], group: 'color' },
  { name: '--ez-hover', value: COLOR_TOKENS['--ez-hover'], group: 'color' },
  { name: '--ez-canvas', value: COLOR_TOKENS['--ez-canvas'], group: 'color' },
  { name: '--ez-canvas-grid', value: COLOR_TOKENS['--ez-canvas-grid'], group: 'color' },
  { name: '--ez-surface', value: COLOR_TOKENS['--ez-surface'], group: 'color' },
  { name: '--ez-red', value: COLOR_TOKENS['--ez-red'], group: 'status' },
  { name: '--ez-amber', value: COLOR_TOKENS['--ez-amber'], group: 'status' },
  { name: '--ez-amber-tint', value: COLOR_TOKENS['--ez-amber-tint'], group: 'status' },
  { name: '--ez-green', value: COLOR_TOKENS['--ez-green'], group: 'status' },
  { name: '--ez-green-tint', value: COLOR_TOKENS['--ez-green-tint'], group: 'status' },
  { name: '--ez-radius-5', value: '5px', group: 'radius' },
  { name: '--ez-radius-7', value: '7px', group: 'radius' },
  { name: '--ez-radius-8', value: '8px', group: 'radius' },
  { name: '--ez-radius-10', value: '10px', group: 'radius' },
  { name: '--ez-radius-12', value: '12px', group: 'radius' },
  { name: '--ez-radius-999', value: '999px', group: 'radius' },
  {
    name: '--ez-shadow-card',
    value: '0 1px 2px rgba(20,30,50,.05), 0 8px 24px rgba(20,30,50,.07)',
    group: 'shadow',
  },
  { name: '--ez-shadow-floating', value: '0 6px 20px rgba(20,30,50,.08)', group: 'shadow' },
  { name: '--ez-header-height', value: '60px', group: 'frame' },
  { name: '--ez-header-margin', value: '16px', group: 'frame' },
  { name: '--ez-body-padding', value: '16px', group: 'frame' },
  { name: '--ez-body-gap', value: '16px', group: 'frame' },
  { name: '--ez-rail-width', value: '56px', group: 'frame' },
  { name: '--ez-left-panel-width', value: '248px', group: 'frame' },
  { name: '--ez-inspector-width', value: '336px', group: 'frame' },
  { name: '--ez-status-bar-height', value: '30px', group: 'frame' },
  { name: '--ez-grid-size', value: '32px', group: 'frame' },
  { name: '--ez-border-hover', value: COLOR_TOKENS['--ez-border-hover'], group: 'color' },
  { name: '--ez-radius-6', value: '6px', group: 'radius' },
  { name: '--ez-touch-target', value: '44px', group: 'frame' },
  { name: '--ez-overlay', value: COLOR_TOKENS['--ez-overlay'], group: 'color' },
  { name: '--ez-shadow-dialog', value: '0 24px 64px rgba(10,15,30,.28)', group: 'shadow' },
  { name: '--ez-radius-14', value: '14px', group: 'radius' },
  { name: '--ez-cobalt-link', value: COLOR_TOKENS['--ez-cobalt-link'], group: 'color' },
  { name: '--ez-surface-sunken', value: COLOR_TOKENS['--ez-surface-sunken'], group: 'color' },
  { name: '--ez-amber-text', value: COLOR_TOKENS['--ez-amber-text'], group: 'color' },
  { name: '--ez-row-hover', value: COLOR_TOKENS['--ez-row-hover'], group: 'color' },
  // S01c notification list; EZD-110
  { name: '--ez-unread-tint', value: COLOR_TOKENS['--ez-unread-tint'], group: 'color' },
  { name: '--ez-slate-450', value: COLOR_TOKENS['--ez-slate-450'], group: 'color' },
  { name: '--ez-shadow-popover', value: '0 16px 48px rgba(10,15,30,.18)', group: 'shadow' },
  // S01f .row border, .kn shadow; EZD-140
  { name: '--ez-divider-row', value: COLOR_TOKENS['--ez-divider-row'], group: 'color' },
  { name: '--ez-shadow-switch-knob', value: '0 1px 2px rgba(0,0,0,.2)', group: 'shadow' },
  // S03b banner, list; EZD-299
  { name: '--ez-amber-banner', value: COLOR_TOKENS['--ez-amber-banner'], group: 'color' },
  { name: '--ez-amber-border', value: COLOR_TOKENS['--ez-amber-border'], group: 'color' },
  { name: '--ez-amber-icon', value: COLOR_TOKENS['--ez-amber-icon'], group: 'color' },
  { name: '--ez-amber-strong', value: COLOR_TOKENS['--ez-amber-strong'], group: 'color' },
  { name: '--ez-cobalt-deep', value: COLOR_TOKENS['--ez-cobalt-deep'], group: 'color' },
  { name: '--ez-group-band', value: COLOR_TOKENS['--ez-group-band'], group: 'color' },
  // S03dStates Not on a wall, S03dDoorSelected .sgon; Q-0037 (b) precedent; EZD-213b
  { name: '--ez-red-tint', value: COLOR_TOKENS['--ez-red-tint'], group: 'color' },
  { name: '--ez-red-text', value: COLOR_TOKENS['--ez-red-text'], group: 'color' },
  { name: '--ez-shadow-segment', value: '0 1px 2px rgba(20,30,50,.12)', group: 'shadow' },
  // S03dStates box select right to left; EZD-208b
  { name: '--ez-box-touch-stroke', value: COLOR_TOKENS['--ez-box-touch-stroke'], group: 'color' },
  { name: '--ez-box-touch-fill', value: COLOR_TOKENS['--ez-box-touch-fill'], group: 'color' },
  // S06 edit-lock banner, toast; EZD-126
  { name: '--ez-lock-border', value: COLOR_TOKENS['--ez-lock-border'], group: 'color' },
  { name: '--ez-lock-text', value: COLOR_TOKENS['--ez-lock-text'], group: 'color' },
  {
    name: '--ez-lock-button-border',
    value: COLOR_TOKENS['--ez-lock-button-border'],
    group: 'color',
  },
  { name: '--ez-green-border', value: COLOR_TOKENS['--ez-green-border'], group: 'color' },
  {
    name: '--ez-green-button-border',
    value: COLOR_TOKENS['--ez-green-button-border'],
    group: 'color',
  },
  // S15 .tron; EZD-104
  { name: '--ez-row-selected', value: COLOR_TOKENS['--ez-row-selected'], group: 'color' },
  // S03c alert box, model list; EZD-5603a
  { name: '--ez-amber-alert', value: COLOR_TOKENS['--ez-amber-alert'], group: 'color' },
  {
    name: '--ez-amber-alert-border',
    value: COLOR_TOKENS['--ez-amber-alert-border'],
    group: 'color',
  },
  { name: '--ez-shadow-picker', value: '0 12px 32px rgba(10,15,30,.16)', group: 'shadow' },
  { name: '--ez-radius-4', value: '4px', group: 'radius' },
  // S03c photo error box; EZD-5603b
  { name: '--ez-red-alert-border', value: COLOR_TOKENS['--ez-red-alert-border'], group: 'color' },
  // S03c preview; EZD-5604b
  { name: '--ez-preview-add-tint', value: COLOR_TOKENS['--ez-preview-add-tint'], group: 'color' },
  { name: '--ez-preview-remove', value: COLOR_TOKENS['--ez-preview-remove'], group: 'color' },
  {
    name: '--ez-preview-remove-tint',
    value: COLOR_TOKENS['--ez-preview-remove-tint'],
    group: 'color',
  },
  { name: '--ez-radius-3', value: '3px', group: 'radius' },
  // Josh Q-0924 (audit A20): outline of buttons, inputs and boxes, and the off switch track; EZD-2139
  { name: '--ez-input-outline', value: COLOR_TOKENS['--ez-input-outline'], group: 'color' },
  // Type scale: font sizes the Studio mockup HTML uses (vault/mockups/html/project); audit 2026-11-23 U5; EZD-1954
  { name: '--ez-text-7', value: '7px', group: 'type' },
  { name: '--ez-text-9', value: '9px', group: 'type' },
  { name: '--ez-text-10', value: '10px', group: 'type' },
  { name: '--ez-text-11', value: '11px', group: 'type' },
  { name: '--ez-text-11-5', value: '11.5px', group: 'type' },
  { name: '--ez-text-12', value: '12px', group: 'type' },
  { name: '--ez-text-12-5', value: '12.5px', group: 'type' },
  { name: '--ez-text-13', value: '13px', group: 'type' },
  { name: '--ez-text-14', value: '14px', group: 'type' },
  { name: '--ez-text-15', value: '15px', group: 'type' },
  { name: '--ez-text-16', value: '16px', group: 'type' },
  { name: '--ez-text-17', value: '17px', group: 'type' },
  { name: '--ez-text-18', value: '18px', group: 'type' },
  { name: '--ez-text-20', value: '20px', group: 'type' },
  { name: '--ez-text-22', value: '22px', group: 'type' },
  { name: '--ez-text-24', value: '24px', group: 'type' },
  { name: '--ez-text-28', value: '28px', group: 'type' },
  // SVG text in drawing units (cabinet run elevation), not screen pixels; EZD-1954
  { name: '--ez-text-drawing-3', value: '3px', group: 'type' },
  { name: '--ez-text-drawing-3-5', value: '3.5px', group: 'type' },
];
