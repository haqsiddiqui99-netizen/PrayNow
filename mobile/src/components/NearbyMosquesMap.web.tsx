import { useEffect, useMemo, useRef, useState } from 'react'
import { View } from 'react-native'
import { NearbyMosquesList } from '@/src/components/NearbyMosquesList'
import { paperColors } from '@/src/constants/theme'
import { useLanguage } from '@/src/context/LanguageContext'
import { makeStyles } from '@/src/context/ThemeContext'
import type { Mosque } from '@/src/types'
import { mosqueMapHtml } from '@/src/utils/mosqueMapHtml'

type Props = {
  mosques: Mosque[]
  userLat: number
  userLng: number
  selectedId?: string | null
  onSelectMosque: (mosque: Mosque) => void
  onOpenInGoogleMaps?: () => void
}

/** The map has this long to load before the list takes its place, e.g. when the map server is blocked. */
const LOAD_MS = 15000

/** Browser: an OpenStreetMap map with a pin per mosque. Tapping a pin selects the mosque. */
export function NearbyMosquesMap(props: Props) {
  const { mosques, userLat, userLng, selectedId, onSelectMosque } = props
  const styles = useStyles()
  const { t, mosqueName } = useLanguage()
  const frame = useRef<HTMLIFrameElement | null>(null)
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false)

  const pinned = useMemo(() => mosques.filter((m) => Number.isFinite(m.lat) && Number.isFinite(m.lng)), [mosques])
  const html = useMemo(
    () =>
      mosqueMapHtml(
        pinned.map((m) => ({ id: String(m.id), name: mosqueName(m), lat: m.lat, lng: m.lng })),
        Number.isFinite(userLat) && Number.isFinite(userLng) ? { lat: userLat, lng: userLng } : null,
        t('map.showAll'),
      ),
    [pinned, userLat, userLng, mosqueName, t],
  )

  // The latest list and handler, without reloading the map when only they change.
  const latest = useRef({ pinned, onSelectMosque })
  latest.current = { pinned, onSelectMosque }

  useEffect(() => {
    setReady(false)
    const timer = setTimeout(() => setFailed(true), LOAD_MS)
    const onMessage = (event: MessageEvent) => {
      if (!frame.current || event.source !== frame.current.contentWindow || typeof event.data !== 'string') return
      let msg: { type?: string; id?: string }
      try {
        msg = JSON.parse(event.data)
      } catch {
        return
      }
      if (msg.type === 'ready') {
        clearTimeout(timer)
        setReady(true)
      } else if (msg.type === 'failed') {
        clearTimeout(timer)
        setFailed(true)
      } else if (msg.type === 'select') {
        const mosque = latest.current.pinned.find((m) => String(m.id) === msg.id)
        if (mosque) latest.current.onSelectMosque(mosque)
      }
    }
    window.addEventListener('message', onMessage)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
    }
  }, [html])

  // Marks the mosque chosen in the app, also when it was chosen outside the map.
  useEffect(() => {
    if (!ready) return
    frame.current?.contentWindow?.postMessage(JSON.stringify({ type: 'select', id: selectedId ? String(selectedId) : null }), '*')
  }, [ready, selectedId])

  if (failed || pinned.length === 0) return <NearbyMosquesList {...props} />

  return (
    <View style={styles.wrap}>
      <iframe
        ref={frame}
        title={t('map.title')}
        srcDoc={html}
        // Scripts only: the map page can't reach the app's storage or sign-in.
        sandbox="allow-scripts allow-popups"
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
      />
    </View>
  )
}

const useStyles = makeStyles(({ mode }) => {
  const paper = paperColors(mode)
  return {
    wrap: {
      height: 340,
      borderRadius: 20,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: paper.line,
      backgroundColor: paper.chip,
    },
  }
})
