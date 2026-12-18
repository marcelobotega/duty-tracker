// @ts-check
import js from '@eslint/js'
import { defineConfig, globalIgnores } from 'eslint/config'
import pluginVue from 'eslint-plugin-vue'
import pluginVitest from '@vitest/eslint-plugin'
import globals from 'globals'
import tseslint from 'typescript-eslint'

// Bare builtin specifiers: `node:` is covered by a prefix pattern, these are the rest of Node's list.
const NODE_BUILTINS = [
  'assert',
  'async_hooks',
  'buffer',
  'child_process',
  'cluster',
  'console',
  'constants',
  'crypto',
  'dgram',
  'diagnostics_channel',
  'dns',
  'domain',
  'events',
  'fs',
  'http',
  'http2',
  'https',
  'inspector',
  'module',
  'net',
  'os',
  'path',
  'perf_hooks',
  'process',
  'punycode',
  'querystring',
  'readline',
  'repl',
  'sqlite',
  'stream',
  'string_decoder',
  'sys',
  'timers',
  'tls',
  'trace_events',
  'tty',
  'url',
  'util',
  'v8',
  'vm',
  'wasi',
  'worker_threads',
  'zlib'
]

// One pattern for the specifiers a component may not import at all, static or dynamic. `\/` is an
// escaped slash: this string becomes the body of an esquery regex (`[value=/.../]`).
const RESTRICTED_MODULE_PATTERN = `^(node:|electron($|\\/)|(${[...NODE_BUILTINS].join('|')})($|\\/))`

// The renderer's two reaches it may not make directly: Node and Electron sit behind a named IPC
// operation (#487). The pattern list is shared so the icon vocabulary's exception keeps the same
// block on both sides.
const RENDERER_IMPORT_RULES = [
  {
    group: ['node:*', ...NODE_BUILTINS, ...NODE_BUILTINS.map((name) => `${name}/*`)],
    message:
      'The renderer has no Node.js: filesystem, process and network work belongs to the main process behind an IPC operation (#487).'
  },
  {
    group: ['electron', 'electron/*'],
    message:
      'The sandboxed renderer reaches the main process through a named IPC operation (#487), never Electron directly.'
  }
]

// Reading the clock is `src/main/domain/clock.ts`'s job (#488): a `new Date()` in a use case is a
// time a test cannot freeze, and a wall-clock value the machine's zone can shift. Tests are exempt
// because a fixed instant is exactly what they need to build.
const CLOCK_SYNTAX = [
  {
    selector: "NewExpression[callee.name='Date']",
    message:
      'Read the time through the injected Clock (src/main/domain/clock.ts), never `new Date()` (#488).'
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message:
      'Read the time through the injected Clock (src/main/domain/clock.ts), never `Date.now()` (#488).'
  }
]

export default defineConfig([
  // `test/fixtures` is deliberately wrong code: dependency-cruiser is what judges it.
  globalIgnores(['out/**', 'dist/**', 'coverage/**', 'test/fixtures/**', 'playwright-report/**', 'test-results/**']),
  js.configs.recommended,
  tseslint.configs.recommended,
  pluginVue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      parserOptions: {
        parser: tseslint.parser,
        extraFileExtensions: ['.vue'],
        sourceType: 'module'
      }
    }
  },
  {
    files: [
      'src/main/**/*.ts',
      'src/preload/**/*.ts',
      'scripts/**/*.mjs',
      '*.config.mts?',
      'playwright.config.ts',
      'e2e/**/*.ts',
      '.dependency-cruiser.cjs',
      'test/main/**/*.ts'
    ],
    languageOptions: {
      globals: globals.node
    }
  },
  {
    // The rendering side of the rule, which the renderer block below re-lists next to its own
    // expression; `ignores` keeps the port itself, the one legitimate reader.
    files: ['src/**/*.ts', 'src/**/*.vue'],
    ignores: ['src/main/domain/clock.ts'],
    rules: {
      'no-restricted-syntax': ['error', ...CLOCK_SYNTAX]
    }
  },
  {
    files: ['src/**/*.{ts,vue}', 'test/renderer/**/*.{ts,vue}', 'test/browser/**/*.{ts,vue}'],
    ignores: ['src/main/**', 'src/preload/**'],
    languageOptions: {
      globals: globals.browser
    },
    rules: {
      // The renderer is sandboxed and its program declares no Node typings (`types: []` in
      // tsconfig.web.json, and no dependency's types pull them in, so `import fs` fails to
      // typecheck). This rule is the second guard: it also catches the import that never reaches
      // the program.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            ...RENDERER_IMPORT_RULES,
            {
              // A glyph is a concept in `src/icons.ts`, reached through `AppIcon`; an
              // import anywhere else is a glyph with no concept and a set that ships either way.
              group: ['@lucide/vue'],
              message:
                'Draw an icon through AppIcon: a glyph is named only in src/icons.ts, because the vocabulary is what makes it a concept (#600).'
            }
          ]
        }
      ],
      // `no-restricted-imports` only inspects static imports; `await import('node:fs')` is the same
      // reach into Node, so it is banned by the expression that evaluates to a module name.
      'no-restricted-syntax': [
        'error',
        ...CLOCK_SYNTAX,
        {
          selector: `ImportExpression > Literal[value=/${RESTRICTED_MODULE_PATTERN}/]`,
          message:
            'Dynamic imports of Node and Electron are as blocked as static ones: the renderer reaches the main process through a named IPC operation (#487).'
        },
        {
          selector: "ImportExpression > Literal[value='@lucide/vue']",
          message:
            'A dynamic import of @lucide/vue bundles the set as surely as a namespace import: the vocabulary is the only way in (#600).'
        }
      ]
    }
  },
  {
    // A suite's assertions are read by a person after a failure, so the sharper matcher wins.
    // Sonar's S5906 caught `expect(x.length).toBe(n)` in a pull request after the push, because
    // this rule was not in the lane that runs before it (`pnpm lint`). The rule is mechanical, so
    // it lives here rather than in CODING_STANDARDS.md.
    files: ['test/renderer/**/*.{ts,vue}', 'test/browser/**/*.{ts,vue}', 'test/main/**/*.ts'],
    plugins: { vitest: pluginVitest },
    rules: {
      'vitest/prefer-to-have-length': 'error'
    }
  },
  {
    // The one file that names a glyph: it imports each concept's icon by name, and the map is what
    // makes the bundle exactly the concepts. Node and Electron stay banned here as everywhere else.
    files: ['src/icons.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: RENDERER_IMPORT_RULES }],
      'no-restricted-syntax': [
        'error',
        ...CLOCK_SYNTAX,
        {
          selector: `ImportExpression > Literal[value=/${RESTRICTED_MODULE_PATTERN}/]`,
          message:
            'Dynamic imports of Node and Electron are as blocked as static ones: the renderer reaches the main process through a named IPC operation (#487).'
        }
      ]
    }
  }
])
