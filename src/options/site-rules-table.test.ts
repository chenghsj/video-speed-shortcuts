import { describe, expect, it } from 'vitest'
import type { SpeedShortcut } from '../shared/shortcuts'
import type { SiteRule } from '../shared/types'
import {
  createBatchSiteRuleChanges,
  createNewSiteRule,
  createSiteRuleSettingsDraft,
  isSiteRuleSettingsDraftValid,
} from './site-rule-settings-editor'
import { getSelectedSiteRules } from './site-rules-table'

describe('site rule selection', () => {
  it('keeps selection order so the first selected rule provides batch edit defaults', () => {
    const entries: SiteRule[] = [
      { host: 'alpha.example', enabled: false, targetSpeed: null, showIndicator: null },
      { host: 'beta.example', enabled: true, targetSpeed: 1.5, showIndicator: false },
    ]

    expect(getSelectedSiteRules(entries, new Set(['beta.example', 'alpha.example'])))
      .toEqual([entries[1], entries[0]])
  })

  const shortcuts: SpeedShortcut[] = [
    { id: 'toggleTargetSpeed', speed: 2, bindings: [], enabled: true },
    { id: 'preferred-speed:lecture', speed: 3, bindings: [], enabled: true },
  ]

  it('validates each override only while site shortcuts are enabled', () => {
    const draft = {
      shortcutsEnabled: true,
      speeds: { toggleTargetSpeed: '', 'preferred-speed:lecture': '5' },
      indicator: 'show' as const,
    }
    expect(isSiteRuleSettingsDraftValid(draft, 0.25, shortcuts)).toBe(false)
    const disabled = { ...draft, shortcutsEnabled: false }
    expect(isSiteRuleSettingsDraftValid(disabled, 0.25, shortcuts)).toBe(true)
    expect(createBatchSiteRuleChanges(disabled)).toEqual({ enabled: true })
    expect(createNewSiteRule(disabled)).toEqual({ enabled: true, targetSpeed: null, showIndicator: null })
  })

  it('round-trips individual multipliers and clears only the emptied entries', () => {
    const rule = {
      enabled: false, targetSpeed: 2.5, showIndicator: false,
      preferredSpeedOverrides: { 'preferred-speed:lecture': 1.75 },
    }
    const draft = createSiteRuleSettingsDraft(rule)
    expect(isSiteRuleSettingsDraftValid(draft, 0.25, shortcuts)).toBe(true)
    expect(createNewSiteRule(draft)).toEqual(rule)
    expect(createBatchSiteRuleChanges({ ...draft, speeds: { ...draft.speeds, 'preferred-speed:lecture': '' } }))
      .toEqual({ ...rule, preferredSpeedOverrides: {} })
    expect(createBatchSiteRuleChanges({ ...draft, speeds: { ...draft.speeds, toggleTargetSpeed: '' } }))
      .toEqual({ ...rule, targetSpeed: null })
  })
})
