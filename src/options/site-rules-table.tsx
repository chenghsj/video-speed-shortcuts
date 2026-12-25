import {
  Check,
  ChevronDown,
  ChevronUp,
  ChevronsUpDown,
  Globe2,
  Info,
  ListChecks,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '../components/ui/button'
import { Card, CardContent, CardDescription, CardHeader } from '../components/ui/card'
import { Checkbox } from '../components/ui/checkbox'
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
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip'
import type { TranslationKey } from '../shared/i18n'
import type { SpeedShortcut } from '../shared/shortcuts'
import { coversSubdomains } from '../shared/site-matching'
import type { SiteRule } from '../shared/types'
import { DeleteSiteRulesDialog } from './delete-site-rules-dialog'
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
  generalIndicator: boolean
  shortcuts: SpeedShortcut[]
  t: Translate
  onAdd: (hosts: string, rule: NewSiteRule) => Promise<string[]>
  onPatch: (host: string, changes: SiteRuleEdit) => Promise<boolean>
  onPatchMany: (hosts: string[], changes: SiteRuleEdit) => Promise<boolean>
  onRemove: (hosts: string[]) => void
}

const HeaderWithHint = ({ label, hint }: { label: string; hint: string }) => (
  <TooltipProvider>
    <Tooltip>
      <TooltipTrigger type="button"
        className="inline-flex cursor-help items-center gap-1 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        {label}
        <Info aria-hidden="true" className="size-3.5 text-muted-foreground" />
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4} collisionPadding={8}>{hint}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
)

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

