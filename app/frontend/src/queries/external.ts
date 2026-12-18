import { defineMutation, useMutation } from '@pinia/colada'
import { api, call, reportFailure } from '~/api'

/**
 * `external:open` (#768): every external link in the app goes through this one operation, which
 * applies the https/http/mailto allowlist in main/Go. Failures keep the operation's own refusal
 * message in a toast, because there is no form to mark.
 */
export const useOpenExternal = defineMutation(() =>
  useMutation({
    mutation: (url: string) => call(() => api().external.open({ url })),
    onError: (error: unknown) => {
      reportFailure(error, 'The link could not be opened')
    }
  })
)
