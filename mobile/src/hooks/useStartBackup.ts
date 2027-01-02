import { useCallback } from 'react'
import { useLanguage } from '@/src/context/LanguageContext'
import { startBackup, whoseRecords } from '@/src/services/backup'
import { confirmAction } from '@/src/utils/confirm'

/** Turns the backup on for an account. Resolves to what to tell the person, or null when they changed their mind. */
export function useStartBackup() {
  const { t } = useLanguage()
  return useCallback(
    async (userId: string): Promise<{ ok: boolean; text: string } | null> => {
      try {
        const whose = await whoseRecords(userId)
        if (whose === 'unsaved') return { ok: false, text: t('safe.otherUnsaved') }
        if (whose === 'saved' && !(await confirmAction(t('safe.other'), t('safe.otherAsk'), t('safe.otherYes'), t('admin.cancel')))) return null
        await startBackup(userId, whose === 'saved')
        return { ok: true, text: t('safe.done') }
      } catch {
        return { ok: false, text: t('safe.fail') }
      }
    },
    [t],
  )
}
