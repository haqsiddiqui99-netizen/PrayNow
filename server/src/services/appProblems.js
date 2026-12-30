import { createHash, randomUUID } from 'node:crypto'
import { notifyUsers } from './notifications.js'

/** The owner hears about a problem once, when this many phones have had it. */
const ALERT_PHONES = 3
const KEEP_DAYS = 60
/** Room for real problems, not for someone filling the table. */
const MAX_PROBLEMS = 500
const MAX_PHONES = 1000
/** The web has no update date, so there "again" means this long after it was marked fixed. */
const WEB_GRACE_MS = 24 * 60 * 60 * 1000

const PAGE_NAMES = {
  '': 'Home', index: 'Home', login: 'Sign in', 'mosque/[id]': 'Mosque page', 'live-azan': 'Azan', halal: 'Halal', duas: 'Duas', more: 'More',
  qibla: 'Qibla', 'my-mosque': 'My mosque', jamaats: 'Jamaats near you', classes: 'Quran classes', eid: 'Eid', ramadan: 'Ramadan', quran: 'Quran', tracker: 'Prayer tracker',
  calendar: 'Calendar', zakat: 'Zakat', donations: 'My donations', notifications: 'Notifications', help: 'Help', about: 'About', app: 'Whole app',
}
const pageName = (page) => PAGE_NAMES[page] ?? (page.startsWith('admin') ? `Admin: ${page.slice(6) || 'home'}` : page)

