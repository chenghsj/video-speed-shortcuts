import { Gauge, Keyboard, Palette } from 'lucide-react'
import { createRoot } from 'react-dom/client'
import { useRef, useState } from 'react'
import { ExtensionLinks } from '../components/extension-links'
import { SettingsLoading, SettingsSyncDialog } from '../components/settings-loading'
import { ScrubbableLabel } from '../components/scrubbable-label'
import { Badge } from '../components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select'
import { Separator } from '../components/ui/separator'
import { Switch } from '../components/ui/switch'
import { getShortcut, isSpeedShortcut, listShortcuts, shortcutTitle } from '../shared/shortcuts'
import type { Locale, Theme } from '../shared/types'
import { useLocalizedAppearance } from '../shared/use-localized-appearance'
import { SiteRulesTable } from './site-rules-table'
import { HOLD_FIELDS, NUMBER_FIELDS } from './editor'
import { RestoreDefaultsButton } from './restore-defaults-button'
import { ShortcutTable } from './shortcut-table'
import { SettingsTransfer } from './settings-transfer'
import { ShortcutRecorderDialog } from './shortcut-recorder-dialog'
import { useSettingsEditor } from './use-settings-editor'
import '../styles.css'

document.body.className = 'options-page'

type OptionsTab = 'general' | 'sites'

const getInitialTab = (): OptionsTab => window.location.hash === '#sites' ? 'sites' : 'general'

const NumericField = ({
  id,
  label,
  min,
  max,
  step,
  suffix,
  value,
  onChange,
  onBlur,
}: {
  id: string
  label: string
  min: number
  max: number
  step: number
  suffix?: string
  value: string
  onChange: (value: string) => void
  onBlur: () => void
}) => (
  <div className="flex h-full flex-col justify-end gap-1.5">
    <Label htmlFor={id} className="flex w-full items-start justify-between gap-2 text-xs font-medium text-muted-foreground">
      <ScrubbableLabel
        value={Number(value)}
        min={min}
        max={max}
        step={step}
        onChange={nextValue => onChange(String(nextValue))}
        onCommit={nextValue => {
          onChange(String(nextValue))
          onBlur()
        }}
      >
        {label}
      </ScrubbableLabel>
      <span className="shrink-0 font-normal tabular-nums text-muted-foreground/80">
        {min}–{max}{suffix ? ` ${suffix}` : '×'}
      </span>
    </Label>
    <div className="relative">
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={event => onChange(event.target.value)}
        onBlur={onBlur}
        onKeyDown={event => { if (event.key === 'Enter') onBlur() }}
        onWheel={event => event.currentTarget.blur()}
        className={`h-10 text-base font-semibold tracking-tight shadow-none ${suffix ? 'pr-9' : 'pr-2.5'}`}
      />
      {suffix ? (
        <span className="pointer-events-none absolute inset-y-0 right-2.5 flex items-center text-xs text-muted-foreground">
          {suffix}
        </span>
      ) : null}
    </div>
  </div>
)

const AppearanceField = ({
  id,
  label,
  children,
}: {
  id: string
  label: string
  children: React.ReactNode
}) => (
  <div className="space-y-1.5">
    <p id={id} className="text-sm font-medium">{label}</p>
    {children}
  </div>
)

