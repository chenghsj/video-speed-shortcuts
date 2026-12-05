import { Check, CircleOff, Gauge, Keyboard, Loader2, Palette, RotateCcw, Settings2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ExtensionLinks } from '../components/extension-links'
import { SettingsLoading } from '../components/settings-loading'
import { ScrubbableLabel } from '../components/scrubbable-label'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { Separator } from '../components/ui/separator'
import { Switch } from '../components/ui/switch'
import { NUMERIC_SETTING_CONSTRAINTS, resolveNumericDraft } from '../shared/numeric-settings'
import { listShortcuts } from '../shared/shortcuts'
import { setShortcutsEnabled } from '../shared/settings-storage'
import { getSettings } from '../shared/settings'
import { resolveSitePreferences } from '../shared/site-matching'
import { needsTabReload } from '../shared/tab-update'
import { useSettings } from '../shared/use-settings'
import { useLocalizedAppearance } from '../shared/use-localized-appearance'
import type { Locale, Theme } from '../shared/types'
import {
  getCurrentSiteHost,
  getSiteRuleHost,
  SiteRuleScopeChanged,
  type BlockSiteUndo,
} from './current-site'
import { sendPopupEdit, type PopupChanges } from './settings-message'
import { PopupShortcutList } from './shortcut-list'
import { PopupSelect } from './popup-select'
import '../styles.css'

document.body.className = 'popup-page'
document.documentElement.classList.add('popup-page-root')

const NumericSetting = ({
  id,
  label,
  value,
  min,
  max,
  step,
  onCommit,
}: {
  id: string
  label: string
  value: number
  min: number
  max: number
  step: number
  onCommit: (value: number) => void
}) => {
  const [draft, setDraft] = useState(String(value))

  useEffect(() => setDraft(String(value)), [value])

  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-[11px] text-muted-foreground">
        <ScrubbableLabel
          value={resolveNumericDraft(draft, value)}
          min={min}
          max={max}
          step={step}
          onChange={nextValue => setDraft(String(nextValue))}
          onCommit={nextValue => {
            setDraft(String(nextValue))
            onCommit(nextValue)
          }}
        >
          {label}
        </ScrubbableLabel>
      </Label>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={draft}
        onChange={event => setDraft(event.target.value)}
        onWheel={event => event.currentTarget.blur()}
        onBlur={() => {
          const nextValue = resolveNumericDraft(draft, value)
          if (!draft.trim() || !Number.isFinite(Number(draft))) setDraft(String(value))
          else onCommit(nextValue)
        }}
        className="h-8 text-xs"
      />
    </div>
  )
}

