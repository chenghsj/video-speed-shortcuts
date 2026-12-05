import { mediaBinding } from './media-keys'
import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS } from './settings'
import {
  createSettingsBackup,
  parseSettingsBackup,
  serializeSettingsBackup,
  SettingsBackupError,
} from './settings-backup'
import { SETTINGS_VERSION } from './types'

const expectBackupError = (input: string, code: SettingsBackupError['code']): void => {
  try {
    parseSettingsBackup(input)
    throw new Error('Expected backup parsing to fail')
  } catch (error) {
    expect(error).toBeInstanceOf(SettingsBackupError)
    expect((error as SettingsBackupError).code).toBe(code)
  }
}

describe('settings backup', () => {
  it('serializes a complete, versioned backup and round-trips every setting', () => {
    const settings = {
      ...DEFAULT_SETTINGS,
      enabled: false,
      targetSpeed: 1.5,
      preferredSpeeds: [
        { id: 'preferred-speed:fast' as const, speed: 3, enabled: false, bindings: [{ ...DEFAULT_SETTINGS.bindings.speedUp[0], code: 'KeyF', key: 'F' }, mediaBinding('MediaTrackNext')] },
        { id: 'preferred-speed:slow' as const, speed: 0.75, enabled: true, bindings: [] },
      ],
      locale: 'en' as const,
      theme: 'dark' as const,
      shortcutEnabled: { ...DEFAULT_SETTINGS.shortcutEnabled, speedUp: false },
      siteRules: [{
        host: 'youtube.com', enabled: true, paused: true, targetSpeed: 1.5, showIndicator: false,
        preferredSpeedOverrides: { 'preferred-speed:slow': 0.9 },
      }],
    }
    const exportedAt = '2026-08-11T12:34:56.000Z'
    const serialized = serializeSettingsBackup(settings, '0.2.0', exportedAt)
    const raw = JSON.parse(serialized)

    expect(raw).toEqual({
      format: 'video-speed-shortcuts-settings',
      formatVersion: 1,
      exportedAt,
      extensionVersion: '0.2.0',
      settings,
    })
    expect(serialized.endsWith('\n')).toBe(true)

    const parsed = parseSettingsBackup(serialized)
    expect(parsed.settings).toEqual(settings)
    expect(parsed.exportedAt).toBe(exportedAt)
    expect(parsed.extensionVersion).toBe('0.2.0')
    expect(parsed.sourceSettingsVersion).toBe(SETTINGS_VERSION)
  })

  it('creates metadata without changing the supplied settings', () => {
    const backup = createSettingsBackup(DEFAULT_SETTINGS, '1.2.3', '2026-08-11T00:00:00.000Z')

    expect(backup.formatVersion).toBe(1)
    expect(backup.extensionVersion).toBe('1.2.3')
    expect(backup.settings).toEqual(DEFAULT_SETTINGS)
  })

  it('preserves the speed, binding and site overrides from a single-speed backup', () => {
    const legacy = {
      version: 7, targetSpeed: 1.85,
      bindings: { toggleTargetSpeed: { ...DEFAULT_SETTINGS.bindings.toggleTargetSpeed[0], code: 'KeyR', key: 'R' } },
      shortcutEnabled: { toggleTargetSpeed: false },
      siteRules: [{ host: 'example.com', enabled: false, targetSpeed: 2.5, showIndicator: true }],
    }
    const backup = { ...createSettingsBackup(DEFAULT_SETTINGS, '0.3.4'), settings: legacy }
    expect(parseSettingsBackup(JSON.stringify(backup)).settings).toMatchObject({
      ...legacy, version: SETTINGS_VERSION, preferredSpeeds: [],
      bindings: { toggleTargetSpeed: [legacy.bindings.toggleTargetSpeed] },
    })
  })

  it('migrates v8 built-in and optional preferred-speed keys without changing their enable state', () => {
    const key = mediaBinding('MediaTrackPrevious')
    const legacy = { version: 8, bindings: { speedDown: key }, preferredSpeeds: [
      { id: 'preferred-speed:slow', speed: 0.5, binding: null, enabled: true },
      { id: 'preferred-speed:fast', speed: 2.5, binding: mediaBinding('MediaTrackNext'), enabled: false },
    ] }
    const backup = { ...createSettingsBackup(DEFAULT_SETTINGS, '0.3.4'), settings: legacy }
    const parsed = parseSettingsBackup(JSON.stringify(backup))
    expect(parsed.settings.bindings.speedDown).toEqual([key])
    expect(parsed.settings.preferredSpeeds).toEqual([
      { id: 'preferred-speed:slow', speed: 0.5, bindings: [], enabled: true },
      { id: 'preferred-speed:fast', speed: 2.5, bindings: [mediaBinding('MediaTrackNext')], enabled: false },
    ])
  })

  it('rejects malformed and unrelated files', () => {
    expectBackupError('{', 'invalidJson')
    expectBackupError(JSON.stringify({ format: 'another-extension', formatVersion: 1 }), 'invalidFormat')
    expectBackupError(JSON.stringify({
      format: 'video-speed-shortcuts-settings',
      formatVersion: 2,
      exportedAt: '2026-08-11T00:00:00.000Z',
      extensionVersion: '0.2.0',
      settings: DEFAULT_SETTINGS,
    }), 'unsupportedFormatVersion')
  })

  it('rejects missing settings and settings from a future version', () => {
    const base = {
      format: 'video-speed-shortcuts-settings',
      formatVersion: 1,
      exportedAt: '2026-08-11T00:00:00.000Z',
      extensionVersion: '0.2.0',
    }

    expectBackupError(JSON.stringify(base), 'missingSettings')
    expectBackupError(JSON.stringify({
      ...base,
      settings: { ...DEFAULT_SETTINGS, version: SETTINGS_VERSION + 1 },
    }), 'unsupportedSettingsVersion')
  })

  it('migrates a v6 backup from blacklist to site rules before importing', () => {
    const parsed = parseSettingsBackup(JSON.stringify({
      format: 'video-speed-shortcuts-settings',
      formatVersion: 1,
      exportedAt: '2026-08-11T00:00:00.000Z',
      extensionVersion: '0.1.0',
      settings: {
        version: 6,
        minimumSpeed: -1,
        maximumSpeed: 99,
        blacklist: ['https://YouTube.com/watch'],
      },
    }))

    expect(parsed.sourceSettingsVersion).toBe(6)
    expect(parsed.settings.version).toBe(SETTINGS_VERSION)
    expect(parsed.settings.minimumSpeed).toBe(0.1)
    expect(parsed.settings.maximumSpeed).toBe(4)
    expect(parsed.settings.siteRules).toEqual([
      { host: 'youtube.com', enabled: true, targetSpeed: null, showIndicator: null },
    ])
    expect(parsed.settings).not.toHaveProperty('blacklist')
  })
})
