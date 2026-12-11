import { getPool, isMemoryDatabase } from './pool.js'
import { ensureFirstAdmin, runSeed } from './seed.js'
import { hydrateLocalMosquesFromFiles } from './hydrateLocalMosques.js'
import { getMemoryDb } from './memory.js'
import { restoreMemorySnapshot } from './memorySnapshot.js'
import { ensureHalalStarterListings } from '../services/halal.js'
import { backfillMosqueTranslations } from '../services/backfillMosqueTranslations.js'

export async function ensureDatabaseReady() {
  const pool = getPool()
  const client = await pool.connect()
  try {
    const schema = process.env.PGSCHEMA || 'praynow'
    await client.query(`SET search_path TO ${schema}, public`)

    if (isMemoryDatabase()) {
      await restoreMemorySnapshot(getMemoryDb(), pool, client)
      const { rows } = await client.query(`SELECT COUNT(*)::int AS count FROM users`)
      if (rows[0]?.count === 0) {
        console.log('In-memory database empty — seeding demo data…')
        await runSeed()
      }
    } else {
      await ensureFirstAdmin(client)
    }
    const added = await ensureHalalStarterListings(client)
    if (added) console.log(`Added ${added} starter halal listings`)
  } finally {
    client.release()
  }

  // Merge server/data/*-mosques-*.json (saved Places/OSM fetch) — free, no external API.
  const hydrated = await hydrateLocalMosquesFromFiles()

  // After hydrate so newly imported rows get draft translations too.
  const fillClient = await pool.connect()
  try {
    await fillClient.query(`SET search_path TO ${process.env.PGSCHEMA || 'praynow'}, public`)
    const filled = await backfillMosqueTranslations(fillClient)
    if (filled) console.log(`Backfilled translations for ${filled} mosques`)
  } finally {
    fillClient.release()
  }

  return hydrated
}
