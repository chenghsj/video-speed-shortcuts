import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_SETTINGS } from '../shared/settings'
import { mediaBinding } from '../shared/media-keys'
import {
  createContentShortcutRuntime,
  type RuntimeInput,
  type RuntimeVideo,
} from './runtime'

const videoElement = {} as HTMLVideoElement
const video: RuntimeVideo = { element: videoElement, playbackRate: 1, paused: true }

const readyRuntime = () => {
  const runtime = createContentShortcutRuntime()
  runtime.dispatch({ type: 'settings-changed', settings: DEFAULT_SETTINGS, ready: true })
  return runtime
}

const keydown = (
  action: keyof typeof DEFAULT_SETTINGS.bindings,
  overrides: Partial<Extract<RuntimeInput, { type: 'keydown' }>> = {}
): Extract<RuntimeInput, { type: 'keydown' }> => ({
  type: 'keydown',
  binding: DEFAULT_SETTINGS.bindings[action][0],
  repeat: false,
  isTypingTarget: false,
  isSiteBlocked: false,
  resolveVideo: () => video,
  ...overrides,
})

describe('shortcut target resolution', () => {
  it('looks up a video only after a press is eligible and skips owned repeats', () => {
    const resolveVideo = vi.fn(() => video)
    const runtime = createContentShortcutRuntime()
    const press = keydown('speedUp', { resolveVideo })
    expect(runtime.dispatch(press)).toEqual([])
    runtime.dispatch({ type: 'settings-changed', settings: DEFAULT_SETTINGS, ready: true })
    for (const overrides of [
      { isTypingTarget: true }, { isSiteBlocked: true },
      { binding: { ...press.binding, code: 'KeyA', key: 'a' } },
    ]) {
      expect(runtime.dispatch({ ...press, ...overrides })).toEqual([])
    }
    runtime.dispatch({ type: 'settings-changed', settings: {
      ...DEFAULT_SETTINGS, shortcutEnabled: { ...DEFAULT_SETTINGS.shortcutEnabled, speedUp: false },
    } })
    expect(runtime.dispatch(press)).toEqual([])
    expect(resolveVideo).not.toHaveBeenCalled()

    const hold = keydown('holdSpeed', { resolveVideo })
    expect(runtime.dispatch(hold)[0]).toEqual({ type: 'intercept' })
    expect(resolveVideo).toHaveBeenCalledTimes(1)
    expect(runtime.dispatch({ ...hold, repeat: true })).toEqual([{ type: 'intercept' }])
    expect(resolveVideo).toHaveBeenCalledTimes(1)
  })
})

