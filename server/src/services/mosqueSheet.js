/**
 * The mosque list as an Excel file: download it, fill it in, check the changes, save, undo.
 *
 * Every mosque is compared as plain text, one value per column ("show" below), so the file,
 * the check screen and undo all speak the same language. A blank cell never wipes anything.
 */
import { createHash, randomUUID } from 'node:crypto'
import ExcelJS from 'exceljs'
import { MOSQUE_SCHOOLS } from './mosqueCorrections.js'
import { savePeople } from './mosques.js'
import { markTimesChecked } from './timesCheck.js'

const PRAYERS = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha']
/** "Sunni" is what many mosques have saved; the exact group is better but this stays allowed. */
const SCHOOLS = [...MOSQUE_SCHOOLS, 'Sunni']
const SCHOOL_ALIASES = {
  shia: 'Jafri',
  'shia (jafri)': 'Jafri',
  deoband: 'Deobandi',
  'barelvi (ahle sunnat)': 'Barelvi',
  'hanafi · barelvi': 'Barelvi',
  'hanafi · deobandi': 'Deobandi',
  'ahle hadith': 'Ahle Hadees',
  shafi: "Shafi'i",
}
const MAX_ROWS = 5000
const EXTRA_ROWS = 300
/** Two rows with one name this close together are the same mosque. */
const SAME_PLACE_M = 150
const FAR_FROM_CITY_M = 100_000

// ---------- small helpers ----------

const clean = (value) => String(value ?? '').replace(/\s+/g, ' ').trim()

