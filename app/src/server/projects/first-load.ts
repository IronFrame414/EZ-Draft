// EZD-2157 (AC-EZD-2157-1, -2, -4; hand-test 2026-12-13): the Projects page reads its first page of projects and
// the tab counts on the server, so the browser makes no /api/projects or /api/projects/counts request on first
// load. The read is the one the client loader made on first load (projects-store.ts: tab All, sort Last edited,
// no search) through the same listProjects and countProjects the routes call, with the session client (RLS: the
// claim tenant and the viewer's scope). The page starts both with its other reads and hands the answers to the
// client only to a user with View projects, the permission both routes ask for.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import {
  DEFAULT_PROJECT_SORT,
  type ProjectCounts,
  type ProjectPage,
} from '../../lib/projects/projects';
import type { ProjectListInitial } from '../../lib/projects/projects-store';
import { countProjects, listProjects, type ProjectListQuery } from './projects';

export const FIRST_PROJECTS_QUERY: ProjectListQuery = {
  tab: 'all',
  sort: DEFAULT_PROJECT_SORT,
  after: null,
};

export function readFirstProjectPage(client: SupabaseClient<Database>): Promise<ProjectPage> {
  return listProjects(client, FIRST_PROJECTS_QUERY);
}

export function readFirstProjectCounts(client: SupabaseClient<Database>): Promise<ProjectCounts> {
  return countProjects(client);
}

// What the client list starts from: a failed read is null, and the browser loads that part itself, as before.
export function firstLoadOf(
  page: PromiseSettledResult<ProjectPage>,
  counts: PromiseSettledResult<ProjectCounts>,
): ProjectListInitial {
  return {
    page: page.status === 'fulfilled' ? page.value : null,
    counts: counts.status === 'fulfilled' ? counts.value : null,
  };
}
