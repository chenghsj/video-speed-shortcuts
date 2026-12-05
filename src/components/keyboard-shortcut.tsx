import { cn } from '../lib/utils'
import { formatBindingParts } from '../shared/keys'
import type { MediaKey } from '../shared/media-keys'
import type { KeyBinding } from '../shared/types'
import { Kbd, KbdGroup } from './ui/kbd'

export const KeyboardShortcut = ({
  binding,
  className,
  keyClassName,
  t,
}: {
  binding: KeyBinding
  className?: string
  keyClassName?: string
  t: (key: MediaKey) => string
}) => {
  const parts = formatBindingParts(binding, t)
  return (
    <KbdGroup className={className}>
      <span className="sr-only">{parts.join(' + ')}</span>
      {parts.map((part, index) => (
        <Kbd key={`${part}-${index}`} aria-hidden="true" className={cn('text-foreground', keyClassName)}>
          {part}
        </Kbd>
      ))}
    </KbdGroup>
  )
}