describe('content shortcut runtime', () => {
  it.each([true, false])('consumes overlapping hold shortcuts when the owner releases first: %s', ownerFirst => {
    const runtime = readyRuntime()
    const space = DEFAULT_SETTINGS.bindings.holdSpeed[0]
    const alternate = { ...space, key: 'k', code: 'KeyK' }
    runtime.dispatch({ type: 'settings-changed', settings: {
      ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, holdSpeed: [space, alternate] },
    } })
    runtime.dispatch(keydown('holdSpeed'))
    runtime.dispatch({ type: 'hold-delay-elapsed', holdId: 1 })
    const press = keydown('holdSpeed', { binding: alternate })
    expect(runtime.dispatch(press)).toEqual([{ type: 'intercept' }])
    const releaseOwner = () => expect(runtime.dispatch({ type: 'keyup', code: 'Space' })).toContainEqual(
      expect.objectContaining({ type: 'set-speed', speed: video.playbackRate }))
    if (ownerFirst) releaseOwner()
    expect(runtime.dispatch({ ...press, repeat: true })).toEqual([{ type: 'intercept' }])
    expect(runtime.dispatch({ type: 'keyup', code: 'KeyK' })).toEqual([{ type: 'intercept' }])
    if (!ownerFirst) releaseOwner()
    expect(runtime.dispatch(press)[1]).toMatchObject({ type: 'schedule-hold' })
  })

  it('honors directional Media Session playback without scheduling a keyboard hold', () => {
    const runtime = readyRuntime()
    const binding = mediaBinding('MediaPlayPause')
    runtime.dispatch({ type: 'settings-changed', settings: {
      ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, holdSpeed: [binding] },
    } })
    const press = keydown('holdSpeed', { binding })
    for (const action of ['pause', 'play'] as const) {
      expect(runtime.dispatch({ ...press, mediaAction: action })).toEqual([
        { type: 'intercept' }, { type: action, video, showIndicator: true },
      ])
    }
    expect(runtime.dispatch(press)[1]).toMatchObject({ type: 'schedule-hold' })
  })

  it.each(['MediaPlay', 'MediaPause', 'MediaStop'] as const)('honors a physical %s hold through release', code => {
    const runtime = readyRuntime()
    const binding = mediaBinding(code)
    runtime.dispatch({ type: 'settings-changed', settings: {
      ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, holdSpeed: [binding] },
    } })
    expect(runtime.dispatch(keydown('holdSpeed', { binding }))).toEqual([
      { type: 'intercept' }, { type: 'schedule-hold', holdId: 1, delayMs: DEFAULT_SETTINGS.holdDelayMs },
    ])
    expect(runtime.dispatch({ type: 'hold-delay-elapsed', holdId: 1 })).toContainEqual(
      expect.objectContaining({ type: 'set-speed', speed: DEFAULT_SETTINGS.holdSpeed })
    )
    const release = runtime.dispatch({ type: 'keyup', code })
    expect(release).toContainEqual(expect.objectContaining({ type: 'set-speed', speed: video.playbackRate }))
    expect(release).toContainEqual({ type: 'pause', video })

    runtime.dispatch(keydown('holdSpeed', { binding }))
    expect(runtime.dispatch({ type: 'keyup', code }).at(-1)).toEqual({
      type: code === 'MediaPlay' ? 'play' : 'pause', video, showIndicator: true,
    })
  })

  it('keeps keyboard handling inert until settings are ready', () => {
    const runtime = createContentShortcutRuntime()

    expect(runtime.dispatch(keydown('speedUp'))).toEqual([])
    expect(runtime.dispatch({ type: 'settings-changed', settings: DEFAULT_SETTINGS })).toEqual([
      { type: 'hide-indicator' },
    ])
    expect(runtime.dispatch(keydown('speedUp'))).toEqual([])
  })

  it('changes playback speed through effects instead of touching a video', () => {
    const runtime = readyRuntime()

    expect(runtime.dispatch(keydown('speedUp'))).toEqual([
      { type: 'intercept' },
      {
        type: 'set-speed',
        video,
        speed: 1.25,
        showIndicator: true,
        persistIndicator: false,
        updateDefaultPlaybackRate: true,
      },
    ])
  })

  it('does not intercept a disabled shortcut action', () => {
    const runtime = createContentShortcutRuntime()
    runtime.dispatch({
      type: 'settings-changed',
      settings: {
        ...DEFAULT_SETTINGS,
        shortcutEnabled: { ...DEFAULT_SETTINGS.shortcutEnabled, speedUp: false },
      },
      ready: true,
    })

    expect(runtime.dispatch(keydown('speedUp'))).toEqual([])
    expect(runtime.dispatch(keydown('speedDown'))[0]).toEqual({ type: 'intercept' })
  })

  it('sets the target speed even when it is already active', () => {
    const runtime = readyRuntime()

    expect(runtime.dispatch(keydown('toggleTargetSpeed'))).toEqual([
      { type: 'intercept' },
      {
        type: 'set-speed',
        video,
        speed: 2,
        showIndicator: true,
        persistIndicator: false,
        updateDefaultPlaybackRate: true,
      },
    ])

    const targetVideo = { ...video, playbackRate: 2 }
    expect(runtime.dispatch(keydown('toggleTargetSpeed', { resolveVideo: () => targetVideo }))).toEqual([
      { type: 'intercept' },
      {
        type: 'set-speed',
        video: targetVideo,
        speed: 2,
        showIndicator: true,
        persistIndicator: false,
        updateDefaultPlaybackRate: true,
      },
    ])
  })

  it('intercepts target-speed repeats without toggling again', () => {
    const runtime = readyRuntime()

    expect(runtime.dispatch(keydown('toggleTargetSpeed', { repeat: true }))).toEqual([
      { type: 'intercept' },
    ])
  })

  it('applies each enabled preferred speed directly and preserves it on hold release', () => {
    const runtime = readyRuntime()
    const first = { ...DEFAULT_SETTINGS.bindings.speedUp[0], code: 'KeyQ', key: 'Q' }
    const second = { ...first, code: 'KeyW', key: 'W' }
    const settings = {
      ...DEFAULT_SETTINGS,
      targetSpeed: 1.75,
      preferredSpeeds: [
        { id: 'preferred-speed:q' as const, speed: 3.5, enabled: true, bindings: [first] },
        { id: 'preferred-speed:w' as const, speed: 0.75, enabled: true, bindings: [second] },
      ],
    }
    runtime.dispatch({ type: 'settings-changed', settings })

    runtime.dispatch(keydown('holdSpeed'))
    runtime.dispatch({ type: 'hold-delay-elapsed', holdId: 1 })
    const press = keydown('toggleTargetSpeed', { binding: first })
    expect(runtime.dispatch({ ...press, isSiteBlocked: true })).toEqual([])
    expect(runtime.dispatch({ ...press, isTypingTarget: true })).toEqual([])
    expect(runtime.dispatch(press).at(-1)).toMatchObject({ speed: 3.5, updateDefaultPlaybackRate: true })
    expect(runtime.dispatch({ type: 'keyup', code: 'Space' })).toEqual([{ type: 'intercept' }])
    expect(runtime.dispatch({ ...press, repeat: true })).toEqual([{ type: 'intercept' }])
    expect(runtime.dispatch({ ...press, binding: second }).at(-1)).toMatchObject({ speed: 0.75 })
    expect(runtime.dispatch(keydown('toggleTargetSpeed')).at(-1)).toMatchObject({ speed: 1.75 })

    const disabled = { ...settings, preferredSpeeds: [{ ...settings.preferredSpeeds[0], enabled: false }] }
    runtime.dispatch({ type: 'settings-changed', settings: disabled })
    expect(runtime.dispatch(press)).toEqual([])
    expect(runtime.dispatch({ ...press, binding: second })).toEqual([])
  })

  it('lets a speed shortcut replace a pending hold interaction', () => {
    const runtime = readyRuntime()
    runtime.dispatch(keydown('holdSpeed'))

    expect(runtime.dispatch(keydown('toggleTargetSpeed'))).toEqual([
      { type: 'cancel-hold', holdId: 1 },
      { type: 'intercept' },
      {
        type: 'set-speed',
        video,
        speed: 2,
        showIndicator: true,
        persistIndicator: false,
        updateDefaultPlaybackRate: true,
      },
    ])
    expect(runtime.dispatch({ type: 'keyup', code: 'Space' })).toEqual([
      { type: 'intercept' },
    ])
    expect(runtime.dispatch({ type: 'keyup', code: 'Space' })).toEqual([])
  })

  it('restores an active hold before applying its replacement speed shortcut', () => {
    const runtime = readyRuntime()
    runtime.dispatch(keydown('holdSpeed'))
    runtime.dispatch({ type: 'hold-delay-elapsed', holdId: 1 })

    const heldVideo = { ...video, playbackRate: 2, paused: false }
    const restoredVideo = { ...video, playbackRate: 1, paused: true }
    expect(runtime.dispatch(keydown('speedUp', { resolveVideo: () => heldVideo }))).toEqual([
      { type: 'cancel-hold', holdId: 1 },
      {
        type: 'set-speed',
        video,
        speed: 1,
        showIndicator: false,
        persistIndicator: false,
        updateDefaultPlaybackRate: false,
      },
      { type: 'pause', video },
      { type: 'hide-indicator' },
      { type: 'intercept' },
      {
        type: 'set-speed',
        video: restoredVideo,
        speed: 1.25,
        showIndicator: true,
        persistIndicator: false,
        updateDefaultPlaybackRate: true,
      },
    ])
    expect(runtime.dispatch({ type: 'keyup', code: 'Space' })).toEqual([
      { type: 'intercept' },
    ])
  })

  it('applies a replacement speed shortcut to the current active video', () => {
    const runtime = readyRuntime()
    runtime.dispatch(keydown('holdSpeed'))
    runtime.dispatch({ type: 'hold-delay-elapsed', holdId: 1 })

    const activeVideo: RuntimeVideo = {
      element: {} as HTMLVideoElement,
      playbackRate: 1.5,
      paused: false,
    }
    expect(runtime.dispatch(keydown('speedUp', { resolveVideo: () => activeVideo }))).toEqual([
      { type: 'cancel-hold', holdId: 1 },
      {
        type: 'set-speed',
        video,
        speed: 1,
        showIndicator: false,
        persistIndicator: false,
        updateDefaultPlaybackRate: false,
      },
      { type: 'pause', video },
      { type: 'hide-indicator' },
      { type: 'intercept' },
      {
        type: 'set-speed',
        video: activeVideo,
        speed: 1.75,
        showIndicator: true,
        persistIndicator: false,
        updateDefaultPlaybackRate: true,
      },
    ])
  })

  it('intercepts repeated hold keydowns after a modifier changes', () => {
    const runtime = readyRuntime()
    runtime.dispatch(keydown('holdSpeed'))
    runtime.dispatch({ type: 'hold-delay-elapsed', holdId: 1 })

    expect(
      runtime.dispatch(
        keydown('holdSpeed', {
          binding: { ...DEFAULT_SETTINGS.bindings.holdSpeed[0], shift: true },
          repeat: true,
        })
      )
    ).toEqual([{ type: 'intercept' }])
  })

  it('models short press and long press as separate hold transitions', () => {
    const runtime = readyRuntime()

    expect(runtime.dispatch(keydown('holdSpeed'))).toEqual([
      { type: 'intercept' },
      { type: 'schedule-hold', holdId: 1, delayMs: 250 },
    ])
    expect(runtime.dispatch({ type: 'keyup', code: 'Space' })).toEqual([
      { type: 'intercept' },
      { type: 'cancel-hold', holdId: 1 },
      { type: 'toggle-playback', video, showIndicator: true },
    ])

    expect(runtime.dispatch(keydown('holdSpeed'))).toEqual([
      { type: 'intercept' },
      { type: 'schedule-hold', holdId: 2, delayMs: 250 },
    ])
    expect(runtime.dispatch({ type: 'hold-delay-elapsed', holdId: 2 })).toEqual([
      { type: 'play', video },
      {
        type: 'set-speed',
        video,
        speed: 2,
        showIndicator: true,
        persistIndicator: true,
        updateDefaultPlaybackRate: false,
      },
    ])
    expect(runtime.dispatch({ type: 'keyup', code: 'Space' })).toEqual([
      { type: 'intercept' },
      { type: 'cancel-hold', holdId: 2 },
      {
        type: 'set-speed',
        video,
        speed: 1,
        showIndicator: false,
        persistIndicator: false,
        updateDefaultPlaybackRate: false,
      },
      { type: 'pause', video },
      { type: 'hide-indicator' },
    ])
  })

  it('cancels stale hold timers when focus is lost', () => {
    const runtime = readyRuntime()
    runtime.dispatch(keydown('holdSpeed'))

    expect(runtime.dispatch({ type: 'focus-lost' })).toEqual([
      { type: 'cancel-hold', holdId: 1 },
    ])
    expect(runtime.dispatch({ type: 'hold-delay-elapsed', holdId: 1 })).toEqual([])
  })

  it('ignores typing targets, blocked sites, and disabled settings', () => {
    const runtime = readyRuntime()

    expect(runtime.dispatch(keydown('speedUp', { isTypingTarget: true }))).toEqual([])
    expect(runtime.dispatch(keydown('speedUp', { isSiteBlocked: true }))).toEqual([])

    runtime.dispatch(keydown('holdSpeed'))
    runtime.dispatch(keydown('speedUp'))
    const disabled = { ...DEFAULT_SETTINGS, enabled: false }
    runtime.dispatch({ type: 'settings-changed', settings: disabled })
    expect(runtime.dispatch(keydown('speedUp'))).toEqual([])
    expect(runtime.dispatch({ type: 'keyup', code: 'Space' })).toEqual([])
  })
})
