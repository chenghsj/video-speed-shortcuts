/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { normalizeSettings } from '../shared/settings'
import { createSettingsBackup, parseSettingsBackup } from '../shared/settings-backup'
import { chromeSettingsStorage } from '../shared/settings-storage'
import { SETTINGS_VERSION, type VideoSpeedSettings } from '../shared/types'
import { SettingsTransfer } from './settings-transfer'
import { useSettingsEditor } from './use-settings-editor'

const original = normalizeSettings({
  targetSpeed: 1.5,
  siteRules: [{ host: 'courses.example', enabled: false, targetSpeed: 1.75 }],
})
const imported = normalizeSettings({
  targetSpeed: 3,
  theme: 'dark',
  siteRules: [
    { host: 'nas', enabled: false, paused: true, targetSpeed: 2.5, showIndicator: false },
    { host: 'videos.example', enabled: true },
  ],
})
const backup = createSettingsBackup(imported, '0.3.4', '2026-12-20T10:00:00.000Z')

let container: HTMLElement
let root: Root
let committed: VideoSpeedSettings

function Transfer() {
  const editor = useSettingsEditor()
  return <SettingsTransfer settings={editor.settings} onImport={editor.replaceSettings}
    t={(key, values) => values ? `${key} ${JSON.stringify(values)}` : key} />
}

const button = (text: string, scope: ParentNode = container) =>
  [...scope.querySelectorAll('button')].find(element => element.textContent === text)!
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const status = () => container.querySelector('[aria-live="polite"]')?.textContent

const choose = async (contents: unknown) => {
  const file = new File([typeof contents === 'string' ? contents : JSON.stringify(contents)], 'backup.json')
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
    await file.text()
  })
}

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('chrome', { runtime: { getManifest: () => ({ version: '1.2.3' }) } })
  committed = original
  vi.spyOn(chromeSettingsStorage, 'read').mockImplementation(async () => committed)
  vi.spyOn(chromeSettingsStorage, 'subscribe').mockImplementation(() => () => {})
  vi.spyOn(chromeSettingsStorage, 'write')
    .mockImplementation(async update => { committed = typeof update === 'function' ? update(committed) : update })
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  await act(async () => root.render(<Transfer />))
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('downloads the current settings as a dated backup that can be imported again', async () => {
  vi.useFakeTimers({ now: new Date('2026-12-25T10:00:00.000Z') })
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:backup')
  const revokeObjectURL = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL
    static revokeObjectURL = revokeObjectURL
  })
  const downloads: string[][] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    downloads.push([this.href, this.download])
  })

  act(() => button('exportSettings').click())
  expect(downloads).toEqual([['blob:backup', 'video-speed-shortcuts-settings-2026-12-25.json']])
  expect(document.querySelector('a[download]')).toBeNull()
  expect(revokeObjectURL).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:backup')

  vi.useRealTimers()
  const parsed = parseSettingsBackup(await createObjectURL.mock.calls[0][0].text())
  expect(parsed).toMatchObject({ extensionVersion: '1.2.3', exportedAt: '2026-12-25T10:00:00.000Z' })
  expect(parsed.settings).toEqual(original)
})

it('previews a backup and replaces the settings only after confirmation', async () => {
  await choose(backup)
  expect(dialog()!.textContent).toContain('0.3.4')
  expect(dialog()!.textContent).toContain('backupSiteRulesValue {"count":2}')
  expect(committed).toBe(original)

  await act(async () => button('cancel', dialog()!).click())
  expect(dialog()).toBeNull()
  expect(committed).toBe(original)

  await choose(backup)
  await act(async () => button('confirmImportSettings', dialog()!).click())
  expect(dialog()).toBeNull()
  expect(status()).toBe('backupImportSuccess')
  expect(committed).toEqual(imported)
})

it('keeps the settings and the preview when saving fails, then imports on retry', async () => {
  vi.mocked(chromeSettingsStorage.write).mockRejectedValueOnce(new Error('quota'))
  await choose(backup)
  await act(async () => button('confirmImportSettings', dialog()!).click())
  expect(dialog()!.querySelector('[role="alert"]')?.textContent).toBe('backupSaveFailed')
  expect(committed).toBe(original)

  await act(async () => button('confirmImportSettings', dialog()!).click())
  expect(dialog()).toBeNull()
  expect(committed).toEqual(imported)
})

it.each([
  ['malformed JSON', '{', 'backupInvalidJson'],
  ['an unrelated file', { hello: 'world' }, 'backupInvalidFormat'],
  ['a newer backup format', { ...backup, formatVersion: 2 }, 'backupUnsupportedFormatVersion'],
  ['a backup without settings', { ...backup, settings: undefined }, 'backupMissingSettings'],
  ['settings from a newer version', { ...backup, settings: { ...imported, version: SETTINGS_VERSION + 1 } },
    'backupUnsupportedSettingsVersion'],
])('explains why %s cannot be imported', async (_name, contents, message) => {
  await choose(contents)
  expect(status()).toBe(message)
  expect(dialog()).toBeNull()
  expect(chromeSettingsStorage.write).not.toHaveBeenCalled()

  await choose(backup)
  expect(status()).toBeUndefined()
  expect(dialog()).not.toBeNull()
})
