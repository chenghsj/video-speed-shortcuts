import { Label } from '../components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select'
import { Switch } from '../components/ui/switch'
import type { TranslationKey } from '../shared/i18n'
import {
  createSiteSpeedDraft, isSiteSpeedDraftValid, siteSpeedChanges, SiteSpeedFields,
  type SiteSpeedDraft,
} from './site-speed-fields'
import type { SpeedShortcut } from '../shared/shortcuts'
import type { SiteRule } from '../shared/types'

type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string

export type SiteRuleSettingsDraft = {
  shortcutsEnabled: boolean
  speeds: SiteSpeedDraft
  indicator: 'inherit' | 'show' | 'hide'
}

export const createSiteRuleSettingsDraft = (
  rule: Omit<SiteRule, 'host'>
): SiteRuleSettingsDraft => ({
  shortcutsEnabled: !rule.enabled,
  speeds: createSiteSpeedDraft(rule),
  indicator: rule.showIndicator == null ? 'inherit' : rule.showIndicator ? 'show' : 'hide',
})

export const isSiteRuleSettingsDraftValid = (
  draft: SiteRuleSettingsDraft, minimumSpeed: number, shortcuts: SpeedShortcut[]
): boolean => !draft.shortcutsEnabled || isSiteSpeedDraftValid(draft.speeds, minimumSpeed, shortcuts)

const enabledRuleSettings = (draft: SiteRuleSettingsDraft) => ({
  ...siteSpeedChanges(draft.speeds),
  showIndicator: draft.indicator === 'inherit' ? null : draft.indicator === 'show',
})

export const createNewSiteRule = (draft: SiteRuleSettingsDraft): Omit<SiteRule, 'host'> => ({
  enabled: !draft.shortcutsEnabled,
  ...(draft.shortcutsEnabled
    ? enabledRuleSettings(draft)
    : { targetSpeed: null, showIndicator: null }),
})

export const createBatchSiteRuleChanges = (
  draft: SiteRuleSettingsDraft
): Partial<Omit<SiteRule, 'host'>> => ({
  enabled: !draft.shortcutsEnabled,
  ...(draft.shortcutsEnabled ? enabledRuleSettings(draft) : {}),
})

type SiteRuleSettingsEditorProps = {
  idPrefix: string
  shortcuts: SpeedShortcut[]
  draft: SiteRuleSettingsDraft
  minimumSpeed: number
  t: Translate
  onChange: (draft: SiteRuleSettingsDraft) => void
}

export const SiteRuleSettingsEditor = ({
  idPrefix,
  shortcuts,
  draft,
  minimumSpeed,
  t,
  onChange,
}: SiteRuleSettingsEditorProps) => {
  const patchDraft = (changes: Partial<SiteRuleSettingsDraft>) => {
    onChange({ ...draft, ...changes })
  }

  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <div className="flex min-h-10 items-center justify-between gap-4">
        <div>
          <Label htmlFor={`${idPrefix}-shortcuts`}>{t('siteShortcuts')}</Label>
          <p className="mt-0.5 text-xs text-muted-foreground">{t('siteShortcutsDescription')}</p>
        </div>
        <Switch
          id={`${idPrefix}-shortcuts`}
          checked={draft.shortcutsEnabled}
          onCheckedChange={shortcutsEnabled => patchDraft({ shortcutsEnabled })}
        />
      </div>

      <SiteSpeedFields
        shortcuts={shortcuts}
        draft={draft.speeds}
        minimumSpeed={minimumSpeed}
        disabled={!draft.shortcutsEnabled}
        t={t}
        onChange={(id, value) => patchDraft({ speeds: { ...draft.speeds, [id]: value } })}
      />

      <div className={!draft.shortcutsEnabled ? 'opacity-45' : ''}>
        <Label htmlFor={`${idPrefix}-indicator`}>{t('indicator')}</Label>
        <Select
          disabled={!draft.shortcutsEnabled}
          value={draft.indicator}
          onValueChange={indicator => patchDraft({
            indicator: indicator as SiteRuleSettingsDraft['indicator'],
          })}
        >
          <SelectTrigger id={`${idPrefix}-indicator`} className="mt-1.5 h-9">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="inherit">{t('followGeneralSettings')}</SelectItem>
            <SelectItem value="show">{t('show')}</SelectItem>
            <SelectItem value="hide">{t('hide')}</SelectItem>
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
