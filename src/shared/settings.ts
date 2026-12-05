import { bindingsEqual, DEFAULT_BINDINGS, MAX_SHORTCUT_KEYS } from './keys'
import { isPreferredSpeedId } from './shortcuts'
import { keyCode } from './media-keys'
import { NUMERIC_SETTING_CONSTRAINTS, type NumericSettingId } from './numeric-settings'
import { chromeSettingsStorage } from './settings-storage'
import { normalizeHostname } from './site-matching'
import {
  LOCALES,
  SETTINGS_VERSION,
  SHORTCUT_ACTIONS,
  THEMES,
  type KeyBinding,
  type Locale,
  type PreferredSpeed,
  type SiteRule,
  type Theme,
  type VideoSpeedSettings,
} from './types'

export { STORAGE_KEY } from './settings-storage'

export const DEFAULT_SETTINGS: VideoSpeedSettings = {
  version: SETTINGS_VERSION,
  enabled: true,
  minimumSpeed: 0.25,
  maximumSpeed: 2,
  speedStep: 0.25,
  targetSpeed: 2,
  preferredSpeeds: [],
  holdSpeed: 2,
  holdDelayMs: 250,
  showIndicator: true,
  locale: 'auto',
  theme: 'system',
  bindings: Object.fromEntries(SHORTCUT_ACTIONS.map(id => [id, [DEFAULT_BINDINGS[id]]])) as VideoSpeedSettings['bindings'],
  shortcutEnabled: Object.fromEntries(
    SHORTCUT_ACTIONS.map(action => [action, true])
  ) as Record<(typeof SHORTCUT_ACTIONS)[number], boolean>,
  siteRules: [],
}

export type SettingsUpdater =
  | Partial<VideoSpeedSettings>
  | ((current: VideoSpeedSettings) => VideoSpeedSettings)

export type SettingsStorageAdapter = {
  read: () => Promise<unknown>
  write: (settings: VideoSpeedSettings | ((stored: unknown) => VideoSpeedSettings), writeEnabled?: boolean) => Promise<void>
  subscribe: (listener: (value: unknown) => void, applyEnabled?: (enabled: boolean) => boolean,
    onSyncPending?: (pending: boolean) => void) => () => void
}

export type SettingsStore = {
  get: () => Promise<VideoSpeedSettings>
  save: (settings: VideoSpeedSettings) => Promise<void>
  update: (updater: SettingsUpdater) => Promise<VideoSpeedSettings>
  subscribe: (listener: (settings: VideoSpeedSettings) => void, onSyncPending?: (pending: boolean) => void) => () => void
}

const clamp = (value: number, minimum: number, maximum: number): number =>
  Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : minimum))

const roundSpeed = (value: number): number => Number(value.toFixed(2))

const finiteOr = (value: unknown, fallback: number): number => {
  const candidate = Number(value)
  return Number.isFinite(candidate) ? candidate : fallback
}

const normalizeNumericSetting = (
  id: NumericSettingId,
  value: unknown,
  fallback: number
): number => {
  const { min, max } = NUMERIC_SETTING_CONSTRAINTS[id]
  const normalized = clamp(finiteOr(value, fallback), min, max)
  return id === 'holdDelayMs' ? Math.round(normalized) : roundSpeed(normalized)
}

const isKeyBinding = (value: unknown): value is KeyBinding => {
  if (!value || typeof value !== 'object') return false
  const binding = value as Partial<KeyBinding>
  return (
    typeof binding.code === 'string' &&
    typeof binding.key === 'string' &&
    Boolean(keyCode({ code: binding.code, key: binding.key })) &&
    typeof binding.ctrl === 'boolean' &&
    typeof binding.alt === 'boolean' &&
    typeof binding.shift === 'boolean' &&
    typeof binding.meta === 'boolean'
  )
}

const isLocale = (value: unknown): value is Locale =>
  typeof value === 'string' && LOCALES.includes(value as Locale)

const isTheme = (value: unknown): value is Theme =>
  typeof value === 'string' && THEMES.includes(value as Theme)

const normalizeTargetSpeed = (value: number, minimumSpeed: number): number =>
  roundSpeed(clamp(value, minimumSpeed, NUMERIC_SETTING_CONSTRAINTS.targetSpeed.max))

// Older settings and backups store a single binding per action.
const normalizeBindingList = (value: unknown, assigned: KeyBinding[]): KeyBinding[] => {
  const result: KeyBinding[] = []
  for (const key of Array.isArray(value) ? value : [value]) {
    if (!isKeyBinding(key) || assigned.some(other => bindingsEqual(key, other))) continue
    result.push(key)
    assigned.push(key)
    if (result.length === MAX_SHORTCUT_KEYS) break
  }
  return result
}

