import AsyncStorage from '@react-native-async-storage/async-storage'
import { apiRequest } from '@/src/services/api'

export type CardKind = 'dua' | 'hadith' | 'namaz' | 'seerah' | 'question'
export const CARD_KINDS: CardKind[] = ['dua', 'hadith', 'namaz', 'seerah', 'question']
export type DailyCard = { id: string; kind: CardKind; arabic: string; text: string; answer: string; source: string }
export type DailySet = { day: string; cards: DailyCard[] }
export type CardStatus = 'waiting' | 'approved' | 'hidden'
export type ReviewCard = DailyCard & { status: CardStatus }

export const fetchDailyCards = () => apiRequest<DailySet>('GET', '/daily-cards')
export const fetchReviewCards = async () => (await apiRequest<{ cards: ReviewCard[] }>('GET', '/admin/daily-cards')).cards
export const reviewCard = async (id: string, status: 'approved' | 'hidden', text: string, answer: string) =>
  (await apiRequest<{ card: ReviewCard }>('PUT', `/admin/daily-cards/${id}`, { status, text, answer })).card

/** Kept on this phone only: today's five, how far the person got, and the cards they saved. */
const SET_KEY = 'praynow.five.v1'
const SEEN_KEY = 'praynow.five.seen.v1'
const SAVED_KEY = 'praynow.five.saved.v1'

async function read<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : fallback
  } catch {
    return fallback
  }
}
const write = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {})

export const loadSet = () => read<DailySet | null>(SET_KEY, null)
export const storeSet = (set: DailySet) => write(SET_KEY, set)
export const loadSeen = () => read<{ day: string; count: number }>(SEEN_KEY, { day: '', count: 0 })
export const storeSeen = (day: string, count: number) => write(SEEN_KEY, { day, count })
export const loadSaved = () => read<DailyCard[]>(SAVED_KEY, [])
export const storeSaved = (cards: DailyCard[]) => write(SAVED_KEY, cards)
