/** Shortest ways over OpenStreetMap roads: on foot, and by car or bike. No network and no database in here. */

const M_PER_DEG = 111_320
/** A place farther than this from any road is not joined to the map. */
const SNAP_M = 400
const CELL = 0.002
/** Nothing farther than this along the road is looked for. */
const LIMIT_M = 20_000

const NO_FOOT = new Set(['motorway', 'motorway_link'])
const CAR = new Set([
  'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link',
  'tertiary', 'tertiary_link', 'unclassified', 'residential', 'living_street', 'service', 'road', 'track',
])
const NOT_ROADS = new Set(['construction', 'proposed', 'raceway', 'abandoned', 'platform', 'elevator', 'corridor', 'bus_stop', 'rest_area', 'services', 'razed'])
const closed = (value) => value === 'no' || value === 'private'

/** Who may use a road. `car`: 0 nobody, 1 both ways, 2 only forward, 3 only backward. */
export function roadUse(tags = {}) {
  const kind = tags.highway
  if (!kind || NOT_ROADS.has(kind) || tags.area === 'yes') return { foot: 0, car: 0 }
  const shut = closed(tags.access)
  const foot = !NO_FOOT.has(kind) && !closed(tags.foot) && (!shut || (tags.foot && !closed(tags.foot))) ? 1 : 0
  const motor = tags.motorcar ?? tags.motor_vehicle ?? tags.vehicle
  if (!CAR.has(kind) || closed(motor) || (shut && !motor)) return { foot, car: 0 }
  const way = tags.oneway
  if (way === '-1' || way === 'reverse') return { foot, car: 3 }
  const oneway = ['yes', 'true', '1'].includes(way) || (way !== 'no' && (tags.junction === 'roundabout' || kind === 'motorway'))
  return { foot, car: oneway ? 2 : 1 }
}

/** The answer of the map server, made small: id, who may use it, node ids, and lat/lng pairs in millionths. */
export function packWays(elements = []) {
  const ways = []
  for (const way of elements) {
    if (way.type !== 'way' || !Array.isArray(way.nodes) || way.nodes.length !== way.geometry?.length) continue
    const { foot, car } = roadUse(way.tags)
    if (!foot && !car) continue
    if (way.geometry.some((p) => !p)) continue
    ways.push([way.id, foot, car, way.nodes, way.geometry.flatMap((p) => [Math.round(p.lat * 1e6), Math.round(p.lon * 1e6)])])
  }
  return ways
}

export const metres = (lat1, lng1, lat2, lng2) => {
  const x = (lng2 - lng1) * Math.cos(((lat1 + lat2) * Math.PI) / 360)
  return Math.hypot(x, lat2 - lat1) * M_PER_DEG
}
const cellOf = (value) => Math.floor(value / CELL)
const cellKey = (y, x) => y * 200_000 + x

export function buildGraph(tiles) {
  const index = new Map()
  const lat = []
  const lng = []
  const from = []
  const to = []
  const len = []
  const foot = []
  const car = []
  const seen = new Set()
  for (const ways of tiles) {
    for (const [id, f, c, nodes, points] of ways) {
      // A road that crosses into the next square comes with both.
      if (seen.has(id)) continue
      seen.add(id)
      let before = -1
      for (let i = 0; i < nodes.length; i++) {
        let at = index.get(nodes[i])
        if (at === undefined) {
          at = lat.length
          index.set(nodes[i], at)
          lat.push(points[2 * i] / 1e6)
          lng.push(points[2 * i + 1] / 1e6)
        }
        if (before >= 0 && before !== at) {
          from.push(before)
          to.push(at)
          len.push(metres(lat[before], lng[before], lat[at], lng[at]))
          foot.push(f)
          car.push(c)
        }
        before = at
      }
    }
  }
  const nodes = lat.length
  const edges = from.length

  // Each road end lists where one can go from there. Bits: 1 on foot, 2 by car.
  const start = new Uint32Array(nodes + 1)
  for (let e = 0; e < edges; e++) {
    start[from[e] + 1]++
    start[to[e] + 1]++
  }
  for (let n = 0; n < nodes; n++) start[n + 1] += start[n]
  const fill = start.slice()
  const next = new Uint32Array(edges * 2)
  const cost = new Float32Array(edges * 2)
  const use = new Uint8Array(edges * 2)
  const put = (a, b, e, bits) => {
    const slot = fill[a]++
    next[slot] = b
    cost[slot] = len[e]
    use[slot] = bits
  }
  for (let e = 0; e < edges; e++) {
    put(from[e], to[e], e, foot[e] | (car[e] === 1 || car[e] === 2 ? 2 : 0))
    put(to[e], from[e], e, foot[e] | (car[e] === 1 || car[e] === 3 ? 2 : 0))
  }

  // Bits of road joined to nothing else would trap a place that is snapped to them.
  const joined = (allowed) => {
    const parent = Uint32Array.from({ length: nodes }, (_, i) => i)
    const root = (n) => {
      while (parent[n] !== n) n = parent[n] = parent[parent[n]]
      return n
    }
    for (let e = 0; e < edges; e++) if (allowed[e]) parent[root(from[e])] = root(to[e])
    const size = new Uint32Array(nodes)
    for (let n = 0; n < nodes; n++) size[root(n)]++
    let largest = 0
    for (const s of size) if (s > largest) largest = s
    const enough = Math.min(200, largest * 0.05)
    return Uint8Array.from({ length: edges }, (_, e) => (allowed[e] && size[root(from[e])] >= enough ? 1 : 0))
  }
  const good = { foot: joined(foot), car: joined(car) }

  const grid = new Map()
  for (let e = 0; e < edges; e++) {
    if (!good.foot[e] && !good.car[e]) continue
    const [a, b] = [from[e], to[e]]
    for (let y = cellOf(Math.min(lat[a], lat[b])); y <= cellOf(Math.max(lat[a], lat[b])); y++) {
      for (let x = cellOf(Math.min(lng[a], lng[b])); x <= cellOf(Math.max(lng[a], lng[b])); x++) {
        const key = cellKey(y, x)
        const list = grid.get(key)
        if (list) list.push(e)
        else grid.set(key, [e])
      }
    }
  }
  return { nodes, lat, lng, from, to, len, car, start, next, cost, use, good, grid }
}

