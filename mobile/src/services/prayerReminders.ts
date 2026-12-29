import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import { notificationBehavior } from '@/src/services/notificationDisplay'

const STORAGE_KEY = 'praynow.prayerReminders.v1'
const REMINDER_TYPE = 'prayer_reminder'
/** Android channels are immutable once created, so lock-screen visibility needs a new id. */
const CHANNEL_ID = 'prayer-alerts'
const LEGACY_CHANNEL_ID = 'prayer-reminders'

export type ReminderItem = {
  /** Stable id, e.g. `fajr` or `extra:ishraq`. */
  key: string
  name: string
  /** Minutes from midnight; values past 1440 roll over to the next day. */
  start: number
  end: number
  kind: 'prayer' | 'optional' | 'avoid'
}

type Stored = Record<string, string | null>

export type ReminderResult = 'scheduled' | 'off' | 'denied' | 'unsupported'

async function readStore(): Promise<Stored> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    return parsed && typeof parsed === 'object' ? (parsed as Stored) : {}
  } catch {
    return {}
  }
}

async function writeStore(store: Stored) {
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(store)).catch(() => {})
}

export async function loadReminderKeys(): Promise<string[]> {
  return Object.keys(await readStore())
}

async function notifications() {
  if (Platform.OS === 'web') return null
  try {
    const Notifications = await import('expo-notifications')
    Notifications.setNotificationHandler({ handleNotification: notificationBehavior })
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Prayer reminders',
        importance: Notifications.AndroidImportance.HIGH,
        lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
        sound: 'default',
        enableVibrate: true,
      })
      await Notifications.deleteNotificationChannelAsync(LEGACY_CHANNEL_ID).catch(() => {})
    }
    return Notifications
  } catch {
    return null
  }
}

function clock(min: number) {
  const m = ((Math.round(min) % 1440) + 1440) % 1440
  const h = Math.floor(m / 60)
  return `${((h + 11) % 12) + 1}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}

export type ReminderMessage = (item: ReminderItem) => { title: string; body: string }

function englishMessage(item: ReminderItem) {
  if (item.kind === 'avoid') {
    return {
      title: `${item.name} has started`,
      body: `Avoid prayer until ${clock(item.end)}.`,
    }
  }
  if (item.kind === 'optional') {
    return {
      title: `${item.name} time`,
      body: `${item.name} is open now, until ${clock(item.end)}.`,
    }
  }
  return { title: `${item.name} time`, body: `It's time for ${item.name} · ${clock(item.start)}` }
}

type NotificationsModule = NonNullable<Awaited<ReturnType<typeof notifications>>>

/**
 * Cancels daily alarms, for one reminder or all of them, by asking the phone what is planned.
 * Older versions could lose track of an alarm, and it then rang every day beside the right one.
 */
async function cancelDaily(Notifications: NotificationsModule, store: Stored, key?: string) {
  const ids = new Set(Object.keys(store).filter((name) => key === undefined || name === key).map((name) => store[name]))
  const scheduled = await Notifications.getAllScheduledNotificationsAsync().catch(() => [])
  for (const { identifier, content } of scheduled) {
    if (content.data?.type === REMINDER_TYPE && (key === undefined || content.data.key === key)) ids.add(identifier)
  }
  for (const id of ids) {
    if (id) await Notifications.cancelScheduledNotificationAsync(id).catch(() => {})
  }
}

async function schedule(
  Notifications: NotificationsModule,
  item: ReminderItem,
  message: ReminderMessage,
): Promise<string> {
  const m = ((Math.round(item.start) % 1440) + 1440) % 1440
  return Notifications.scheduleNotificationAsync({
    // The same id each time, so a reminder can only ever be planned once.
    identifier: `daily-${item.key}`,
    content: {
      ...message(item),
      sound: 'default',
      interruptionLevel: 'timeSensitive',
      priority: Notifications.AndroidNotificationPriority.HIGH,
      data: { type: REMINDER_TYPE, key: item.key },
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: Math.floor(m / 60),
      minute: m % 60,
      ...(Platform.OS === 'android' ? { channelId: CHANNEL_ID } : {}),
    },
  })
}

/** One change at a time: two at once could lose track of an alarm, which would then still ring at its old time. */
let queue: Promise<unknown> = Promise.resolve()
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job)
  queue = run.catch(() => {})
  return run
}

/** Remembers an alert that is planned elsewhere (sehri and iftar), and drops any daily alarm it had before. */
export function rememberReminder(key: string, on: boolean) {
  return inTurn(async () => {
    const store = await readStore()
    const Notifications = await notifications()
    if (Notifications) await cancelDaily(Notifications, store, key)
    if (on) store[key] = null
    else delete store[key]
    await writeStore(store)
  })
}

/** Turn one reminder on or off. The choice is saved even where notifications can't be scheduled. */
export function setReminder(item: ReminderItem, on: boolean, message: ReminderMessage = englishMessage) {
  return inTurn(() => applyReminder(item, on, message))
}

async function applyReminder(item: ReminderItem, on: boolean, message: ReminderMessage): Promise<ReminderResult> {
  const store = await readStore()
  const Notifications = await notifications()
  if (Notifications) await cancelDaily(Notifications, store, item.key)

  if (!on) {
    delete store[item.key]
    await writeStore(store)
    return 'off'
  }
  if (!Notifications) {
    store[item.key] = null
    await writeStore(store)
    return 'unsupported'
  }
  try {
    const current = await Notifications.getPermissionsAsync()
    const granted = current.granted || (await Notifications.requestPermissionsAsync()).granted
    if (!granted) return 'denied'
    store[item.key] = await schedule(Notifications, item, message)
    await writeStore(store)
    return 'scheduled'
  } catch {
    store[item.key] = null
    await writeStore(store)
    return 'unsupported'
  }
}

/**
 * Prayer times drift a minute or two every few days, so re-schedule saved reminders
 * with today's times whenever the home screen loads or the app is opened again.
 */
export function syncReminders(items: ReminderItem[], message: ReminderMessage = englishMessage) {
  return inTurn(() => rescheduleAll(items, message))
}

async function rescheduleAll(items: ReminderItem[], message: ReminderMessage) {
  const store = await readStore()
  const keys = Object.keys(store)
  const Notifications = await notifications()
  if (!Notifications) return
  // Even with every reminder off, so a lost alarm stops too.
  await cancelDaily(Notifications, store)
  if (!keys.length) return
  const perm = await Notifications.getPermissionsAsync().catch(() => null)
  if (!perm?.granted) return
  for (const key of keys) {
    const item = items.find((entry) => entry.key === key)
    // Sehri and iftar are planned in fastAlerts: only the choice is kept here.
    store[key] = item ? await schedule(Notifications, item, message).catch(() => null) : null
  }
  await writeStore(store)
}
