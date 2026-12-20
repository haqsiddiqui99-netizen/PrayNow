import { randomUUID } from 'node:crypto'
import { correctionReviewerIds } from './mosqueCorrections.js'
import { decodePhoto, isValidationError } from './mosqueRequests.js'
import { notifyUsers } from './notifications.js'

const MAX_AMOUNT = 10_000_000
const DAILY_LIMIT = 10
const DAY_MS = 24 * 60 * 60 * 1000
const KEEP_SHOT_MS = 30 * DAY_MS

const rupees = (amount) => `₹${Number(amount).toLocaleString('en-IN')}`
const iso = (value) => (value ? new Date(value).toISOString() : null)
const fail = (error, status = 400) => ({ error, status })
/** Postgres code for "this value is already taken". */
const isDuplicate = (err) => err?.code === '23505' || /duplicate key|unique constraint/i.test(String(err?.message || ''))

async function tell(client, userIds, mosqueDbId, payload) {
  try {
    await notifyUsers(client, userIds.filter(Boolean), mosqueDbId, payload)
  } catch (err) {
    console.warn('[notify] donation alert failed', err instanceof Error ? err.message : err)
  }
}

async function mosqueNameOf(client, mosqueDbId) {
  const { rows } = await client.query(`SELECT name FROM mosques WHERE id = $1`, [mosqueDbId])
  return rows[0]?.name || 'your mosque'
}

/** A picture sent as a data URL, as { type, data } in base64; null when none was sent. */
function pictureFrom(value) {
  if (!value) return null
  const photo = decodePhoto(value)
  return { type: photo.contentType, data: photo.data.toString('base64') }
}

const dataUrl = (type, data) => (data ? `data:${type || 'image/jpeg'};base64,${data}` : null)

// --- Where the money goes ---

const DETAIL_COLUMNS = 'id, mosque_id, payee_name, phone, upi_id, qr_type, qr_data, status, submitted_by, created_at'

async function detailsRow(client, mosqueDbId, status) {
  const { rows } = await client.query(
    `SELECT ${DETAIL_COLUMNS} FROM mosque_donation_details WHERE mosque_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT 1`,
    [mosqueDbId, status],
  )
  return rows[0] || null
}

/** Full details with the QR picture inside, for the mosque's admins and the app owner. */
function privateDetails(row) {
  if (!row) return null
  return {
    id: String(row.id),
    payeeName: row.payee_name,
    phone: row.phone || '',
    upiId: row.upi_id || '',
    qr: dataUrl(row.qr_type, row.qr_data),
    status: row.status,
    createdAt: iso(row.created_at),
  }
}

/** What donors see: approved details only. */
export async function publicDetails(client, mosqueDbId) {
  const row = await detailsRow(client, mosqueDbId, 'approved')
  if (!row) return null
  return {
    payeeName: row.payee_name,
    phone: row.phone || '',
    upiId: row.upi_id || '',
    qrPath: row.qr_data ? `/api/donation-qr/${row.id}` : null,
  }
}

/** The QR picture of approved details; anything else stays private. */
export async function publicQr(client, id) {
  const { rows } = await client.query(
    `SELECT qr_type, qr_data FROM mosque_donation_details WHERE id = $1 AND status = 'approved'`,
    [id],
  )
  return rows[0]?.qr_data ? { type: rows[0].qr_type, data: Buffer.from(rows[0].qr_data, 'base64') } : null
}

export async function managerDetails(client, mosqueDbId) {
  const live = await detailsRow(client, mosqueDbId, 'approved')
  const waiting = await detailsRow(client, mosqueDbId, 'pending')
  const rejected = waiting ? null : await detailsRow(client, mosqueDbId, 'rejected')
  return { live: privateDetails(live), waiting: privateDetails(waiting), rejected: privateDetails(rejected) }
}

function detailsFromBody(body) {
  const payeeName = String(body?.payeeName || '').trim().slice(0, 120)
  if (!payeeName) return fail('Enter the name on the account')
  let phone = String(body?.phone || '').replace(/\D/g, '')
  if (phone.length === 12 && phone.startsWith('91')) phone = phone.slice(2)
  if (phone.length === 11 && phone.startsWith('0')) phone = phone.slice(1)
  if (phone && !/^[6-9]\d{9}$/.test(phone)) return fail('Enter a 10-digit mobile number')
  const upiId = String(body?.upiId || '').trim()
  if (upiId && !/^[a-z0-9._-]{2,90}@[a-z][a-z0-9]{1,28}$/i.test(upiId)) {
    return fail('That UPI ID does not look right. It looks like name@bank')
  }
  try {
    return { payeeName, phone, upiId, qr: pictureFrom(body?.qr) }
  } catch (err) {
    if (isValidationError(err)) return fail(err.message.replace('Photo 1', 'The QR photo'))
    throw err
  }
}

