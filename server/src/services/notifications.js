import { randomUUID } from 'node:crypto'

const TYPES = new Set(['timings', 'announcement', 'azan_alert', 'facilities', 'correction', 'janaza', 'request', 'donation', 'receipt', 'pay_details', 'need', 'live_announcement', 'password_reset', 'itikaf', 'itikaf_request', 'times_check', 'app_problem', 'class_place', 'class_request', 'nikah', 'nikah_request', 'azan_thanks', 'mosque_week', 'certificate', 'iftar', 'iftar_request', 'imam_answer', 'imam_request'])

/**
 * Fan-out in-app notifications + Expo push to all subscribers of a mosque.
 * @param {import('pg').PoolClient} client
 * @param {string} mosqueDbId
 * @param {{ type: 'timings'|'announcement'|'azan_alert'|'facilities', title: string, body?: string, voiceNoteId?: string|null }} payload
 */
export async function notifyMosqueSubscribers(client, mosqueDbId, payload) {
  const { rows: subs } = await client.query(
    `SELECT user_id FROM mosque_subscriptions WHERE mosque_id = $1`,
    [mosqueDbId],
  )
  const ids = subs.map((s) => s.user_id).filter((id) => id !== payload.exceptUserId)
  return notifyUsers(client, ids, mosqueDbId, payload)
}

/**
 * Inbox entry + Expo push for specific users (e.g. a mosque's admins).
 * @param {import('pg').PoolClient} client
 * @param {string[]} userIds
 * @param {string|null} mosqueDbId
 * `refId` is the janaza, need or event it is about.
 * @param {{ type: string, title: string, body?: string, voiceNoteId?: string|null, refId?: string|null }} payload
 */
export async function notifyUsers(client, userIds, mosqueDbId, payload) {
  const type = TYPES.has(payload.type) ? payload.type : 'timings'
  const title = String(payload.title || 'Mosque update').slice(0, 255)
  const body = String(payload.body || '')
  const voiceNoteId = payload.voiceNoteId || null
  const unique = [...new Set(userIds.map(String))]
  if (!unique.length) return { notified: 0 }

  for (const userId of unique) {
    await client.query(
      `INSERT INTO notifications (id, user_id, mosque_id, type, title, body, voice_note_id, session_id, expires_at, ref_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [randomUUID(), userId, mosqueDbId, type, title, body, voiceNoteId, payload.sessionId || null, payload.expiresAt || null, payload.refId || null],
    )
  }

  const { rows: tokens } = await client.query(
    `SELECT token FROM user_push_tokens WHERE user_id = ANY($1::uuid[])`,
    [unique],
  )

  if (tokens.length) {
    // The open app shows the mosque's name and links to its page, so send both with the push.
    const { rows: about } = mosqueDbId
      ? await client.query(`SELECT COALESCE(legacy_id::text, id::text) AS id, name FROM mosques WHERE id = $1`, [mosqueDbId])
      : { rows: [] }
    const dead = await sendExpoPush(
      tokens.map((t) => t.token),
      title,
      body || (voiceNoteId ? 'Voice note from your mosque' : ''),
      { type, mosqueId: about[0]?.id ?? null, mosqueName: about[0]?.name ?? '', refId: payload.refId ?? null },
    )
    if (dead.length) {
      await client
        .query(`DELETE FROM user_push_tokens WHERE token = ANY($1::text[])`, [dead])
        .catch((err) => console.warn('[push] token cleanup failed', err instanceof Error ? err.message : err))
    }
  }

  return { notified: unique.length }
}

/** Expo accepts at most 100 messages per request. */
const EXPO_PUSH_BATCH = 100

/** Sends the push and resolves with tokens Expo reports as uninstalled. */
async function sendExpoPush(tokens, title, body, data = {}) {
  const messages = [...new Set(tokens)]
    .filter((t) => typeof t === 'string' && t.startsWith('ExponentPushToken'))
    .map((to) => ({
      to,
      sound: 'default',
      channelId: 'default',
      priority: 'high',
      title,
      body,
      data,
    }))

  const dead = []
  for (let i = 0; i < messages.length; i += EXPO_PUSH_BATCH) {
    const batch = messages.slice(i, i + EXPO_PUSH_BATCH)
    try {
      const res = await fetch('https://exp.host/--/api/v2/push/send', {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(batch),
      })
      if (!res.ok) {
        const text = await res.text().catch(() => '')
        console.warn('[push] Expo push failed', res.status, text.slice(0, 200))
        continue
      }
      const json = await res.json().catch(() => null)
      const tickets = Array.isArray(json?.data) ? json.data : []
      tickets.forEach((ticket, j) => {
        if (ticket?.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
          dead.push(batch[j].to)
        }
      })
    } catch (err) {
      console.warn('[push] Expo push error', err instanceof Error ? err.message : err)
    }
  }
  return dead
}