const normalizePreferredSpeeds = (
  value: unknown, minimumSpeed: number, assigned: KeyBinding[]
): PreferredSpeed[] => {
  if (!Array.isArray(value)) return []
  const result: PreferredSpeed[] = []
  const ids = new Set<string>()
  for (const entry of value) {
    if (!entry || typeof entry.id !== 'string' || !isPreferredSpeedId(entry.id) ||
        ids.has(entry.id) || !Number.isFinite(entry.speed)) continue
    result.push({
      id: entry.id,
      speed: normalizeTargetSpeed(entry.speed, minimumSpeed),
      bindings: normalizeBindingList(entry.bindings ?? entry.binding, assigned),
      enabled: entry.enabled !== false,
    })
    ids.add(entry.id)
  }
  return result
}

const normalizeSiteRules = (
  value: unknown,
  minimumSpeed: number,
  preferredSpeeds: PreferredSpeed[]
): VideoSpeedSettings['siteRules'] => {
  if (!Array.isArray(value)) return []

  const entries = value.flatMap(item => {
    const source = typeof item === 'string' ? { host: item, enabled: true } : item
    if (!source || typeof source !== 'object') return []

    const candidate = source as {
      host?: unknown
      enabled?: unknown
      paused?: unknown
      targetSpeed?: unknown
      preferredSpeedOverrides?: unknown
      showIndicator?: unknown
    }
    const host = normalizeHostname(candidate.host)
    if (!host) return []

    const targetSpeed = candidate.targetSpeed == null
      ? null
      : normalizeTargetSpeed(finiteOr(candidate.targetSpeed, minimumSpeed), minimumSpeed)
    const overrides = candidate.preferredSpeedOverrides
    const preferredSpeedOverrides: NonNullable<SiteRule['preferredSpeedOverrides']> = {}
    if (overrides && typeof overrides === 'object') {
      for (const { id } of preferredSpeeds) {
        const speed = (overrides as Record<string, unknown>)[id]
        if (typeof speed === 'number' && Number.isFinite(speed)) {
          preferredSpeedOverrides[id] = normalizeTargetSpeed(speed, minimumSpeed)
        }
      }
    }

    return [{
      host,
      enabled: typeof candidate.enabled === 'boolean' ? candidate.enabled : true,
      ...(candidate.paused === true && { paused: true }),
      targetSpeed,
      ...(Object.keys(preferredSpeedOverrides).length ? { preferredSpeedOverrides } : {}),
      showIndicator: typeof candidate.showIndicator === 'boolean' ? candidate.showIndicator : null,
    }]
  })

  const unique = new Map(entries.map(entry => [entry.host, entry]))
  return [...unique.values()].sort(
    (left, right) => Number(right.enabled) - Number(left.enabled) || left.host.localeCompare(right.host)
  )
}

export const normalizeSettings = (value: unknown): VideoSpeedSettings => {
  const source = value && typeof value === 'object'
    ? (value as Partial<VideoSpeedSettings> & { blacklist?: unknown })
    : {}
  const minimumSpeed = normalizeNumericSetting(
    'minimumSpeed',
    source.minimumSpeed,
    DEFAULT_SETTINGS.minimumSpeed
  )
  const maximumSpeed = normalizeNumericSetting(
    'maximumSpeed',
    source.maximumSpeed,
    DEFAULT_SETTINGS.maximumSpeed
  )
  const assigned: KeyBinding[] = []
  const bindings = {} as VideoSpeedSettings['bindings']
  // An action introduced after the user's version must not claim an existing shortcut.
  for (const id of SHORTCUT_ACTIONS) {
    const saved = source.bindings?.[id]
    if (Array.isArray(saved) || isKeyBinding(saved)) bindings[id] = normalizeBindingList(saved, assigned)
  }
  for (const id of SHORTCUT_ACTIONS) {
    bindings[id] ??= normalizeBindingList(DEFAULT_BINDINGS[id], assigned)
  }
  const preferredSpeeds = normalizePreferredSpeeds(source.preferredSpeeds, minimumSpeed, assigned)

  return {
    version: SETTINGS_VERSION,
    enabled: typeof source.enabled === 'boolean' ? source.enabled : DEFAULT_SETTINGS.enabled,
    minimumSpeed,
    maximumSpeed: Math.max(minimumSpeed, maximumSpeed),
    speedStep: normalizeNumericSetting(
      'speedStep',
      source.speedStep,
      DEFAULT_SETTINGS.speedStep
    ),
    targetSpeed: normalizeTargetSpeed(finiteOr(source.targetSpeed, DEFAULT_SETTINGS.targetSpeed), minimumSpeed),
    preferredSpeeds,
    holdSpeed: normalizeNumericSetting(
      'holdSpeed',
      source.holdSpeed,
      DEFAULT_SETTINGS.holdSpeed
    ),
    holdDelayMs: normalizeNumericSetting(
      'holdDelayMs',
      source.holdDelayMs,
      DEFAULT_SETTINGS.holdDelayMs
    ),
    showIndicator:
      typeof source.showIndicator === 'boolean'
        ? source.showIndicator
        : DEFAULT_SETTINGS.showIndicator,
    locale: isLocale(source.locale) ? source.locale : DEFAULT_SETTINGS.locale,
    theme: isTheme(source.theme) ? source.theme : DEFAULT_SETTINGS.theme,
    bindings,
    shortcutEnabled: Object.fromEntries(
      SHORTCUT_ACTIONS.map(action => [
        action,
        typeof source.shortcutEnabled?.[action] === 'boolean'
          ? source.shortcutEnabled[action]
          : true,
      ])
    ) as VideoSpeedSettings['shortcutEnabled'],
    siteRules: normalizeSiteRules(
      source.siteRules ?? source.blacklist,
      minimumSpeed,
      preferredSpeeds
    ),
  }
}

