import { randomUUID } from 'node:crypto'

/** Ten years of daily marks is about 300 KB. */
const MAX_LENGTH = 1_000_000
const PARTS = new Set(['tracker', 'qaza', 'fasts', 'quran', 'tasbih', 'pause'])

/** The JSON to save, or null when it is not a phone's records. */
export function recordsText(records) {
  if (!records || typeof records !== 'object' || Array.isArray(records)) return null
  const parts = Object.entries(records)
  if (!parts.length || parts.some(([name, part]) => !PARTS.has(name) || !part || typeof part !== 'object' || Array.isArray(part))) return null
  const text = JSON.stringify(records)
  return text.length <= MAX_LENGTH ? text : null
}

/** `version` is '' when nothing is saved. */
export async function readRecords(client, userId) {
  const { rows } = await client.query('SELECT version, records, saved_at FROM user_records WHERE user_id = $1', [userId])
  const row = rows[0]
  if (!row) return { version: '', savedAt: null, records: null }
  return { version: row.version, savedAt: new Date(row.saved_at).toISOString(), records: JSON.parse(row.records) }
}

/**
 * Saves over the version the phone knows ('' for none). Null when the saved one is another by now,
 * e.g. from a second phone: that phone has to join the two first.
 */
export async function saveRecords(client, userId, base, text) {
  if (!base && (await readRecords(client, userId)).version) return null
  const version = randomUUID()
  const savedAt = new Date()
  const { rowCount } = base
    ? await client.query('UPDATE user_records SET version = $3, records = $4, saved_at = $5 WHERE user_id = $1 AND version = $2', [
        userId,
        base,
        version,
        text,
        savedAt,
      ])
    : await client.query('INSERT INTO user_records (user_id, version, records, saved_at) VALUES ($1, $2, $3, $4) ON CONFLICT (user_id) DO NOTHING', [
        userId,
        version,
        text,
        savedAt,
      ])
  if (!rowCount) return null
  return { version, savedAt: savedAt.toISOString() }
}

export const deleteRecords = (client, userId) => client.query('DELETE FROM user_records WHERE user_id = $1', [userId])
