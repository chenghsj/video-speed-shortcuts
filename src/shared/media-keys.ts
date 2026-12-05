import type { KeyBinding } from './types'

export const MEDIA_KEYS = [
  'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop',
  'MediaTrackPrevious', 'MediaTrackNext', 'MediaRewind', 'MediaFastForward',
] as const
export type MediaKey = typeof MEDIA_KEYS[number]

export const MEDIA_ACTION_KEYS = {
  play: ['MediaPlay', 'MediaPlayPause'],
  pause: ['MediaPause', 'MediaPlayPause'],
  stop: ['MediaStop'],
  previoustrack: ['MediaTrackPrevious'],
  nexttrack: ['MediaTrackNext'],
  seekbackward: ['MediaRewind'],
  seekforward: ['MediaFastForward'],
} as const satisfies Partial<Record<MediaSessionAction, readonly MediaKey[]>>
export type MediaAction = keyof typeof MEDIA_ACTION_KEYS
export const MEDIA_ACTIONS = Object.keys(MEDIA_ACTION_KEYS) as MediaAction[]
export const isMediaAction = (value: unknown): value is MediaAction =>
  typeof value === 'string' && Object.hasOwn(MEDIA_ACTION_KEYS, value)
export const isMediaKey = (value: string): value is MediaKey => MEDIA_KEYS.some(key => key === value)

const canonicalCode = (value: string): string => {
  if (value === 'MediaNextTrack') return 'MediaTrackNext'
  if (value === 'MediaPreviousTrack' || value === 'MediaPrevTrack') return 'MediaTrackPrevious'
  if (value === 'VolumeUp' || value === 'VolumeDown' || value === 'VolumeMute') return `Audio${value}`
  return value
}

const namedShortcutKeys = new Set<string>([
  ...MEDIA_KEYS, 'MediaRecord', 'AudioVolumeUp', 'AudioVolumeDown', 'AudioVolumeMute', 'BrowserBack', 'BrowserForward',
])

export const keyCode = ({ code, key }: { code: string; key: string }): string => {
  if (code && code !== 'Unidentified') return canonicalCode(code)
  const named = canonicalCode(key)
  return namedShortcutKeys.has(named) ? named : ''
}

export const mediaBinding = (key: MediaKey): KeyBinding => ({
  code: key, key, ctrl: false, alt: false, shift: false, meta: false,
})

export const MEDIA_EVENTS = {
  watchRoots: 'video-speed-shortcuts:watch-shadow-roots',
  rootAdded: 'video-speed-shortcuts:shadow-root-added',
  ready: 'video-speed-shortcuts:media-ready',
  configure: 'video-speed-shortcuts:media-configure',
  rebound: 'video-speed-shortcuts:media-rebound',
  action: 'video-speed-shortcuts:media-action',
  keyboard: 'video-speed-shortcuts:media-keyboard',
} as const
