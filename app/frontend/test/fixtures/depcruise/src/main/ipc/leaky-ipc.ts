import { DatabaseSync } from 'node:sqlite'
import { ipcMain } from 'electron'

export const leaked = [DatabaseSync, ipcMain]
