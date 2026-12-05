// EZD-614 (S09:54 "load calc reads ratings from catalog specs first, then standard defaults"; AC-EZD-614-1 "The calc
// uses the default when an item has no rating"): the browser's copy of the company's appliance rating defaults, as the
// load calc takes them (VA by appliance type). Every place the calc runs in the browser reads it: the electrical status
// bar, Add to E2.0 and the Sheets issue checklist and issue. Read from GET /api/settings/appliance-ratings (any member
// of the company); until it answers, or when it fails, the map is empty and an unrated item stays the calc error.
// EZD-640: it keeps the list as rows too, the common loads the load calc picker offers.
// EZD-1602 (S09:54; assumptions EZD-607 "Rating order"; vault/build/assumptions/EZD-1602.md): given the catalog specs,
// the map also holds each catalog item's rating (volts × amps) under `catalog:<id>`, read with the defaults, so the
// load calc rates a fixture placed from the catalog from its item first. The page's copy reads the shared specs.
import { useEffect, useSyncExternalStore } from 'react';
import {
  catalogRatings,
  sharedCatalogSpecs,
  type CatalogSpecs,
  type CatalogSpecsSource,
} from '../catalog/catalog-specs';
import { defaultsVaMap, sortRatings, type ApplianceRating } from './ratings';

export type ApplianceDefaults = Readonly<Record<string, number>>;

export type ApplianceDefaultsSource = {
  get(): ApplianceDefaults;
  /** EZD-640: the list itself (the common loads), for the load calc picker; empty until read. */
  rows(): readonly ApplianceRating[];
  subscribe(listener: () => void): () => void;
  /** Reads the list again (one read at a time); resolves to the map, the last one known on a failed read. */
  load(): Promise<ApplianceDefaults>;
  /** The list a save answered with (Settings > Catalog). */
  set(rows: readonly ApplianceRating[]): void;
};

export const APPLIANCE_RATINGS_URL = '/api/settings/appliance-ratings';
const EMPTY: ApplianceDefaults = Object.freeze({});
const NO_ROWS: readonly ApplianceRating[] = Object.freeze([]);

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export function createApplianceDefaults(
  fetchImpl: Fetch,
  catalog?: CatalogSpecsSource,
): ApplianceDefaultsSource {
  let current: ApplianceDefaults = EMPTY;
  // EZD-1602: the defaults with the catalog ratings, made again only when either changes.
  let merged: { base: ApplianceDefaults; specs: CatalogSpecs; map: ApplianceDefaults } | null =
    null;
  const get = (): ApplianceDefaults => {
    if (catalog === undefined) return current;
    const specs = catalog.get();
    if (merged === null || merged.base !== current || merged.specs !== specs) {
      const ratings = catalogRatings(specs);
      merged = {
        base: current,
        specs,
        map:
          Object.keys(ratings).length === 0 ? current : Object.freeze({ ...current, ...ratings }),
      };
    }
    return merged.map;
  };
  let currentRows: readonly ApplianceRating[] = NO_ROWS;
  let reading: Promise<ApplianceDefaults> | null = null;
  const listeners = new Set<() => void>();
  const set = (rows: readonly ApplianceRating[]) => {
    const nextRows = Object.freeze(sortRatings(rows));
    const next: ApplianceDefaults = Object.freeze(defaultsVaMap(rows));
    const mapSame = JSON.stringify(next) === JSON.stringify(current);
    if (mapSame && JSON.stringify(nextRows) === JSON.stringify(currentRows)) return;
    if (!mapSame) current = next;
    currentRows = nextRows;
    for (const l of listeners) l();
  };
  const read = async (): Promise<ApplianceDefaults> => {
    try {
      const res = await fetchImpl(APPLIANCE_RATINGS_URL, {
        cache: 'no-store',
        credentials: 'same-origin',
      });
      if (!res.ok) return current;
      const body = (await res.json()) as { rows?: unknown };
      if (Array.isArray(body.rows)) set(body.rows as ApplianceRating[]);
    } catch {
      /* the last map known stays */
    }
    return current;
  };
  return {
    get,
    rows: () => currentRows,
    subscribe(listener) {
      listeners.add(listener);
      const off = catalog?.subscribe(listener);
      return () => {
        listeners.delete(listener);
        off?.();
      };
    },
    load() {
      reading ??= Promise.all([read(), catalog?.load()])
        .then(() => get())
        .finally(() => {
          reading = null;
        });
      return reading;
    },
    set,
  };
}

/** The page's one copy (the editor and the Settings card share it). */
export const sharedApplianceDefaults: ApplianceDefaultsSource = createApplianceDefaults(
  (input, init) => fetch(input, init),
  sharedCatalogSpecs,
);

/** The defaults map, read again each time a component using it mounts. */
export function useApplianceDefaults(
  source: ApplianceDefaultsSource = sharedApplianceDefaults,
): ApplianceDefaults {
  useEffect(() => {
    void source.load();
  }, [source]);
  return useSyncExternalStore(source.subscribe, source.get, source.get);
}

/** EZD-640: the company's common loads (the list as rows), read again each time a component using it mounts. */
export function useApplianceRatings(
  source: ApplianceDefaultsSource = sharedApplianceDefaults,
): readonly ApplianceRating[] {
  useEffect(() => {
    void source.load();
  }, [source]);
  return useSyncExternalStore(source.subscribe, source.rows, source.rows);
}
