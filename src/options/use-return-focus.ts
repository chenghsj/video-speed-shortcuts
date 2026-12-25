import { useRef, type RefObject } from 'react'

// A dialog without its own trigger returns focus to whatever opened it,
// or to the fallback when that element went away with the edit.
export const useReturnFocus = (fallback: RefObject<HTMLElement | null>) => {
  const opener = useRef(document.activeElement)
  return (event: Event) => {
    event.preventDefault()
    const target = opener.current
    if (target instanceof HTMLElement && target !== document.body && target.isConnected) target.focus()
    else fallback.current?.focus()
  }
}
