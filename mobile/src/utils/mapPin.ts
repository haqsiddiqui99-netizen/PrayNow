/** Web Mercator, as the OpenStreetMap pictures use it: 256 points a picture, 2^zoom pictures around the world. */
export const TILE_SIZE = 256
export const MIN_ZOOM = 5
export const MAX_ZOOM = 19
const MAX_LAT = 85.05

export type Place = { lat: number; lng: number }
export type Point = { x: number; y: number }

export function toPoint({ lat, lng }: Place, zoom: number): Point {
  const world = TILE_SIZE * 2 ** zoom
  const sin = Math.sin((Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180)
  return { x: ((lng + 180) / 360) * world, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * world }
}

export function toPlace({ x, y }: Point, zoom: number): Place {
  const world = TILE_SIZE * 2 ** zoom
  const turn = Math.PI * (1 - (2 * y) / world)
  return { lat: (Math.atan(Math.sinh(turn)) * 180) / Math.PI, lng: (x / world) * 360 - 180 }
}

/** The pictures that cover a box of this size around a point, and a little more so a small move shows no gap. */
export function tilesAround(center: Point, zoom: number, width: number, height: number, extra = 96) {
  if (!width || !height) return []
  const last = 2 ** zoom - 1
  const index = (value: number) => Math.max(0, Math.min(last, Math.floor(value / TILE_SIZE)))
  const tiles: { x: number; y: number }[] = []
  for (let y = index(center.y - height / 2 - extra); y <= index(center.y + height / 2 + extra); y++) {
    for (let x = index(center.x - width / 2 - extra); x <= index(center.x + width / 2 + extra); x++) tiles.push({ x, y })
  }
  return tiles
}

/** Six decimals are about 10 cm. */
export const placeText = (value: number) => value.toFixed(6)

/** Typed numbers as a place; null when one is missing or cannot be right. */
export function typedPlace(latText: string, lngText: string): Place | null {
  if (!latText.trim() || !lngText.trim()) return null
  return checked(Number(latText), Number(lngText))
}

function checked(lat: number, lng: number): Place | null {
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0) ? { lat, lng } : null
}

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)'
const PAIR = `${NUM}\\s*,\\s*\\+?${NUM}`
/** The best first: a place's own pin, then what was searched for, and last only the middle of the map that was open. */
const IN_LINK = [
  new RegExp(`!3d${NUM}!4d${NUM}`, 'g'),
  new RegExp(`[?&](?:q|query|ll|destination|daddr|center)=(?:loc:)?${PAIR}`, 'g'),
  new RegExp(`/(?:search|place|dir/)/?${PAIR}`, 'g'),
  new RegExp(`@${PAIR}`, 'g'),
]

const linkIn = (text: string) => text.match(/https?:\/\/\S+/i)?.[0] ?? text.match(/\b(?:maps\.app\.goo\.gl|goo\.gl\/maps|(?:www\.|maps\.)?google\.[a-z.]{2,6}\/maps)\S*/i)?.[0]

/** Reads the place in a Google Maps link, or in "26.4765, 80.3013". Null when there is none in it. */
export function placeFromText(text: string): Place | null {
  let plain = text.trim()
  try {
    plain = decodeURIComponent(plain)
  } catch {
    // A lone % is not an encoded link.
  }
  const alone = plain.match(new RegExp(`^(?:geo:)?\\(?${PAIR}\\)?(?:\\?.*)?$`))
  if (alone) return checked(Number(alone[1]), Number(alone[2]))
  if (!linkIn(plain)) return null
  for (const pattern of IN_LINK) {
    // A link with several places ends with the one that was opened.
    const found = [...plain.matchAll(pattern)].pop()
    const place = found ? checked(Number(found[1]), Number(found[2])) : null
    if (place) return place
  }
  return null
}

/** A Google Maps link whose place only Google can tell, such as maps.app.goo.gl/… */
export function shortMapLink(text: string): string | null {
  const link = linkIn(text.trim())
  if (!link) return null
  const full = /^https?:/i.test(link) ? link : `https://${link}`
  return /^https?:\/\/(maps\.app\.goo\.gl|goo\.gl\/maps|(?:[a-z]+\.)?google\.[a-z.]{2,6}\/maps)/i.test(full) ? full.replace(/^http:/i, 'https:') : null
}
