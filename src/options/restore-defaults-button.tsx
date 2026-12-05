import { RotateCcw } from 'lucide-react'
import { Popover } from 'radix-ui'
import { useRef } from 'react'
import { Button } from '../components/ui/button'
import type { TranslationKey } from '../shared/i18n'

type Props = {
  t: (key: TranslationKey) => string
  scope: string
  description: string
  iconOnly?: boolean
  onConfirm: () => void
}

export function RestoreDefaultsButton({ t, scope, description, iconOnly = false, onConfirm }: Props) {
  const cancelButton = useRef<HTMLButtonElement>(null)
  const confirmed = useRef(false)
  const reset = t('reset')
  const label = `${reset} · ${scope}`

  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button variant="ghost" size={iconOnly ? 'icon' : 'sm'}
          className={iconOnly ? 'size-8 shrink-0 rounded-md text-muted-foreground' : 'h-8 shrink-0 px-2 text-muted-foreground hover:text-foreground'}
          aria-label={label} aria-description={description} title={iconOnly ? label : undefined}>
          <RotateCcw aria-hidden="true" className="size-3.5" />
          {!iconOnly && reset}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} collisionPadding={8} aria-label={label}
          className="z-50 grid w-48 max-w-[calc(100vw-1rem)] gap-3 rounded-lg border bg-popover p-3 text-popover-foreground shadow-md"
          onOpenAutoFocus={event => {
            event.preventDefault()
            cancelButton.current?.focus()
          }}
          onCloseAutoFocus={() => {
            if (!confirmed.current) return
            confirmed.current = false
            // Restore trigger focus before a conflicting default opens the shortcut recorder.
            queueMicrotask(onConfirm)
          }}>
          <p className="text-sm font-medium">{t('confirmReset')}</p>
          <div className="flex justify-end gap-2">
            <Popover.Close asChild><Button ref={cancelButton} variant="outline" size="sm">{t('cancel')}</Button></Popover.Close>
            <Popover.Close asChild>
              <Button size="sm" onClick={() => { confirmed.current = true }}>{reset}</Button>
            </Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