export const createSettingsStore = (storage: SettingsStorageAdapter): SettingsStore => {
  let current = DEFAULT_SETTINGS
  let persisted = DEFAULT_SETTINGS
  let lastFullSettings = current
  let revision = 0
  let storageRevision = 0
  let pendingRead: Promise<VideoSpeedSettings> | undefined
  let writeQueue: Promise<void> = Promise.resolve()
  let externalUnsubscribe: (() => void) | null = null
  const listeners = new Set<(settings: VideoSpeedSettings) => void>()
  const syncListeners = new Set<(pending: boolean) => void>()
  let syncPending = false

  const notify = (settings: VideoSpeedSettings): VideoSpeedSettings => {
    revision++
    current = settings
    for (const listener of listeners) listener(current)
    return current
  }

  const emit = (value: unknown): VideoSpeedSettings => {
    lastFullSettings = normalizeSettings(value)
    return notify(lastFullSettings)
  }

  const ensureExternalSubscription = (): void => {
    if (externalUnsubscribe || listeners.size === 0) return
    externalUnsubscribe = storage.subscribe(value => {
      storageRevision++
      persisted = emit(value)
    }, enabled => {
      if (revision === 0 || syncPending) return false
      storageRevision++
      persisted = { ...persisted, enabled }
      notify({ ...current, enabled })
      return true
    }, pending => {
      syncPending = pending
      for (const listener of syncListeners) listener(pending)
    })
  }

  const get = (): Promise<VideoSpeedSettings> => {
    if (pendingRead) return pendingRead
    const atStart = revision
    pendingRead = storage.read().then(value => {
      if (revision === atStart) persisted = emit(value)
      return current
    }, error => {
      if (revision === atStart) throw error
      return current
    }).finally(() => { pendingRead = undefined })
    return pendingRead
  }

  const persist = async (settings: VideoSpeedSettings, writeEnabled: boolean,
    apply?: (latest: VideoSpeedSettings) => VideoSpeedSettings): Promise<VideoSpeedSettings> => {
    const next = emit(settings)
    const storageAtStart = storageRevision
    let committed = next
    const pendingWrite = writeQueue
      .catch(() => undefined)
      .then(() => storage.write(apply ? stored => {
        committed = apply(normalizeSettings(stored))
        return committed
      } : next, writeEnabled))
    writeQueue = pendingWrite.catch(() => undefined)
    try {
      await pendingWrite
      persisted = !writeEnabled && storageRevision !== storageAtStart
        ? { ...committed, enabled: persisted.enabled } : committed
      if (lastFullSettings === next && current !== persisted && JSON.stringify(current) !== JSON.stringify(persisted)) emit(persisted)
      return persisted
    } catch (error) {
      if (lastFullSettings === next) emit(persisted)
      throw error
    }
  }

  const save = async (settings: VideoSpeedSettings): Promise<void> => { await persist(settings, true) }

  const update = async (updater: SettingsUpdater): Promise<VideoSpeedSettings> => {
    const apply = (latest: VideoSpeedSettings) => normalizeSettings(
      typeof updater === 'function' ? updater(latest) : { ...latest, ...updater }
    )
    const next = apply(current)
    return persist(next, next.enabled !== current.enabled, apply)
  }

  const subscribe: SettingsStore['subscribe'] = (listener, onSyncPending) => {
    listeners.add(listener)
    if (onSyncPending) {
      syncListeners.add(onSyncPending)
      onSyncPending(syncPending)
    }
    ensureExternalSubscription()

    return () => {
      listeners.delete(listener)
      if (onSyncPending) syncListeners.delete(onSyncPending)
      if (listeners.size === 0 && externalUnsubscribe) {
        externalUnsubscribe()
        externalUnsubscribe = null
        syncPending = false
      }
    }
  }

  return { get, save, update, subscribe }
}

export const settingsStore = createSettingsStore(chromeSettingsStorage)

export const getSettings = (): Promise<VideoSpeedSettings> => settingsStore.get()

export const saveSettings = (settings: VideoSpeedSettings): Promise<void> => settingsStore.save(settings)

export const updateSettings = (updater: SettingsUpdater): Promise<VideoSpeedSettings> =>
  settingsStore.update(updater)

export const subscribeSettings = (
  listener: (settings: VideoSpeedSettings) => void
): (() => void) => settingsStore.subscribe(listener)
