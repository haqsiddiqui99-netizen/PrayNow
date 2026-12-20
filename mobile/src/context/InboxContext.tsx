import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AppState, Platform } from 'react-native'
import { router } from 'expo-router'
import { KeepAnnouncementBar } from '@/src/components/KeepAnnouncementBar'
import { NotificationPopup } from '@/src/components/NotificationPopup'
import { useAuth } from '@/src/context/AuthContext'
import {
  fetchMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
} from '@/src/services/api'
import { listenForPushOpens, listenForPushArrivals, registerForPushNotificationsAsync } from '@/src/services/pushNotifications'
import { setNotificationBarReady } from '@/src/services/notificationDisplay'
import { showToast } from '@/src/components/AppToast'
import { useLanguage } from '@/src/context/LanguageContext'
import { getAllLiveSessions, observeLiveSessions } from '@/src/store/liveAzanSessions'
import { getAzanState, listenForHeardAnnouncements, toggleLiveAzan, type HeardAnnouncement } from '@/src/utils/azanAudio'
import { addToBar, barItemFromInbox, barItemFromPush, type BarItem } from '@/src/utils/notificationBar'
import { notificationHref } from '@/src/utils/notificationRoute'

/** The web app has no push, so it checks for new notifications this often while the page is in view. */
const WEB_CHECK_MS = 30_000
/** The server tells the followers just after an announcement starts. */
const WEB_ANNOUNCEMENT_MS = 1500

/** Someone already listening doesn't need to be told. */
function alreadyHearing(item: BarItem) {
  const state = getAzanState()
  return item.type === 'live_announcement' && state.playing && state.mosqueId === item.mosqueId
}

interface InboxContextValue {
  notifications: AppNotification[]
  unreadCount: number
  loading: boolean
  reload: () => Promise<void>
  markRead: (id: string) => Promise<void>
  markAllRead: () => Promise<void>
}

const InboxContext = createContext<InboxContextValue | null>(null)

export function InboxProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { t } = useLanguage()
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  /** Waiting for the bar at the bottom; the first one is on screen. */
  const [bar, setBar] = useState<BarItem[]>([])
  const [heard, setHeard] = useState<HeardAnnouncement | null>(null)
  /** Ids already loaded once, so only notifications that arrive later pop up. Null until the first load. */
  const seen = useRef<Set<string> | null>(null)

  const reload = useCallback(async () => {
    if (!user) {
      setNotifications([])
      setUnreadCount(0)
      seen.current = null
      setBar([])
      setHeard(null)
      return
    }
    setLoading(true)
    try {
      const data = await fetchMyNotifications()
      const known = seen.current
      const fresh = known ? data.notifications.filter((n) => !n.read && !known.has(n.id)) : []
      seen.current = new Set([...(known ?? []), ...data.notifications.map((n) => n.id)])
      // On a phone the push itself brings up the bar.
      if (fresh.length && Platform.OS === 'web') setBar((queue) => addToBar(queue, fresh.map(barItemFromInbox).filter((item) => !alreadyHearing(item))))
      setNotifications(data.notifications)
      setUnreadCount(data.unreadCount)
    } catch {
      /* keep previous */
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void reload()
    if (user) void registerForPushNotificationsAsync()
  }, [user, reload])

  useEffect(() => {
    if (!user) return
    return listenForPushOpens(() => {
      void reload()
      router.push('/notifications')
    })
  }, [user, reload])

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && user) void reload()
    })
    return () => sub.remove()
  }, [user, reload])

  // A push that arrives while the app is open updates the inbox and its count straight away.
  useEffect(() => {
    if (!user) return
    const stop = listenForPushArrivals((arrived) => {
      const item = AppState.currentState === 'active' ? barItemFromPush(arrived) : null
      if (item && !alreadyHearing(item)) setBar((queue) => addToBar(queue, [item]))
      void reload()
    })
    setNotificationBarReady(true)
    return () => {
      setNotificationBarReady(false)
      stop()
    }
  }, [user, reload])

  useEffect(() => {
    if (!user || Platform.OS !== 'web' || typeof document === 'undefined') return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, WEB_CHECK_MS)
    return () => clearInterval(timer)
  }, [user, reload])

  // An announcement lasts a minute, so the web app can't wait for its next check.
  useEffect(() => {
    if (!user || Platform.OS !== 'web') return
    let known = new Set<string>()
    let timer: ReturnType<typeof setTimeout> | null = null
    const stop = observeLiveSessions(() => {
      const ids = getAllLiveSessions().filter((s) => s.kind === 'announcement').map((s) => s.sessionId)
      const started = ids.some((id) => !known.has(id))
      known = new Set(ids)
      if (!started) return
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void reload(), WEB_ANNOUNCEMENT_MS)
    })
    return () => {
      stop()
      if (timer) clearTimeout(timer)
    }
  }, [user, reload])

  // Only someone signed in has an inbox to save it in.
  useEffect(() => {
    if (!user) return
    return listenForHeardAnnouncements(setHeard)
  }, [user])
  const closeHeard = useCallback(() => {
    setHeard(null)
    void reload()
  }, [reload])

  const current = bar[0] ?? null
  const currentHref = current ? notificationHref(current, user) ?? (current.reminder ? null : '/notifications') : null
  const closeBar = useCallback(() => setBar((queue) => queue.slice(1)), [])
  const openBar = useCallback(() => {
    if (!current) return
    closeBar()
    const id = current.inboxId ?? notifications.find((n) => !n.read && n.type === current.type && n.title === current.title)?.id
    if (id) void markReadRef.current(id)
    if (currentHref) router.push(currentHref)
  }, [current, currentHref, closeBar, notifications])
  const listenFromBar = useCallback(() => {
    const mosqueId = current?.mosqueId
    openBar()
    if (!mosqueId) return
    const state = getAzanState()
    // The same call also stops, so leave an azan that is already playing alone.
    if (state.playing && state.id === `${mosqueId}-live`) return
    void toggleLiveAzan(mosqueId, `${mosqueId}-live`).catch((error) =>
      showToast(error instanceof Error && error.message ? error.message : t('mosque.liveFail'), 'cloud-offline-outline'),
    )
  }, [current, openBar, t])

  const markRead = useCallback(async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)))
    setUnreadCount((c) => Math.max(0, c - 1))
    try {
      await markNotificationRead(id)
    } catch {
      void reload()
    }
  }, [reload])
  const markReadRef = useRef(markRead)
  markReadRef.current = markRead

  const markAllRead = useCallback(async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
    setUnreadCount(0)
    try {
      await markAllNotificationsRead()
    } catch {
      void reload()
    }
  }, [reload])

  const value = useMemo(
    () => ({ notifications, unreadCount, loading, reload, markRead, markAllRead }),
    [notifications, unreadCount, loading, reload, markRead, markAllRead],
  )

  return (
    <InboxContext.Provider value={value}>
      {children}
      {heard ? (
        <KeepAnnouncementBar key={heard.sessionId} heard={heard} onDone={closeHeard} />
      ) : current ? (
        <NotificationPopup item={current} canOpen={currentHref !== null} onOpen={openBar} onListen={listenFromBar} onClose={closeBar} />
      ) : null}
    </InboxContext.Provider>
  )
}

export function useInbox() {
  const ctx = useContext(InboxContext)
  if (!ctx) throw new Error('useInbox must be used within InboxProvider')
  return ctx
}
