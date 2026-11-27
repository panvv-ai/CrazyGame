import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'

function toIso(date: Date) {
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function DateField({
  value,
  onChange,
  testId,
}: {
  value: string
  onChange: (next: string) => void
  testId?: string
}) {
  const { t, i18n } = useTranslation()
  const [open, setOpen] = useState(false)
  const selected = useMemo(() => new Date(`${value}T00:00:00`), [value])
  const [cursor, setCursor] = useState(
    () => new Date(selected.getFullYear(), selected.getMonth(), 1)
  )

  useEffect(() => {
    if (!open) return
    setCursor(new Date(selected.getFullYear(), selected.getMonth(), 1))
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setOpen(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [open, selected])

  const weekdays = useMemo(() => {
    const format = new Intl.DateTimeFormat(i18n.language, { weekday: 'narrow' })
    return Array.from({ length: 7 }, (_, index) =>
      format.format(new Date(2024, 0, 1 + index))
    )
  }, [i18n.language])

  const monthLabel = useMemo(
    () =>
      new Intl.DateTimeFormat(i18n.language, {
        year: 'numeric',
        month: 'long',
      }).format(cursor),
    [cursor, i18n.language]
  )

  const year = cursor.getFullYear()
  const month = cursor.getMonth()
  const offset = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells: Array<number | null> = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ]
  while (cells.length % 7 !== 0) cells.push(null)

  const today = toIso(new Date())

  return (
    <div className="date-field">
      <button
        type="button"
        className="date-trigger"
        data-testid={testId}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <CalendarDays size={15} />
        <span>{value}</span>
        <span className="chev" aria-hidden="true">
          ▾
        </span>
      </button>

      {open ? (
        <>
          <button
            type="button"
            className="trade-menu-scrim"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div className="calendar" role="dialog" aria-label={monthLabel}>
            <header className="calendar-head">
              <button
                type="button"
                className="calendar-nav"
                aria-label={t('common.prevMonth')}
                onClick={() => setCursor(new Date(year, month - 1, 1))}
              >
                <ChevronLeft size={15} />
              </button>
              <span className="calendar-title">{monthLabel}</span>
              <button
                type="button"
                className="calendar-nav"
                aria-label={t('common.nextMonth')}
                onClick={() => setCursor(new Date(year, month + 1, 1))}
              >
                <ChevronRight size={15} />
              </button>
            </header>
            <div className="calendar-week" aria-hidden="true">
              {weekdays.map((weekday, index) => (
                <span key={`${weekday}-${index}`}>{weekday}</span>
              ))}
            </div>
            <div className="calendar-grid">
              {cells.map((day, index) => {
                if (day == null) return <span key={`blank-${index}`} />
                const iso = toIso(new Date(year, month, day))
                return (
                  <button
                    key={iso}
                    type="button"
                    data-iso={iso}
                    className={`calendar-day ${iso === value ? 'is-on' : ''} ${
                      iso === today ? 'is-today' : ''
                    }`}
                    disabled={iso > today}
                    onClick={() => {
                      onChange(iso)
                      setOpen(false)
                    }}
                  >
                    {day}
                  </button>
                )
              })}
            </div>
          </div>
        </>
      ) : null}
    </div>
  )
}