const App = () => {
  const {
    settings,
    isLoading,
    syncPending,
    recordingAction,
    recordingNew,
    recordingShortcut,
    speedField,
    recordingDraft,
    recordingSaveFailed,
    recordingErrors,
    initialBindings,
    statusKey,
    draftNumbers,
    startRecording,
    addPreferredSpeed,
    removePreferredSpeed,
    toggleShortcut,
    setRecordingSpeed,
    captureRecording,
    cancelRecording,
    restoreRecording,
    saveRecording,
    resetShortcut,
    setNumberDraft,
    commitNumber,
    addSiteRules,
    patchSiteRule,
    patchSiteRules,
    removeSiteRules,
    resetSection,
    patchSettings,
    replaceSettings,
  } = useSettingsEditor()
  const [activeTab, setActiveTab] = useState<OptionsTab>(getInitialTab)
  const tabRefs = useRef<Record<OptionsTab, HTMLButtonElement | null>>({
    general: null,
    sites: null,
  })

  const selectTab = (tab: OptionsTab): void => {
    setActiveTab(tab)
    window.history.replaceState(
      null,
      '',
      tab === 'sites' ? '#sites' : `${window.location.pathname}${window.location.search}`
    )
  }

  const { t, localeOptions, themeOptions } = useLocalizedAppearance(
    settings.locale,
    settings.theme
  )

  if (isLoading) {
    return <SettingsLoading className="min-h-screen" t={t} />
  }
  const shortcuts = listShortcuts(settings)
  const keyErrors = recordingErrors.map(error => {
    if (error === 'invalid') return t('invalidShortcut')
    if (error === 'duplicate') return t('duplicateShortcut')
    const owner = error && getShortcut(settings, error)
    return owner ? t('shortcutConflict', { action: shortcutTitle(owner, t) }) : null
  })

  return (
    <div className="mx-auto w-full max-w-5xl px-3 py-4 md:px-5 md:py-6">
      <header className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <img src="/icons/icon-128.png" alt="" className="size-9 shrink-0" />
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">{t('appName')}</h1>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <ExtensionLinks t={t} tooltipSide="bottom" />
        </div>
      </header>

      <nav
        className="mt-5 inline-flex rounded-lg border bg-muted/50 p-1"
        role="tablist"
        aria-label={t('settingsSections')}
      >
        {(['general', 'sites'] as const).map(tab => (
          <button
            key={tab}
            ref={element => { tabRefs.current[tab] = element }}
            id={`${tab}-tab`}
            type="button"
            role="tab"
            aria-selected={activeTab === tab}
            aria-controls={`${tab}-panel`}
            tabIndex={activeTab === tab ? 0 : -1}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
              activeTab === tab
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            }`}
            onClick={() => selectTab(tab)}
            onKeyDown={event => {
              const tabs: OptionsTab[] = ['general', 'sites']
              const currentIndex = tabs.indexOf(tab)
              const nextTab = event.key === 'ArrowRight'
                ? tabs[(currentIndex + 1) % tabs.length]
                : event.key === 'ArrowLeft'
                  ? tabs[(currentIndex - 1 + tabs.length) % tabs.length]
                  : event.key === 'Home'
                    ? tabs[0]
                    : event.key === 'End'
                      ? tabs[tabs.length - 1]
                      : null
              if (!nextTab) return
              event.preventDefault()
              selectTab(nextTab)
              tabRefs.current[nextTab]?.focus()
            }}
          >
            {t(tab === 'general' ? 'generalSettings' : 'sites')}
          </button>
        ))}
      </nav>

      <main
        id="general-panel"
        role="tabpanel"
        aria-labelledby="general-tab"
        hidden={activeTab !== 'general'}
        className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,5fr)_minmax(18rem,3fr)] lg:items-start"
      >
        <div className="grid min-w-0 content-start gap-3">
          <Card className="bg-card/85 backdrop-blur-xl">
            <CardHeader className="p-4 pb-2">
              <div className="flex items-start justify-between gap-3">
                <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                  <Keyboard aria-hidden="true" className="size-4 text-primary" />
                  {t('shortcuts')}
                </h2>
                <RestoreDefaultsButton
                  t={t}
                  scope={t('shortcuts')}
                  description={t('resetShortcutsDescription')}
                  onConfirm={() => resetSection('shortcuts')}
                />
              </div>
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <ShortcutTable
                shortcuts={shortcuts}
                t={t}
                onAdd={addPreferredSpeed}
                onEdit={startRecording}
                onToggle={toggleShortcut}
                onReset={resetShortcut}
                onRemove={removePreferredSpeed}
              />
            </CardContent>
          </Card>

          <Card className="bg-card/85 backdrop-blur-xl">
            <CardHeader className="p-4 pb-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                    <Gauge aria-hidden="true" className="size-4 text-primary" />
                    {t('quickControls')}
                  </h2>
                  <CardDescription className="mt-1">
                    {t('rangeSummary', { minimum: settings.minimumSpeed, maximum: settings.maximumSpeed, step: settings.speedStep })}
                  </CardDescription>
                </div>
                <RestoreDefaultsButton t={t} scope={t('quickControls')} description={t('resetSpeedsDescription')}
                  onConfirm={() => resetSection('quickControls')} />
              </div>
            </CardHeader>
            <CardContent className="space-y-4 p-4 pt-0">
              <section aria-labelledby="speed-range-heading">
                <div>
                  <h3 id="speed-range-heading" className="text-sm font-semibold">{t('speedRange')}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t('speedRangeDescription')}</p>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-3">
                  {NUMBER_FIELDS.map(field => (
                    <NumericField
                      key={field.id}
                      {...field}
                      label={t(field.label)}
                      value={draftNumbers[field.id]}
                      onChange={value => setNumberDraft(field.id, value)}
                      onBlur={() => commitNumber(field.id)}
                    />
                  ))}
                </div>
              </section>

              <Separator />

              <section aria-labelledby="hold-space-heading">
                <div>
                  <h3 id="hold-space-heading" className="text-sm font-semibold">{t('holdSpace')}</h3>
                  <p className="mt-0.5 text-xs text-muted-foreground">{t('holdSpaceDescription')}</p>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {HOLD_FIELDS.map(field => (
                    <NumericField
                      key={field.id}
                      {...field}
                      label={t(field.label)}
                      value={draftNumbers[field.id]}
                      onChange={value => setNumberDraft(field.id, value)}
                      onBlur={() => commitNumber(field.id)}
                    />
                  ))}
                </div>
              </section>
            </CardContent>
          </Card>

        </div>

        <aside className="grid min-w-0 content-start gap-3">
          <Card className="bg-card/85 backdrop-blur-xl">
            <CardContent className="flex items-center justify-between gap-4 p-3">
              <div>
                <p className="text-sm font-semibold">{t('enabled')}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('enabledDescription')}</p>
                <Badge variant={settings.enabled ? 'success' : 'secondary'} className="mt-2 gap-1 px-2 py-0.5">
                  <span className="size-1.5 rounded-full bg-current" />
                  {settings.enabled ? t('active') : t('inactive')}
                </Badge>
              </div>
              <Switch checked={settings.enabled} onCheckedChange={checked => patchSettings({ enabled: checked })} aria-label={t('enabled')} />
            </CardContent>
          </Card>

          <Card className="bg-card/85 backdrop-blur-xl">
            <CardContent className="flex min-h-20 items-center justify-between gap-4 p-3">
              <div>
                <p className="text-sm font-semibold">{t('indicator')}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t('indicatorDescription')}</p>
              </div>
              <Switch checked={settings.showIndicator} onCheckedChange={checked => patchSettings({ showIndicator: checked })} aria-label={t('indicator')} />
            </CardContent>
          </Card>

          <Card className="bg-card/85 backdrop-blur-xl">
            <CardHeader className="p-4 pb-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                    <Palette aria-hidden="true" className="size-4 text-primary" />
                    {t('appearance')}
                  </h2>
                  <CardDescription className="mt-1">{t('appearanceDescription')}</CardDescription>
                </div>
                <RestoreDefaultsButton t={t} scope={t('appearance')} description={t('resetAppearanceDescription')}
                  onConfirm={() => resetSection('appearance')} />
              </div>
            </CardHeader>
            <CardContent className="grid gap-4 p-4 pt-0">
              <AppearanceField id="options-language-label" label={t('language')}>
                <Select value={settings.locale} onValueChange={value => patchSettings({ locale: value as Locale })}>
                  <SelectTrigger className="h-9" aria-labelledby="options-language-label">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {localeOptions.map(option => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </AppearanceField>
              <AppearanceField id="options-theme-label" label={t('theme')}>
                <Select value={settings.theme} onValueChange={value => patchSettings({ theme: value as Theme })}>
                  <SelectTrigger className="h-9" aria-labelledby="options-theme-label">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {themeOptions.map(option => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </AppearanceField>
            </CardContent>
          </Card>

          <SettingsTransfer settings={settings} t={t} onImport={replaceSettings} />
        </aside>

      </main>

      <main
        id="sites-panel"
        role="tabpanel"
        aria-labelledby="sites-tab"
        hidden={activeTab !== 'sites'}
        className="mt-3"
      >
        <SiteRulesTable
          active={activeTab === 'sites'}
          entries={settings.siteRules}
          minimumSpeed={settings.minimumSpeed}
          generalIndicator={settings.showIndicator}
          shortcuts={shortcuts.filter(isSpeedShortcut)}
          t={t}
          onAdd={addSiteRules}
          onPatch={patchSiteRule}
          onPatchMany={patchSiteRules}
          onRemove={removeSiteRules}
        />
      </main>

      <ShortcutRecorderDialog
        action={recordingAction}
        actionTitle={recordingShortcut ? shortcutTitle(recordingShortcut, t) : t('targetSpeed')}
        adding={recordingNew}
        speedField={speedField && { ...speedField, min: settings.minimumSpeed, onChange: setRecordingSpeed }}
        savedBindings={initialBindings}
        draft={recordingDraft}
        errors={keyErrors}
        saveFailed={recordingSaveFailed}
        t={t}
        onCapture={captureRecording}
        onCancel={cancelRecording}
        onRestore={restoreRecording}
        onSave={saveRecording}
      />

      {statusKey === 'saveFailed' && (
        <footer className="flex justify-end px-1 py-3 text-xs text-muted-foreground">
          <span className="flex items-center gap-2" role="alert">
            {t(statusKey)}
          </span>
        </footer>
      )}
      {syncPending && <SettingsSyncDialog t={t} />}
    </div>
  )
}

createRoot(document.querySelector('#app')!).render(<App />)
