const MAX_STEPS = 5
const MAX_LINK = 2000

/** Only Google Maps itself is ever asked, whatever a link or a redirect says. */
function allowed(text) {
  let url
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
  const host = url.hostname
  if (host === 'maps.app.goo.gl') return url
  if (host === 'goo.gl') return url.pathname.startsWith('/maps') ? url : null
  return /^((www|maps|consent)\.)?google\.(com|[a-z]{2}|com?\.[a-z]{2})$/.test(host) ? url : null
}

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)'
const PAIR = `${NUM}\\s*,\\s*\\+?${NUM}`
/** The same order as in the app: a place's own pin first, the middle of the open map last. */
const PATTERNS = [
  new RegExp(`!3d${NUM}!4d${NUM}`, 'g'),
  new RegExp(`[?&](?:q|query|ll|destination|daddr|center)=(?:loc:)?${PAIR}`, 'g'),
  new RegExp(`/(?:search|place|dir/)/?${PAIR}`, 'g'),
  new RegExp(`@${PAIR}`, 'g'),
]

const decode = (text) => {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

export function placeInLink(href) {
  // Twice: a consent page carries the real link inside its own.
  const text = decode(decode(href))
  for (const pattern of PATTERNS) {
    const found = [...text.matchAll(pattern)].pop()
    if (!found) continue
    const [lat, lng] = [Number(found[1]), Number(found[2])]
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0)) return { lat, lng }
  }
  return null
}

/** What a link calls the place, for the phone to look up when the link has no position. */
export function nameInLink(href) {
  const inner = decode(href)
  const found = inner.match(/\/maps\/(?:place|search)\/([^/?]+)/) ?? inner.match(/[?&]q=([^&]+)/)
  const name = found ? decode(found[1]).replace(/\+/g, ' ').trim() : ''
  return /[^\d\s.,+-]/.test(name) ? name.slice(0, 200) : ''
}

/**
 * Follows a shortened Google Maps link to the place in it. Only the addresses are read, never the pages.
 * `get` is replaced in tests.
 */
export async function readMapLink(link, get = fetch) {
  const unknown = { status: 422, error: 'This link does not tell the place. Please move the pin on the map instead.' }
  let url = typeof link === 'string' && link.length <= MAX_LINK ? allowed(link.trim()) : null
  if (!url) return { status: 400, error: 'This is not a Google Maps link.' }
  let name = ''
  for (let step = 0; step < MAX_STEPS; step++) {
    const place = placeInLink(url.href)
    if (place) return { place }
    name = nameInLink(url.href) || name
    let next
    try {
      const res = await get(url.href, {
        redirect: 'manual',
        headers: { 'User-Agent': 'PrayNow/1.0 (mosque finder)' },
        signal: AbortSignal.timeout(8000),
      })
      next = res.headers.get('location')
      await res.body?.cancel()
    } catch {
      return name ? { name } : { status: 502, error: 'The link could not be opened. Please move the pin on the map instead.' }
    }
    if (!next) break
    let target
    try {
      target = new URL(next, url).href
    } catch {
      break
    }
    url = allowed(target)
    if (!url) break
  }
  return name ? { name } : unknown
}