/** Saves new details for the owner to approve. Donors keep seeing the approved ones until then. */
export async function submitDetails(client, mosqueDbId, userId, body) {
  const fields = detailsFromBody(body)
  if (fields.error) return fields
  if (!fields.qr && body?.keepQr) {
    const from =
      (await detailsRow(client, mosqueDbId, 'pending')) ||
      (await detailsRow(client, mosqueDbId, 'rejected')) ||
      (await detailsRow(client, mosqueDbId, 'approved'))
    if (from?.qr_data) fields.qr = { type: from.qr_type, data: from.qr_data }
  }
  if (!fields.phone && !fields.upiId && !fields.qr) return fail('Add a mobile number, a UPI ID or a QR code')
  await client.query(`DELETE FROM mosque_donation_details WHERE mosque_id = $1 AND status <> 'approved'`, [mosqueDbId])
  await client.query(
    `INSERT INTO mosque_donation_details (id, mosque_id, payee_name, phone, upi_id, qr_type, qr_data, submitted_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [randomUUID(), mosqueDbId, fields.payeeName, fields.phone, fields.upiId, fields.qr?.type || '', fields.qr?.data || '', userId],
  )
  const { rows: owners } = await client.query(`SELECT id FROM users WHERE role = 'admin' AND is_active = TRUE`)
  await tell(client, owners.map((r) => r.id), mosqueDbId, {
    type: 'pay_details',
    title: `Donation details to approve: ${await mosqueNameOf(client, mosqueDbId)}`,
    body: `Name on the account: ${fields.payeeName}. Check that it belongs to the mosque.`,
  })
  return { ok: true }
}

/** Stops donations at once: removes the approved details and any waiting change. */
export async function removeDetails(client, mosqueDbId) {
  await client.query(`DELETE FROM mosque_donation_details WHERE mosque_id = $1`, [mosqueDbId])
}

/** Details waiting for the owner, each with the ones donors see now so a change is easy to spot. */
export async function detailsToReview(client) {
  const { rows } = await client.query(
    `SELECT d.id, d.mosque_id, d.payee_name, d.phone, d.upi_id, d.qr_type, d.qr_data, d.status, d.created_at,
            COALESCE(m.legacy_id::text, m.id::text) AS public_id, m.name AS mosque_name, m.city, m.phone AS mosque_phone,
            u.full_name AS sender_name, u.mobile AS sender_mobile
     FROM mosque_donation_details d
     INNER JOIN mosques m ON m.id = d.mosque_id
     LEFT JOIN users u ON u.id = d.submitted_by
     WHERE d.status = 'pending' ORDER BY d.created_at LIMIT 50`,
  )
  const out = []
  for (const row of rows) {
    out.push({
      ...privateDetails(row),
      mosqueId: String(row.public_id),
      mosqueName: row.mosque_name,
      city: row.city || '',
      mosquePhone: row.mosque_phone || '',
      senderName: row.sender_name || '',
      senderMobile: row.sender_mobile || '',
      live: privateDetails(await detailsRow(client, row.mosque_id, 'approved')),
    })
  }
  return out
}

export async function reviewDetails(client, id, approve, reviewerId) {
  const { rows } = await client.query(
    `UPDATE mosque_donation_details SET status = $2, reviewed_by = $3, reviewed_at = NOW()
     WHERE id = $1 AND status = 'pending' RETURNING mosque_id, submitted_by`,
    [id, approve ? 'approved' : 'rejected', reviewerId],
  )
  if (!rows[0]) return fail('These details were already reviewed or changed. Refresh the page.', 409)
  const { mosque_id: mosqueDbId, submitted_by: sender } = rows[0]
  if (approve) {
    await client.query(`DELETE FROM mosque_donation_details WHERE mosque_id = $1 AND status = 'approved' AND id <> $2`, [mosqueDbId, id])
  }
  const name = await mosqueNameOf(client, mosqueDbId)
  await tell(client, [sender], mosqueDbId, {
    type: 'pay_details',
    title: approve ? `Donation details approved · ${name}` : `Donation details not approved · ${name}`,
    body: approve
      ? 'People can now donate to your fundraising needs.'
      : 'Check the name, number and QR code, then send them again.',
  })
  return { ok: true }
}

// --- Donations ---

const SELECT_DONATIONS = `
  SELECT d.id, d.mosque_id, d.need_id, d.need_title, d.user_id, d.donor_name, d.anonymous, d.amount, d.reference,
         d.status, d.receipt_no, d.receipt_sent_at, d.decided_at, d.created_at, d.shot_type,
         COALESCE(m.legacy_id::text, m.id::text) AS public_id, m.name AS mosque_name, m.city
  FROM mosque_donations d
  INNER JOIN mosques m ON m.id = d.mosque_id`

/** `hideDonor` leaves out who gave, for the app owner. */
function donationFromRow(row, { hideDonor = false } = {}) {
  return {
    id: String(row.id),
    mosqueId: String(row.public_id),
    mosqueName: row.mosque_name,
    city: row.city || '',
    needId: row.need_id ? String(row.need_id) : null,
    needTitle: row.need_title || '',
    donorName: hideDonor || row.anonymous ? '' : row.donor_name || '',
    anonymous: row.anonymous === true,
    donorHidden: hideDonor,
    amount: Number(row.amount),
    reference: row.reference,
    status: row.status,
    hasScreenshot: !hideDonor && Boolean(row.shot_type),
    receiptNo: row.receipt_no || '',
    receiptSentAt: iso(row.receipt_sent_at),
    decidedAt: iso(row.decided_at),
    createdAt: iso(row.created_at),
  }
}

/** Screenshots are only needed while checking, so they go 30 days after the decision. */
export async function pruneScreenshots(client) {
  await client.query(
    `UPDATE mosque_donations SET shot_data = '', shot_type = '' WHERE shot_type <> '' AND decided_at < $1`,
    [new Date(Date.now() - KEEP_SHOT_MS).toISOString()],
  )
}

function reportFromBody(body) {
  const amount = Number(body?.amount)
  if (!Number.isInteger(amount) || amount < 1) return fail('Enter the amount in whole rupees')
  if (amount > MAX_AMOUNT) return fail('That amount is too large')
  const reference = String(body?.reference || '').replace(/\s/g, '')
  if (!/^\d{12}$/.test(reference)) return fail('Enter the 12-digit UPI reference number')
  try {
    return { amount, reference, anonymous: body?.anonymous === true, shot: pictureFrom(body?.screenshot) }
  } catch (err) {
    if (isValidationError(err)) return fail(err.message.replace('Photo 1', 'The screenshot'))
    throw err
  }
}

const USED = fail('This reference number was already sent to this mosque', 409)

async function referenceTaken(client, mosqueDbId, reference) {
  const { rows } = await client.query(
    `SELECT id FROM mosque_donations WHERE mosque_id = $1 AND reference = $2 AND status <> 'not_found'`,
    [mosqueDbId, reference],
  )
  return rows.length > 0
}

async function donationById(client, id, options) {
  const { rows } = await client.query(`${SELECT_DONATIONS} WHERE d.id = $1`, [id])
  return rows[0] ? donationFromRow(rows[0], options) : null
}

async function alertMosque(client, mosqueDbId, amount, needTitle) {
  // No donor name here: the app owner gets this when the mosque has no admin.
  await tell(client, await correctionReviewerIds(client, mosqueDbId), mosqueDbId, {
    type: 'donation',
    title: `Donation to check: ${rupees(amount)}`,
    body: `${needTitle}. Check your bank or UPI app, then confirm it.`,
  })
}

/** A donor says they paid. The mosque still has to confirm it. */
export async function reportDonation(client, mosqueDbId, userId, body) {
  const fields = reportFromBody(body)
  if (fields.error) return fields
  if (!(await detailsRow(client, mosqueDbId, 'approved'))) {
    return fail('This mosque does not take donations in the app right now', 409)
  }
  const { rows: needs } = await client.query(
    `SELECT id, title FROM mosque_needs WHERE id::text = $1 AND mosque_id = $2 AND kind = 'fundraising'`,
    [String(body?.needId || ''), mosqueDbId],
  )
  if (!needs[0]) return fail('This need was removed by the mosque', 404)
  const { rows: recent } = await client.query(
    `SELECT id FROM mosque_donations WHERE user_id = $1 AND created_at > $2`,
    [userId, new Date(Date.now() - DAY_MS).toISOString()],
  )
  if (recent.length >= DAILY_LIMIT) return fail('You have sent many donations today. Please try again tomorrow.', 429)
  if (await referenceTaken(client, mosqueDbId, fields.reference)) return USED
  const { rows: users } = await client.query(`SELECT full_name FROM users WHERE id = $1`, [userId])
  if (!users[0]) return fail('Please sign in again', 401)
  const id = randomUUID()
  try {
    await client.query(
      `INSERT INTO mosque_donations (id, mosque_id, need_id, need_title, user_id, donor_name, anonymous, amount, reference, shot_type, shot_data)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        id, mosqueDbId, needs[0].id, needs[0].title, userId,
        fields.anonymous ? '' : String(users[0].full_name || '').slice(0, 160),
        fields.anonymous, fields.amount, fields.reference, fields.shot?.type || '', fields.shot?.data || '',
      ],
    )
  } catch (err) {
    if (isDuplicate(err)) return USED
    throw err
  }
  await alertMosque(client, mosqueDbId, fields.amount, needs[0].title)
  await pruneScreenshots(client)
  return { donation: await donationById(client, id) }
}

