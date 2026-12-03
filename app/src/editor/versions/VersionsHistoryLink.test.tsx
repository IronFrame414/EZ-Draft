// EZD-2036 (S20 Entry points "Versions tab in the Plan left panel"; Q-0915; AC-EZD-2036-1 "opened from the Versions
// tab of the plan left panel"): the Versions tab ends with a Project history link to the project's history page.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { elements, textOf } from '../../../test-harness/projects-markup';
import { VersionsPanel } from './VersionsPanel';

const panel = (historyHref?: string) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      <VersionsPanel
        rows={[]}
        failed={false}
        openFailed={false}
        viewingId={null}
        openingId={null}
        cleanupAgeDays={30}
        onOpen={() => {}}
        onBack={() => {}}
        historyHref={historyHref}
      />
    </MessagesProvider>,
  );

describe('EZD-2036 Project history link on the Versions tab', () => {
  it('links to the project history page', () => {
    const h = panel('/projects/p1/history');
    const [link] = elements(h, 'versions-history-link');
    expect(link).toBeDefined();
    expect(textOf(link!.inner)).toContain('Project history');
    expect(h).toContain('href="/projects/p1/history"');
  });

  it('no link without an address', () => {
    expect(elements(panel(), 'versions-history-link')).toHaveLength(0);
  });
});
