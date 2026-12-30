import { useEffect, useSyncExternalStore } from 'react'
import { fetchRoadDistances, type RoadDistances } from '@/src/services/api'
import { haversineKm } from '@/src/utils/geo'

type Place = { lat: number; lng: number }

/** A new answer is asked for after moving this far; until it comes, the last one is used this far from its place. */
const ASK_AFTER_KM = 0.04
const USE_WITHIN_KM = 0.3
/** While the server is still fetching the roads of an area, and after a failure. */
const RETRY_MS = 20_000
const MAX_TRIES = 8

let answer: { from: Place; distances: RoadDistances } | null = null
let wanted: Place | null = null
let busy = false
let tries = 0
let timer: ReturnType<typeof setTimeout> | null = null
const listeners = new Set<() => void>()

const apart = (a: Place, b: Place) => haversineKm(a.lat, a.lng, b.lat, b.lng)

async function load() {
  if (busy || !wanted) return
  const from = wanted
  busy = true
  if (timer) clearTimeout(timer)
  timer = null
  let done = false
  try {
    const { ready, distances } = await fetchRoadDistances(from.lat, from.lng)
    if (ready) {
      done = true
      answer = { from, distances }
      listeners.forEach((fn) => fn())
    }
  } catch {
    // Asked again below. Until then the distances are estimates.
  }
  busy = false
  if (wanted && apart(wanted, from) >= ASK_AFTER_KM) {
    tries = 0
    void load()
  } else if (!done && ++tries < MAX_TRIES) timer = setTimeout(() => void load(), RETRY_MS)
}

function ask(place: Place) {
  if (wanted && apart(wanted, place) < ASK_AFTER_KM) {
    // Given up earlier, perhaps without internet: try again when a page opens.
    if (!busy && !timer && !(answer && apart(answer.from, place) < ASK_AFTER_KM)) {
      tries = 0
      void load()
    }
    return
  }
  wanted = place
  tries = 0
  void load()
}

const subscribe = (fn: () => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
const snapshot = () => answer

/** Metres by road from this place to the mosques around it. Null until the server has answered for it. */
export function useRoadDistances(lat: number, lng: number): RoadDistances | null {
  const known = useSyncExternalStore(subscribe, snapshot, snapshot)
  useEffect(() => ask({ lat, lng }), [lat, lng])
  return known && apart(known.from, { lat, lng }) <= USE_WITHIN_KM ? known.distances : null
}
