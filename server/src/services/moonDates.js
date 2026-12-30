/** Ramadan and both Eids: the day each is expected in India, until the app owner confirms it once the moon is sighted. */

/** Each shows in the app from this many days before. */
export const DAYS_AHEAD = 10
const DAY_MS = 24 * 60 * 60 * 1000

const HIJRI = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
  day: 'numeric', month: 'numeric', year: 'numeric', timeZone: 'UTC',
})
const EVENTS = { '9-1': 'ramadan', '10-1': 'fitr', '12-10': 'adha' }

/** Days are kept as "2027-03-10", with no time zone to shift them. */
export const addDays = (ymd, days) => new Date(Date.parse(`${ymd}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
export const daysBetween = (from, to) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
const todayInIndia = (now) => new Date(now.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10)
const clamp = (day, first, last) => (day < first ? first : day > last ? last : day)

/** Testing only, never on the live server: EID_PREVIEW=true puts Eid three days away, RAMADAN_PREVIEW=true makes today day 9. */
const preview = (name) => process.env[name] === 'true' && process.env.NODE_ENV !== 'production'

function previewYear(today) {
  if (preview('EID_PREVIEW')) return { ramadan: addDays(today, -27), fitr: addDays(today, 3) }
  if (preview('RAMADAN_PREVIEW')) return { ramadan: addDays(today, -8), fitr: addDays(today, 22) }
  return null
}

/** Expected days by Hijri year, from the Ramadan that may still be running to over a year ahead. */
function expectedYears(today) {
  const years = new Map()
  for (let i = -45; i <= 400; i++) {
    const day = addDays(today, i)
    const parts = Object.fromEntries(HIJRI.formatToParts(new Date(`${day}T00:00:00Z`)).map((p) => [p.type, p.value]))
    const event = EVENTS[`${parts.month}-${parts.day}`]
    if (!event) continue
    // The calendar follows Makkah. The moon is usually sighted a day later in India.
    years.set(parts.year, { ...years.get(parts.year), [event]: addDays(day, 1) })
  }
  return years
}

/**
 * `eid` is the one to show now, or null, and `nextEid` the coming one. `ramadan` is the one running or coming.
 * `days` are those the owner may pick. Ramadan always comes out as 29 or 30 days.
 */
export async function moonDates(client, now = new Date()) {
  const today = todayInIndia(now)
  const { rows } = await client.query(`SELECT eid_key, day FROM eid_dates`)
  const saved = new Map(rows.map((r) => [r.eid_key, r.day]))
  // A preview date saved on an earlier day is no use any more.
  const savedNear = (key, expected) => (saved.has(key) && Math.abs(daysBetween(expected, saved.get(key))) <= 2 ? saved.get(key) : null)

  const eids = []
  const ramadans = []
  const add = (expected, keys) => {
    const start = expected.ramadan && savedNear(keys.ramadan, expected.ramadan)
    const fitr = expected.fitr && savedNear(keys.fitr, expected.fitr)
    const around = (day) => [addDays(day, -1), day, addDays(day, 1)]
    let fitrDay = fitr || expected.fitr
    if (expected.ramadan) {
      const startDay = start || (fitr ? clamp(expected.ramadan, addDays(fitr, -30), addDays(fitr, -29)) : expected.ramadan)
      fitrDay = fitr || clamp(expected.fitr || addDays(startDay, 30), addDays(startDay, 29), addDays(startDay, 30))
      ramadans.push({
        key: keys.ramadan, date: startDay, expected: expected.ramadan, confirmed: Boolean(start),
        eid: fitrDay, eidConfirmed: Boolean(fitr),
        days: fitr ? [addDays(fitr, -30), addDays(fitr, -29)] : around(expected.ramadan),
      })
    }
    if (fitrDay) {
      eids.push({
        key: keys.fitr, kind: 'fitr', date: fitrDay, expected: expected.fitr || fitrDay, confirmed: Boolean(fitr),
        days: (start ? [addDays(start, 29), addDays(start, 30)] : around(expected.fitr || fitrDay)).filter((day) => day >= today),
      })
    }
    if (expected.adha) {
      const adha = savedNear(keys.adha, expected.adha)
      eids.push({
        key: keys.adha, kind: 'adha', date: adha || expected.adha, expected: expected.adha, confirmed: Boolean(adha),
        days: around(expected.adha).filter((day) => day >= today),
      })
    }
  }
  const test = previewYear(today)
  if (test) add(test, { ramadan: 'preview-ramadan', fitr: 'preview' })
  for (const [year, expected] of expectedYears(today)) {
    add(expected, { ramadan: `${year}-ramadan`, fitr: `${year}-fitr`, adha: `${year}-adha` })
  }

  const nextEid = eids.find((eid) => eid.date >= today) || null
  return {
    today,
    nextEid,
    eid: nextEid && daysBetween(today, nextEid.date) <= DAYS_AHEAD ? nextEid : null,
    // Kept past the 30th day, so apps know a day after Eid is not a fast.
    ramadan: ramadans.find((r) => today <= addDays(r.date, 30)) || null,
  }
}

/** Saves the day the owner chose for one of the dates above. */
export async function saveMoonDate(client, key, day, userId) {
  await client.query(`DELETE FROM eid_dates WHERE eid_key = $1`, [key])
  await client.query(`INSERT INTO eid_dates (eid_key, day, confirmed_by) VALUES ($1, $2, $3)`, [key, day, userId])
}