export const SiteRulesTable = ({
  active,
  entries,
  minimumSpeed,
  generalIndicator,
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
  const [deletingHosts, setDeletingHosts] = useState<string[]>([])
  const [editingHost, setEditingHost] = useState<string | null>(null)
  const [addedHosts, setAddedHosts] = useState<string[]>([])
  const [isBatchEditOpen, setIsBatchEditOpen] = useState(false)
  const [selectedHosts, setSelectedHosts] = useState<Set<string>>(() => new Set())
  const addButton = useRef<HTMLButtonElement>(null)
  const tableBody = useRef<HTMLTableSectionElement>(null)

  useEffect(() => {
    if (!addedHosts.length) return
    tableBody.current?.querySelector('[data-added]')?.scrollIntoView?.({ block: 'nearest' })
    const timer = setTimeout(() => setAddedHosts([]), 4000)
    return () => clearTimeout(timer)
  }, [addedHosts])

  useEffect(() => {
    if (active) return
    setIsEditing(false)
    setIsBatchEditOpen(false)
    setSelectedHosts(new Set())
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

  const editingEntry = entries.find(entry => entry.host === editingHost)
  const visibleHosts = filteredEntries.map(entry => entry.host)
  // Actions never touch a selected site that the current filters hide.
  const selectedEntries = filteredEntries.filter(entry => selectedHosts.has(entry.host))
  const selectedCount = selectedEntries.length
  const allVisibleSelected = visibleHosts.length > 0
    && visibleHosts.every(host => selectedHosts.has(host))
  const someVisibleSelected = visibleHosts.some(host => selectedHosts.has(host))
  const filtersActive = Boolean(query.trim()) || statusFilter !== 'all'

  const clearFilters = () => {
    setQuery('')
    setStatusFilter('all')
  }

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
  }

  const toggleHost = (host: string, checked: boolean) => {
    setSelectedHosts(current => {
      const next = new Set(current)
      if (checked) next.add(host)
      else next.delete(host)
      return next
    })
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
                  <Button ref={addButton} variant="outline" size="sm" onClick={() => setIsAddOpen(true)}>
                    <Plus aria-hidden="true" className="size-3.5" />
                    {t('add')}
                  </Button>
                  <Button variant="ghost" size="sm" disabled={entries.length === 0} onClick={() => setIsEditing(true)}>
                    <ListChecks aria-hidden="true" className="size-3.5" />
                    {t('selectSites')}
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={selectedCount === 0}
                    onClick={() => setIsBatchEditOpen(true)}
                  >
                    <Pencil aria-hidden="true" className="size-3.5" />
                    {t('editSelected')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                    disabled={selectedCount === 0}
                    onClick={() => setDeletingHosts(selectedEntries.map(entry => entry.host))}
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    {t('deleteSelected')}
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
                  onClick={clearFilters}
                >
                  <X aria-hidden="true" className="size-3.5" />
                  {t('clearFilters')}
                </Button>
              ) : null}
            </div>
          </div>

          <div className="max-h-[22rem] overflow-auto rounded-lg border [&_[data-slot=table-container]]:overflow-visible">
            <Table className="min-w-[56rem] table-fixed">
              <TableHeader className="sticky top-0 z-10 bg-card shadow-[0_1px_0_var(--border)]">
                <TableRow className="hover:bg-card">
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
                  <TableHead className={`w-32 ${isEditing ? '' : 'pl-4'}`} aria-sort={ariaSort('status')}>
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
                  <TableHead className="w-24">{t('siteShortcuts')}</TableHead>
                  <TableHead className="w-64 pr-6">
                    <HeaderWithHint label={t('preferredSpeedsTitle')} hint={`${t('generalSpeed')} → ${t('siteSpeed')}`} />
                  </TableHead>
                  <TableHead className="w-48">
                    <HeaderWithHint label={t('indicator')} hint={t('indicatorTiming')} />
                  </TableHead>
                  {!isEditing && <TableHead className="w-20"><span className="sr-only">{t('actions')}</span></TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody ref={tableBody}>
                {entries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                      {t('siteRulesEmpty')}
                    </TableCell>
                  </TableRow>
                ) : filteredEntries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="h-24 text-center text-muted-foreground">
                      <div className="space-y-1">
                        <p>{t('siteRulesNoResults')}</p>
                        <Button
                          variant="link"
                          size="sm"
                          onClick={clearFilters}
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
                      <TableRow key={entry.host} data-state={selected ? 'selected' : undefined}
                        data-added={addedHosts.includes(entry.host) || undefined}
                        className="scroll-mt-12 data-added:bg-primary/10">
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
                        <TableCell className={`h-14 ${isEditing ? '' : 'pl-4'}`}>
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
                        <TableCell className="h-14 overflow-hidden font-medium">
                          <span className="block truncate" title={entry.host}>{entry.host}</span>
                          <span className="block truncate text-[11px] font-normal text-muted-foreground">
                            {t(coversSubdomains(entry.host) ? 'includesSubdomains' : 'exactHostOnly')}
                          </span>
                        </TableCell>
                        <TableCell className={`h-14 text-xs ${entry.enabled ? 'text-muted-foreground' : ''}`}>
                          {t(entry.enabled ? 'blockedSiteEnabled' : 'shortcutEnabled')}
                        </TableCell>
                        {entry.enabled ? (
                          <>
                            <TableCell className="h-14 text-muted-foreground">—</TableCell>
                            <TableCell className="h-14 text-muted-foreground">—</TableCell>
                          </>
                        ) : (
                          <>
                            <TableCell className="h-14 pr-6">
                              <SiteSpeedPreview entry={entry} shortcuts={shortcuts} t={t} />
                            </TableCell>
                            <TableCell className="h-14 text-xs">
                              {entry.showIndicator == null
                                ? <span className="text-muted-foreground">
                                    {t('inheritedIndicator', { value: t(generalIndicator ? 'show' : 'hide') })}
                                  </span>
                                : t(entry.showIndicator ? 'show' : 'hide')}
                            </TableCell>
                          </>
                        )}
                        {!isEditing && (
                          <TableCell className="h-14 px-0">
                            <Button variant="ghost" size="icon" className="size-8 text-muted-foreground"
                              title={t('edit')} aria-label={t('editSiteRule', { host: entry.host })}
                              onClick={() => setEditingHost(entry.host)}>
                              <Pencil aria-hidden="true" className="size-3.5" />
                            </Button>
                            <Button variant="ghost" size="icon"
                              className="size-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                              title={t('delete')} aria-label={`${t('delete')} · ${entry.host}`}
                              onClick={() => setDeletingHosts([entry.host])}>
                              <Trash2 aria-hidden="true" className="size-3.5" />
                            </Button>
                          </TableCell>
                        )}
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
        <SiteRuleDialog mode="add" minimumSpeed={minimumSpeed} generalIndicator={generalIndicator} shortcuts={shortcuts} t={t}
          fallbackFocus={addButton} onClose={() => setIsAddOpen(false)} onAdd={onAdd}
          onSaved={hosts => {
            setIsAddOpen(false)
            clearFilters()
            setAddedHosts(hosts)
          }} />
      )}
      {editingEntry && (
        <SiteRuleDialog mode="edit" entry={editingEntry} minimumSpeed={minimumSpeed} generalIndicator={generalIndicator} shortcuts={shortcuts} t={t}
          fallbackFocus={addButton} onClose={() => setEditingHost(null)} onSaved={() => setEditingHost(null)}
          onApply={changes => onPatch(editingEntry.host, changes)} />
      )}
      {deletingHosts.length > 0 && (
        <DeleteSiteRulesDialog hosts={deletingHosts} t={t} fallbackFocus={addButton}
          onClose={() => setDeletingHosts([])}
          onConfirm={() => {
            onRemove(deletingHosts)
            setDeletingHosts([])
            exitEditing()
          }} />
      )}
      {isBatchEditOpen && selectedEntries.length > 0 && (
        <SiteRuleDialog mode="batch" entries={selectedEntries} minimumSpeed={minimumSpeed} generalIndicator={generalIndicator} shortcuts={shortcuts} t={t}
          fallbackFocus={addButton} onClose={() => setIsBatchEditOpen(false)} onSaved={exitEditing}
          onApply={changes => onPatchMany(selectedEntries.map(entry => entry.host), changes)} />
      )}
    </>
  )
}
