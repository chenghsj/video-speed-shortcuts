import { MEDIA_ACTION_KEYS, MEDIA_ACTIONS, MEDIA_EVENTS, isMediaAction, isMediaKey, keyCode, mediaBinding, type MediaAction } from '../shared/media-keys'
import { listShortcuts } from '../shared/shortcuts'
import type { KeyBinding, ShortcutId, VideoSpeedSettings } from '../shared/types'
import { isTypingFocused, shadowRootOf } from './typing-target'
import { findActiveVideoInRoots, findVideoRoots } from './video-target'

const containsVideoOrShadowRoot = (node: Node): boolean => {
  if (!(node instanceof Element)) return false
  if (node.localName === 'video' || node.shadowRoot) return true
  for (const child of node.querySelectorAll('*')) {
    if (child.localName === 'video' || child.shadowRoot) return true
  }
  return false
}

export const installMediaControls = (
  run: (binding: KeyBinding, action: MediaAction, findVideo: () => HTMLVideoElement | null) => boolean
) => {
  // A null binding can only be resolved by a keyboard event with modifiers.
  type Assignment = { id: ShortcutId; binding: KeyBinding }
  const bindings = new Map<MediaAction, Assignment | null>()
  let announced = ''
  let watchingRoots = false
  let video: HTMLVideoElement | null = null
  let mediaListeners: AbortController | undefined
  let focusRoots = new WeakSet<ShadowRoot>()

  const announceActions = (force = false) => {
    // Transitions between controls in one shadow tree do not reach document.
    // Follow the focused hosts, including roots attached after the video loaded.
    if (video && mediaListeners) {
      const focusedRoot = (element: Element | null) => element && shadowRootOf(element)
      let root = focusedRoot(document.activeElement)
      while (root) {
        if (!focusRoots.has(root)) {
          focusRoots.add(root)
          const options = { capture: true, signal: mediaListeners.signal }
          root.addEventListener('focusin', focusChanged, options)
          root.addEventListener('focusout', afterFocusOut, options)
        }
        root = focusedRoot(root.activeElement)
      }
    }
    const actions = video?.isConnected && video.readyState && !isTypingFocused()
      ? [...bindings].map(([action, binding]) => binding ? action : `?${action}`).join(' ')
      : ''
    if (!force && announced === actions) return
    announced = actions
    window.dispatchEvent(new CustomEvent(MEDIA_EVENTS.configure, { detail: actions }))
  }
  const focusChanged = () => announceActions()
  const afterFocusOut = () => queueMicrotask(focusChanged)
  const sync = (force = false) => {
    if (bindings.size && (!video?.isConnected || !video.readyState)) {
      const roots = findVideoRoots(document)
      video = findActiveVideoInRoots(roots, HTMLMediaElement.HAVE_METADATA)
      observer.disconnect()
      mediaListeners?.abort()
      mediaListeners = new AbortController()
      focusRoots = new WeakSet()
      const options = { capture: true, signal: mediaListeners.signal }
      for (const root of roots) {
        observer.observe(root, { childList: true, subtree: true })
        for (const name of ['loadedmetadata', 'loadeddata', 'playing', 'emptied']) {
          root.addEventListener(name, videoStateChanged, options)
        }
      }
    }
    const needsRoots = bindings.size > 0 && !video
    if (force || watchingRoots !== needsRoots) {
      watchingRoots = needsRoots
      window.dispatchEvent(new CustomEvent(MEDIA_EVENTS.watchRoots, { detail: needsRoots ? 'on' : 'off' }))
    }
    announceActions(force)
  }
  const videoStateChanged = (event: Event) => {
    if (event.target instanceof HTMLVideoElement) sync()
  }
  const observer = new MutationObserver(records => {
    if (video?.isConnected && video.readyState) return
    if (video && !video.isConnected) return sync()
    const playerAdded = records.some(record => Array.from(record.addedNodes).some(containsVideoOrShadowRoot))
    if (playerAdded) sync()
  })
  document.addEventListener('focusin', focusChanged, true)
  document.addEventListener('focusout', afterFocusOut, true)
  window.addEventListener('blur', afterFocusOut)
  window.addEventListener('focus', focusChanged)
  window.addEventListener(MEDIA_EVENTS.ready, () => sync(true))
  window.addEventListener(MEDIA_EVENTS.rootAdded, () => { if (watchingRoots) sync() })
  const findReadyVideo = () => findActiveVideoInRoots(findVideoRoots(document), HTMLMediaElement.HAVE_METADATA)
  window.addEventListener(MEDIA_EVENTS.action, event => {
    const action: unknown = (event as CustomEvent).detail
    if (!isMediaAction(action) || isTypingFocused()) return
    const assignment = bindings.get(action)
    if (!assignment) return
    if (run(assignment.binding, action, findReadyVideo)) event.preventDefault()
  })

  return {
    update(settings: VideoSpeedSettings, blocked: boolean) {
      const previous = new Map(bindings)
      bindings.clear()
      if (settings.enabled && !blocked) {
        const keys = new Set<string>()
        const plainKeys = new Map<string, Assignment>()
        for (const shortcut of listShortcuts(settings)) {
          if (!shortcut.enabled) continue
          for (const binding of shortcut.bindings) {
            const code = keyCode(binding)
            if (!isMediaKey(code)) continue
            keys.add(code)
            if (!binding.ctrl && !binding.alt && !binding.shift && !binding.meta) {
              plainKeys.set(code, { id: shortcut.id, binding: mediaBinding(code) })
            }
          }
        }
        for (const action of MEDIA_ACTIONS) {
          const codes = MEDIA_ACTION_KEYS[action]
          const assignment = codes.map(code => plainKeys.get(code)).find(entry => entry !== undefined)
          if (assignment) {
            bindings.set(action, assignment)
            const old = previous.get(action)
            if (old && (old.id !== assignment.id || old.binding.code !== assignment.binding.code)) {
              window.dispatchEvent(new CustomEvent(MEDIA_EVENTS.rebound, { detail: action }))
            }
          } else if (codes.some(code => keys.has(code))) {
            bindings.set(action, null)
          }
        }
      }
      if (!bindings.size) {
        observer.disconnect()
        mediaListeners?.abort()
        mediaListeners = undefined
        video = null
      }
      sync(true)
    },
    keyboard(binding: KeyBinding, handled: boolean) {
      if (!bindings.size || !isMediaKey(binding.code)) return
      const event = new CustomEvent(MEDIA_EVENTS.keyboard, { detail: binding.code, cancelable: true })
      if (handled) event.preventDefault()
      window.dispatchEvent(event)
    },
  }
}
