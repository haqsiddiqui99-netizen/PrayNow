import { Worker } from 'node:worker_threads'
import { gzipSync } from 'node:zlib'
import { withClient } from '../db/pool.js'
import { packWays } from './roadGraph.js'

/**
 * Road distances from where someone is to the mosques around them. The roads come from OpenStreetMap, one map
 * square of about 4 km at a time, the first time somebody opens the app there. They are then kept in our database.
 * Only the square is asked for, never where a person is, and a person's place is not stored.
 */
const TILE = 0.04
const MAX_AGE_MS = 120 * 24 * 60 * 60 * 1000
const RETRY_MS = 2 * 60 * 1000
const PAUSE_MS = 1500
const MAX_TARGETS = 400
const SOURCES = (process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter,https://overpass.kumi.systems/api/interpreter').split(',')

const tileOf = (value) => Math.floor(value / TILE)

/** The square someone is in and the eight around it: at least 4 km in every direction. */
function squaresAround(lat, lng) {
  const [y, x] = [tileOf(lat), tileOf(lng)]
  const keys = []
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) keys.push(`${y + dy}:${x + dx}`)
  return { keys, south: (y - 1) * TILE, north: (y + 2) * TILE, west: (x - 1) * TILE, east: (x + 2) * TILE }
}

/** Nine places in a query. The local test database can't look up a list any other way. */
const NINE = Array.from({ length: 9 }, (_, i) => `$${i + 1}`).join(', ')

const waiting = new Set()
const failedAt = new Map()
let loading = false

async function download(key) {
  const [y, x] = key.split(':').map(Number)
  const box = [y * TILE, x * TILE, (y + 1) * TILE, (x + 1) * TILE].map((n) => n.toFixed(4)).join(',')
  const query = `[out:json][timeout:60];way["highway"](${box});out body geom qt;`
  let failure = null
  for (const url of SOURCES) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': 'PrayNow/1.0 (mosque finder)' },
        body: `data=${encodeURIComponent(query)}`,
        signal: AbortSignal.timeout(75_000),
      })
      if (!res.ok) throw new Error(`map server answered ${res.status}`)
      const data = await res.json()
      // A query that ran out of time still answers 200, with a remark and only part of the roads.
      if (data.remark && /error|timed out/i.test(data.remark)) throw new Error('map server ran out of time')
      return packWays(data.elements)
    } catch (err) {
      failure = err
    }
  }
  throw failure
}

/** One square after the other, with a pause: the map server is shared and free. */
async function loadSquares() {
  if (loading) return
  loading = true
  try {
    for (const key of waiting) {
      try {
        const data = gzipSync(JSON.stringify(await download(key))).toString('base64')
        await withClient((client) =>
          client.query(
            `INSERT INTO road_tiles (tile, data, fetched_at) VALUES ($1, $2, NOW())
             ON CONFLICT (tile) DO UPDATE SET data = EXCLUDED.data, fetched_at = NOW()`,
            [key, data],
          ),
        )
        failedAt.delete(key)
      } catch (err) {
        failedAt.set(key, Date.now())
        console.warn(`Roads for square ${key} not loaded:`, err instanceof Error ? err.cause?.code || err.message : err)
      }
      waiting.delete(key)
      if (waiting.size) await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
    }
  } finally {
    loading = false
  }
}

let worker = null
let nextId = 1
const jobs = new Map()

function ask(job) {
  if (!worker) {
    const mine = new Worker(new URL('./roadWorker.js', import.meta.url))
    worker = mine
    mine.unref()
    mine.on('message', (answer) => {
      jobs.get(answer.id)?.resolve(answer)
      jobs.delete(answer.id)
    })
    const stopped = (why) => {
      if (worker !== mine) return
      worker = null
      for (const { reject } of jobs.values()) reject(new Error(`Road worker stopped: ${why}`))
      jobs.clear()
    }
    mine.on('error', (err) => stopped(err.message))
    mine.on('exit', (code) => stopped(code))
  }
  return new Promise((resolve, reject) => {
    const id = nextId++
    jobs.set(id, { resolve, reject })
    worker.postMessage({ ...job, id })
  })
}

/**
 * Metres on foot and by car to every mosque around a place, by mosque id. `ready` is false while the roads of
 * this area are still being fetched: the app then asks again a little later.
 */
export async function distancesFrom(lat, lng) {
  const area = squaresAround(lat, lng)
  const { mosques, tiles } = await withClient(async (client) => {
    const { rows } = await client.query(
      `SELECT id, legacy_id, lat, lng FROM mosques
       WHERE is_active = TRUE AND lat >= $1 AND lat <= $2 AND lng >= $3 AND lng <= $4`,
      [area.south, area.north, area.west, area.east],
    )
    if (!rows.length) return { mosques: [], tiles: [] }
    const { rows: found } = await client.query(`SELECT tile, fetched_at FROM road_tiles WHERE tile IN (${NINE})`, area.keys)
    return { mosques: rows, tiles: found }
  })
  // No mosque around here, so no roads are fetched either.
  if (!mosques.length) return { ready: true, distances: {} }

  const have = new Map(tiles.map((row) => [row.tile, new Date(row.fetched_at).getTime()]))
  const missing = area.keys.filter((key) => !have.has(key))
  for (const key of area.keys) {
    const old = !have.has(key) || Date.now() - have.get(key) > MAX_AGE_MS
    if (old && Date.now() - (failedAt.get(key) ?? 0) > RETRY_MS) waiting.add(key)
  }
  if (waiting.size) void loadSquares()
  // With a square missing, a way could look longer than it is.
  if (missing.length) return { ready: false, distances: {} }

  const near = mosques
    .map((row) => ({ id: String(row.legacy_id || row.id), lat: Number(row.lat), lng: Number(row.lng) }))
    .sort((a, b) => Math.hypot(a.lat - lat, a.lng - lng) - Math.hypot(b.lat - lat, b.lng - lng))
    .slice(0, MAX_TARGETS)
  const job = {
    area: `${area.keys[4]}@${Math.max(...have.values())}`,
    origin: { lat, lng },
    targets: near.map((place) => ({ lat: place.lat, lng: place.lng })),
  }
  let answer = await ask(job)
  if (answer.needTiles) {
    const { rows } = await withClient((client) => client.query(`SELECT data FROM road_tiles WHERE tile IN (${NINE})`, area.keys))
    answer = await ask({ ...job, tiles: rows.map((row) => row.data) })
  }
  if (answer.error) throw new Error(answer.error)
  return { ready: true, distances: Object.fromEntries(near.map((place, i) => [place.id, answer.distances[i]])) }
}
