import { describe, expect, it } from 'vitest'
import type { SpeedShortcut } from '../shared/shortcuts'
import type { SiteRule } from '../shared/types'
import {
  createBatchSiteRuleEdit,
  createNewSiteRule,
  createSiteRuleSettingsDraft,
  EMPTY_BATCH_DRAFT,
  isBatchSiteRuleDraftValid,
  isSiteRuleSettingsDraftValid,
} from './site-rule-settings-editor'

describe('site rule settings', () => {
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
    expect(createNewSiteRule(disabled)).toEqual({ enabled: true, targetSpeed: null, showIndicator: null })
  })

  it('round-trips individual multipliers and batch edits only the changed options', () => {
    const rule = {
      enabled: false, targetSpeed: 2.5, showIndicator: false,
      preferredSpeedOverrides: { 'preferred-speed:lecture': 1.75 },
    }
    const draft = createSiteRuleSettingsDraft(rule)
    expect(isSiteRuleSettingsDraftValid(draft, 0.25, shortcuts)).toBe(true)
    expect(createNewSiteRule(draft)).toEqual(rule)

    const site: SiteRule = { ...rule, host: 'courses.example' }
    const edit = (changes: Partial<typeof EMPTY_BATCH_DRAFT>) =>
      ({ ...site, ...createBatchSiteRuleEdit({ ...EMPTY_BATCH_DRAFT, ...changes })(site) })
    expect(edit({})).toEqual(site)
    expect(edit({ indicator: 'inherit' })).toEqual({ ...site, showIndicator: null })
    expect(edit({ speeds: { 'preferred-speed:lecture': '' } })).toEqual({ ...site, preferredSpeedOverrides: {} })
    expect(edit({ speeds: { toggleTargetSpeed: '3' } })).toEqual({ ...site, targetSpeed: 3 })
    expect(edit({ shortcuts: 'off', speeds: { toggleTargetSpeed: '3' }, indicator: 'show' }))
      .toEqual({ ...site, enabled: true })
  })

  it('applies a batch edit only when something changes to a valid value', () => {
    const valid = (changes: Partial<typeof EMPTY_BATCH_DRAFT>) =>
      isBatchSiteRuleDraftValid({ ...EMPTY_BATCH_DRAFT, ...changes }, 0.25, shortcuts)
    expect(valid({})).toBe(false)
    expect(valid({ speeds: { toggleTargetSpeed: '' } })).toBe(true)
    expect(valid({ speeds: { toggleTargetSpeed: '5' } })).toBe(false)
    expect(valid({ shortcuts: 'off', speeds: { toggleTargetSpeed: '5' } })).toBe(true)
  })
})
