import type { ReactNode } from 'react'

export function ShortcutDisclosurePanel({ id, expanded, children }: {
  id: string
  expanded: boolean
  children: ReactNode
}) {
  return (
    <div id={id} inert={!expanded} aria-hidden={!expanded}
      className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${expanded ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
      <div className="min-h-0 overflow-hidden">{children}</div>
    </div>
  )
}
