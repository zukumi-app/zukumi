import type { Table } from './loaded-areas';

/** The artificial language of the tests, in a hidden directory that only an exhaustive search looks into. */
export const pseudoTables = import.meta.glob<Table>('../../.data/qps/*.json', {
  import: 'default',
  exhaustive: true,
});
