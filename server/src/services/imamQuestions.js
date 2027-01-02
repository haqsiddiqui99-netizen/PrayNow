import { randomUUID } from 'node:crypto'
import { notifyUsers } from './notifications.js'

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_TEXT = { question: 600, answer: 1500, note: 200 }
/** About two minutes of speech. */
const MAX_AUDIO_B64 = 3 * 1024 * 1024
const MAX_WAITING = 3
/** A question without an answer closes after this, and a private answer is deleted after `KEEP_DAYS`. */
export const CLOSE_DAYS = 30
export const KEEP_DAYS = 180
/** So many declined questions in a month, and this person cannot ask there for the rest of it. */
const MAX_DECLINED = 2
const PUBLIC_SHOWN = 20
const DEFAULTS = { is_on: false, per_week: 10, note: '' }

const text = (value, max) => String(value ?? '').trim().slice(0, max)
const before = (now, days) => new Date(now.getTime() - days * DAY_MS)
// Never the recording itself: a list of questions must stay small.
const COLUMNS = `q.id, q.mosque_id, q.user_id, q.question, q.show_name, q.may_share, q.status, q.answer, q.audio_key, q.see_me, q.public_question, q.is_public, q.answered_by, q.created_at, q.answered_at`
const audioPath = (key) => (key ? `/api/imam-answers/${key}` : null)

/** People who are imam at this mosque. Not its other admins, and not the app owner. */
export async function imamIds(client, mosqueId) {
  const { rows } = await client.query(
    `SELECT a.user_id, a.role_at_mosque FROM mosque_assignments a INNER JOIN users u ON u.id = a.user_id WHERE a.mosque_id = $1 AND u.is_active = TRUE`,
    [mosqueId],
  )
  return rows.filter((r) => String(r.role_at_mosque || '').split(',').includes('imam')).map((r) => String(r.user_id))
}
export const isImam = async (client, mosqueId, userId) => (await imamIds(client, mosqueId)).includes(String(userId))

const settingsOf = async (client, mosqueId) => (await client.query(`SELECT * FROM mosque_ask WHERE mosque_id = $1`, [mosqueId])).rows[0] || DEFAULTS

const askedThisWeek = async (client, mosqueId, now) =>
  Number((await client.query(`SELECT COUNT(*)::int AS n FROM imam_questions WHERE mosque_id = $1 AND created_at > $2`, [mosqueId, before(now, 7)])).rows[0].n)

/** In how many days the last answers came, or 0 when there are too few to say. */
async function usualDays(client, mosqueId) {
  const { rows } = await client.query(
    `SELECT created_at, answered_at FROM imam_questions WHERE mosque_id = $1 AND status = 'answered' ORDER BY answered_at DESC LIMIT 10`,
    [mosqueId],
  )
  if (rows.length < 3) return 0
  const days = rows.map((r) => (new Date(r.answered_at) - new Date(r.created_at)) / DAY_MS).sort((a, b) => a - b)
  return Math.max(1, Math.ceil(days[Math.floor(days.length / 2)]))
}

/** What everyone sees on the mosque's page. */
export async function askAt(client, mosqueId, now = new Date()) {
  const settings = await settingsOf(client, mosqueId)
  const on = settings.is_on && (await imamIds(client, mosqueId)).length > 0
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, u.full_name AS imam FROM imam_questions q LEFT JOIN users u ON u.id = q.answered_by
     WHERE q.mosque_id = $1 AND q.is_public = TRUE AND q.status = 'answered' ORDER BY q.answered_at DESC LIMIT ${PUBLIC_SHOWN}`,
    [mosqueId],
  )
  return {
    on,
    note: on ? settings.note : '',
    left: on ? Math.max(0, settings.per_week - (await askedThisWeek(client, mosqueId, now))) : 0,
    days: on ? await usualDays(client, mosqueId) : 0,
    answers: rows.map((r) => ({ id: r.id, question: r.public_question, answer: r.answer, audioPath: audioPath(r.audio_key), by: r.imam || '' })),
  }
}

export async function myQuestions(client, userId) {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, COALESCE(m.legacy_id::text, m.id::text) AS public_id, u.full_name AS imam
     FROM imam_questions q INNER JOIN mosques m ON m.id = q.mosque_id LEFT JOIN users u ON u.id = q.answered_by
     WHERE q.user_id = $1 ORDER BY q.created_at DESC LIMIT 50`,
    [userId],
  )
  return rows.map((r) => ({
    id: r.id, mosqueId: String(r.public_id), question: r.question, status: r.status, answer: r.answer, audioPath: audioPath(r.audio_key),
    seeMe: r.see_me, isPublic: r.is_public, by: r.imam || '', createdAt: r.created_at,
  }))
}

