import { getSettings, subscribeSettings } from './shared/settings'
import { isSettingsPayloadChange, LEGACY_STORAGE_KEY, maintainSettingsStorage } from './shared/settings-storage'
import { LAST_UPDATE_KEY } from './shared/tab-update'
import { GET_TAB_HOSTNAME } from './content/bootstrap'
import { SiteRuleScopeChanged } from './popup/current-site'
import { applyPopupEdit, POPUP_SETTINGS_EDIT } from './popup/settings-message'

const ACTION_ICONS = {
  enabled: {
    16: 'icons/icon-16.png',
    32: 'icons/icon-32.png',
  },
  disabled: {
    16: 'icons/icon-disabled-16.png',
    32: 'icons/icon-disabled-32.png',
  },
} as const

const setActionIcon = (enabled: boolean): Promise<void> =>
  chrome.action.setIcon({ path: enabled ? ACTION_ICONS.enabled : ACTION_ICONS.disabled })

const injectContentScriptIntoOpenTabs = async (): Promise<void> => {
  // Reuse the declared file. Importing it here would also expose it to every website.
  const scripts: { js?: string[]; world?: string }[] = chrome.runtime.getManifest().content_scripts ?? []
  const files = scripts.find(script => script.world !== 'MAIN')?.js
  if (!files?.length) return
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] })
  const injectableTabs = tabs.filter(
    (tab): tab is chrome.tabs.Tab & { id: number } =>
      tab.id !== undefined &&
      typeof tab.url === 'string' &&
      (tab.url.startsWith('http://') || tab.url.startsWith('https://'))
  )

  await Promise.allSettled(
    injectableTabs.map(tab =>
      chrome.scripting.executeScript({
        target: { tabId: tab.id, allFrames: true },
        files,
      })
    )
  )
}

subscribeSettings(settings => {
  void setActionIcon(settings.enabled).catch(() => undefined)
})
void getSettings().catch(() => undefined)
void maintainSettingsStorage().catch(() => undefined)
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (message?.type === POPUP_SETTINGS_EDIT && sender.url?.split(/[?#]/, 1)[0] === chrome.runtime.getURL('popup.html')) {
    void applyPopupEdit(message.edit).then(
      undo => respond({ ok: true, undo }),
      error => respond(error instanceof SiteRuleScopeChanged ? { ok: false, reason: 'scope-changed' } : { ok: false }),
    )
    return true
  }
  if (message === GET_TAB_HOSTNAME) {
    if (sender.tab?.id !== undefined && !sender.tab.url && sender.tab.status === 'loading') {
      // A tab that is still navigating may gain a visible URL at commit.
      void chrome.tabs.get(sender.tab.id).then(
        tab => respond(tab.url ? new URL(tab.url).hostname : tab.status === 'loading' ? { retry: true } : null),
        () => respond({ retry: true }),
      )
      return true
    }
    respond(sender.tab?.url ? new URL(sender.tab.url).hostname : null)
  }
})
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'sync' && isSettingsPayloadChange(changes)) {
    void maintainSettingsStorage(changes[LEGACY_STORAGE_KEY]?.newValue).catch(() => undefined)
  }
})

chrome.runtime.onInstalled.addListener(details => {
  void getSettings().catch(() => undefined)
  if (details.reason === 'update') {
    void chrome.storage.session.set({ [LAST_UPDATE_KEY]: Date.now() }).catch(() => undefined)
  }
  if (details.reason === 'install') {
    void injectContentScriptIntoOpenTabs().catch(() => undefined)
  }
})

chrome.runtime.onStartup.addListener(() => {
  void getSettings().catch(() => undefined)
})
