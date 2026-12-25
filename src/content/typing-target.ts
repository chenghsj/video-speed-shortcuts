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

const SPACE_CONTROLS = [
  'button',
  'summary',
  ...['button', 'checkbox', 'switch', 'radio', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'tab',
    'treeitem', 'combobox', 'listbox'].map(role => `[role="${role}"]`),
].join(',')
const ENTER_CONTROLS = `a[href],[role="link"],${SPACE_CONTROLS}`

export const isTypingElement = (target: EventTarget | null | undefined, code = ''): boolean =>
    (target instanceof HTMLInputElement &&
      (target.type !== 'range' || RANGE_NAVIGATION_CODES.has(code))) ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable === true)

// Extension APIs can see into closed roots, which retarget page events to their host.
// Chromium exposes a function; Firefox exposes a property on the element.
export const shadowRootOf = (element: Element): ShadowRoot | null => {
  if (element.shadowRoot || !(element instanceof HTMLElement)) return element.shadowRoot
  const { openOrClosedShadowRoot } = element as HTMLElement & { openOrClosedShadowRoot?: ShadowRoot | null }
  return openOrClosedShadowRoot ?? globalThis.chrome?.dom?.openOrClosedShadowRoot?.(element) ?? null
}

const deepestFocused = (element: Element | null): Element | null => {
  let focused = element
  while (focused) {
    const inner: Element | null | undefined = shadowRootOf(focused)?.activeElement
    if (!inner) break
    focused = inner
  }
  return focused
}

const focusedTarget = (event: KeyboardEvent): EventTarget | undefined => {
  const target = event.composedPath()[0]
  return target instanceof Element ? deepestFocused(target) ?? target : target
}

export const isTypingTarget = (event: KeyboardEvent): boolean =>
  isTypingElement(focusedTarget(event), event.code)

// Space and Enter operate the focused control unless another modifier is held.
export const isActivationTarget = (event: KeyboardEvent): boolean => {
  if (event.ctrlKey || event.altKey || event.metaKey) return false
  const controls = event.code === 'Space' ? SPACE_CONTROLS
    : event.code === 'Enter' || event.code === 'NumpadEnter' ? ENTER_CONTROLS : null
  if (!controls) return false
  const target = focusedTarget(event)
  return target instanceof Element && target.matches(controls)
}

export const isTypingFocused = (): boolean =>
  document.hasFocus() && isTypingElement(deepestFocused(document.activeElement))
