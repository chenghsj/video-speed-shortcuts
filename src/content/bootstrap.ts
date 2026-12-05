export const CONTENT_SCRIPT_MARKER = '__videoSpeedShortcutsContentScriptInitialized__' as const
export const GET_TAB_HOSTNAME = 'video-speed-shortcuts:get-tab-hostname'

export async function getTabHostname(): Promise<string> {
  try {
    return window.top?.location.hostname ?? location.hostname
  } catch {
    // The last ancestor is the top frame, including for nested players.
    const ancestors = window.location.ancestorOrigins
    const topOrigin = ancestors?.length ? ancestors[ancestors.length - 1] : undefined
    if (topOrigin && topOrigin !== 'null') return new URL(topOrigin).hostname
    const host: unknown = await chrome.runtime.sendMessage(GET_TAB_HOSTNAME)
    // A successful lookup can omit the tab URL when only the player has site access.
    if (host === null) return window.location.hostname
    if (typeof host !== 'string') throw new Error('Tab hostname unavailable')
    return host
  }
}

export async function retryContentInitialization<T>(load: () => Promise<T>, isActive: () => boolean): Promise<T | undefined> {
  let delay = 250
  while (isActive()) {
    try {
      return await load()
    } catch {
      if (!isActive()) return
      await new Promise(resolve => setTimeout(resolve, delay))
      delay = Math.min(delay * 2, 5000)
    }
  }
}

type ContentScriptScope = typeof globalThis & {
  [CONTENT_SCRIPT_MARKER]?: string | boolean
}

export const claimContentScriptInitialization = (scope: typeof globalThis, version: string): boolean => {
  const contentScriptScope = scope as ContentScriptScope
  if (contentScriptScope[CONTENT_SCRIPT_MARKER]) return false

  Object.defineProperty(contentScriptScope, CONTENT_SCRIPT_MARKER, {
    value: version,
    configurable: false,
    enumerable: false,
    writable: false,
  })
  return true
}
