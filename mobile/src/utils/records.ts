import type { FastStore } from '@/src/services/fastTracker'
import { QAZA_NAMES, type QazaCounts, type QazaStore, type TrackerStore } from '@/src/services/prayerTracker'
import type { QuranStore } from '@/src/services/quranTracker'
import type { TasbihStore } from '@/src/services/tasbih'
import type { Pause } from '@/src/utils/lastCall'

/** Everything the backup keeps. `pause` (days without namaz) only when its owner wants that. */
export type Records = {
  tracker: TrackerStore
  qaza: QazaStore
  fasts: FastStore
  quran: QuranStore
  /** Without today's tally, which is over at midnight. */
  tasbih: Pick<TasbihStore, 'current' | 'counts' | 'total'>
  pause?: Pause
}

/** The same text for the same content, in whatever order it was written. */
export function textOf(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(textOf).join()}]`
  if (!value || typeof value !== 'object') return JSON.stringify(value ?? null)
  const entries = Object.entries(value).filter(([, item]) => item !== undefined)
  return `{${entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, item]) => `${JSON.stringify(key)}:${textOf(item)}`).join()}}`
}

const most = (a: Record<string, number | undefined> = {}, b: Record<string, number | undefined> = {}) => {
  const out: Record<string, number> = {}
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) out[key] = Math.max(a[key] ?? 0, b[key] ?? 0)
  return out
}

function joinTracker(a: TrackerStore, b: TrackerStore): TrackerStore {
  const out: TrackerStore = { ...b }
  for (const [day, log] of Object.entries(a)) {
    const joined = { ...out[day] }
    for (const [name, on] of Object.entries(log) as [keyof typeof log, boolean | undefined][]) if (on || joined[name] === undefined) joined[name] = on
    out[day] = joined
  }
  return out
}

const sum = (counts: Partial<QazaCounts>) => QAZA_NAMES.reduce((total, name) => total + (counts[name] ?? 0), 0)

function joinQaza(a: QazaStore, b: QazaStore): QazaStore {
  // The old prayers of a plan are in `added`, so the two stay together.
  const list = Boolean(a.plan) !== Boolean(b.plan) ? (a.plan ? a : b) : sum(b.added) > sum(a.added) ? b : a
  return { added: list.added, plan: list.plan ?? null, madeUp: most(a.madeUp, b.madeUp), log: most(a.log, b.log) }
}

function joinFasts(a: FastStore, b: FastStore): FastStore {
  const days = { ...b.days }
  for (const [day, mark] of Object.entries(a.days)) if (mark === 'kept' || !days[day]) days[day] = mark
  const missed = Object.values(days).filter((mark) => mark === 'missed').length
  return { days, madeUp: Math.min(missed, Math.max(a.madeUp, b.madeUp)) }
}

function joinQuran(a: QuranStore, b: QuranStore): QuranStore {
  const ahead = b.khatams > a.khatams || (b.khatams === a.khatams && b.page > a.page) ? b : a
  return { page: ahead.page, khatams: ahead.khatams, log: most(a.log, b.log), goal: a.goal ?? b.goal }
}

function joinPause(a: Pause, b: Pause): Pause {
  const byStart = new Map(b.ranges.map((range) => [range.from, range]))
  for (const range of a.ranges) byStart.set(range.from, range)
  const ranges = [...byStart.values()].sort((x, y) => (x.from < y.from ? -1 : 1))
  const last = ranges[ranges.length - 1]
  const newer = last && !a.ranges.includes(last) ? b : a
  return { ranges, ended: newer.ended }
}

type Full = Required<Records>
type Part = keyof Full
const JOIN: { [K in Part]: (mine: Full[K], saved: Full[K]) => Full[K] } = {
  tracker: joinTracker,
  qaza: joinQaza,
  fasts: joinFasts,
  quran: joinQuran,
  tasbih: (a, b) => (b.total > a.total ? b : a),
  pause: joinPause,
}

/**
 * This phone's records with the saved ones. `base` is what both had the last time they were the same (null: never).
 * A part only one side changed since is taken from there; one that both changed is joined, and no mark is lost.
 */
export function joinRecords(mine: Records, saved: Partial<Records>, base: Partial<Records> | null): Records {
  const pick = <K extends Part>(part: K): Records[K] => {
    const a = mine[part] as Full[K] | undefined
    const b = saved[part] as Full[K] | undefined
    if (!b) return a as Records[K]
    if (!a) return b
    if (base?.[part]) {
      const before = textOf(base[part])
      if (textOf(a) === before) return b
      if (textOf(b) === before) return a
    }
    return JOIN[part](a, b)
  }
  return {
    tracker: pick('tracker'),
    qaza: pick('qaza'),
    fasts: pick('fasts'),
    quran: pick('quran'),
    tasbih: pick('tasbih'),
    pause: pick('pause'),
  }
}

/** Days with at least one marked prayer. */
export const markedDays = (tracker: TrackerStore) => Object.values(tracker).filter((log) => Object.values(log).some(Boolean)).length
