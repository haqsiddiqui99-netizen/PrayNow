/** "just now", "5 min ago", "3 h ago", "2 d ago", or a date for older times. */
export function timeAgo(iso: string | null | undefined, never = 'Never'): string {
  if (!iso) return never
  const ms = Date.now() - new Date(iso).getTime()
  if (!Number.isFinite(ms)) return never
  const min = Math.floor(ms / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.floor(min / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.floor(h / 24)
  if (d < 30) return `${d} d ago`
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

export function shortDate(iso: string | null | undefined): string {
  if (!iso) return '–'
  return new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}
