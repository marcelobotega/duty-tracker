import { describe, expect, it } from 'vitest'
import { renderReleaseNotes } from '~/utils/releaseNotes'

describe('release notes markdown subset', () => {
  it('returns nothing for blank notes', () => {
    expect(renderReleaseNotes('   \n')).toBe('')
  })

  it('renders paragraphs, emphasis, code and links', () => {
    const html = renderReleaseNotes(
      'Fixed **one** *thing* with `code`.\n\nSee [the notes](https://example.com/notes).'
    )

    expect(html).toContain('<p>Fixed <strong>one</strong> <em>thing</em> with <code>code</code>.</p>')
    expect(html).toContain(
      '<a href="https://example.com/notes" rel="noopener noreferrer">the notes</a>'
    )
  })

  it('renders headings h1–h3, lists, fenced code and GFM tables, leaving h4 literal', () => {
    const html = renderReleaseNotes(
      '# Title\n\n### Small\n\n#### Deep heading\n\n- one\n- two\n\n1. first\n2. second\n\n```\nconst x = 1\n```\n\n| A | B |\n| --- | --- |\n| 1 | 2 |'
    )

    expect(html).toContain('<h1>Title</h1>')
    expect(html).toContain('<h3>Small</h3>')
    expect(html).toContain('#### Deep heading')
    expect(html).not.toContain('<h4>')
    expect(html).toContain('<ul><li>one</li><li>two</li></ul>')
    expect(html).toContain('<ol><li>first</li><li>second</li></ol>')
    expect(html).toContain('<pre><code>const x = 1</code></pre>')
    expect(html).toContain('<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>')
  })

  it('keeps asterisks inside code spans and link targets literal', () => {
    const html = renderReleaseNotes(
      'Use `*literal*` and see [the *stars*](https://example.com/*a*).'
    )

    expect(html).toContain('<code>*literal*</code>')
    expect(html).not.toContain('<code><em>')
    expect(html).toContain('<a href="https://example.com/*a*" rel="noopener noreferrer">the *stars*</a>')
    expect(html).not.toContain('<em>')
  })

  it('escapes raw html before any conversion so notes cannot inject markup', () => {
    const html = renderReleaseNotes('<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>')

    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
  })

  it('joins a wrapped paragraph and stops it at the next block', () => {
    const html = renderReleaseNotes('First line\nsecond line\n\n- item')

    expect(html).toContain('<p>First line second line</p>')
    expect(html).toContain('<ul><li>item</li></ul>')
  })

  it('leaves non-http markdown links and unknown syntax as literal text', () => {
    const html = renderReleaseNotes('[click](javascript:alert(1))\n\n> quote')

    expect(html).not.toContain('<a ')
    expect(html).toContain('[click](javascript:alert(1))')
    expect(html).toContain('&gt; quote')
  })
})
