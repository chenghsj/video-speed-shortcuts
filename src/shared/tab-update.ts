import { CONTENT_SCRIPT_MARKER } from '../content/bootstrap'

export const LAST_UPDATE_KEY = 'lastExtensionUpdate'

export async function needsTabReload(tabId: number): Promise<boolean> {
  const updatedAt = (await chrome.storage.session.get(LAST_UPDATE_KEY))[LAST_UPDATE_KEY]
  if (typeof updatedAt !== 'number') return false
  const [frame] = await chrome.scripting.executeScript({
    target: { tabId },
    func: (time: number, marker: string, version: string) =>
      performance.timeOrigin < time && Reflect.get(globalThis, marker) !== version,
    args: [updatedAt, CONTENT_SCRIPT_MARKER, chrome.runtime.getManifest().version],
  })
  return frame?.result === true
}
