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
      generalIndicator={editor.settings.showIndicator}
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
      await act(async () => button('selectSites').click())
      await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="selectSite"]')!.click())
      await act(async () => button('editSelected').click())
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

it('edits a whole rule, acts only on visible selections, confirms deletions, and reveals new rules', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  let committed = normalizeSettings({ siteRules: ['alpha.example', 'beta.example', 'gamma.example', 'nas']
    .map(host => ({ host, enabled: false })) })
  vi.spyOn(chromeSettingsStorage, 'read').mockImplementation(async () => committed)
  vi.spyOn(chromeSettingsStorage, 'subscribe').mockImplementation(() => () => {})
  vi.spyOn(chromeSettingsStorage, 'write')
    .mockImplementation(async update => { committed = typeof update === 'function' ? update(committed) : update })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  const button = (text: string, scope: ParentNode = container) =>
    [...scope.querySelectorAll('button')].find(el => el.textContent === text)!
  const row = (host: string) => container.querySelector(`[title="${host}"]`)?.closest('tr')
  const hosts = () => committed.siteRules.map(rule => rule.host).sort()
  const search = () => container.querySelector<HTMLInputElement>('input[type="search"]')!
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
  try {
    await act(async () => root.render(<Sites />))
    expect(row('alpha.example')!.textContent).toContain('includesSubdomains')
    expect(row('nas')!.textContent).toContain('exactHostOnly')

    await act(async () => button('selectSites').click())
    for (const host of ['alpha.example', 'beta.example']) {
      await act(async () => row(host)!.querySelector<HTMLButtonElement>('[role="checkbox"]')!.click())
    }
    act(() => enterValue(search(), 'beta'))
    await act(async () => button('deleteSelected').click())
    await act(async () => button('delete', dialog()!).click())
    expect(hosts()).toEqual(['alpha.example', 'gamma.example', 'nas'])

    const edit = async (host: string) => {
      await act(async () => row(host)!.querySelector<HTMLButtonElement>('button[title="edit"]')!.click())
      return document.querySelector<HTMLElement>('[role="dialog"]')!
    }
    const saved = committed
    act(() => enterValue(search(), ''))
    const unchanged = await edit('nas')
    await act(async () => button('save', unchanged).click())
    expect(committed).toBe(saved)
    const editor = await edit('nas')
    act(() => enterValue(editor.querySelector<HTMLInputElement>('input[type="number"]')!, '1.5'))
    await act(async () => button('save', editor).click())
    const blocker = await edit('nas')
    await act(async () => blocker.querySelector<HTMLButtonElement>('[role="switch"]')!.click())
    await act(async () => button('save', blocker).click())
    expect(document.querySelector('[role="dialog"]')).toBeNull()
    expect(committed.siteRules.find(rule => rule.host === 'nas')).toMatchObject({ enabled: true, targetSpeed: 1.5 })
    expect(row('nas')!.textContent).toContain('blockedSiteEnabled')

    act(() => enterValue(search(), 'gamma'))
    const remove = () => row('gamma.example')!.querySelector<HTMLButtonElement>('button[title="delete"]')!
    await act(async () => remove().click())
    await act(async () => button('cancel', dialog()!).click())
    expect(dialog()).toBeNull()
    expect(hosts()).toContain('gamma.example')
    await act(async () => remove().click())
    await act(async () => button('delete', dialog()!).click())
    expect(hosts()).toEqual(['alpha.example', 'nas'])

    await act(async () => button('add').click())
    const form = document.querySelector<HTMLElement>('[role="dialog"]')!
    act(() => enterValue(form.querySelector('textarea')!, 'new.example'))
    await act(async () => form.querySelector<HTMLButtonElement>('button[type="submit"]')!.click())
    expect(search().value).toBe('')
    expect(row('new.example')!.hasAttribute('data-added')).toBe(true)
    expect(row('alpha.example')!.hasAttribute('data-added')).toBe(false)
  } finally {
    act(() => root.unmount())
    container.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
