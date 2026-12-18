import { z } from 'zod'

/** The one external-link request: a URL the app may hand to the default browser or mail client. */
export const externalOpenRequestSchema = z.object({ url: z.string() })

export type ExternalOpenRequest = z.infer<typeof externalOpenRequestSchema>