/** For the imam only. A name is there only when the person chose to give it; the mobile number never is. */
export async function imamPage(client, mosqueId) {
  const settings = await settingsOf(client, mosqueId)
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, u.full_name FROM imam_questions q INNER JOIN users u ON u.id = q.user_id
     WHERE q.mosque_id = $1 AND q.status IN ('waiting', 'answered') ORDER BY q.created_at DESC LIMIT 100`,
    [mosqueId],
  )
  return {
    settings: { on: settings.is_on, perWeek: settings.per_week, note: settings.note },
    questions: rows.map((r) => ({
      id: r.id, question: r.question, name: r.show_name ? r.full_name || '' : '', mayShare: r.may_share, status: r.status, answer: r.answer,
      audioPath: audioPath(r.audio_key), seeMe: r.see_me, isPublic: r.is_public, publicQuestion: r.public_question, createdAt: r.created_at,
    })),
  }
}

export async function saveAskSettings(client, mosqueId, body, userId) {
  const perWeek = Number(body?.perWeek)
  if (!Number.isInteger(perWeek) || perWeek < 1 || perWeek > 100) return { status: 400, error: 'Choose 1 to 100 questions a week.' }
  await client.query(
    `INSERT INTO mosque_ask (mosque_id, is_on, per_week, note, updated_by) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (mosque_id) DO UPDATE SET is_on = EXCLUDED.is_on, per_week = EXCLUDED.per_week, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [mosqueId, body.on === true, perWeek, text(body.note, MAX_TEXT.note), userId],
  )
  return {}
}

const tell = async (client, userIds, mosqueId, payload) => {
  try {
    await notifyUsers(client, userIds, mosqueId, payload)
  } catch (err) {
    console.warn('[notify] imam question alert failed', err instanceof Error ? err.message : err)
  }
}
const mosqueName = async (client, mosqueId) => (await client.query(`SELECT name FROM mosques WHERE id = $1`, [mosqueId])).rows[0]?.name || 'the mosque'

export async function askImam(client, userId, mosqueId, body, now = new Date()) {
  const settings = await settingsOf(client, mosqueId)
  const imams = await imamIds(client, mosqueId)
  if (!settings.is_on || !imams.length) return { status: 409, error: 'The imam is not taking questions now.' }
  const question = text(body?.question, MAX_TEXT.question)
  if (question.length < 5) return { status: 400, error: 'Write your question.' }
  const { rows: mine } = await client.query(`SELECT mosque_id, status, created_at FROM imam_questions WHERE user_id = $1`, [userId])
  const here = mine.filter((q) => String(q.mosque_id) === String(mosqueId))
  if (here.some((q) => q.status === 'waiting')) return { status: 409, error: 'Your last question here is still waiting for an answer.' }
  if (mine.filter((q) => q.status === 'waiting').length >= MAX_WAITING) return { status: 409, error: 'Wait for the answer to your other questions first.' }
  if (here.filter((q) => q.status === 'declined' && new Date(q.created_at) > before(now, 30)).length >= MAX_DECLINED)
    return { status: 409, error: 'You cannot ask here at the moment. Please speak to the imam at the mosque.' }
  if ((await askedThisWeek(client, mosqueId, now)) >= settings.per_week) return { status: 409, error: 'The imam has enough questions this week. Please ask next week.' }
  try {
    await client.query(`INSERT INTO imam_questions (id, mosque_id, user_id, question, show_name, may_share) VALUES ($1, $2, $3, $4, $5, $6)`, [
      randomUUID(), mosqueId, userId, question, body.showName === true, body.mayShare === true,
    ])
  } catch (err) {
    // Two taps at the same moment: the first one counts.
    if (err?.code === '23505') return { status: 409, error: 'Your last question here is still waiting for an answer.' }
    throw err
  }
  // The question is not in the notification: others may see the phone's screen.
  await tell(client, imams.filter((id) => id !== String(userId)), mosqueId, {
    type: 'imam_request', title: 'New question for the imam', body: 'Someone asked you a question. Only you can read it, in My mosque.',
  })
  return {}
}

/** Deletes the question and its answer, also from the mosque's page. */
export const deleteQuestion = (client, userId, id) => client.query(`DELETE FROM imam_questions WHERE id = $1 AND user_id = $2`, [id, userId])

export const questionById = async (client, id) => (await client.query(`SELECT ${COLUMNS} FROM imam_questions q WHERE q.id = $1`, [id])).rows[0]

/** A question shown to everyone needs the person's yes. The imam may reword it, so that nobody is recognised. */
function publicPart(question, body) {
  if (body?.isPublic !== true) return { isPublic: false, words: '' }
  if (!question.may_share) return { status: 409, error: 'This person wants to keep the question private.' }
  const words = text(body.publicQuestion, MAX_TEXT.question) || question.question
  return { isPublic: true, words }
}

