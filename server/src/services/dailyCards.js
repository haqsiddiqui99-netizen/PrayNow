import { DAILY_CARDS } from '../data/dailyCards.js'

/** "Five for today": one approved card of each kind. The app owner approves every card first. */

export const CARD_KINDS = ['dua', 'hadith', 'namaz', 'seerah', 'question']

/** The same five for everyone all day, so the day is India's. */
const dayOf = (now) => now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

async function reviews(client) {
  const { rows } = await client.query('SELECT card_id, status, text, answer, last_shown FROM daily_card_reviews')
  return new Map(rows.map((r) => [r.card_id, r]))
}

/** A card with the owner's corrections in it. */
const withReview = (card, row) => ({ ...card, text: row?.text || card.text, answer: row?.answer || card.answer })

/** Nothing until every kind has an approved card. Then the ones not shown for the longest time come first. */
export async function cardsFor(client, now = new Date()) {
  const day = dayOf(now)
  const saved = await reviews(client)
  const picks = CARD_KINDS.map((kind) => {
    const ready = DAILY_CARDS.filter((card) => card.kind === kind && saved.get(card.id)?.status === 'approved')
    const shown = (card) => saved.get(card.id).last_shown || ''
    return ready.find((card) => shown(card) === day) ?? ready.reduce((best, card) => (!best || shown(card) < shown(best) ? card : best), null)
  })
  if (picks.some((card) => !card)) return { day, cards: [] }
  for (const card of picks) {
    if (saved.get(card.id).last_shown !== day) await client.query('UPDATE daily_card_reviews SET last_shown = $2 WHERE card_id = $1', [card.id, day])
  }
  return { day, cards: picks.map((card) => withReview(card, saved.get(card.id))) }
}

/** Every card for the owner's page, with what was decided. */
export async function listCards(client) {
  const saved = await reviews(client)
  return DAILY_CARDS.map((card) => ({ ...withReview(card, saved.get(card.id)), status: saved.get(card.id)?.status ?? 'waiting' }))
}

/** Yes or no to one card, with corrected words if needed. The Arabic and the source cannot be changed here. */
export async function reviewCard(client, id, ownerId, body) {
  const card = DAILY_CARDS.find((item) => item.id === id)
  if (!card) return { status: 404, error: 'Card not found' }
  const status = body?.status
  if (status !== 'approved' && status !== 'hidden') return { status: 400, error: 'Choose approve or do not use.' }
  const text = String(body?.text ?? card.text).trim()
  const answer = card.answer ? String(body?.answer ?? card.answer).trim() : ''
  if (!text || (card.answer && !answer)) return { status: 400, error: 'The card needs its words.' }
  if (text.length > 600 || answer.length > 300) return { status: 400, error: 'That is too long for a card.' }
  const own = (value, original) => (value === original ? '' : value)
  await client.query(
    `INSERT INTO daily_card_reviews (card_id, status, text, answer, reviewed_by, reviewed_at) VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (card_id) DO UPDATE SET status = EXCLUDED.status, text = EXCLUDED.text, answer = EXCLUDED.answer,
       reviewed_by = EXCLUDED.reviewed_by, reviewed_at = EXCLUDED.reviewed_at`,
    [id, status, own(text, card.text), own(answer, card.answer), ownerId],
  )
  return { card: { ...card, text, answer, status } }
}
