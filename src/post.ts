export interface Status {
  id: string
  created_at: string
  account: { acct: string; display_name: string }
  content: string
  spoiler_text: string
  media_attachments: { type: string; description: string | null }[]
  poll: { options: { title: string }[] } | null
  favourited?: boolean
  reblogged?: boolean
  favourites_count: number
  reblogs_count: number
  reblog: Status | null
  filtered?: { filter: { title: string; context: string[]; filter_action: string } }[]
}

const homeFilters = (s: Status) => (s.filtered ?? []).filter((f) => f.filter.context.includes('home'))

/** The server returns posts matching a "hide" filter and leaves hiding them to the client. */
export const isHidden = (s: Status) => homeFilters(s).some((f) => f.filter.filter_action === 'hide')

/** Why the post is covered until pressed, or '' if it is not. */
export function warning(s: Status): string {
  const filters = homeFilters(s).map((f) => `Filtered: ${f.filter.title}`)
  return [(s.reblog ?? s).spoiler_text, ...filters].filter(Boolean).join('\n')
}

export function htmlToText(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  // Mastodon hides the scheme and tail of long links with these classes.
  doc.querySelectorAll('.invisible').forEach((e) => e.remove())
  doc.querySelectorAll('.ellipsis').forEach((e) => e.append('…'))
  doc.querySelectorAll('br').forEach((e) => e.replaceWith('\n'))
  doc.querySelectorAll('li').forEach((e) => e.prepend('- '))
  doc.querySelectorAll('li, pre, blockquote').forEach((e) => e.append('\n'))
  doc.querySelectorAll('p').forEach((e) => e.append('\n\n'))
  return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim()
}

export function body(s: Status): string {
  const p = s.reblog ?? s
  return [
    htmlToText(p.content),
    ...(p.poll?.options ?? []).map((o) => `○ ${o.title}`),
    ...p.media_attachments.map((m) => `[${m.type}] ${m.description ?? 'no description'}`),
  ].filter(Boolean).join('\n')
}

const byteLength = (s: string) => new TextEncoder().encode(s).length

/** Splits text to fit a glasses text container, which holds at most 999 UTF-8 bytes. */
export function screens(text: string, limit = 999): string[] {
  const out = ['']
  let bytes = 0
  for (const word of text.split(/(?<=\s)/)) {
    const size = byteLength(word)
    if (bytes + size > limit && size <= limit) {
      out.push('')
      bytes = 0
    }
    for (const char of word) {
      const n = byteLength(char)
      if (bytes + n > limit) {
        out.push('')
        bytes = 0
      }
      out[out.length - 1] += char
      bytes += n
    }
  }
  return out
}

export function age(iso: string, now = Date.now()): string {
  const m = Math.max(0, Math.floor((now - Date.parse(iso)) / 60_000))
  return m < 60 ? `${m}m` : m < 1440 ? `${Math.floor(m / 60)}h` : `${Math.floor(m / 1440)}d`
}
