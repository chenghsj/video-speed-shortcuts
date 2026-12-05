import { MEDIA_ACTION_KEYS, MEDIA_ACTIONS, MEDIA_EVENTS, isMediaAction, isMediaKey, type MediaAction, type MediaKey } from '../shared/media-keys'
import { findActiveVideoInRoots, findVideoRoots } from './video-target'

// OS controls and DOM keys have no shared event ID. Match one notification
// from each source, leaving two consecutive presses from the same source alone.
const PAIR_WINDOW_MS = 120
const acceptsKey = (action: MediaAction, key: MediaKey) =>
  MEDIA_ACTION_KEYS[action].some(candidate => candidate === key)

type BridgeWindow = EventTarget & Pick<Window, 'setTimeout' | 'clearTimeout' | 'document'>

export const installMediaSessionBridge = (session: Pick<MediaSession, 'setActionHandler'>, target: BridgeWindow) => {
  const nativeSet = session.setActionHandler.bind(session)
  const siteHandlers = new Map<MediaAction, MediaSessionActionHandler | null>()
  const active = new Set<MediaAction>()
  const keyboardOnly = new Set<MediaAction>()
  let keys: { actions: Set<MediaAction>; handled: boolean; time: number }[] = []
  const pending = new Set<{ action: MediaAction; time: number; timer: number; finish: (handled?: boolean) => void }>()
  let lastMedia: WeakRef<HTMLMediaElement> | undefined

  const rememberPlayback = (event: Event) => {
    if (event.target instanceof HTMLMediaElement) lastMedia = new WeakRef(event.target)
  }

  const release = (action: MediaAction, details: MediaSessionActionDetails) => {
    const handler = siteHandlers.get(action)
    if (handler) return handler(details)
    // An overridden browser play/pause action has no callable default handler.
    if (action !== 'play' && action !== 'pause') return
    const roots = findVideoRoots(target.document)
    const media = roots.flatMap(root => Array.from(root.querySelectorAll<HTMLMediaElement>('audio, video')))
    const last = lastMedia?.deref()
    const recent = last && media.includes(last) ? last : undefined
    const playing = (element: HTMLMediaElement) => !element.paused && !element.ended
    const current = recent && playing(recent) ? recent : media.find(playing)
    if (current) {
      lastMedia = new WeakRef(current)
      if (action === 'pause') current.pause()
    } else if (action === 'play') {
      const resume = recent ?? media.find(element => element.played.length > 0)
        ?? findActiveVideoInRoots(roots, HTMLMediaElement.HAVE_METADATA) ?? media.find(element => element.readyState > 0)
      if (resume) void resume.play().catch(() => undefined)
    }
  }

  const route = (action: MediaAction, details: MediaSessionActionDetails) => {
    const now = performance.now()
    keys = keys.filter(entry => now - entry.time <= PAIR_WINDOW_MS)
    const index = keys.findIndex(entry => entry.actions.has(action))
    if (index >= 0) {
      if (!keys.splice(index, 1)[0].handled) release(action, details)
      return
    }
    // Give a delivered keyboard event (including its exact modifiers) priority.
    const request = {
      action,
      time: now,
      timer: 0,
      finish(handled?: boolean) {
        if (!pending.delete(request)) return
        target.clearTimeout(request.timer)
        if (handled === undefined) {
          handled = active.has(action) &&
            !target.dispatchEvent(new CustomEvent(MEDIA_EVENTS.action, { detail: action, cancelable: true }))
        }
        if (!handled) release(action, details)
      },
    }
    pending.add(request)
    request.timer = target.setTimeout(() => request.finish(), PAIR_WINDOW_MS)
  }

  const shouldObserve = (action: MediaAction, handler: MediaSessionActionHandler | null) =>
    active.has(action) || (keyboardOnly.has(action) && Boolean(handler))

  const register = (action: MediaAction, handler: MediaSessionActionHandler | null) => {
    nativeSet(action, shouldObserve(action, handler) ? details => route(action, details) : handler)
  }

  // There is no API to read an existing handler. Capture site registrations
  // from document_start, including changes made while a shortcut is enabled.
  const wrapped: MediaSession['setActionHandler'] = (action, handler) => {
    if (!isMediaAction(action)) return nativeSet(action, handler)
    if (handler != null && typeof handler !== 'function') return nativeSet(action, handler)
    register(action, handler)
    siteHandlers.set(action, handler)
  }
  try { session.setActionHandler = wrapped } catch { return }
  target.document.addEventListener('play', rememberPlayback, true)
  target.document.addEventListener('pause', rememberPlayback, true)

  // A connected host can acquire a shadow tree without mutating the observed document.
  // Only watch attachShadow while the isolated world is looking for a playable video.
  let stopWatchingRoots: (() => void) | undefined
  target.addEventListener(MEDIA_EVENTS.watchRoots, event => {
    const mode: unknown = (event as CustomEvent).detail
    if (mode === 'off') {
      stopWatchingRoots?.()
      stopWatchingRoots = undefined
    }
    if (mode !== 'on' || stopWatchingRoots) return
    const original = Element.prototype.attachShadow
    let watching = true
    let scheduled = false
    const attach: typeof original = function (this: Element, init) {
      const root = original.call(this, init)
      if (watching && !scheduled && root.mode === 'open' && this.isConnected) {
        scheduled = true
        queueMicrotask(() => {
          scheduled = false
          if (watching) target.dispatchEvent(new Event(MEDIA_EVENTS.rootAdded))
        })
      }
      return root
    }
    try { Element.prototype.attachShadow = attach } catch { return }
    stopWatchingRoots = () => {
      watching = false
      if (Element.prototype.attachShadow === attach) {
        try { Element.prototype.attachShadow = original } catch { /* The site froze its prototype. */ }
      }
    }
  })

  target.addEventListener(MEDIA_EVENTS.keyboard, event => {
    const detail: unknown = (event as CustomEvent).detail
    if (typeof detail !== 'string' || !isMediaKey(detail)) return
    const actions = MEDIA_ACTIONS.filter(action =>
      shouldObserve(action, siteHandlers.get(action) ?? null) && acceptsKey(action, detail))
    if (!actions.length) return
    const now = performance.now()
    const request = [...pending].find(item => now - item.time <= PAIR_WINDOW_MS && acceptsKey(item.action, detail))
    if (request) request.finish(event.defaultPrevented)
    else {
      keys = keys.filter(entry => now - entry.time <= PAIR_WINDOW_MS)
      keys.push({ actions: new Set(actions), handled: event.defaultPrevented, time: now })
    }
  })

  const cancelPairs = (action: MediaAction) => {
    for (const key of keys) key.actions.delete(action)
    for (const request of pending) {
      if (request.action !== action) continue
      target.clearTimeout(request.timer)
      pending.delete(request)
    }
  }
  target.addEventListener(MEDIA_EVENTS.rebound, event => {
    const action: unknown = (event as CustomEvent).detail
    if (isMediaAction(action)) cancelPairs(action)
  })
  target.addEventListener(MEDIA_EVENTS.configure, event => {
    const detail: unknown = (event as CustomEvent).detail
    if (typeof detail !== 'string') return
    const requested = detail ? detail.split(' ') : []
    if (!requested.every(token => isMediaAction(token.startsWith('?') ? token.slice(1) : token))) return
    for (const action of MEDIA_ACTIONS) {
      const enabled = requested.includes(action)
      // Modifier-only bindings observe site handlers without advertising a
      // new system control that cannot identify the required modifiers.
      const observe = requested.includes(`?${action}`)
      if (enabled === active.has(action) && observe === keyboardOnly.has(action)) continue
      cancelPairs(action)
      if (enabled) active.add(action)
      else active.delete(action)
      if (observe) keyboardOnly.add(action)
      else keyboardOnly.delete(action)
      try {
        register(action, siteHandlers.get(action) ?? null)
      } catch {
        active.delete(action)
        keyboardOnly.delete(action)
      }
    }
  })
  target.dispatchEvent(new Event(MEDIA_EVENTS.ready))
}
