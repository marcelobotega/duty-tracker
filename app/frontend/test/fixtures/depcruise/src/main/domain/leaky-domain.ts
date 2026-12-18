import { app } from 'electron'
import { openDatabase } from '../store/connection'
import { createMainWindow } from '../platform/window'

export const leaked = [app, openDatabase, createMainWindow]
