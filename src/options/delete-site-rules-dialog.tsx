import type { RefObject } from 'react'
import { Button } from '../components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '../components/ui/dialog'
import type { TranslationKey } from '../shared/i18n'
import { useReturnFocus } from './use-return-focus'

export function DeleteSiteRulesDialog({ hosts, t, fallbackFocus, onClose, onConfirm }: {
  hosts: string[]
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
  fallbackFocus: RefObject<HTMLButtonElement | null>
  onClose: () => void
  onConfirm: () => void
}) {
  const returnFocus = useReturnFocus(fallbackFocus)
  return (
    <Dialog open onOpenChange={open => { if (!open) onClose() }}>
      <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-md"
        onCloseAutoFocus={returnFocus}>
        <DialogHeader>
          <DialogTitle className="leading-snug wrap-anywhere">
            {hosts.length === 1
              ? t('confirmDeleteSite', { host: hosts[0] })
              : t('confirmDeleteSites', { count: hosts.length })}
          </DialogTitle>
          <DialogDescription>{t('deleteSiteRulesDescription')}</DialogDescription>
        </DialogHeader>
        {hosts.length > 1 && (
          <ul className="max-h-40 overflow-y-auto rounded-md border bg-muted/35 px-3 py-2 text-sm">
            {hosts.map(host => <li key={host} className="truncate" title={host}>{host}</li>)}
          </ul>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>{t('cancel')}</Button>
          <Button className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={onConfirm}>
            {t('delete')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