/** After "Not found" the donor can correct the amount or reference and send it again. */
export async function resendDonation(client, id, userId, body) {
  const fields = reportFromBody(body)
  if (fields.error) return fields
  const { rows: own } = await client.query(
    `SELECT id, mosque_id, need_title FROM mosque_donations WHERE id = $1 AND user_id = $2 AND status = 'not_found'`,
    [id, userId],
  )
  const late = fail('This donation cannot be changed now', 409)
  if (!own[0]) return late
  if (await referenceTaken(client, own[0].mosque_id, fields.reference)) return USED
  try {
    const { rowCount } = await client.query(
      `UPDATE mosque_donations SET amount = $2, reference = $3, status = 'pending', decided_at = NULL, decided_by = NULL
       WHERE id = $1 AND status = 'not_found'`,
      [id, fields.amount, fields.reference],
    )
    if (!rowCount) return late
  } catch (err) {
    if (isDuplicate(err)) return USED
    throw err
  }
  if (fields.shot) {
    await client.query(`UPDATE mosque_donations SET shot_type = $2, shot_data = $3 WHERE id = $1`, [id, fields.shot.type, fields.shot.data])
  }
  await alertMosque(client, own[0].mosque_id, fields.amount, own[0].need_title)
  return { donation: await donationById(client, id) }
}

