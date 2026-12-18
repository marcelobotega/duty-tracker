/**
 * One page of a list operation. The generated wire models spell each list type out
 * (`OnCallPeriodList`, `IncidentList`, `CompensationRateList`); this generic is what
 * `useInfiniteList` needs, and every list model satisfies it structurally.
 */
export interface Page<Item> {
  content: Item[] | null
  page: number
  size: number
  totalElements: number
  totalPages: number
}
