import { apiRequest } from '@/src/services/api'
import type { SetupItem } from '@/src/services/mosqueSetup'

/** The pages behind the menu on My mosque. */
export const MINE_PAGES = ['times', 'news', 'classes', 'nikah', 'ask', 'ramadan', 'donations', 'details'] as const
export type MinePage = (typeof MINE_PAGES)[number]

/** How many things wait for this admin's answer on each page. `setup` is what they may add to the mosque's page. */
export type ManagerWaiting = Partial<Record<MinePage, number>> & { confirmAccount?: boolean; setup?: SetupItem[] }

export const fetchManagerWaiting = (mosqueId: string) => apiRequest<ManagerWaiting>('GET', `/manager/mosques/${mosqueId}/waiting`)
