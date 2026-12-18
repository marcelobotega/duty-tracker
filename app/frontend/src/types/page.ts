/**
 * One page of a list operation. The contract spells each list type out (`OnCallPeriodList`,
 * `IncidentList`, `CompensationRateList`) because its schemas are per operation; this generic is
 * what `useInfiniteList` needs, and every contract list satisfies it structurally.
 */
export interface Page<Item> {
  content: Item[]
  page: number
  size: number
  totalElements: number
  totalPages: number
}
