import type { TranslationKey } from '@/src/i18n/translations'
import type { InfoTopic } from '@/src/services/api'

/** Names of what the app admin can ask a mosque request's sender to add. */
export const TOPIC_LABEL: Record<InfoTopic, TranslationKey> = {
  timings: 'ask.timings',
  photos: 'ask.photos',
  location: 'ask.location',
  people: 'ask.people',
  other: 'ask.other',
}
