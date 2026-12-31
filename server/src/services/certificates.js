import { randomBytes, randomUUID } from 'node:crypto'
import { permissionsOf } from './mosquePermissions.js'
import { notifyUsers } from './notifications.js'
import { answersFor } from './timesCheck.js'

/** Thank-you certificates for admins who look after their mosque's namaz times. The app owner says yes to each one. */

const DAY_MS = 24 * 60 * 60 * 1000
export const NEEDED_DAYS = 30
/** Asked once a week; a few days late still counts. */
const WEEK_DAYS = 6
const MAX_GAP_DAYS = 10
const LATER_DAYS = 14

const daysBetween = (from, to) => (to.getTime() - from.getTime()) / DAY_MS

/** Days in a row, up to 30, that this person has kept checking. A longer gap starts again. */
async function runOf(client, userId, dbId, now) {
  const { rows } = await client.query(`SELECT checked_at FROM mosque_time_checks WHERE user_id = $1 AND mosque_id = $2 ORDER BY checked_at DESC`, [userId, dbId])
  const checks = rows.map((r) => new Date(r.checked_at))
  if (!checks.length || daysBetween(checks[0], now) > MAX_GAP_DAYS) return { days: 0, last: checks[0] ?? null }
  let start = checks[0]
  for (const check of checks.slice(1)) {
    if (daysBetween(check, start) > MAX_GAP_DAYS) break
    start = check
  }
  return { days: Math.min(NEEDED_DAYS, Math.floor(daysBetween(start, now))), last: checks[0] }
}

/** What stands in the way: an open report about a time, or more followers saying "wrong" than "right". */
async function doubtsAt(client, dbId) {
  const { rows } = await client.query(`SELECT id FROM mosque_corrections WHERE mosque_id = $1 AND status = 'pending' AND topic IN ('jamaat', 'juma')`, [dbId])
  const answers = await answersFor(client, dbId)
  return { ...answers, reports: rows.length, blocked: rows.length ? 'report' : answers.no > 0 && answers.no >= answers.yes ? 'answers' : null }
}

async function assignment(client, userId, dbId) {
  const { rows } = await client.query(
    `SELECT a.permissions, a.is_main, a.role_at_mosque, u.full_name, m.name AS mosque_name, m.city
     FROM mosque_assignments a INNER JOIN users u ON u.id = a.user_id INNER JOIN mosques m ON m.id = a.mosque_id
     WHERE a.user_id = $1 AND a.mosque_id = $2 AND u.is_active = TRUE`,
    [userId, dbId],
  )
  return rows[0] && permissionsOf(rows[0]).includes('times') ? rows[0] : null
}

async function certificateOf(client, userId, dbId) {
  const { rows } = await client.query(`SELECT id, status, token FROM mosque_certificates WHERE user_id = $1 AND mosque_id = $2`, [userId, dbId])
  return rows[0] ?? null
}

/** Remembers that this admin looked at the times. After 30 days of that, the app owner is asked for a yes. */
export async function recordCheck(client, userId, dbId, now = new Date()) {
  const admin = await assignment(client, userId, dbId)
  // The app owner's own changes are not an admin's care.
  if (!admin) return
  const before = await runOf(client, userId, dbId, now)
  if (!before.last || daysBetween(before.last, now) >= 0.5) {
    await client.query(`INSERT INTO mosque_time_checks (id, mosque_id, user_id, checked_at) VALUES ($1, $2, $3, $4)`, [randomUUID(), dbId, userId, now])
  }
  if (before.days < NEEDED_DAYS || (await certificateOf(client, userId, dbId)) || (await doubtsAt(client, dbId)).blocked) return
  const { rows: added } = await client.query(
    `INSERT INTO mosque_certificates (id, user_id, mosque_id, status, ready_at) VALUES ($1, $2, $3, 'waiting', $4) ON CONFLICT (user_id, mosque_id) DO NOTHING RETURNING id`,
    [randomUUID(), userId, dbId, now],
  )
  if (!added[0]) return
  const { rows: owners } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
  await tell(client, owners.map((o) => o.id), dbId, {
    title: `${admin.full_name || 'An admin'} is ready for a certificate`,
    body: `They looked after the namaz times of ${admin.mosque_name} for 30 days. Open Certificates to say yes or not yet.`,
  })
}

async function tell(client, userIds, dbId, payload) {
  try {
    await notifyUsers(client, userIds, dbId, { type: 'certificate', ...payload })
  } catch (err) {
    console.warn('[notify] certificate message failed', err instanceof Error ? err.message : err)
  }
}

