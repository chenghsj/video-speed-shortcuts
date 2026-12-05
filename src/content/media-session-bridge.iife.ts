import { installMediaSessionBridge } from './media-session-bridge'

if (typeof navigator.mediaSession?.setActionHandler === 'function') {
  installMediaSessionBridge(navigator.mediaSession, window)
}
