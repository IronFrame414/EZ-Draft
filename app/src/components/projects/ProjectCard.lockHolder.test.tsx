// EZD-2148 (Q-0934; S01 States "Locked by another editor: card can show the editor's initials"; AC-EZD-2148-1): a
// card whose project another member has locked shows that member's initials beside the status, with the full
// name as its accessible name; without a holder (free lock or the viewer's own, which the server leaves out) the
// card shows none. Expected initials follow the initials rule (EZD-103a: first and last word, upper case).
// Renders in the real office catalog.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { ProjectSummary } from '../../lib/projects/projects';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { ProjectCard } from './ProjectCard';
import { attr, elements, textOf } from '../../../test-harness/projects-markup';

const P: ProjectSummary = {
  id: '44444444-4444-4444-8444-444444444444',
  name: 'Kitchen remodel',
  clientName: null,
  address: '4 Lock St',
  status: 'draft',
  openItems: 0,
  hasThumbnail: false,
};

const render = (project: ProjectSummary) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en')}>
      <ProjectCard project={project} />
    </MessagesProvider>,
  );

describe('EZD-2148 project card lock holder', () => {
  // EZD-2171 (AC-EZD-2171-1): the accessible name is now "{name} · Editing" (office.lock.presence_editing).
  it("AC-EZD-2148-1: shows the holder's initials with the full name as the accessible name", () => {
    const html = render({ ...P, lockHolder: { name: 'Dana Reyes', initials: 'DR' } });
    const shown = elements(html, 'project-card-lock-holder');
    expect(shown).toHaveLength(1);
    expect(textOf(shown[0].inner)).toBe('DR');
    expect(attr(shown[0].attrs, 'role')).toBe('img');
    expect(attr(shown[0].attrs, 'aria-label')).toBe('Dana Reyes · Editing');
    expect(attr(shown[0].attrs, 'title')).toBe('Dana Reyes');
    // The status pill is still there, beside it.
    expect(textOf(elements(html, 'project-card-status')[0].inner)).toBe('Draft');
  });

  it('a holder without a name is labelled by the initials', () => {
    const html = render({ ...P, lockHolder: { name: null, initials: 'D' } });
    const shown = elements(html, 'project-card-lock-holder');
    expect(attr(shown[0].attrs, 'aria-label')).toBe('D · Editing');
  });

  it("AC-EZD-2148-1: no holder (free lock or the viewer's own) shows no initials", () => {
    for (const lockHolder of [undefined, null]) {
      expect(elements(render({ ...P, lockHolder }), 'project-card-lock-holder')).toHaveLength(0);
    }
  });
});
