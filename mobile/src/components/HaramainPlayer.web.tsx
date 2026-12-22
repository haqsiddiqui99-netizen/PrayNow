import { View } from 'react-native'

export const HARAMAIN_PLAYS_HERE: boolean = true

/**
 * The channel's official live video in YouTube's own player. It stays visible while it plays:
 * YouTube does not allow only the sound to be used.
 */
export function HaramainPlayer({ channelId, title }: { channelId: string; title: string }) {
  return (
    <View style={{ width: '100%', maxWidth: 640, aspectRatio: 16 / 9, alignSelf: 'center', borderRadius: 14, overflow: 'hidden', backgroundColor: '#000' }}>
      <iframe
        title={title}
        // By channel, not by video, so it still works after the channel restarts its stream.
        src={`https://www.youtube.com/embed/live_stream?channel=${channelId}&autoplay=1&playsinline=1`}
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        // YouTube refuses to play without knowing the site, and our server hides it by default.
        referrerPolicy="strict-origin-when-cross-origin"
        style={{ width: '100%', height: '100%', border: 0, display: 'block' }}
      />
    </View>
  )
}
