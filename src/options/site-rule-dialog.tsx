import { useState } from 'react'
import { Button } from '../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../components/ui/dialog'
import { Textarea } from '../components/ui/textarea'
import { SiteRuleInputError, type NewSiteRule } from './editor'
import { Label } from '../components/ui/label'
import type { TranslationKey } from '../shared/i18n'
import type { SpeedShortcut } from '../shared/shortcuts'
import type { SiteRule } from '../shared/types'
import {
  createBatchSiteRuleChanges,
  createNewSiteRule,
  createSiteRuleSettingsDraft,
  isSiteRuleSettingsDraftValid,
  SiteRuleSettingsEditor,
} from './site-rule-settings-editor'

type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string
type SiteRuleChanges = Partial<Omit<SiteRule, 'host'>>

type SiteRuleDialogProps = {
  minimumSpeed: number
  shortcuts: SpeedShortcut[]
  t: Translate
  onClose: () => void
  onSaved: () => void
} & (
  | { mode: 'add'; onAdd: (hosts: string, rule: NewSiteRule) => Promise<void> }
  | { mode: 'batch'; entries: SiteRule[]; onApply: (changes: SiteRuleChanges) => Promise<boolean> }
)

export function SiteRuleDialog(props: SiteRuleDialogProps) {
  const { minimumSpeed, shortcuts, t, onClose, onSaved } = props
  const [hosts, setHosts] = useState('')
  const [draft, setDraft] = useState(() => createSiteRuleSettingsDraft(
    props.mode === 'batch' ? props.entries[0] : { enabled: false, targetSpeed: null, showIndicator: null }
  ))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<SiteRuleInputError | 'saveFailed' | null>(null)
  const isValid = isSiteRuleSettingsDraftValid(draft, minimumSpeed, shortcuts)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving || !isValid) return
    const form = event.currentTarget
    setSaving(true)
    setError(null)
    try {
      if (props.mode === 'add') {
        await props.onAdd(hosts, createNewSiteRule(draft))
      } else if (!await props.onApply(createBatchSiteRuleChanges(draft))) {
        setError('saveFailed')
        return
      }
      if (form.isConnected) onSaved()
    } catch (error) {
      setError(error instanceof SiteRuleInputError ? error : 'saveFailed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
      <DialogContent showCloseButton={false} className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit}>
          <fieldset disabled={saving} className="grid min-w-0 gap-4">
            <DialogHeader>
              <DialogTitle>{props.mode === 'add' ? t('addSiteRules') : t('editSelectedSites', { count: props.entries.length })}</DialogTitle>
              <DialogDescription>
                {props.mode === 'add' ? t('addSiteRulesDescription') : t('batchEditSiteRulesDescription', { host: props.entries[0].host })}
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-2">
              {props.mode === 'add' ? (
                <>
                  <Label htmlFor="site-rule-hosts">{t('siteDomains')}</Label>
                  <Textarea autoFocus id="site-rule-hosts" value={hosts} placeholder={t('blockedSitePlaceholder')}
                    className="min-h-24 resize-y" aria-invalid={error instanceof SiteRuleInputError}
                    onChange={event => { setHosts(event.target.value); setError(null) }} />
                  <p className="text-xs leading-relaxed text-muted-foreground">{t('siteRuleScopeDescription')}</p>
                  {error instanceof SiteRuleInputError && (
                    <p role="alert" className="text-xs text-destructive">
                      {t(error.key === 'invalid' ? 'blockedSiteInvalid' : 'blockedSiteDuplicate', { line: error.line })}
                    </p>
                  )}
                </>
              ) : (
                <>
                  <Label>{t('siteDomains')}</Label>
                  <div className="max-h-24 overflow-y-auto rounded-md border bg-muted/35 px-3 py-2 text-sm" role="list">
                    {props.entries.map(entry => (
                      <div key={entry.host} className="truncate" role="listitem" title={entry.host}>{entry.host}</div>
                    ))}
                  </div>
                </>
              )}
            </div>

            <SiteRuleSettingsEditor idPrefix={props.mode === 'add' ? 'new-site' : 'batch-site'}
              shortcuts={shortcuts} draft={draft} minimumSpeed={minimumSpeed} t={t} onChange={setDraft} />
            {error === 'saveFailed' && <p role="alert" className="text-sm text-destructive">{t('saveFailed')}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button>
              <Button type="submit" disabled={!isValid || saving}>
                {t(props.mode === 'add' ? 'addSiteRules' : 'applyChanges')}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
