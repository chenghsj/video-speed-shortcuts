/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest'
import { MEDIA_EVENTS, mediaBinding, type MediaAction } from '../shared/media-keys'
import type { KeyBinding } from '../shared/types'
import { DEFAULT_SETTINGS } from '../shared/settings'
import { installMediaControls } from './media-controls'
import { installMediaSessionBridge } from './media-session-bridge'

function observeMediaActions() {
  const run = vi.fn<(binding: KeyBinding, action: MediaAction, video: HTMLVideoElement) => void>()
  const controls = installMediaControls((binding, action, findVideo) => {
    const video = findVideo()
    if (!video) return false
    run(binding, action, video)
    return true
  })
  return { run, controls }
}

it('keeps observers intact when focus changes on a page without video, then discovers a late player', async () => {
  const first = document.createElement('input')
  const second = document.createElement('input')
  document.body.append(first, second)
  const controls = installMediaControls(() => true)
  const settings = { ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, speedUp: [mediaBinding('MediaTrackNext')] } }
  const configured = vi.fn()
  window.addEventListener(MEDIA_EVENTS.configure, configured)
  const player = document.createElement('video')
  controls.update(settings, false)
  const scan = vi.spyOn(document, 'querySelectorAll')
  const observe = vi.spyOn(MutationObserver.prototype, 'observe')
  try {
    first.focus()
    second.focus()
    second.blur()
    await Promise.resolve()
    expect(scan).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()

    Object.defineProperty(player, 'readyState', { value: 4 })
    document.body.append(player)
    await Promise.resolve()
    expect(configured.mock.lastCall?.[0].detail).toBe('nexttrack')
  } finally {
    scan.mockRestore()
    observe.mockRestore()
    window.removeEventListener(MEDIA_EVENTS.configure, configured)
    controls.update(settings, true)
    first.remove()
    second.remove()
    player.remove()
  }
})

it('restores media keys when focus moves from a shadow input to a sibling player control', () => {
  const video = document.createElement('video')
  Object.defineProperty(video, 'readyState', { value: 4 })
  const host = document.createElement('section')
  document.body.append(video, host)
  const controls = installMediaControls(() => true)
  const settings = { ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, speedUp: [mediaBinding('MediaTrackNext')] } }
  let actions = ''
  const configured = (event: Event) => { actions = (event as CustomEvent<string>).detail }
  window.addEventListener(MEDIA_EVENTS.configure, configured)
  try {
    controls.update(settings, false)
    const nested = document.createElement('div')
    host.attachShadow({ mode: 'open' }).append(nested)
    const root = nested.attachShadow({ mode: 'open' })
    const input = document.createElement('input')
    const button = document.createElement('button')
    root.append(input, button)
    input.focus()
    expect(actions).toBe('')
    button.focus()
    expect(actions).toBe('nexttrack')
    input.focus()
    expect(actions).toBe('')
  } finally {
    controls.update(settings, true)
    window.removeEventListener(MEDIA_EVENTS.configure, configured)
    video.remove()
    host.remove()
  }
})

it('restores background media controls when the inactive tab retains a focused input', async () => {
  const player = document.createElement('video')
  Object.defineProperty(player, 'readyState', { value: 4 })
  const input = document.createElement('input')
  document.body.append(player, input)
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  const { run, controls } = observeMediaActions()
  const binding = mediaBinding('MediaTrackNext')
  const settings = { ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, speedUp: [binding] } }
  const configure = vi.fn()
  window.addEventListener(MEDIA_EVENTS.configure, configure)
  const press = () => window.dispatchEvent(new CustomEvent(MEDIA_EVENTS.action, { detail: 'nexttrack', cancelable: true }))
  try {
    controls.update(settings, false)
    input.focus()
    expect(configure.mock.lastCall?.[0].detail).toBe('')
    focus.mockReturnValue(false)
    window.dispatchEvent(new Event('blur'))
    await Promise.resolve()
    expect(document.activeElement).toBe(input)
    expect(configure.mock.lastCall?.[0].detail).toBe('nexttrack')
    expect(press()).toBe(false)
    expect(run).toHaveBeenCalledExactlyOnceWith(binding, 'nexttrack', player)
    focus.mockReturnValue(true)
    window.dispatchEvent(new Event('focus'))
    expect(configure.mock.lastCall?.[0].detail).toBe('')
    expect(press()).toBe(true)
  } finally {
    controls.update(settings, true)
    window.removeEventListener(MEDIA_EVENTS.configure, configure)
    focus.mockRestore()
    input.remove()
    player.remove()
  }
})

