import { getDomain } from 'tldts'
import { addBlockedSite, getSiteRule, normalizeHostname } from '../shared/site-matching'
import type { SiteRule } from '../shared/types'

export { addBlockedSite, undoBlockedSite, type BlockSiteUndo } from '../shared/site-matching'

export const getCurrentSiteHost = (url: string | undefined): string | null => {
  return normalizeHostname(url, { allowSingleLabel: true })
}

export const getSiteRuleHost = (
  hostname: string,
  siteRules: SiteRule[] = []
): string => {
  const activeRule = getSiteRule(hostname, siteRules)
  if (activeRule?.enabled) return activeRule.host
  return getSiteRule(hostname, siteRules, { includePaused: true })?.host
    ?? getDomain(hostname, { allowPrivateDomains: true }) ?? hostname
}

export class SiteRuleScopeChanged extends Error {
  constructor() { super('Site rule scope changed') }
}

export const blockCurrentSite = (rules: SiteRule[], tabHost: string, shownHost: string) => {
  if (!tabHost || normalizeHostname(tabHost, { allowSingleLabel: true }) !== tabHost) throw new Error('Invalid tab hostname')
  if (getSiteRuleHost(tabHost, rules) !== shownHost) throw new SiteRuleScopeChanged()
  return addBlockedSite(rules, shownHost)
}