function list(raw) {
  if (Array.isArray(raw)) return raw
  try {
    const parsed = JSON.parse(raw || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function metres(a, b) {
  const lat = (a.lat - b.lat) * 111_320
  const lng = (a.lng - b.lng) * 111_320 * Math.cos((a.lat * Math.PI) / 180)
  return Math.hypot(lat, lng)
}

function schoolName(value) {
  const key = clean(value).toLowerCase().replace(/[’`]/g, "'")
  return SCHOOL_ALIASES[key] ?? SCHOOLS.find((s) => s.toLowerCase() === key) ?? null
}

function minutes(text) {
  const m = /^(\d{1,2}):(\d{2}) ([AP])M$/.exec(text || '')
  if (!m) return null
  return (Number(m[1]) % 12) * 60 + Number(m[2]) + (m[3] === 'P' ? 720 : 0)
}

/** "5:10 am", "5.10AM" and "17:10" all become "5:10 AM" style. Null when it cannot be read safely. */
function cleanTime(text) {
  const m = /^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(?:([ap])\.?\s?m\.?)?$/i.exec(clean(text))
  if (!m) return null
  let hour = Number(m[1])
  if (Number(m[2]) > 59) return null
  let half = m[3]?.toUpperCase()
  if (half) {
    if (hour < 1 || hour > 12) return null
  } else {
    // Without AM or PM only a 24-hour time is certain.
    if (hour > 23 || (hour > 0 && hour < 13)) return null
    half = hour >= 12 ? 'P' : 'A'
    hour = hour % 12 || 12
  }
  return `${hour}:${m[2]} ${half}M`
}

// ---------- columns ----------

const ok = (value) => ({ value })
const bad = (error) => ({ error })

const textField = (max, min = 1) => (text) => {
  if (text.length < min) return bad('is too short')
  return text.length > max ? bad(`is longer than ${max} letters`) : ok(text)
}

function phoneField(text) {
  const digits = text.replace(/\D/g, '')
  if (!/^[\d\s+()/-]+$/.test(text) || digits.length < 8 || digits.length > 13) return bad(`"${text}" is not a phone number`)
  return ok(text)
}

const numberField = (min, max, message) => (text) => {
  const n = Number(text)
  return text !== '' && Number.isFinite(n) && n >= min && n <= max ? ok(String(n)) : bad(message(text))
}

/** `from` and `to` are the hours a time for this prayer can fall in. */
const timeField = (from, to) => (text) => {
  const value = cleanTime(text)
  if (!value) return bad(`"${text}" is not a time. Type it like 5:10 AM`)
  const at = minutes(value)
  return at >= from * 60 && at <= to * 60 ? ok(value) : bad(`${value} looks wrong. Check AM and PM`)
}

const PRAYER_HOURS = { Fajr: [3, 8], Dhuhr: [11.5, 16], Asr: [14, 19], Maghrib: [16.5, 20.5], Isha: [17.5, 23.99] }

const FACILITIES = [
  ['Women section', 'Women section', /women|ladies/i],
  ['Two-wheeler parking', 'Two-wheeler parking', /two.?wheel/i],
  ['Four-wheeler parking', 'Four-wheeler parking', /four.?wheel/i],
  ['Chairs available', 'Chairs available', /chairs/i],
  ['Drinking water', 'Drinking water', /drinking/i],
  ['Wudu area', 'Wudu Area', /wudu|wazu/i],
  ['Wheelchair access', 'Wheelchair access', /wheelchair/i],
  ['Washroom', 'Washroom', /washroom|toilet|restroom/i],
]
const facilitiesOf = (m) => (Array.isArray(m.facilities) ? m.facilities : []).map(String)
const isListedFacility = (name) => FACILITIES.some(([, , match]) => match.test(name))

function yesNoField(text) {
  if (/^(yes|y)$/i.test(text)) return ok('Yes')
  if (/^(no|n)$/i.test(text)) return ok('No')
  return bad(`"${text}" should be Yes or No`)
}

const lead = (people, name, mobile) => {
  const first = list(people)[0]
  return { name: first?.name || name || '', mobile: first?.mobile || mobile || '' }
}
const imamOf = (m) => lead(m.imams, m.imam, m.imam_mobile)
const moazzinOf = (m) => lead(m.moazzins, m.moazzin_name, m.moazzin_mobile)
const jumaOf = (m) => list(m.juma_sessions)[0] ?? { khutba: m.juma_khutba, namaz: m.juma_namaz }

/** The city alone is not an address, so it shows as blank and gets flagged. */
const onlyCity = (m, value) => clean(value).replace(/, India$/, '') === clean(m.city)

const FIELDS = [
  { key: 'name', header: 'Name', width: 34, group: 'place', show: (m) => m.name, parse: textField(255, 2) },
  { key: 'address', header: 'Address', width: 52, group: 'place', show: (m) => (onlyCity(m, m.address) ? '' : m.address), parse: textField(500, 4) },
  { key: 'area', header: 'Area', width: 22, group: 'place', show: (m) => (clean(m.area) === clean(m.city) ? '' : m.area), parse: textField(255, 2) },
  { key: 'city', header: 'City', width: 14, group: 'place', show: (m) => m.city, parse: textField(128, 2) },
  { key: 'lat', header: 'Latitude', width: 12, group: 'place', show: (m) => m.lat, parse: numberField(6, 38, (v) => `"${v}" is not a latitude in India`) },
  { key: 'lng', header: 'Longitude', width: 12, group: 'place', show: (m) => m.lng, parse: numberField(68, 98, (v) => `"${v}" is not a longitude in India`) },
  { key: 'phone', header: 'Phone', width: 19, group: 'place', show: (m) => m.phone, parse: phoneField },
  {
    key: 'sect',
    header: 'School or group',
    width: 17,
    group: 'place',
    show: (m) => schoolName(m.sect) ?? m.sect,
    parse: (text) => (schoolName(text) ? ok(schoolName(text)) : bad(`"${text}" is not in the list`)),
  },
  {
    key: 'capacity',
    header: 'Capacity',
    width: 11,
    group: 'place',
    show: (m) => m.capacity || '',
    parse: (text) => (/^\d+$/.test(text) && Number(text) > 0 && Number(text) <= 200000 ? ok(String(Number(text))) : bad(`"${text}" is not a number of people`)),
  },
  { key: 'imamName', header: 'Imam name', width: 24, group: 'people', show: (m) => imamOf(m).name, parse: textField(120, 2) },
  { key: 'imamMobile', header: 'Imam mobile', width: 17, group: 'people', show: (m) => imamOf(m).mobile, parse: phoneField },
  { key: 'moazzinName', header: "Mo'azzin name", width: 24, group: 'people', show: (m) => moazzinOf(m).name, parse: textField(120, 2) },
  { key: 'moazzinMobile', header: "Mo'azzin mobile", width: 17, group: 'people', show: (m) => moazzinOf(m).mobile, parse: phoneField },
  ...PRAYERS.flatMap((p) => [
    { key: `${p}Azan`, header: `${p} azan`, width: 13, group: 'times', show: (m) => m.times?.[p]?.azan, parse: timeField(...PRAYER_HOURS[p]) },
    { key: `${p}Namaz`, header: `${p} namaz`, width: 14, group: 'times', show: (m) => m.times?.[p]?.jamat, parse: timeField(...PRAYER_HOURS[p]) },
  ]),
  { key: 'jumaKhutba', header: 'Juma khutba', width: 13, group: 'times', show: (m) => jumaOf(m).khutba, parse: timeField(11.5, 16) },
  { key: 'jumaNamaz', header: 'Juma namaz', width: 13, group: 'times', show: (m) => jumaOf(m).namaz, parse: timeField(11.5, 16) },
  ...FACILITIES.map(([header, name, match]) => ({
    key: `has:${name}`,
    header,
    width: 15,
    group: 'facilities',
    show: (m) => (facilitiesOf(m).some((f) => match.test(f)) ? 'Yes' : ''),
    parse: yesNoField,
  })),
  {
    key: 'otherFacilities',
    header: 'Other facilities',
    width: 32,
    group: 'facilities',
    show: (m) => facilitiesOf(m).filter((f) => !isListedFacility(f)).join(', '),
    parse: (text) => {
      const names = [...new Set(text.split(',').map(clean).filter(Boolean))]
      if (names.some((n) => n.length > 60) || names.length > 20) return bad('has a name that is too long, or too many names')
      return ok(names.join(', '))
    },
  },
  { key: 'nameHi', header: 'Name (Hindi)', width: 30, group: 'place', show: (m) => m.name_hi, parse: textField(255) },
  { key: 'nameUr', header: 'Name (Urdu)', width: 30, group: 'place', show: (m) => m.name_ur, parse: textField(255) },
  { key: 'nameAr', header: 'Name (Arabic)', width: 30, group: 'place', show: (m) => m.name_ar, parse: textField(255) },
]
const FIELD = Object.fromEntries(FIELDS.map((f) => [f.key, f]))

/** A facility that is not there shows as blank, so "No" and blank mean the same. */
const same = (key, a, b) => {
  const [x, y] = [clean(a), clean(b)].map((v) => (key.startsWith('has:') && v === 'No' ? '' : v))
  if ((key === 'lat' || key === 'lng') && x && y) return Math.abs(Number(x) - Number(y)) < 1e-6
  return x === y
}

const showAll = (m) => Object.fromEntries(FIELDS.map((f) => [f.key, clean(f.show(m))]))

// ---------- reading the database ----------

/** Every mosque with its times, and the ID it has in the file. */
async function loadMosques(client) {
  const { rows } = await client.query('SELECT * FROM mosques')
  const { rows: times } = await client.query('SELECT mosque_id, prayer_name, azan, jamat FROM mosque_timings')
  const byId = new Map(rows.map((m) => [String(m.id), m]))
  for (const m of rows) m.times = {}
  for (const t of times) {
    const m = byId.get(String(t.mosque_id))
    if (m) m.times[t.prayer_name] = { azan: t.azan || '', jamat: t.jamat || '' }
  }
  const uses = new Map()
  for (const m of rows) uses.set(m.legacy_id, (uses.get(m.legacy_id) ?? 0) + 1)
  for (const m of rows) m.sheetId = m.legacy_id && uses.get(m.legacy_id) === 1 ? String(m.legacy_id) : String(m.id)
  return rows
}

/** What looks wrong or missing on each mosque, for the "To check" column. */
function checksFor(mosques) {
  const digits = (m) => String(m.phone || '').replace(/\D/g, '').slice(-10)
  const phones = new Map()
  for (const m of mosques) if (digits(m)) phones.set(digits(m), (phones.get(digits(m)) ?? 0) + 1)
  return (m) => {
    const notes = []
    if (/^\d+$/.test(m.sheetId)) notes.push('Sample details (imam, phone, times): replace')
    if (!FIELD.address.show(m)) notes.push('Full address missing')
    if (/^(mosque|masjid|unnamed.*)$/i.test(clean(m.name))) notes.push('Real name missing')
    const near = mosques.find((x) => x !== m && metres(x, m) < 60)
    if (near) notes.push(`Possible duplicate of ${near.name} (${near.sheetId})`)
    if (digits(m) && phones.get(digits(m)) > 1) notes.push('Same phone as another mosque')
    if (m.sect && !schoolName(m.sect)) notes.push('School not in the list')
    return notes.join('; ')
  }
}

// ---------- writing the file ----------

const FONT = { name: 'Arial', size: 10 }
const COLOR = { id: 'FF5A6676', place: 'FF0F1F2E', people: 'FF28316A', times: 'FF1F6B57', facilities: 'FF8A5A12' }
const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } })
const ID = { key: 'id', header: 'Mosque ID', width: 34, group: 'id' }
const CHECK = { key: 'check', header: 'To check', width: 40, group: 'id' }
const MAP = { key: 'map', header: 'Map', width: 11, group: 'id' }
const COLUMNS = [ID, CHECK, ...FIELDS.slice(0, 6), MAP, ...FIELDS.slice(6)]
const ORIGINAL_SHEET = 'Original'

function headerRow(row, colors) {
  row.height = 30
  row.eachCell((cell, i) => {
    cell.font = { ...FONT, bold: true, color: { argb: 'FFFFFFFF' } }
    cell.fill = solid(colors[i - 1])
    cell.alignment = { vertical: 'middle', wrapText: true }
  })
}

const HELP = [
  ['Fill in', 'The white cells on the Mosques sheet. Leave a cell blank if you do not know it: a blank cell never removes what is saved.'],
  ['Do not change', 'The grey cells: Mosque ID, To check and Map. The ID is how each row finds its mosque again.'],
  ['New mosque', 'Add it below the last row and leave Mosque ID blank. Name, Address, City, Latitude and Longitude are needed.'],
  ['Closed or wrong mosque', 'Keep the row and write CLOSED in the To check cell. It will be hidden from the app.'],
  ['To check', 'Says what looks wrong or missing. Filter this column to work through one problem at a time.'],
  ['Times', 'Type them like 5:10 AM or 1:30 PM.'],
  ['School or group', 'Pick from the list. Jafri shows in the app as "Shia (Jafri)". If a mosque says only "Sunni", please change it to the exact group if you know it.'],
  ['Facilities', 'Pick Yes or No. Blank means not known.'],
  ['When you are done', 'Save the file, then upload it in App admin, Mosque list. You see every change before anything is saved.'],
]
const EXAMPLE = [
  ['Name', 'Example Masjid'],
  ['Address', '12 Station Road, Example Nagar, Thane, Maharashtra 400601'],
  ['City', 'Thane'],
  ['Phone', '98765 43210'],
  ['School or group', 'Hanafi'],
  ['Fajr azan', '5:50 AM'],
  ['Fajr namaz', '6:10 AM'],
  ['Wudu area', 'Yes'],
]

/** `rows`: { id, check, values }. `originals`: values by ID, so an upload knows which cells were edited. */
async function buildWorkbook(rows, originals) {
  const wb = new ExcelJS.Workbook()

  const help = wb.addWorksheet('How to fill', { views: [{ showGridLines: false }] })
  help.getColumn(1).width = 26
  help.getColumn(2).width = 92
  const line = (a, b, font = {}) => {
    const row = help.addRow([a, b])
    row.eachCell((cell) => {
      cell.font = { ...FONT, ...font }
      cell.alignment = { vertical: 'top', wrapText: true }
    })
    row.getCell(1).font = { ...FONT, bold: true, ...font }
  }
  line('PrayNow mosque list', '', { size: 15 })
  help.addRow([])
  for (const [a, b] of HELP) line(a, b)
  help.addRow([])
  line('Example of a filled row', '')
  for (const [a, b] of EXAMPLE) line(a, b, { color: { argb: 'FF5A6676' } })

  const ws = wb.addWorksheet('Mosques', { views: [{ state: 'frozen', xSplit: 3, ySplit: 1 }] })
  COLUMNS.forEach((c, i) => {
    ws.getColumn(i + 1).width = c.width
  })
  headerRow(ws.addRow(COLUMNS.map((c) => c.header)), COLUMNS.map((c) => COLOR[c.group]))
  const numeric = new Set(['lat', 'lng', 'capacity'])
  const cellValue = (row, key) => {
    if (key === 'id') return row.id || null
    if (key === 'check') return row.check || null
    const value = row.values[key]
    if (key === 'map') {
      const { lat, lng } = row.values
      return lat && lng ? { text: 'Open map', hyperlink: `https://www.google.com/maps?q=${lat},${lng}` } : null
    }
    if (!value) return null
    return numeric.has(key) && Number.isFinite(Number(value)) ? Number(value) : value
  }
  for (const row of rows) ws.addRow(COLUMNS.map((c) => cellValue(row, c.key)))
  const last = rows.length + 1 + EXTRA_ROWS
  for (let r = 2; r <= last; r++) {
    COLUMNS.forEach((c, i) => {
      const cell = ws.getCell(r, i + 1)
      const grey = c.group === 'id'
      cell.font = c === MAP ? { ...FONT, color: { argb: 'FF1155CC' }, underline: true } : { ...FONT, color: { argb: grey ? 'FF5A6676' : 'FF000000' } }
      cell.alignment = { vertical: 'top', wrapText: c === CHECK || c.key === 'address' }
      if (grey) cell.fill = solid('FFF1F3F6')
      // Text format stops Excel from turning times and phone numbers into something else.
      if (c === ID || c.group === 'times' || /phone|mobile/i.test(c.key)) cell.numFmt = '@'
      if (c.key === 'lat' || c.key === 'lng') cell.numFmt = '0.000000'
    })
  }
  const letter = (key) => ws.getColumn(COLUMNS.findIndex((c) => c.key === key) + 1).letter
  const validate = (key, rule) =>
    ws.dataValidations.add(`${letter(key)}2:${letter(key)}${last}`, { allowBlank: true, showErrorMessage: true, ...rule })
  validate('sect', { type: 'list', formulae: [`"${SCHOOLS.join(',')}"`], errorStyle: 'warning', error: 'Please pick one from the list, or leave it blank if not known.' })
  for (const [, name] of FACILITIES) validate(`has:${name}`, { type: 'list', formulae: ['"Yes,No"'], error: 'Yes, No or blank' })
  ws.autoFilter = { from: 'A1', to: { row: rows.length + 1, column: COLUMNS.length } }

  const original = wb.addWorksheet(ORIGINAL_SHEET, { state: 'veryHidden' })
  original.addRow([ID.header, ...FIELDS.map((f) => f.header)])
  for (const [id, values] of originals) original.addRow([id, ...FIELDS.map((f) => values[f.key] || null)])

  wb.views = [{ activeTab: 1, firstSheet: 0, visibility: 'visible' }]
  return Buffer.from(await wb.xlsx.writeBuffer())
}

export async function exportMosqueSheet(client) {
  const mosques = (await loadMosques(client)).filter((m) => m.is_active !== false)
  mosques.sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name))
  const check = checksFor(mosques)
  const rows = mosques.map((m) => ({ id: m.sheetId, check: check(m), values: showAll(m) }))
  return buildWorkbook(rows, new Map(rows.map((r) => [r.id, r.values])))
}

// ---------- reading the file ----------

export class SheetError extends Error {}

/** A cell as the text a person sees. Excel may have turned a typed time into a date or a fraction of a day. */
function cellText(cell, isTime) {
  let v = cell.value
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v || 'formula' in v || 'sharedFormula' in v) v = v.result ?? ''
    else if ('richText' in v) v = v.richText.map((part) => part.text).join('')
    else if ('text' in v) v = typeof v.text === 'object' ? (v.text?.richText ?? []).map((part) => part.text).join('') : v.text
  }
  if (v && typeof v === 'object' && 'error' in v) return String(v.error)
  const clock = (total) => {
    const at = Math.round(total) % 1440
    const hour = Math.floor(at / 60)
    return `${hour % 12 || 12}:${String(at % 60).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`
  }
  if (v instanceof Date) return isTime ? clock(v.getUTCHours() * 60 + v.getUTCMinutes()) : v.toISOString().slice(0, 10)
  if (isTime && typeof v === 'number' && v >= 0 && v < 1) return clock(v * 1440)
  return clean(v)
}

