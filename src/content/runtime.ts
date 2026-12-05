import { DEFAULT_SETTINGS } from '../shared/settings'
import type { MediaAction } from '../shared/media-keys'
import { findBoundShortcut, type Shortcut } from '../shared/shortcuts'
import { resolveNextSpeed } from '../shared/speed'
import type { KeyBinding, VideoSpeedSettings } from '../shared/types'

export type RuntimeVideo = {
  element: HTMLVideoElement
  playbackRate: number
  paused: boolean
}

export type RuntimeInput =
  | {
      type: 'keydown'
      mediaAction?: MediaAction
      binding: KeyBinding
      repeat: boolean
      isTypingTarget: boolean
      isSiteBlocked: boolean
      resolveVideo: () => RuntimeVideo | null
    }
  | { type: 'keyup'; code: string }
  | { type: 'hold-delay-elapsed'; holdId: number }
  | { type: 'focus-lost' }
  | { type: 'settings-changed'; settings: VideoSpeedSettings; ready?: boolean }

export type RuntimeEffect =
  | { type: 'intercept' }
  | { type: 'schedule-hold'; holdId: number; delayMs: number }
  | { type: 'cancel-hold'; holdId: number }
  | { type: 'play'; video: RuntimeVideo; showIndicator?: boolean }
  | { type: 'pause'; video: RuntimeVideo; showIndicator?: boolean }
  | { type: 'toggle-playback'; video: RuntimeVideo; showIndicator: boolean }
  | {
      type: 'set-speed'
      video: RuntimeVideo
      speed: number
      showIndicator: boolean
      persistIndicator: boolean
      updateDefaultPlaybackRate: boolean
    }
  | { type: 'hide-indicator' }

type HoldState = {
  id: number
  video: RuntimeVideo
  bindingCode: string
  originalSpeed: number
  wasPaused: boolean
  active: boolean
}

export type ContentShortcutRuntime = {
  dispatch: (input: RuntimeInput) => RuntimeEffect[]
}

const setSpeedEffect = (
  settings: VideoSpeedSettings,
  video: RuntimeVideo,
  speed: number,
  options: { indicate?: boolean; persistIndicator?: boolean; updateDefaultPlaybackRate?: boolean } = {}
): RuntimeEffect => ({
  type: 'set-speed',
  video,
  speed,
  showIndicator: options.indicate !== false && settings.showIndicator,
  persistIndicator: options.persistIndicator ?? false,
  updateDefaultPlaybackRate: options.updateDefaultPlaybackRate ?? false,
})

