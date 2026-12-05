import type { KeyBinding, ShortcutAction } from './types'
import { isMediaKey, keyCode, type MediaKey } from './media-keys'

export const MAX_SHORTCUT_KEYS = 3

export const DEFAULT_BINDINGS: Record<ShortcutAction, KeyBinding> = {
  holdSpeed: { code: 'Space', key: ' ', ctrl: false, alt: false, shift: false, meta: false },
  speedUp: { code: 'Period', key: '>', ctrl: false, alt: false, shift: true, meta: false },
  speedDown: { code: 'Comma', key: '<', ctrl: false, alt: false, shift: true, meta: false },
  speedReset: { code: 'Slash', key: '/', ctrl: false, alt: false, shift: true, meta: false },
  toggleTargetSpeed: { code: 'Quote', key: '"', ctrl: false, alt: false, shift: true, meta: false },
}

type KeyEventLike = Pick<
  KeyboardEvent,
  'code' | 'key' | 'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey'
>

const NON_LATIN_KEY_TEXT = /^(?![\p{Script_Extensions=Latin}0-9])[\p{Letter}\p{Mark}\p{Decimal_Number}]/u
const LOCALIZED_PUNCTUATION = /^(?:(?!\p{ASCII})\p{Punctuation}|[！-～])$/u

const US_PUNCTUATION_KEYS = new Map<string, readonly [plain: string, shifted: string]>([
  ['Backquote', ['`', '~']],
  ['Minus', ['-', '_']],
  ['Equal', ['=', '+']],
  ['BracketLeft', ['[', '{']],
  ['BracketRight', [']', '}']],
  ['Backslash', ['\\', '|']],
  ['Semicolon', [';', ':']],
  ['Quote', ["'", '"']],
  ['Comma', [',', '<']],
  ['Period', ['.', '>']],
  ['Slash', ['/', '?']],
])

const normalizeShortcutKey = (code: string, key: string, shift: boolean): string => {
  const punctuation = US_PUNCTUATION_KEYS.get(code)
  if (!punctuation && !/^(?:Key[A-Z]|Digit[0-9])$/.test(code)) return key
  if (/^[Ａ-Ｚａ-ｚ０-９]$/u.test(key)) return key.normalize('NFKC')

  const needsPunctuationFallback = punctuation && (key === 'Dead' || LOCALIZED_PUNCTUATION.test(key))
  // Zhuyin tone marks also occur outside the Bopomofo script.
  if (key && key !== 'Process' && key !== 'Unidentified' &&
    !NON_LATIN_KEY_TEXT.test(key) && !/^[ˇˊˋ˙]$/.test(key) && !needsPunctuationFallback) return key

  if (punctuation) return punctuation[shift ? 1 : 0]
  const physicalKey = code.slice(-1)
  return shift ? physicalKey : physicalKey.toLowerCase()
}

export const bindingFromEvent = (event: KeyEventLike): KeyBinding => ({
  code: keyCode(event),
  key: normalizeShortcutKey(event.code, event.key, event.shiftKey),
  ctrl: event.ctrlKey,
  alt: event.altKey,
  shift: event.shiftKey,
  meta: event.metaKey,
})

export const bindingsEqual = (left: KeyBinding, right: KeyBinding): boolean =>
  Boolean(keyCode(left)) && keyCode(left) === keyCode(right) &&
  left.ctrl === right.ctrl &&
  left.alt === right.alt &&
  left.shift === right.shift &&
  left.meta === right.meta

export const matchesBinding = (event: KeyEventLike, binding: KeyBinding): boolean =>
  bindingsEqual(bindingFromEvent(event), binding)

const KEY_LABELS: Record<string, string> = {
  Space: 'Space',
  Period: '.',
  Comma: ',',
  Slash: '/',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  Escape: 'Esc',
}

const isDefaultBinding = (binding: KeyBinding): boolean =>
  Object.values(DEFAULT_BINDINGS).some(
    defaultBinding => bindingsEqual(binding, defaultBinding) && binding.key === defaultBinding.key
  )

export const formatBindingParts = (binding: KeyBinding, translateMedia?: (key: MediaKey) => string): string[] => {
  const code = keyCode(binding)
  return [
    binding.ctrl ? 'Ctrl' : '',
    binding.alt ? '⌥' : '',
    binding.shift ? 'Shift' : '',
    binding.meta ? '⌘' : '',
    isMediaKey(code) ? translateMedia?.(code) ?? code
    : isDefaultBinding(binding)
      ? KEY_LABELS[binding.code] ?? binding.key.toUpperCase()
      : binding.key.length === 1 && binding.key !== ' '
        ? binding.key.toUpperCase()
        : KEY_LABELS[binding.code] ?? binding.key.toUpperCase(),
  ].filter(Boolean)
}

export const formatBinding = (binding: KeyBinding): string =>
  formatBindingParts(binding).join(' + ')

export const isModifierOnly = (event: KeyboardEvent): boolean =>
  ['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)
