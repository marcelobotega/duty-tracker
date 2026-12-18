#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Keeps the Wails build assets in step with app/frontend/package.json, the single version source
 * (#739).
 *
 *   node scripts/wails-sync-version.mjs  # rewrite config.yml and both Info.plist files
 *
 * Run by the `sync:version` task before every build; `wails3 package` copies the
 * Info.plist files after syncing, so no drift check is needed in CI.
 */
const appRoot = fileURLToPath(new URL('..', import.meta.url))
const version = JSON.parse(readFileSync(join(appRoot, 'frontend', 'package.json'), 'utf8')).version

function sync(path, update) {
  const absolute = join(appRoot, path)
  const before = readFileSync(absolute, 'utf8')
  const after = update(before)

  if (after === before) {
    return
  }

  writeFileSync(absolute, after)
  console.log(`updated ${path}`)
}

function replaceOnce(contents, pattern, replacement, label) {
  if (!pattern.test(contents)) {
    throw new Error(`${label}: expected version field was not found`)
  }
  return contents.replace(pattern, replacement)
}

function updatePlist(contents) {
  return replaceOnce(
    replaceOnce(
      contents,
      /(<key>CFBundleVersion<\/key>\s*<string>)[^<]*(<\/string>)/,
      `$1${version}$2`,
      'CFBundleVersion'
    ),
    /(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*(<\/string>)/,
    `$1${version}$2`,
    'CFBundleShortVersionString'
  )
}

function updateConfig(contents) {
  const pattern = /^( {2}version: )(["']?)([^"'\s#]+)(["']?)(\s*(?:#.*)?)$/m
  if (!pattern.test(contents)) {
    throw new Error('build/config.yml: info.version was not found')
  }
  return contents.replace(pattern, (_match, prefix, open, _value, close, suffix) => {
    const quote = open || close || '"'
    return `${prefix}${quote}${version}${quote}${suffix}`
  })
}

sync('build/config.yml', updateConfig)
sync('build/darwin/Info.plist', updatePlist)
sync('build/darwin/Info.dev.plist', updatePlist)
