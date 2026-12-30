import type { FastAlert } from '@/src/utils/fastDays'

/** The Sehri and Iftar alert choices live on Home. Other pages ask for them here. */
let wanted: FastAlert | null = null
let open: ((which: FastAlert) => void) | null = null

export function askForFastSheet(which: FastAlert) {
  if (open) open(which)
  else wanted = which
}

export function onFastSheetAsked(show: (which: FastAlert) => void): () => void {
  open = show
  if (wanted) show(wanted)
  wanted = null
  return () => {
    if (open === show) open = null
  }
}
