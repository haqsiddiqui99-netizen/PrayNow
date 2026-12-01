import AsyncStorage from '@react-native-async-storage/async-storage'
import type { TranslationKey } from '@/src/i18n/translations'
import { fetchUpcomingMosqueEvents, type EventRepeat, type MosqueEvent } from '@/src/services/api'
import { syncOneShotAlerts, type AlertSyncResult } from '@/src/services/localAlerts'

const REMINDERS_KEY = 'praynow.mosqueEventReminders.v1'
const CACHE_MS = 5 * 60 * 1000
const WEEK_MS = 7 * 24 * 60 * 60 * 1000
/** A session still shows for this long after it starts. */
const ONGOING_MS = 60 * 60 * 1000
/** Minutes before an event that its reminder rings. */
export const EVENT_LEAD = 30

export type SavedEventReminder = MosqueEvent & { mosqueName: string }

export type EventReminderText = {
  title: (event: string, lead: number) => string
  body: (mosque: string, when: string) => string
  when: (date: Date) => string
}

type RepeatFields = Pick<MosqueEvent, 'startsAt' | 'weekly' | 'repeats'>

export const REPEAT_LABEL = {
  none: 'mevent.once',
  week: 'mevent.weekly',
  month: 'mevent.monthly',
  year: 'mevent.yearly',
} as const satisfies Record<EventRepeat, TranslationKey>

export function repeatOf(event: Pick<MosqueEvent, 'weekly' | 'repeats'>): EventRepeat {
  return event.repeats && event.repeats !== 'none' ? event.repeats : event.weekly ? 'week' : 'none'
}

/** `start` moved `months` ahead, kept on the same day or the month's last day (31 Jan -> 28 Feb). */
function addMonths(start: Date, months: number): Date {
  const date = new Date(start)
  date.setDate(1)
  date.setMonth(date.getMonth() + months)
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  date.setDate(Math.min(start.getDate(), last))
  return date
}

/** The `index`-th session counted from `start` (0 is `start` itself). */
function sessionAt(start: Date, repeat: EventRepeat, index: number): Date {
  if (repeat === 'week') return new Date(start.getTime() + index * WEEK_MS)
  if (repeat === 'month') return addMonths(start, index)
  if (repeat === 'year') return addMonths(start, index * 12)
  return start
}

/** Index of the first session at or after `from`, or null when a one-off event has passed. */
function nextIndex(event: RepeatFields, start: Date, from: Date): number | null {
  const since = from.getTime() - ONGOING_MS
  if (start.getTime() >= since) return 0
  const repeat = repeatOf(event)
  if (repeat === 'none') return null
  if (repeat === 'week') return Math.ceil((since - start.getTime()) / WEEK_MS)
  const step = repeat === 'year' ? 12 : 1
  const behind = (from.getFullYear() - start.getFullYear()) * 12 + from.getMonth() - start.getMonth()
  let index = Math.max(0, Math.floor(behind / step) - 1)
  while (sessionAt(start, repeat, index).getTime() < since) index++
  return index
}

/** Next session at or after `from`; repeating events roll forward a week, month or year at a time. */
export function nextOccurrence(event: RepeatFields, from = new Date()): Date | null {
  return upcomingSessions(event, 1, from)[0] ?? null
}

/** Up to `count` sessions from `from` onwards; a one-off event has at most one. */
export function upcomingSessions(event: RepeatFields, count: number, from = new Date()): Date[] {
  const start = new Date(event.startsAt)
  if (Number.isNaN(start.getTime())) return []
  const index = nextIndex(event, start, from)
  if (index === null) return []
  const repeat = repeatOf(event)
  if (repeat === 'none') return [start]
  return Array.from({ length: count }, (_, i) => sessionAt(start, repeat, index + i))
}

// --- Shared list of upcoming events, one request for every mosque card ---

let cache: { at: number; events: MosqueEvent[] } | null = null
let inflight: Promise<MosqueEvent[]> | null = null
const listeners = new Set<(events: MosqueEvent[]) => void>()

export function cachedMosqueEvents(): MosqueEvent[] {
  return cache?.events ?? []
}

/** Changes on every successful fetch. */
export function mosqueEventsStamp(): number {
  return cache?.at ?? 0
}

export function subscribeMosqueEvents(listener: (events: MosqueEvent[]) => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function loadMosqueEvents(force = false): Promise<MosqueEvent[]> {
  if (!force && cache && Date.now() - cache.at < CACHE_MS) return Promise.resolve(cache.events)
  if (inflight) return inflight
  inflight = fetchUpcomingMosqueEvents()
    .then((events) => {
      cache = { at: Date.now(), events }
      listeners.forEach((listener) => listener(events))
      return events
    })
    .catch(() => cache?.events ?? [])
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Events for one mosque, soonest session first. */
export function eventsForMosque(events: MosqueEvent[], mosqueId: string, now = new Date()) {
  return events
    .filter((event) => String(event.mosqueId) === String(mosqueId))
    .map((event) => ({ event, next: nextOccurrence(event, now) }))
    .filter((item): item is { event: MosqueEvent; next: Date } => item.next !== null)
    .sort((a, b) => a.next.getTime() - b.next.getTime())
}

// --- Reminders chosen by the user, kept on the device ---

export async function loadEventReminders(): Promise<Record<string, SavedEventReminder>> {
  try {
    const parsed = JSON.parse((await AsyncStorage.getItem(REMINDERS_KEY)) || '{}')
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, SavedEventReminder>) : {}
  } catch {
    return {}
  }
}

async function saveEventReminders(store: Record<string, SavedEventReminder>) {
  await AsyncStorage.setItem(REMINDERS_KEY, JSON.stringify(store)).catch(() => {})
}

function alertsFor(store: Record<string, SavedEventReminder>, text: EventReminderText) {
  const now = new Date()
  return Object.values(store).flatMap((saved) => {
    return upcomingSessions(saved, 4, now).map((start) => ({
      id: `${saved.id}-${start.getTime()}`,
      at: new Date(start.getTime() - EVENT_LEAD * 60 * 1000),
      title: text.title(saved.title, EVENT_LEAD),
      body: text.body(saved.mosqueName, text.when(start)),
    }))
  })
}

export async function setEventReminder(
  event: MosqueEvent,
  mosqueName: string,
  on: boolean,
  text: EventReminderText,
): Promise<{ store: Record<string, SavedEventReminder>; result: AlertSyncResult }> {
  const store = await loadEventReminders()
  if (on) store[event.id] = { ...event, mosqueName }
  else delete store[event.id]
  await saveEventReminders(store)
  const result = await syncOneShotAlerts('mosque-events', alertsFor(store, text), { askPermission: on, limit: 6 })
  return { store, result }
}

/**
 * Re-schedule saved reminders. With `latest`, changed times are picked up and events
 * the mosque removed are dropped.
 */
export async function syncEventReminders(text: EventReminderText, latest?: MosqueEvent[]) {
  const store = await loadEventReminders()
  if (!Object.keys(store).length) return
  if (latest) {
    const byId = new Map(latest.map((event) => [event.id, event]))
    for (const id of Object.keys(store)) {
      const fresh = byId.get(id)
      if (fresh) store[id] = { ...store[id], ...fresh }
      else delete store[id]
    }
    await saveEventReminders(store)
  }
  await syncOneShotAlerts('mosque-events', alertsFor(store, text), { limit: 6 })
}