function columnsOf(ws) {
  const byHeader = new Map()
  ws.getRow(1).eachCell((cell, i) => byHeader.set(clean(cellText(cell, false)).toLowerCase(), i))
  return byHeader
}

async function readSheet(base64) {
  const buffer = Buffer.from(String(base64 || ''), 'base64')
  if (buffer.length < 100) throw new SheetError('Choose the filled Excel file')
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buffer)
  } catch {
    throw new SheetError('This file could not be read. Save it as an Excel file (.xlsx) and try again.')
  }
  const ws = wb.worksheets.find((s) => s.name !== ORIGINAL_SHEET && columnsOf(s).has('mosque id'))
  if (!ws) throw new SheetError('This is not the mosque list. Download the list here, fill it in and upload that file.')
  if (ws.rowCount > MAX_ROWS + EXTRA_ROWS) throw new SheetError(`The file has more than ${MAX_ROWS} rows`)

  const read = (sheet) => {
    const columns = columnsOf(sheet)
    const at = (row, header, isTime = false) => {
      const i = columns.get(header.toLowerCase())
      return i ? cellText(row.getCell(i), isTime) : ''
    }
    const out = []
    sheet.eachRow((row, number) => {
      if (number === 1) return
      const values = Object.fromEntries(FIELDS.map((f) => [f.key, at(row, f.header, f.group === 'times')]))
      out.push({ row: number, id: at(row, ID.header), check: at(row, CHECK.header), values })
    })
    return out
  }
  const rows = read(ws).filter((r) => r.id || Object.values(r.values).some(Boolean))
  const hidden = wb.getWorksheet(ORIGINAL_SHEET)
  const originals = hidden ? new Map(read(hidden).map((r) => [r.id, r.values])) : null
  return { rows, originals }
}

