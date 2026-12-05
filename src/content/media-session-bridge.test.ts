/** @vitest-environment jsdom */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MEDIA_EVENTS } from '../shared/media-keys'
import { installMediaSessionBridge } from './media-session-bridge'

const setup = () => {
  vi.useFakeTimers()
  const target = Object.assign(new EventTarget(), {
    document, setTimeout: window.setTimeout.bind(window), clearTimeout: window.clearTimeout.bind(window),
  })
  const native = new Map<MediaSessionAction, MediaSessionActionHandler | null>()
  const session: Pick<MediaSession, 'setActionHandler'> = {
    setActionHandler: (action, handler) => { native.set(action, handler) },
  }
  installMediaSessionBridge(session, target)
  const run = vi.fn((event: Event) => event.preventDefault())
  target.addEventListener(MEDIA_EVENTS.action, run)
  return {
    session, native, run,
    configure: (detail: string) => target.dispatchEvent(new CustomEvent(MEDIA_EVENTS.configure, { detail })),
    key: (handled: boolean, code = 'MediaTrackNext') => {
      const event = new CustomEvent(MEDIA_EVENTS.keyboard, { detail: code, cancelable: true })
      if (handled) event.preventDefault()
      target.dispatchEvent(event)
    },
    next: () => native.get('nexttrack')?.({ action: 'nexttrack' }),
  }
}

afterEach(() => vi.useRealTimers())

describe('Media Session shortcut routing', () => {
  it('returns unmatched transport keys to the playing audio, then resumes that same element', () => {
    const bridge = setup()
    const video = document.createElement('video')
    const host = document.createElement('div')
    const audio = document.createElement('audio')
    host.attachShadow({ mode: 'open' }).append(audio)
    document.body.append(video, host)
    let paused = false
    Object.defineProperty(audio, 'paused', { get: () => paused })
    Object.defineProperty(video, 'readyState', { value: 4 })
    const pause = vi.spyOn(audio, 'pause').mockImplementation(() => { paused = true })
    const play = vi.spyOn(audio, 'play').mockResolvedValue(undefined)
    const videoPause = vi.spyOn(video, 'pause').mockImplementation(() => {})
    const videoPlay = vi.spyOn(video, 'play').mockResolvedValue(undefined)
    try {
      bridge.configure('play pause')
      for (const action of ['pause', 'play'] as const) {
        bridge.key(false, 'MediaPlayPause')
        bridge.native.get(action)?.({ action })
      }
      expect(pause).toHaveBeenCalledOnce()
      expect(play).toHaveBeenCalledOnce()
      expect(videoPause).not.toHaveBeenCalled()
      expect(videoPlay).not.toHaveBeenCalled()
    } finally {
      video.remove()
      host.remove()
    }
  })

  it('restores the latest site handler, including removal, and leaves other actions alone', () => {
    const bridge = setup()
    const first = vi.fn()
    const latest = vi.fn()
    bridge.session.setActionHandler('nexttrack', first)
    bridge.session.setActionHandler('seekto', first)
    bridge.configure('nexttrack')
    bridge.session.setActionHandler('nexttrack', latest)
    bridge.next()
    vi.advanceTimersByTime(121)
    expect(bridge.run).toHaveBeenCalledOnce()
    expect(latest).not.toHaveBeenCalled()
    bridge.configure('')
    expect(bridge.native.get('nexttrack')).toBe(latest)
    expect(bridge.native.get('seekto')).toBe(first)
    bridge.configure('nexttrack')
    bridge.session.setActionHandler('nexttrack', null)
    bridge.configure('')
    expect(bridge.native.get('nexttrack')).toBeNull()
  })

  it('pairs keyboard and system notifications in both orders and keeps separate presses', () => {
    const bridge = setup()
    bridge.configure('nexttrack')
    bridge.key(true)
    bridge.next()
    bridge.next()
    bridge.key(true)
    vi.advanceTimersByTime(150)
    expect(bridge.run).not.toHaveBeenCalled()
    bridge.next()
    bridge.next()
    vi.advanceTimersByTime(150)
    expect(bridge.run).toHaveBeenCalledTimes(2)
  })

  it('keeps a Play/Pause key paired with the playback direction that stayed enabled', () => {
    const bridge = setup()
    bridge.configure('play pause')
    bridge.key(true, 'MediaPlayPause')
    bridge.configure('pause')
    bridge.native.get('pause')?.({ action: 'pause' })
    vi.advanceTimersByTime(150)
    expect(bridge.run).not.toHaveBeenCalled()
  })

  it('returns unmatched combinations to the site and drops a pending disabled action', () => {
    const bridge = setup()
    const site = vi.fn()
    bridge.session.setActionHandler('nexttrack', site)
    bridge.configure('nexttrack')
    bridge.next()
    bridge.key(false)
    expect(site).toHaveBeenCalledExactlyOnceWith({ action: 'nexttrack' })
    bridge.next()
    bridge.configure('')
    vi.advanceTimersByTime(200)
    expect(bridge.run).not.toHaveBeenCalled()
    expect(site).toHaveBeenCalledTimes(1)
  })

  it('pairs modifier-only shortcuts with existing site controls and releases standalone requests', () => {
    const bridge = setup()
    bridge.configure('?nexttrack')
    expect(bridge.native.get('nexttrack')).toBeNull()
    const site = vi.fn()
    bridge.session.setActionHandler('nexttrack', site)
    bridge.key(true)
    bridge.next()
    bridge.next()
    vi.advanceTimersByTime(150)
    expect(site).toHaveBeenCalledExactlyOnceWith({ action: 'nexttrack' })
    expect(bridge.run).not.toHaveBeenCalled()
  })

  it('leaves native playback controls alone for modifier-only bindings without a site handler', () => {
    const bridge = setup()
    bridge.configure('?play ?pause')
    expect(bridge.native.get('play')).toBeNull()
    expect(bridge.native.get('pause')).toBeNull()

    const site = vi.fn()
    bridge.session.setActionHandler('pause', site)
    bridge.native.get('pause')?.({ action: 'pause' })
    vi.advanceTimersByTime(150)
    expect(site).toHaveBeenCalledExactlyOnceWith({ action: 'pause' })
    bridge.session.setActionHandler('pause', null)
    expect(bridge.native.get('pause')).toBeNull()
  })

  it('retains pending actions and keyboard pairs across unrelated configuration updates', () => {
    const bridge = setup()
    bridge.configure('nexttrack')
    bridge.next()
    bridge.configure('nexttrack')
    bridge.configure('play nexttrack')
    vi.advanceTimersByTime(150)
    expect(bridge.run).toHaveBeenCalledOnce()

    bridge.key(true)
    bridge.configure('nexttrack')
    bridge.next()
    vi.advanceTimersByTime(150)
    expect(bridge.run).toHaveBeenCalledOnce()

    bridge.key(true)
    bridge.configure('')
    bridge.configure('nexttrack')
    bridge.next()
    vi.advanceTimersByTime(150)
    expect(bridge.run).toHaveBeenCalledTimes(2)
  })
})
