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
import { NotificationPopup } from '@/src/components/NotificationPopup'
import { useAuth } from '@/src/context/AuthContext'
import {
  fetchMyNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  type AppNotification,
} from '@/src/services/api'
import { listenForPushOpens, listenForPushArrivals, registerForPushNotificationsAsync } from '@/src/services/pushNotifications'
import { notificationHref } from '@/src/utils/notificationRoute'

/** The web app has no push, so it checks for new notifications this often while the page is in view. */
const WEB_CHECK_MS = 30_000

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
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [popup, setPopup] = useState<{ item: AppNotification; more: number } | null>(null)
  /** Ids already loaded once, so only notifications that arrive later pop up. Null until the first load. */
  const seen = useRef<Set<string> | null>(null)

  const reload = useCallback(async () => {
    if (!user) {
      setNotifications([])
      setUnreadCount(0)
      seen.current = null
      setPopup(null)
      return
    }
    setLoading(true)
    try {
      const data = await fetchMyNotifications()
      const known = seen.current
      const fresh = known ? data.notifications.filter((n) => !n.read && !known.has(n.id)) : []
      seen.current = new Set([...(known ?? []), ...data.notifications.map((n) => n.id)])
      // On a phone the system shows the push itself, even with the app open.
      if (fresh.length && Platform.OS === 'web') setPopup({ item: fresh[0], more: fresh.length - 1 })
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
    return listenForPushArrivals(() => void reload())
  }, [user, reload])

  useEffect(() => {
    if (!user || Platform.OS !== 'web' || typeof document === 'undefined') return
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, WEB_CHECK_MS)
    return () => clearInterval(timer)
  }, [user, reload])

  const closePopup = useCallback(() => setPopup(null), [])
  const openPopup = useCallback(() => {
    if (!popup) return
    const href = notificationHref(popup.item, user)
    setPopup(null)
    void markReadRef.current(popup.item.id)
    router.push(popup.more > 0 || !href ? '/notifications' : href)
  }, [popup, user])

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
      {popup ? <NotificationPopup item={popup.item} more={popup.more} onOpen={openPopup} onClose={closePopup} /> : null}
    </InboxContext.Provider>
  )
}

export function useInbox() {
  const ctx = useContext(InboxContext)
  if (!ctx) throw new Error('useInbox must be used within InboxProvider')
  return ctx
}