// ---------- working out the changes ----------

/** Compares the file with what is saved now. Nothing is written here. */
function planChanges(mosques, { rows, originals }) {
  const byId = new Map()
  for (const m of mosques) {
    byId.set(String(m.id), m)
    byId.set(m.sheetId, m)
  }
  const active = mosques.filter((m) => m.is_active !== false)
  const cities = new Map(active.map((m) => [clean(m.city).toLowerCase(), m.city]))
  const centre = new Map()
  for (const city of cities.values()) {
    const here = active.filter((m) => m.city === city)
    const middle = (key) => here.map((m) => Number(m[key])).sort((a, b) => a - b)[Math.floor(here.length / 2)]
    centre.set(city, { lat: middle('lat'), lng: middle('lng') })
  }

  const changes = []
  const problems = []
  const added = []
  let unchanged = 0

  // An ID pasted on two rows: either could be the wrong one, so neither is saved.
  const rowsById = new Map()
  for (const { row, id } of rows) {
    const key = byId.get(id)?.id
    if (key) rowsById.set(key, [...(rowsById.get(key) ?? []), row])
  }

  for (const item of rows) {
    const { row, id, values } = item
    const mosque = id ? byId.get(id) : null
    const name = values.name || mosque?.name || 'No name'
    const fail = (...messages) => problems.push({ row, name, messages })

    if (id && !mosque) {
      fail('This Mosque ID is not in the app. Download the list again, or clear the ID if it is a new mosque.')
      continue
    }
    const twins = mosque ? rowsById.get(mosque.id).filter((r) => r !== row) : []
    if (twins.length) {
      fail(`The same Mosque ID is on row ${twins.join(', ')}`)
      continue
    }

    if (/^closed$/i.test(item.check)) {
      if (!mosque) fail('CLOSED needs a Mosque ID')
      else if (mosque.is_active === false) unchanged += 1
      else changes.push({ row, kind: 'closed', mosqueId: mosque.id, name: mosque.name, city: mosque.city, fields: [] })
      continue
    }
    if (mosque?.is_active === false) {
      fail('This mosque is already hidden from the app')
      continue
    }

    const now = mosque ? showAll(mosque) : {}
    const before = mosque ? originals?.get(id) : null
    const errors = []
    const fields = []
    for (const field of FIELDS) {
      const typed = values[field.key]
      if (!typed) continue
      // Only cells that were edited count, so an old file cannot undo newer changes made in the app.
      if (before && same(field.key, typed, before[field.key])) continue
      if (same(field.key, typed, now[field.key])) continue
      let result = field.parse(typed)
      if (!result.error && field.key === 'city') {
        const city = cities.get(result.value.toLowerCase())
        result = city ? ok(city) : bad(`"${typed}" is not a city in the app yet`)
      }
      if (result.error) errors.push(`${field.header}: ${result.error}`)
      else if (!same(field.key, result.value, now[field.key])) {
        fields.push({ key: field.key, label: field.header, old: now[field.key] || '', new: result.value })
      }
    }

    const set = Object.fromEntries(fields.map((f) => [f.key, f.new]))
    const next = { ...now, ...set }
    if (!mosque) {
      for (const key of ['name', 'address', 'city', 'lat', 'lng']) {
        if (!values[key]) errors.push(`${FIELD[key].header}: needed for a new mosque`)
      }
    }
    if (set.imamMobile && !next.imamName) errors.push('Imam mobile: add the imam name too')
    if (set.moazzinMobile && !next.moazzinName) errors.push("Mo'azzin mobile: add the mo'azzin name too")
    for (const p of PRAYERS) {
      const [azan, namaz] = [minutes(next[`${p}Azan`]), minutes(next[`${p}Namaz`])]
      if ((set[`${p}Azan`] || set[`${p}Namaz`]) && azan != null && namaz != null && azan > namaz) {
        errors.push(`${p}: azan is after namaz`)
      }
    }
    const place = { lat: Number(next.lat), lng: Number(next.lng) }
    if (!errors.length && (set.lat || set.lng || set.city) && metres(place, centre.get(next.city)) > FAR_FROM_CITY_M) {
      errors.push(`Latitude and Longitude: this place is far from ${next.city}`)
    }
    if (!mosque && !errors.length) {
      const twin = [...active, ...added].find(
        (m) => clean(m.name).toLowerCase() === clean(next.name).toLowerCase() && metres(m, place) < SAME_PLACE_M,
      )
      if (twin) errors.push('This mosque is already in the list')
      else added.push({ name: next.name, ...place })
    }

    if (errors.length) fail(...errors)
    else if (!fields.length) unchanged += 1
    else changes.push({ row, kind: mosque ? 'changed' : 'new', mosqueId: mosque?.id ?? null, name: mosque?.name ?? next.name, city: next.city, fields })
  }

  for (const change of changes) {
    // Sent back when saving, so only what was on the check screen can be saved.
    change.token = createHash('sha1').update(JSON.stringify([change.kind, change.mosqueId, change.fields])).digest('hex').slice(0, 16)
  }
  return { changes, problems, unchanged, hasOriginals: Boolean(originals) }
}

