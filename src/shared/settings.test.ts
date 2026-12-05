import { describe, expect, it } from 'vitest'
import {
  createSettingsStore,
  DEFAULT_SETTINGS,
  normalizeSettings,
  type SettingsStorageAdapter,
} from './settings'
import { SETTINGS_VERSION, type VideoSpeedSettings } from './types'

const createMemoryStorage = (
  initial: unknown = undefined,
  blockFirstWrite = false,
  failFirstWrite = false
) => {
  let value = initial
  let writeCount = 0
  let resolveFirstWrite: (() => void) | null = null
  let firstWriteStarted = false
  const listeners = new Set<(nextValue: unknown) => void>()

  const storage: SettingsStorageAdapter = {
    read: async () => value,
    write: async nextSettings => {
      writeCount += 1
      if (failFirstWrite && writeCount === 1) throw new Error('write failed')
      if (blockFirstWrite && writeCount === 1) {
        firstWriteStarted = true
        await new Promise<void>(resolve => {
          resolveFirstWrite = resolve
        })
      }
      value = typeof nextSettings === 'function' ? nextSettings(value) : nextSettings
    },
    subscribe: listener => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }

  return {
    storage,
    emit: (nextValue: unknown) => {
      value = nextValue
      listeners.forEach(listener => listener(nextValue))
    },
    getValue: () => value,
    getWriteCount: () => writeCount,
    isFirstWriteStarted: () => firstWriteStarted,
    releaseFirstWrite: () => resolveFirstWrite?.(),
  }
}

