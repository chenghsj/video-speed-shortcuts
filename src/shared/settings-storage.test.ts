import { getSiteRuleHost, SiteRuleScopeChanged } from '../popup/current-site'
import { isSiteBlocked } from './site-matching'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { applyPopupEdit, POPUP_SETTINGS_EDIT, sendPopupEdit } from '../popup/settings-message'
import { applyEditorEdit, createEditorState } from '../options/editor'
import { createSettingsStore, DEFAULT_SETTINGS, normalizeSettings } from './settings'
import { chromeSettingsStorage, LEGACY_STORAGE_KEY, maintainSettingsStorage, recoverIncompleteSettings, setShortcutsEnabled, STORAGE_KEY } from './settings-storage'

type Items = Record<string, unknown>
type ChangeListener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
const isSnapshotPart = (key: string) => key.startsWith(`${STORAGE_KEY}.snapshot.`)
const enabledKey = `${STORAGE_KEY}.enabled`
const bytesUsed = (values: Items) => Object.entries(values).reduce(
  (bytes, [key, value]) => bytes + new Blob([key, JSON.stringify(value)]).size, 0)

let items: Items
let localItems: Items
let listeners: Set<ChangeListener>
const announce = (keys: string[]) => {
  const changes = Object.fromEntries(keys.map(key => [key, { newValue: items[key] }]))
  for (const listener of listeners) listener(changes, 'sync')
}

beforeEach(() => {
  items = {}
  localItems = {}
  listeners = new Set()
  vi.stubGlobal('chrome', { storage: {
    local: {
      get: async (key: string) => ({ [key]: localItems[key] }),
      set: async (values: Items) => { Object.assign(localItems, values) },
      remove: async (key: string) => { delete localItems[key] },
    },
    sync: {
      get: async (keys: string | string[] | null) => keys === null ? { ...items } :
        Object.fromEntries([keys].flat().filter(key => key in items).map(key => [key, items[key]])),
      set: async (values: Items) => {
        for (const [key, value] of Object.entries(values)) {
          if (new Blob([key, JSON.stringify(value)]).size > 8192) throw new Error('QUOTA_BYTES_PER_ITEM')
        }
        if (bytesUsed({ ...items, ...values }) > 102400) throw new Error('QUOTA_BYTES')
        Object.assign(items, values)
        announce(Object.keys(values))
      },
      remove: async (keys: string[]) => {
        keys.forEach(key => { delete items[key] })
        announce(keys)
      },
    },
    onChanged: {
      addListener: (listener: ChangeListener) => { listeners.add(listener) },
      removeListener: (listener: ChangeListener) => { listeners.delete(listener) },
    },
  } })
})
afterEach(() => vi.unstubAllGlobals())

