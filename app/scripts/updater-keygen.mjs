#!/usr/bin/env node
import { generateKeyPairSync } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArguments } from './lib/parse-arguments.mjs'

/**
 * Creates the ed25519 pair the updater's trust anchor comes from (#507).
 *
 * The public half is written into the source tree, because it ships compiled into the binary. The
 * private half is never part of the repository: it goes to `.secrets/` (git-ignored) or wherever
 * `--private` points, and lives on as the `DUTY_TRACKER_SIGNING_KEY` release secret. Losing it means
 * the next release has to ship a new trust anchor — the old one will not vouch for it.
 *
 *   node scripts/updater-keygen.mjs
 *
 * It never overwrites an existing key: writing the private half again would not only replace the
 * release secret but also invalidate every manifest the old key signed, and a public-key file that
 * is already in the source tree means a pair has been generated before. Rotating on purpose means
 * removing the old pair (or pointing `--private`/`--public` at new paths) first.
 */
const appRoot = resolve(fileURLToPath(new URL('..', import.meta.url)))
const args = parseArguments(process.argv.slice(2))
const privatePath = resolve(appRoot, args.private ?? '.secrets/updater-signing-key.pem')
const publicPath = resolve(appRoot, args.public ?? 'frontend/src/main/updater/public-key.ts')

for (const path of [privatePath, publicPath]) {
  if (existsSync(path)) {
    throw new Error(
      `refusing to overwrite ${path}: a signing pair already exists. Remove it deliberately to rotate the updater key.`
    )
  }
}

const { publicKey, privateKey } = generateKeyPairSync('ed25519')
const publicBase64 = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
const privatePem = privateKey.export({ format: 'pem', type: 'pkcs8' })

mkdirSync(dirname(privatePath), { recursive: true })
writeExclusive(privatePath, privatePem, 0o600)
writeExclusive(
  publicPath,
  `/**
 * The ed25519 key the app trusts (#507), as base64 SPKI DER. It is compiled into the binary rather
 * than read from disk: a key beside the bundle could be swapped with the bundle it is meant to
 * vouch for.
 *
 * The matching private key is not in this repository. \`scripts/updater-keygen.mjs\` writes a fresh
 * pair (public half here, private half outside the tree) and \`scripts/sign-manifest.mjs\` reads it
 * from \`DUTY_TRACKER_SIGNING_KEY\` when a release is published.
 */
export const UPDATE_PUBLIC_KEY = '${publicBase64}'
`,
  0o644
)

function writeExclusive(path, contents, mode) {
  try {
    // `wx` creates only when the path does not exist; a race with another run fails rather than
    // truncating a key that is already trusted.
    writeFileSync(path, contents, { mode, flag: 'wx' })
  } catch (error) {
    if (error.code === 'EEXIST') {
      throw new Error(
        `refusing to overwrite ${path}: a signing pair already exists. Remove it deliberately to rotate the updater key.`,
        { cause: error }
      )
    }

    throw error
  }
}

console.log(`private key: ${privatePath} (keep it out of the repository)`)
console.log(`public key:  ${publicPath}`)
console.log(`public key:  ${publicBase64}`)
console.log('')
console.log('Add the private key as the DUTY_TRACKER_SIGNING_KEY repository secret before releasing.')
