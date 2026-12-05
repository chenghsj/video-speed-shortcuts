import { KeyboardShortcut } from '../components/keyboard-shortcut'
import { Input } from '../components/ui/input'
import type { TranslationKey } from '../shared/i18n'
import { formatBindingParts } from '../shared/keys'
import { NUMERIC_SETTING_CONSTRAINTS } from '../shared/numeric-settings'
import type { SpeedShortcut } from '../shared/shortcuts'
import type { PreferredSpeedId, SiteRule } from '../shared/types'

export type SiteSpeedDraft = Partial<Record<SpeedShortcut['id'], string>>
type SpeedOverrides = Pick<SiteRule, 'targetSpeed' | 'preferredSpeedOverrides'>
type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string

export const createSiteSpeedDraft = (rule: SpeedOverrides): SiteSpeedDraft => {
  const draft: SiteSpeedDraft = {}
  if (rule.targetSpeed != null) draft.toggleTargetSpeed = String(rule.targetSpeed)
  for (const [id, speed] of Object.entries(rule.preferredSpeedOverrides ?? {})) {
    draft[id as PreferredSpeedId] = String(speed)
  }
  return draft
}

export const siteSpeedChanges = (draft: SiteSpeedDraft): SpeedOverrides => {
  const { toggleTargetSpeed, ...added } = draft
  return {
    targetSpeed: toggleTargetSpeed ? Number(toggleTargetSpeed) : null,
    preferredSpeedOverrides: Object.fromEntries(
      Object.entries(added).filter(([, value]) => value).map(([id, value]) => [id, Number(value)])
    ),
  }
}

const maximumSpeed = NUMERIC_SETTING_CONSTRAINTS.targetSpeed.max
const isValidSpeed = (value: string | undefined, minimum: number) => {
  if (!value) return true
  const speed = Number(value)
  return Number.isFinite(speed) && speed >= minimum && speed <= maximumSpeed
}

export const isSiteSpeedDraftValid = (draft: SiteSpeedDraft, minimum: number, shortcuts: SpeedShortcut[]) =>
  shortcuts.every(({ id }) => isValidSpeed(draft[id], minimum))

export function SiteSpeedFields({ shortcuts, draft, minimumSpeed, disabled, showSectionHeader = true, t, onChange }: {
  shortcuts: SpeedShortcut[]
  draft: SiteSpeedDraft
  minimumSpeed: number
  disabled?: boolean
  showSectionHeader?: boolean
  t: Translate
  onChange: (id: SpeedShortcut['id'], value: string) => void
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-2 disabled:opacity-45">
      {showSectionHeader && (
        <>
          <legend className="text-sm font-medium">{t('preferredSpeedsTitle')}</legend>
          <p className="text-xs text-muted-foreground">{t('siteSpeedInheritHint')}</p>
        </>
      )}
      <div className="overflow-hidden rounded-md border">
        <table className="w-full table-fixed text-left text-sm">
          <thead className="bg-muted/40 text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-2 py-2 font-medium sm:px-3">{t('shortcutKey')}</th>
              <th scope="col" className="w-1/4 px-2 py-2 text-right font-medium sm:px-3">{t('generalSpeed')}</th>
              <th scope="col" className="w-[44%] px-2 py-2 font-medium sm:w-[36%] sm:px-3">{t('siteSpeed')}</th>
            </tr>
          </thead>
          <tbody>
            {shortcuts.map(({ id, speed, bindings, enabled }) => {
              const keys = bindings.map(binding => formatBindingParts(binding, t).join(' + ')).join(' / ')
              const value = draft[id] ?? ''
              const inherited = `${t('inheritedSiteSpeed')} ${speed}×`
              return (
                <tr key={id} className="border-t">
                  <th scope="row" className="px-2 py-2 font-normal sm:px-3">
                    {bindings.length ? <div className="flex flex-col items-start gap-1">
                      {bindings.map((binding, index) => <KeyboardShortcut key={index}
                        binding={binding} t={t} className="max-w-full flex-wrap"
                        keyClassName="h-auto min-h-5 max-w-full whitespace-normal break-words py-0.5" />)}
                    </div> : <span className="text-xs text-muted-foreground">{t('unassignedShortcut')}</span>}
                    {!enabled && <span className="block text-xs text-muted-foreground">{t('blockedSiteEnabled')}</span>}
                  </th>
                  <td className="px-2 py-2 text-right tabular-nums sm:px-3">{speed}×</td>
                  <td className="px-2 py-2 sm:px-3">
                    <div className="relative">
                      <Input type="number" min={minimumSpeed} max={maximumSpeed} step="any"
                        value={value} placeholder={inherited}
                        aria-label={`${keys || t('unassignedShortcut')} · ${t('siteSpeed')} · ${t('generalSpeed')} ${speed}×`}
                        aria-description={value ? undefined : inherited}
                        aria-invalid={!isValidSpeed(value, minimumSpeed)}
                        onChange={event => onChange(id, event.target.value)}
                        className="h-8 px-2 pr-6 font-semibold tabular-nums placeholder:font-normal placeholder-shown:pr-2" />
                      {value && <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-muted-foreground">×</span>}
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!disabled && !isSiteSpeedDraftValid(draft, minimumSpeed, shortcuts) && (
        <p role="alert" className="text-xs text-destructive">
          {t('siteTargetSpeedInvalid', { minimum: minimumSpeed, maximum: maximumSpeed })}
        </p>
      )}
    </fieldset>
  )
}
