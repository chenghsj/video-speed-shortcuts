import { Label } from '../components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select'
import { Switch } from '../components/ui/switch'
import type { TranslationKey } from '../shared/i18n'
import {
  createSiteSpeedDraft, isSiteSpeedDraftValid, siteSpeedChanges, SiteSpeedFields,
  type SiteSpeedDraft,
} from './site-speed-fields'
import { IndicatorOptions } from './indicator-options'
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

export type BatchSiteRuleDraft = {
  shortcuts: 'keep' | 'on' | 'off'
  speeds: SiteSpeedDraft
  indicator: 'keep' | SiteRuleSettingsDraft['indicator']
}

export const EMPTY_BATCH_DRAFT: BatchSiteRuleDraft = { shortcuts: 'keep', speeds: {}, indicator: 'keep' }

const batchSpeedsChanged = (draft: BatchSiteRuleDraft) => Object.keys(draft.speeds).length > 0

export const isBatchSiteRuleDraftValid = (
  draft: BatchSiteRuleDraft, minimumSpeed: number, shortcuts: SpeedShortcut[]
): boolean => draft.shortcuts === 'off' || (
  (draft.shortcuts === 'on' || draft.indicator !== 'keep' || batchSpeedsChanged(draft)) &&
  isSiteSpeedDraftValid(draft.speeds, minimumSpeed, shortcuts)
)

// Each site keeps its own value for every option left unchanged.
export const createBatchSiteRuleEdit = (draft: BatchSiteRuleDraft) =>
  (latest: SiteRule): Partial<Omit<SiteRule, 'host'>> => ({
    ...(draft.shortcuts !== 'keep' && { enabled: draft.shortcuts === 'off' }),
    ...(draft.shortcuts !== 'off' && {
      ...(batchSpeedsChanged(draft) && siteSpeedChanges({ ...createSiteSpeedDraft(latest), ...draft.speeds })),
      ...(draft.indicator !== 'keep' && {
        showIndicator: draft.indicator === 'inherit' ? null : draft.indicator === 'show',
      }),
    }),
  })

// The draft of one rule: its saved settings with only the user's edits on top.
export const applySiteRuleDraftEdits = (rule: SiteRule, edits: BatchSiteRuleDraft): SiteRuleSettingsDraft => {
  const saved = createSiteRuleSettingsDraft(rule)
  return {
    shortcutsEnabled: edits.shortcuts === 'keep' ? saved.shortcutsEnabled : edits.shortcuts === 'on',
    speeds: { ...saved.speeds, ...edits.speeds },
    indicator: edits.indicator === 'keep' ? saved.indicator : edits.indicator,
  }
}

export const siteRuleDraftEdits = (
  shown: SiteRuleSettingsDraft, next: SiteRuleSettingsDraft, edits: BatchSiteRuleDraft
): BatchSiteRuleDraft => ({
  shortcuts: next.shortcutsEnabled === shown.shortcutsEnabled ? edits.shortcuts : next.shortcutsEnabled ? 'on' : 'off',
  speeds: {
    ...edits.speeds,
    ...Object.fromEntries(Object.entries(next.speeds).filter(([id, value]) => value !== shown.speeds[id as SpeedShortcut['id']])),
  },
  indicator: next.indicator === shown.indicator ? edits.indicator : next.indicator,
})

type SiteRuleSettingsEditorProps = {
  idPrefix: string
  shortcuts: SpeedShortcut[]
  draft: SiteRuleSettingsDraft
  minimumSpeed: number
  generalIndicator: boolean
  t: Translate
  onChange: (draft: SiteRuleSettingsDraft) => void
}

export const SiteRuleSettingsEditor = ({
  idPrefix,
  shortcuts,
  draft,
  minimumSpeed,
  generalIndicator,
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
        onChange={(id, value) => patchDraft({ speeds: { ...draft.speeds, [id]: value ?? '' } })}
      />

      <div className={!draft.shortcutsEnabled ? 'opacity-45' : ''}>
        <Label htmlFor={`${idPrefix}-indicator`}>{t('indicator')}</Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{t('indicatorDescription')}</p>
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
            <IndicatorOptions generalIndicator={generalIndicator} t={t} />
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}

export const BatchSiteRuleEditor = ({ shortcuts, draft, minimumSpeed, generalIndicator, t, onChange }: {
  shortcuts: SpeedShortcut[]
  draft: BatchSiteRuleDraft
  minimumSpeed: number
  generalIndicator: boolean
  t: Translate
  onChange: (draft: BatchSiteRuleDraft) => void
}) => {
  const disabled = draft.shortcuts === 'off'
  return (
    <div className="grid gap-3 rounded-lg border p-3">
      <div>
        <Label htmlFor="batch-site-shortcuts">{t('siteShortcuts')}</Label>
        <Select value={draft.shortcuts}
          onValueChange={value => onChange({ ...draft, shortcuts: value as BatchSiteRuleDraft['shortcuts'] })}>
          <SelectTrigger id="batch-site-shortcuts" className="mt-1.5 h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="keep">{t('keepUnchanged')}</SelectItem>
            <SelectItem value="on">{t('shortcutEnabled')}</SelectItem>
            <SelectItem value="off">{t('blockedSiteEnabled')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <SiteSpeedFields batch shortcuts={shortcuts} draft={draft.speeds} minimumSpeed={minimumSpeed}
        disabled={disabled} t={t}
        onChange={(id, value) => {
          const { [id]: _previous, ...speeds } = draft.speeds
          onChange({ ...draft, speeds: value == null ? speeds : { ...speeds, [id]: value } })
        }} />

      <div className={disabled ? 'opacity-45' : ''}>
        <Label htmlFor="batch-site-indicator">{t('indicator')}</Label>
        <p className="mt-0.5 text-xs text-muted-foreground">{t('indicatorDescription')}</p>
        <Select disabled={disabled} value={draft.indicator}
          onValueChange={value => onChange({ ...draft, indicator: value as BatchSiteRuleDraft['indicator'] })}>
          <SelectTrigger id="batch-site-indicator" className="mt-1.5 h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="keep">{t('keepUnchanged')}</SelectItem>
            <IndicatorOptions generalIndicator={generalIndicator} t={t} />
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
