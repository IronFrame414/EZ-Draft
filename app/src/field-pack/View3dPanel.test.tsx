// EZD-1405 (S17 Tab: 3D; S17 Decision 5 crews read Spanish; EZD-2004 A13 "arrows move and open" the 3D tab): a Spanish
// crew's 3D tab shows the viewer, its cube and Home labels from the office.scene3d messages the page sends
// (page-messages.ts; in Spanish since EZD-1503) and its own words in Spanish, and never fails for a missing message. Static markup with a
// stand-in viewer.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { lazyModule } from '../lib/lazy/lazy-module';
import { MessagesProvider, useT } from '../lib/messages';
import type { Language } from '../lib/messages/types';
import { fieldPackMessages } from './page-messages';
import { ALL_ROOMS } from './pack-view';
import { fieldPlanData } from './plan/plan-drawing';
import { seededStored } from './plan/test-model';
import { View3dPanel, type Phone3dModule } from './View3dPanel';

function StandIn(): React.ReactElement {
  const t = useT();
  return (
    <p data-testid="stand-in">
      {t('office.scene3d.home')}|{t('field.phone3d.width')}
    </p>
  );
}

async function render(language: Language): Promise<string> {
  const viewer = lazyModule(async () => ({ PhoneViewer3d: StandIn, objectCard: () => null }) as unknown as Phone3dModule);
  await viewer.load();
  return renderToStaticMarkup(
    <MessagesProvider language={language} messages={fieldPackMessages(language)}>
      <View3dPanel
        projectId="p"
        title="T"
        model={{ objects: seededStored(), finishNames: {}, plan: fieldPlanData(seededStored(), {}) }}
        room={ALL_ROOMS}
        onPlan={() => {}}
        module={viewer}
      />
    </MessagesProvider>,
  );
}

describe('EZD-1405 3D tab words', () => {
  // EZD-1503 (AC-EZD-1503-2): a Spanish crew reads the view cube and Home in Spanish too.
  it('Spanish: the 3D labels and the tab words in Spanish', async () => {
    const html = await render('es');
    expect(html).toContain('Inicio (restablecer vista)|Ancho');
  });

  it('EZD-1503 sends every view cube, Home and Fit label in Spanish to a Spanish crew', () => {
    const m = fieldPackMessages('es') as Record<string, unknown>;
    expect([
      m['office.scene3d.cube.top'],
      m['office.scene3d.cube.front'],
      m['office.scene3d.cube.right'],
      m['office.scene3d.cube.top_view'],
      m['office.scene3d.cube.front_view'],
      m['office.scene3d.cube.right_view'],
      m['office.scene3d.cube.corner_view'],
      m['office.scene3d.home'],
      m['office.scene3d.fit'],
    ]).toEqual([
      'SUPERIOR',
      'FRENTE',
      'DERECHA',
      'Vista superior',
      'Vista de frente',
      'Vista lateral derecha',
      'Vista isométrica',
      'Inicio (restablecer vista)',
      'Ajustar a la pantalla',
    ]);
    // The field keys that carry them are not sent a second time.
    expect(Object.keys(m).some((k) => k.startsWith('field.phone3d.view.'))).toBe(false);
    expect(fieldPackMessages('en')['office.scene3d.home']).toBe('Home (reset view)');
  });

  it('English as before', async () => {
    const html = await render('en');
    expect(html).toContain('Home (reset view)|Width');
  });

  it('the page sends the view cube, Home and Fit labels and no other office message', () => {
    const office = Object.keys(fieldPackMessages('es')).filter((k) => k.startsWith('office.'));
    expect(office.sort()).toEqual([
      'office.scene3d.cube.corner_view',
      'office.scene3d.cube.front',
      'office.scene3d.cube.front_view',
      'office.scene3d.cube.right',
      'office.scene3d.cube.right_view',
      'office.scene3d.cube.top',
      'office.scene3d.cube.top_view',
      'office.scene3d.fit',
      'office.scene3d.home',
    ]);
    expect(Object.keys(fieldPackMessages('es')).some((k) => k.startsWith('field.event.'))).toBe(false);
  });
});
