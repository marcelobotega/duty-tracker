#!/usr/bin/env node
// Converts Vitest's JSON reporter output into SonarQube's generic test execution format and
// rewrites the Jest/V8 lcov source paths relative to the app root so SonarCloud can match them to
// the widened `frontend/` source tree.
//
// SonarJS only understands `sonar.javascript.lcov.reportPaths` for coverage: it has no JUnit or
// test-execution property of its own. The language-agnostic `sonar.testExecutionReportPaths` is the
// only route that imports test counts and statuses for JavaScript/TypeScript.
//
// Format: https://docs.sonarsource.com/sonarqube-server/analyzing-source-code/test-coverage/generic-test-data/
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const appRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const projectRoot = join(appRoot, 'frontend')
const input = join(projectRoot, 'coverage/test-results.json')
const output = join(projectRoot, 'coverage/sonar-test-execution.xml')

// Attribute values are double-quoted, so a single quote needs no escaping.
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }
const escapeXml = value => String(value).replace(/[&<>"]/g, char => ESCAPES[char])

const FAILED = new Set(['failed'])
const NOT_RUN = new Set(['skipped', 'pending', 'todo', 'disabled'])

function statusElement(status) {
  if (FAILED.has(status)) return '<failure/>'
  if (NOT_RUN.has(status)) return '<skipped/>'
  return ''
}

function posixPath(path) {
  return path.split(sep).join('/')
}

const report = JSON.parse(await readFile(input, 'utf8'))
const lines = ['<?xml version="1.0" encoding="UTF-8"?>', '<testExecutions version="1">']
let total = 0

for (const file of report.testResults ?? []) {
  // Sonar wants the test file path relative to the analysis base; Vitest reports it absolute.
  const fromProject = isAbsolute(file.name) ? relative(projectRoot, file.name) : file.name
  const path = posixPath(join('frontend', fromProject))
  lines.push(`  <file path="${escapeXml(path)}">`)

  for (const assertion of file.assertionResults ?? []) {
    const name = assertion.fullName || assertion.title
    const duration = Math.max(0, Math.round(assertion.duration ?? 0))
    const child = statusElement(assertion.status)
    lines.push(`    <testCase name="${escapeXml(name)}" duration="${duration}">${child}</testCase>`)
    total += 1
  }

  lines.push('  </file>')
}

lines.push('</testExecutions>')
await writeFile(output, `${lines.join('\n')}\n`, 'utf8')
console.log(`sonar-test-execution: wrote ${total} test cases to ${relative(appRoot, output)}`)

const lcovPath = join(projectRoot, 'coverage/lcov.info')
if (existsSync(lcovPath)) {
  const lcov = await readFile(lcovPath, 'utf8')
  const rewritten = lcov
    .split('\n')
    .map((line) => {
      if (!line.startsWith('SF:')) return line
      const raw = line.slice(3)
      if (raw.startsWith('frontend/')) return line
      const normalized = isAbsolute(raw)
        ? posixPath(relative(appRoot, raw))
        : posixPath(join('frontend', raw.replace(/^\.\//, '')))
      return `SF:${normalized}`
    })
    .join('\n')
  await writeFile(lcovPath, rewritten, 'utf8')
  console.log(`sonar-test-execution: rewrote lcov source paths in ${relative(appRoot, lcovPath)}`)
}
