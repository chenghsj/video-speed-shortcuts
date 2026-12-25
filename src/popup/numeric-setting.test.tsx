/** @vitest-environment jsdom */

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { NumericSetting } from './numeric-setting'

let root: Root | undefined

beforeAll(() => {
  ;(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

afterEach(() => {
  act(() => root?.unmount())
  document.body.replaceChildren()
})

const renderMaximum = (value: number) => {
  const container = document.body.appendChild(document.createElement('div'))
  const onCommit = vi.fn()
  root = createRoot(container)
  act(() => root?.render(
    <NumericSetting id="maximum" setting="maximumSpeed" label="Maximum" value={value} onCommit={onCommit} />
  ))
  const input = container.querySelector('input')!
  const type = (text: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  return { input, onCommit, type }
}

it('shows the saved limit when an out-of-range draft leaves the value unchanged', () => {
  const { input, onCommit, type } = renderMaximum(4)
  type('10')
  act(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
  expect(input.value).toBe('4')
  expect(onCommit).not.toHaveBeenCalled()
})

it('commits a changed value with Enter', () => {
  const { input, onCommit, type } = renderMaximum(2)
  type('3')
  act(() => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })))
  expect(onCommit).toHaveBeenCalledExactlyOnceWith(3)
})
