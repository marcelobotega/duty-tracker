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
const RESTRICTED_MODULE_PATTERN = `^(node:|(${[...NODE_BUILTINS].join('|')})($|\\/))`

// The renderer reaches Go only through the bound operations, never Node or a direct transport. The
// pattern list is shared so the icon vocabulary's exception keeps the same block on both sides.
const RENDERER_IMPORT_RULES = [
  {
    regex: `^(node:|(${[...NODE_BUILTINS].join('|')})($|/))`,
    message:
      'The renderer has no Node.js: filesystem, process and network work belongs to Go behind a bound operation (#487).'
  }
]

// Reading the clock is Go's job (#488): a `new Date()` in the renderer is a time a test cannot
// freeze, and a wall-clock value the machine's zone can shift. Tests are exempt because a fixed
// instant is exactly what they need to build.
const CLOCK_SYNTAX = [
  {
    selector: "NewExpression[callee.name='Date']",
    message:
      'Read the time through the injected Clock in Go, never `new Date()` (#488).'
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message:
      'Read the time through the injected Clock in Go, never `Date.now()` (#488).'
  }
]

export default defineConfig([
  globalIgnores(['dist/**', 'bindings/**', 'coverage/**']),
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
    files: ['*.config.mts?', '.dependency-cruiser.cjs', 'eslint.config.mjs'],
    languageOptions: {
      globals: globals.node
    }
  },
  {
    // Source checks read the renderer's files as text; they run under Vitest on Node.
    files: ['test/renderer/source/**/*.ts'],
    languageOptions: {
      globals: globals.node
    }
  },
  {
    files: ['src/**/*.ts', 'src/**/*.vue'],
    rules: {
      'no-restricted-syntax': ['error', ...CLOCK_SYNTAX]
    }
  },
  {
    files: ['src/**/*.{ts,vue}', 'test/renderer/**/*.{ts,vue}', 'test/browser/**/*.{ts,vue}'],
    ignores: ['test/renderer/source/**'],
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
            'Dynamic imports of Node are as blocked as static ones: the renderer reaches Go through a bound operation (#487).'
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
    files: ['test/renderer/**/*.{ts,vue}', 'test/browser/**/*.{ts,vue}'],
    plugins: { vitest: pluginVitest },
    rules: {
      'vitest/prefer-to-have-length': 'error'
    }
  },
  {
    // The one file that names a glyph: it imports each concept's icon by name, and the map is what
    // makes the bundle exactly the concepts. Node stays banned here as everywhere else.
    files: ['src/icons.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: RENDERER_IMPORT_RULES }],
      'no-restricted-syntax': [
        'error',
        ...CLOCK_SYNTAX,
        {
          selector: `ImportExpression > Literal[value=/${RESTRICTED_MODULE_PATTERN}/]`,
          message:
            'Dynamic imports of Node are as blocked as static ones: the renderer reaches Go through a bound operation (#487).'
        }
      ]
    }
  }
])