export async function answerQuestion(client, question, body, userId) {
  const answer = text(body?.answer, MAX_TEXT.answer)
  const audio = typeof body?.audioBase64 === 'string' ? body.audioBase64.replace(/\s/g, '') : ''
  const mime = String(body?.mime || 'audio/mp4').slice(0, 64)
  const keepAudio = !audio && body?.keepAudio === true && Boolean(question.audio_key)
  const seeMe = body?.seeMe === true
  if (audio && (audio.length > MAX_AUDIO_B64 || audio.length < 1000 || !/^[A-Za-z0-9+/=]+$/.test(audio))) return { status: 400, error: 'The voice answer is too long or unreadable. Keep it under 2 minutes.' }
  if (audio && !/^audio\/[\w.+-]+(;\s*[\w=.-]+)*$/.test(mime)) return { status: 400, error: 'The voice answer must be audio.' }
  if (!answer && !audio && !keepAudio && !seeMe) return { status: 400, error: 'Write or record an answer first.' }
  const shown = publicPart(question, body)
  if (shown.error) return shown
  if (shown.isPublic && !answer && !audio && !keepAudio) return { status: 400, error: 'Write or record an answer to show it on the mosque page.' }
  const { rows } = await client.query(
    `UPDATE imam_questions SET status = 'answered', answer = $2, see_me = $3, is_public = $4, public_question = $5, answered_by = $6, answered_at = COALESCE(answered_at, NOW())
     WHERE id = $1 AND status IN ('waiting', 'answered') RETURNING id`,
    [question.id, answer, seeMe, shown.isPublic, shown.words, userId],
  )
  if (!rows[0]) return { status: 409, error: 'This question is closed.' }
  if (!keepAudio) {
    // A new key each time, so an old link never plays a changed answer.
    await client.query(`UPDATE imam_questions SET audio_key = $2, audio_mime = $3, audio = $4 WHERE id = $1`, [
      question.id, audio ? randomUUID() : null, audio ? mime : '', audio || null,
    ])
  }
  const changed = question.status === 'answered'
  await tell(client, [question.user_id], question.mosque_id, {
    type: 'imam_answer',
    title: changed ? 'The imam changed the answer' : 'The imam answered you',
    body: `Open ${await mosqueName(client, question.mosque_id)} to see it.`,
  })
  return {}
}

/** Shows or hides an answer on the mosque's page, without telling the person again. */
export async function sharedQuestion(client, question, body) {
  if (question.status !== 'answered' || (body?.isPublic === true && !question.answer && !question.audio_key)) return { status: 409, error: 'Answer the question first.' }
  const shown = publicPart(question, body)
  if (shown.error) return shown
  await client.query(`UPDATE imam_questions SET is_public = $2, public_question = $3 WHERE id = $1`, [question.id, shown.isPublic, shown.words])
  return {}
}

export async function declineQuestion(client, question) {
  const { rows } = await client.query(`UPDATE imam_questions SET status = 'declined', answered_at = NOW() WHERE id = $1 AND status = 'waiting' RETURNING id`, [question.id])
  if (!rows[0]) return {}
  await tell(client, [question.user_id], question.mosque_id, {
    type: 'imam_answer', title: 'Your question to the imam', body: 'The imam could not answer it in the app. Please speak to them at the mosque.',
  })
  return {}
}

/** The recording, for everyone when it is shared and otherwise only for the person who asked and the imam. */
export async function answerAudio(client, key, userId) {
  const { rows } = await client.query(`SELECT mosque_id, user_id, is_public, audio, audio_mime FROM imam_questions WHERE audio_key = $1`, [key])
  const row = rows[0]
  if (!row) return null
  return row.is_public || (userId && (String(row.user_id) === String(userId) || (await isImam(client, row.mosque_id, userId)))) ? row : null
}

/** Once a day: closes questions nobody answered, and deletes old private ones. */
export async function pruneQuestions(client, now = new Date()) {
  const { rows } = await client.query(
    `UPDATE imam_questions SET status = 'closed', answered_at = $1 WHERE status = 'waiting' AND created_at < $2 RETURNING user_id, mosque_id`,
    [now, before(now, CLOSE_DAYS)],
  )
  for (const q of rows) {
    await tell(client, [q.user_id], q.mosque_id, {
      type: 'imam_answer', title: 'Your question to the imam', body: 'There was no answer in 30 days, so the question is closed. Please speak to the imam at the mosque.',
    })
  }
  await client.query(`DELETE FROM imam_questions WHERE status IN ('declined', 'closed') AND answered_at < $1`, [before(now, CLOSE_DAYS)])
  await client.query(`DELETE FROM imam_questions WHERE status = 'answered' AND is_public = FALSE AND answered_at < $1`, [before(now, KEEP_DAYS)])
  return rows.length
}
