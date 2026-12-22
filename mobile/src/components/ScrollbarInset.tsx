import { Platform } from 'react-native'
import { useTheme } from '@/src/context/ThemeContext'

/**
 * On the web, keeps the scrollbar of the ScrollView with this `id` clear of a header and tab bar
 * that lie over the page. Phones draw their own thin scrollbar, so this shows nothing there.
 */
export function ScrollbarInset({ id, top, bottom }: { id: string; top: number; bottom: number }) {
  const { mode } = useTheme()
  if (Platform.OS !== 'web') return null
  const thumb = mode === 'dark' ? '#46517A' : '#B4BAC4'
  return (
    <style>{`
#${id}::-webkit-scrollbar { width: 10px; }
#${id}::-webkit-scrollbar-track { background: transparent; margin-top: ${Math.round(top)}px; margin-bottom: ${Math.round(bottom)}px; }
#${id}::-webkit-scrollbar-thumb { border: 2px solid transparent; border-radius: 5px; background: ${thumb} padding-box; }
`}</style>
  )
}