export async function previewMosqueSheet(client, file) {
  const sheet = await readSheet(file)
  const plan = planChanges(await loadMosques(client), sheet)
  return { ...plan, changes: plan.changes.map(({ mosqueId, ...change }) => change) }
}

/** The rows that could not be saved, as a smaller file with the reason in "To check". */
export async function problemRowsSheet(client, file) {
  const sheet = await readSheet(file)
  const mosques = await loadMosques(client)
  const { problems } = planChanges(mosques, sheet)
  const why = new Map(problems.map((p) => [p.row, p.messages.join('; ')]))
  const rows = sheet.rows.filter((r) => why.has(r.row)).map((r) => ({ ...r, check: why.get(r.row) }))
  const saved = new Map(mosques.map((m) => [m.sheetId, m]))
  const originals = new Map()
  for (const { id } of rows) {
    const values = sheet.originals?.get(id) ?? (saved.has(id) ? showAll(saved.get(id)) : null)
    if (values) originals.set(id, values)
  }
  return buildWorkbook(rows, originals)
}

// ---------- saving ----------

/** Writes the given column values on one mosque. An empty value (only from undo) clears it. */
async function writeFields(client, mosque, set) {
  const has = (key) => Object.prototype.hasOwnProperty.call(set, key)
  const sets = []
  const params = [mosque.id]
  const put = (column, value) => {
    params.push(value)
    sets.push(`${column} = $${params.length}`)
  }
  const city = set.city || mosque.city
  if (has('name')) put('name', set.name)
  if (has('city')) put('city', city)
  if (has('address')) put('address', set.address || city)
  if (has('area')) put('area', set.area || city)
  if (has('lat')) put('lat', Number(set.lat))
  if (has('lng')) put('lng', Number(set.lng))
  if (has('phone')) put('phone', set.phone || null)
  if (has('sect')) put('sect', set.sect || null)
  if (has('capacity')) put('capacity', Number(set.capacity) || 0)
  if (has('nameHi')) put('name_hi', set.nameHi)
  if (has('nameUr')) put('name_ur', set.nameUr)
  if (has('nameAr')) put('name_ar', set.nameAr)

  const listed = FACILITIES.filter(([, name]) => has(`has:${name}`))
  if (listed.length || has('otherFacilities')) {
    let facilities = facilitiesOf(mosque)
    for (const [, name, match] of listed) {
      facilities = facilities.filter((f) => !match.test(f))
      if (set[`has:${name}`] === 'Yes') facilities.push(name)
    }
    if (has('otherFacilities')) {
      facilities = [...facilities.filter(isListedFacility), ...set.otherFacilities.split(',').map(clean).filter(Boolean)]
    }
    facilities = [...new Set(facilities)]
    put('facilities', facilities)
    // The mosque admin's list of features, with its own on and off switches.
    const options = (Array.isArray(mosque.facility_options) ? mosque.facility_options : []).map(String)
    if (options.length) put('facility_options', [...new Set([...options, ...facilities])])
  }

  if (has('jumaKhutba') || has('jumaNamaz')) {
    const sessions = list(mosque.juma_sessions)
    const first = { azan: '', ...jumaOf(mosque) }
    if (has('jumaKhutba')) first.khutba = set.jumaKhutba
    if (has('jumaNamaz')) first.namaz = set.jumaNamaz
    put('juma_sessions', JSON.stringify([first, ...sessions.slice(1)]))
    put('juma_khutba', first.khutba || null)
    put('juma_namaz', first.namaz || null)
  }
  if (sets.length) await client.query(`UPDATE mosques SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, params)

  const people = {}
  const person = (body, nameKey, mobileKey, saved, current, photo) => {
    if (!has(nameKey) && !has(mobileKey)) return
    const all = list(saved)
    const first = { photo: photo || '', ...current, ...all[0] }
    if (has(nameKey)) first.name = set[nameKey]
    if (has(mobileKey)) first.mobile = set[mobileKey]
    people[body] = [first, ...all.slice(1)]
  }
  person('imams', 'imamName', 'imamMobile', mosque.imams, imamOf(mosque), mosque.imam_photo)
  person('moazzins', 'moazzinName', 'moazzinMobile', mosque.moazzins, moazzinOf(mosque), mosque.moazzin_photo)
  await savePeople(client, mosque.id, people)

  for (const p of PRAYERS) {
    if (!has(`${p}Azan`) && !has(`${p}Namaz`)) continue
    const azan = has(`${p}Azan`) ? set[`${p}Azan`] : mosque.times[p]?.azan || ''
    const jamat = has(`${p}Namaz`) ? set[`${p}Namaz`] : mosque.times[p]?.jamat || ''
    if (mosque.times[p]) {
      await client.query('UPDATE mosque_timings SET azan = $3, jamat = $4 WHERE mosque_id = $1 AND prayer_name = $2', [mosque.id, p, azan, jamat])
    } else {
      await client.query(
        `INSERT INTO mosque_timings (id, mosque_id, prayer_name, prayer_start, azan, jamat, prayer_end) VALUES ($1, $2, $3, '', $4, $5, '')`,
        [randomUUID(), mosque.id, p, azan, jamat],
      )
    }
  }
  if (has('jumaNamaz') || PRAYERS.some((p) => has(`${p}Azan`) || has(`${p}Namaz`))) await markTimesChecked(client, mosque.id)
}

async function inTransaction(client, work) {
  await client.query('BEGIN')
  try {
    const result = await work()
    await client.query('COMMIT')
    return result
  } catch (err) {
    await client.query('ROLLBACK')
    throw err
  }
}

/** Saves the ticked rows. `accepted`: [{ row, token }] from the check screen. */
export async function applyMosqueSheet(client, userId, file, accepted) {
  const sheet = await readSheet(file)
  const wanted = new Map((Array.isArray(accepted) ? accepted : []).map((a) => [Number(a?.row), String(a?.token)]))
  if (!wanted.size) throw new SheetError('Tick at least one mosque')

  return inTransaction(client, async () => {
    const mosques = await loadMosques(client)
    const plan = planChanges(mosques, sheet)
    const byId = new Map(mosques.map((m) => [m.id, m]))
    const changes = plan.changes.filter((c) => wanted.get(c.row) === c.token)
    const count = { changed: 0, new: 0, closed: 0 }

    for (const change of changes) {
      const set = Object.fromEntries(change.fields.map((f) => [f.key, f.new]))
      if (change.kind === 'closed') {
        await client.query('UPDATE mosques SET is_active = FALSE, updated_at = NOW() WHERE id = $1', [change.mosqueId])
      } else if (change.kind === 'new') {
        change.mosqueId = randomUUID()
        await client.query(
          `INSERT INTO mosques (id, legacy_id, name, address, area, city, lat, lng, capacity)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0)`,
          [change.mosqueId, `x-${change.mosqueId.replace(/-/g, '').slice(0, 24)}`, set.name, set.address, set.area || set.city, set.city, Number(set.lat), Number(set.lng)],
        )
        await writeFields(client, { id: change.mosqueId, city: set.city, times: {} }, set)
      } else {
        await writeFields(client, byId.get(change.mosqueId), set)
      }
      count[change.kind] += 1
    }

    if (changes.length) {
      await client.query(
        `INSERT INTO mosque_sheet_uploads (id, user_id, changed_count, new_count, closed_count, changes) VALUES ($1, $2, $3, $4, $5, $6)`,
        [
          randomUUID(),
          userId,
          count.changed,
          count.new,
          count.closed,
          JSON.stringify(changes.map(({ kind, mosqueId, fields }) => ({ kind, mosqueId, fields: fields.map(({ key, old, new: value }) => ({ key, old, new: value })) }))),
        ],
      )
    }
    return { saved: changes.length, ...count, outdated: wanted.size - changes.length, problems: plan.problems.length }
  })
}

// ---------- past uploads and undo ----------

export async function listMosqueSheetUploads(client) {
  const { rows } = await client.query(
    `SELECT id, changed_count, new_count, closed_count, created_at, undone_at
     FROM mosque_sheet_uploads ORDER BY created_at DESC LIMIT 10`,
  )
  return rows.map((r) => ({
    id: String(r.id),
    changed: r.changed_count,
    new: r.new_count,
    closed: r.closed_count,
    createdAt: new Date(r.created_at).toISOString(),
    undoneAt: r.undone_at ? new Date(r.undone_at).toISOString() : null,
  }))
}

/** Puts back the old values, but leaves anything that was changed again since the upload. */
export async function undoMosqueSheetUpload(client, id) {
  return inTransaction(client, async () => {
    const { rows } = await client.query('SELECT id, changes, undone_at FROM mosque_sheet_uploads WHERE id = $1', [id])
    const upload = rows[0]
    if (!upload) throw new SheetError('Upload not found')
    if (upload.undone_at) throw new SheetError('This upload was already undone')
    const byId = new Map((await loadMosques(client)).map((m) => [String(m.id), m]))
    let restored = 0
    let kept = 0
    for (const change of list(upload.changes)) {
      const mosque = byId.get(String(change.mosqueId))
      if (!mosque) continue
      if (change.kind === 'new' || change.kind === 'closed') {
        await client.query('UPDATE mosques SET is_active = $2, updated_at = NOW() WHERE id = $1', [mosque.id, change.kind === 'closed'])
        restored += 1
        continue
      }
      const now = showAll(mosque)
      const back = change.fields.filter((f) => same(f.key, now[f.key], f.new))
      if (back.length < change.fields.length) kept += 1
      if (!back.length) continue
      await writeFields(client, mosque, Object.fromEntries(back.map((f) => [f.key, f.old])))
      restored += 1
    }
    await client.query('UPDATE mosque_sheet_uploads SET undone_at = NOW() WHERE id = $1', [id])
    return { restored, kept }
  })
}
