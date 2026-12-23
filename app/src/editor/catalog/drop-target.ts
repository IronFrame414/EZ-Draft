// EZD-1602 (S09 Controls "Product card drag | Requires Edit model and edit lock. New object takes the phase from the
// status-bar toggle."): what the editor gives the catalog drawer so a card dropped on the plan places its item. Types
// only, so the feature file reads it without the drawer's lazy module.
import type { ObjectStatus, Point } from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';

export type CatalogDropTarget = {
  // The editing store (the routed store: a design option's when one is open).
  store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  // The plan's camera: a region point to a model point, and the zoom for the snap capture.
  handle: { screenToModel(p: Point): Point; getPixelsPerInch(): number };
  chosenFloor: () => string | null;
  newStatus: () => ObjectStatus;
  newId: () => string;
  // Selects the placed object.
  select: (ids: readonly string[]) => void;
  // Shows a toast.
  onMessage: (key: MessageKey) => void;
  // EZD-3034: the project's Defaults at the drop (the mounting heights of the devices an appliance creates); absent or
  // null reads as the spec's numbers.
  defaults?: () => Readonly<Record<string, unknown>> | null;
};
