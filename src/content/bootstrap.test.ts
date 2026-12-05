import { describe, expect, it, vi } from 'vitest'
import { claimContentScriptInitialization, getTabHostname, retryContentInitialization } from './bootstrap'

describe('content-script bootstrap', () => {
  it('allows only one initialization per frame global', () => {
    const frameGlobal = {} as typeof globalThis

    expect(claimContentScriptInitialization(frameGlobal, '0.4.0')).toBe(true)
    expect(claimContentScriptInitialization(frameGlobal, '0.4.0')).toBe(false)
  })

  it('uses the player hostname when the tab URL is withheld and retries transient failures', async () => {
    vi.stubGlobal('window', { location: { hostname: 'player.example' }, top: { get location() { throw new Error('cross-origin frame') } } })
    const sendMessage = vi.fn().mockResolvedValueOnce(null).mockResolvedValueOnce({ retry: true })
      .mockRejectedValueOnce(new Error('background unavailable')).mockResolvedValueOnce('courses.example').mockResolvedValueOnce('')
    vi.stubGlobal('chrome', { runtime: { sendMessage } })
    try {
      await expect(getTabHostname()).resolves.toBe('player.example')
      await expect(getTabHostname()).rejects.toThrow('Tab hostname unavailable')
      await expect(getTabHostname()).rejects.toThrow('background unavailable')
      await expect(getTabHostname()).resolves.toBe('courses.example')
      await expect(getTabHostname()).resolves.toBe('')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('uses the top ancestor for nested cross-origin players', async () => {
    const sendMessage = vi.fn()
    vi.stubGlobal('chrome', { runtime: { sendMessage } })
    vi.stubGlobal('window', {
      location: { ancestorOrigins: ['https://wrapper.example', 'https://courses.example:8443'] },
      top: { get location() { throw new Error('cross-origin frame') } },
    })
    try {
      expect(await getTabHostname()).toBe('courses.example')
      expect(sendMessage).not.toHaveBeenCalled()
    } finally { vi.unstubAllGlobals() }
  })

  it('retries transient startup failures and stops if the extension is unloaded', async () => {
    vi.useFakeTimers()
    try {
      const load = vi.fn().mockRejectedValueOnce(new Error('worker unavailable')).mockResolvedValue('courses.example')
      const result = retryContentInitialization(load, () => true)
      await vi.advanceTimersByTimeAsync(250)
      expect(await result).toBe('courses.example')
      expect(load).toHaveBeenCalledTimes(2)

      let active = true
      const read = vi.fn().mockRejectedValue(new Error('storage unavailable'))
      const cancelled = retryContentInitialization(read, () => active)
      await vi.advanceTimersByTimeAsync(0)
      active = false
      await vi.runAllTimersAsync()
      expect(await cancelled).toBeUndefined()
      expect(read).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })
})
