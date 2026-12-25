type MediaWindow = Pick<typeof globalThis, 'HTMLMediaElement' | 'HTMLVideoElement'>

const HLS_TYPE = /mpegurl/i

/**
 * WebKit plays native HLS above 2x by skipping between frames without sound.
 * The same stream keeps its sound through Media Source Extensions, so report native HLS
 * as unsupported and let the site's player use its Media Source path, as it does in Chrome.
 * Only use this on sites whose player has that path.
 */
export const preferMediaSourceHls = (target: MediaWindow): void => {
  // Only WebKit has presentation modes. Chromium also reports native HLS, but is not affected.
  if (!('webkitSupportsPresentationMode' in target.HTMLVideoElement.prototype)) return
  if (!('MediaSource' in target)) return
  const prototype = target.HTMLMediaElement.prototype
  const canPlayType = prototype.canPlayType
  prototype.canPlayType = function (type) {
    return HLS_TYPE.test(type) ? '' : canPlayType.call(this, type)
  }
}
