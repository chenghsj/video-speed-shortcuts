import { describe, expect, it } from 'vitest'
import { DEFAULT_BINDINGS, bindingFromEvent, bindingsEqual, formatBinding, formatBindingParts } from './keys'
import { mediaBinding } from './media-keys'

describe('keyboard bindings', () => {
  it('matches a selected media key to keyboard events with missing codes or legacy names', () => {
    const event = { code: 'Unidentified', key: 'MediaNextTrack', ctrlKey: false, shiftKey: false, metaKey: false, altKey: false }
    const selected = mediaBinding('MediaTrackNext')
    expect(bindingsEqual(bindingFromEvent(event), selected)).toBe(true)
    expect(bindingsEqual(bindingFromEvent({ ...event, code: '', ctrlKey: true }), selected)).toBe(false)
    expect(bindingFromEvent({ ...event, code: 'F8' }).code).toBe('F8')
    expect(bindingFromEvent({ ...event, key: 'a' }).code).toBe('')
    expect(formatBindingParts(selected, () => '下一首')).toEqual(['下一首'])
  })
  it('records physical keys from IME and full-width input and recognizes named special keys', () => {
    const record = (code: string, key: string, shiftKey = false) =>
      bindingFromEvent({ code, key, shiftKey, ctrlKey: false, altKey: false, metaKey: false })
    expect(record('KeyQ', 'ㄆ').key).toBe('q')
    expect(record('Digit2', '２').key).toBe('2')
    expect(record('Slash', 'Process', true).key).toBe('?')
    expect(record('Period', ';').key).toBe(';')
    expect(record('', 'VolumeUp').code).toBe('AudioVolumeUp')
    expect(record('Unidentified', 'BrowserForward').code).toBe('BrowserForward')
  })

  it('formats the default shortcuts', () => {
    expect(formatBinding(DEFAULT_BINDINGS.holdSpeed)).toBe('Space')
    expect(formatBinding(DEFAULT_BINDINGS.speedUp)).toBe('Shift + .')
    expect(formatBinding(DEFAULT_BINDINGS.speedDown)).toBe('Shift + ,')
    expect(formatBinding(DEFAULT_BINDINGS.speedReset)).toBe('Shift + /')
    expect(formatBinding(DEFAULT_BINDINGS.toggleTargetSpeed)).toBe('Shift + "')
    expect(formatBindingParts(DEFAULT_BINDINGS.speedUp)).toEqual(['Shift', '.'])
  })

  it('compares physical key and modifiers', () => {
    expect(bindingsEqual(DEFAULT_BINDINGS.speedUp, { ...DEFAULT_BINDINGS.speedUp })).toBe(true)
    expect(bindingsEqual(DEFAULT_BINDINGS.speedUp, DEFAULT_BINDINGS.speedDown)).toBe(false)
  })

  it('preserves the recorded character for custom keyboard layouts', () => {
    expect(
      formatBindingParts({
        code: 'Period',
        key: ';',
        ctrl: false,
        alt: false,
        shift: false,
        meta: false,
      })
    ).toEqual([';'])
  })
})
