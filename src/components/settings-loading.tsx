import { useEffect, useState } from 'react'
import type { TranslationKey } from '../shared/i18n'
import { normalizeSettings } from '../shared/settings'
import { recoverIncompleteSettings } from '../shared/settings-storage'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogTitle } from './ui/dialog'

export function SettingsSyncDialog({ t }: { t: (key: TranslationKey) => string }) {
  return (
    <Dialog open>
      <DialogContent showCloseButton={false} aria-describedby={undefined}>
        <DialogTitle className="sr-only">{t('loading')}</DialogTitle>
        <SettingsLoading className="" t={t} />
      </DialogContent>
    </Dialog>
  )
}

export function SettingsLoading({ className, t, onRecover = () => recoverIncompleteSettings(normalizeSettings) }: {
  className: string
  t: (key: TranslationKey) => string
  onRecover?: () => Promise<unknown>
}) {
  const [offerRecovery, setOfferRecovery] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const timer = window.setTimeout(() => setOfferRecovery(true), 10_000)
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <div className={`grid place-items-center p-4 text-sm text-muted-foreground ${className}`}>
      <div className="grid max-w-sm justify-items-center gap-3">
        <p role="status">{t(offerRecovery ? 'incompleteSync' : 'loading')}</p>
        {offerRecovery && <Button variant="outline" disabled={saving} onClick={async () => {
          setSaving(true)
          setFailed(false)
          try { await onRecover() }
          catch { setFailed(true) }
          finally { setSaving(false) }
        }}>{t('recoverSync')}</Button>}
        {failed && <p role="alert">{t('saveFailed')}</p>}
      </div>
    </div>
  )
}
