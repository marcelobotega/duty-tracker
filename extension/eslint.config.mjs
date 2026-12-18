import js from '@eslint/js'
import globals from 'globals'

export default [
  {
    // `e2e/` runs through OpenCode's `browse` tool against a live MyHR tab and is not exercised by
    // this zero-install lint; keeping it out avoids inventing globals for that harness.
    ignores: ['coverage/**', 'node_modules/**', 'e2e/**']
  },
  js.configs.recommended,
  {
    files: ['*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      // CommonJS names are only referenced behind `typeof module`, in the test-only export block.
      globals: { ...globals.browser, ...globals.commonjs, chrome: 'readonly' }
    }
  },
  {
    files: ['test/**/*.mjs'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node, ...globals.browser }
    }
  }
]
