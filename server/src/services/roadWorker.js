import { parentPort } from 'node:worker_threads'
import { gunzipSync } from 'node:zlib'
import { buildGraph, roadDistances } from './roadGraph.js'

/** Runs beside the server, so working out routes never holds up other requests. */
const KEEP = 4
const graphs = new Map()

parentPort.on('message', ({ id, area, tiles, origin, targets }) => {
  try {
    let graph = graphs.get(area)
    if (!graph && !tiles) return parentPort.postMessage({ id, needTiles: true })
    graph ??= buildGraph(tiles.map((data) => JSON.parse(gunzipSync(Buffer.from(data, 'base64')).toString('utf8'))))
    // The one used last stays longest.
    graphs.delete(area)
    graphs.set(area, graph)
    if (graphs.size > KEEP) graphs.delete(graphs.keys().next().value)
    parentPort.postMessage({ id, distances: roadDistances(graph, origin, targets) })
  } catch (err) {
    parentPort.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
  }
})
