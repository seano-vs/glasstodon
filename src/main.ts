import {
  CreateStartUpPageContainer, MenuContainerProperty, MenuItemProperty, OsEventTypeList,
  RebuildPageContainer, TextContainerProperty, TextContainerUpgrade, waitForEvenAppBridge,
} from '@evenrealities/even_hub_sdk'
import app from '../app.json'
import { age, body, isHidden, screens, warning, type Status } from './post.ts'

// The Even app only lets us reach origins listed in app.json, so the server is set there.
const SERVER = app.permissions[0].whitelist[0]
const REDIRECT_URI = 'urn:ietf:wg:oauth:2.0:oob'
const SCOPES = 'read:statuses write:favourites write:statuses'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const bridge = await waitForEvenAppBridge()
let token = await bridge.getLocalStorage('token')

class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function api<T>(path: string, form?: Record<string, string>): Promise<T> {
  const sentToken = token
  const res = await fetch(SERVER + path, {
    method: form ? 'POST' : 'GET',
    body: form && new URLSearchParams(form),
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(15_000),
  })
  const json = await res.json().catch(() => ({}))
  if (token !== sentToken) throw new Error('Signed out')
  if (!res.ok) throw new HttpError(res.status, json.error_description ?? json.error ?? `HTTP ${res.status}`)
  return json
}

// --- Glasses ---

let posts: Status[] = []
let cursor = '' // id of the oldest post fetched, including hidden ones
let post = 0
let screen = 0
let revealed = false
let pageCreated = false

async function draw(header: string, content: string, footer: string) {
  const text = (containerID: number, containerName: string, yPosition: number, height: number, content: string, textColor: number) =>
    new TextContainerProperty({
      containerID, containerName, yPosition, height, content, textColor,
      xPosition: 0, width: 576, paddingLength: 4, isEventCapture: containerName === 'body' ? 1 : 0,
    })
  const page = {
    containerTotalNum: 3,
    textObject: [
      text(1, 'header', 0, 36, header, 2),
      text(2, 'body', 36, 216, content, 4),
      text(3, 'footer', 252, 36, footer, 2),
    ],
    menuObject: new MenuContainerProperty({
      menuItems: ['Favourite on/off', 'Boost on/off', 'Refresh'].map(
        (itemName, i) => new MenuItemProperty({ itemName, itemID: i + 1 }),
      ),
    }),
  }
  // Creating fails if the phone page reloaded while the glasses kept the old one, so rebuild then too.
  const created = !pageCreated && (await bridge.createStartUpPageContainer(new CreateStartUpPageContainer(page))) === 0
  pageCreated = true
  if (!created && !(await bridge.rebuildPageContainer(new RebuildPageContainer(page)))) {
    console.error('Could not draw the glasses page')
  }
}

const note = (content: string) =>
  bridge.textContainerUpgrade(new TextContainerUpgrade({ containerID: 3, containerName: 'footer', content }))

function counts(): string {
  const p = posts[post].reblog ?? posts[post]
  return [
    `${p.favourited ? '★' : '☆'} ${p.favourites_count}`,
    `${p.reblogged ? '▲' : '△'} ${p.reblogs_count}`,
    posts[post].reblog && `boosted by @${posts[post].account.acct}`,
  ].filter(Boolean).join('   ')
}

function currentScreens(): string[] {
  const cover = !revealed && warning(posts[post])
  return screens(cover ? `${cover}\n\nPress to show` : body(posts[post]))
}

async function show() {
  if (!token) return draw('Glasstodon', 'Open Glasstodon in the Even app on your phone to sign in.', '')
  if (!posts.length) return draw('Glasstodon', 'No posts here yet. Swipe up to refresh.', '')
  const p = posts[post].reblog ?? posts[post]
  const pages = currentScreens()
  const part = pages.length > 1 ? `${screen + 1}/${pages.length} · ` : ''
  await draw(`${part}${age(p.created_at)} · ${p.account.display_name || p.account.acct} @${p.account.acct}`.slice(0, 200), pages[screen], counts())
}

async function goTo(index: number) {
  post = index
  screen = 0
  revealed = false
  await show()
}

async function load(older: boolean) {
  if (!token) return show()
  await note('Loading…')
  const page = await api<Status[]>(`/api/v1/timelines/home?limit=20${older && cursor ? `&max_id=${cursor}` : ''}`)
  if (older && !page.length) return void (await note('No older posts'))
  if (page.length) cursor = page.at(-1)!.id
  const visible = page.filter((s) => !isHidden(s))
  if (older && posts.length) {
    posts.push(...visible)
    await goTo(Math.min(post + 1, posts.length - 1))
  } else {
    posts = visible
    await goTo(0)
  }
}

async function step(by: 1 | -1) {
  if (posts.length && currentScreens()[screen + by] !== undefined) {
    screen += by
    return show()
  }
  if (posts[post + by]) return goTo(post + by)
  await load(by === 1)
}

