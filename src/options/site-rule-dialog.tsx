import { useState, type RefObject } from 'react'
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
import { SiteRuleInputError, type NewSiteRule, type SiteRuleEdit } from './editor'
import { Label } from '../components/ui/label'
import type { TranslationKey } from '../shared/i18n'
import type { SpeedShortcut } from '../shared/shortcuts'
import { coversSubdomains } from '../shared/site-matching'
import type { SiteRule } from '../shared/types'
import {
  applySiteRuleDraftEdits,
  BatchSiteRuleEditor,
  createBatchSiteRuleEdit,
  createNewSiteRule,
  createSiteRuleSettingsDraft,
  EMPTY_BATCH_DRAFT,
  isBatchSiteRuleDraftValid,
  isSiteRuleSettingsDraftValid,
  siteRuleDraftEdits,
  SiteRuleSettingsEditor,
} from './site-rule-settings-editor'
import { useReturnFocus } from './use-return-focus'

type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string

type SiteRuleDialogProps = {
  minimumSpeed: number
  generalIndicator: boolean
  shortcuts: SpeedShortcut[]
  t: Translate
  fallbackFocus: RefObject<HTMLElement | null>
  onClose: () => void
} & (
  | {
      mode: 'add'
      onAdd: (hosts: string, rule: NewSiteRule) => Promise<string[]>
      onSaved: (hosts: string[]) => void
    }
  | {
      mode: 'edit'
      entry: SiteRule
      onApply: (changes: SiteRuleEdit) => Promise<boolean>
      onSaved: () => void
    }
  | {
      mode: 'batch'
      entries: SiteRule[]
      onApply: (changes: SiteRuleEdit) => Promise<boolean>
      onSaved: () => void
    }
)

export function SiteRuleDialog(props: SiteRuleDialogProps) {
  const { minimumSpeed, generalIndicator, shortcuts, t, onClose } = props
  const [hosts, setHosts] = useState('')
  const returnFocus = useReturnFocus(props.fallbackFocus)
  const [newDraft, setNewDraft] = useState(() => createSiteRuleSettingsDraft(
    { enabled: false, targetSpeed: null, showIndicator: null }
  ))
  // Editing saved rules tracks only what changed, so a sync meanwhile is not overwritten.
  const [edits, setEdits] = useState(EMPTY_BATCH_DRAFT)
  const draft = props.mode === 'edit' ? applySiteRuleDraftEdits(props.entry, edits) : newDraft
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<SiteRuleInputError | 'saveFailed' | null>(null)
  const isValid = props.mode === 'batch'
    ? isBatchSiteRuleDraftValid(edits, minimumSpeed, shortcuts)
    : isSiteRuleSettingsDraftValid(draft, minimumSpeed, shortcuts)

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving || !isValid) return
    const form = event.currentTarget
    setSaving(true)
    setError(null)
    try {
      if (props.mode === 'add') {
        const added = await props.onAdd(hosts, createNewSiteRule(draft))
        if (form.isConnected) props.onSaved(added)
      } else if (edits === EMPTY_BATCH_DRAFT || await props.onApply(createBatchSiteRuleEdit(edits))) {
        if (form.isConnected) props.onSaved()
      } else {
        setError('saveFailed')
      }
    } catch (error) {
      setError(error instanceof SiteRuleInputError ? error : 'saveFailed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open onOpenChange={open => { if (!open && !saving) onClose() }}>
      <DialogContent showCloseButton={false} onCloseAutoFocus={returnFocus} className="max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit}>
          <fieldset disabled={saving} className="grid min-w-0 gap-4">
            <DialogHeader>
              <DialogTitle className="leading-snug wrap-anywhere">
                {props.mode === 'add' ? t('addSiteRules')
                  : props.mode === 'edit' ? t('editSiteRule', { host: props.entry.host })
                    : t('editSelectedSites', { count: props.entries.length })}
              </DialogTitle>
              <DialogDescription>
                {t(props.mode === 'add' ? 'addSiteRulesDescription'
                  : props.mode === 'batch' ? 'batchEditSiteRulesDescription'
                    : coversSubdomains(props.entry.host) ? 'includesSubdomains' : 'exactHostOnly')}
              </DialogDescription>
            </DialogHeader>

            {props.mode !== 'edit' && <div className="grid gap-2">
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
            </div>}

            {props.mode !== 'batch' ? (
              <SiteRuleSettingsEditor idPrefix={props.mode === 'add' ? 'new-site' : 'edit-site'}
                shortcuts={shortcuts} draft={draft} minimumSpeed={minimumSpeed} generalIndicator={generalIndicator} t={t}
                onChange={next => {
                  if (props.mode === 'edit') setEdits(siteRuleDraftEdits(draft, next, edits))
                  else setNewDraft(next)
                }} />
            ) : (
              <BatchSiteRuleEditor
                shortcuts={shortcuts} draft={edits} minimumSpeed={minimumSpeed} generalIndicator={generalIndicator} t={t} onChange={setEdits} />
            )}
            {error === 'saveFailed' && <p role="alert" className="text-sm text-destructive">{t('saveFailed')}</p>}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={onClose}>{t('cancel')}</Button>
              <Button type="submit" disabled={!isValid || saving}>
                {t(props.mode === 'add' ? 'addSiteRules' : props.mode === 'edit' ? 'save' : 'applyChanges')}
              </Button>
            </DialogFooter>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  )
}