export const createContentShortcutRuntime = (
  initialSettings: VideoSpeedSettings = DEFAULT_SETTINGS
): ContentShortcutRuntime => {
  let settings = initialSettings
  let settingsReady = false
  let holdState: HoldState | null = null
  const consumedHoldKeys = new Set<string>()
  let nextHoldId = 1

  const restoreActiveHold = (current: HoldState): RuntimeEffect[] => {
    const effects: RuntimeEffect[] = [
      setSpeedEffect(settings, current.video, current.originalSpeed, { indicate: false }),
    ]
    if (current.wasPaused) effects.push({ type: 'pause', video: current.video })
    effects.push({ type: 'hide-indicator' })
    return effects
  }

  const restoreHold = (): RuntimeEffect[] => {
    const current = holdState
    holdState = null
    if (!current) return []

    const effects: RuntimeEffect[] = [{ type: 'cancel-hold', holdId: current.id }]
    if (!current.active) return effects

    effects.push(...restoreActiveHold(current))
    return effects
  }

  const beginHold = (video: RuntimeVideo, bindingCode: string): RuntimeEffect[] => {
    const holdId = nextHoldId++
    holdState = {
      id: holdId,
      video,
      bindingCode,
      originalSpeed:
        Number.isFinite(video.playbackRate) && video.playbackRate > 0 ? video.playbackRate : 1,
      wasPaused: video.paused,
      active: false,
    }

    return [
      { type: 'intercept' },
      { type: 'schedule-hold', holdId, delayMs: settings.holdDelayMs },
    ]
  }

  const completeHold = (code: string): RuntimeEffect[] => {
    const current = holdState
    if (!current || current.bindingCode !== code) {
      return consumedHoldKeys.delete(code) ? [{ type: 'intercept' }] : []
    }

    holdState = null
    const effects: RuntimeEffect[] = [
      { type: 'intercept' },
      { type: 'cancel-hold', holdId: current.id },
    ]

    if (!current.active) {
      // Dedicated transport keys keep their direction on a short press.
      const playback = code === 'MediaPlay' ? 'play'
        : code === 'MediaPause' || code === 'MediaStop' ? 'pause' : 'toggle-playback'
      effects.push({
        type: playback,
        video: current.video,
        showIndicator: settings.showIndicator,
      })
      return effects
    }

    effects.push(...restoreActiveHold(current))
    return effects
  }

  const activateHold = (holdId: number): RuntimeEffect[] => {
    const current = holdState
    if (!current || current.id !== holdId || current.active) return []

    current.active = true
    const effects: RuntimeEffect[] = []
    if (current.video.paused) effects.push({ type: 'play', video: current.video })
    effects.push(
      setSpeedEffect(settings, current.video, settings.holdSpeed, { persistIndicator: true })
    )
    return effects
  }

  const applyShortcut = (
    shortcut: Shortcut, input: Extract<RuntimeInput, { type: 'keydown' }>, video: RuntimeVideo
  ): RuntimeEffect[] => {
    if (shortcut.id === 'holdSpeed') {
      const direction = input.mediaAction
      if (!direction) return beginHold(video, input.binding.code)
      if (input.repeat) return [{ type: 'intercept' }]
      const playback = direction === 'play' ? 'play'
        : direction === 'pause' || direction === 'stop' ? 'pause' : 'toggle-playback'
      return [{ type: 'intercept' }, { type: playback, video, showIndicator: settings.showIndicator }]
    }

    if (shortcut.id === 'speedUp') {
      return [
        { type: 'intercept' },
        setSpeedEffect(settings, video, resolveNextSpeed(video.playbackRate, 1, settings), {
          updateDefaultPlaybackRate: true,
        }),
      ]
    }

    if (shortcut.id === 'speedDown') {
      return [
        { type: 'intercept' },
        setSpeedEffect(settings, video, resolveNextSpeed(video.playbackRate, -1, settings), {
          updateDefaultPlaybackRate: true,
        }),
      ]
    }

    if (shortcut.id === 'speedReset') {
      return [
        { type: 'intercept' },
        setSpeedEffect(settings, video, 1, { updateDefaultPlaybackRate: true }),
      ]
    }

    if (shortcut.speed !== undefined) {
      if (input.repeat) return [{ type: 'intercept' }]
      return [
        { type: 'intercept' },
        setSpeedEffect(settings, video, shortcut.speed, { updateDefaultPlaybackRate: true }),
      ]
    }

    return []
  }

  const handleKeydown = (
    input: Extract<RuntimeInput, { type: 'keydown' }>
  ): RuntimeEffect[] => {
    if (
      !settingsReady ||
      !settings.enabled ||
      input.isSiteBlocked ||
      input.isTypingTarget
    ) {
      return []
    }

    // Media Session must yield to the site's handler if there is no ready player.
    // Physical key repeats already owned by a hold need no target lookup.
    const ownedKey = holdState?.bindingCode === input.binding.code || consumedHoldKeys.has(input.binding.code)
    if (ownedKey) {
      return !input.mediaAction || input.resolveVideo() ? [{ type: 'intercept' }] : []
    }

    const shortcut = findBoundShortcut(settings, input.binding)
    if (!shortcut) return []
    const mediaVideo = input.mediaAction ? input.resolveVideo() : null
    if (input.mediaAction && !mediaVideo) return []

    if (holdState && shortcut.id === 'holdSpeed') {
      if (!input.mediaAction) consumedHoldKeys.add(input.binding.code)
      return [{ type: 'intercept' }]
    }
    if (input.repeat && shortcut.id === 'holdSpeed' && !input.mediaAction) return []

    const previousHold = holdState
    const effects: RuntimeEffect[] = []
    if (previousHold) {
      consumedHoldKeys.add(previousHold.bindingCode)
      effects.push(...restoreHold())
    }
    if (input.repeat && shortcut.id === 'speedReset') return effects
    let video = mediaVideo ?? input.resolveVideo()
    if (!video) return effects
    if (previousHold && video.element === previousHold.video.element) {
      video = { ...video, playbackRate: previousHold.originalSpeed, paused: previousHold.wasPaused }
    }
    return [...effects, ...applyShortcut(shortcut, input, video)]
  }

  const dispatch = (input: RuntimeInput): RuntimeEffect[] => {
    switch (input.type) {
      case 'keydown':
        return handleKeydown(input)
      case 'keyup':
        return completeHold(input.code)
      case 'hold-delay-elapsed':
        return activateHold(input.holdId)
      case 'focus-lost': {
        const effects = restoreHold()
        consumedHoldKeys.clear()
        return effects
      }
      case 'settings-changed': {
        const effects = [...restoreHold(), { type: 'hide-indicator' } as RuntimeEffect]
        settings = input.settings
        if (!settings.enabled) consumedHoldKeys.clear()
        if (input.ready) settingsReady = true
        return effects
      }
    }
  }

  return { dispatch }
}
