import type { IAgoraRTCClient, ILocalAudioTrack, IAgoraRTC } from 'agora-rtc-sdk-ng'

export interface AgoraCredentials {
  configured: boolean
  appId: string | null
  channel: string
  uid: number
  role: 'publisher' | 'subscriber'
  token: string | null
  expiresIn?: number
}

export type BroadcastEvents = {
  /** Microphone level, 0–255, every `levelEveryMs`. */
  onLevel?: (volume: number) => void
  levelEveryMs?: number
  /** Keep a recording. Phones always do; a browser only when asked. */
  record?: boolean
  /** The server's time limit for this azan was reached. */
  onExpired?: () => void
}

/** How long a listener waits for the mosque to come back after its sound drops. */
const REJOIN_WAIT_MS = 15_000

/** The browser library is large and needs a window, so it loads only when someone goes live or listens. */
async function loadAgora(): Promise<IAgoraRTC> {
  const loaded = (await import('agora-rtc-sdk-ng')) as unknown as { default?: IAgoraRTC } & IAgoraRTC
  const agora = loaded.default ?? loaded
  agora.setLogLevel(3)
  return agora
}

/** Every current browser can send and play live sound. */
export function isAgoraNativeAvailable(): boolean {
  return typeof window === 'undefined' || typeof window.RTCPeerConnection !== 'undefined'
}

/** MP4 first, because iPhones can't play WebM everywhere. */
const RECORD_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/mp4', 'audio/webm']

function recordTrack(track: MediaStreamTrack): { stop: () => Promise<string | null> } | null {
  try {
    const mimeType = RECORD_TYPES.find((type) => MediaRecorder.isTypeSupported(type))
    if (!mimeType) return null
    const recorder = new MediaRecorder(new MediaStream([track]), { mimeType, audioBitsPerSecond: 64_000 })
    const parts: Blob[] = []
    recorder.ondataavailable = (event) => {
      if (event.data.size) parts.push(event.data)
    }
    const finished = new Promise<string | null>((resolve) => {
      recorder.onstop = () => resolve(parts.length ? URL.createObjectURL(new Blob(parts, { type: mimeType })) : null)
      recorder.onerror = () => resolve(null)
    })
    recorder.start()
    return {
      stop: () => {
        if (recorder.state !== 'inactive') recorder.stop()
        return finished
      },
    }
  } catch {
    return null
  }
}

/** Mosque admin: publish this computer's microphone to the mosque Agora channel. */
export class AzanBroadcaster {
  private client: IAgoraRTCClient | null = null
  private track: ILocalAudioTrack | null = null
  private levelTimer: ReturnType<typeof setInterval> | null = null
  private recorder: ReturnType<typeof recordTrack> = null

  async start(creds: AgoraCredentials, events: BroadcastEvents = {}): Promise<void> {
    if (!creds.appId) {
      throw new Error('Live audio is not configured on the server (missing Agora App ID).')
    }
    await this.stop()
    const agora = await loadAgora()
    const client = agora.createClient({ mode: 'live', codec: 'vp8' })
    this.client = client
    try {
      const track = await agora.createMicrophoneAudioTrack({ encoderConfig: 'speech_standard' })
      this.track = track
      await client.setClientRole('host')
      client.on('token-privilege-did-expire', () => {
        if (this.client === client) events.onExpired?.()
      })
      await client.join(creds.appId, creds.channel, creds.token, creds.uid || null)
      await client.publish(track)
      if (events.record) this.recorder = recordTrack(track.getMediaStreamTrack())
      if (events.onLevel) {
        this.levelTimer = setInterval(() => {
          // The browser gives 0–1; phones give 0–255.
          if (this.track === track) events.onLevel?.(track.getVolumeLevel() * 255)
        }, events.levelEveryMs ?? 500)
      }
    } catch (error) {
      await this.stop()
      throw error
    }
  }

  /** Returns the recording's address when one was asked for. */
  async stop(): Promise<string | null> {
    if (this.levelTimer) clearInterval(this.levelTimer)
    this.levelTimer = null
    const { client, track, recorder } = this
    this.client = null
    this.track = null
    this.recorder = null
    // Before the microphone closes, or the end would be missing.
    const recording = recorder ? await recorder.stop() : null
    track?.stop()
    track?.close()
    await client?.leave().catch(() => {})
    return recording
  }

  get active() {
    return this.client !== null
  }
}

/** Listen to a mosque's live azan broadcast. */
export class AzanListener {
  private client: IAgoraRTCClient | null = null
  private goneTimer: ReturnType<typeof setTimeout> | null = null

  /** onEnded runs once when the mosque has stopped, so nobody stays connected to an empty channel. */
  async start(creds: AgoraCredentials, onEnded?: () => void): Promise<void> {
    if (!creds.appId) {
      throw new Error('Live audio is not configured on the server (missing Agora App ID).')
    }
    await this.stop()
    const agora = await loadAgora()
    const client = agora.createClient({ mode: 'live', codec: 'vp8' })
    this.client = client
    const end = () => {
      if (this.client === client) onEnded?.()
    }
    client.on('user-published', async (user, mediaType) => {
      if (mediaType !== 'audio' || this.client !== client) return
      this.clearGoneTimer()
      try {
        const track = await client.subscribe(user, 'audio')
        if (this.client === client) track.play()
      } catch {
        this.waitForMosque(end)
      }
    })
    // A short network drop at the mosque also lands here, so wait for it to come back.
    // After a quick restart the new broadcaster can already be here when the old one is reported gone.
    client.on('user-left', (left) => {
      if (this.client !== client) return
      if (!client.remoteUsers.some((user) => user.uid !== left.uid && user.hasAudio)) this.waitForMosque(end)
    })
    client.on('token-privilege-did-expire', end)
    this.waitForMosque(end)
    try {
      await client.setClientRole('audience')
      await client.join(creds.appId, creds.channel, creds.token, creds.uid || null)
    } catch (error) {
      await this.stop()
      throw error
    }
  }

  private waitForMosque(end: () => void) {
    this.clearGoneTimer()
    this.goneTimer = setTimeout(end, REJOIN_WAIT_MS)
  }

  private clearGoneTimer() {
    if (this.goneTimer) clearTimeout(this.goneTimer)
    this.goneTimer = null
  }

  async stop(): Promise<void> {
    this.clearGoneTimer()
    const client = this.client
    this.client = null
    client?.remoteUsers.forEach((user) => user.audioTrack?.stop())
    await client?.leave().catch(() => {})
  }

  get active() {
    return this.client !== null
  }
}