/** The nearest point on a road that `mode` may use: the road, how far along it, and how far away. */
function snap(g, mode, lat, lng) {
  const scale = Math.cos((lat * Math.PI) / 180)
  const [cy, cx] = [cellOf(lat), cellOf(lng)]
  let best = null
  for (let y = cy - 2; y <= cy + 2; y++) {
    for (let x = cx - 2; x <= cx + 2; x++) {
      for (const e of g.grid.get(cellKey(y, x)) ?? []) {
        if (!g.good[mode][e]) continue
        const [a, b] = [g.from[e], g.to[e]]
        const ax = (g.lng[a] - lng) * scale
        const ay = g.lat[a] - lat
        const dx = (g.lng[b] - lng) * scale - ax
        const dy = g.lat[b] - lat - ay
        const span = dx * dx + dy * dy
        const t = span ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / span)) : 0
        const off = Math.hypot(ax + t * dx, ay + t * dy) * M_PER_DEG
        if (off <= SNAP_M && (!best || off < best.off)) best = { e, along: t * g.len[e], off }
      }
    }
  }
  return best
}

function shortest(g, mode, origin, targets) {
  const bit = mode === 'foot' ? 1 : 2
  const start = snap(g, mode, origin.lat, origin.lng)
  const ends = targets.map((place) => (start ? snap(g, mode, place.lat, place.lng) : null))
  if (!start) return targets.map(() => null)
  const forward = (e) => mode === 'foot' || g.car[e] === 1 || g.car[e] === 2
  const backward = (e) => mode === 'foot' || g.car[e] === 1 || g.car[e] === 3

  const dist = new Float64Array(g.nodes).fill(Infinity)
  const done = new Uint8Array(g.nodes)
  const heap = []
  const push = (d, n) => {
    if (d >= dist[n] || d > LIMIT_M) return
    dist[n] = d
    let i = heap.length
    heap.push([d, n])
    while (i > 0) {
      const up = (i - 1) >> 1
      if (heap[up][0] <= heap[i][0]) break
      ;[heap[up], heap[i]] = [heap[i], heap[up]]
      i = up
    }
  }
  const pop = () => {
    const top = heap[0]
    const last = heap.pop()
    if (heap.length) {
      heap[0] = last
      for (let i = 0; ; ) {
        let low = 2 * i + 1
        if (low >= heap.length) break
        if (low + 1 < heap.length && heap[low + 1][0] < heap[low][0]) low++
        if (heap[i][0] <= heap[low][0]) break
        ;[heap[low], heap[i]] = [heap[i], heap[low]]
        i = low
      }
    }
    return top
  }

  if (forward(start.e)) push(g.len[start.e] - start.along, g.to[start.e])
  if (backward(start.e)) push(start.along, g.from[start.e])
  const wanted = new Set(ends.flatMap((end) => (end ? [g.from[end.e], g.to[end.e]] : [])))
  while (heap.length && wanted.size) {
    const [d, n] = pop()
    if (done[n]) continue
    done[n] = 1
    wanted.delete(n)
    for (let i = g.start[n]; i < g.start[n + 1]; i++) if (g.use[i] & bit) push(d + g.cost[i], g.next[i])
  }

  return ends.map((end) => {
    if (!end) return null
    let way = Infinity
    if (forward(end.e)) way = Math.min(way, dist[g.from[end.e]] + end.along)
    if (backward(end.e)) way = Math.min(way, dist[g.to[end.e]] + g.len[end.e] - end.along)
    // Both places on the same stretch of road.
    if (end.e === start.e && (end.along >= start.along ? forward(end.e) : backward(end.e))) way = Math.min(way, Math.abs(end.along - start.along))
    // Walkers also cover the last steps to the door.
    return way === Infinity ? null : Math.round(way + (mode === 'foot' ? start.off + end.off : 0))
  })
}

/** Metres on foot and by car from one place to each target; null where there is no way. */
export function roadDistances(graph, origin, targets) {
  const foot = shortest(graph, 'foot', origin, targets)
  const car = shortest(graph, 'car', origin, targets)
  return targets.map((_, i) => [foot[i], car[i]])
}
