import { apiRequest, type AgoraCredentials } from '@/src/services/api'

/** How long an admin can speak. The server ends it a little later, in case the app can't. */
export const ANNOUNCEMENT_SECONDS = 60

export type AnnouncementState = {
  /** The button shows until then. Null when there was no azan in the last 30 minutes. */
  openUntil: string | null
  last: { sessionId: string; startedAt: string; voiceNotePath: string | null } | null
}

const path = (mosqueId: string) => `/manager/mosques/${encodeURIComponent(mosqueId)}/live-announcement`

export const fetchAnnouncementState = (mosqueId: string) => apiRequest<AnnouncementState>('GET', path(mosqueId))

export const startAnnouncement = (mosqueId: string) =>
  apiRequest<{ session: { id: string }; agora: AgoraCredentials }>('POST', `${path(mosqueId)}/start`, {})

export const uploadAnnouncement = (mosqueId: string, sessionId: string, body: { audioBase64: string; mime: string }) =>
  apiRequest<{ voiceNotePath: string }>('POST', `${path(mosqueId)}/${sessionId}/recording`, body)

/** Takes it back from everyone's app. */
export const deleteAnnouncement = (mosqueId: string, sessionId: string) =>
  apiRequest<{ ok: boolean }>('DELETE', `${path(mosqueId)}/${sessionId}`)

/** A listener keeps the voice note for 7 days. */
export const saveHeardAnnouncement = (sessionId: string) =>
  apiRequest<{ ok: boolean }>('POST', `/me/live-announcements/${sessionId}/save`, {})

/** Removes it only for this user. */
export const removeHeardAnnouncement = (sessionId: string) =>
  apiRequest<{ ok: boolean }>('DELETE', `/me/live-announcements/${sessionId}`)