export async function donationsOfUser(client, userId) {
  const { rows } = await client.query(`${SELECT_DONATIONS} WHERE d.user_id = $1 ORDER BY d.created_at DESC LIMIT 100`, [userId])
  return rows.map((row) => donationFromRow(row))
}

/** Waiting donations first, then the newest decided ones, with the mosque's totals. */
export async function donationsOfMosque(client, mosqueDbId, options) {
  await pruneScreenshots(client)
  const { rows: waiting } = await client.query(
    `${SELECT_DONATIONS} WHERE d.mosque_id = $1 AND d.status = 'pending' ORDER BY d.created_at LIMIT 200`,
    [mosqueDbId],
  )
  const { rows: decided } = await client.query(
    `${SELECT_DONATIONS} WHERE d.mosque_id = $1 AND d.status <> 'pending' ORDER BY d.decided_at DESC LIMIT 50`,
    [mosqueDbId],
  )
  const { rows: sums } = await client.query(
    `SELECT status, COUNT(*) AS n, SUM(amount) AS total FROM mosque_donations WHERE mosque_id = $1 GROUP BY status`,
    [mosqueDbId],
  )
  const of = (status) => sums.find((r) => r.status === status)
  return {
    donations: [...waiting, ...decided].map((row) => donationFromRow(row, options)),
    received: Number(of('received')?.total || 0),
    receivedCount: Number(of('received')?.n || 0),
    pendingCount: Number(of('pending')?.n || 0),
  }
}

export async function donationScreenshot(client, mosqueDbId, id) {
  const { rows } = await client.query(`SELECT shot_type, shot_data FROM mosque_donations WHERE id = $1 AND mosque_id = $2`, [id, mosqueDbId])
  return dataUrl(rows[0]?.shot_type, rows[0]?.shot_data)
}

/** "Fahimabad Masjid" gives FM; a name without Latin letters gives R. */
function receiptPrefix(name) {
  const words = String(name).split(/[^A-Za-z]+/).filter(Boolean)
  return words.map((word) => word[0].toUpperCase()).join('').slice(0, 3) || 'R'
}

