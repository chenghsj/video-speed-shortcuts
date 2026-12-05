/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/settings'
import * as settings from '../shared/settings'
import * as bootstrap from './bootstrap'
import type { VideoSpeedSettings } from '../shared/types'

it('waits for the tab rule and retries a failed settings read without duplicating listeners', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('chrome', { runtime: { id: 'test', getManifest: () => ({ version: '0.4.0' }) } })
  const hostname = vi.spyOn(bootstrap, 'getTabHostname').mockRejectedValueOnce(new Error('no receiver')).mockResolvedValue('courses.example')
  let receive!: (value: VideoSpeedSettings) => void
  const subscribe = vi.spyOn(settings, 'subscribeSettings').mockImplementation(listener => { receive = listener; return () => {} })
  const saved = { ...DEFAULT_SETTINGS, showIndicator: false, targetSpeed: 3.25,
    siteRules: [{ host: 'courses.example', enabled: false, targetSpeed: 1.5, showIndicator: null }] }
  const read = vi.spyOn(settings, 'getSettings').mockRejectedValueOnce(new Error('storage unavailable')).mockImplementation(async () => {
    receive(saved)
    return saved
  })
  const player = document.body.appendChild(document.createElement('video'))
  const press = () => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Quote', key: '"', shiftKey: true, cancelable: true }))
  try {
    await import('./index')
    const scan = vi.spyOn(document, 'querySelectorAll')
    expect(press()).toBe(true)
    expect(scan).not.toHaveBeenCalled()
    expect(subscribe).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(250)
    expect(hostname).toHaveBeenCalledTimes(2)
    expect(read).toHaveBeenCalledTimes(1)
    expect(press()).toBe(true)
    await vi.advanceTimersByTimeAsync(250)
    expect(press()).toBe(false)
    expect(scan).toHaveBeenCalledWith('*')
    expect(player.playbackRate).toBe(1.5)
    expect(subscribe).toHaveBeenCalledTimes(1)
  } finally {
    player.remove()
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
