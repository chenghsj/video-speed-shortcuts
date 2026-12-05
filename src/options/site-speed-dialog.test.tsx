/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { SettingsSyncDialog } from '../components/settings-loading'
import { normalizeSettings, type SettingsStorageAdapter } from '../shared/settings'
import { chromeSettingsStorage } from '../shared/settings-storage'
import { isSpeedShortcut, listShortcuts } from '../shared/shortcuts'
import { SiteRulesTable } from './site-rules-table'
import { useSettingsEditor } from './use-settings-editor'

function Sites() {
  const editor = useSettingsEditor()
  return <>
    <SiteRulesTable active entries={editor.settings.siteRules} minimumSpeed={editor.settings.minimumSpeed}
      shortcuts={listShortcuts(editor.settings).filter(isSpeedShortcut)}
      t={key => key} onAdd={editor.addSiteRules} onPatch={editor.patchSiteRule}
      onPatchMany={editor.patchSiteRules} onRemove={editor.removeSiteRules} />
    {editor.syncPending && <SettingsSyncDialog t={key => key} />}
  </>
}

it('keeps site speed edits through a failed write and a partial sync until a retry succeeds', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const stored = normalizeSettings({
    preferredSpeeds: [{ id: 'preferred-speed:course', speed: 2 }],
    siteRules: [{ host: 'courses.example', enabled: false }],
  })
  let syncPending: Parameters<SettingsStorageAdapter['subscribe']>[2]
  vi.spyOn(chromeSettingsStorage, 'subscribe').mockImplementation((_listener, _toggle, onSyncPending) => {
    syncPending = onSyncPending
    return () => {}
  })
  vi.spyOn(chromeSettingsStorage, 'read').mockResolvedValue(stored)
  let committed = stored
  const write = vi.spyOn(chromeSettingsStorage, 'write').mockRejectedValueOnce(new Error('quota'))
    .mockImplementation(async update => { committed = typeof update === 'function' ? update(committed) : update })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  try {
    await act(async () => root.render(<Sites />))
    const edit = container.querySelector<HTMLButtonElement>('button[title="edit"]')!
    await act(async () => edit.click())
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const input = dialog.querySelector<HTMLInputElement>('input[type="number"]')!
    const save = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '1.75')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => save.click())
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('saveFailed')
    expect(input.value).toBe('1.75')

    vi.useFakeTimers()
    await act(async () => syncPending?.(true))
    await act(async () => vi.advanceTimersByTimeAsync(10_000))
    expect(document.body.textContent).toContain('recoverSync')
    await act(async () => syncPending?.(false))
    vi.useRealTimers()
    expect(input.isConnected).toBe(true)
    expect(input.value).toBe('1.75')

    // Another page edits a different speed on this same rule before our retry.
    committed = normalizeSettings({ ...committed, siteRules: [
      { ...committed.siteRules[0], preferredSpeedOverrides: { 'preferred-speed:course': 2.5 } },
    ] })
    await act(async () => save.click())
    expect(write).toHaveBeenCalledTimes(2)
    expect(committed.siteRules[0]).toMatchObject({
      targetSpeed: 1.75, preferredSpeedOverrides: { 'preferred-speed:course': 2.5 },
    })
    expect(document.querySelector('[role="dialog"]')).toBeNull()
  } finally {
    vi.useRealTimers()
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})

function enterValue(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

it.each(['add', 'batch'] as const)('keeps the %s draft across an unrelated sync and a rejected save', async mode => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  const rule = { host: 'courses.example', enabled: false, targetSpeed: null, showIndicator: null }
  let committed = normalizeSettings({ siteRules: [rule] })
  let notify!: Parameters<SettingsStorageAdapter['subscribe']>[0]
  let rejectWrite!: (error: Error) => void
  vi.spyOn(chromeSettingsStorage, 'read').mockImplementation(async () => committed)
  vi.spyOn(chromeSettingsStorage, 'subscribe').mockImplementation(listener => {
    notify = listener
    return () => {}
  })
  const write = vi.spyOn(chromeSettingsStorage, 'write')
    .mockImplementationOnce(() => new Promise((_, reject) => { rejectWrite = reject }))
    .mockImplementation(async update => { committed = typeof update === 'function' ? update(committed) : update })

  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const button = (text: string) => [...container.querySelectorAll('button')].find(el => el.textContent === text)!
  try {
    await act(async () => root.render(<Sites />))
    if (mode === 'add') {
      await act(async () => button('add').click())
    } else {
      await act(async () => button('edit').click())
      await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="selectSite"]')!.click())
      await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="editSelectedSites"]')!.click())
    }
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    const save = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!
    const speed = dialog.querySelector<HTMLInputElement>('input[type="number"]')!
    const hosts = dialog.querySelector('textarea')
    if (hosts) {
      act(() => enterValue(hosts, 'courses.example'))
      await act(async () => save.click())
      expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('blockedSiteDuplicate')
      expect(write).not.toHaveBeenCalled()
      act(() => enterValue(hosts, 'draft.example'))
    }
    act(() => enterValue(speed, '1.75'))
    committed = normalizeSettings({ ...committed, siteRules: [rule, { ...rule, host: 'other.example' }] })
    await act(async () => notify(committed))
    expect(dialog.isConnected).toBe(true)
    await act(async () => save.click())
    expect(write).toHaveBeenCalledTimes(1)
    expect(dialog.isConnected).toBe(true)
    expect(save.disabled).toBe(true)
    await act(async () => rejectWrite(new Error('sync unavailable')))
    expect(dialog.querySelector('[role="alert"]')?.textContent).toBe('saveFailed')
    expect(speed.value).toBe('1.75')
    if (hosts) expect(hosts.value).toBe('draft.example')

    await act(async () => save.click())
    expect(write).toHaveBeenCalledTimes(2)
    expect(dialog.isConnected).toBe(false)
    const host = mode === 'add' ? 'draft.example' : 'courses.example'
    expect(committed.siteRules.filter(rule => rule.host === host)).toEqual([expect.objectContaining({ targetSpeed: 1.75 })])
    expect(committed.siteRules).toContainEqual(expect.objectContaining({ host: 'other.example', targetSpeed: null }))
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
