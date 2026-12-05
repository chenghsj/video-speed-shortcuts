import { ChevronDown } from 'lucide-react'
import { Fragment, useId, useState } from 'react'
import { KeyboardShortcut } from '../components/keyboard-shortcut'
import { Button } from '../components/ui/button'
import type { TranslationKey } from '../shared/i18n'
import type { SpeedShortcut } from '../shared/shortcuts'
import type { SiteRule } from '../shared/types'

const PREVIEW_LIMIT = 2

export function SiteSpeedPreview({ entry, shortcuts, t }: {
  entry: SiteRule
  shortcuts: SpeedShortcut[]
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
}) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const groups = shortcuts.map(shortcut => ({
    ...shortcut,
    override: shortcut.id === 'toggleTargetSpeed'
      ? entry.targetSpeed
      : entry.preferredSpeedOverrides?.[shortcut.id],
  }))
  const ordered = [...groups.filter(group => group.override != null), ...groups.filter(group => group.override == null)]
  const visible = expanded ? ordered : ordered.slice(0, PREVIEW_LIMIT)
  const remaining = groups.length - PREVIEW_LIMIT

  return (
    <div className="min-w-0 flex-1">
      <ul id={listId} aria-label={`${entry.host} · ${t('preferredSpeedsTitle')}`} className="grid gap-1.5">
        {visible.map(({ id, bindings, enabled, speed, override }) => (
          <li key={id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 text-xs">
            <span className="flex min-w-0 flex-wrap items-center gap-1">
              {bindings.map((binding, index) => (
                <Fragment key={index}>
                  {index > 0 && <span className="text-muted-foreground">/</span>}
                  <KeyboardShortcut binding={binding} t={t} className="max-w-full flex-wrap"
                    keyClassName="h-auto min-h-5 max-w-full whitespace-normal break-words py-0.5" />
                </Fragment>
              ))}
              {!bindings.length && <span className="text-muted-foreground">{t('unassignedShortcut')}</span>}
              {!enabled && <span className="text-muted-foreground">({t('blockedSiteEnabled')})</span>}
            </span>
            <span className="inline-flex items-baseline gap-1 tabular-nums">
              {override == null ? (
                <><span className="text-muted-foreground">{t('inheritedSiteSpeed')}</span>{speed}×</>
              ) : (
                <>
                  <span className="text-muted-foreground"><span className="sr-only">{t('generalSpeed')} </span>{speed}×</span>
                  <span aria-hidden="true" className="text-muted-foreground">→</span>
                  <strong className="font-semibold"><span className="sr-only">{t('siteSpeed')} </span>{override}×</strong>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      {remaining > 0 && (
        <Button variant="ghost" size="sm" className="-ml-1 mt-1 h-6 gap-1 px-1 text-xs font-medium text-muted-foreground"
          aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(current => !current)}>
          <ChevronDown aria-hidden="true" className={`size-3.5 ${expanded ? 'rotate-180' : ''}`} />
          {expanded ? t('collapseSiteSpeeds') : t('moreSiteSpeeds', { count: remaining })}
          <span className="sr-only"> · {entry.host}</span>
        </Button>
      )}
    </div>
  )
}
