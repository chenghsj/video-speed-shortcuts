const RANGE_NAVIGATION_CODES = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
])

export const isTypingElement = (target: EventTarget | null | undefined, code = ''): boolean =>
    (target instanceof HTMLInputElement &&
      (target.type !== 'range' || RANGE_NAVIGATION_CODES.has(code))) ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable === true)

export const isTypingTarget = (event: KeyboardEvent): boolean =>
  isTypingElement(event.composedPath()[0], event.code)

export const isTypingFocused = (): boolean => {
  if (!document.hasFocus()) return false
  let focused = document.activeElement
  while (focused?.shadowRoot?.activeElement) focused = focused.shadowRoot.activeElement
  return isTypingElement(focused)
}
