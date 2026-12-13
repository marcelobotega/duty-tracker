import { isApiError } from '~/api'

/**
 * The one domain refusal the overtime calculation answers with that a reader has to understand: an
 * incident wholly inside the profile's working hours is a valid row the calculation will not price,
 * and `All hours fall within working hours` is the domain's wording, not a sentence for a screen.
 * Every other failure is returned as `null` and the screen reports it with the envelope's message.
 *
 * The summary sentence itself needs no building here: `incidents:calculate` answers it
 * (`hoursSummary`), the same sentence an earnings incident line carries.
 */
export function overtimeRefusal(error: unknown): string | null {
  if (isApiError(error) && error.code === 'INCIDENT_DURING_WORKING_HOURS') {
    return 'No overtime: every hour of this incident falls inside working hours.'
  }

  return null
}
