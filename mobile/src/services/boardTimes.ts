import { apiRequest } from '@/src/services/api'
import type { GateFix } from '@/src/services/mosquePins'
import type { BoardTimes } from '@/src/utils/boardTimes'

/** Times a visitor read from a mosque's board, waiting for an answer. */
export type TimeReport = {
  id: string
  mosqueName: string
  area: string
  times: BoardTimes
  /** What is shown now. */
  now: BoardTimes
  /** Other people who sent the same. */
  same: number
  awayM: number
  by: string
  /** For the app owner: the mosque has an admin, who has not answered. */
  late: boolean
  createdAt: string
}

export const sendBoardTimes = (mosqueId: string, times: BoardTimes, fix: GateFix) =>
  apiRequest<{ sent: boolean }>('POST', `/mosques/${mosqueId}/board-times`, { times, ...fix })
/** Without a mosque: everything waiting for the app owner. */
export const fetchTimeReports = async (mosqueId?: string) =>
  (await apiRequest<{ reports: TimeReport[] }>('GET', mosqueId ? `/manager/mosques/${mosqueId}/board-times` : '/admin/board-times')).reports
export const decideTimeReport = (id: string, use: boolean) => apiRequest<{ ok: boolean }>('PUT', `/manager/board-times/${id}`, { use })
