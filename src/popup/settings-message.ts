import { normalizeSettings } from '../shared/settings'
import { recoverIncompleteSettings, writeStoredSettings } from '../shared/settings-storage'
import type { VideoSpeedSettings } from '../shared/types'
import { blockCurrentSite, SiteRuleScopeChanged, undoBlockedSite, type BlockSiteUndo } from './current-site'

export const POPUP_SETTINGS_EDIT = 'video-speed-shortcuts:edit-popup-settings'
export type PopupChanges = Partial<Pick<VideoSpeedSettings,
  'showIndicator' | 'minimumSpeed' | 'maximumSpeed' | 'speedStep' | 'holdSpeed' | 'holdDelayMs' | 'locale' | 'theme'>>
type PopupEdit =
  | { kind: 'settings'; changes: PopupChanges }
  | { kind: 'block'; tabHost: string; shownHost: string }
  | { kind: 'undo'; undo: BlockSiteUndo }
  | { kind: 'recover' }

type Reply = { ok: true; undo: BlockSiteUndo | null } | { ok: false; reason?: 'scope-changed' }

// Send from the originating UI event. The background owns the lock and the write.
export async function sendPopupEdit(edit: PopupEdit): Promise<BlockSiteUndo | null> {
  const reply: Reply | undefined = await chrome.runtime.sendMessage({ type: POPUP_SETTINGS_EDIT, edit })
  if (!reply?.ok) {
    if (reply?.reason === 'scope-changed') throw new SiteRuleScopeChanged()
    throw new Error('Could not save popup settings')
  }
  return reply.undo
}

export async function applyPopupEdit(edit: PopupEdit): Promise<BlockSiteUndo | null> {
  if (edit.kind === 'recover') {
    await recoverIncompleteSettings(normalizeSettings)
    return null
  }
  let undo: BlockSiteUndo | null = null
  await writeStoredSettings(stored => {
    const current = normalizeSettings(stored)
    switch (edit.kind) {
      case 'settings':
        return normalizeSettings({ ...current, ...edit.changes })
      case 'block': {
        const result = blockCurrentSite(current.siteRules, edit.tabHost, edit.shownHost)
        undo = result.undo
        return undo ? normalizeSettings({ ...current, siteRules: result.siteRules }) : null
      }
      case 'undo':
        return normalizeSettings({ ...current, siteRules: undoBlockedSite(current.siteRules, edit.undo) })
    }
  }, false)
  return undo
}
