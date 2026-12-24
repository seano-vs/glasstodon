import assert from 'node:assert/strict'
import { test } from 'node:test'
import { JSDOM } from 'jsdom'
import { age, body, htmlToText, isHidden, screens, warning, type Status } from './post.ts'

globalThis.DOMParser = new JSDOM().window.DOMParser

const status = (over: Partial<Status> = {}): Status => ({
  id: '1', created_at: '2026-01-01T00:00:00Z', account: { acct: 'a', display_name: 'A' },
  content: '<p>hi</p>', spoiler_text: '', media_attachments: [], poll: null,
  favourites_count: 0, reblogs_count: 0, reblog: null, ...over,
})
const filter = (filter_action: string, context = ['home']) => ({ filter: { title: 'spoilers', context, filter_action } })

test('html becomes plain text', () => {
  assert.equal(htmlToText('<p>a &amp; b<br>c</p><p>d</p>'), 'a & b\nc\n\nd')
  assert.equal(
    htmlToText('<a href="x"><span class="invisible">https://</span><span class="ellipsis">nyc.gov/lo</span><span class="invisible">ng</span></a>'),
    'nyc.gov/lo…',
  )
  assert.equal(htmlToText('<ul><li>a</li><li>b</li></ul>'), '- a\n- b')
})

test('body uses the boosted post, with poll options and alt text', () => {
  const reblog = status({
    content: '<p>orig</p>', poll: { options: [{ title: 'yes' }] },
    media_attachments: [{ type: 'image', description: 'a cat' }, { type: 'video', description: null }],
  })
  assert.equal(body(status({ content: '', reblog })), 'orig\n○ yes\n[image] a cat\n[video] no description')
})

test('screens lose nothing and respect the byte limit', () => {
  for (const text of ['', 'short', 'word '.repeat(500), '漢'.repeat(1000), 'x'.repeat(2500), 'é 🗽\n'.repeat(400)]) {
    const out = screens(text)
    assert.equal(out.join(''), text)
    for (const s of out) assert.ok(new TextEncoder().encode(s).length <= 999)
  }
  assert.deepEqual(screens('aaa bbb', 5), ['aaa ', 'bbb'])
})

test('filters and content warnings', () => {
  assert.ok(isHidden(status({ filtered: [filter('hide')] })))
  assert.ok(!isHidden(status({ filtered: [filter('hide', ['public'])] })))
  assert.equal(warning(status({ filtered: [filter('warn')] })), 'Filtered: spoilers')
  assert.equal(warning(status({ reblog: status({ spoiler_text: 'food' }) })), 'food')
  assert.equal(warning(status()), '')
})

test('age', () => {
  const at = (m: number) => age('2026-01-01T00:00:00Z', Date.parse('2026-01-01T00:00:00Z') + m * 60_000)
  assert.deepEqual([-5, 59, 60, 1440].map(at), ['0m', '59m', '1h', '1d'])
})
