import { beforeEach, describe, expect, it, vi } from 'vitest'

describe('background content-script bootstrap', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.restoreAllMocks()
  })

  function setup() {
    let onInstalled: ((details: chrome.runtime.InstalledDetails) => void) | undefined
    const executeScript = vi.fn(async () => [])

    const items: Record<string, unknown> = {}
    const onMessage = vi.fn<typeof chrome.runtime.onMessage.addListener>()
    const getTab = vi.fn<(id: number) => Promise<Partial<chrome.tabs.Tab>>>()
    const listeners: Parameters<typeof chrome.storage.onChanged.addListener>[0][] = []
    vi.stubGlobal('chrome', {
      action: {
        setIcon: vi.fn(async () => undefined),
      },
      runtime: {
        getURL: (path: string) => 'chrome-extension://test/' + path,
        onMessage: { addListener: onMessage },
        onInstalled: {
          addListener: vi.fn((listener: (details: chrome.runtime.InstalledDetails) => void) => {
            onInstalled = listener
          }),
        },
        onStartup: { addListener: vi.fn() },
        getManifest: () => ({
          content_scripts: [{ js: ['bridge.js'], world: 'MAIN' }, { js: ['content.js'] }],
        }),
      },
      scripting: { executeScript },
      storage: {
        local: { get: async () => ({}), set: async () => {} },
        sync: {
          get: async () => ({ ...items }),
          remove: async (keys: string[]) => { keys.forEach(key => { delete items[key] }) },
          set: async (changes: Record<string, unknown>) => { Object.assign(items, changes) },
        },
        session: { set: vi.fn(async () => undefined) },
        onChanged: { addListener: (listener: typeof listeners[number]) => listeners.push(listener) },
      },
      tabs: {
        get: getTab,
        query: vi.fn(async () => [
          { id: 11, url: 'https://www.youtube.com/watch?v=1' },
          { id: 12, url: 'chrome://settings' },
          { url: 'https://example.com' },
        ]),
      },
    } as unknown as typeof chrome)

    return {
      items, executeScript, listeners, getTab,
      install: (details: chrome.runtime.InstalledDetails) => onInstalled?.(details),
      message: (request: unknown, sender: chrome.runtime.MessageSender, respond: (value: unknown) => void) =>
        onMessage.mock.calls[0][0](request, sender, respond),
    }
  }

  it('injects the content script into existing web tabs only on first install', async () => {
    const { install, items, executeScript, listeners } = setup()
    await import('./background')
    install({ reason: 'update', previousVersion: '0.1.0' })
    expect(executeScript).not.toHaveBeenCalled()

    // Sync may restore the old account after the installation event.
    const legacy = { version: 7, targetSpeed: 1.25 }
    items.videoSpeedSettings = legacy
    listeners.forEach(listener => listener({ videoSpeedSettings: { newValue: legacy } }, 'sync'))
    await vi.waitFor(() => expect(items.vssUpgrade).toEqual(legacy))
    items.videoSpeedSettings = { ...legacy, targetSpeed: 3 }
    listeners.forEach(listener => listener({ videoSpeedSettings: { newValue: items.videoSpeedSettings } }, 'sync'))

    install({ reason: 'install' })
    await vi.waitFor(() => expect(executeScript).toHaveBeenCalledTimes(1))

    expect(executeScript).toHaveBeenCalledWith({
      target: { tabId: 11, allFrames: true },
      files: ['content.js'],
    })
    expect(items.vssUpgrade).toEqual(legacy)
  })

  it('distinguishes a loading tab from one that has finished with host access withheld', async () => {
    const { message, getTab } = setup()
    await import('./background')
    const { GET_TAB_HOSTNAME } = await import('./content/bootstrap')
    const sender = { tab: { id: 7, status: 'loading' } } as chrome.runtime.MessageSender
    getTab.mockResolvedValueOnce({ status: 'loading' }).mockResolvedValueOnce({ status: 'complete' })
      .mockResolvedValueOnce({ url: 'https://courses.example/lecture' })
    for (const expected of [{ retry: true }, null, 'courses.example']) {
      const reply = vi.fn()
      expect(message(GET_TAB_HOSTNAME, sender, reply)).toBe(true)
      await Promise.resolve()
      expect(reply).toHaveBeenCalledExactlyOnceWith(expected)
    }
  })

  it('accepts settings edits from the extension popup and commits them in the background', async () => {
    const { message, items } = setup()
    await import('./background')
    const { POPUP_SETTINGS_EDIT } = await import('./popup/settings-message')
    const request = { type: POPUP_SETTINGS_EDIT, edit: { kind: 'settings', changes: { showIndicator: false } } }
    const reply = vi.fn()
    expect(message(request, { url: 'https://courses.example/popup.html' }, reply)).toBeUndefined()
    expect(items).toEqual({})
    expect(message(request, { url: chrome.runtime.getURL('popup.html') }, reply)).toBe(true)
    await vi.waitFor(() => expect(reply).toHaveBeenCalledExactlyOnceWith({ ok: true, undo: null }))
    expect(Object.values(items)).toContainEqual(expect.objectContaining({ showIndicator: false }))
  })
})
