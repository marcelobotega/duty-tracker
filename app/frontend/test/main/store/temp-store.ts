import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openStore, type Store } from '../../../src/main/store'

/**
 * A throwaway directory holding one `duty-tracker.db`, so the tests exercise the real file the app
 * opens rather than an in-memory database: WAL, the backup copy and the "does it survive a reopen"
 * questions only exist for a file.
 */
export class TempStore {
  readonly file: string

  readonly #directory: string

  #store: Store | undefined

  constructor() {
    this.#directory = mkdtempSync(join(tmpdir(), 'duty-tracker-store-'))
    this.file = join(this.#directory, 'duty-tracker.db')
  }

  /** Opens the file the way the app does, migrations and all. */
  open(): Store {
    this.#store = openStore({ file: this.file })

    return this.#store
  }

  close(): void {
    this.#store?.close()
    this.#store = undefined
  }

  dispose(): void {
    this.close()
    rmSync(this.#directory, { recursive: true, force: true })
  }
}
