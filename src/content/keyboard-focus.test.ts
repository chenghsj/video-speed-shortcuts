/** @vitest-environment jsdom */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import * as settings from '../shared/settings'
import * as bootstrap from './bootstrap'

const press = (target: EventTarget, code: string, key: string) =>
  !target.dispatchEvent(new KeyboardEvent('keydown', { code, key, bubbles: true, composed: true, cancelable: true }))
const release = (target: EventTarget) =>
  target.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', key: ' ', bubbles: true, composed: true, cancelable: true }))

beforeAll(async () => {
  vi.stubGlobal('chrome', { runtime: { id: 'test', getManifest: () => ({ version: 'test' }) } })
  vi.spyOn(bootstrap, 'getTabHostname').mockResolvedValue('example.com')
  vi.spyOn(settings, 'subscribeSettings').mockImplementation(listener => {
    listener(settings.DEFAULT_SETTINGS)
    return () => {}
  })
  vi.spyOn(settings, 'getSettings').mockResolvedValue(settings.DEFAULT_SETTINGS)
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  await import('./index')
  await Promise.resolve()
})

beforeEach(() => document.body.replaceChildren(document.createElement('video')))

afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('leaves Space to a control reached with Tab but keeps it for the player after a click', () => {
  const button = document.body.appendChild(document.createElement('button'))
  press(document.body, 'Tab', 'Tab')
  button.focus()
  expect(press(button, 'Space', ' ')).toBe(false)

  button.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  expect(press(button, 'Space', ' ')).toBe(true)
  release(button)
})
