/**
 * Decides when a live azan is over, from the microphone level (0–255) sampled about twice a second.
 *
 * The azan has pauses of several seconds between its phrases, so only a long, unbroken quiet counts
 * as the end. Quiet is added up from samples, never from the clock: if samples stop arriving the
 * azan is not cut.
 */

/** Every azan gets at least this long. Nothing but the admin stops it earlier, however quiet it is. */
export const MIN_AZAN_MS = 3 * 60_000
/** After that, unbroken quiet that ends the broadcast. Longer than any pause inside the azan. */
export const QUIET_STOP_MS = 30_000
/** Quiet after which the admin sees the countdown. */
export const QUIET_WARN_MS = 15_000
/** In a noisy mosque: this long with only background sound, clearly softer than the azan was. */
export const NOISE_STOP_MS = 60_000
/** Last resort when the noise is as loud as the azan itself. A full azan takes 3 to 5 minutes. */
export const MAX_AZAN_MS = 8 * 60_000

export const SAMPLE_MS = 500

/** Below this the mic hears only the room. */
const FLOOR = 25
/** Under this share of the azan's own level, the sound counts as quiet. */
const QUIET_SHARE = 0.3
/** Under this share it is background noise, not azan. */
const NOISE_SHARE = 0.55
/** Sound needed before the azan counts as begun, so a cough or a knock doesn't set its level. */
const BEGIN_SAMPLES = 8_000 / SAMPLE_MS
/** The azan's level comes from its last two minutes of sound. */
const LEVEL_SAMPLES = 120_000 / SAMPLE_MS

export type AzanEnd = 'quiet' | 'noise' | 'limit'

export class AzanEndDetector {
  private readonly startedAt: number
  private lastAt: number | null = null
  private begunAt: number | null = null
  private levels: number[] = []
  private loudInRow = 0
  private azanInRow = 0
  private quietMs = 0
  private noiseMs = 0

  constructor(now: number) {
    this.startedAt = now
  }

  /** One microphone level reading. */
  push(volume: number, now: number) {
    // A browser tab in the background samples more slowly; a long gap still counts as one second at most.
    const step = this.lastAt == null ? SAMPLE_MS : Math.min(1000, Math.max(0, now - this.lastAt))
    this.lastAt = now
    const azan = this.azanLevel()

    // Two in a row: a single knock must not restart either count.
    const loud = volume >= Math.max(FLOOR, azan * QUIET_SHARE)
    this.loudInRow = loud ? this.loudInRow + 1 : 0
    this.quietMs = this.loudInRow >= 2 ? 0 : loud ? this.quietMs : this.quietMs + step

    if (this.begunAt != null) {
      const likeAzan = volume >= Math.max(FLOOR, azan * NOISE_SHARE)
      this.azanInRow = likeAzan ? this.azanInRow + 1 : 0
      this.noiseMs = this.azanInRow >= 2 ? 0 : likeAzan ? this.noiseMs : this.noiseMs + step
    }

    if (!loud) return
    this.levels.push(volume)
    if (this.levels.length > LEVEL_SAMPLES) this.levels.shift()
    if (this.begunAt == null && this.levels.length >= BEGIN_SAMPLES) this.begunAt = now
  }

  /** Why the broadcast should end now, or null to carry on. */
  ended(now: number): AzanEnd | null {
    if (now - this.startedAt < MIN_AZAN_MS) return null
    if (this.quietMs >= QUIET_STOP_MS) return 'quiet'
    if (this.noiseMs >= NOISE_STOP_MS) return 'noise'
    if (this.begunAt != null && now - this.begunAt >= MAX_AZAN_MS) return 'limit'
    // The microphone never gave a single reading.
    if (this.lastAt == null && now - this.startedAt >= QUIET_STOP_MS) return 'quiet'
    return null
  }

  /** Seconds left before the broadcast stops, or null while the azan is being heard. */
  stopsIn(now: number): number | null {
    const silence = Math.min(QUIET_STOP_MS - this.quietMs, NOISE_STOP_MS - this.noiseMs)
    if (silence > QUIET_STOP_MS - QUIET_WARN_MS) return null
    const left = Math.max(silence, this.startedAt + MIN_AZAN_MS - now)
    if (left > QUIET_STOP_MS - QUIET_WARN_MS) return null
    return Math.max(0, Math.ceil(left / 1000))
  }

  /** How loud the azan itself is. 0 until it has begun. */
  private azanLevel(): number {
    if (this.begunAt == null) return 0
    const sorted = [...this.levels].sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length * 0.75)] ?? 0
  }
}
