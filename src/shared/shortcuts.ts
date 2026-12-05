import type { TranslationKey } from './i18n'
import { bindingsEqual } from './keys'
import {
  SHORTCUT_ACTIONS,
  type KeyBinding,
  type PreferredSpeedId,
  type PreferredSpeed,
  type ShortcutAction,
  type ShortcutId,
  type VideoSpeedSettings,
} from './types'

export const isPreferredSpeedId = (id: string): id is PreferredSpeedId =>
  /^preferred-speed:[a-zA-Z0-9-]{1,64}$/.test(id)

export type Shortcut = {
  id: ShortcutId
  enabled: boolean
  bindings: KeyBinding[]
  speed?: number
}

const builtinShortcut = (settings: VideoSpeedSettings, id: ShortcutAction): Shortcut => ({
  id,
  enabled: settings.shortcutEnabled[id],
  bindings: settings.bindings[id],
  speed: id === 'toggleTargetSpeed' ? settings.targetSpeed : undefined,
})

export const getShortcut = (settings: VideoSpeedSettings, id: ShortcutId): Shortcut | undefined =>
  isPreferredSpeedId(id)
    ? settings.preferredSpeeds.find(entry => entry.id === id)
    : builtinShortcut(settings, id)

export type SpeedShortcut = Omit<PreferredSpeed, 'id'> & { id: 'toggleTargetSpeed' | PreferredSpeedId }

export const isSpeedShortcut = (shortcut: Shortcut): shortcut is SpeedShortcut => shortcut.speed !== undefined

export const listShortcuts = (settings: VideoSpeedSettings): Shortcut[] =>
  SHORTCUT_ACTIONS.flatMap(id => id === 'toggleTargetSpeed'
    ? [builtinShortcut(settings, id), ...settings.preferredSpeeds]
    : [builtinShortcut(settings, id)])

// In the editor, disabled shortcuts still reserve their keys.
export const findBoundShortcut = (
  settings: VideoSpeedSettings,
  binding: KeyBinding,
  editing?: ShortcutId
): Shortcut | undefined => {
  const matches = (keys: KeyBinding[]) => keys.some(key => bindingsEqual(key, binding))
  const builtin = SHORTCUT_ACTIONS.find(id =>
    id !== editing && (editing !== undefined || settings.shortcutEnabled[id]) && matches(settings.bindings[id])
  )
  if (builtin) return builtinShortcut(settings, builtin)
  return settings.preferredSpeeds.find(entry =>
    entry.id !== editing && (editing !== undefined || entry.enabled) && matches(entry.bindings)
  )
}

const ACTION_TITLE: Record<ShortcutAction, TranslationKey> = {
  holdSpeed: 'holdSpeedTitle',
  toggleTargetSpeed: 'toggleTargetSpeedTitle',
  speedUp: 'speedUpTitle',
  speedDown: 'speedDownTitle',
  speedReset: 'speedResetTitle',
}

export const shortcutTitle = (shortcut: Shortcut, t: (key: TranslationKey) => string): string => {
  const label = t(isPreferredSpeedId(shortcut.id) ? 'targetSpeed' : ACTION_TITLE[shortcut.id])
  return shortcut.speed === undefined ? label : `${label} · ${shortcut.speed}×`
}
