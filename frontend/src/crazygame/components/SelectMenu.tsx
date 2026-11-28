import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'

export interface SelectMenuOption {
  value: string
  label: string
  hint?: string
}

export function SelectMenu({
  id,
  value,
  options,
  onChange,
  testId,
  ariaLabel,
  placeholder = '--',
  disabled = false,
}: {
  id?: string
  value: string
  options: SelectMenuOption[]
  onChange: (value: string) => void
  testId?: string
  ariaLabel?: string
  placeholder?: string
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [style, setStyle] = useState<CSSProperties | null>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const current = options.find((option) => option.value === value)

  useLayoutEffect(() => {
    if (!open) {
      setStyle(null)
      return
    }
    const position = () => {
      const rect = triggerRef.current?.getBoundingClientRect()
      if (!rect) return
      const gap = 4
      const edge = 8
      const spaceBelow = window.innerHeight - rect.bottom - gap - edge
      const spaceAbove = rect.top - gap - edge
      const openAbove = spaceBelow < 180 && spaceAbove > spaceBelow
      const maxHeight = Math.min(240, Math.max(120, openAbove ? spaceAbove : spaceBelow))
      setStyle({
        left: rect.left,
        width: rect.width,
        maxHeight,
        ...(openAbove
          ? { bottom: window.innerHeight - rect.top + gap }
          : { top: rect.bottom + gap }),
      })
    }
    position()
    window.addEventListener('resize', position)
    window.addEventListener('scroll', position, true)
    menuRef.current?.focus()
    return () => {
      window.removeEventListener('resize', position)
      window.removeEventListener('scroll', position, true)
    }
  }, [open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open])

  function choose(next: string) {
    onChange(next)
    setOpen(false)
    triggerRef.current?.focus()
  }

  return (
    <>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="select-menu-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        data-testid={testId}
        disabled={disabled}
        onClick={() => setOpen((visible) => !visible)}
      >
        <span className="select-menu-copy">
          <strong>{current?.label ?? placeholder}</strong>
          {current?.hint ? <small>{current.hint}</small> : null}
        </span>
        <ChevronDown className="select-menu-chev" size={14} aria-hidden="true" />
      </button>
      {open
        ? createPortal(
            [
              <button
                key="scrim"
                type="button"
                className="select-menu-scrim"
                tabIndex={-1}
                aria-hidden="true"
                onClick={() => setOpen(false)}
              />,
              <div
                key="menu"
                ref={menuRef}
                className="select-menu-pop"
                role="listbox"
                tabIndex={-1}
                style={style ?? undefined}
              >
                {options.map((option) => (
                  <button
                    key={`${option.value}-${option.label}`}
                    type="button"
                    role="option"
                    aria-selected={option.value === value}
                    className={`select-menu-option ${
                      option.value === value ? 'is-on' : ''
                    }`}
                    onClick={() => choose(option.value)}
                  >
                    <span>{option.label}</span>
                    {option.hint ? <small>{option.hint}</small> : null}
                  </button>
                ))}
              </div>,
            ],
            document.body
          )
        : null}
    </>
  )
}
