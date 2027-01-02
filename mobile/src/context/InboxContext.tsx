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
import { router, usePathname } from 'expo-router'
import { AtMosqueBar } from '@/src/components/AtMosqueBar'
import { JazakAllahBar } from '@/src/components/JazakAllahBar'
import { KeepAnnouncementBar } from '@/src/components/KeepAnnouncementBar'
import { DayCheck } from '@/src/components/DayCheck'
import { BackupAsk } from '@/src/components/BackupAsk'
import { QazaAsk } from '@/src/components/QazaAsk'
import { OpeningWindow } from '@/src/components/OpeningWindow'
import { NotificationPopup } from '@/src/components/NotificationPopup'
import { NotificationWindow } from '@/src/components/NotificationWindow'
import { useAuth } from '@/src/context/AuthContext'
import { useAtMosque } from '@/src/hooks/useAtMosque'
import { useOpening } from '@/src/hooks/useOpening'
import { useBackupAsk } from '@/src/hooks/useBackupAsk'
import { closeQazaAsk, useQazaAsk } from '@/src/services/qazaAsk'
import { LAST_CALL } from '@/src/services/lastCall'
import { HARAMAIN_ALERTS } from '@/src/services/haramainAlerts'
import {
  fetchMyNotifications,
  clearNotifications,
  markAllNotificationsRead,
  removeNotification,
  markNotificationRead,
  type AppNotification,
  type MosqueJanaza,
} from '@/src/services/api'
import { listenForPushOpens, listenForPushArrivals, registerForPushNotificationsAsync } from '@/src/services/pushNotifications'
import { setNotificationBarReady } from '@/src/services/notificationDisplay'
import { showToast } from '@/src/components/AppToast'
import { useLanguage } from '@/src/context/LanguageContext'
import { getAllLiveSessions, observeLiveSessions } from '@/src/store/liveAzanSessions'
import { getAzanState, listenForHeardAnnouncements, listenForHeardAzans, toggleLiveAzan, type HeardAnnouncement, type HeardAzan } from '@/src/utils/azanAudio'
import { addToBar, barItemFromInbox, barItemFromJanaza, barItemFromPush, findInInbox, type BarItem } from '@/src/utils/notificationBar'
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
  /** Both resolve to false when it did not work; the notifications are then back in the list. */
  remove: (id: string) => Promise<boolean>
  clearAll: () => Promise<boolean>
  /** Shows its details in a window and marks it as read. */
  openNotification: (item: AppNotification) => void
  /** The same window for a janaza on a mosque's card, also for someone with no notification about it. */
  openJanaza: (janaza: MosqueJanaza) => void
}

const InboxContext = createContext<InboxContextValue | null>(null)