/** For the admin's own card. Null when they may not change the times. */
export async function myCertificate(client, userId, dbId, now = new Date()) {
  if (!(await assignment(client, userId, dbId))) return null
  const row = await certificateOf(client, userId, dbId)
  if (row?.status === 'given') return { status: 'given', path: `/api/certificates/${row.token}`, days: NEEDED_DAYS, due: false, blocked: null }
  const { days, last } = await runOf(client, userId, dbId, now)
  const waiting = row != null
  return {
    status: waiting ? 'waiting' : 'counting',
    path: null,
    days: waiting ? NEEDED_DAYS : days,
    // Checking still matters while waiting, but nobody is asked for it.
    due: !waiting && (!last || days === 0 || days >= NEEDED_DAYS || daysBetween(last, now) >= WEEK_DAYS) && !(last && daysBetween(last, now) < 0.5),
    blocked: waiting ? null : (await doubtsAt(client, dbId)).blocked,
  }
}

/** "imam,member" as people read it. */
export function roleText(roles) {
  return String(roles || '')
    .split(',')
    .filter((role) => role && role !== 'other')
    .map((role) => (role === 'member' ? 'Committee member' : role.charAt(0).toUpperCase() + role.slice(1).replace(/_/g, ' ')))
    .join(', ')
}

/** For the app owner: who waits for a yes, with the facts, and who has one. */
export async function listCertificates(client, now = new Date()) {
  const { rows } = await client.query(
    `SELECT c.id, c.user_id, c.mosque_id, c.status, c.token, c.person_name, c.person_role, c.ready_at, c.later_until, c.given_at,
            u.full_name, u.mobile, a.role_at_mosque, a.user_id AS still_admin, m.name AS mosque_name, m.area, m.city, m.legacy_id
     FROM mosque_certificates c INNER JOIN users u ON u.id = c.user_id INNER JOIN mosques m ON m.id = c.mosque_id
     LEFT JOIN mosque_assignments a ON a.user_id = c.user_id AND a.mosque_id = c.mosque_id`,
  )
  const base = (r) => ({
    id: String(r.id),
    mosqueId: String(r.legacy_id || r.mosque_id),
    mosque: r.mosque_name,
    area: [r.area, r.city].filter((part, i, all) => part && all.indexOf(part) === i).join(', '),
  })
  const waiting = []
  for (const r of rows) {
    if (r.status !== 'waiting' || !r.still_admin || (r.later_until && new Date(r.later_until) > now)) continue
    const { rows: checks } = await client.query(`SELECT checked_at FROM mosque_time_checks WHERE user_id = $1 AND mosque_id = $2 ORDER BY checked_at DESC`, [r.user_id, r.mosque_id])
    const { yes, no, reports } = await doubtsAt(client, r.mosque_id)
    waiting.push({
      ...base(r),
      name: r.full_name || '',
      role: roleText(r.role_at_mosque),
      mobile: r.mobile || '',
      checks: checks.length,
      lastCheck: checks[0] ? new Date(checks[0].checked_at).toISOString() : null,
      yes,
      no,
      reports,
    })
  }
  const given = rows
    .filter((r) => r.status === 'given')
    .sort((a, b) => new Date(b.given_at) - new Date(a.given_at))
    .map((r) => ({ ...base(r), name: r.person_name, role: r.person_role, givenAt: new Date(r.given_at).toISOString(), path: `/api/certificates/${r.token}` }))
  return { waiting, given }
}

export async function giveCertificate(client, id, ownerId, body, now = new Date()) {
  const name = String(body?.name ?? '').trim().slice(0, 80)
  const role = String(body?.role ?? '').trim().slice(0, 60)
  if (name.length < 2) return { status: 400, error: 'Write the name for the certificate.' }
  // The names are kept as they are today, so a printed certificate and its page always match.
  const { rows } = await client.query(
    `SELECT c.user_id, c.mosque_id, m.name, m.city FROM mosque_certificates c INNER JOIN mosques m ON m.id = c.mosque_id WHERE c.id = $1 AND c.status = 'waiting'`,
    [id],
  )
  const row = rows[0]
  if (!row) return { status: 409, error: 'This one was already answered.' }
  const { rows: done } = await client.query(
    `UPDATE mosque_certificates SET status = 'given', token = $2, person_name = $3, person_role = $4, mosque_name = $5, mosque_city = $6, given_at = $7, given_by = $8
     WHERE id = $1 AND status = 'waiting' RETURNING id`,
    [id, randomBytes(18).toString('base64url'), name, role, row.name, row.city || '', now, ownerId],
  )
  if (!done[0]) return { status: 409, error: 'This one was already answered.' }
  await tell(client, [row.user_id], row.mosque_id, {
    title: 'Your certificate is ready',
    body: `JazakAllahu khairan for looking after the namaz times of ${row.name}. Open My mosque to print or share it.`,
  })
  return { ok: true }
}

