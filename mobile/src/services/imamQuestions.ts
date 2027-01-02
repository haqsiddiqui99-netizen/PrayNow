import { apiRequest } from '@/src/services/api'

/** An answer the imam put on the mosque's page, without who asked. */
export type SharedAnswer = { id: string; question: string; answer: string; audioPath: string | null; by: string }
/** `left` questions can still be asked this week. `days` is how long answers usually take, 0 when not known. */
export type AskImam = { on: boolean; note: string; left: number; days: number; answers: SharedAnswer[] }

export type QuestionStatus = 'waiting' | 'answered' | 'declined' | 'closed'
export type MyQuestion = {
  id: string
  mosqueId: string
  question: string
  status: QuestionStatus
  answer: string
  audioPath: string | null
  seeMe: boolean
  isPublic: boolean
  by: string
}

export type ImamQuestion = {
  id: string
  question: string
  /** '' when the person did not give it. */
  name: string
  mayShare: boolean
  status: 'waiting' | 'answered'
  answer: string
  audioPath: string | null
  seeMe: boolean
  isPublic: boolean
  publicQuestion: string
}
export type ImamSettings = { on: boolean; perWeek: number; note: string }
export type ImamPage = { settings: ImamSettings; questions: ImamQuestion[] }
export type ImamAnswer = {
  answer: string
  audioBase64?: string
  mime?: string
  /** Leaves the voice answer that is there already. */
  keepAudio?: boolean
  seeMe: boolean
  isPublic: boolean
  publicQuestion: string
}

export const fetchAskImam = (mosqueId: string) => apiRequest<AskImam>('GET', `/ask-imam/${mosqueId}`)

type Mine = { questions: MyQuestion[] }
export const fetchMyQuestions = async () => (await apiRequest<Mine>('GET', '/me/questions')).questions
export const askImam = async (body: { mosqueId: string; question: string; showName: boolean; mayShare: boolean }) =>
  (await apiRequest<Mine>('POST', '/me/questions', body)).questions
export const deleteMyQuestion = async (id: string) => (await apiRequest<Mine>('DELETE', `/me/questions/${id}`)).questions

export const fetchImamPage = (mosqueId: string) => apiRequest<ImamPage>('GET', `/manager/mosques/${mosqueId}/questions`)
export const saveImamSettings = (mosqueId: string, settings: ImamSettings) => apiRequest<ImamPage>('PUT', `/manager/mosques/${mosqueId}/questions`, settings)
export const answerImamQuestion = (id: string, answer: ImamAnswer) => apiRequest<ImamPage>('PUT', `/manager/questions/${id}`, { action: 'answer', ...answer })
export const shareImamAnswer = (id: string, isPublic: boolean, publicQuestion: string) =>
  apiRequest<ImamPage>('PUT', `/manager/questions/${id}`, { action: 'share', isPublic, publicQuestion })
export const declineImamQuestion = (id: string) => apiRequest<ImamPage>('PUT', `/manager/questions/${id}`, { action: 'decline' })
