import { ChevronDown } from 'lucide-react'
import { useId, useState } from 'react'
import { KeyboardShortcut } from '../components/keyboard-shortcut'
import { ShortcutDisclosurePanel } from '../components/shortcut-disclosure-panel'
import { Button } from '../components/ui/button'
import type { TranslationKey } from '../shared/i18n'
import { isPreferredSpeedId, shortcutTitle, type Shortcut } from '../shared/shortcuts'

type Translate = (key: TranslationKey) => string

function ShortcutItem({ shortcut, t }: { shortcut: Shortcut; t: Translate }) {
  return (
    <li className={`flex items-center justify-between gap-2 rounded-md px-1 py-1 ${shortcut.enabled ? '' : 'opacity-45'}`}>
      <span className="truncate text-xs font-medium tabular-nums">
        {shortcut.speed === undefined ? shortcutTitle(shortcut, t) : `${shortcut.speed}×`}
      </span>
      {shortcut.bindings.length ? (
        <div className="flex min-w-0 flex-col items-end gap-1">
          {shortcut.bindings.map((binding, index) => (
            <KeyboardShortcut key={index} t={t} binding={binding} className="flex-wrap justify-end" />
          ))}
        </div>
      ) : <span className="text-xs text-muted-foreground">{t('unassignedShortcut')}</span>}
    </li>
  )
}

export function PopupShortcutList({ shortcuts, t }: { shortcuts: Shortcut[]; t: Translate }) {
  const [expanded, setExpanded] = useState(true)
  const groupId = useId()
  const speeds = shortcuts.filter(shortcut => shortcut.speed !== undefined)

  return (
    <ul className="grid gap-0.5">
      {shortcuts.filter(shortcut => !isPreferredSpeedId(shortcut.id)).map(shortcut => {
        if (shortcut.id !== 'toggleTargetSpeed') return <ShortcutItem key={shortcut.id} shortcut={shortcut} t={t} />
        return (
          <li key={shortcut.id}>
            <Button variant="ghost" className="h-7 w-full justify-start gap-1.5 rounded-md px-1 text-xs font-medium"
              aria-expanded={expanded} aria-controls={groupId} onClick={() => setExpanded(value => !value)}>
              <ChevronDown aria-hidden="true" className={`size-3.5 transition-transform duration-200 ease-out motion-reduce:transition-none ${expanded ? '' : '-rotate-90'}`} />
              {t('targetSpeed')}
            </Button>
            <ShortcutDisclosurePanel id={groupId} expanded={expanded}>
              <ul aria-label={t('targetSpeed')} className="ml-2.5 grid gap-0.5 border-l pl-2">
                {speeds.map(speed => <ShortcutItem key={speed.id} shortcut={speed} t={t} />)}
              </ul>
            </ShortcutDisclosurePanel>
          </li>
        )
      })}
    </ul>
  )
}
