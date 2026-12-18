/**
 * The ed25519 key the app trusts (#507), as base64 SPKI DER. It is compiled into the binary rather
 * than read from disk: a key beside the bundle could be swapped with the bundle it is meant to
 * vouch for.
 *
 * The matching private key is not in this repository. `scripts/updater-keygen.mjs` writes a fresh
 * pair (public half here, private half outside the tree) and `scripts/sign-manifest.mjs` reads it
 * from `DUTY_TRACKER_SIGNING_KEY` when a release is published.
 */
export const UPDATE_PUBLIC_KEY = 'MCowBQYDK2VwAyEAbOyug9Ql1wEqFnMDGKhEmEWfE3GhevSn//8u4LhnZEU='