describe('synchronized settings upgrades', () => {
  it('dispatches the popup edit before returning to the click handler', async () => {
    const sendMessage = vi.fn().mockResolvedValue({ ok: true, undo: null })
    vi.stubGlobal('chrome', { ...chrome, runtime: { sendMessage } })
    const edit = { kind: 'settings', changes: { showIndicator: false } } as const
    const saved = sendPopupEdit(edit)
    expect(sendMessage).toHaveBeenCalledExactlyOnceWith({ type: POPUP_SETTINGS_EDIT, edit })
    await expect(saved).resolves.toBeNull()
    sendMessage.mockResolvedValue({ ok: false })
    await expect(sendPopupEdit(edit)).rejects.toThrow()
    sendMessage.mockResolvedValue({ ok: false, reason: 'scope-changed' })
    await expect(sendPopupEdit({ kind: 'block', tabHost: 'watch.example.com', shownHost: 'example.com' })).rejects.toBeInstanceOf(SiteRuleScopeChanged)
  })

  it('merges concurrent popup edits and applies undo to the latest rules', async () => {
    const original = normalizeSettings({ enabled: false, targetSpeed: 3.25, siteRules: [
      { host: 'course.example', enabled: false, targetSpeed: 1.5 },
    ] })
    await chromeSettingsStorage.write(original)
    const [undo] = await Promise.all([
      applyPopupEdit({ kind: 'block', tabHost: 'course.example', shownHost: 'course.example' }),
      applyPopupEdit({ kind: 'settings', changes: { theme: 'dark' } }),
      applyPopupEdit({ kind: 'block', tabHost: 'later.example', shownHost: 'later.example' }),
    ])
    expect(undo?.kind).toBe('updated')
    const blocked = normalizeSettings(await chromeSettingsStorage.read())
    expect(blocked.siteRules.find(rule => rule.host === 'course.example')).toMatchObject({ enabled: true, targetSpeed: 1.5 })
    await applyPopupEdit({ kind: 'undo', undo: undo! })
    const result = normalizeSettings(await chromeSettingsStorage.read())
    expect(result).toMatchObject({ theme: 'dark', targetSpeed: 3.25, enabled: false })
    expect(result.siteRules.find(rule => rule.host === 'course.example')).toEqual(original.siteRules[0])
    expect(result.siteRules.find(rule => rule.host === 'later.example')).toMatchObject({ enabled: true })
  })

  it('rechecks the displayed block scope under the lock and allows retry on the new scope', async () => {
    const tabHost = 'watch.example.com'
    const shownHost = getSiteRuleHost(tabHost)
    expect(shownHost).toBe('example.com')
    const updated = normalizeSettings({ siteRules: [
      { host: tabHost, enabled: false, targetSpeed: 1.75 },
    ] })
    await chromeSettingsStorage.write(updated)
    const write = vi.spyOn(chrome.storage.sync, 'set')
    await expect(applyPopupEdit({ kind: 'block', tabHost, shownHost })).rejects.toBeInstanceOf(SiteRuleScopeChanged)
    expect(write).not.toHaveBeenCalled()
    const latest = normalizeSettings(await chromeSettingsStorage.read())
    const undo = await applyPopupEdit({ kind: 'block', tabHost, shownHost: getSiteRuleHost(tabHost, latest.siteRules) })
    const blocked = normalizeSettings(await chromeSettingsStorage.read())
    expect(isSiteBlocked(tabHost, blocked.siteRules)).toBe(true)
    expect(isSiteBlocked('other.example.com', blocked.siteRules)).toBe(false)
    expect(undo).toMatchObject({ kind: 'updated', host: tabHost })
    await applyPopupEdit({ kind: 'undo', undo: undo! })
    expect(normalizeSettings(await chromeSettingsStorage.read())).toEqual(updated)
  })

  it('hands the popup toggle to the browser before the popup can close', async () => {
    items[LEGACY_STORAGE_KEY] = { targetSpeed: 3 }
    const tab = createSettingsStore(chromeSettingsStorage)
    const receive = vi.fn()
    const unsubscribe = tab.subscribe(receive)
    await tab.get()
    const set = vi.spyOn(chrome.storage.sync, 'set')
    const get = vi.spyOn(chrome.storage.sync, 'get')

    for (const enabled of [false, true]) {
      set.mockClear()
      get.mockClear()
      const saved = setShortcutsEnabled(enabled)
      expect(set).toHaveBeenCalledTimes(1)
      await saved
      await vi.waitFor(() => expect(receive.mock.lastCall?.[0]).toMatchObject({ enabled, targetSpeed: 3 }))
      expect(get).not.toHaveBeenCalled()
      expect(await chromeSettingsStorage.read()).toMatchObject({ enabled, targetSpeed: 3 })
    }
    unsubscribe()
  })

  it('applies options edits to the latest rules while popup and options saves overlap', async () => {
    const initial = normalizeSettings({ siteRules: [{ host: 'course.example', enabled: false }] })
    await chromeSettingsStorage.write(initial)
    const editor = createSettingsStore(chromeSettingsStorage)
    const draft = createEditorState(await editor.get())
    const results = await Promise.all([
      applyPopupEdit({ kind: 'block', tabHost: 'later.example', shownHost: 'later.example' }),
      applyPopupEdit({ kind: 'block', tabHost: 'course.example', shownHost: 'course.example' }),
      editor.update(latest => applyEditorEdit(draft, { type: 'patch-settings', changes: { theme: 'dark' } }, latest)),
      editor.update(latest => applyEditorEdit(draft, {
        type: 'patch-site-rule', host: 'course.example', changes: { targetSpeed: 1.75 },
      }, latest)),
    ])
    const saved = await chromeSettingsStorage.read()
    expect(saved).toMatchObject({ theme: 'dark', siteRules: [
      { host: 'course.example', enabled: true, targetSpeed: 1.75 },
      { host: 'later.example', enabled: true },
    ] })
    expect(results[3]).toEqual(saved)
  })

  it('keeps a popup toggle when an unrelated in-flight edit completes, and honors a full replacement', async () => {
    const editor = createSettingsStore(chromeSettingsStorage)
    await editor.get()
    const edited = editor.update({ theme: 'dark' })
    await setShortcutsEnabled(false)
    await edited
    expect(await chromeSettingsStorage.read()).toMatchObject({ theme: 'dark', enabled: false })
    await editor.save(DEFAULT_SETTINGS)
    expect(await chromeSettingsStorage.read()).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps a first-install toggle tied to a payload after later edits retire the default snapshot', async () => {
    const source = createSettingsStore(chromeSettingsStorage)
    await source.get()
    await setShortcutsEnabled(false)
    await source.get()
    await source.update({ targetSpeed: 3.25 })
    const published = { ...items }
    items = { [enabledKey]: published[enabledKey] }
    await expect(chromeSettingsStorage.write(DEFAULT_SETTINGS)).rejects.toThrow('Waiting')
    await chrome.storage.sync.set(published)
    expect(await chromeSettingsStorage.read()).toMatchObject({ enabled: false, targetSpeed: 3.25 })
  })

  it('keeps the newer toggle dependency when an obsolete initial read finishes last', async () => {
    const saved = normalizeSettings({ targetSpeed: 3.25 })
    await chromeSettingsStorage.write(saved)
    const remote = { ...items }
    items = {}
    const editor = createSettingsStore(chromeSettingsStorage)
    await editor.get()
    const receive = vi.fn()
    const unsubscribe = editor.subscribe(receive)
    let finish!: (value: Items) => void
    vi.spyOn(chrome.storage.sync, 'get').mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const initial = editor.get()
    await chrome.storage.sync.set(remote)
    await vi.waitFor(() => expect(receive).toHaveBeenCalledWith(saved))
    finish({})
    expect(await initial).toEqual(saved)
    await setShortcutsEnabled(false)
    expect(items[enabledKey]).toEqual({ ...remote[STORAGE_KEY] as object, enabled: false })
    unsubscribe()
  })

  it('preserves a newer toggle when a full settings notification arrives late', async () => {
    const tab = createSettingsStore(chromeSettingsStorage)
    const receive = vi.fn()
    const unsubscribe = tab.subscribe(receive)
    await tab.get()
    let finish!: (items: Items) => void
    vi.spyOn(chrome.storage.sync, 'get').mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const snapshot = { [STORAGE_KEY]: { theme: 'dark', enabled: true } }
    await chrome.storage.sync.set(snapshot)
    await setShortcutsEnabled(false)
    finish(snapshot)
    await vi.waitFor(() => expect(receive.mock.lastCall?.[0]).toMatchObject({ theme: 'dark', enabled: false }))
    unsubscribe()
  })

  it('rolls back a failed edit without reverting a concurrent popup toggle', async () => {
    const editor = createSettingsStore(chromeSettingsStorage)
    const receive = vi.fn()
    const unsubscribe = editor.subscribe(receive)
    await editor.get()
    let fail!: (error: Error) => void
    vi.spyOn(chrome.storage.sync, 'set').mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
    const edit = editor.update({ theme: 'dark' })
    await vi.waitFor(() => expect(fail).toBeDefined())
    await setShortcutsEnabled(false)
    fail(new Error('write failed'))
    await expect(edit).rejects.toThrow('write failed')
    expect(receive.mock.lastCall?.[0]).toMatchObject({ theme: DEFAULT_SETTINGS.theme, enabled: false })
    unsubscribe()
  })

  it('keeps the upgrade snapshot and later edits isolated from writes by legacy releases', async () => {
    const legacy = { version: 8, targetSpeed: 1.5, preferredSpeeds: [{ id: 'preferred-speed:study', speed: 2.5 }] }
    items[LEGACY_STORAGE_KEY] = legacy
    await maintainSettingsStorage()
    const receive = vi.fn()
    const unsubscribe = chromeSettingsStorage.subscribe(receive)
    const oldWrite = { version: 7, targetSpeed: 2 }
    await chrome.storage.sync.set({ [LEGACY_STORAGE_KEY]: oldWrite })
    expect(await chromeSettingsStorage.read()).toEqual(legacy)
    expect(receive).not.toHaveBeenCalled()

    const updated = normalizeSettings({ ...legacy, targetSpeed: 1.75 })
    await chromeSettingsStorage.write(updated)
    await vi.waitFor(() => expect(receive).toHaveBeenCalledWith(updated))
    receive.mockClear()
    await chrome.storage.sync.set({ [LEGACY_STORAGE_KEY]: { ...oldWrite, enabled: false } })
    await maintainSettingsStorage()
    expect(await chromeSettingsStorage.read()).toEqual(updated)
    expect(receive).not.toHaveBeenCalled()
    unsubscribe()
  })

  it('reads the exact old-sync quota boundary and persists the expanded settings', async () => {
    const siteRules = Array.from({ length: 83 }, (_, i) => ({
      host: `site-${i}.example.test`, enabled: false, targetSpeed: null, showIndicator: null,
    }))
    const { preferredSpeeds: _speeds, ...base } = DEFAULT_SETTINGS
    const legacy = { ...base, version: 7, siteRules,
      bindings: Object.fromEntries(Object.entries(base.bindings).map(([id, keys]) => [id, keys[0]])) }
    const size = () => new Blob([LEGACY_STORAGE_KEY, JSON.stringify(legacy)]).size
    while (size() > 8186) siteRules.pop()
    let index = 0
    while (size() < 8186) {
      const rule = siteRules[index++ % siteRules.length]
      rule.host = 'a' + rule.host
    }
    await chrome.storage.sync.set({ [LEGACY_STORAGE_KEY]: legacy })
    await maintainSettingsStorage()
    const updated = normalizeSettings(await chromeSettingsStorage.read())
    expect(new Blob([STORAGE_KEY, JSON.stringify(updated)]).size).toBeGreaterThan(8192)
    await chromeSettingsStorage.write(updated)
    expect(await chromeSettingsStorage.read()).toEqual(updated)
    expect(items[LEGACY_STORAGE_KEY]).toEqual(legacy)
  })

  it('waits when the migration marker arrives before the new snapshot', async () => {
    items[LEGACY_STORAGE_KEY] = { targetSpeed: 2.25 }
    await maintainSettingsStorage()
    const receiver = { ...items, [LEGACY_STORAGE_KEY]: { targetSpeed: 3.75 } }
    const saved = normalizeSettings({ targetSpeed: 1.5, siteRules: ['course.example'] })
    await chromeSettingsStorage.write(saved)
    const published = { ...items }
    items = receiver
    const pending = vi.fn()
    const editor = createSettingsStore(chromeSettingsStorage)
    const unsubscribe = editor.subscribe(vi.fn(), pending)
    try {
      expect((await editor.get()).targetSpeed).toBe(2.25)
      await chrome.storage.sync.set({ vssUpgrade: published.vssUpgrade })
      await vi.waitFor(() => expect(pending).toHaveBeenLastCalledWith(true))
      await expect(editor.update({ theme: 'dark' })).rejects.toThrow('Waiting')
      const read = chromeSettingsStorage.read()
      await chrome.storage.sync.set(published)
      expect(await read).toEqual(saved)
      await vi.waitFor(() => expect(pending).toHaveBeenLastCalledWith(false))
    } finally { unsubscribe() }
  })

  const largeSettings = async (theme: 'light' | 'dark') => normalizeSettings({
    ...DEFAULT_SETTINGS, theme,
    siteRules: await Promise.all(Array.from({ length: 450 }, async (_, index) => {
      const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${theme}-${index}`))
      const label = Array.from(new Uint8Array(hash, 0, 16), byte => byte.toString(16).padStart(2, '0')).join('')
      return { host: `${label}.example`, enabled: false, targetSpeed: 1.75, showIndicator: true }
    })),
  })

  const fillSyncQuota = async () => {
    let remaining = 102400 - bytesUsed(items)
    for (let index = 0; remaining > 16; index++) {
      const key = `padding-${index}`
      const size = Math.min(8192, remaining)
      await chrome.storage.sync.set({ [key]: 'x'.repeat(size - key.length - 2) })
      remaining -= size
    }
  }

  it('can remove one rule from a full sync area without exposing defaults between writes', async () => {
    const original = await largeSettings('dark')
    await chromeSettingsStorage.write(original)
    await fillSyncQuota()
    const remove = chrome.storage.sync.remove.bind(chrome.storage.sync)
    let readDuringRetry: Promise<unknown> | undefined
    vi.spyOn(chrome.storage.sync, 'remove').mockImplementationOnce(async keys => {
      await remove(keys)
      readDuringRetry = chromeSettingsStorage.read()
      await vi.waitFor(() => expect(listeners.size).toBeGreaterThan(0))
    })
    const edited = { ...original, siteRules: original.siteRules.slice(1) }
    await chromeSettingsStorage.write(edited)
    expect(await readDuringRetry).toEqual(edited)
    expect(await chromeSettingsStorage.read()).toEqual(edited)
  })

  it('restores an interrupted near-quota replacement on startup', async () => {
    const original = await largeSettings('light')
    await chromeSettingsStorage.write(original)
    await fillSyncQuota()
    const remove = chrome.storage.sync.remove.bind(chrome.storage.sync)
    const set = vi.spyOn(chrome.storage.sync, 'set')
    vi.spyOn(chrome.storage.sync, 'remove').mockImplementationOnce(async keys => {
      await remove(keys)
      set.mockRejectedValue(new Error('storage unavailable'))
    })
    await expect(chromeSettingsStorage.write({ ...original, siteRules: original.siteRules.slice(1) }))
      .rejects.toThrow('storage unavailable')
    set.mockRestore()
    await maintainSettingsStorage()
    expect(await chromeSettingsStorage.read()).toEqual(original)
  })

  it('waits for every part in either delivery order and rejects edits while incomplete', async () => {
    const large = await largeSettings('dark')
    await chromeSettingsStorage.write(large)
    const stored = { ...items }
    const keys = Object.keys(stored).filter(isSnapshotPart)
    expect(keys.length).toBeGreaterThan(1)
    for (const first of [enabledKey, STORAGE_KEY, keys[0], keys.at(-1)!]) {
      items = { [first]: stored[first], [LEGACY_STORAGE_KEY]: DEFAULT_SETTINGS }
      const read = chromeSettingsStorage.read()
      const receive = vi.fn()
      const unsubscribe = chromeSettingsStorage.subscribe(receive)
      await vi.waitFor(() => expect(listeners.size).toBe(2))
      await expect(chromeSettingsStorage.write(DEFAULT_SETTINGS)).rejects.toThrow('Waiting')
      expect(receive).not.toHaveBeenCalled()
      await chrome.storage.sync.set(stored)
      expect(await read).toEqual(large)
      await vi.waitFor(() => expect(receive).toHaveBeenCalledWith(large))
      unsubscribe()
    }
    await chromeSettingsStorage.write(DEFAULT_SETTINGS)
    expect(await chromeSettingsStorage.read()).toEqual(DEFAULT_SETTINGS)
    expect(Object.keys(items).filter(isSnapshotPart)).toHaveLength(1)
  })

  it('converges offline writers in either arrival order and reclaims superseded parts', async () => {
    const first = await largeSettings('light')
    const second = await largeSettings('dark')
    await chromeSettingsStorage.write(first)
    const a = { ...items }
    items = {}
    await chromeSettingsStorage.write(second)
    const b = { ...items }
    const bWins = (b[STORAGE_KEY] as { snapshot: string }).snapshot > (a[STORAGE_KEY] as { snapshot: string }).snapshot
    const winner = bWins ? b : a
    const loser = bWins ? a : b
    for (const merged of [{ ...a, ...b }, { ...b, ...a }]) {
      items = merged
      expect(await chromeSettingsStorage.read()).toEqual(bWins ? second : first)
      await maintainSettingsStorage()
      // The independent toggle can point to an earlier base satisfied by the winner.
      const expected = { ...winner, [enabledKey]: merged[enabledKey] }
      expect(items).toEqual(expected)
      const lateKey = Object.keys(loser).find(isSnapshotPart)!
      await chrome.storage.sync.set({ [lateKey]: loser[lateKey] })
      await maintainSettingsStorage()
      expect(items).toEqual(expected)
    }
  })

  it('refreshes recovery under the lock and only replaces a still incomplete revision', async () => {
    const large = await largeSettings('dark')
    await chromeSettingsStorage.write(large)
    const stored = { ...items }
    const first = Object.keys(stored).find(isSnapshotPart)!
    const older = { ...DEFAULT_SETTINGS, targetSpeed: 1.25 }
    // Simulate a receiving device whose last complete copy was the migration.
    localItems = {}
    items = { [LEGACY_STORAGE_KEY]: older }
    await maintainSettingsStorage()
    items = { [first]: stored[first], [LEGACY_STORAGE_KEY]: { targetSpeed: 3.75 } }
    await recoverIncompleteSettings(normalizeSettings)
    expect(await chromeSettingsStorage.read()).toEqual(older)
    await chrome.storage.sync.set(stored)
    expect(await chromeSettingsStorage.read()).toEqual(older)
    items = { ...stored }
    await recoverIncompleteSettings(normalizeSettings)
    expect(items).toEqual(stored)
  })

  it('recovers the last complete new-version snapshot or defaults, never subsequent legacy edits', async () => {
    const saved = normalizeSettings({ targetSpeed: 3.25, siteRules: ['lecture.example'] })
    await chromeSettingsStorage.write(saved)
    const partial = { [STORAGE_KEY]: items[STORAGE_KEY], [LEGACY_STORAGE_KEY]: { targetSpeed: 1.75 } }
    items = { ...partial }
    await recoverIncompleteSettings(normalizeSettings)
    expect(await chromeSettingsStorage.read()).toEqual(saved)
    localItems = {}
    items = { ...partial }
    await recoverIncompleteSettings(normalizeSettings)
    expect(await chromeSettingsStorage.read()).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps a revision that completes while the recovery copy is being read', async () => {
    const incoming = normalizeSettings({ targetSpeed: 3.25 })
    await chromeSettingsStorage.write(incoming)
    const complete = { ...items }
    items = { [STORAGE_KEY]: complete[STORAGE_KEY] }
    vi.spyOn(chrome.storage.local, 'get').mockImplementationOnce(async () => {
      items = { ...complete }
      return {}
    })
    await recoverIncompleteSettings(normalizeSettings)
    expect(items).toEqual(complete)
    expect(await chromeSettingsStorage.read()).toEqual(incoming)
  })

  it('keeps settings from earlier unversioned heads for local recovery', async () => {
    items = { [STORAGE_KEY]: { targetSpeed: 1.75 } }
    await maintainSettingsStorage()
    items[STORAGE_KEY] = { targetSpeed: 2.75 }
    await maintainSettingsStorage()
    items = { [STORAGE_KEY]: { revision: 'old-format', parts: 2 }, [LEGACY_STORAGE_KEY]: { targetSpeed: 1.25 } }
    await recoverIncompleteSettings(normalizeSettings)
    expect(await chromeSettingsStorage.read()).toMatchObject({ targetSpeed: 2.75 })
  })

  it('blocks an enabled-first edit and resumes a mounted editor with the original rules', async () => {
    const saved = normalizeSettings({ targetSpeed: 3.25, siteRules: ['lecture.example'] })
    await chromeSettingsStorage.write(saved)
    await chromeSettingsStorage.read()
    await setShortcutsEnabled(false)
    const incoming = { ...items }
    items = {}
    const editor = createSettingsStore(chromeSettingsStorage)
    const pending = vi.fn()
    const receive = vi.fn()
    const unsubscribe = editor.subscribe(receive, pending)
    await editor.get()
    await chrome.storage.sync.set({ [enabledKey]: incoming[enabledKey] })
    await vi.waitFor(() => expect(pending).toHaveBeenLastCalledWith(true))
    await expect(editor.update({ locale: 'ja' })).rejects.toThrow('Waiting')
    await chrome.storage.sync.set(incoming)
    await vi.waitFor(() => expect(pending).toHaveBeenLastCalledWith(false))
    expect(receive.mock.lastCall?.[0]).toEqual({ ...saved, enabled: false })
    await editor.update({ locale: 'ja' })
    expect(await chromeSettingsStorage.read()).toEqual({ ...saved, enabled: false, locale: 'ja' })
    unsubscribe()
  })

  it('accepts the previous index format and waits when its parts arrive first', async () => {
    const large = await largeSettings('light')
    await chromeSettingsStorage.write(large)
    const entries = Object.entries(items).filter(([key]) => isSnapshotPart(key))
      .sort(([a], [b]) => Number(a.split('.').at(-1)) - Number(b.split('.').at(-1)))
    const head = { revision: 'previous-format', parts: entries.length }
    items = Object.fromEntries(entries.map(([, part], i) => [`${STORAGE_KEY}.part.${head.revision}.${i}`, part]))
    const read = chromeSettingsStorage.read()
    await vi.waitFor(() => expect(listeners.size).toBe(1))
    await chrome.storage.sync.set({ [STORAGE_KEY]: head })
    expect(await read).toEqual(large)
    await chromeSettingsStorage.write(DEFAULT_SETTINGS)
    expect(Object.keys(items).filter(isSnapshotPart)).toHaveLength(1)
    expect(Object.keys(items).some(key => key.startsWith(`${STORAGE_KEY}.part.`))).toBe(false)
    expect(await chromeSettingsStorage.read()).toEqual(DEFAULT_SETTINGS)
  })

  it('compresses and retries a raw item rejected by Chromium’s per-item quota', async () => {
    const set = vi.spyOn(chrome.storage.sync, 'set')
    set.mockRejectedValueOnce(new Error('Resource::kQuotaBytesPerItem quota exceeded'))
    await chromeSettingsStorage.write(DEFAULT_SETTINGS)
    expect(set).toHaveBeenCalledTimes(2)
    expect(typeof Object.values(items)[0]).toBe('string')
    expect(await chromeSettingsStorage.read()).toEqual(DEFAULT_SETTINGS)
  })

  it('preserves the last complete value when a write exceeds total quota', async () => {
    const original = await largeSettings('dark')
    await chromeSettingsStorage.write(original)
    await fillSyncQuota()
    const set = vi.spyOn(chrome.storage.sync, 'set')
    const remove = vi.spyOn(chrome.storage.sync, 'remove')
    const oversized = { ...original, siteRules: [...original.siteRules, ...(await largeSettings('light')).siteRules] }
    await expect(chromeSettingsStorage.write(oversized)).rejects.toThrow('QUOTA_BYTES')
    expect(set).toHaveBeenCalledTimes(1)
    expect(remove).not.toHaveBeenCalled()
    expect(await chromeSettingsStorage.read()).toEqual(original)
  })
})
