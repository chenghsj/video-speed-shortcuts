import { Plus, Trash2, X } from 'lucide-react'
import { useId, useLayoutEffect, useRef, type RefObject } from 'react'
import { KeyboardShortcut } from '../components/keyboard-shortcut'
import { Button } from '../components/ui/button'
import type { TranslationKey } from '../shared/i18n'
import { bindingFromEvent, formatBindingParts, isModifierOnly, MAX_SHORTCUT_KEYS } from '../shared/keys'
import type { KeyBinding } from '../shared/types'

type Props = {
  bindings: (KeyBinding | null)[]
  errors: (string | null)[]
  descriptionId: string
  firstField: RefObject<HTMLInputElement | null>
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
  onChange: (bindings: (KeyBinding | null)[]) => void
}

export function ShortcutKeyFields({ bindings, errors, descriptionId, firstField, t, onChange }: Props) {
  const fieldId = useId()
  const container = useRef<HTMLDivElement>(null)
  const pendingFocus = useRef<number | null>(null)
  const slots = bindings.length ? bindings : [null]

  useLayoutEffect(() => {
    if (pendingFocus.current === null) return
    container.current?.querySelectorAll<HTMLElement>('[data-shortcut-recorder-capture]')[pendingFocus.current]?.focus()
    pendingFocus.current = null
  }, [bindings])

  const update = (index: number, key: KeyBinding | null) =>
    onChange(slots.map((existing, i) => i === index ? key : existing))

  return (
    <div ref={container} className="flex min-w-0 flex-col gap-2">
      {slots.map((binding, index) => {
        const label = t('shortcutNumber', { number: index + 1 })
        const errorId = `${fieldId}-${index}`
        const value = binding ? formatBindingParts(binding, t).join(' + ') : ''
        return (
          <div key={index} className="grid grid-cols-[minmax(0,1fr)_auto] items-center">
            <div className="relative">
              <div className="group relative">
                <input
                  ref={index === 0 ? firstField : undefined}
                  data-shortcut-recorder-capture
                  type="text"
                  readOnly
                  value={value}
                  aria-label={label}
                  aria-invalid={Boolean(errors[index]) || undefined}
                  aria-describedby={errors[index] ? `${descriptionId} ${errorId}` : descriptionId}
                  className="absolute inset-0 size-full cursor-pointer select-none rounded-lg border border-dashed bg-muted/35 text-transparent caret-transparent outline-none focus:border-ring focus:ring-2 focus:ring-ring/50 aria-invalid:border-destructive"
                  onKeyDown={event => {
                    if (event.key === 'Tab' || event.key === 'Escape' || isModifierOnly(event.nativeEvent)) return
                    event.preventDefault()
                    event.stopPropagation()
                    update(index, bindingFromEvent(event))
                  }}
                />
                <div aria-hidden="true" className="pointer-events-none relative flex min-h-20 items-center justify-center px-12 py-2 text-center">
                  {binding ? (
                    <KeyboardShortcut binding={binding} t={t} className="max-w-full flex-wrap justify-center" />
                  ) : (
                    <span className="text-sm text-muted-foreground">
                      <span className="group-focus-within:hidden">{t('idleShortcut')}</span>
                      <span className="hidden group-focus-within:inline">{t('pressShortcut')}</span>
                    </span>
                  )}
                </div>
              </div>
              <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                {value || t('unassignedShortcut')}
              </span>
              <Button variant="ghost" size="icon" className="absolute right-2 top-1/2 size-8 -translate-y-1/2 text-muted-foreground"
                disabled={!binding} title={t('clearShortcut')} aria-label={`${t('clearShortcut')} · ${label}`}
                onClick={() => update(index, null)}>
                <X aria-hidden="true" className="size-4" />
              </Button>
            </div>
            {slots.length > 1 && (
              <Button variant="ghost" size="icon" className="ml-1 size-8 text-muted-foreground"
                aria-label={t('removeShortcut', { number: index + 1 })}
                onClick={() => {
                  pendingFocus.current = 0
                  onChange(slots.filter((_, i) => i !== index))
                }}>
                <Trash2 aria-hidden="true" className="size-4" />
              </Button>
            )}
            {errors[index] && <p id={errorId} role="alert" className="col-span-full mt-1 text-xs text-destructive">{errors[index]}</p>}
          </div>
        )
      })}
      <Button variant="outline" size="sm" className="self-start" disabled={slots.length >= MAX_SHORTCUT_KEYS}
        onClick={() => {
          pendingFocus.current = slots.length
          onChange([...slots, null])
        }}>
        <Plus aria-hidden="true" className="size-4" />{t('addShortcut')}
      </Button>
    </div>
  )
}