describe('normalizeSettings', () => {
  it('defaults language and theme to automatic', () => {
    expect(DEFAULT_SETTINGS.locale).toBe('auto')
    expect(DEFAULT_SETTINGS.theme).toBe('system')
  })

  it('uses product defaults for missing settings', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS)
  })

  it('clamps unsafe numeric values', () => {
    const settings = normalizeSettings({
      minimumSpeed: -1,
      maximumSpeed: 99,
      speedStep: 99,
      targetSpeed: 99,
      holdSpeed: 99,
      holdDelayMs: 10,
    })

    expect(settings.minimumSpeed).toBe(0.1)
    expect(settings.maximumSpeed).toBe(4)
    expect(settings.speedStep).toBe(1)
    expect(settings.targetSpeed).toBe(4)
    expect(settings.holdSpeed).toBe(4)
    expect(settings.holdDelayMs).toBe(100)
    expect(normalizeSettings({ speedStep: 0 }).speedStep).toBe(0.05)
  })

  it('allows target speed above the step-adjustment maximum', () => {
    expect(normalizeSettings({ minimumSpeed: 0.5, maximumSpeed: 2, targetSpeed: 0.05 }).targetSpeed).toBe(0.5)
    expect(normalizeSettings({ minimumSpeed: 0.5, maximumSpeed: 2, targetSpeed: 3 }).targetSpeed).toBe(3)
    expect(normalizeSettings({ maximumSpeed: 1.5, targetSpeed: 99 }).targetSpeed).toBe(4)
  })

  it('keeps locale and theme values safe for older or invalid storage', () => {
    const settings = normalizeSettings({ locale: 'fr', theme: 'neon' })

    expect(settings.locale).toBe(DEFAULT_SETTINGS.locale)
    expect(settings.theme).toBe(DEFAULT_SETTINGS.theme)
  })

  it('normalizes additional speeds and keeps the first owner of each key', () => {
    const binding = { ...DEFAULT_SETTINGS.bindings.speedUp[0], code: 'KeyQ', key: 'Q' }
    const settings = normalizeSettings({
      minimumSpeed: 0.5,
      maximumSpeed: 2,
      preferredSpeeds: [
        null,
        { id: 'speedUp', speed: 1 },
        { id: 'preferred-speed:invalid', speed: 'bad' },
        { id: 'preferred-speed:first', speed: 3, binding, enabled: false },
        { id: 'preferred-speed:first', speed: 1 },
        { id: 'preferred-speed:second', speed: 0.25, binding: { ...binding, key: 'q' } },
        { id: 'preferred-speed:third', speed: 6, binding: DEFAULT_SETTINGS.bindings.holdSpeed[0] },
      ],
    })
    expect(settings.preferredSpeeds).toEqual([
      { id: 'preferred-speed:first', speed: 3, bindings: [binding], enabled: false },
      { id: 'preferred-speed:second', speed: 0.5, bindings: [], enabled: true },
      { id: 'preferred-speed:third', speed: 4, bindings: [], enabled: true },
    ])
  })

  it('keeps a v3 custom key when a later action introduces a conflicting default', () => {
    const quote = DEFAULT_SETTINGS.bindings.toggleTargetSpeed[0]
    const settings = normalizeSettings({ version: 3, bindings: { speedUp: quote } })
    expect(settings.bindings.speedUp).toEqual([quote])
    expect(settings.bindings.toggleTargetSpeed).toEqual([])
    expect(normalizeSettings(settings)).toEqual(settings)
  })

  it('enables migrated shortcuts and preserves explicit disabled actions', () => {
    expect(normalizeSettings({}).shortcutEnabled).toEqual(DEFAULT_SETTINGS.shortcutEnabled)
    expect(normalizeSettings({ shortcutEnabled: { speedUp: false } }).shortcutEnabled).toEqual({
      ...DEFAULT_SETTINGS.shortcutEnabled,
      speedUp: false,
    })
  })

  it('migrates and normalizes site rules with optional overrides', () => {
    const settings = normalizeSettings({
      siteRules: [
        { host: 'z.example.com', enabled: true },
        { host: 'https://YouTube.com/watch', enabled: false },
        { host: 'youtube.com', enabled: true, targetSpeed: 99, showIndicator: false },
        { host: 'a.example.com', enabled: false },
        { host: '*.invalid.com', enabled: true },
      ],
    })

    expect(settings.siteRules).toEqual([
      { host: 'youtube.com', enabled: true, targetSpeed: 4, showIndicator: false },
      { host: 'z.example.com', enabled: true, targetSpeed: null, showIndicator: null },
      { host: 'a.example.com', enabled: false, targetSpeed: null, showIndicator: null },
    ])
  })

  it('keeps valid site overrides within speed bounds and drops unknown or malformed entries', () => {
    const settings = normalizeSettings({
      minimumSpeed: 0.5,
      preferredSpeeds: ['fast', 'slow', 'unset'].map(id => ({ id: `preferred-speed:${id}`, speed: 2 })),
      siteRules: [{
        host: 'example.com',
        preferredSpeedOverrides: {
          'preferred-speed:fast': 99, 'preferred-speed:slow': 0.1,
          'preferred-speed:unset': null, 'preferred-speed:removed': 2,
        },
      }],
    })
    expect(settings.siteRules[0].preferredSpeedOverrides).toEqual({
      'preferred-speed:fast': 4, 'preferred-speed:slow': 0.5,
    })
  })

  it('migrates the legacy blacklist field to site rules', () => {
    const settings = normalizeSettings({
      version: 6,
      blacklist: [
        { host: 'youtube.com', enabled: true, targetSpeed: 1.5, showIndicator: false },
      ],
    })

    expect(settings.version).toBe(SETTINGS_VERSION)
    expect(settings.siteRules).toEqual([
      { host: 'youtube.com', enabled: true, targetSpeed: 1.5, showIndicator: false },
    ])
    expect(settings).not.toHaveProperty('blacklist')
  })

  it('keeps the newer notification when an initial read finishes decoding late', async () => {
    const memory = createMemoryStorage()
    let finishRead!: (settings: VideoSpeedSettings) => void
    memory.storage.read = () => new Promise(resolve => { finishRead = resolve })
    const store = createSettingsStore(memory.storage)
    const received: string[] = []
    store.subscribe(settings => received.push(settings.theme))
    const initial = store.get()
    memory.emit({ ...DEFAULT_SETTINGS, theme: 'light' })
    finishRead({ ...DEFAULT_SETTINGS, theme: 'dark' })
    expect((await initial).theme).toBe('light')
    expect(received).toEqual(['light'])
    expect((await store.update({ targetSpeed: 1.25 })).theme).toBe('light')
  })

  it('notifies subscribers and removes the storage adapter when unsubscribed', async () => {
    const memory = createMemoryStorage()
    const store = createSettingsStore(memory.storage)
    const received: number[] = []
    const unsubscribe = store.subscribe(settings => received.push(settings.speedStep))

    await store.update({ speedStep: 0.5 })
    memory.emit({ speedStep: 0.75 })
    unsubscribe()
    memory.emit({ speedStep: 1 })

    expect(received).toEqual([0.5, 0.75])
  })

  it('serializes writes and lets the latest local update win', async () => {
    const memory = createMemoryStorage(undefined, true)
    const store = createSettingsStore(memory.storage)

    const first = store.update({ speedStep: 0.5 })
    while (!memory.isFirstWriteStarted()) await Promise.resolve()
    const second = store.update({ speedStep: 0.75 })
    memory.releaseFirstWrite()

    await Promise.all([first, second])

    expect(memory.getWriteCount()).toBe(2)
    expect((memory.getValue() as VideoSpeedSettings).speedStep).toBe(0.75)
  })

  it('rolls subscribers back when a storage write fails', async () => {
    const memory = createMemoryStorage(DEFAULT_SETTINGS, false, true)
    const store = createSettingsStore(memory.storage)
    const received: boolean[] = []

    await store.get()
    store.subscribe(settings => received.push(settings.enabled))

    await expect(store.update({ enabled: false })).rejects.toThrow('write failed')

    expect(received).toEqual([false, true])
  })

  it('does not keep an imported replacement when its storage write fails', async () => {
    const memory = createMemoryStorage(DEFAULT_SETTINGS, false, true)
    const store = createSettingsStore(memory.storage)
    const received: VideoSpeedSettings[] = []

    await store.get()
    store.subscribe(settings => received.push(settings))
    const imported = { ...DEFAULT_SETTINGS, enabled: false, locale: 'en' as const }

    await expect(store.save(imported)).rejects.toThrow('write failed')

    expect(received).toEqual([imported, DEFAULT_SETTINGS])
    expect(memory.getValue()).toBe(DEFAULT_SETTINGS)
  })
})