it('registers system controls for a late shadow player next to an empty video', async () => {
  const original = Element.prototype.attachShadow
  const host = document.createElement('section')
  const placeholder = document.createElement('video')
  document.body.append(placeholder, host)
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>()
  installMediaSessionBridge({ setActionHandler: (action, handler) => { handlers.set(action, handler) } }, window)
  const { run, controls } = observeMediaActions()
  const binding = mediaBinding('MediaTrackNext')
  const settings = { ...DEFAULT_SETTINGS, bindings: { ...DEFAULT_SETTINGS.bindings, speedUp: [binding] } }
  try {
    controls.update(settings, false)
    const root = host.attachShadow({ mode: 'open' })
    const player = document.createElement('video')
    root.append(player)
    await Promise.resolve()
    expect(handlers.get('nexttrack')).toBeFalsy()
    Object.defineProperty(player, 'readyState', { value: HTMLMediaElement.HAVE_METADATA })
    player.dispatchEvent(new Event('loadedmetadata'))
    expect(handlers.get('nexttrack')).toBeTypeOf('function')
    expect(Element.prototype.attachShadow).toBe(original)
    window.dispatchEvent(new CustomEvent(MEDIA_EVENTS.action, { detail: 'nexttrack', cancelable: true }))
    expect(run).toHaveBeenCalledExactlyOnceWith(binding, 'nexttrack', player)
  } finally {
    controls.update(settings, true)
    host.remove()
    placeholder.remove()
  }
})

it('tracks videos added and loaded inside open shadow roots while media shortcuts are enabled', async () => {
  const host = document.createElement('div')
  const root = host.attachShadow({ mode: 'open' })
  document.body.append(host)
  const { run, controls } = observeMediaActions()
  const settings = {
    ...DEFAULT_SETTINGS,
    bindings: { ...DEFAULT_SETTINGS.bindings, speedUp: [mediaBinding('MediaTrackNext')] },
  }
  let configuration = ''
  const configured = (event: Event) => { configuration = (event as CustomEvent<string>).detail }
  window.addEventListener(MEDIA_EVENTS.configure, configured)
  try {
    controls.update(settings, false)
    expect(configuration).toBe('')

    // A player mounts its nested shadow host inside an ordinary wrapper later.
    const wrapper = document.createElement('section')
    const nestedHost = document.createElement('div')
    const nestedRoot = nestedHost.attachShadow({ mode: 'open' })
    wrapper.append(nestedHost)
    root.append(wrapper)
    await Promise.resolve()

    const video = document.createElement('video')
    Object.defineProperty(video, 'readyState', { configurable: true, value: 4 })
    nestedRoot.append(video)
    await Promise.resolve()
    expect(configuration).toBe('nexttrack')
    const action = new CustomEvent(MEDIA_EVENTS.action, { detail: 'nexttrack', cancelable: true })
    expect(window.dispatchEvent(action)).toBe(false)
    expect(run).toHaveBeenCalledExactlyOnceWith(mediaBinding('MediaTrackNext'), 'nexttrack', video)

    const replacement = document.createElement('video')
    video.replaceWith(replacement)
    await Promise.resolve()
    expect(configuration).toBe('')
    Object.defineProperty(replacement, 'readyState', { configurable: true, value: 4 })
    replacement.dispatchEvent(new Event('loadedmetadata'))
    expect(configuration).toBe('nexttrack')
    Object.defineProperty(replacement, 'readyState', { value: 0 })
    replacement.dispatchEvent(new Event('emptied'))
    expect(configuration).toBe('')

    controls.update(settings, true)
    nestedRoot.append(video)
    await Promise.resolve()
    expect(configuration).toBe('')
  } finally {
    controls.update(settings, true)
    window.removeEventListener(MEDIA_EVENTS.configure, configured)
    host.remove()
  }
})

it('runs a pending shortcut after a theme change and cancels it when the key is reassigned', () => {
  vi.useFakeTimers()
  const video = document.createElement('video')
  Object.defineProperty(video, 'readyState', { value: 4 })
  document.body.append(video)
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>()
  installMediaSessionBridge({
    setActionHandler: (action, handler) => { handlers.set(action, handler) },
  }, window)
  const { run, controls } = observeMediaActions()
  const next = mediaBinding('MediaTrackNext')
  const settings = {
    ...DEFAULT_SETTINGS,
    bindings: { ...DEFAULT_SETTINGS.bindings, speedUp: [next] },
  }
  try {
    controls.update(settings, false)
    handlers.get('nexttrack')?.({ action: 'nexttrack' })
    controls.update({ ...settings, theme: 'dark' }, false)
    vi.advanceTimersByTime(150)
    expect(run).toHaveBeenCalledExactlyOnceWith(next, 'nexttrack', video)

    handlers.get('nexttrack')?.({ action: 'nexttrack' })
    controls.update({
      ...settings, bindings: { ...DEFAULT_SETTINGS.bindings, speedDown: [next] },
    }, false)
    vi.advanceTimersByTime(150)
    expect(run).toHaveBeenCalledTimes(1)
    handlers.get('nexttrack')?.({ action: 'nexttrack' })
    vi.advanceTimersByTime(150)
    expect(run).toHaveBeenCalledTimes(2)
  } finally {
    controls.update(settings, true)
    video.remove()
    vi.useRealTimers()
  }
})
