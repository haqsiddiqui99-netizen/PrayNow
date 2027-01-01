import type { AppNotification, MosqueJanaza } from '@/src/services/api'
import type { ArrivedNotification } from '@/src/services/pushNotifications'

/** One notification for the bar at the bottom of the open app. */
export type BarItem = {
  key: string
  /** Set when it is already known from the inbox. */
  inboxId: string | null
  type: string
  title: string
  detail: string
  /** As sent, to find it in the inbox again. */
  body: string
  mosqueId: string | null
  mosqueName: string
  /** The janaza, need or event it is about. */
  refId: string | null
  /** A reminder made by this phone; it isn't in the inbox. */
  reminder: boolean
  /** Set when it was opened from a mosque's card, where there may be no notification for it. */
  janaza?: MosqueJanaza
}

const REMINDERS = new Set(['prayer_reminder', 'mosque_reminder', 'event_reminder', 'last_call'])
/** Over soon, so these go first. */
const LIVE = new Set(['azan_alert', 'live_announcement'])
/** More than this at once would keep the bar up for too long; the rest wait in the inbox. */
const MAX_WAITING = 5

const text = (value: unknown) => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '')

/** "Isha azan starts soon" needs only the mosque's name under it. */
function detailFor(type: string, body: string, mosqueName: string) {
  return type === 'azan_alert' && mosqueName ? mosqueName : body
}

export function barItemFromPush(arrived: ArrivedNotification): BarItem | null {
  const type = text(arrived.data.type)
  const title = arrived.title.trim()
  const body = arrived.body.trim()
  if (!title && !body) return null
  return {
    key: arrived.id || `${title}|${body}`,
    inboxId: null,
    type,
    title: title || body,
    detail: title ? detailFor(type, body, text(arrived.data.mosqueName)) : '',
    body,
    mosqueId: text(arrived.data.mosqueId) || null,
    mosqueName: text(arrived.data.mosqueName),
    refId: text(arrived.data.refId) || null,
    reminder: REMINDERS.has(type),
  }
}

export function barItemFromInbox(item: AppNotification): BarItem {
  return {
    key: item.id,
    inboxId: item.id,
    type: item.type,
    title: item.title,
    detail: detailFor(item.type, item.body, item.mosqueName),
    body: item.body,
    mosqueId: item.mosqueId,
    mosqueName: item.mosqueName,
    refId: item.refId ?? null,
    reminder: false,
  }
}

export function barItemFromJanaza(janaza: MosqueJanaza): BarItem {
  return {
    key: `janaza-${janaza.id}`,
    inboxId: null,
    type: 'janaza',
    title: janaza.deceasedName,
    detail: '',
    body: '',
    mosqueId: janaza.mosqueId,
    mosqueName: janaza.mosqueName,
    refId: janaza.id,
    reminder: false,
    janaza,
  }
}

/** The inbox entry of a push, which doesn't carry its id. The inbox is newest first, so the newest match wins. */
export function findInInbox(inbox: AppNotification[], item: BarItem): AppNotification | null {
  const same = inbox.filter((n) => n.type === item.type)
  return (
    (item.refId ? same.find((n) => n.refId === item.refId) : undefined) ??
    same.find((n) => n.title === item.title && n.body.trim() === item.body) ??
    null
  )
}

/** Adds to the waiting line: live ones first, then in order of arrival. The one on screen is never pushed aside. */
export function addToBar(queue: BarItem[], items: BarItem[]): BarItem[] {
  const next = [...queue]
  for (const item of items) {
    if (next.some((q) => q.key === item.key)) continue
    if (LIVE.has(item.type)) {
      let at = next.length ? 1 : 0
      while (at < next.length && LIVE.has(next[at].type)) at++
      next.splice(at, 0, item)
    } else {
      next.push(item)
    }
  }
  return next.slice(0, MAX_WAITING)
}
