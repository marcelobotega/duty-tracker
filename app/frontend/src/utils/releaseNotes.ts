// Escape first so a compromised manifest cannot inject markup; anything outside this subset
// falls through as literal text.
const FENCE = '```'
const BULLET = /^[-*]\s+(\S.*)$/
const NUMBERED = /^\d+\.\s+(\S.*)$/

interface Block {
  html: string
  next: number
}

export function renderReleaseNotes(source: string): string {
  if (source.trim() === '') {
    return ''
  }

  const lines = escapeHtml(source).split(/\r?\n/)
  const out: string[] = []
  let index = 0

  while (index < lines.length) {
    const block = readBlock(lines, index)
    if (block === null) {
      index += 1
      continue
    }
    out.push(block.html)
    index = block.next
  }

  return out.join('\n')
}

function at(lines: string[], index: number): string {
  return lines[index] ?? ''
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function inline(value: string): string {
  const held: string[] = []
  const hold = (html: string): string => {
    held.push(html)

    return `\uE000${held.length - 1}\uE000`
  }

  let result = value.replace(/`([^`]+)`/g, (_, code: string) => hold(`<code>${code}</code>`))
  // The target is captured whole and only http(s) becomes a link, so a scheme like
  // javascript: stays literal text.
  result = result.replace(/\[([^\][]+)\]\(([^)\s]+)\)/g, (match, label: string, href: string) =>
    /^https?:/.test(href) ? hold(`<a href="${href}" rel="noopener noreferrer">${label}</a>`) : match
  )
  result = result
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>')

  return result.replace(/\uE000(\d+)\uE000/g, (_, index: string) => held[Number(index)] ?? '')
}

function readBlock(lines: string[], start: number): Block | null {
  return (
    readFence(lines, start) ??
    readHeading(lines, start) ??
    readTable(lines, start) ??
    readList(lines, start) ??
    readParagraph(lines, start)
  )
}

function readFence(lines: string[], start: number): Block | null {
  if (!at(lines, start).startsWith(FENCE)) {
    return null
  }

  const block: string[] = []
  let index = start + 1
  while (index < lines.length && !at(lines, index).startsWith(FENCE)) {
    block.push(at(lines, index))
    index += 1
  }

  return { html: `<pre><code>${block.join('\n')}</code></pre>`, next: index + 1 }
}

function readHeading(lines: string[], start: number): Block | null {
  const heading = /^(#{1,3})\s+(\S.*)$/.exec(at(lines, start))
  if (heading === null) {
    return null
  }

  const level = (heading[1] ?? '').length

  return { html: `<h${level}>${inline(heading[2] ?? '')}</h${level}>`, next: start + 1 }
}

function readTable(lines: string[], start: number): Block | null {
  const line = at(lines, start)
  if (!/^\|.*\|$/.test(line) || !/^\|[\s:|-]+\|$/.test(at(lines, start + 1))) {
    return null
  }

  const rows: string[] = [line]
  let index = start + 2
  while (index < lines.length && /^\|.*\|$/.test(at(lines, index))) {
    rows.push(at(lines, index))
    index += 1
  }

  return { html: `<table>${rows.map((row, index) => rowHtml(row, index)).join('')}</table>`, next: index }
}

function rowHtml(row: string, index: number): string {
  const tag = index === 0 ? 'th' : 'td'
  const cells = row
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => `<${tag}>${inline(cell.trim())}</${tag}>`)

  return `<tr>${cells.join('')}</tr>`
}

function readList(lines: string[], start: number): Block | null {
  const line = at(lines, start)
  const ordered = NUMBERED.test(line)
  if (!ordered && !BULLET.test(line)) {
    return null
  }

  const pattern = ordered ? NUMBERED : BULLET
  const items: string[] = []
  let index = start
  while (index < lines.length && pattern.test(at(lines, index))) {
    items.push(`<li>${inline(pattern.exec(at(lines, index))?.[1] ?? '')}</li>`)
    index += 1
  }

  const tag = ordered ? 'ol' : 'ul'

  return { html: `<${tag}>${items.join('')}</${tag}>`, next: index }
}

function readParagraph(lines: string[], start: number): Block | null {
  if (at(lines, start).trim() === '') {
    return null
  }

  const paragraph: string[] = [at(lines, start)]
  let index = start + 1
  while (index < lines.length && continuesParagraph(at(lines, index))) {
    paragraph.push(at(lines, index))
    index += 1
  }

  return { html: `<p>${inline(paragraph.join(' '))}</p>`, next: index }
}

function continuesParagraph(line: string): boolean {
  return (
    line.trim() !== '' &&
    !/^[-*]\s/.test(line) &&
    !/^\d+\.\s/.test(line) &&
    !/^\|.*\|$/.test(line) &&
    !/^#{1,3}\s/.test(line) &&
    !line.startsWith(FENCE)
  )
}
