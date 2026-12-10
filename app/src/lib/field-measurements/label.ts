// EZD-1413 (S21 "Measurement row ... Shows room, object"): the name of a measured object, as the Conflicts panel names
// walls and openings (office.conflicts.object.*), a cabinet by its code and a fixture by its kind.
import type { MessageKey } from '../../server/messages/catalog';
import type { MessageParams } from '../messages/types';
import type { MeasuredObjectRef } from './types';

export function objectLabel(o: MeasuredObjectRef): { key: MessageKey; params?: MessageParams } {
  switch (o.kind) {
    case 'wall':
      return o.number === null
        ? { key: 'office.conflicts.object.wall_unnumbered' }
        : { key: 'office.conflicts.object.wall', params: { number: o.number } };
    case 'opening':
      return o.number === null
        ? { key: `office.conflicts.object.${o.opening}_unnumbered` as MessageKey }
        : { key: `office.conflicts.object.${o.opening}` as MessageKey, params: { number: o.number } };
    case 'cabinet':
      return o.code === null
        ? { key: 'office.field_measurements.object.cabinet_uncoded' }
        : { key: 'office.field_measurements.object.cabinet', params: { code: o.code } };
    case 'fixture':
      return { key: `office.fixtures.kind.${o.fixture}` as MessageKey };
    case 'none':
      return { key: 'office.field_measurements.object.none' };
  }
}
