import { Store } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { useState } from 'react'
import { getOtherProducts } from '../shared/external-links'
import type { TranslationKey } from '../shared/i18n'
import { Button } from './ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'

export function OtherProductsMenu({ t, side }: {
  t: (key: TranslationKey, values?: Record<string, string | number>) => string
  side: 'top' | 'bottom'
}) {
  const [open, setOpen] = useState(false)
  const [tooltipOpen, setTooltipOpen] = useState(false)
  const products = getOtherProducts()
  if (!products.length) return null

  return (
    <DropdownMenu.Root modal={false} open={open} onOpenChange={next => {
      setOpen(next)
      setTooltipOpen(false)
    }}>
      <Tooltip open={tooltipOpen && !open} onOpenChange={setTooltipOpen}>
        <TooltipTrigger asChild>
          <DropdownMenu.Trigger asChild>
            <Button variant="outline" size="icon" aria-label={t('otherProducts')}>
              <Store aria-hidden="true" className="size-4" />
            </Button>
          </DropdownMenu.Trigger>
        </TooltipTrigger>
        <TooltipContent side={side} sideOffset={4} collisionPadding={8}>{t('otherProducts')}</TooltipContent>
      </Tooltip>
      <DropdownMenu.Portal>
        <DropdownMenu.Content side={side} align="end" sideOffset={6} collisionPadding={8}
          className="z-50 min-w-44 rounded-lg border bg-popover p-1 text-popover-foreground shadow-md">
          {products.map(({ name, icon, url }) => (
            <DropdownMenu.Item key={name} asChild>
              <a href={url} target="_blank" rel="noreferrer" aria-label={t('openInStore', { name })}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-highlighted:bg-accent data-highlighted:text-accent-foreground">
                <img src={icon} alt="" className="size-4 shrink-0 rounded-[3px]" />
                {name}
              </a>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
