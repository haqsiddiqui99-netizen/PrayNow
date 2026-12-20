import Constants from 'expo-constants'
import { cacheDirectory } from 'expo-file-system/legacy'
import type { IRtcEngineEventHandler } from 'react-native-agora'

export interface AgoraCredentials {
  configured: boolean
  appId: string | null
  channel: string
  uid: number
  role: 'publisher' | 'subscriber'
  token: string | null
  expiresIn?: number
}

type AgoraModule = typeof import('react-native-agora')

function isExpoGo(): boolean {
  return Constants.appOwnership === 'expo'
}

/** Minimal engine surface used by this module (avoids importing react-native-agora at load time). */
type AzanRtcEngine = {
  initialize(opts: { appId: string }): number
  setChannelProfile(profile: number): number
  enableAudio(): number
  setClientRole(role: number): number
  joinChannel(token: string, channelId: string, uid: number, options: object): number
  leaveChannel(): number
  release(sync?: boolean): void
  startAudioRecording(config: {
    filePath?: string
    encode?: boolean
    sampleRate?: number
    fileRecordingType?: number
    quality?: number
  }): number
  stopAudioRecording(): number
  enableAudioVolumeIndication(interval: number, smooth: number, reportVad: boolean): number
  registerEventHandler(handler: IRtcEngineEventHandler): boolean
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

const LAST_AZAN_FILE = 'praynow-last-azan.aac'

/** Agora wants a filesystem path. The cache helper returns a file:// URI. */
function lastAzanPaths(): { uri: string; nativePath: string } | null {
  if (!cacheDirectory) return null
  const uri = `${cacheDirectory}${LAST_AZAN_FILE}`
  return { uri, nativePath: uri.replace(/^file:\/\//, '') }
}

/** Lazy-load native Agora — top-level import crashes Expo Go (module not linked). */
let cachedModule: AgoraModule | null | undefined
let cachedAvailable: boolean | undefined

function loadAgora(): AgoraModule | null {
  if (cachedModule !== undefined) return cachedModule
  if (isExpoGo()) {
    cachedModule = null
    return null
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    cachedModule = require('react-native-agora') as AgoraModule
  } catch {
    cachedModule = null
  }
  return cachedModule
}

function createEngine(appId: string): AzanRtcEngine {
  const agora = loadAgora()
  if (!agora) throw new Error('Agora native module is not available')
  const engine = agora.createAgoraRtcEngine()
  const code = engine.initialize({ appId })
  if (code < 0) {
    engine.release(true)
    throw new Error(`Could not start live sound (${code})`)
  }
  engine.setChannelProfile(agora.ChannelProfileType.ChannelProfileLiveBroadcasting)
  engine.enableAudio()
  return engine
}

function joinLiveChannel(engine: AzanRtcEngine, creds: AgoraCredentials, role: number): void {
  const agora = loadAgora()
  if (!agora) throw new Error('Agora native module is not available')
  const code = engine.joinChannel(creds.token ?? '', creds.channel, creds.uid || 0, {
    clientRoleType: role,
    channelProfile: agora.ChannelProfileType.ChannelProfileLiveBroadcasting,
    publishMicrophoneTrack: role === agora.ClientRoleType.ClientRoleBroadcaster,
    autoSubscribeAudio: true,
  })
  if (code < 0) {
    throw new Error(`Could not join live azan channel (${code})`)
  }
}

/** True when the native Agora module is linked (dev/EAS build, not Expo Go). */
export function isAgoraNativeAvailable(): boolean {
  if (cachedAvailable !== undefined) return cachedAvailable
  const agora = loadAgora()
  if (!agora) {
    cachedAvailable = false
    return false
  }
  try {
    const engine = agora.createAgoraRtcEngine()
    engine.release(true)
    cachedAvailable = true
  } catch {
    cachedAvailable = false
  }
  return cachedAvailable
}

/** Mosque admin: publish microphone to the mosque Agora channel. */
export class AzanBroadcaster {
  private engine: AzanRtcEngine | null = null
  /** Agora gives every caller the same engine object, so each start gets its own number. */
  private run = 0
  private recordTimer: ReturnType<typeof setTimeout> | null = null
  private recordUri: string | null = null

  async start(creds: AgoraCredentials, events: BroadcastEvents = {}): Promise<void> {
    if (!creds.appId) {
      throw new Error('Live audio is not configured on the server (missing Agora App ID).')
    }
    if (!isAgoraNativeAvailable()) {
      throw new Error(
        'Mic broadcast needs a PrayNow dev build (not Expo Go). Use web admin or run: npm run eas:preview',
      )
    }
    const agora = loadAgora()!
    await this.stop()
    const run = this.run
    const engine = createEngine(creds.appId)
    // Set at once, so a failure below still closes it.
    this.engine = engine
    engine.setClientRole(agora.ClientRoleType.ClientRoleBroadcaster)
    engine.registerEventHandler({
      onAudioVolumeIndication: (_connection, speakers) => {
        if (this.run !== run) return
        // uid 0 is this phone's own microphone.
        const own = speakers.find((speaker) => !speaker.uid)
        if (own) events.onLevel?.(own.volume ?? 0)
      },
      // Later, not inside the callback: stopping releases the engine, which must not happen from its own callback.
      onRequestToken: () => {
        setTimeout(() => {
          if (this.run === run) events.onExpired?.()
        }, 0)
      },
    })
    if (events.onLevel) engine.enableAudioVolumeIndication(events.levelEveryMs ?? 500, 3, false)
    joinLiveChannel(engine, creds, agora.ClientRoleType.ClientRoleBroadcaster)
    this.scheduleRecording()
  }

  /** Join is async, so wait briefly before writing the local mic file. */
  private scheduleRecording() {
    this.clearRecordTimer()
    this.recordTimer = setTimeout(() => {
      this.recordTimer = null
      this.beginLocalRecording()
    }, 800)
  }

  private clearRecordTimer() {
    if (!this.recordTimer) return
    clearTimeout(this.recordTimer)
    this.recordTimer = null
  }

  private beginLocalRecording() {
    const engine = this.engine
    const agora = loadAgora()
    const paths = lastAzanPaths()
    if (!engine || !agora || !paths) return
    try {
      const code = engine.startAudioRecording({
        filePath: paths.nativePath,
        encode: true,
        sampleRate: 32000,
        fileRecordingType: agora.AudioFileRecordingType.AudioFileRecordingMic,
        quality: agora.AudioRecordingQualityType.AudioRecordingQualityLow,
      })
      this.recordUri = code === 0 ? paths.uri : null
    } catch {
      this.recordUri = null
    }
  }

  /** Leaves the channel and returns the local recording URI when one was written. */
  async stop(): Promise<string | null> {
    this.run += 1
    this.clearRecordTimer()
    const uri = this.recordUri
    this.recordUri = null
    const engine = this.engine
    this.engine = null
    if (!engine) return null
    try {
      if (uri) engine.stopAudioRecording()
      engine.leaveChannel()
      // Wait until it is really closed: a quick restart would otherwise clash with the old engine.
      engine.release(true)
    } catch {
      try {
        engine.release(true)
      } catch {
        /* already released */
      }
    }
    return uri
  }

  get active() {
    return this.engine !== null
  }
}

/** App user: listen to a mosque's live azan broadcast. */
export class AzanListener {
  private engine: AzanRtcEngine | null = null
  /** Agora gives every caller the same engine object, so each start gets its own number. */
  private run = 0
  private goneTimer: ReturnType<typeof setTimeout> | null = null
  /** Who is broadcasting. After a quick restart the new one can join before the old one is reported gone. */
  private hosts = new Set<number>()

  /** onEnded runs once when the mosque has stopped, so nobody stays connected to an empty channel. */
  async start(creds: AgoraCredentials, onEnded?: () => void): Promise<void> {
    if (!creds.appId) {
      throw new Error('Live audio is not configured on the server (missing Agora App ID).')
    }
    if (!isAgoraNativeAvailable()) {
      throw new Error('Live azan listening requires a PrayNow dev build (not Expo Go).')
    }
    const agora = loadAgora()!
    await this.stop()
    const run = this.run
    const engine = createEngine(creds.appId)
    // Set at once, so a failure below still closes it.
    this.engine = engine
    engine.setClientRole(agora.ClientRoleType.ClientRoleAudience)
    const end = () => {
      if (this.run === run) onEnded?.()
    }
    engine.registerEventHandler({
      onUserJoined: (_connection, uid) => {
        if (this.run !== run) return
        this.hosts.add(uid)
        this.clearGoneTimer()
      },
      // A short network drop at the mosque also lands here, so wait for it to come back.
      onUserOffline: (_connection, uid) => {
        if (this.run !== run) return
        this.hosts.delete(uid)
        if (!this.hosts.size) this.waitForMosque(end)
      },
      onRequestToken: () => {
        setTimeout(end, 0)
      },
    })
    // Covers joining just after the mosque stopped.
    this.waitForMosque(end)
    try {
      joinLiveChannel(engine, creds, agora.ClientRoleType.ClientRoleAudience)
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
    this.run += 1
    this.clearGoneTimer()
    this.hosts.clear()
    const engine = this.engine
    this.engine = null
    if (!engine) return
    try {
      engine.leaveChannel()
    } finally {
      engine.release(true)
    }
  }

  get active() {
    return this.engine !== null
  }
}
