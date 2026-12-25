import type { SiteRule, VideoSpeedSettings } from './types'

const HOSTNAME_PATTERN = /^[a-z0-9._-]+$/i
const IPV4_PATTERN = /^(?:\d{1,3}\.){3}\d{1,3}$/

const isIpv4 = (host: string): boolean => {
  if (!IPV4_PATTERN.test(host)) return false
  return host.split('.').every(part => Number(part) >= 0 && Number(part) <= 255)
}

const isIpv6 = (host: string): boolean => host.startsWith('[') && host.endsWith(']')

const isValidHostname = (host: string, allowSingleLabel: boolean): boolean => {
  if (host === 'localhost' || isIpv4(host) || isIpv6(host)) return true
  if ((!allowSingleLabel && !host.includes('.')) || !HOSTNAME_PATTERN.test(host)) return false

  return host.split('.').every(label => {
    if (!label || label.length > 63 || label.startsWith('-') || label.endsWith('-')) return false
    return true
  })
}

export const normalizeHostname = (value: unknown, { allowSingleLabel = false } = {}): string | null => {
  if (typeof value !== 'string') return null
  const input = value.trim()
  if (!input || input.includes('*')) return null

  let parsed: URL
  try {
    parsed = input.includes('://') ? new URL(input) : new URL(`https://${input}`)
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null

  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  return isValidHostname(host, allowSingleLabel) ? host : null
}

export const isSiteBlocked = (hostname: string, siteRules: SiteRule[]): boolean => {
  return getSiteRule(hostname, siteRules)?.enabled ?? false
}

// An intranet name such as "nas" must not match like a top-level domain.
// IP addresses have no subdomains.
export const coversSubdomains = (host: string): boolean =>
  host === 'localhost' || (host.includes('.') && !isIpv4(host) && !isIpv6(host))

export const getSiteRule = (
  hostname: string,
  rules: SiteRule[],
  { includePaused = false } = {}
): SiteRule | null => {
  const host = hostname.toLowerCase().replace(/\.$/, '')
  return rules
    .filter(entry => (includePaused || !entry.paused) && (host === entry.host || (coversSubdomains(entry.host) && host.endsWith(`.${entry.host}`))))
    .sort((left, right) => right.host.length - left.host.length)[0] ?? null
}

export const resolveSitePreferences = (
  hostname: string,
  rules: SiteRule[],
  defaults: Pick<VideoSpeedSettings, 'targetSpeed' | 'preferredSpeeds' | 'showIndicator'>,
  tabHostname = hostname
) => {
  const tabRule = getSiteRule(tabHostname, rules)
  const rule = hostname && hostname !== tabHostname ? getSiteRule(hostname, rules) ?? tabRule : tabRule
  const overrides = rule?.preferredSpeedOverrides
  return {
    blocked: Boolean(rule?.enabled || tabRule?.enabled),
    targetSpeed: rule?.targetSpeed ?? defaults.targetSpeed,
    preferredSpeeds: overrides
      ? defaults.preferredSpeeds.map(entry => {
          const speed = overrides[entry.id]
          return speed === undefined ? entry : { ...entry, speed }
        })
      : defaults.preferredSpeeds,
    showIndicator: rule?.showIndicator ?? defaults.showIndicator,
  }
}

export type BlockSiteUndo =
  | { host: string; kind: 'added' }
  | { host: string; kind: 'updated'; previous: Pick<SiteRule, 'enabled' | 'paused'> }

export const addBlockedSite = (
  siteRules: SiteRule[],
  host: string
): { siteRules: SiteRule[]; undo: BlockSiteUndo | null } => {
  if (isSiteBlocked(host, siteRules)) return { siteRules, undo: null }

  const exactEntry = siteRules.find(entry => entry.host === host)
  if (exactEntry) {
    return {
      siteRules: siteRules.map(entry =>
        entry.host === host ? { ...entry, enabled: true, paused: false } : entry
      ),
      undo: { host, kind: 'updated', previous: { enabled: exactEntry.enabled, paused: exactEntry.paused } },
    }
  }

  return {
    siteRules: [...siteRules, { host, enabled: true, targetSpeed: null, showIndicator: null }],
    undo: { host, kind: 'added' },
  }
}

export const undoBlockedSite = (
  siteRules: SiteRule[],
  undo: BlockSiteUndo
): SiteRule[] => {
  return siteRules.flatMap(entry => {
    if (entry.host !== undo.host) return [entry]
    if (undo.kind === 'updated') {
      return [{
        ...entry,
        enabled: entry.enabled && undo.previous.enabled,
        paused: entry.paused || undo.previous.paused,
      }]
    }
    // Remove a rule we created only while it still contains just our block.
    const hasOverrides = entry.targetSpeed != null || entry.showIndicator != null ||
      Object.keys(entry.preferredSpeedOverrides ?? {}).length > 0
    return entry.enabled && !entry.paused && !hasOverrides ? [] : [{ ...entry, enabled: false }]
  })
}
