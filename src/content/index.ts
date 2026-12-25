import { bindingFromEvent } from '../shared/keys'
import { keyCode } from '../shared/media-keys'
import { DEFAULT_SETTINGS, getSettings, subscribeSettings } from '../shared/settings'
import { resolveSitePreferences } from '../shared/site-matching'
import type { VideoSpeedSettings } from '../shared/types'
import { claimContentScriptInitialization, getTabHostname, retryContentInitialization } from './bootstrap'
import { hideIndicator, showIndicator, showPlaybackHint } from './indicator'
import { installMediaControls } from './media-controls'
import {
  createContentShortcutRuntime,
  type RuntimeEffect,
  type RuntimeInput,
  type RuntimeVideo,
} from './runtime'
import { findActiveVideo } from './video-target'
import { isActivationTarget, isTypingTarget } from './typing-target'

const runtime = createContentShortcutRuntime()
const holdTimers = new Map<number, number>()
const inputListeners = new AbortController()
// After a click, Space still controls the player. After Tab, it operates the focused control.
let navigatingByKeyboard = false

const toRuntimeVideo = (video: HTMLVideoElement | null): RuntimeVideo | null =>
  video
    ? {
        element: video,
        playbackRate: video.playbackRate,
        paused: video.paused,
      }
    : null

const intercept = (event: KeyboardEvent): void => {
  event.preventDefault()
  event.stopPropagation()
  event.stopImmediatePropagation()
}

const videoFromEffect = (effect: { video: RuntimeVideo }): HTMLVideoElement =>
  effect.video.element

const applyEffects = (effects: RuntimeEffect[], event?: KeyboardEvent): void => {
  for (const effect of effects) {
    switch (effect.type) {
      case 'intercept':
        if (event) intercept(event)
        break
      case 'schedule-hold': {
        const timer = window.setTimeout(() => {
          holdTimers.delete(effect.holdId)
          if (!extensionIsActive()) return
          applyEffects(runtime.dispatch({ type: 'hold-delay-elapsed', holdId: effect.holdId }))
        }, effect.delayMs)
        holdTimers.set(effect.holdId, timer)
        break
      }
      case 'cancel-hold': {
        const timer = holdTimers.get(effect.holdId)
        if (timer !== undefined) window.clearTimeout(timer)
        holdTimers.delete(effect.holdId)
        break
      }
      case 'play':
        void videoFromEffect(effect).play().catch(() => undefined)
        if (effect.showIndicator) showPlaybackHint('play', effect.video.element.ownerDocument, effect.video.element)
        break
      case 'pause':
        videoFromEffect(effect).pause()
        if (effect.showIndicator) showPlaybackHint('pause', effect.video.element.ownerDocument, effect.video.element)
        break
      case 'toggle-playback': {
        const video = videoFromEffect(effect)
        const willPlay = video.paused
        if (willPlay) void video.play().catch(() => undefined)
        else video.pause()
        if (effect.showIndicator) {
          showPlaybackHint(willPlay ? 'play' : 'pause', video.ownerDocument, video)
        }
        break
      }
      case 'set-speed': {
        const video = videoFromEffect(effect)
        video.playbackRate = effect.speed
        if (effect.updateDefaultPlaybackRate) video.defaultPlaybackRate = effect.speed
        if (effect.showIndicator) {
          showIndicator(
            `${effect.speed.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')}×`,
            video.ownerDocument,
            video,
            { persist: effect.persistIndicator }
          )
        }
        break
      }
      case 'hide-indicator':
        hideIndicator()
        break
    }
  }
}

const settingsReadyInput = (settings: VideoSpeedSettings): RuntimeInput => ({
  type: 'settings-changed',
  settings,
  ready: true,
})

// Chromium can leave this document's listeners running after the extension is disabled or reloaded.
function extensionIsActive(): boolean {
  if (chrome.runtime?.id) return true
  if (!inputListeners.signal.aborted) {
    inputListeners.abort()
    applyEffects(runtime.dispatch({ type: 'focus-lost' }))
    mediaControls?.update(currentSettings, true)
  }
  return false
}

const handleKeydown = (event: KeyboardEvent): void => {
  if (!extensionIsActive()) return
  if (event.code === 'Tab') navigatingByKeyboard = true
  const binding = bindingFromEvent(event)
  const input: RuntimeInput = {
    type: 'keydown',
    binding,
    repeat: event.repeat,
    isTypingTarget: isTypingTarget(event) || (navigatingByKeyboard && isActivationTarget(event)),
    isSiteBlocked: currentSiteBlocked,
    resolveVideo: () => toRuntimeVideo(findActiveVideo(document, !event.repeat)),
  }
  const effects = runtime.dispatch(input)
  applyEffects(effects, event)
  if (!event.repeat) mediaControls?.keyboard(binding, effects.some(effect => effect.type === 'intercept'))
}

const handleKeyup = (event: KeyboardEvent): void => {
  if (!extensionIsActive()) return
  applyEffects(runtime.dispatch({ type: 'keyup', code: keyCode(event) }), event)
}

let currentSettings: VideoSpeedSettings = DEFAULT_SETTINGS
let currentSiteBlocked = false
let mediaControls: ReturnType<typeof installMediaControls> | undefined

const applySettings = (nextSettings: VideoSpeedSettings, tabHostname: string): void => {
  const { blocked, ...preferences } = resolveSitePreferences(location.hostname, nextSettings.siteRules, nextSettings, tabHostname)
  currentSiteBlocked = blocked
  currentSettings = { ...nextSettings, ...preferences }
  applyEffects(runtime.dispatch(settingsReadyInput(currentSettings)))
  mediaControls?.update(currentSettings, currentSiteBlocked)
}

if (claimContentScriptInitialization(globalThis, chrome.runtime.getManifest().version)) {
  if (typeof navigator.mediaSession?.setActionHandler === 'function') {
    mediaControls = installMediaControls((binding, mediaAction, findVideo) => {
      if (!extensionIsActive()) return false
      const effects = runtime.dispatch({
        type: 'keydown', binding, mediaAction, repeat: false, isTypingTarget: false,
        isSiteBlocked: currentSiteBlocked, resolveVideo: () => toRuntimeVideo(findVideo()),
      })
      applyEffects(effects)
      return effects.some(effect => effect.type === 'intercept')
    })
  }
  // Wait for both the tab rule and the saved settings before handling the first key.
  void retryContentInitialization(getTabHostname, extensionIsActive).then(tabHostname => {
    if (tabHostname === undefined || !extensionIsActive()) return
    subscribeSettings(settings => applySettings(settings, tabHostname))
    return retryContentInitialization(getSettings, extensionIsActive)
  })

  const { signal } = inputListeners
  window.addEventListener('keydown', handleKeydown, { capture: true, signal })
  window.addEventListener('keyup', handleKeyup, { capture: true, signal })
  window.addEventListener('pointerdown', () => { navigatingByKeyboard = false }, { capture: true, signal })
  window.addEventListener('blur', () => applyEffects(runtime.dispatch({ type: 'focus-lost' })), { signal })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) applyEffects(runtime.dispatch({ type: 'focus-lost' }))
  }, { signal })
}
