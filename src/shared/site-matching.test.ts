import { describe, expect, it } from 'vitest'
import { normalizeSettings } from './settings'
import { getSiteRule, isSiteBlocked, normalizeHostname, resolveSitePreferences } from './site-matching'

describe('site matching', () => {
  it('normalizes domains and full URLs', () => {
    expect(normalizeHostname(' HTTPS://WWW.YouTube.com/watch?v=1 ')).toBe('www.youtube.com')
    expect(normalizeHostname('localhost:3000')).toBe('localhost')
    expect(normalizeHostname('127.0.0.1')).toBe('127.0.0.1')
  })

  it('rejects unsupported or overly broad hosts', () => {
    expect(normalizeHostname('*.example.com')).toBeNull()
    expect(normalizeHostname('com')).toBeNull()
    expect(normalizeHostname('chrome://settings')).toBeNull()
  })

  it('supports intranet names and underscores without matching a whole top-level domain', () => {
    expect(normalizeHostname('http://my_site.example.com/')).toBe('my_site.example.com')
    expect(normalizeHostname('http://nas/', { allowSingleLabel: true })).toBe('nas')

    const { siteRules } = normalizeSettings({ siteRules: ['nas', 'com'] })
    expect(isSiteBlocked('nas', siteRules)).toBe(true)
    expect(isSiteBlocked('youtube.com', siteRules)).toBe(false)
  })

  it('matches the host and its subdomains without matching similar names', () => {
    const siteRules = [{ host: 'youtube.com', enabled: true, targetSpeed: null, showIndicator: null }]

    expect(isSiteBlocked('youtube.com', siteRules)).toBe(true)
    expect(isSiteBlocked('music.youtube.com', siteRules)).toBe(true)
    expect(isSiteBlocked('notyoutube.com', siteRules)).toBe(false)
    expect(isSiteBlocked('youtube.com', [
      { host: 'youtube.com', enabled: false, targetSpeed: null, showIndicator: null },
    ])).toBe(false)
  })

  it('uses the most specific site rule for blocking and preferences', () => {
    const rules = [
      { host: 'example.com', enabled: true, targetSpeed: null, showIndicator: null },
      { host: 'video.example.com', enabled: false, targetSpeed: 1.5, showIndicator: false },
    ]

    expect(getSiteRule('watch.video.example.com', rules)?.host).toBe('video.example.com')
    expect(isSiteBlocked('watch.video.example.com', rules)).toBe(false)
    expect(resolveSitePreferences('watch.video.example.com', rules, {
      targetSpeed: 2,
      preferredSpeeds: [],
      showIndicator: true,
    })).toEqual({ blocked: false, targetSpeed: 1.5, preferredSpeeds: [], showIndicator: false })
  })

  it('resolves each shortcut by ID and inherits current general speeds independently', () => {
    const settings = normalizeSettings({
      preferredSpeeds: [
        { id: 'preferred-speed:q', speed: 2.75, enabled: false },
        { id: 'preferred-speed:w', speed: 2.75 },
      ],
      siteRules: [
        { host: 'example.com', enabled: false, targetSpeed: 1.5, preferredSpeedOverrides: { 'preferred-speed:q': 1.25 } },
        { host: 'video.example.com', enabled: false },
      ],
    })
    const resolved = (host: string) => resolveSitePreferences(host, settings.siteRules, settings)
    expect(resolved('www.example.com')).toMatchObject({
      targetSpeed: 1.5,
      preferredSpeeds: [{ id: 'preferred-speed:q', speed: 1.25, enabled: false }, { id: 'preferred-speed:w', speed: 2.75 }],
    })
    for (const host of ['video.example.com', 'other.example']) {
      expect(resolved(host).targetSpeed).toBe(settings.targetSpeed)
      expect(resolved(host).preferredSpeeds).toEqual(settings.preferredSpeeds)
    }
    const removed = normalizeSettings({ ...settings, preferredSpeeds: [settings.preferredSpeeds[1]] })
    expect(removed.siteRules.find(rule => rule.host === 'example.com')).not.toHaveProperty('preferredSpeedOverrides')
  })

  it('stops shortcuts in embedded players when the tab or player is disabled', () => {
    const options = normalizeSettings({
      siteRules: [
        { host: 'example.com', enabled: true },
        { host: 'allowed.example.com', enabled: false },
        { host: 'player.test', enabled: false, targetSpeed: 2.25 },
        { host: 'blocked.player.test', enabled: true },
      ],
    })
    const player = (frame: string, tab: string) => resolveSitePreferences(frame, options.siteRules, options, tab)
    expect(player('player.test', 'www.example.com').blocked).toBe(true)
    expect(player('blocked.player.test', 'allowed.example.com').blocked).toBe(true)
    expect(player('', 'www.example.com').blocked).toBe(true)
    expect(player('player.test', 'allowed.example.com')).toMatchObject({ blocked: false, targetSpeed: 2.25 })
  })

  it('uses the tab preview for embedded players until an active player rule takes precedence', () => {
    const settings = normalizeSettings({
      targetSpeed: 3.25,
      preferredSpeeds: [{ id: 'preferred-speed:lecture', speed: 3 }],
      siteRules: [
        { host: 'courses.example', enabled: false, targetSpeed: 1.5, showIndicator: false,
          preferredSpeedOverrides: { 'preferred-speed:lecture': 1.75 } },
        { host: 'paused.example', paused: true, enabled: true },
        { host: 'custom.example', enabled: false, targetSpeed: 2.25 },
      ],
    })
    const resolve = (host: string) => resolveSitePreferences(host, settings.siteRules, settings, 'courses.example')
    for (const host of ['cdn.example', 'paused.example']) {
      expect(resolve(host)).toEqual(resolve('courses.example'))
      expect(resolve(host)).toMatchObject({ blocked: false, targetSpeed: 1.5, showIndicator: false, preferredSpeeds: [{ speed: 1.75 }] })
    }
    expect(resolve('custom.example')).toMatchObject({ targetSpeed: 2.25, showIndicator: true, preferredSpeeds: [{ speed: 3 }] })
  })

  it('skips paused rules for blocking, every speed override, and hints', () => {
    const settings = normalizeSettings({
      preferredSpeeds: [{ id: 'preferred-speed:lecture', speed: 3 }],
      siteRules: [{
        host: 'video.example.com', paused: true, enabled: true, targetSpeed: 2.25,
        preferredSpeedOverrides: { 'preferred-speed:lecture': 1.5 }, showIndicator: false,
      }],
    })
    const [paused] = settings.siteRules
    const host = 'watch.video.example.com'
    expect(resolveSitePreferences(host, [paused], settings)).toEqual({
      blocked: false, targetSpeed: settings.targetSpeed, preferredSpeeds: settings.preferredSpeeds, showIndicator: true,
    })
    expect(resolveSitePreferences('player.test', [paused], settings, host).blocked).toBe(false)

    const parent = { host: 'example.com', enabled: false, targetSpeed: 1.75, showIndicator: true }
    expect(getSiteRule(host, [paused, parent])).toEqual(parent)
    expect(isSiteBlocked(host, [paused, { ...parent, enabled: true }])).toBe(true)
    expect(resolveSitePreferences(host, [paused, parent], settings).targetSpeed).toBe(1.75)
    const resumed = { ...paused, paused: false }
    expect(resolveSitePreferences(host, [resumed, parent], settings)).toMatchObject({
      blocked: true, targetSpeed: 2.25, preferredSpeeds: [{ speed: 1.5 }], showIndicator: false,
    })
  })
})