/** Numbers the receipt once per mosque: FM-0001, FM-0002… Returns false when it was already sent. */
async function issueReceipt(client, mosqueDbId, id, mosqueName) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const { rows } = await client.query(`SELECT MAX(receipt_seq) AS last FROM mosque_donations WHERE mosque_id = $1`, [mosqueDbId])
    const seq = Number(rows[0]?.last || 0) + 1
    try {
      const { rowCount } = await client.query(
        `UPDATE mosque_donations SET receipt_seq = $2, receipt_no = $3, receipt_sent_at = NOW()
         WHERE id = $1 AND status = 'received' AND receipt_seq IS NULL`,
        [id, seq, `${receiptPrefix(mosqueName)}-${String(seq).padStart(4, '0')}`],
      )
      return rowCount > 0
    } catch (err) {
      // Another admin took this number at the same moment; take the next one.
      if (!isDuplicate(err)) throw err
    }
  }
  throw new Error('Could not number the receipt')
}

/** The mosque's decision. Only the first of two quick taps counts, so the donor is told once. */
export async function decideDonation(client, mosqueDbId, id, action, { userId, sendReceipt = false, hideDonor = false }) {
  const { rows } = await client.query(`${SELECT_DONATIONS} WHERE d.id = $1 AND d.mosque_id = $2`, [id, mosqueDbId])
  const row = rows[0]
  if (!row) return fail('Donation not found', 404)
  const about = `${rupees(row.amount)} for ${row.need_title}`
  const late = fail('This donation was already handled. Refresh the list.', 409)
  const tellDonor = (title, body) => tell(client, [row.user_id], mosqueDbId, { type: 'receipt', title, body })

  if (action === 'received') {
    let changed
    try {
      changed = await client.query(
        `UPDATE mosque_donations SET status = 'received', decided_by = $2, decided_at = NOW()
         WHERE id = $1 AND status IN ('pending', 'not_found')`,
        [id, userId],
      )
    } catch (err) {
      if (isDuplicate(err)) return fail('Another donation with this reference number is already on the list', 409)
      throw err
    }
    if (!changed.rowCount) return late
    const sent = sendReceipt && (await issueReceipt(client, mosqueDbId, id, row.mosque_name))
    await tellDonor(
      `${row.mosque_name} received your donation`,
      sent ? `${about}. Your receipt is ready.` : `${about}. JazakAllah khair.`,
    )
  } else if (action === 'receipt') {
    if (row.status !== 'received' || !(await issueReceipt(client, mosqueDbId, id, row.mosque_name))) return late
    await tellDonor(`Receipt from ${row.mosque_name}`, `${about}. Your receipt is ready.`)
  } else {
    // The donor may already have shared a receipt, so a donation with one can no longer be taken back.
    const { rowCount } = await client.query(
      `UPDATE mosque_donations SET status = 'not_found', decided_by = $2, decided_at = NOW()
       WHERE id = $1 AND status IN ('pending', 'received') AND receipt_seq IS NULL`,
      [id, userId],
    )
    if (!rowCount) return late
    await tellDonor(
      `${row.mosque_name} could not find your payment yet`,
      `${about}. Please check the amount and the 12-digit reference number, then send it again.`,
    )
  }
  await pruneScreenshots(client)
  return { donation: await donationById(client, id, { hideDonor }) }
}

/** Confirmed totals per mosque for the app owner. Never includes who gave. */
export async function donationTotals(client) {
  const { rows } = await client.query(
    `SELECT mosque_id, status, COUNT(*) AS n, SUM(amount) AS total FROM mosque_donations GROUP BY mosque_id, status`,
  )
  const { rows: mosques } = await client.query(
    `SELECT DISTINCT m.id, COALESCE(m.legacy_id::text, m.id::text) AS public_id, m.name, m.city
     FROM mosques m INNER JOIN mosque_donations d ON d.mosque_id = m.id`,
  )
  return mosques
    .map((m) => {
      const of = (status) => rows.find((r) => String(r.mosque_id) === String(m.id) && r.status === status)
      return {
        mosqueId: String(m.public_id),
        mosqueName: m.name,
        city: m.city || '',
        received: Number(of('received')?.total || 0),
        receivedCount: Number(of('received')?.n || 0),
        pendingCount: Number(of('pending')?.n || 0),
        notFoundCount: Number(of('not_found')?.n || 0),
      }
    })
    .sort((a, b) => b.received - a.received)
}

/** When an account is deleted the mosque keeps its totals, without the donor's name or screenshots. */
export async function forgetDonor(client, userId) {
  await client.query(
    `UPDATE mosque_donations SET donor_name = '', anonymous = TRUE, shot_type = '', shot_data = '' WHERE user_id = $1`,
    [userId],
  )
}