export function InboxProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const { t } = useLanguage()
  const pathname = usePathname()
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  /** Waiting for the bar at the bottom; the first one is on screen. */
  const [bar, setBar] = useState<BarItem[]>([])
  const [heard, setHeard] = useState<HeardAnnouncement | null>(null)
  const [heardAzan, setHeardAzan] = useState<HeardAzan | null>(null)
  /** The notification whose details are open. */
  const [viewing, setViewing] = useState<BarItem | null>(null)
  const latest = useRef<AppNotification[]>([])
  /** Ids already loaded once, so only notifications that arrive later pop up. Null until the first load. */
  const seen = useRef<Set<string> | null>(null)
  /** Deleted here, so a list that was already on its way does not bring them back. */
  const gone = useRef(new Set<string>())

  const reload = useCallback(async () => {
    if (!user) {
      setNotifications([])
      setUnreadCount(0)
      latest.current = []
      setViewing(null)
      seen.current = null
      setBar([])
      setHeard(null)
      return
    }
    setLoading(true)
    try {
      const list = (await fetchMyNotifications()).notifications.filter((n) => !gone.current.has(n.id))
      const known = seen.current
      const fresh = known ? list.filter((n) => !n.read && !known.has(n.id)) : []
      seen.current = new Set([...(known ?? []), ...list.map((n) => n.id)])
      // On a phone the push itself brings up the bar.
      if (fresh.length && Platform.OS === 'web') setBar((queue) => addToBar(queue, fresh.map(barItemFromInbox).filter((item) => !alreadyHearing(item))))
      latest.current = list
      setNotifications(list)
      setUnreadCount(list.filter((n) => !n.read).length)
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

  const openWindow = useCallback((item: BarItem) => {
    // The azan is on now, so go straight to where it can be heard.
    if (item.refId === HARAMAIN_ALERTS) {
      router.navigate('/(tabs)/live-azan')
      return
    }
    // There it can be ticked.
    if (item.type === LAST_CALL) {
      router.navigate('/tracker')
      return
    }
    setViewing(item)
    if (item.reminder) return
    if (item.inboxId) {
      if (latest.current.some((n) => n.id === item.inboxId && !n.read)) void markReadRef.current(item.inboxId)
      return
    }
    // A push has only its text; the inbox entry has the rest.
    void reload().then(() => {
      const found = findInInbox(latest.current, item)
      if (!found) return
      setViewing((open) => (open?.key === item.key ? { ...open, inboxId: found.id } : open))
      if (!found.read) void markReadRef.current(found.id)
    })
  }, [reload])
  const openNotification = useCallback((item: AppNotification) => openWindow(barItemFromInbox(item)), [openWindow])
  const openJanaza = useCallback((janaza: MosqueJanaza) => {
    const sent = latest.current.find((n) => n.type === 'janaza' && n.refId === janaza.id)
    if (sent) openWindow({ ...barItemFromInbox(sent), janaza })
    else setViewing(barItemFromJanaza(janaza))
  }, [openWindow])

  useEffect(() => {
    if (!user) return
    return listenForPushOpens(
      (opened) => {
        const item = barItemFromPush(opened)
        if (item) openWindow(item)
        else router.push('/notifications')
      },
      // HaramainAlertSync and LastCallSync open these, signed in or not.
      (opened) => opened.data.group !== HARAMAIN_ALERTS && opened.data.group !== LAST_CALL,
    )
  }, [user, openWindow])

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
  // Guests listen too, so this needs no account.
  useEffect(() => listenForHeardAzans(setHeardAzan), [])
  const closeHeard = useCallback(() => {
    setHeard(null)
    void reload()
  }, [reload])

  const current = bar[0] ?? null
  const closeBar = useCallback(() => setBar((queue) => queue.slice(1)), [])
  const openBar = useCallback(() => {
    if (!current) return
    closeBar()
    openWindow(current)
  }, [current, closeBar, openWindow])
  /** Plays the live azan and opens the mosque's page, where it can be stopped. */
  const listenTo = useCallback((item: BarItem) => {
    const mosqueId = item.mosqueId
    const id = item.inboxId ?? findInInbox(latest.current, item)?.id
    if (id && latest.current.some((n) => n.id === id && !n.read)) void markReadRef.current(id)
    if (!mosqueId) return
    router.push(`/mosque/${mosqueId}`)
    const state = getAzanState()
    // The same call also stops, so leave an azan that is already playing alone.
    if (state.playing && state.id === `${mosqueId}-live`) return
    void toggleLiveAzan(mosqueId, `${mosqueId}-live`).catch((error) =>
      showToast(error instanceof Error && error.message ? error.message : t('mosque.liveFail'), 'cloud-offline-outline'),
    )
  }, [t])
  const listenFromBar = useCallback(() => {
    if (!current) return
    closeBar()
    listenTo(current)
  }, [current, closeBar, listenTo])

  const markRead = useCallback(async (id: string) => {
    latest.current = latest.current.map((n) => (n.id === id ? { ...n, read: true } : n))
    setNotifications(latest.current)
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
    latest.current = latest.current.map((n) => ({ ...n, read: true }))
    setNotifications(latest.current)
    setUnreadCount(0)
    try {
      await markAllNotificationsRead()
    } catch {
      void reload()
    }
  }, [reload])

  const drop = useCallback(async (ids: string[], work: () => Promise<void>) => {
    const before = latest.current
    ids.forEach((id) => gone.current.add(id))
    const show = (list: AppNotification[]) => {
      latest.current = list
      setNotifications(list)
      setUnreadCount(list.filter((n) => !n.read).length)
    }
    show(before.filter((n) => !gone.current.has(n.id)))
    setViewing((open) => (open?.inboxId && gone.current.has(open.inboxId) ? null : open))
    try {
      await work()
      return true
    } catch {
      ids.forEach((id) => gone.current.delete(id))
      const now = new Set(latest.current.map((n) => n.id))
      const back = before.filter((n) => ids.includes(n.id) && !now.has(n.id))
      show([...latest.current, ...back].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)))
      return false
    }
  }, [])
  const remove = useCallback((id: string) => drop([id], () => removeNotification(id)), [drop])
  const clearAll = useCallback(async () => {
    const all = latest.current
    if (!all.length) return true
    return drop(all.map((n) => n.id), () => clearNotifications(all[0].createdAt))
  }, [drop])

  const value = useMemo(
    () => ({ notifications, unreadCount, loading, reload, markRead, markAllRead, remove, clearAll, openNotification, openJanaza }),
    [notifications, unreadCount, loading, reload, markRead, markAllRead, remove, clearAll, openNotification, openJanaza],
  )

  const { here, ask, close: closeHere, markShown, hide: hideHere } = useAtMosque()
  // Not over the owner's pages or a sign-in, nor on the page it would open.
  const showHere = here.length > 0 && !/^\/(admin|login)/.test(pathname) && !here.some(({ id }) => pathname === `/mosque/${id}`)

  const onMainPage = /^\/(mosques|live-azan|halal|more)?$/.test(pathname)
  const { turn: opening, up: openingUp, markUp: markOpeningUp, close: closeOpening } = useOpening(onMainPage)
  // The mosque's own message already tells the namaz there.
  useEffect(() => {
    if (viewing || (showHere && !openingUp)) closeOpening()
  }, [viewing, showHere, openingUp, closeOpening])
  const openingWindow =
    opening !== null && !/^\/(admin|login|jamaats)/.test(pathname) ? <OpeningWindow key={opening} onUp={markOpeningUp} onClose={closeOpening} /> : null

  const asking = useQazaAsk()
  const backup = useBackupAsk()
  const backupAsk = backup.ask ? <BackupAsk key={backup.ask.kind} ask={backup.ask} onShown={backup.shown} onClose={backup.close} /> : null
  const [checkUp, setCheckUp] = useState(false)
  // After the namaz window, never over another page.
  const dayCheck = checkUp || (onMainPage && opening === null) ? <DayCheck onUp={() => setCheckUp(true)} onClose={() => setCheckUp(false)} /> : null

  const entry = viewing?.inboxId ? notifications.find((n) => n.id === viewing.inboxId) ?? null : null
  // Removing the notification from its own window also closes the window.
  const shown = viewing && (entry || !viewing.inboxId) ? viewing : null
  const shownHref = shown ? notificationHref(shown, user) : null

  return (
    <InboxContext.Provider value={value}>
      {children}
      {shown ? (
        <NotificationWindow
          key={shown.key}
          item={shown}
          entry={entry}
          hasPage={shownHref !== null && shownHref !== pathname}
          onOpenPage={() => {
            setViewing(null)
            if (shownHref) router.push(shownHref)
          }}
          onListen={() => {
            setViewing(null)
            listenTo(shown)
          }}
          onDelete={async () => {
            if (!entry) return
            if (await remove(entry.id)) showToast(t('ann.removed'))
            else showToast(t('ann.fail'), 'cloud-offline-outline')
          }}
          onChanged={reload}
          onClose={() => setViewing(null)}
        />
      ) : openingUp && openingWindow ? (
        // The bars wait below it until it is closed.
        openingWindow
      ) : backup.ask?.kind === 'restore' && !/^\/(admin|login)/.test(pathname) ? (
        backupAsk
      ) : asking !== null && !/^\/(admin|login)/.test(pathname) ? (
        <QazaAsk key={asking} onClose={closeQazaAsk} />
      ) : checkUp ? (
        dayCheck
      ) : heard ? (
        <KeepAnnouncementBar key={heard.sessionId} heard={heard} onDone={closeHeard} />
      ) : heardAzan ? (
        <JazakAllahBar key={heardAzan.listenId} azan={heardAzan} onDone={() => setHeardAzan(null)} />
      ) : current ? (
        <NotificationPopup item={current} canOpen={!current.reminder || current.mosqueId !== null || current.type === LAST_CALL} onOpen={openBar} onListen={listenFromBar} onClose={closeBar} />
      ) : showHere ? (
        <AtMosqueBar
          key={here.map(({ id }) => id).join()}
          mosques={here}
          ask={ask}
          onAdd={({ id }) => {
            closeHere()
            router.push(`/mosque/${id}?times=1`)
          }}
          onOpen={({ id }) => {
            closeHere()
            router.push(`/mosque/${id}`)
          }}
          onShown={markShown}
          onHide={(mosques) => {
            hideHere(mosques)
            showToast(t('here.hidden'), 'checkmark-circle')
          }}
          onClose={closeHere}
        />
      ) : (
        openingWindow ?? (onMainPage && opening === null ? backupAsk : null) ?? dayCheck
      )}
    </InboxContext.Provider>
  )
}

export function useInbox() {
  const ctx = useContext(InboxContext)
  if (!ctx) throw new Error('useInbox must be used within InboxProvider')
  return ctx
}
