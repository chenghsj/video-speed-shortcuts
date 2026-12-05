export const SHORTCUT_ACTIONS = [
  'holdSpeed',
  'toggleTargetSpeed',
  'speedUp',
  'speedDown',
  'speedReset',
] as const

export type ShortcutAction = (typeof SHORTCUT_ACTIONS)[number]
export type PreferredSpeedId = `preferred-speed:${string}`
export type ShortcutId = ShortcutAction | PreferredSpeedId

export const LOCALES = ['auto', 'en', 'zh-TW', 'zh-CN', 'ja', 'ko'] as const

export type Locale = (typeof LOCALES)[number]

export const THEMES = ['system', 'light', 'dark'] as const

export type Theme = (typeof THEMES)[number]

export const SETTINGS_VERSION = 11 as const

export type KeyBinding = {
  code: string
  key: string
  ctrl: boolean
  alt: boolean
  shift: boolean
  meta: boolean
}

export type SiteRule = {
  host: string
  // Legacy storage name for blocking shortcuts on this site.
  enabled: boolean
  paused?: boolean
  targetSpeed: number | null
  preferredSpeedOverrides?: Partial<Record<PreferredSpeedId, number>>
  showIndicator: boolean | null
}

export type PreferredSpeed = {
  id: PreferredSpeedId
  speed: number
  bindings: KeyBinding[]
  enabled: boolean
}

export type VideoSpeedSettings = {
  version: typeof SETTINGS_VERSION
  enabled: boolean
  minimumSpeed: number
  maximumSpeed: number
  speedStep: number
  targetSpeed: number
  preferredSpeeds: PreferredSpeed[]
  holdSpeed: number
  holdDelayMs: number
  showIndicator: boolean
  locale: Locale
  theme: Theme
  bindings: Record<ShortcutAction, KeyBinding[]>
  shortcutEnabled: Record<ShortcutAction, boolean>
  siteRules: SiteRule[]
}