const text = (value, max) => (typeof value === 'string' ? value : '').replace(/\u0000/g, '').trim().slice(0, max)
/** An error can quote what was on the screen. Mail addresses, long numbers and what follows a "?" in a link go. */
const scrub = (value) =>
  value
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[a-z]{2,}/gi, '[mail]')
    .replace(/(https?:\/\/[^\s?"')]+)\?[^\s"')]*/gi, '$1')
    .replace(/\+?\d[\d -]{6,}\d/g, '[number]')
    .replace(/\d{7,}/g, '[number]')

/** The same problem on another phone, or after another update, has other numbers in it. */
const fingerprintOf = (page, message) => createHash('sha256').update(`${page}|${message.replace(/\d+/g, '#').toLowerCase()}`).digest('hex')

export async function saveProblem(client, body) {
  const phone = text(body?.phone, 64)
  const message = scrub(text(body?.message, 1000)).slice(0, 500)
  const page = text(body?.page, 80).replace(/[^\w\-/[\].]/g, '')
  if (!/^[\w-]{8,64}$/.test(phone) || !message) return { status: 400, error: 'Nothing to report.' }
  const stack = scrub(text(body?.stack, 6000))
  const note = scrub(text(body?.note, 300))
  const built = Date.parse(text(body?.builtAt, 40))
  const build = Number.isFinite(built) && built < Date.now() + 86_400_000 ? new Date(built) : null
  const fingerprint = fingerprintOf(page, message)

  const find = async () => (await client.query(`SELECT * FROM app_problems WHERE fingerprint = $1`, [fingerprint])).rows[0]
  let problem = await find()
  if (!problem) {
    const { rows } = await client.query(`SELECT COUNT(*)::int AS count FROM app_problems`)
    if ((rows[0]?.count ?? 0) >= MAX_PROBLEMS) return { ok: true }
    await client.query(
      `INSERT INTO app_problems (id, fingerprint, page, message, stack, newest_build) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (fingerprint) DO NOTHING`,
      [randomUUID(), fingerprint, page, message, stack, build],
    )
    problem = await find()
  }

  if (problem.is_fixed) {
    // A phone still on the broken version says nothing about the fix.
    const known = problem.newest_build ? new Date(problem.newest_build).getTime() : 0
    const again = build ? build.getTime() > known : Date.now() - new Date(problem.fixed_at).getTime() > WEB_GRACE_MS
    if (!again) return { ok: true }
    await client.query(`DELETE FROM app_problem_phones WHERE problem_id = $1`, [problem.id])
    await client.query(
      `UPDATE app_problems SET is_fixed = FALSE, came_back = TRUE, fixed_at = NULL, alerted_at = NULL WHERE id = $1`,
      [problem.id],
    )
  }
  const newest = problem.newest_build && (!build || new Date(problem.newest_build) > build) ? problem.newest_build : build
  await client.query(
    `UPDATE app_problems SET last_seen = NOW(), newest_build = $2, stack = CASE WHEN $3 = '' THEN stack ELSE $3 END WHERE id = $1`,
    [problem.id, newest, stack],
  )

  const { rows: phones } = await client.query(`SELECT phone, note FROM app_problem_phones WHERE problem_id = $1`, [problem.id])
  const before = phones.find((row) => row.phone === phone)
  if (!before && phones.length >= MAX_PHONES) return { ok: true }
  await client.query(
    `INSERT INTO app_problem_phones (problem_id, phone, model, os, version, note) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (problem_id, phone) DO UPDATE
     SET model = EXCLUDED.model, os = EXCLUDED.os, version = EXCLUDED.version, note = EXCLUDED.note, seen_at = NOW()`,
    [problem.id, phone, text(body?.model, 80), text(body?.os, 40), text(body?.version, 60), note || before?.note || ''],
  )
  const count = phones.length + (before ? 0 : 1)
  if (count >= ALERT_PHONES) await alertOwners(client, problem, count)
  return { ok: true }
}

async function alertOwners(client, problem, count) {
  const { rows } = await client.query(`UPDATE app_problems SET alerted_at = NOW() WHERE id = $1 AND alerted_at IS NULL RETURNING came_back`, [problem.id])
  if (!rows[0]) return
  try {
    const { rows: owners } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
    await notifyUsers(client, owners.map((row) => row.id), null, {
      type: 'app_problem',
      title: rows[0].came_back ? 'A problem came back' : 'New problem in the app',
      body: `${pageName(problem.page)} broke on ${count} phones. See App problems in your portal.`,
    })
  } catch (err) {
    console.warn('[notify] app problem alert failed', err instanceof Error ? err.message : err)
  }
}

/** For the owner, the latest first. */
export async function listProblems(client, fixed) {
  const { rows } = await client.query(`SELECT * FROM app_problems WHERE is_fixed = $1 ORDER BY last_seen DESC LIMIT 100`, [fixed])
  const problems = []
  for (const row of rows) {
    const { rows: phones } = await client.query(
      `SELECT model, os, version, note, seen_at FROM app_problem_phones WHERE problem_id = $1 ORDER BY seen_at DESC`,
      [row.id],
    )
    const unique = (key) => [...new Set(phones.map((phone) => phone[key]).filter(Boolean))]
    problems.push({
      id: String(row.id),
      page: pageName(row.page),
      message: row.message,
      stack: row.stack,
      phones: phones.length,
      models: unique('model').slice(0, 3),
      systems: unique('os').slice(0, 3),
      versions: unique('version').slice(0, 3),
      notes: unique('note').slice(0, 5),
      cameBack: Boolean(row.came_back),
      firstSeen: new Date(row.first_seen).toISOString(),
      lastSeen: new Date(row.last_seen).toISOString(),
      fixedAt: row.fixed_at ? new Date(row.fixed_at).toISOString() : null,
    })
  }
  return problems
}

export async function setProblemFixed(client, id, fixed) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id))) return { status: 404, error: 'This problem is not in the list any more.' }
  const { rows } = await client.query(
    `UPDATE app_problems SET is_fixed = $2, fixed_at = $3, came_back = FALSE WHERE id = $1 RETURNING id`,
    [id, fixed, fixed ? new Date() : null],
  )
  return rows[0] ? { ok: true } : { status: 404, error: 'This problem is not in the list any more.' }
}

/** The privacy page promises reports go after 60 days. */
export async function pruneProblems(client) {
  const old = new Date(Date.now() - KEEP_DAYS * 24 * 60 * 60 * 1000)
  await client.query(`DELETE FROM app_problem_phones WHERE seen_at < $1`, [old])
  await client.query(`DELETE FROM app_problems WHERE last_seen < $1`, [old])
}
