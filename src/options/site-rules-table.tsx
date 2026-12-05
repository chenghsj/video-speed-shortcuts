import {
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Globe2,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '../components/ui/card'
import { Checkbox } from '../components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../components/ui/dialog'
import { Input } from '../components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../components/ui/select'
import { Switch } from '../components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../components/ui/table'
import type { TranslationKey } from '../shared/i18n'
import {
  createSiteSpeedDraft, isSiteSpeedDraftValid, siteSpeedChanges, SiteSpeedFields, type SiteSpeedDraft,
} from './site-speed-fields'
import type { SpeedShortcut } from '../shared/shortcuts'
import type { SiteRule } from '../shared/types'
import { SiteRuleDialog } from './site-rule-dialog'
import type { NewSiteRule, SiteRuleEdit } from './editor'
import { SiteSpeedPreview } from './site-speed-preview'

type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string
type StatusFilter = 'all' | 'active' | 'paused'
type SortKey = 'host' | 'status'
type SortDirection = 'asc' | 'desc'

type SiteRulesTableProps = {
  active: boolean
  entries: SiteRule[]
  minimumSpeed: number
  shortcuts: SpeedShortcut[]
  t: Translate
  onAdd: (hosts: string, rule: NewSiteRule) => Promise<void>
  onPatch: (host: string, changes: SiteRuleEdit) => Promise<boolean>
  onPatchMany: (hosts: string[], changes: Partial<Omit<SiteRule, 'host'>>) => Promise<boolean>
  onRemove: (hosts: string[]) => void
}

const RuleSpeedControl = ({ entry, minimumSpeed, shortcuts, t, onPatch }: {
  entry: SiteRule
  minimumSpeed: number
  shortcuts: SpeedShortcut[]
  t: Translate
  onPatch: (changes: SiteRuleEdit) => Promise<boolean>
}) => {
  const [open, setOpen] = useState(false)
  const [edits, setEdits] = useState<SiteSpeedDraft>({})
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const draft = { ...createSiteSpeedDraft(entry), ...edits }
  const count = Object.keys(entry.preferredSpeedOverrides ?? {}).length + Number(entry.targetSpeed != null)
  const summary = count ? t('siteSpeedsCustomized', { count }) : t('followGeneralSettings')
  const valid = isSiteSpeedDraftValid(draft, minimumSpeed, shortcuts)

  return (
    <Dialog open={open} onOpenChange={next => {
      if (saving) return
      if (next) {
        setEdits({})
        setSaveFailed(false)
      }
      setOpen(next)
    }}>
      <div className={`flex gap-2 ${shortcuts.length === 1 ? 'w-fit max-w-full items-center' : 'items-start'}`}>
        <SiteSpeedPreview entry={entry} shortcuts={shortcuts} t={t} />
        <DialogTrigger asChild>
          <Button variant="ghost" size="icon" className="size-7 shrink-0 text-muted-foreground"
            title={t('edit')} aria-label={`${t('edit')} · ${entry.host} · ${t('preferredSpeedsTitle')} · ${summary}`}>
            <Pencil aria-hidden="true" className="size-3.5" />
          </Button>
        </DialogTrigger>
      </div>
      <DialogContent showCloseButton={false} className="max-h-[calc(100vh-2rem)] overflow-y-auto p-4 sm:max-w-xl sm:p-6">
        <DialogHeader>
          <DialogTitle className="wrap-anywhere">{t('siteSpeedsForHost', { host: entry.host })}</DialogTitle>
          <DialogDescription className="text-xs">{t('siteSpeedInheritHint')}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4" onSubmit={async event => {
          event.preventDefault()
          if (!valid || saving) return
          setSaving(true)
          setSaveFailed(false)
          const saved = await onPatch(latest => siteSpeedChanges({ ...createSiteSpeedDraft(latest), ...edits }))
          setSaving(false)
          if (saved) setOpen(false)
          else setSaveFailed(true)
        }}>
          <SiteSpeedFields shortcuts={shortcuts} draft={draft} minimumSpeed={minimumSpeed} t={t} disabled={saving} showSectionHeader={false}
            onChange={(id, value) => setEdits(current => ({ ...current, [id]: value }))} />
          {saveFailed && <p role="alert" className="text-sm text-destructive">{t('saveFailed')}</p>}
          <DialogFooter>
            <Button variant="outline" disabled={saving} onClick={() => setOpen(false)}>{t('cancel')}</Button>
            <Button type="submit" disabled={!valid || saving}>{t('save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

const sortEntries = (
  entries: SiteRule[],
  key: SortKey,
  direction: SortDirection
): SiteRule[] => {
  const multiplier = direction === 'asc' ? 1 : -1
  return [...entries].sort((left, right) => {
    const comparison = key === 'host'
      ? left.host.localeCompare(right.host, undefined, { numeric: true, sensitivity: 'base' })
      : Number(Boolean(left.paused)) - Number(Boolean(right.paused))
    return comparison * multiplier || left.host.localeCompare(right.host)
  })
}

const SortIcon = ({ active, direction }: { active: boolean; direction: SortDirection }) => {
  if (!active) return <ChevronsUpDown aria-hidden="true" className="size-3.5" />
  return direction === 'asc'
    ? <ChevronUp aria-hidden="true" className="size-3.5" />
    : <ChevronDown aria-hidden="true" className="size-3.5" />
}

export const getSelectedSiteRules = (
  entries: SiteRule[],
  selectedHosts: Iterable<string>
): SiteRule[] => {
  const entriesByHost = new Map(entries.map(entry => [entry.host, entry]))
  return [...selectedHosts]
    .map(host => entriesByHost.get(host))
    .filter((entry): entry is SiteRule => Boolean(entry))
}

export const SiteRulesTable = ({
  active,
  entries,
  minimumSpeed,
  shortcuts,
  t,
  onAdd,
  onPatch,
  onPatchMany,
  onRemove,
}: SiteRulesTableProps) => {
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [sortKey, setSortKey] = useState<SortKey>('host')
  const [sortDirection, setSortDirection] = useState<SortDirection>('asc')
  const [isEditing, setIsEditing] = useState(false)
  const [isAddOpen, setIsAddOpen] = useState(false)
  const [isDeleteConfirming, setIsDeleteConfirming] = useState(false)
  const [isBatchEditOpen, setIsBatchEditOpen] = useState(false)
  const [selectedHosts, setSelectedHosts] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    setIsDeleteConfirming(false)
  }, [query, statusFilter])

  useEffect(() => {
    if (active) return
    setIsEditing(false)
    setIsBatchEditOpen(false)
    setSelectedHosts(new Set())
    setIsDeleteConfirming(false)
  }, [active])

  useEffect(() => {
    const existingHosts = new Set(entries.map(entry => entry.host))
    setSelectedHosts(current => {
      const next = new Set([...current].filter(host => existingHosts.has(host)))
      return next.size === current.size ? current : next
    })
  }, [entries])

  const filteredEntries = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    const matchingEntries = entries.filter(entry => {
      const matchesName = !normalizedQuery || entry.host.toLocaleLowerCase().includes(normalizedQuery)
      const matchesStatus = statusFilter === 'all'
        || (statusFilter === 'active' && !entry.paused)
        || (statusFilter === 'paused' && entry.paused)
      return matchesName && matchesStatus
    })
    return sortEntries(matchingEntries, sortKey, sortDirection)
  }, [entries, query, sortDirection, sortKey, statusFilter])

  const visibleHosts = filteredEntries.map(entry => entry.host)
  const selectedCount = selectedHosts.size
  const selectedEntries = getSelectedSiteRules(entries, selectedHosts)
  const allVisibleSelected = visibleHosts.length > 0
    && visibleHosts.every(host => selectedHosts.has(host))
  const someVisibleSelected = visibleHosts.some(host => selectedHosts.has(host))
  const filtersActive = Boolean(query.trim()) || statusFilter !== 'all'

  const changeSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection(direction => direction === 'asc' ? 'desc' : 'asc')
      return
    }
    setSortKey(key)
    setSortDirection('asc')
  }

  const ariaSort = (key: SortKey): 'ascending' | 'descending' | 'none' => {
    if (sortKey !== key) return 'none'
    return sortDirection === 'asc' ? 'ascending' : 'descending'
  }

  const exitEditing = () => {
    setIsEditing(false)
    setIsBatchEditOpen(false)
    setSelectedHosts(new Set())
    setIsDeleteConfirming(false)
  }

  const toggleHost = (host: string, checked: boolean) => {
    setSelectedHosts(current => {
      const next = new Set(current)
      if (checked) next.add(host)
      else next.delete(host)
      return next
    })
    setIsDeleteConfirming(false)
  }

  const toggleAllVisible = (checked: boolean) => {
    setSelectedHosts(current => {
      const next = new Set(current)
      for (const host of visibleHosts) {
        if (checked) next.add(host)
        else next.delete(host)
      }
      return next
    })
    setIsDeleteConfirming(false)
  }

  return (
    <>
      <Card className="bg-card/85 backdrop-blur-xl">
        <CardHeader className="p-4 pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
                <Globe2 aria-hidden="true" className="size-4 text-primary" />
                {t('siteRules')}
              </h2>
              <CardDescription className="mt-1">{t('siteRulesDescription')}</CardDescription>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-1.5">
              {!isEditing ? (
                <>
                  <Button variant="outline" size="sm" onClick={() => setIsAddOpen(true)}>
                    <Plus aria-hidden="true" className="size-3.5" />
                    {t('add')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => setIsEditing(true)}>
                    <Pencil aria-hidden="true" className="size-3.5" />
                    {t('edit')}
                  </Button>
                </>
              ) : isDeleteConfirming ? (
                <div
                  className="flex items-center gap-1"
                  role="group"
                  aria-label={t('deleteSelectedSites', { count: selectedCount })}
                >
                  <span className="mr-1 text-xs font-medium tabular-nums text-foreground">
                    {t('confirmDeleteSites', { count: selectedCount })}
                  </span>
                  <Button
                    autoFocus
                    variant="ghost"
                    size="icon"
                    className="size-8 text-muted-foreground"
                    onClick={() => setIsDeleteConfirming(false)}
                    aria-label={t('cancel')}
                    title={t('cancel')}
                  >
                    <X aria-hidden="true" className="size-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="size-8 text-destructive hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => {
                      onRemove([...selectedHosts])
                      exitEditing()
                    }}
                    aria-label={t('confirm')}
                    title={t('confirm')}
                  >
                    <Check aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={selectedCount === 0}
                    onClick={() => setIsBatchEditOpen(true)}
                    aria-label={t('editSelectedSites', { count: selectedCount })}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                    {t('edit')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    disabled={selectedCount === 0}
                    onClick={() => setIsDeleteConfirming(true)}
                    aria-label={t('deleteSelectedSites', { count: selectedCount })}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    {t('delete')}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={exitEditing}>
                    <Check aria-hidden="true" className="size-3.5" />
                    {t('done')}
                  </Button>
                </>
              )}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-3 p-4 pt-0">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
              <div className="relative min-w-0 flex-1 sm:max-w-sm">
                <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  type="search"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  placeholder={t('filterSiteRules')}
                  aria-label={t('filterSiteRules')}
                  className="h-9 pl-8"
                />
              </div>
              <Select value={statusFilter} onValueChange={value => setStatusFilter(value as StatusFilter)}>
                <SelectTrigger className="h-9 w-full sm:w-44" aria-label={t('filterByStatus')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('allStatuses')}</SelectItem>
                  <SelectItem value="active">{t('ruleActive')}</SelectItem>
                  <SelectItem value="paused">{t('rulePaused')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center justify-between gap-3 sm:justify-end">
              <span className="text-xs tabular-nums text-muted-foreground" aria-live="polite" aria-atomic="true">
                {isEditing && selectedCount > 0
                  ? t('selectedSitesCount', { count: selectedCount })
                  : t('siteRulesCount', { shown: filteredEntries.length, total: entries.length })}
              </span>
              {filtersActive ? (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setQuery('')
                    setStatusFilter('all')
                  }}
                >
                  <X aria-hidden="true" className="size-3.5" />
                  {t('clearFilters')}
                </Button>
              ) : null}
            </div>
          </div>

          <div className="max-h-[22rem] overflow-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible">
            <Table className="min-w-[54rem] table-fixed">
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
                <TableRow className="hover:bg-card">
                  <TableHead className="w-32 pl-4" aria-sort={ariaSort('status')}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="-ml-2 h-8 px-2"
                      onClick={() => changeSort('status')}
                    >
                      <span>{t('applyRule')}</span>
                      <SortIcon active={sortKey === 'status'} direction={sortDirection} />
                    </Button>
                  </TableHead>
                  {isEditing ? (
                    <TableHead
                      className="w-12 cursor-pointer p-0"
                      onClick={() => toggleAllVisible(!allVisibleSelected)}
                    >
                      <div className="flex size-11 items-center justify-center">
                        <Checkbox
                          checked={allVisibleSelected || (someVisibleSelected && 'indeterminate')}
                          onCheckedChange={checked => toggleAllVisible(checked === true)}
                          onClick={event => event.stopPropagation()}
                          aria-label={t('selectAllSites')}
                        />
                      </div>
                    </TableHead>
                  ) : null}
                  <TableHead aria-sort={ariaSort('host')}>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="-ml-2 h-8 px-2"
                      onClick={() => changeSort('host')}
                    >
                      {t('siteName')}
                      <SortIcon active={sortKey === 'host'} direction={sortDirection} />
                    </Button>
                  </TableHead>
                  <TableHead className="w-28">{t('siteShortcuts')}</TableHead>
                  <TableHead className="w-72">
                    <span className="block">{t('preferredSpeedsTitle')}</span>
                    <span className="block text-[11px] font-normal text-muted-foreground">
                      {t('generalSpeed')} → {t('siteSpeed')}
                    </span>
                  </TableHead>
                  <TableHead className="w-48">{t('indicator')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {entries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={isEditing ? 6 : 5} className="h-24 text-center text-muted-foreground">
                      {t('siteRulesEmpty')}
                    </TableCell>
                  </TableRow>
                ) : filteredEntries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={isEditing ? 6 : 5} className="h-24 text-center text-muted-foreground">
                      <div className="space-y-1">
                        <p>{t('siteRulesNoResults')}</p>
                        <Button
                          variant="link"
                          size="sm"
                          onClick={() => {
                            setQuery('')
                            setStatusFilter('all')
                          }}
                        >
                          {t('clearFilters')}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredEntries.map(entry => {
                    const selected = selectedHosts.has(entry.host)
                    return (
                      <TableRow key={entry.host} data-state={selected ? 'selected' : undefined}>
                        <TableCell className="h-14 pl-4">
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={!entry.paused}
                              onCheckedChange={active => onPatch(entry.host, { paused: !active })}
                              aria-label={t('applySiteRule', { host: entry.host })}
                            />
                            <span className="text-xs text-muted-foreground max-sm:hidden">
                              {t(entry.paused ? 'rulePaused' : 'ruleActive')}
                            </span>
                          </div>
                        </TableCell>
                        {isEditing ? (
                          <TableCell
                            className="h-11 w-12 cursor-pointer p-0"
                            onClick={() => toggleHost(entry.host, !selected)}
                          >
                            <div className="flex size-11 items-center justify-center">
                              <Checkbox
                                checked={selected}
                                onCheckedChange={checked => toggleHost(entry.host, checked === true)}
                                onClick={event => event.stopPropagation()}
                                aria-label={t('selectSite', { host: entry.host })}
                              />
                            </div>
                          </TableCell>
                        ) : null}
                        <TableCell className="h-14 overflow-hidden font-medium">
                          <span className="block truncate" title={entry.host}>{entry.host}</span>
                          <span className="block truncate text-[11px] font-normal text-muted-foreground">
                            {t('includesSubdomains')}
                          </span>
                        </TableCell>
                        <TableCell className="h-14">
                          <Switch
                            className="flex"
                            checked={!entry.enabled}
                            onCheckedChange={shortcutsEnabled => onPatch(entry.host, { enabled: !shortcutsEnabled })}
                            aria-label={`${t('siteShortcuts')} · ${entry.host}`}
                          />
                        </TableCell>
                        <TableCell className="h-14">
                          {entry.enabled ? (
                            <span className="text-xs text-muted-foreground">{t('blockSiteShortcuts')}</span>
                          ) : (
                            <RuleSpeedControl
                              entry={entry}
                              minimumSpeed={minimumSpeed}
                              shortcuts={shortcuts}
                              t={t}
                              onPatch={changes => onPatch(entry.host, changes)}
                            />
                          )}
                        </TableCell>
                        <TableCell className="h-14">
                          <div className={entry.enabled ? 'opacity-45' : ''}>
                            <Select
                              disabled={entry.enabled}
                              value={entry.showIndicator == null ? 'inherit' : entry.showIndicator ? 'show' : 'hide'}
                              onValueChange={value => onPatch(entry.host, {
                                showIndicator: value === 'inherit' ? null : value === 'show',
                              })}
                            >
                              <SelectTrigger className="h-8 w-40" aria-label={`${t('indicator')}: ${entry.host}`}>
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="inherit">{t('followGeneralSettings')}</SelectItem>
                                <SelectItem value="show">{t('show')}</SelectItem>
                                <SelectItem value="hide">{t('hide')}</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {isAddOpen && (
        <SiteRuleDialog mode="add" minimumSpeed={minimumSpeed} shortcuts={shortcuts} t={t}
          onClose={() => setIsAddOpen(false)} onSaved={() => setIsAddOpen(false)} onAdd={onAdd} />
      )}
      {isBatchEditOpen && selectedEntries.length > 0 && (
        <SiteRuleDialog mode="batch" entries={selectedEntries} minimumSpeed={minimumSpeed} shortcuts={shortcuts} t={t}
          onClose={() => setIsBatchEditOpen(false)} onSaved={exitEditing}
          onApply={changes => onPatchMany(selectedEntries.map(entry => entry.host), changes)} />
      )}
    </>
  )
}
