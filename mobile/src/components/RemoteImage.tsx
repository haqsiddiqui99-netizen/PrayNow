import { Image as RNImage, type ImageStyle, type StyleProp } from 'react-native'

type ExpoImageModule = typeof import('expo-image')

/**
 * expo-image is a native module: it only exists in builds made after it was added.
 * Over-the-air updates also reach older installs, so load it defensively and fall back
 * to React Native's Image there instead of crashing.
 */
let ExpoImage: ExpoImageModule['Image'] | null = null
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  ExpoImage = (require('expo-image') as ExpoImageModule).Image
} catch {
  ExpoImage = null
}

/** A photo loaded from a web address: cached on disk and decoded off the main thread when expo-image is available. */
export function RemoteImage({
  uri,
  style,
  contentFit = 'cover',
  onError,
}: {
  uri: string
  style?: StyleProp<ImageStyle>
  contentFit?: 'cover' | 'contain'
  onError?: () => void
}) {
  if (ExpoImage) {
    return (
      <ExpoImage
        source={{ uri }}
        style={style as never}
        contentFit={contentFit}
        cachePolicy="disk"
        transition={150}
        onError={onError}
        accessibilityIgnoresInvertColors
      />
    )
  }
  return (
    <RNImage
      source={{ uri }}
      style={style}
      resizeMode={contentFit}
      onError={onError}
      accessibilityIgnoresInvertColors
    />
  )
}
