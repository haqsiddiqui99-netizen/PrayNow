import { apiRequest } from '@/src/services/api'

/** The pages behind the menu on My mosque. */
export const MINE_PAGES = ['times', 'news', 'classes', 'nikah', 'ramadan', 'donations', 'details'] as const
export type MinePage = (typeof MINE_PAGES)[number]

/** How many things wait for this admin's answer on each page. */
export type ManagerWaiting = Partial<Record<MinePage, number>> & { confirmAccount?: boolean }

export const fetchManagerWaiting = (mosqueId: string) => apiRequest<ManagerWaiting>('GET', `/manager/mosques/${mosqueId}/waiting`)
