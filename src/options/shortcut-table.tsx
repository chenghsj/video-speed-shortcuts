import { ChevronDown, Pencil, Plus, Trash2 } from 'lucide-react'
import { useId, useState } from 'react'
import { ShortcutDisclosurePanel } from '../components/shortcut-disclosure-panel'
import { KeyboardShortcut } from '../components/keyboard-shortcut'
import { RestoreDefaultsButton } from './restore-defaults-button'
import { Button } from '../components/ui/button'
import { Switch } from '../components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../components/ui/table'
import type { TranslationKey } from '../shared/i18n'
import { isPreferredSpeedId, shortcutTitle, type Shortcut } from '../shared/shortcuts'
import type { PreferredSpeedId, ShortcutAction, ShortcutId } from '../shared/types'

type ShortcutTableProps = {
  shortcuts: Shortcut[]
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
  onAdd: () => void
  onEdit: (id: ShortcutId) => void
  onToggle: (id: ShortcutId, enabled: boolean) => void
  onReset: (id: ShortcutAction) => void
  onRemove: (id: PreferredSpeedId) => void
}

export function ShortcutTable({ shortcuts, t, onAdd, onEdit, onToggle, onReset, onRemove }: ShortcutTableProps) {
  const [expanded, setExpanded] = useState(true)
  const groupId = useId()

  const renderTable = (rows: Shortcut[], preferred: boolean) => (
    <Table aria-label={t(preferred ? 'preferredSpeedsTitle' : 'shortcuts')} className={preferred ? 'table-fixed border-t' : 'table-fixed'}>
      <colgroup>
        <col className="w-[30%] @max-[520px]:w-[24%]" />
        <col className="w-[35%] @max-[520px]:w-auto" />
        <col className="w-[15%] @max-[520px]:w-[62px]" />
        <col className="w-[20%] @max-[520px]:w-[78px]" />
      </colgroup>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead scope="col" className="pl-4">{t(preferred ? 'playbackRate' : 'shortcutAction')}</TableHead>
          <TableHead scope="col">{t('shortcutKey')}</TableHead>
          <TableHead scope="col">{t('shortcutEnabled')}</TableHead>
          <TableHead scope="col" className="text-right">{t('actions')}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map(shortcut => {
          const { id, bindings, enabled } = shortcut
          const title = shortcutTitle(shortcut, t)
          const custom = isPreferredSpeedId(id)
          return (
            <TableRow key={id} aria-label={title}>
              <TableCell className={`whitespace-normal pl-4 ${preferred ? 'tabular-nums' : 'font-medium'}`}
                title={id === 'toggleTargetSpeed' ? t('targetSpeedDescription') : undefined}>
                {preferred ? `${shortcut.speed}×` : title}
              </TableCell>
              <TableCell>
                {bindings.length ? <div className="flex flex-col items-start gap-1">
                  {bindings.map((binding, index) => <KeyboardShortcut key={index} binding={binding} t={t} className="max-w-full flex-wrap"
                  keyClassName="h-auto min-h-6 min-w-6 max-w-full whitespace-normal px-2 text-xs" />)}
                </div>
                  : <span className="text-xs text-muted-foreground">{t('unassignedShortcut')}</span>}
              </TableCell>
              <TableCell>
                <Switch checked={enabled} onCheckedChange={checked => onToggle(id, checked)}
                  aria-label={`${t('shortcutEnabled')}: ${title}`} />
              </TableCell>
              <TableCell className="pl-0">
                <div className="flex justify-end gap-1 sm:gap-2">
                  <Button variant="ghost" size="icon" className="size-8 shrink-0 rounded-md text-muted-foreground" title={t('edit')}
                    aria-label={`${t('edit')}: ${title}`} onClick={() => onEdit(id)}>
                    <Pencil aria-hidden="true" className="size-3.5" />
                  </Button>
                  {custom ? (
                    <Button variant="ghost" size="icon" className="size-8 shrink-0 rounded-md text-muted-foreground" title={t('delete')}
                      aria-label={`${t('delete')}: ${title}`} onClick={() => onRemove(id)}>
                      <Trash2 aria-hidden="true" className="size-3.5" />
                    </Button>
                  ) : (
                    <RestoreDefaultsButton t={t} scope={title} iconOnly
                      description={t(id === 'toggleTargetSpeed' ? 'resetPreferredDescription' : 'resetBindingDescription')}
                      onConfirm={() => onReset(id)} />
                  )}
                </div>
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )

  return (
    <div className="@container overflow-hidden rounded-lg border">
      {renderTable(shortcuts.filter(row => row.speed === undefined), false)}
      <section aria-label={t('preferredSpeedsTitle')}>
        <div className="flex min-h-12 items-center justify-between gap-2 border-t pr-3 hover:bg-accent has-focus-visible:bg-accent has-focus-visible:outline-2 has-focus-visible:-outline-offset-2 has-focus-visible:outline-ring">
          <Button variant="ghost" className="h-auto flex-1 self-stretch justify-start rounded-none px-3 hover:bg-transparent focus-visible:ring-0 focus-visible:ring-offset-0" aria-expanded={expanded}
            aria-controls={groupId} onClick={() => setExpanded(value => !value)}>
            <ChevronDown aria-hidden="true" className={`size-4 transition-transform duration-200 ease-out motion-reduce:transition-none ${expanded ? '' : '-rotate-90'}`} />
            {t('preferredSpeedsTitle')}
          </Button>
          <Button variant="outline" size="sm" aria-label={t('addPreferredSpeed')}
            onClick={() => { setExpanded(true); onAdd() }}>
            <Plus aria-hidden="true" className="size-3.5" />{t('add')}
          </Button>
        </div>
        <ShortcutDisclosurePanel id={groupId} expanded={expanded}>
          {renderTable(shortcuts.filter(row => row.speed !== undefined), true)}
        </ShortcutDisclosurePanel>
      </section>
    </div>
  )
}
