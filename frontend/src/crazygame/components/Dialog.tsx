import { useEffect, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

let lockCount = 0
let release: (() => void) | null = null

// `html` sets `overflow-x: clip`, so locking `body` alone never reaches the viewport.
function lockPageScroll() {
  lockCount += 1
  if (lockCount > 1) return
  const root = document.documentElement
  const previousOverflow = root.style.overflow
  const previousPaddingRight = root.style.paddingRight
  const gutter = window.innerWidth - root.clientWidth
  root.style.overflow = 'hidden'
  if (gutter > 0) root.style.paddingRight = `${gutter}px`
  release = () => {
    root.style.overflow = previousOverflow
    root.style.paddingRight = previousPaddingRight
    release = null
  }
}

function unlockPageScroll() {
  lockCount = Math.max(lockCount - 1, 0)
  if (lockCount === 0) release?.()
}

export function Dialog({
  open,
  onClose,
  children,
}: {
  open: boolean
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  useEffect(() => {
    if (!open) return
    lockPageScroll()
    return unlockPageScroll
  }, [open])

  if (!open) return null

  return createPortal(
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      {children}
    </div>,
    document.body
  )
}