async function press() {
  if (!posts.length) return load(false)
  if (!revealed && warning(posts[post])) {
    revealed = true
    screen = 0
    return show()
  }
  await (posts[post + 1] ? goTo(post + 1) : load(true))
}

async function toggle(action: 'favourite' | 'reblog') {
  if (!posts.length) return
  const p = posts[post].reblog ?? posts[post]
  const on = action === 'favourite' ? p.favourited : p.reblogged
  await note('Sending…')
  const updated = await api<Status>(`/api/v1/statuses/${p.id}/${on ? 'un' : ''}${action}`, {})
  // Boosting returns the new boost, which wraps the post.
  Object.assign(p, updated.reblog ?? updated)
  await note(counts())
}

// One task at a time: a single swipe can fire several events, and requests must not interleave.
let busy = false
async function run(task: () => Promise<unknown>) {
  if (busy) return
  busy = true
  try {
    await task()
  } catch (e) {
    console.error(e)
    if (e instanceof HttpError && e.status === 401) await signedOut('Your sign-in expired. Please sign in again.')
    else await note(`Failed: ${(e as Error).message}`.slice(0, 80) + (posts.length ? '' : ' · Press to retry'))
  } finally {
    busy = false
  }
}

bridge.onEvenHubEvent((event) => {
  if (event.menuItemClickEvent) {
    const id = event.menuItemClickEvent.itemID
    if (id === 1) run(() => toggle('favourite'))
    if (id === 2) run(() => toggle('reblog'))
    if (id === 3) run(() => load(false))
  } else if (event.textEvent) {
    if (event.textEvent.eventType === OsEventTypeList.SCROLL_TOP_EVENT) run(() => step(-1))
    if (event.textEvent.eventType === OsEventTypeList.SCROLL_BOTTOM_EVENT) run(() => step(1))
  } else if (event.sysEvent) {
    // The host omits zero values, so a missing type is a click.
    const type = event.sysEvent.eventType ?? OsEventTypeList.CLICK_EVENT
    if (type === OsEventTypeList.CLICK_EVENT) run(press)
    if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) bridge.shutDownPageContainer(1)
  }
})

// --- Phone ---

function phone(message: string) {
  $('message').textContent = message
  $('signed-out').hidden = !!token
  $('signed-in').hidden = !token
}

async function save(key: string, value: string) {
  if (!(await bridge.setLocalStorage(key, value))) throw new Error('The Even app could not save your sign-in.')
}

async function signedOut(message: string) {
  token = ''
  posts = []
  cursor = ''
  phone(message)
  await show()
  await save('token', '')
}

const onPhone = (task: () => Promise<unknown>) => task().catch((e) => phone(`Failed: ${e.message}`))

$('start').onclick = () => onPhone(async () => {
  const client = await api<{ client_id: string; client_secret: string }>('/api/v1/apps', {
    client_name: 'Glasstodon', redirect_uris: REDIRECT_URI, scopes: SCOPES,
  })
  // Saved because the page may be closed while the browser is open.
  await save('client', JSON.stringify({ client_id: client.client_id, client_secret: client.client_secret }))
  const url = `${SERVER}/oauth/authorize?${new URLSearchParams({
    response_type: 'code', client_id: client.client_id, redirect_uri: REDIRECT_URI, scope: SCOPES,
  })}`
  $<HTMLInputElement>('link').value = url
  $<HTMLAnchorElement>('open').href = url
  $('link-box').hidden = false
})

$('link').onfocus = () => $<HTMLInputElement>('link').select()

$('code-form').onsubmit = (e) => {
  e.preventDefault()
  onPhone(async () => {
    const client = await bridge.getLocalStorage('client')
    if (!client) throw new Error('get a sign-in link first.')
    const input = $<HTMLInputElement>('code')
    const { access_token } = await api<{ access_token: string }>('/oauth/token', {
      ...JSON.parse(client), grant_type: 'authorization_code', redirect_uri: REDIRECT_URI, code: input.value.trim(),
    })
    await save('token', access_token)
    token = access_token
    input.value = ''
    phone(`Signed in to ${new URL(SERVER).host}.`)
    await run(() => load(false))
  })
}

$('sign-out').onclick = () => onPhone(async () => {
  const client = JSON.parse((await bridge.getLocalStorage('client')) || '{}')
  const revoked = await api('/oauth/revoke', { ...client, token }).then(() => true, () => false)
  await signedOut(revoked ? 'Signed out.' : `Signed out here, but ${new URL(SERVER).host} could not be told. Remove Glasstodon in its settings too.`)
})

phone(token ? `Signed in to ${new URL(SERVER).host}.` : `Sign in to ${new URL(SERVER).host}.`)
await run(async () => {
  await draw('Glasstodon', token ? 'Loading your timeline…' : '', '')
  await (token ? load(false) : show())
})