const App = () => {
  const { settings, isLoading, syncPending } = useSettings()
  const [currentSiteHost, setCurrentSiteHost] = useState<string | null | undefined>()
  const [siteUndo, setSiteUndo] = useState<BlockSiteUndo | null>(null)
  const [isUpdatingSite, setIsUpdatingSite] = useState(false)
  const [siteError, setSiteError] = useState<'siteScopeChanged' | 'saveFailed' | null>(null)
  const [settingsUpdateFailed, setSettingsUpdateFailed] = useState(false)
  const [staleTabId, setStaleTabId] = useState<number | null>(null)

  const { t, localeOptions, themeOptions } = useLocalizedAppearance(
    settings.locale,
    settings.theme
  )

  useEffect(() => {
    let active = true

    void chrome.tabs.query({ active: true, currentWindow: true })
      .then(async ([tab]) => {
        if (!active) return
        const host = getCurrentSiteHost(tab?.url)
        setCurrentSiteHost(host)
        if (tab?.id !== undefined && await needsTabReload(tab.id).catch(() => false) && active) {
          setStaleTabId(tab.id)
        }
      })
      .catch(() => {
        if (active) setCurrentSiteHost(null)
      })

    return () => {
      active = false
    }
  }, [])

  const currentSiteRuleHost = currentSiteHost
    ? getSiteRuleHost(currentSiteHost, settings.siteRules)
    : null
  const { blocked: currentSiteIsBlocked, ...sitePreferences } = resolveSitePreferences(
    currentSiteHost ?? '', settings.siteRules, settings
  )

  const updateSettings = (changes: PopupChanges) => {
    setSettingsUpdateFailed(false)
    return sendPopupEdit({ kind: 'settings', changes }).catch(() => setSettingsUpdateFailed(true))
  }

  const handleBlockCurrentSite = async () => {
    if (!currentSiteHost || !currentSiteRuleHost || currentSiteIsBlocked || isUpdatingSite) return

    setIsUpdatingSite(true)
    setSiteError(null)
    try {
      setSiteUndo(await sendPopupEdit({ kind: 'block', tabHost: currentSiteHost, shownHost: currentSiteRuleHost }))
    } catch (error) {
      if (error instanceof SiteRuleScopeChanged) {
        setSiteError('siteScopeChanged')
        await getSettings().catch(() => setSiteError('saveFailed'))
      } else {
        setSiteError('saveFailed')
      }
    } finally {
      setIsUpdatingSite(false)
    }
  }

  const handleUndoCurrentSite = async () => {
    if (!siteUndo || isUpdatingSite) return

    setIsUpdatingSite(true)
    setSiteError(null)
    try {
      await sendPopupEdit({ kind: 'undo', undo: siteUndo })
      setSiteUndo(null)
    } catch {
      setSiteError('saveFailed')
    } finally {
      setIsUpdatingSite(false)
    }
  }

  if (isLoading || syncPending) {
    return <SettingsLoading className="min-h-[420px]" t={t} onRecover={() => sendPopupEdit({ kind: 'recover' })} />
  }

  return (
    <div className="w-full p-2.5">
      <header className="flex items-center justify-between gap-2 px-1 pb-2">
        <div className="flex items-center gap-2">
          <img src="/icons/icon-128.png" alt="" className="size-7" />
          <div>
            <p className="text-sm font-semibold tracking-tight">{t('appName')}</p>
          </div>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="group size-11 rounded-[9px] hover:bg-transparent"
          aria-label={t('openSettings')}
          onClick={() => void chrome.runtime.openOptionsPage()}
        >
          <span className="grid size-9 place-items-center rounded-[10px] transition-colors group-hover:bg-accent group-hover:text-accent-foreground">
            <Settings2 aria-hidden="true" className="size-4" />
          </span>
        </Button>
      </header>

      <Card className="overflow-hidden bg-card/85 shadow-lg backdrop-blur-xl">
        <CardContent className="p-2.5">
          <div className="flex items-start justify-between gap-2.5">
            <div className="flex items-start gap-2">
              <div className="rounded-[7px] bg-primary/10 p-1.5 text-primary">
                <Gauge aria-hidden="true" className="size-4" />
              </div>
              <div>
                <p className="text-sm font-semibold">{t('speedShortcuts')}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t('popupHint')}</p>
              </div>
            </div>
            <Switch checked={settings.enabled} onCheckedChange={checked => {
              setSettingsUpdateFailed(false)
              void setShortcutsEnabled(checked).catch(() => setSettingsUpdateFailed(true))
            }} aria-label={t('enabled')} />
          </div>
          <Badge variant={settings.enabled ? 'success' : 'secondary'} className="mt-2.5 gap-1">
            <span className="size-1.5 rounded-full bg-current" />
            {settings.enabled ? t('active') : t('inactive')}
          </Badge>
          <Separator className="my-2.5" />
          {staleTabId !== null && (
            <div className="mb-2 grid gap-1.5 rounded-md border p-2">
              <p className="text-xs">{t('reloadAfterUpdate')}</p>
              <Button variant="outline" size="sm" onClick={async () => {
                await chrome.tabs.reload(staleTabId)
                setStaleTabId(null)
              }}>{t('reloadTab')}</Button>
            </div>
          )}
          {siteUndo ? (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-primary/10 px-2.5 py-2 text-primary" role="status">
              <div className="flex min-w-0 items-center gap-2">
                <Check aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate text-xs font-medium">
                  {t('disabledOnSiteSuccess', { host: siteUndo.host })}
                </span>
              </div>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 shrink-0 px-2 text-primary hover:text-primary"
                disabled={isUpdatingSite}
                onClick={() => void handleUndoCurrentSite()}
              >
                {isUpdatingSite ? <Loader2 aria-hidden="true" className="size-3.5 animate-spin" /> : <RotateCcw aria-hidden="true" className="size-3.5" />}
                {t('undo')}
              </Button>
            </div>
          ) : (
            <Button
              variant="outline"
              size="sm"
              className="w-full justify-start"
              disabled={!currentSiteHost || currentSiteIsBlocked || isUpdatingSite}
              onClick={() => void handleBlockCurrentSite()}
            >
              {isUpdatingSite || currentSiteHost === undefined ? (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              ) : (
                <CircleOff aria-hidden="true" className="size-4" />
              )}
              <span className="truncate">
                {currentSiteHost === undefined
                  ? t('checkingCurrentSite')
                  : currentSiteHost === null
                    ? t('currentSiteUnavailable')
                    : currentSiteIsBlocked
                      ? t('disabledOnThisSite')
                      : t('disableOnThisSite')}
              </span>
              {currentSiteRuleHost && <span className="ml-auto max-w-32 truncate text-[10px] font-normal text-muted-foreground">{currentSiteRuleHost}</span>}
            </Button>
          )}
          {!settings.enabled && currentSiteHost && (
            <p className="mt-1.5 text-[11px] text-muted-foreground">{t('siteRulePending')}</p>
          )}
          {(settingsUpdateFailed || siteError) && (
            <p className="mt-1.5 text-[11px] text-destructive" role="alert">{t(siteError ?? 'saveFailed')}</p>
          )}
        </CardContent>
      </Card>

      <Card className="mt-1.5 bg-card/85 shadow-lg backdrop-blur-xl">
        <CardHeader className="p-2.5 pb-1.5">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Keyboard aria-hidden="true" className="size-3.5 text-primary" />
            {t('keyboardShortcuts')}
          </CardTitle>
        </CardHeader>
        <CardContent className="p-2.5 pt-0">
          <PopupShortcutList t={t} shortcuts={listShortcuts({ ...settings, ...sitePreferences })} />
        </CardContent>
      </Card>

      <Card className="mt-1.5 bg-card/85 shadow-lg backdrop-blur-xl">
        <CardHeader className="p-2.5 pb-1.5">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Settings2 aria-hidden="true" className="size-3.5 text-primary" />
            {t('quickControls')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 p-2.5 pt-0">
          <div>
            <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">{t('speedRange')}</p>
            <div className="grid grid-cols-3 gap-1.5">
              <NumericSetting
                id="popup-minimum-speed"
                label={t('minimumSpeed')}
                value={settings.minimumSpeed}
                {...NUMERIC_SETTING_CONSTRAINTS.minimumSpeed}
                onCommit={value => void updateSettings({ minimumSpeed: value })}
              />
              <NumericSetting
                id="popup-maximum-speed"
                label={t('maximumSpeed')}
                value={settings.maximumSpeed}
                {...NUMERIC_SETTING_CONSTRAINTS.maximumSpeed}
                onCommit={value => void updateSettings({ maximumSpeed: value })}
              />
              <NumericSetting
                id="popup-speed-step"
                label={t('speedStep')}
                value={settings.speedStep}
                {...NUMERIC_SETTING_CONSTRAINTS.speedStep}
                onCommit={value => void updateSettings({ speedStep: value })}
              />
            </div>
          </div>
          <Separator />
          <div>
            <p className="mb-1.5 text-[11px] font-semibold text-muted-foreground">{t('holdSpace')}</p>
            <div className="grid grid-cols-2 gap-1.5">
              <NumericSetting
                id="popup-hold-speed"
                label={t('holdSpeed')}
                value={settings.holdSpeed}
                {...NUMERIC_SETTING_CONSTRAINTS.holdSpeed}
                onCommit={value => void updateSettings({ holdSpeed: value })}
              />
              <NumericSetting
                id="popup-hold-delay"
                label={t('holdDelay')}
                value={settings.holdDelayMs}
                {...NUMERIC_SETTING_CONSTRAINTS.holdDelayMs}
                onCommit={value => void updateSettings({ holdDelayMs: value })}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="mt-1.5 bg-card/85 shadow-lg backdrop-blur-xl">
        <CardContent className="flex min-h-20 items-center justify-between gap-2.5 p-2.5">
          <div>
            <p className="text-xs font-semibold">{t('indicator')}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t('indicatorDescription')}</p>
          </div>
          <Switch checked={settings.showIndicator} onCheckedChange={checked => void updateSettings({ showIndicator: checked })} aria-label={t('indicator')} />
        </CardContent>
      </Card>

      <Card className="mt-1.5 bg-card/85 shadow-lg backdrop-blur-xl">
        <CardHeader className="p-2.5 pb-1.5">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Palette aria-hidden="true" className="size-3.5 text-primary" />
            {t('appearance')}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 p-2.5 pt-0">
          <div className="grid grid-cols-2 gap-1.5">
            <div className="space-y-1">
              <div id="popup-language-label" className="text-[11px] font-medium text-muted-foreground">{t('language')}</div>
              <PopupSelect
                ariaLabelledBy="popup-language-label"
                value={settings.locale}
                options={localeOptions}
                onValueChange={value => void updateSettings({ locale: value as Locale })}
              />
            </div>
            <div className="space-y-1">
              <div id="popup-theme-label" className="text-[11px] font-medium text-muted-foreground">{t('theme')}</div>
              <PopupSelect
                ariaLabelledBy="popup-theme-label"
                value={settings.theme}
                options={themeOptions}
                onValueChange={value => void updateSettings({ theme: value as Theme })}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <footer className="mt-2 flex items-center justify-center gap-2 border-t px-1 pt-2">
        <ExtensionLinks t={t} tooltipSide="top" />
      </footer>

    </div>
  )
}

createRoot(document.querySelector('#app')!).render(<App />)