/** Not yet: it comes back to the list in two weeks. The person is not told. */
export const certificateLater = (client, id, now = new Date()) =>
  client.query(`UPDATE mosque_certificates SET later_until = $2 WHERE id = $1 AND status = 'waiting'`, [id, new Date(now.getTime() + LATER_DAYS * DAY_MS)])

/** Its page stops working at once. */
export const takeBackCertificate = (client, id) => client.query(`DELETE FROM mosque_certificates WHERE id = $1 AND status = 'given'`, [id])

const safe = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** The certificate as a page to print or save as PDF, so the app needs no printing of its own. Null when there is none. */
export async function certificatePage(client, token, nonce) {
  const { rows } = await client.query(
    `SELECT person_name, person_role, mosque_name, mosque_city, given_at FROM mosque_certificates WHERE token = $1 AND status = 'given'`,
    [token],
  )
  const c = rows[0]
  if (!c) return null
  const date = new Date(c.given_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' })
  const place = [c.person_role, c.mosque_name, c.mosque_city].filter(Boolean).join(', ')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Certificate of thanks: ${safe(c.person_name)}</title>
<meta property="og:title" content="Certificate of thanks: ${safe(c.person_name)}">
<meta property="og:description" content="${safe(place)}">
<style nonce="${nonce}">
@page { size: A4 landscape; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; min-height: 100vh; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; padding: 16px; background: #EEF1EF; color: #0F1F2E; font-family: system-ui, sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact }
.frame { width: 100%; max-width: 980px; background: #FFFDF7; border: 2px solid #1B5E52; border-radius: 10px; padding: 10px }
.inner { border: 1px solid #B98F38; border-radius: 5px; padding: clamp(28px, 6vw, 64px) clamp(18px, 6vw, 72px); text-align: center }
h1 { font-family: Georgia, 'Noto Serif', serif; font-weight: 400; font-size: clamp(28px, 5vw, 48px); color: #1B5E52; margin: 0 0 20px }
p { font-size: clamp(15px, 2vw, 20px); line-height: 1.55; margin: 0; color: #3D4A57 }
.name { font-family: Georgia, 'Noto Serif', serif; font-size: clamp(27px, 5vw, 46px); line-height: 1.3; color: #0F1F2E; margin: 8px 0; overflow-wrap: anywhere }
.why { margin-top: 24px }
.foot { display: flex; justify-content: space-between; gap: 16px; margin-top: clamp(28px, 5vw, 56px) }
.actions { display: flex; flex-wrap: wrap; justify-content: center; gap: 10px }
button { min-height: 46px; padding: 0 22px; border: 0; border-radius: 23px; background: #0F1F2E; color: #FFFFFF; font: 600 15px system-ui, sans-serif }
button.quiet { background: #FFFFFF; color: #0F1F2E }
[hidden] { display: none }
@media print { body { background: #FFFDF7; padding: 12mm; height: 100vh } .frame { max-width: none } .actions { display: none } }
</style>
</head>
<body>
<main class="frame"><div class="inner">
<h1>JazakAllahu khairan</h1>
<p>With thanks to</p>
<p class="name" dir="auto">${safe(c.person_name)}</p>
<p dir="auto">${safe(place)}</p>
<p class="why">for looking after the namaz times on PrayNow for ${NEEDED_DAYS} days</p>
<div class="foot"><p>${safe(date)}</p><p>PrayNow</p></div>
</div></main>
<div class="actions"><button id="print">Print or save as PDF</button><button id="share" class="quiet" hidden>Share</button></div>
<script nonce="${nonce}">
document.getElementById('print').addEventListener('click', function () { window.print() })
if (navigator.share) {
  var share = document.getElementById('share')
  share.hidden = false
  share.addEventListener('click', function () { navigator.share({ title: document.title, url: location.href }).catch(function () {}) })
}
</script>
</body>
</html>`
}
